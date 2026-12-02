alter table ruta.usuarios
  add column if not exists verificado boolean not null default false;

revoke update on ruta.usuarios from ruta_app;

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
  verificado boolean
)
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select u.id, u.clave_hash, u.nombre, u.correo, u.ciudad, u.rol, u.activo, u.verificado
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
  verificado boolean
)
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select u.id, u.nombre, u.correo, u.ciudad, u.rol, u.verificado
  from ruta.sesiones s
  join ruta.usuarios u on u.id = s.usuario_id
  where s.token_hash = p_token_hash
    and not s.revocada
    and s.expira > now()
    and u.activo;
$$;

revoke all on function ruta.credenciales(text) from public;
revoke all on function ruta.sesion_valida(text) from public;
grant execute on function ruta.credenciales(text) to ruta_app;
grant execute on function ruta.sesion_valida(text) to ruta_app;

create table if not exists ruta.kyc_solicitudes (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references ruta.usuarios(id) on delete cascade,
  intento integer not null check (intento > 0),
  estado text not null default 'no_enviado' check (estado in ('no_enviado', 'pendiente', 'aprobado', 'rechazado')),
  consentimiento_version text not null check (char_length(consentimiento_version) between 3 and 40),
  consentimiento_en timestamptz not null,
  enviado_en timestamptz,
  decidido_en timestamptz,
  revisor_id uuid references ruta.usuarios(id) on delete set null,
  motivo_rechazo text check (motivo_rechazo is null or char_length(motivo_rechazo) between 3 and 500),
  revision_documentos text check (revision_documentos is null or revision_documentos ~ '^[0-9a-f]{64}$'),
  cancelado_en timestamptz,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  unique (usuario_id, intento),
  check (
    (estado = 'no_enviado' and enviado_en is null and decidido_en is null and revisor_id is null and motivo_rechazo is null and revision_documentos is null)
    or (estado = 'pendiente' and enviado_en is not null and decidido_en is null and revisor_id is null and motivo_rechazo is null and revision_documentos is not null)
    or (estado in ('aprobado', 'rechazado') and enviado_en is not null and decidido_en is not null and revisor_id is not null and revision_documentos is not null)
  ),
  check (cancelado_en is null or estado = 'no_enviado'),
  check (estado <> 'rechazado' or motivo_rechazo is not null)
);

create unique index if not exists kyc_pendiente_unica
  on ruta.kyc_solicitudes (usuario_id)
  where estado = 'pendiente';
create unique index if not exists kyc_aprobada_unica
  on ruta.kyc_solicitudes (usuario_id)
  where estado = 'aprobado';
create index if not exists kyc_estado_idx on ruta.kyc_solicitudes (estado, enviado_en);
create index if not exists kyc_revisor_idx on ruta.kyc_solicitudes (revisor_id, decidido_en);

create table if not exists ruta.kyc_documentos (
  id uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null references ruta.kyc_solicitudes(id) on delete cascade,
  tipo text not null check (tipo in ('cedula_frente', 'cedula_reverso', 'selfie')),
  clave_r2 text not null unique check (clave_r2 ~ '^kyc/[0-9a-f-]{36}/[0-9]+/(cedula_frente|cedula_reverso|selfie)/[0-9a-f-]{36}\.jpg$'),
  mime text not null default 'image/jpeg' check (mime = 'image/jpeg'),
  bytes integer not null check (bytes between 1 and 5242880),
  ancho integer not null check (ancho between 640 and 12000),
  alto integer not null check (alto between 480 and 12000),
  hash_sha256 text not null check (hash_sha256 ~ '^[0-9a-f]{64}$'),
  creado_en timestamptz not null default now(),
  eliminado_en timestamptz,
  r2_eliminado_en timestamptz
);

alter table ruta.kyc_documentos drop constraint if exists kyc_documentos_solicitud_id_tipo_key;
create unique index if not exists kyc_documento_activo_unico
  on ruta.kyc_documentos (solicitud_id, tipo)
  where eliminado_en is null;

create index if not exists kyc_documentos_solicitud_idx on ruta.kyc_documentos (solicitud_id);
create index if not exists kyc_documentos_retencion_idx on ruta.kyc_documentos (eliminado_en, r2_eliminado_en, creado_en);

create table if not exists ruta.kyc_auditoria (
  id uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null references ruta.kyc_solicitudes(id) on delete cascade,
  actor_id uuid references ruta.usuarios(id) on delete set null,
  accion text not null check (char_length(accion) between 3 and 80),
  detalle jsonb not null default '{}'::jsonb,
  ip inet,
  agente text,
  creado_en timestamptz not null default now()
);

create index if not exists kyc_auditoria_solicitud_idx on ruta.kyc_auditoria (solicitud_id, creado_en);

alter table ruta.kyc_solicitudes enable row level security;
alter table ruta.kyc_solicitudes force row level security;
alter table ruta.kyc_documentos enable row level security;
alter table ruta.kyc_documentos force row level security;
alter table ruta.kyc_auditoria enable row level security;
alter table ruta.kyc_auditoria force row level security;

revoke all on ruta.kyc_solicitudes from ruta_app;
revoke all on ruta.kyc_documentos from ruta_app;
revoke all on ruta.kyc_auditoria from ruta_app;

create or replace function ruta.kyc_auditoria_inmutable()
returns trigger
language plpgsql
as $$
begin
  raise exception 'La auditoría KYC es append-only';
end;
$$;

create or replace function ruta.kyc_auditoria_sin_truncate()
returns trigger
language plpgsql
as $$
begin
  raise exception 'La auditoría KYC es append-only';
end;
$$;

drop trigger if exists kyc_auditoria_sin_cambios on ruta.kyc_auditoria;
create trigger kyc_auditoria_sin_cambios
  before update or delete on ruta.kyc_auditoria
  for each row execute function ruta.kyc_auditoria_inmutable();

drop trigger if exists kyc_auditoria_sin_truncate on ruta.kyc_auditoria;
create trigger kyc_auditoria_sin_truncate
  before truncate on ruta.kyc_auditoria
  for each statement execute function ruta.kyc_auditoria_sin_truncate();

create or replace function ruta.kyc_actor()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select nullif(current_setting('app.usuario_id', true), '')::uuid;
$$;

create or replace function ruta.kyc_es_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, ruta
as $$
  select exists (
    select 1
    from ruta.usuarios u
    where u.id = ruta.kyc_actor()
      and u.activo
      and u.rol = 'admin'
      and current_setting('app.rol', true) = 'admin'
  );
$$;

create or replace function ruta.kyc_estado(p_usuario_id uuid)
returns table (
  estado text,
  solicitud_id uuid,
  intento integer,
  enviado_en timestamptz,
  decidido_en timestamptz,
  motivo_rechazo text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, ruta
as $$
begin
  if ruta.kyc_actor() is distinct from p_usuario_id and not ruta.kyc_es_admin() then
    raise exception 'No puedes consultar la verificación de otra cuenta' using errcode = '42501';
  end if;
  return query
  select s.estado, s.id, s.intento, s.enviado_en, s.decidido_en, s.motivo_rechazo
  from ruta.kyc_solicitudes s
  where s.usuario_id = p_usuario_id
    and s.cancelado_en is null
  order by s.intento desc
  limit 1;
end;
$$;

create or replace function ruta.kyc_iniciar(
  p_usuario_id uuid,
  p_consentimiento_version text,
  p_ip inet,
  p_agente text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := ruta.kyc_actor();
  v_intento integer;
  v_id uuid;
  v_usuario uuid;
begin
  if v_actor is distinct from p_usuario_id then
    raise exception 'No puedes iniciar la verificación de otra cuenta' using errcode = '42501';
  end if;
  select id into v_usuario from ruta.usuarios where id = p_usuario_id and activo for update;
  if v_usuario is null then
    raise exception 'La cuenta no está activa' using errcode = '42501';
  end if;
  if p_consentimiento_version <> '2026-11-26' then
    raise exception 'La versión del consentimiento no es válida' using errcode = '22023';
  end if;
  if exists (
    select 1 from ruta.kyc_solicitudes
    where usuario_id = p_usuario_id
      and cancelado_en is null
      and estado in ('no_enviado', 'pendiente', 'aprobado')
  ) then
    raise exception 'Ya existe una verificación activa' using errcode = '23505';
  end if;

  select coalesce(max(intento), 0) + 1 into v_intento
  from ruta.kyc_solicitudes
  where usuario_id = p_usuario_id;

  insert into ruta.kyc_solicitudes (
    usuario_id, intento, estado, consentimiento_version, consentimiento_en
  ) values (
    p_usuario_id, v_intento, 'no_enviado', p_consentimiento_version, now()
  ) returning id into v_id;

  insert into ruta.kyc_auditoria (solicitud_id, actor_id, accion, detalle, ip, agente)
  values (v_id, v_actor, 'kyc.consentimiento', jsonb_build_object('version', p_consentimiento_version), p_ip, p_agente);
  return v_id;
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

  insert into ruta.kyc_auditoria (solicitud_id, actor_id, accion, detalle)
  values (p_solicitud_id, v_actor, 'kyc.documento_subido', jsonb_build_object('tipo', p_tipo, 'hash', p_hash_sha256));
  return query
    select v_nuevo, null::text
    union all
    select anterior.documento_id, anterior.clave_r2
    from unnest(v_anteriores, v_claves) as anterior(documento_id, clave_r2);
end;
$$;

create or replace function ruta.kyc_enviar(p_usuario_id uuid, p_solicitud_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := ruta.kyc_actor();
  v_estado text;
  v_cancelado timestamptz;
  v_revision text;
begin
  if v_actor is distinct from p_usuario_id then
    raise exception 'No puedes enviar la verificación de otra cuenta' using errcode = '42501';
  end if;
  select estado, cancelado_en into v_estado, v_cancelado
  from ruta.kyc_solicitudes
  where id = p_solicitud_id and usuario_id = p_usuario_id
  for update;
  if v_estado is distinct from 'no_enviado' or v_cancelado is not null then
    raise exception 'La verificación ya fue enviada' using errcode = '42501';
  end if;
  if not exists (
    select 1 from ruta.kyc_documentos
    where solicitud_id = p_solicitud_id and tipo = 'cedula_frente' and eliminado_en is null
  ) or not exists (
    select 1 from ruta.kyc_documentos
    where solicitud_id = p_solicitud_id and tipo = 'selfie' and eliminado_en is null
  ) then
    raise exception 'Faltan la cédula frontal o la selfie' using errcode = '22023';
  end if;

  select encode(sha256(convert_to(string_agg(d.id::text || ':' || d.hash_sha256, ':' order by d.tipo), 'UTF8')), 'hex')
  into v_revision
  from ruta.kyc_documentos d
  where d.solicitud_id = p_solicitud_id and d.eliminado_en is null;

  update ruta.kyc_solicitudes
  set estado = 'pendiente', enviado_en = now(), actualizado_en = now(), revision_documentos = v_revision
  where id = p_solicitud_id;
  insert into ruta.kyc_auditoria (solicitud_id, actor_id, accion, detalle)
  values (p_solicitud_id, v_actor, 'kyc.enviado', jsonb_build_object('revision', v_revision));
end;
$$;

create or replace function ruta.kyc_eliminar(p_usuario_id uuid, p_solicitud_id uuid)
returns table (documento_id uuid, clave_r2 text)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := ruta.kyc_actor();
  v_estado text;
  v_cancelado timestamptz;
begin
  if v_actor is distinct from p_usuario_id then
    raise exception 'No puedes eliminar la verificación de otra cuenta' using errcode = '42501';
  end if;
  select estado, cancelado_en into v_estado, v_cancelado
  from ruta.kyc_solicitudes
  where id = p_solicitud_id and usuario_id = p_usuario_id
  for update;
  if v_estado is null or v_cancelado is not null then
    raise exception 'No encontramos esa verificación' using errcode = 'P0002';
  end if;

  update ruta.kyc_documentos
  set eliminado_en = now(), r2_eliminado_en = null
  where solicitud_id = p_solicitud_id and eliminado_en is null;
  return query
  select d.id, d.clave_r2 from ruta.kyc_documentos d
  where d.solicitud_id = p_solicitud_id and d.eliminado_en = now();

  update ruta.kyc_solicitudes
  set estado = 'no_enviado', enviado_en = null, decidido_en = null, revisor_id = null,
      motivo_rechazo = null, revision_documentos = null, cancelado_en = now(), actualizado_en = now()
  where id = p_solicitud_id;
  if v_estado = 'aprobado' then
    update ruta.usuarios set verificado = false where id = p_usuario_id;
  end if;
  insert into ruta.kyc_auditoria (solicitud_id, actor_id, accion, detalle)
  values (p_solicitud_id, v_actor, 'kyc.eliminado', jsonb_build_object('estado_anterior', v_estado));
end;
$$;

create or replace function ruta.kyc_admin_listado()
returns table (
  solicitud_id uuid,
  usuario_id uuid,
  nombre text,
  ciudad text,
  estado text,
  intento integer,
  enviado_en timestamptz,
  creado_en timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, ruta
as $$
begin
  if not ruta.kyc_es_admin() then
    raise exception 'Sólo administración puede revisar KYC' using errcode = '42501';
  end if;
  return query
  select s.id, s.usuario_id, u.nombre, u.ciudad, s.estado, s.intento, s.enviado_en, s.creado_en
  from ruta.kyc_solicitudes s
  join ruta.usuarios u on u.id = s.usuario_id
  where s.estado <> 'no_enviado'
  order by case when s.estado = 'pendiente' then 0 else 1 end, s.enviado_en nulls last, s.creado_en desc;
end;
$$;

create or replace function ruta.kyc_admin_detalle(p_solicitud_id uuid)
returns table (
  solicitud_id uuid,
  usuario_id uuid,
  nombre text,
  ciudad text,
  estado text,
  intento integer,
  enviado_en timestamptz,
  decidido_en timestamptz,
  motivo_rechazo text,
  revision_documentos text,
  documento_id uuid,
  documento_tipo text,
  documento_bytes integer,
  documento_ancho integer,
  documento_alto integer,
  documento_hash text
)
language plpgsql
stable
security definer
set search_path = pg_catalog, ruta
as $$
begin
  if not ruta.kyc_es_admin() then
    raise exception 'Sólo administración puede revisar KYC' using errcode = '42501';
  end if;
  return query
  select s.id, s.usuario_id, u.nombre, u.ciudad, s.estado, s.intento, s.enviado_en,
         s.decidido_en, s.motivo_rechazo, s.revision_documentos, d.id, d.tipo, d.bytes, d.ancho, d.alto, d.hash_sha256
  from ruta.kyc_solicitudes s
  join ruta.usuarios u on u.id = s.usuario_id
  left join ruta.kyc_documentos d on d.solicitud_id = s.id and d.eliminado_en is null
  where s.id = p_solicitud_id;
end;
$$;

create or replace function ruta.kyc_admin_decidir(
  p_solicitud_id uuid,
  p_decision text,
  p_motivo text,
  p_revision_documentos text,
  p_ip inet,
  p_agente text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := ruta.kyc_actor();
  v_usuario uuid;
  v_estado text;
  v_revision text;
begin
  if not ruta.kyc_es_admin() then
    raise exception 'Sólo administración puede revisar KYC' using errcode = '42501';
  end if;
  if p_decision not in ('aprobado', 'rechazado') then
    raise exception 'La decisión no es válida' using errcode = '22023';
  end if;
  if p_decision = 'rechazado' and (p_motivo is null or char_length(trim(p_motivo)) not between 3 and 500) then
    raise exception 'Explica el rechazo en 3 a 500 caracteres' using errcode = '22023';
  end if;

  select usuario_id, estado, revision_documentos into v_usuario, v_estado, v_revision
  from ruta.kyc_solicitudes where id = p_solicitud_id for update;
  if v_estado is distinct from 'pendiente' then
    raise exception 'La solicitud ya fue decidida' using errcode = '42501';
  end if;
  if v_revision is distinct from p_revision_documentos or not exists (
    select 1 from ruta.kyc_documentos
    where solicitud_id = p_solicitud_id and eliminado_en is null and tipo in ('cedula_frente', 'selfie')
    group by solicitud_id having count(*) = 2
  ) then
    raise exception 'Los documentos cambiaron' using errcode = 'P0004';
  end if;
  if v_usuario = v_actor then
    raise exception 'No puedes aprobar tu propia verificación' using errcode = '42501';
  end if;

  update ruta.kyc_solicitudes
  set estado = p_decision, decidido_en = now(), revisor_id = v_actor,
      motivo_rechazo = case when p_decision = 'rechazado' then trim(p_motivo) else null end,
      actualizado_en = now()
  where id = p_solicitud_id;
  update ruta.usuarios set verificado = (p_decision = 'aprobado') where id = v_usuario;
  insert into ruta.kyc_auditoria (
    solicitud_id, actor_id, accion, detalle, ip, agente
  ) values (
    p_solicitud_id, v_actor, 'kyc.' || p_decision,
    jsonb_build_object('revision', p_revision_documentos) ||
      case when p_decision = 'rechazado' then jsonb_build_object('motivo', trim(p_motivo)) else '{}'::jsonb end,
    p_ip, p_agente
  );
end;
$$;

create or replace function ruta.kyc_documento_descarga(p_actor_id uuid, p_documento_id uuid)
returns table (clave_r2 text, mime text, bytes integer)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_actor uuid := ruta.kyc_actor();
begin
  if v_actor is distinct from p_actor_id then
    raise exception 'No puedes descargar documentos de otra cuenta' using errcode = '42501';
  end if;
  return query
  select d.clave_r2, d.mime, d.bytes
  from ruta.kyc_documentos d
  join ruta.kyc_solicitudes s on s.id = d.solicitud_id
  where d.id = p_documento_id
    and d.eliminado_en is null
    and (s.usuario_id = v_actor or ruta.kyc_es_admin());
  insert into ruta.kyc_auditoria (solicitud_id, actor_id, accion, detalle)
  select d.solicitud_id, v_actor, 'kyc.documento_descargado', jsonb_build_object('documento', d.id)
  from ruta.kyc_documentos d
  join ruta.kyc_solicitudes s on s.id = d.solicitud_id
  where d.id = p_documento_id
    and d.eliminado_en is null
    and (s.usuario_id = v_actor or ruta.kyc_es_admin());
end;
$$;

create or replace function ruta.kyc_r2_eliminado(p_documento_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
begin
  update ruta.kyc_documentos
  set r2_eliminado_en = now()
  where id = p_documento_id and eliminado_en is not null and r2_eliminado_en is null;
end;
$$;

create or replace function ruta.kyc_expirados()
returns table (documento_id uuid, clave_r2 text)
language plpgsql
security definer
set search_path = pg_catalog, ruta
as $$
declare
  v_solicitud uuid;
  v_estado text;
begin
  return query
  select d.id, d.clave_r2 from ruta.kyc_documentos d
  where d.eliminado_en is not null and d.r2_eliminado_en is null;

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
    for update of s skip locked
  loop
    return query
    select d.id, d.clave_r2 from ruta.kyc_documentos d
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

revoke all on function ruta.kyc_actor() from public;
revoke all on function ruta.kyc_es_admin() from public;
revoke all on function ruta.kyc_estado(uuid) from public;
revoke all on function ruta.kyc_iniciar(uuid, text, inet, text) from public;
revoke all on function ruta.kyc_registrar_documento(uuid, uuid, text, text, integer, integer, integer, text) from public;
revoke all on function ruta.kyc_enviar(uuid, uuid) from public;
revoke all on function ruta.kyc_eliminar(uuid, uuid) from public;
revoke all on function ruta.kyc_admin_listado() from public;
revoke all on function ruta.kyc_admin_detalle(uuid) from public;
revoke all on function ruta.kyc_admin_decidir(uuid, text, text, text, inet, text) from public;
revoke all on function ruta.kyc_documento_descarga(uuid, uuid) from public;
revoke all on function ruta.kyc_r2_eliminado(uuid) from public;
revoke all on function ruta.kyc_expirados() from public;
revoke all on function ruta.kyc_auditoria_inmutable() from public;
revoke all on function ruta.kyc_auditoria_sin_truncate() from public;

grant execute on function ruta.kyc_actor() to ruta_app;
grant execute on function ruta.kyc_es_admin() to ruta_app;
grant execute on function ruta.kyc_estado(uuid) to ruta_app;
grant execute on function ruta.kyc_iniciar(uuid, text, inet, text) to ruta_app;
grant execute on function ruta.kyc_registrar_documento(uuid, uuid, text, text, integer, integer, integer, text) to ruta_app;
grant execute on function ruta.kyc_enviar(uuid, uuid) to ruta_app;
grant execute on function ruta.kyc_eliminar(uuid, uuid) to ruta_app;
grant execute on function ruta.kyc_admin_listado() to ruta_app;
grant execute on function ruta.kyc_admin_detalle(uuid) to ruta_app;
grant execute on function ruta.kyc_admin_decidir(uuid, text, text, text, inet, text) to ruta_app;
grant execute on function ruta.kyc_documento_descarga(uuid, uuid) to ruta_app;
grant execute on function ruta.kyc_r2_eliminado(uuid) to ruta_app;
grant execute on function ruta.kyc_expirados() to ruta_app;
