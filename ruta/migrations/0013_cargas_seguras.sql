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
      p_uso = 'chat'
      and p_clave_r2 !~ '^chat/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    )
    or (
      p_uso in ('publicaciones', 'historias')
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

create or replace function ruta.bloquear_carga_archivo(p_clave_r2 text, p_uso text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_id uuid;
begin
  select o.id into v_id
  from ruta.archivos_r2_outbox o
  where o.clave_r2 = p_clave_r2
    and o.uso = p_uso
    and o.operacion = 'cargar'
    and o.estado = 'pendiente'
  for update;
  if v_id is null then
    raise exception 'La conciliación tomó la carga' using errcode = '40001';
  end if;
  return v_id;
end;
$$;

create or replace function ruta.chat_descartar_carga(p_conversacion_id uuid, p_clave_r2 text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_id uuid;
  v_archivo uuid;
begin
  if v_actor is null then
    raise exception 'No encontramos tu sesión' using errcode = '42501';
  end if;
  select c.id into v_id
  from ruta.conversaciones c
  where c.id = p_conversacion_id
    and (c.comprador_id = v_actor or c.vendedor_id = v_actor);
  if v_id is null then
    raise exception 'No encontramos esa conversación' using errcode = 'P0002';
  end if;
  if p_clave_r2 is null or p_clave_r2 !~ (
    '^chat/' || p_conversacion_id::text ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  ) then
    raise exception 'La clave del adjunto no es válida' using errcode = '23514';
  end if;
  if exists (select 1 from ruta.mensaje_adjuntos a where a.clave_r2 = p_clave_r2) then
    raise exception 'El adjunto ya está registrado' using errcode = '42501';
  end if;
  select o.id into v_archivo
  from ruta.archivos_r2_outbox o
  where o.clave_r2 = p_clave_r2
    and o.uso = 'chat'
    and o.operacion = 'cargar'
    and o.estado = 'pendiente'
  for update;
  if v_archivo is null then
    raise exception 'La conciliación tomó la carga' using errcode = '40001';
  end if;
  return ruta.registrar_borrado_archivo(p_clave_r2, 'chat');
end;
$$;

create or replace function ruta.kyc_descartar_carga(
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
  v_archivo uuid;
begin
  if v_actor is distinct from p_usuario_id then
    raise exception 'No puedes descartar documentos de otra cuenta' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('cedula_frente', 'cedula_reverso', 'selfie') then
    raise exception 'El tipo de documento no es válido' using errcode = '22023';
  end if;
  select s.id into v_id
  from ruta.kyc_solicitudes s
  where s.id = p_solicitud_id and s.usuario_id = p_usuario_id;
  if v_id is null then
    raise exception 'No encontramos esa verificación' using errcode = 'P0002';
  end if;
  if p_clave_r2 is null or p_clave_r2 !~ (
    '^kyc/' || p_solicitud_id::text || '/[0-9]+/' || p_tipo ||
    '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
  ) then
    raise exception 'La clave del documento no es válida' using errcode = '22023';
  end if;
  if exists (
    select 1 from ruta.kyc_documentos d
    where d.clave_r2 = p_clave_r2 and d.eliminado_en is null
  ) then
    raise exception 'El documento ya está registrado' using errcode = '42501';
  end if;
  select o.id into v_archivo
  from ruta.archivos_r2_outbox o
  where o.clave_r2 = p_clave_r2
    and o.uso = 'kyc'
    and o.operacion = 'cargar'
    and o.estado = 'pendiente'
  for update;
  if v_archivo is null then
    raise exception 'La conciliación tomó la carga' using errcode = '40001';
  end if;
  return ruta.registrar_borrado_archivo(p_clave_r2, 'kyc');
end;
$$;

revoke all on function ruta.registrar_carga_archivo(text, text) from public;
revoke all on function ruta.bloquear_carga_archivo(text, text) from public;
revoke all on function ruta.chat_descartar_carga(uuid, text) from public;
revoke all on function ruta.kyc_descartar_carga(uuid, uuid, text, text) from public;

grant execute on function ruta.registrar_carga_archivo(text, text) to ruta_app;
grant execute on function ruta.bloquear_carga_archivo(text, text) to ruta_app;
grant execute on function ruta.chat_descartar_carga(uuid, text) to ruta_app;
grant execute on function ruta.kyc_descartar_carga(uuid, uuid, text, text) to ruta_app;
