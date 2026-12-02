-- Evita que el parámetro de salida usuario_id oculte la columna homónima.
create or replace function ruta.marcar_presencia(p_conversacion_id uuid, p_presente boolean)
returns table (usuario_id uuid, en_linea boolean)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
#variable_conflict use_column
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_conversacion ruta.conversaciones%rowtype;
  v_otro uuid;
begin
  select * into v_conversacion from ruta.conversaciones where id = p_conversacion_id;
  if not found or v_actor is null
    or (v_conversacion.comprador_id <> v_actor and v_conversacion.vendedor_id <> v_actor) then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  if p_presente then
    insert into ruta.chat_presencia (conversacion_id, usuario_id, actualizado_en, expira_en)
    values (p_conversacion_id, v_actor, now(), now() + interval '45 seconds')
    on conflict (conversacion_id, usuario_id) do update set
      actualizado_en = now(), expira_en = now() + interval '45 seconds';
  else
    delete from ruta.chat_presencia
    where conversacion_id = p_conversacion_id and usuario_id = v_actor;
  end if;
  delete from ruta.chat_presencia
  where conversacion_id = p_conversacion_id and expira_en <= now();
  v_otro := case when v_conversacion.comprador_id = v_actor then v_conversacion.vendedor_id else v_conversacion.comprador_id end;
  return query
  select v_otro, exists (
    select 1 from ruta.chat_presencia cp
    where cp.conversacion_id = p_conversacion_id and cp.usuario_id = v_otro and cp.expira_en > now()
  );
end;
$$;

create or replace function ruta.marcar_escritura(p_conversacion_id uuid, p_escribiendo boolean)
returns table (usuario_id uuid, escribiendo boolean)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
#variable_conflict use_column
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_conversacion ruta.conversaciones%rowtype;
  v_otro uuid;
begin
  select * into v_conversacion from ruta.conversaciones where id = p_conversacion_id;
  if not found or v_actor is null
    or (v_conversacion.comprador_id <> v_actor and v_conversacion.vendedor_id <> v_actor) then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  if p_escribiendo then
    insert into ruta.chat_escritura (conversacion_id, usuario_id, actualizado_en, expira_en)
    values (p_conversacion_id, v_actor, now(), now() + interval '5 seconds')
    on conflict (conversacion_id, usuario_id) do update set
      actualizado_en = now(), expira_en = now() + interval '5 seconds';
  else
    delete from ruta.chat_escritura
    where conversacion_id = p_conversacion_id and usuario_id = v_actor;
  end if;
  delete from ruta.chat_escritura
  where conversacion_id = p_conversacion_id and expira_en <= now();
  v_otro := case when v_conversacion.comprador_id = v_actor then v_conversacion.vendedor_id else v_conversacion.comprador_id end;
  return query
  select v_otro, exists (
    select 1 from ruta.chat_escritura ce
    where ce.conversacion_id = p_conversacion_id and ce.usuario_id = v_otro and ce.expira_en > now()
  );
end;
$$;

revoke all on function ruta.marcar_presencia(uuid, boolean) from public;
revoke all on function ruta.marcar_escritura(uuid, boolean) from public;
grant execute on function ruta.marcar_presencia(uuid, boolean) to ruta_app;
grant execute on function ruta.marcar_escritura(uuid, boolean) to ruta_app;

revoke all on ruta.mensaje_receipts from ruta_app;
grant select on ruta.mensaje_receipts to ruta_app;
