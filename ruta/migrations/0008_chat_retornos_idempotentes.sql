-- RETURN QUERY no termina una función PL/pgSQL: el reintento debe salir después
-- de devolver el mensaje existente para no volver a insertarlo.
create or replace function ruta.crear_conversacion(p_publicacion_id uuid)
returns table (conversacion_id uuid, nuevo boolean)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_publicacion ruta.publicaciones%rowtype;
  v_id uuid;
begin
  if v_actor is null then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  select * into v_publicacion from ruta.publicaciones
  where id = p_publicacion_id and estado = 'activa'
  for share;
  if not found then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  if v_publicacion.vendedor_id = v_actor then
    raise exception using errcode = '23514', message = 'No puedes iniciar un chat contigo mismo';
  end if;

  insert into ruta.conversaciones (publicacion_id, comprador_id, vendedor_id)
  values (p_publicacion_id, v_actor, v_publicacion.vendedor_id)
  on conflict (publicacion_id, comprador_id) do nothing
  returning id into v_id;
  if v_id is null then
    select c.id into v_id from ruta.conversaciones c
    where c.publicacion_id = p_publicacion_id and c.comprador_id = v_actor;
    return query select v_id, false;
    return;
  end if;
  return query select v_id, true;
end;
$$;

create or replace function ruta.enviar_mensaje(
  p_conversacion_id uuid,
  p_client_id uuid,
  p_texto text
) returns table (mensaje_id uuid, seq bigint, nuevo boolean)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
#variable_conflict use_column
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_conversacion ruta.conversaciones%rowtype;
  v_existente ruta.mensajes%rowtype;
  v_seq bigint;
  v_id uuid;
begin
  select * into v_conversacion from ruta.conversaciones
  where id = p_conversacion_id
  for update;
  if not found or v_actor is null
    or (v_conversacion.comprador_id <> v_actor and v_conversacion.vendedor_id <> v_actor) then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  select * into v_existente from ruta.mensajes where client_id = p_client_id;
  if found then
    if v_existente.conversacion_id <> p_conversacion_id or v_existente.autor_id <> v_actor then
      raise exception using errcode = '23505', message = 'client_id duplicado';
    end if;
    return query select v_existente.id, v_existente.seq, false;
    return;
  end if;
  if p_texto is null or p_texto <> btrim(p_texto) or char_length(p_texto) not between 1 and 1000 then
    raise exception using errcode = '23514', message = 'Texto inválido';
  end if;

  v_seq := v_conversacion.ultimo_seq + 1;
  insert into ruta.mensajes (conversacion_id, seq, client_id, autor_id, tipo, texto)
  values (p_conversacion_id, v_seq, p_client_id, v_actor, 'texto', p_texto)
  returning id into v_id;
  update ruta.conversaciones
  set ultimo_seq = v_seq, actualizado_en = now()
  where id = p_conversacion_id;
  return query select v_id, v_seq, true;
end;
$$;

create or replace function ruta.enviar_adjunto(
  p_conversacion_id uuid,
  p_client_id uuid,
  p_clave_r2 text,
  p_mime text,
  p_bytes integer,
  p_ancho integer,
  p_alto integer
) returns table (mensaje_id uuid, seq bigint, nuevo boolean)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
#variable_conflict use_column
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_conversacion ruta.conversaciones%rowtype;
  v_existente ruta.mensajes%rowtype;
  v_seq bigint;
  v_id uuid;
begin
  select * into v_conversacion from ruta.conversaciones
  where id = p_conversacion_id
  for update;
  if not found or v_actor is null
    or (v_conversacion.comprador_id <> v_actor and v_conversacion.vendedor_id <> v_actor) then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  select * into v_existente from ruta.mensajes where client_id = p_client_id;
  if found then
    if v_existente.conversacion_id <> p_conversacion_id or v_existente.autor_id <> v_actor then
      raise exception using errcode = '23505', message = 'client_id duplicado';
    end if;
    return query select v_existente.id, v_existente.seq, false;
    return;
  end if;

  v_seq := v_conversacion.ultimo_seq + 1;
  insert into ruta.mensajes (conversacion_id, seq, client_id, autor_id, tipo)
  values (p_conversacion_id, v_seq, p_client_id, v_actor, 'foto')
  returning id into v_id;
  insert into ruta.mensaje_adjuntos (mensaje_id, clave_r2, mime, bytes, ancho, alto)
  values (v_id, p_clave_r2, p_mime, p_bytes, p_ancho, p_alto);
  update ruta.conversaciones
  set ultimo_seq = v_seq, actualizado_en = now()
  where id = p_conversacion_id;
  return query select v_id, v_seq, true;
end;
$$;

create or replace function ruta.enviar_ubicacion(
  p_conversacion_id uuid,
  p_client_id uuid,
  p_latitud double precision,
  p_longitud double precision,
  p_exactitud_m real
) returns table (mensaje_id uuid, seq bigint, nuevo boolean)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
#variable_conflict use_column
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_conversacion ruta.conversaciones%rowtype;
  v_existente ruta.mensajes%rowtype;
  v_seq bigint;
  v_id uuid;
begin
  select * into v_conversacion from ruta.conversaciones
  where id = p_conversacion_id
  for update;
  if not found or v_actor is null
    or (v_conversacion.comprador_id <> v_actor and v_conversacion.vendedor_id <> v_actor) then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  select * into v_existente from ruta.mensajes where client_id = p_client_id;
  if found then
    if v_existente.conversacion_id <> p_conversacion_id or v_existente.autor_id <> v_actor then
      raise exception using errcode = '23505', message = 'client_id duplicado';
    end if;
    return query select v_existente.id, v_existente.seq, false;
    return;
  end if;
  if p_latitud is null or p_longitud is null
    or p_latitud < -90 or p_latitud > 90 or p_longitud < -180 or p_longitud > 180 then
    raise exception using errcode = '23514', message = 'Ubicación inválida';
  end if;

  v_seq := v_conversacion.ultimo_seq + 1;
  insert into ruta.mensajes (conversacion_id, seq, client_id, autor_id, tipo)
  values (p_conversacion_id, v_seq, p_client_id, v_actor, 'ubicacion')
  returning id into v_id;
  insert into ruta.mensaje_ubicaciones (mensaje_id, latitud, longitud, exactitud_m)
  values (v_id, p_latitud, p_longitud, p_exactitud_m);
  update ruta.conversaciones
  set ultimo_seq = v_seq, actualizado_en = now()
  where id = p_conversacion_id;
  return query select v_id, v_seq, true;
end;
$$;

revoke all on function ruta.crear_conversacion(uuid) from public;
revoke all on function ruta.enviar_mensaje(uuid, uuid, text) from public;
revoke all on function ruta.enviar_adjunto(uuid, uuid, text, text, integer, integer, integer) from public;
revoke all on function ruta.enviar_ubicacion(uuid, uuid, double precision, double precision, real) from public;
grant execute on function ruta.crear_conversacion(uuid) to ruta_app;
grant execute on function ruta.enviar_mensaje(uuid, uuid, text) to ruta_app;
grant execute on function ruta.enviar_adjunto(uuid, uuid, text, text, integer, integer, integer) to ruta_app;
grant execute on function ruta.enviar_ubicacion(uuid, uuid, double precision, double precision, real) to ruta_app;
