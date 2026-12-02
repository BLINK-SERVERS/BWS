revoke all on function ruta.registrar_borrado_archivo(text, text) from ruta_app;

create or replace function ruta.kyc_bloquear_carga(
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
  v_archivo uuid;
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
  return v_archivo;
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
  perform 1 from ruta.archivos_r2_outbox o where o.clave_r2 = p_clave_r2 for update;
  if exists (
    select 1 from ruta.kyc_documentos d
    where d.clave_r2 = p_clave_r2 and d.eliminado_en is null
  ) then
    raise exception 'El documento ya está registrado' using errcode = '42501';
  end if;
  return ruta.registrar_borrado_archivo(p_clave_r2, 'kyc');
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
  if p_clave_r2 is null or p_clave_r2 !~ '^chat/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'La clave del adjunto no es válida' using errcode = '23514';
  end if;
  perform 1 from ruta.archivos_r2_outbox o where o.clave_r2 = p_clave_r2 for update;
  if exists (select 1 from ruta.mensaje_adjuntos a where a.clave_r2 = p_clave_r2) then
    raise exception 'El adjunto ya está registrado' using errcode = '42501';
  end if;
  return ruta.registrar_borrado_archivo(p_clave_r2, 'chat');
end;
$$;

drop function ruta.kyc_r2_eliminado(uuid);
create or replace function ruta.kyc_r2_eliminado(p_actor_id uuid, p_documento_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := ruta.kyc_actor();
  v_propietario uuid;
begin
  if v_actor is null or v_actor is distinct from p_actor_id then
    raise exception 'No puedes confirmar el borrado de documentos de otra cuenta' using errcode = '42501';
  end if;
  select s.usuario_id into v_propietario
  from ruta.kyc_documentos d
  join ruta.kyc_solicitudes s on s.id = d.solicitud_id
  where d.id = p_documento_id
    and d.eliminado_en is not null
    and d.r2_eliminado_en is null;
  if v_propietario is null then
    raise exception 'No encontramos ese documento pendiente de borrado' using errcode = 'P0002';
  end if;
  if v_propietario is distinct from v_actor and not ruta.kyc_es_admin() then
    raise exception 'No puedes confirmar el borrado de documentos de otra cuenta' using errcode = '42501';
  end if;
  update ruta.kyc_documentos
  set r2_eliminado_en = now()
  where id = p_documento_id and eliminado_en is not null and r2_eliminado_en is null;
end;
$$;

drop function ruta.kyc_expirados();
create or replace function ruta.kyc_expirados(p_limite integer default 100)
returns table (documento_id uuid, clave_r2 text, usuario_id uuid)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_solicitud uuid;
  v_estado text;
begin
  if p_limite is null or p_limite < 1 or p_limite > 500 then
    raise exception using errcode = '23514', message = 'Límite de retención inválido';
  end if;
  return query
    select d.id, d.clave_r2, s.usuario_id
    from ruta.kyc_documentos d
    join ruta.kyc_solicitudes s on s.id = d.solicitud_id
    where d.eliminado_en is not null and d.r2_eliminado_en is null
    order by d.eliminado_en, d.id
    limit p_limite;

  for v_solicitud, v_estado in
    select s.id, s.estado
    from ruta.kyc_solicitudes s
    where exists (
      select 1 from ruta.kyc_documentos d
      where d.solicitud_id = s.id
        and d.eliminado_en is null
        and (
          (s.estado = 'no_enviado' and s.creado_en < now() - interval '24 hours')
          or (s.estado = 'pendiente' and s.enviado_en < now() - interval '30 days')
          or (s.estado = 'rechazado' and s.decidido_en < now() - interval '30 days')
          or (s.estado = 'aprobado' and s.decidido_en < now() - interval '90 days')
        )
    )
    order by s.creado_en, s.id
    limit p_limite
    for update of s skip locked
  loop
    return query
      select d.id, d.clave_r2, s.usuario_id
      from ruta.kyc_documentos d
      join ruta.kyc_solicitudes s on s.id = d.solicitud_id
      where d.solicitud_id = v_solicitud and d.eliminado_en is null;

    update ruta.kyc_documentos
    set eliminado_en = now(), r2_eliminado_en = null
    where solicitud_id = v_solicitud and eliminado_en is null;
    if v_estado in ('pendiente', 'aprobado') then
      update ruta.kyc_solicitudes
      set estado = 'no_enviado', enviado_en = null, decidido_en = null, revisor_id = null,
          motivo_rechazo = null, revision_documentos = null, cancelado_en = now(), actualizado_en = now()
      where id = v_solicitud;
      update ruta.usuarios set verificado = false
      where id = (select usuario_id from ruta.kyc_solicitudes where id = v_solicitud);
    elsif v_estado = 'no_enviado' then
      update ruta.kyc_solicitudes
      set cancelado_en = now(), actualizado_en = now()
      where id = v_solicitud and cancelado_en is null;
    end if;
    insert into ruta.kyc_auditoria (solicitud_id, actor_id, accion, detalle)
    values (v_solicitud, null, 'kyc.retencion', jsonb_build_object('estado_anterior', v_estado));
  end loop;
end;
$$;

revoke all on function ruta.kyc_bloquear_carga(uuid, uuid, text, text) from public;
revoke all on function ruta.kyc_descartar_carga(uuid, uuid, text, text) from public;
revoke all on function ruta.chat_descartar_carga(uuid, text) from public;
revoke all on function ruta.kyc_r2_eliminado(uuid, uuid) from public;
revoke all on function ruta.kyc_expirados(integer) from public;

grant execute on function ruta.kyc_bloquear_carga(uuid, uuid, text, text) to ruta_app;
grant execute on function ruta.kyc_descartar_carga(uuid, uuid, text, text) to ruta_app;
grant execute on function ruta.chat_descartar_carga(uuid, text) to ruta_app;
grant execute on function ruta.kyc_r2_eliminado(uuid, uuid) to ruta_app;
grant execute on function ruta.kyc_expirados(integer) to ruta_app;
