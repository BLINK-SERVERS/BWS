-- Persistencia social. El runner del entorno local debe aplicar este archivo
-- después de 0001_cuentas.sql, dentro de su transacción de migración.

-- La API nunca actualiza usuarios directamente. Un UPDATE amplio permitiría
-- cambiar rol, activo o correo; se elimina incluso la política residual.
revoke update on ruta.usuarios from ruta_app;
drop policy if exists usuarios_actualizar_propios on ruta.usuarios;
grant select on ruta.usuarios to ruta_app;

create table if not exists ruta.publicaciones (
  id uuid primary key default gen_random_uuid(),
  vendedor_id uuid not null references ruta.usuarios(id) on delete restrict,
  marca text not null check (marca = btrim(marca) and char_length(marca) between 1 and 40),
  modelo text not null check (modelo = btrim(modelo) and char_length(modelo) between 1 and 60),
  anio smallint not null check (anio between 1900 and 2100),
  precio numeric(14, 2) not null check (precio > 0),
  precio_anterior numeric(14, 2) check (precio_anterior > 0),
  kilometraje integer not null check (kilometraje between 0 and 5000000),
  transmision text not null check (transmision in ('manual', 'automatica')),
  combustible text not null check (combustible in ('gasolina', 'diesel', 'electrico', 'hibrido')),
  tipo text not null check (tipo in ('sedan', 'suv', 'pickup', 'hatchback', 'coupe', 'van', 'furgon', 'moto')),
  condicion text not null check (condicion in ('nuevo', 'usado')),
  ubicacion text not null check (ubicacion = btrim(ubicacion) and char_length(ubicacion) between 2 and 120),
  descripcion text not null check (char_length(descripcion) between 20 and 2000),
  estado text not null default 'activa' check (estado in ('activa', 'pausada', 'vendida')),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (actualizado_en >= creado_en)
);

create index if not exists publicaciones_feed_idx
  on ruta.publicaciones (estado, creado_en desc, id desc);
create index if not exists publicaciones_vendedor_idx
  on ruta.publicaciones (vendedor_id, creado_en desc);
create index if not exists publicaciones_marca_idx
  on ruta.publicaciones (lower(marca), estado);
create index if not exists publicaciones_ubicacion_idx
  on ruta.publicaciones (lower(ubicacion), estado);
create index if not exists publicaciones_precio_idx
  on ruta.publicaciones (precio, estado);

create table if not exists ruta.publicacion_fotos (
  id uuid primary key default gen_random_uuid(),
  publicacion_id uuid not null references ruta.publicaciones(id) on delete restrict,
  clave_r2 text not null unique check (char_length(clave_r2) between 10 and 160),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes integer not null check (bytes between 1 and 5242880),
  ancho integer not null check (ancho between 1 and 12000),
  alto integer not null check (alto between 1 and 12000),
  orden smallint not null default 0 check (orden between 0 and 11),
  creado_en timestamptz not null default now(),
  unique (publicacion_id, orden)
);

create index if not exists publicacion_fotos_publicacion_idx
  on ruta.publicacion_fotos (publicacion_id, orden);

create table if not exists ruta.favoritos (
  usuario_id uuid not null references ruta.usuarios(id) on delete cascade,
  publicacion_id uuid not null references ruta.publicaciones(id) on delete restrict,
  creado_en timestamptz not null default now(),
  primary key (usuario_id, publicacion_id)
);

create index if not exists favoritos_usuario_idx
  on ruta.favoritos (usuario_id, creado_en desc);

create table if not exists ruta.historias (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references ruta.usuarios(id) on delete cascade,
  publicacion_id uuid references ruta.publicaciones(id) on delete restrict,
  clave_r2 text not null unique check (char_length(clave_r2) between 10 and 160),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes integer not null check (bytes between 1 and 5242880),
  ancho integer not null check (ancho between 1 and 12000),
  alto integer not null check (alto between 1 and 12000),
  creado_en timestamptz not null default now(),
  expira_en timestamptz not null default now() + interval '12 hours',
  check (expira_en = creado_en + interval '12 hours')
);

create index if not exists historias_activas_idx on ruta.historias (expira_en, creado_en desc);
create index if not exists historias_usuario_idx on ruta.historias (usuario_id, creado_en desc);

alter table ruta.publicaciones enable row level security;
alter table ruta.publicaciones force row level security;
alter table ruta.publicacion_fotos enable row level security;
alter table ruta.publicacion_fotos force row level security;
alter table ruta.favoritos enable row level security;
alter table ruta.favoritos force row level security;
alter table ruta.historias enable row level security;
alter table ruta.historias force row level security;

drop policy if exists publicaciones_leer_visibles on ruta.publicaciones;
create policy publicaciones_leer_visibles on ruta.publicaciones
  for select to ruta_app
  using (
    estado = 'activa'
    or vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid
  );

drop policy if exists publicaciones_insertar_propias on ruta.publicaciones;
create policy publicaciones_insertar_propias on ruta.publicaciones
  for insert to ruta_app
  with check (vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid);

drop policy if exists publicaciones_editar_propias on ruta.publicaciones;
create policy publicaciones_editar_propias on ruta.publicaciones
  for update to ruta_app
  using (vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid)
  with check (vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid);

drop policy if exists publicacion_fotos_leer_visibles on ruta.publicacion_fotos;
create policy publicacion_fotos_leer_visibles on ruta.publicacion_fotos
  for select to ruta_app
  using (
    exists (
      select 1 from ruta.publicaciones p
      where p.id = publicacion_fotos.publicacion_id
        and (p.estado = 'activa' or p.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid)
    )
  );

drop policy if exists publicacion_fotos_insertar_propias on ruta.publicacion_fotos;
create policy publicacion_fotos_insertar_propias on ruta.publicacion_fotos
  for insert to ruta_app
  with check (
    exists (
      select 1 from ruta.publicaciones p
      where p.id = publicacion_fotos.publicacion_id
        and p.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid
    )
  );

drop policy if exists publicacion_fotos_eliminar_propias on ruta.publicacion_fotos;
create policy publicacion_fotos_eliminar_propias on ruta.publicacion_fotos
  for delete to ruta_app
  using (
    exists (
      select 1 from ruta.publicaciones p
      where p.id = publicacion_fotos.publicacion_id
        and p.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid
    )
  );

drop policy if exists favoritos_leer_propios on ruta.favoritos;
create policy favoritos_leer_propios on ruta.favoritos
  for select to ruta_app
  using (usuario_id = nullif(current_setting('app.usuario_id', true), '')::uuid);

drop policy if exists favoritos_insertar_propios on ruta.favoritos;
create policy favoritos_insertar_propios on ruta.favoritos
  for insert to ruta_app
  with check (usuario_id = nullif(current_setting('app.usuario_id', true), '')::uuid);

drop policy if exists favoritos_eliminar_propios on ruta.favoritos;
create policy favoritos_eliminar_propios on ruta.favoritos
  for delete to ruta_app
  using (usuario_id = nullif(current_setting('app.usuario_id', true), '')::uuid);

drop policy if exists historias_leer_activas on ruta.historias;
create policy historias_leer_activas on ruta.historias
  for select to ruta_app
  using (expira_en > now());

drop policy if exists historias_insertar_propias on ruta.historias;
create policy historias_insertar_propias on ruta.historias
  for insert to ruta_app
  with check (
    usuario_id = nullif(current_setting('app.usuario_id', true), '')::uuid
    and (
      publicacion_id is null
      or exists (
        select 1 from ruta.publicaciones p
        where p.id = historias.publicacion_id and p.vendedor_id = historias.usuario_id
      )
    )
  );

create or replace function ruta.publicaciones_tocar_fecha()
returns trigger
language plpgsql
set search_path = pg_catalog, ruta
as $$
begin
  new.actualizado_en = now();
  return new;
end;
$$;

drop trigger if exists publicaciones_tocar_fecha on ruta.publicaciones;
create trigger publicaciones_tocar_fecha
before update on ruta.publicaciones
for each row execute function ruta.publicaciones_tocar_fecha();

-- Perfil mínimo compartible. No selecciona correo, clave, actividad ni sesiones.
create or replace function ruta.perfil_publico(p_usuario_id uuid)
returns table (id uuid, nombre text, ciudad text, rol text, creado_en timestamptz)
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select u.id, u.nombre, u.ciudad, u.rol, u.creado_en
  from ruta.usuarios u
  where u.id = p_usuario_id and u.activo;
$$;

revoke all on function ruta.publicaciones_tocar_fecha() from public;
revoke all on function ruta.perfil_publico(uuid) from public;
grant execute on function ruta.perfil_publico(uuid) to ruta_app;

revoke all on ruta.publicaciones from ruta_app;
revoke all on ruta.publicacion_fotos from ruta_app;
revoke all on ruta.favoritos from ruta_app;
revoke all on ruta.historias from ruta_app;

grant select on ruta.publicaciones to ruta_app;
grant insert (
  vendedor_id, marca, modelo, anio, precio, precio_anterior, kilometraje,
  transmision, combustible, tipo, condicion, ubicacion, descripcion, estado
) on ruta.publicaciones to ruta_app;
grant update (
  marca, modelo, anio, precio, precio_anterior, kilometraje,
  transmision, combustible, tipo, condicion, ubicacion, descripcion, estado
) on ruta.publicaciones to ruta_app;

grant select, insert, delete on ruta.publicacion_fotos to ruta_app;
grant select, insert, delete on ruta.favoritos to ruta_app;
grant select, insert on ruta.historias to ruta_app;

-- Outbox persistente entre Postgres y R2. Una carga se reserva en autocommit
-- antes del PUT; una fila borrada deja tumba en la misma transacción. Las
-- tumbas completadas conservan la clave para impedir reutilizaciones.
create table if not exists ruta.archivos_r2_outbox (
  id uuid primary key default gen_random_uuid(),
  clave_r2 text not null unique check (char_length(clave_r2) between 10 and 160),
  uso text not null check (uso in ('publicaciones', 'historias', 'chat')),
  operacion text not null check (operacion in ('cargar', 'borrar')),
  estado text not null check (estado in ('pendiente', 'procesando', 'borrado')),
  intentos integer not null default 0 check (intentos >= 0),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  disponible_en timestamptz not null default now(),
  bloqueado_hasta timestamptz,
  completado_en timestamptz,
  ultimo_error text check (ultimo_error is null or char_length(ultimo_error) between 1 and 500),
  check ((estado = 'procesando') = (bloqueado_hasta is not null)),
  check ((estado = 'borrado') = (completado_en is not null))
);

create index if not exists archivos_r2_outbox_pendientes_idx
  on ruta.archivos_r2_outbox (estado, disponible_en, creado_en)
  where estado in ('pendiente', 'procesando');

-- 0003 crea mensaje_adjuntos después de este archivo. La comprobación
-- dinámica permite instalar 0002 solo y, cuando ya existe el chat, evita
-- eliminar un adjunto que todavía tenga fila en Postgres.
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
  if p_uso is null or p_uso not in ('publicaciones', 'historias', 'chat')
    or p_clave_r2 is null
    or char_length(p_clave_r2) not between 10 and 160
    or left(p_clave_r2, length(p_uso) + 1) <> p_uso || '/'
    or strpos(substr(p_clave_r2, length(p_uso) + 2), '/') > 0
    or strpos(p_clave_r2, '..') > 0
    or p_clave_r2 ~ '[[:cntrl:]]' then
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

create or replace function ruta.confirmar_carga_archivo(p_clave_r2 text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_confirmado boolean;
begin
  if not ruta.archivo_referenciado(p_clave_r2) then
    raise exception using errcode = '23514', message = 'La carga no tiene referencia en Postgres';
  end if;
  delete from ruta.archivos_r2_outbox o
  where o.clave_r2 = p_clave_r2 and o.operacion = 'cargar' and o.estado = 'pendiente'
  returning true into v_confirmado;
  if v_confirmado is not null then
    return true;
  end if;
  if exists (select 1 from ruta.archivos_r2_outbox o where o.clave_r2 = p_clave_r2) then
    raise exception using errcode = '40001', message = 'La conciliación tomó la carga';
  end if;
  return false;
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
  if p_uso is null or p_uso not in ('publicaciones', 'historias', 'chat')
    or p_clave_r2 is null
    or char_length(p_clave_r2) not between 10 and 160
    or left(p_clave_r2, length(p_uso) + 1) <> p_uso || '/'
    or strpos(substr(p_clave_r2, length(p_uso) + 2), '/') > 0
    or strpos(p_clave_r2, '..') > 0
    or p_clave_r2 ~ '[[:cntrl:]]' then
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

create or replace function ruta.archivo_borrado_tombstone()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
begin
  perform ruta.registrar_borrado_archivo(
    old.clave_r2,
    case when tg_table_name = 'historias' then 'historias' else 'publicaciones' end
  );
  return old;
end;
$$;

drop trigger if exists publicacion_fotos_tombstone_r2 on ruta.publicacion_fotos;
create trigger publicacion_fotos_tombstone_r2
after delete on ruta.publicacion_fotos
for each row execute function ruta.archivo_borrado_tombstone();

drop trigger if exists historias_tombstone_r2 on ruta.historias;
create trigger historias_tombstone_r2
after delete on ruta.historias
for each row execute function ruta.archivo_borrado_tombstone();

-- Reclama trabajos vencidos con SKIP LOCKED. Una carga huérfana se convierte
-- en borrado; una carga ya referenciada se confirma sin tocar R2. El lease
-- permite reintentar si el Worker muere después del reclamo.
create or replace function ruta.conciliar_archivos(p_limite integer default 100)
returns table (archivo_id uuid, clave_r2 text, uso text)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_fila ruta.archivos_r2_outbox%rowtype;
  v_operacion text;
begin
  if p_limite is null or p_limite < 1 or p_limite > 500 then
    raise exception using errcode = '23514', message = 'Límite de conciliación inválido';
  end if;
  for v_fila in
    select o.*
    from ruta.archivos_r2_outbox o
    where (o.estado = 'pendiente' and o.disponible_en <= now())
       or (o.estado = 'procesando' and o.bloqueado_hasta <= now())
    order by o.creado_en, o.id
    for update skip locked
    limit p_limite
  loop
    if v_fila.estado = 'procesando' then
      update ruta.archivos_r2_outbox o
      set estado = 'pendiente', bloqueado_hasta = null,
          disponible_en = now(), actualizado_en = now()
      where o.id = v_fila.id;
      v_fila.estado := 'pendiente';
    end if;

    v_operacion := v_fila.operacion;
    if v_operacion = 'cargar' then
      if ruta.archivo_referenciado(v_fila.clave_r2) then
        delete from ruta.archivos_r2_outbox o where o.id = v_fila.id;
        continue;
      end if;
      v_operacion := 'borrar';
    end if;

    update ruta.archivos_r2_outbox o
    set operacion = v_operacion,
        estado = 'procesando',
        intentos = o.intentos + 1,
        actualizado_en = now(),
        disponible_en = now(),
        bloqueado_hasta = now() + interval '10 minutes',
        completado_en = null,
        ultimo_error = null
    where o.id = v_fila.id;
    return query select v_fila.id, v_fila.clave_r2, v_fila.uso;
  end loop;
end;
$$;

create or replace function ruta.terminar_conciliacion_archivo(
  p_archivo_id uuid,
  p_exito boolean,
  p_error text default null
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_intentos integer;
  v_reintento interval;
  v_terminado boolean;
begin
  if p_exito is null then
    raise exception using errcode = '23514', message = 'Resultado de conciliación inválido';
  end if;
  if p_error is not null and char_length(p_error) > 500 then
    raise exception using errcode = '23514', message = 'Error de conciliación demasiado largo';
  end if;
  if p_exito then
    update ruta.archivos_r2_outbox o
    set estado = 'borrado', bloqueado_hasta = null, completado_en = now(),
        actualizado_en = now(), ultimo_error = null
    where o.id = p_archivo_id and o.estado = 'procesando'
    returning true into v_terminado;
    if v_terminado is not null then
      return true;
    end if;
    return exists (
      select 1 from ruta.archivos_r2_outbox o
      where o.id = p_archivo_id and o.estado = 'borrado'
    );
  end if;

  select o.intentos into v_intentos
  from ruta.archivos_r2_outbox o
  where o.id = p_archivo_id and o.estado = 'procesando'
  for update;
  if not found then
    return false;
  end if;
  v_reintento := least(
    interval '1 minute' * power(2, least(v_intentos, 6)),
    interval '1 hour'
  );
  update ruta.archivos_r2_outbox o
  set estado = 'pendiente', bloqueado_hasta = null, completado_en = null,
      disponible_en = now() + v_reintento, actualizado_en = now(),
      ultimo_error = left(coalesce(nullif(btrim(p_error), ''), 'No pudimos borrar el archivo.'), 500)
  where o.id = p_archivo_id;
  return true;
end;
$$;

-- Borra filas vencidas y deja su tumba en la misma transacción. El Worker
-- borra las claves devueltas en R2 y confirma cada archivo; si falla, queda
-- pendiente para ruta.conciliar_archivos.
create or replace function ruta.limpiar_historias_vencidas(p_limite integer default 100)
returns table (archivo_id uuid, clave_r2 text)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_historia ruta.historias%rowtype;
  v_archivo_id uuid;
begin
  if p_limite is null or p_limite < 1 or p_limite > 500 then
    raise exception using errcode = '23514', message = 'Límite de limpieza inválido';
  end if;
  for v_historia in
    select h.* from ruta.historias h
    where h.expira_en <= now()
    order by h.expira_en, h.id
    for update skip locked
    limit p_limite
  loop
    delete from ruta.historias h where h.id = v_historia.id;
    select o.id into v_archivo_id
    from ruta.archivos_r2_outbox o
    where o.clave_r2 = v_historia.clave_r2
      and o.operacion = 'borrar' and o.estado = 'pendiente';
    if v_archivo_id is null then
      raise exception using errcode = '40001', message = 'No se pudo registrar la tumba de la historia';
    end if;
    return query select v_archivo_id, v_historia.clave_r2;
  end loop;
end;
$$;

revoke all on ruta.archivos_r2_outbox from ruta_app;
revoke all on function ruta.archivo_referenciado(text) from public;
revoke all on function ruta.registrar_carga_archivo(text, text) from public;
revoke all on function ruta.confirmar_carga_archivo(text) from public;
revoke all on function ruta.registrar_borrado_archivo(text, text) from public;
revoke all on function ruta.archivo_borrado_tombstone() from public;
revoke all on function ruta.conciliar_archivos(integer) from public;
revoke all on function ruta.terminar_conciliacion_archivo(uuid, boolean, text) from public;
revoke all on function ruta.limpiar_historias_vencidas(integer) from public;

grant execute on function ruta.registrar_carga_archivo(text, text) to ruta_app;
grant execute on function ruta.confirmar_carga_archivo(text) to ruta_app;
grant execute on function ruta.registrar_borrado_archivo(text, text) to ruta_app;
grant execute on function ruta.conciliar_archivos(integer) to ruta_app;
grant execute on function ruta.terminar_conciliacion_archivo(uuid, boolean, text) to ruta_app;
grant execute on function ruta.limpiar_historias_vencidas(integer) to ruta_app;
