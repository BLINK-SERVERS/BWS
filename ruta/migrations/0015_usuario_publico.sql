alter table ruta.usuarios
  add column if not exists usuario text;

with base as (
  select id, btrim(regexp_replace(lower(split_part(correo, '@', 1)), '[^a-z0-9._]', '', 'g'), '._') as limpio
  from ruta.usuarios
  where usuario is null
), preparado as (
  select id,
    case
      when limpio is null or length(limpio) < 3 or limpio !~ '[a-z]'
        then 'usuario_' || substr(replace(id::text, '-', ''), 1, 12)
      else left(limpio, 30)
    end as candidato
  from base
), ajustado as (
  select id,
    case
      when candidato ~ '^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$'
        then candidato
      else 'usuario_' || substr(replace(id::text, '-', ''), 1, 12)
    end as pre
  from preparado
), numerado as (
  select id, pre, row_number() over (partition by pre order by id) as n
  from ajustado
)
update ruta.usuarios u
set usuario = case
  when numerado.n = 1 then numerado.pre
  else left(numerado.pre, 30 - char_length('_' || numerado.n)) || '_' || numerado.n
end
from numerado
where u.id = numerado.id and u.usuario is null;

alter table ruta.usuarios alter column usuario set not null;

alter table ruta.usuarios drop constraint if exists usuarios_usuario_formato;
alter table ruta.usuarios add constraint usuarios_usuario_formato check (
  usuario ~ '^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$'
  and usuario ~ '[a-z]'
);

drop index if exists ruta.usuarios_usuario_clave;
create unique index usuarios_usuario_clave on ruta.usuarios (usuario);

drop function if exists ruta.registrar(text, text, text, text);
create function ruta.registrar(
  p_correo text,
  p_clave_hash text,
  p_nombre text,
  p_ciudad text,
  p_usuario text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_id uuid;
begin
  insert into ruta.usuarios (correo, clave_hash, nombre, ciudad, usuario)
  values (lower(p_correo), p_clave_hash, p_nombre, p_ciudad, lower(p_usuario))
  returning id into v_id;
  return v_id;
end;
$$;

drop function if exists ruta.credenciales(text);
create function ruta.credenciales(p_correo text)
returns table (
  id uuid,
  clave_hash text,
  nombre text,
  correo text,
  ciudad text,
  rol text,
  activo boolean,
  verificado boolean,
  usuario text
)
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select u.id, u.clave_hash, u.nombre, u.correo, u.ciudad, u.rol, u.activo, u.verificado, u.usuario
  from ruta.usuarios u
  where u.correo = lower(p_correo);
$$;

drop function if exists ruta.sesion_valida(text);
create function ruta.sesion_valida(p_token_hash text)
returns table (
  id uuid,
  nombre text,
  correo text,
  ciudad text,
  rol text,
  verificado boolean,
  usuario text
)
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select u.id, u.nombre, u.correo, u.ciudad, u.rol, u.verificado, u.usuario
  from ruta.sesiones s
  join ruta.usuarios u on u.id = s.usuario_id
  where s.token_hash = p_token_hash
    and not s.revocada
    and s.expira > now()
    and u.activo;
$$;

drop function if exists ruta.perfil_publico(uuid);
create function ruta.perfil_publico(p_usuario_id uuid)
returns table (id uuid, nombre text, ciudad text, rol text, creado_en timestamptz, verificado boolean, usuario text)
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select u.id, u.nombre, u.ciudad, u.rol, u.creado_en, u.verificado, u.usuario
  from ruta.usuarios u
  where u.id = p_usuario_id and u.activo;
$$;

revoke all on function ruta.registrar(text, text, text, text, text) from public;
revoke all on function ruta.credenciales(text) from public;
revoke all on function ruta.sesion_valida(text) from public;
revoke all on function ruta.perfil_publico(uuid) from public;

grant execute on function ruta.registrar(text, text, text, text, text) to ruta_app;
grant execute on function ruta.credenciales(text) to ruta_app;
grant execute on function ruta.sesion_valida(text) to ruta_app;
grant execute on function ruta.perfil_publico(uuid) to ruta_app;
