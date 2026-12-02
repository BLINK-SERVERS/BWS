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

revoke all on function ruta.registrar_borrado_archivo(text, text) from public;
revoke all on function ruta.registrar_borrado_archivo(text, text) from ruta_app;
