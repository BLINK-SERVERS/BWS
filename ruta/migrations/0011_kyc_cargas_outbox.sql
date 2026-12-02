alter table ruta.archivos_r2_outbox
  drop constraint if exists archivos_r2_outbox_uso_check;
alter table ruta.archivos_r2_outbox
  add constraint archivos_r2_outbox_uso_check
  check (uso in ('publicaciones', 'historias', 'chat', 'kyc'));

create or replace function ruta.archivo_referenciado(p_clave_r2 text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_encontrado boolean;
begin
  if exists (
    select 1 from ruta.publicacion_fotos f where f.clave_r2 = p_clave_r2
  ) or exists (
    select 1 from ruta.historias h where h.clave_r2 = p_clave_r2
  ) or exists (
    select 1 from ruta.kyc_documentos d
    where d.clave_r2 = p_clave_r2 and d.eliminado_en is null
  ) then
    return true;
  end if;
  if to_regclass('ruta.mensaje_adjuntos') is null then
    return false;
  end if;
  execute 'select exists (select 1 from ruta.mensaje_adjuntos a where a.clave_r2 = $1)'
    into v_encontrado using p_clave_r2;
  return v_encontrado;
end;
$$;

create or replace function ruta.registrar_carga_archivo(p_clave_r2 text, p_uso text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_id uuid;
begin
  if p_uso is null or p_uso not in ('publicaciones', 'historias', 'chat', 'kyc')
    or p_clave_r2 is null
    or char_length(p_clave_r2) not between 10 and 160
    or strpos(p_clave_r2, '..') > 0
    or p_clave_r2 ~ '[[:cntrl:]]'
    or (
      p_uso = 'kyc'
      and p_clave_r2 !~ '^kyc/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]+/(cedula_frente|cedula_reverso|selfie)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    )
    or (
      p_uso <> 'kyc'
      and (
        left(p_clave_r2, length(p_uso) + 1) <> p_uso || '/'
        or strpos(substr(p_clave_r2, length(p_uso) + 2), '/') > 0
      )
    ) then
    raise exception using errcode = '23514', message = 'Clave R2 inválida';
  end if;
  insert into ruta.archivos_r2_outbox (
    clave_r2, uso, operacion, estado, intentos, creado_en, actualizado_en,
    disponible_en, bloqueado_hasta, completado_en, ultimo_error
  ) values (
    p_clave_r2, p_uso, 'cargar', 'pendiente', 0, now(), now(),
    now() + interval '5 minutes', null, null, null
  ) returning id into v_id;
  return v_id;
end;
$$;

create or replace function ruta.registrar_borrado_archivo(p_clave_r2 text, p_uso text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_id uuid;
begin
  if p_uso is null or p_uso not in ('publicaciones', 'historias', 'chat', 'kyc')
    or p_clave_r2 is null
    or char_length(p_clave_r2) not between 10 and 160
    or strpos(p_clave_r2, '..') > 0
    or p_clave_r2 ~ '[[:cntrl:]]'
    or (
      p_uso = 'kyc'
      and p_clave_r2 !~ '^kyc/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9]+/(cedula_frente|cedula_reverso|selfie)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
    )
    or (
      p_uso <> 'kyc'
      and (
        left(p_clave_r2, length(p_uso) + 1) <> p_uso || '/'
        or strpos(substr(p_clave_r2, length(p_uso) + 2), '/') > 0
      )
    ) then
    raise exception using errcode = '23514', message = 'Clave R2 inválida';
  end if;
  insert into ruta.archivos_r2_outbox (
    clave_r2, uso, operacion, estado, intentos, creado_en, actualizado_en,
    disponible_en, bloqueado_hasta, completado_en, ultimo_error
  ) values (
    p_clave_r2, p_uso, 'borrar', 'pendiente', 0, now(), now(),
    now(), null, null, null
  )
  on conflict (clave_r2) do update set
    uso = excluded.uso,
    operacion = 'borrar',
    estado = 'pendiente',
    intentos = 0,
    actualizado_en = now(),
    disponible_en = now(),
    bloqueado_hasta = null,
    completado_en = null,
    ultimo_error = null
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function ruta.kyc_reservar_carga(
  p_usuario_id uuid,
  p_solicitud_id uuid,
  p_tipo text,
  p_clave_r2 text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := ruta.kyc_actor();
  v_id uuid;
  v_intento integer;
  v_estado text;
  v_cancelado timestamptz;
begin
  if v_actor is distinct from p_usuario_id then
    raise exception 'No puedes subir documentos a otra cuenta' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('cedula_frente', 'cedula_reverso', 'selfie') then
    raise exception 'El tipo de documento no es válido' using errcode = '22023';
  end if;
  select s.id, s.intento, s.estado, s.cancelado_en
  into v_id, v_intento, v_estado, v_cancelado
  from ruta.kyc_solicitudes s
  where s.id = p_solicitud_id and s.usuario_id = p_usuario_id
  for update;
  if v_id is null or v_estado is distinct from 'no_enviado' or v_cancelado is not null then
    raise exception 'La verificación no admite más documentos' using errcode = '42501';
  end if;
  if p_clave_r2 is null or p_clave_r2 !~ (
    '^kyc/' || p_solicitud_id::text || '/' || v_intento::text || '/' || p_tipo ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
  ) then
    raise exception 'La clave del documento no es válida' using errcode = '22023';
  end if;
  return ruta.registrar_carga_archivo(p_clave_r2, 'kyc');
end;
$$;

create or replace function ruta.kyc_registrar_documento(
  p_usuario_id uuid,
  p_solicitud_id uuid,
  p_tipo text,
  p_clave_r2 text,
  p_bytes integer,
  p_ancho integer,
  p_alto integer,
  p_hash_sha256 text
)
returns table (documento_id uuid, clave_r2 text)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := ruta.kyc_actor();
  v_id uuid;
  v_intento integer;
  v_estado text;
  v_cancelado timestamptz;
  v_nuevo uuid;
  v_anteriores uuid[] := array[]::uuid[];
  v_claves text[] := array[]::text[];
begin
  if v_actor is distinct from p_usuario_id then
    raise exception 'No puedes subir documentos a otra cuenta' using errcode = '42501';
  end if;
  if p_tipo not in ('cedula_frente', 'cedula_reverso', 'selfie') then
    raise exception 'El tipo de documento no es válido' using errcode = '22023';
  end if;
  if p_hash_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'La huella del documento no es válida' using errcode = '22023';
  end if;
  select s.id, s.intento, s.estado, s.cancelado_en
  into v_id, v_intento, v_estado, v_cancelado
  from ruta.kyc_solicitudes s
  where s.id = p_solicitud_id and s.usuario_id = p_usuario_id
  for update;
  if v_id is null or v_estado is distinct from 'no_enviado' or v_cancelado is not null then
    raise exception 'La verificación no admite más documentos' using errcode = '42501';
  end if;
  if p_clave_r2 !~ ('^kyc/' || p_solicitud_id::text || '/' || v_intento::text || '/' || p_tipo || '/[0-9a-f-]{36}\.jpg$') then
    raise exception 'La clave del documento no es válida' using errcode = '22023';
  end if;

  perform 1 from ruta.kyc_documentos d
  where d.solicitud_id = p_solicitud_id and d.tipo = p_tipo and d.eliminado_en is null
  order by d.tipo
  for update;
  select coalesce(array_agg(d.id order by d.tipo), array[]::uuid[]),
         coalesce(array_agg(d.clave_r2 order by d.tipo), array[]::text[])
  into v_anteriores, v_claves
  from ruta.kyc_documentos d
  where d.solicitud_id = p_solicitud_id and d.tipo = p_tipo and d.eliminado_en is null;
  if cardinality(v_anteriores) > 0 then
    update ruta.kyc_documentos
    set eliminado_en = now(), r2_eliminado_en = null
    where id = any(v_anteriores);
  end if;

  insert into ruta.kyc_documentos (
    solicitud_id, tipo, clave_r2, mime, bytes, ancho, alto, hash_sha256
  ) values (
    v_id, p_tipo, p_clave_r2, 'image/jpeg', p_bytes, p_ancho, p_alto, p_hash_sha256
  )
  returning id into v_nuevo;

  if not ruta.confirmar_carga_archivo(p_clave_r2) then
    raise exception 'No se pudo confirmar la carga del documento' using errcode = '40001';
  end if;

  insert into ruta.kyc_auditoria (solicitud_id, actor_id, accion, detalle)
  values (p_solicitud_id, v_actor, 'kyc.documento_subido', jsonb_build_object('tipo', p_tipo, 'hash', p_hash_sha256));
  return query
    select v_nuevo, null::text
    union all
    select anterior.documento_id, anterior.clave_r2
    from unnest(v_anteriores, v_claves) as anterior(documento_id, clave_r2);
end;
$$;

revoke all on ruta.archivos_r2_outbox from ruta_app;
revoke all on ruta.kyc_documentos from ruta_app;
revoke all on function ruta.archivo_referenciado(text) from public;
revoke all on function ruta.registrar_carga_archivo(text, text) from public;
revoke all on function ruta.registrar_borrado_archivo(text, text) from public;
revoke all on function ruta.kyc_reservar_carga(uuid, uuid, text, text) from public;
revoke all on function ruta.kyc_registrar_documento(uuid, uuid, text, text, integer, integer, integer, text) from public;

grant execute on function ruta.registrar_carga_archivo(text, text) to ruta_app;
grant execute on function ruta.registrar_borrado_archivo(text, text) to ruta_app;
grant execute on function ruta.kyc_reservar_carga(uuid, uuid, text, text) to ruta_app;
grant execute on function ruta.kyc_registrar_documento(uuid, uuid, text, text, integer, integer, integer, text) to ruta_app;
