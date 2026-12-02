drop function if exists ruta.perfil_publico(uuid);

create function ruta.perfil_publico(p_usuario_id uuid)
returns table (id uuid, nombre text, ciudad text, rol text, creado_en timestamptz, verificado boolean)
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select u.id, u.nombre, u.ciudad, u.rol, u.creado_en, u.verificado
  from ruta.usuarios u
  where u.id = p_usuario_id and u.activo;
$$;

revoke all on function ruta.perfil_publico(uuid) from public;
grant execute on function ruta.perfil_publico(uuid) to ruta_app;
