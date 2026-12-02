-- Chat privado sobre publicaciones reales. Aplicar después de 0002_social.sql.

create table if not exists ruta.conversaciones (
  id uuid primary key default gen_random_uuid(),
  publicacion_id uuid not null references ruta.publicaciones(id) on delete restrict,
  comprador_id uuid not null references ruta.usuarios(id) on delete restrict,
  vendedor_id uuid not null references ruta.usuarios(id) on delete restrict,
  ultimo_seq bigint not null default 0 check (ultimo_seq >= 0),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  check (comprador_id <> vendedor_id),
  check (actualizado_en >= creado_en),
  unique (publicacion_id, comprador_id)
);

create index if not exists conversaciones_comprador_idx
  on ruta.conversaciones (comprador_id, actualizado_en desc);
create index if not exists conversaciones_vendedor_idx
  on ruta.conversaciones (vendedor_id, actualizado_en desc);
create index if not exists conversaciones_publicacion_idx
  on ruta.conversaciones (publicacion_id);

create table if not exists ruta.mensajes (
  id uuid primary key default gen_random_uuid(),
  conversacion_id uuid not null references ruta.conversaciones(id) on delete restrict,
  seq bigint not null check (seq > 0),
  client_id uuid not null unique,
  autor_id uuid not null references ruta.usuarios(id) on delete restrict,
  tipo text not null check (tipo in ('texto', 'foto', 'ubicacion')),
  texto text check (texto is null or (texto = btrim(texto) and char_length(texto) between 1 and 1000)),
  enviado_en timestamptz not null default now(),
  entregado_en timestamptz check (entregado_en is null or entregado_en >= enviado_en),
  leido_en timestamptz check (leido_en is null or leido_en >= enviado_en),
  check (
    (tipo = 'texto' and texto is not null)
    or (tipo in ('foto', 'ubicacion') and texto is null)
  ),
  unique (conversacion_id, seq)
);

create index if not exists mensajes_conversacion_seq_idx
  on ruta.mensajes (conversacion_id, seq);
create index if not exists mensajes_autor_idx on ruta.mensajes (autor_id, enviado_en desc);
create index if not exists mensajes_sin_leer_idx
  on ruta.mensajes (conversacion_id, autor_id, seq) where leido_en is null;

create table if not exists ruta.mensaje_receipts (
  mensaje_id uuid not null references ruta.mensajes(id) on delete restrict,
  usuario_id uuid not null references ruta.usuarios(id) on delete restrict,
  entregado_en timestamptz,
  leido_en timestamptz,
  actualizado_en timestamptz not null default now(),
  primary key (mensaje_id, usuario_id),
  check (entregado_en is not null),
  check (leido_en is null or leido_en >= entregado_en)
);

create index if not exists mensaje_receipts_usuario_idx
  on ruta.mensaje_receipts (usuario_id, leido_en);

create table if not exists ruta.mensaje_adjuntos (
  id uuid primary key default gen_random_uuid(),
  mensaje_id uuid not null unique references ruta.mensajes(id) on delete restrict,
  clave_r2 text not null unique check (char_length(clave_r2) between 10 and 160),
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes integer not null check (bytes between 1 and 5242880),
  ancho integer not null check (ancho between 1 and 12000),
  alto integer not null check (alto between 1 and 12000),
  creado_en timestamptz not null default now()
);

create table if not exists ruta.mensaje_ubicaciones (
  id uuid primary key default gen_random_uuid(),
  mensaje_id uuid not null unique references ruta.mensajes(id) on delete restrict,
  latitud double precision not null check (latitud between -90 and 90),
  longitud double precision not null check (longitud between -180 and 180),
  exactitud_m real check (exactitud_m is null or exactitud_m between 0 and 100000),
  creado_en timestamptz not null default now()
);

create table if not exists ruta.chat_presencia (
  conversacion_id uuid not null references ruta.conversaciones(id) on delete restrict,
  usuario_id uuid not null references ruta.usuarios(id) on delete restrict,
  actualizado_en timestamptz not null default now(),
  expira_en timestamptz not null,
  primary key (conversacion_id, usuario_id),
  check (expira_en > actualizado_en)
);

create table if not exists ruta.chat_escritura (
  conversacion_id uuid not null references ruta.conversaciones(id) on delete restrict,
  usuario_id uuid not null references ruta.usuarios(id) on delete restrict,
  actualizado_en timestamptz not null default now(),
  expira_en timestamptz not null,
  primary key (conversacion_id, usuario_id),
  check (expira_en > actualizado_en)
);

create index if not exists chat_presencia_expira_idx on ruta.chat_presencia (expira_en);
create index if not exists chat_escritura_expira_idx on ruta.chat_escritura (expira_en);

alter table ruta.conversaciones enable row level security;
alter table ruta.conversaciones force row level security;
alter table ruta.mensajes enable row level security;
alter table ruta.mensajes force row level security;
alter table ruta.mensaje_receipts enable row level security;
alter table ruta.mensaje_receipts force row level security;
alter table ruta.mensaje_adjuntos enable row level security;
alter table ruta.mensaje_adjuntos force row level security;
alter table ruta.mensaje_ubicaciones enable row level security;
alter table ruta.mensaje_ubicaciones force row level security;
alter table ruta.chat_presencia enable row level security;
alter table ruta.chat_presencia force row level security;
alter table ruta.chat_escritura enable row level security;
alter table ruta.chat_escritura force row level security;

drop policy if exists conversaciones_leer_participantes on ruta.conversaciones;
create policy conversaciones_leer_participantes on ruta.conversaciones
  for select to ruta_app
  using (
    comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
    or vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid
  );

drop policy if exists mensajes_leer_participantes on ruta.mensajes;
create policy mensajes_leer_participantes on ruta.mensajes
  for select to ruta_app
  using (
    exists (
      select 1 from ruta.conversaciones c
      where c.id = mensajes.conversacion_id
        and (c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
          or c.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid)
    )
  );

drop policy if exists mensaje_receipts_leer_participantes on ruta.mensaje_receipts;
create policy mensaje_receipts_leer_participantes on ruta.mensaje_receipts
  for select to ruta_app
  using (
    exists (
      select 1 from ruta.mensajes m join ruta.conversaciones c on c.id = m.conversacion_id
      where m.id = mensaje_receipts.mensaje_id
        and (c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
          or c.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid)
        and (c.comprador_id = mensaje_receipts.usuario_id or c.vendedor_id = mensaje_receipts.usuario_id)
    )
  );

drop policy if exists mensaje_adjuntos_leer_participantes on ruta.mensaje_adjuntos;
create policy mensaje_adjuntos_leer_participantes on ruta.mensaje_adjuntos
  for select to ruta_app
  using (
    exists (
      select 1 from ruta.mensajes m join ruta.conversaciones c on c.id = m.conversacion_id
      where m.id = mensaje_adjuntos.mensaje_id
        and (c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
          or c.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid)
    )
  );

drop policy if exists mensaje_ubicaciones_leer_participantes on ruta.mensaje_ubicaciones;
create policy mensaje_ubicaciones_leer_participantes on ruta.mensaje_ubicaciones
  for select to ruta_app
  using (
    exists (
      select 1 from ruta.mensajes m join ruta.conversaciones c on c.id = m.conversacion_id
      where m.id = mensaje_ubicaciones.mensaje_id
        and (c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
          or c.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid)
    )
  );

drop policy if exists chat_presencia_leer_participantes on ruta.chat_presencia;
create policy chat_presencia_leer_participantes on ruta.chat_presencia
  for select to ruta_app
  using (
    exists (
      select 1 from ruta.conversaciones c
      where c.id = chat_presencia.conversacion_id
        and (c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
          or c.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid)
    )
  );

drop policy if exists chat_escritura_leer_participantes on ruta.chat_escritura;
create policy chat_escritura_leer_participantes on ruta.chat_escritura
  for select to ruta_app
  using (
    exists (
      select 1 from ruta.conversaciones c
      where c.id = chat_escritura.conversacion_id
        and (c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
          or c.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid)
    )
  );

-- Toda escritura sensible pasa por funciones SECURITY DEFINER con search_path
-- fijo. ruta_app no tiene INSERT/UPDATE/DELETE sobre mensajes ni receipts.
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

-- Resume la publicación sin ampliar la RLS de publicaciones: sólo quien ya
-- participa en el chat puede leer este resumen, incluso si está pausada/vendida.
create or replace function ruta.publicacion_conversacion(p_conversacion_id uuid)
returns table (
  id uuid,
  marca text,
  modelo text,
  anio smallint,
  precio numeric,
  estado text
)
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select p.id, p.marca, p.modelo, p.anio, p.precio, p.estado
  from ruta.conversaciones c
  join ruta.publicaciones p on p.id = c.publicacion_id
  where c.id = p_conversacion_id
    and (c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
      or c.vendedor_id = nullif(current_setting('app.usuario_id', true), '')::uuid);
$$;

-- Toma el mismo lock que los envíos durante toda la lectura del hilo. Así,
-- leer implica entregar exactamente los mensajes devueltos, sin carreras.
create or replace function ruta.iniciar_lectura(p_conversacion_id uuid)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_conversacion ruta.conversaciones%rowtype;
begin
  select * into v_conversacion from ruta.conversaciones
  where id = p_conversacion_id
  for update;
  if not found or v_actor is null
    or (v_conversacion.comprador_id <> v_actor and v_conversacion.vendedor_id <> v_actor) then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  return v_conversacion.ultimo_seq;
end;
$$;

create or replace function ruta.acusar_mensajes(
  p_conversacion_id uuid,
  p_hasta bigint,
  p_leer boolean
) returns integer
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := nullif(current_setting('app.usuario_id', true), '')::uuid;
  v_conversacion ruta.conversaciones%rowtype;
  v_conteo integer;
begin
  select * into v_conversacion from ruta.conversaciones
  where id = p_conversacion_id
  for update;
  if not found or v_actor is null
    or (v_conversacion.comprador_id <> v_actor and v_conversacion.vendedor_id <> v_actor) then
    raise exception using errcode = 'P0002', message = 'No encontrado';
  end if;
  if p_hasta is null or p_hasta < 0 or p_hasta > v_conversacion.ultimo_seq then
    raise exception using errcode = '23514', message = 'Secuencia inválida';
  end if;

  insert into ruta.mensaje_receipts (mensaje_id, usuario_id, entregado_en, leido_en)
  select m.id, v_actor, now(), case when p_leer then now() end
  from ruta.mensajes m
  where m.conversacion_id = p_conversacion_id and m.seq <= p_hasta and m.autor_id <> v_actor
  on conflict (mensaje_id, usuario_id) do update set
    entregado_en = coalesce(ruta.mensaje_receipts.entregado_en, excluded.entregado_en),
    leido_en = case
      when p_leer then coalesce(ruta.mensaje_receipts.leido_en, excluded.leido_en)
      else ruta.mensaje_receipts.leido_en
    end,
    actualizado_en = case
      when p_leer and ruta.mensaje_receipts.leido_en is null then now()
      else ruta.mensaje_receipts.actualizado_en
    end;
  get diagnostics v_conteo = row_count;

  update ruta.mensajes m
  set entregado_en = coalesce(m.entregado_en, r.entregado_en),
      leido_en = coalesce(m.leido_en, r.leido_en)
  from (
    select mr.mensaje_id, min(mr.entregado_en) as entregado_en, min(mr.leido_en) as leido_en
    from ruta.mensaje_receipts mr
    group by mr.mensaje_id
  ) r
  where r.mensaje_id = m.id and m.conversacion_id = p_conversacion_id and m.seq <= p_hasta;
  return v_conteo;
end;
$$;

create or replace function ruta.marcar_presencia(p_conversacion_id uuid, p_presente boolean)
returns table (usuario_id uuid, en_linea boolean)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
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

-- Una publicación o una de sus fotos no se borra si ya sustenta un chat.
create or replace function ruta.publicacion_con_chat_no_borrar()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
begin
  if exists (select 1 from ruta.conversaciones where publicacion_id = old.id) then
    raise exception using errcode = '23503', message = 'La publicación tiene conversaciones';
  end if;
  return old;
end;
$$;

create or replace function ruta.publicacion_foto_con_chat_no_borrar()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
begin
  if exists (
    select 1 from ruta.conversaciones c
    where c.publicacion_id = old.publicacion_id
  ) then
    raise exception using errcode = '23503', message = 'La foto pertenece a una publicación con conversaciones';
  end if;
  return old;
end;
$$;

drop trigger if exists publicaciones_no_borrar_con_chat on ruta.publicaciones;
create trigger publicaciones_no_borrar_con_chat
before delete on ruta.publicaciones
for each row execute function ruta.publicacion_con_chat_no_borrar();

drop trigger if exists publicacion_fotos_no_borrar_con_chat on ruta.publicacion_fotos;
create trigger publicacion_fotos_no_borrar_con_chat
before delete on ruta.publicacion_fotos
for each row execute function ruta.publicacion_foto_con_chat_no_borrar();

revoke all on function ruta.crear_conversacion(uuid) from public;
revoke all on function ruta.enviar_mensaje(uuid, uuid, text) from public;
revoke all on function ruta.enviar_adjunto(uuid, uuid, text, text, integer, integer, integer) from public;
revoke all on function ruta.enviar_ubicacion(uuid, uuid, double precision, double precision, real) from public;
revoke all on function ruta.publicacion_conversacion(uuid) from public;
revoke all on function ruta.iniciar_lectura(uuid) from public;
revoke all on function ruta.acusar_mensajes(uuid, bigint, boolean) from public;
revoke all on function ruta.marcar_presencia(uuid, boolean) from public;
revoke all on function ruta.marcar_escritura(uuid, boolean) from public;
revoke all on function ruta.publicacion_con_chat_no_borrar() from public;
revoke all on function ruta.publicacion_foto_con_chat_no_borrar() from public;

grant execute on function ruta.crear_conversacion(uuid) to ruta_app;
grant execute on function ruta.enviar_mensaje(uuid, uuid, text) to ruta_app;
grant execute on function ruta.enviar_adjunto(uuid, uuid, text, text, integer, integer, integer) to ruta_app;
grant execute on function ruta.enviar_ubicacion(uuid, uuid, double precision, double precision, real) to ruta_app;
grant execute on function ruta.publicacion_conversacion(uuid) to ruta_app;
grant execute on function ruta.iniciar_lectura(uuid) to ruta_app;
grant execute on function ruta.acusar_mensajes(uuid, bigint, boolean) to ruta_app;
grant execute on function ruta.marcar_presencia(uuid, boolean) to ruta_app;
grant execute on function ruta.marcar_escritura(uuid, boolean) to ruta_app;

revoke all on ruta.conversaciones from ruta_app;
revoke all on ruta.mensajes from ruta_app;
revoke all on ruta.mensaje_receipts from ruta_app;
revoke all on ruta.mensaje_adjuntos from ruta_app;
revoke all on ruta.mensaje_ubicaciones from ruta_app;
revoke all on ruta.chat_presencia from ruta_app;
revoke all on ruta.chat_escritura from ruta_app;

grant select on ruta.conversaciones to ruta_app;
grant select on ruta.mensajes to ruta_app;
grant select on ruta.mensaje_adjuntos to ruta_app;
grant select on ruta.mensaje_ubicaciones to ruta_app;
grant select on ruta.chat_presencia to ruta_app;
grant select on ruta.chat_escritura to ruta_app;
