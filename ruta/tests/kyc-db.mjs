import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import pg from "pg";

const archivoConfig = process.env.RUTA_NEON_FILE ?? "/home/prodz/.config/ruta/neon-social-kyc-test.json";
const modo = (await stat(archivoConfig)).mode & 0o777;
if (modo !== 0o600) throw new Error("La configuración local de Neon debe tener permisos 0600.");
const config = JSON.parse(await readFile(archivoConfig, "utf8"));
if (config.branchId !== "br-small-cake-be04aeih" || !config.ownerDirect || !config.appPassword) {
  throw new Error("Esta prueba sólo admite la rama Neon temporal social-kyc-test.");
}

const uriOwner = new URL(config.ownerDirect);
if (uriOwner.hostname.includes("-pooler")) throw new Error("La prueba requiere una conexión directa, sin pooler.");
uriOwner.searchParams.set("sslmode", "verify-full");
const uriApp = new URL(uriOwner);
uriApp.username = "ruta_app";
uriApp.password = config.appPassword;

const owner = new pg.Client({ connectionString: uriOwner.toString(), connectionTimeoutMillis: 10_000 });
const app = new pg.Client({ connectionString: uriApp.toString(), application_name: "ruta_kyc_test", connectionTimeoutMillis: 10_000 });
const reservas = new pg.Client({ connectionString: uriApp.toString(), application_name: "ruta_kyc_reserve_test", connectionTimeoutMillis: 10_000 });
const sufijo = `${Date.now()}-${randomUUID()}`;
const ids = [];
const roles = new Map();
const clavesR2 = new Set();

async function crearUsuario(rol, etiqueta) {
  const usuario = `kyc_${etiqueta}_${randomUUID().slice(0, 8)}`.toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 30);
  const resultado = await owner.query("select ruta.registrar($1, $2, $3, $4, $5) as id", [
    `kyc-${etiqueta}-${sufijo}@example.test`,
    "test$sin-acceso$normal",
    `Prueba KYC ${etiqueta}`,
    "Maracaibo",
    usuario,
  ]);
  if (rol === "admin") await owner.query("update ruta.usuarios set rol = 'admin' where id = $1", [resultado.rows[0].id]);
  ids.push(resultado.rows[0].id);
  roles.set(resultado.rows[0].id, rol);
  return resultado.rows[0].id;
}

async function reservarCarga(usuarioId, solicitudId, tipo, fila) {
  await reservas.query("select set_config('app.usuario_id', $1, false), set_config('app.rol', $2, false)", [usuarioId, roles.get(usuarioId)]);
  return reservas.query("select ruta.kyc_reservar_carga($1, $2, $3, $4) as id", [usuarioId, solicitudId, tipo, fila]);
}

async function como(usuarioId, rol, accion) {
  await app.query("begin");
  await app.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [usuarioId, rol]);
  try {
    const resultado = await accion();
    await app.query("commit");
    return resultado;
  } catch (error) {
    await app.query("rollback");
    throw error;
  }
}

async function errorDe(operacion, codigo) {
  let capturado;
  try {
    await operacion();
  } catch (error) {
    capturado = error;
  }
  assert.ok(capturado, "La operación debía fallar.");
  assert.equal(capturado.code, codigo);
}

function clave(solicitudId, intento, tipo) {
  return `kyc/${solicitudId}/${intento}/${tipo}/${randomUUID()}.jpg`;
}

function hash() {
  return createHash("sha256").update(randomUUID()).digest("hex");
}

async function documento(usuarioId, solicitudId, intento, tipo) {
  const fila = clave(solicitudId, intento, tipo);
  clavesR2.add(fila);
  await reservarCarga(usuarioId, solicitudId, tipo, fila);
  await app.query("begin");
  await app.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [usuarioId, roles.get(usuarioId)]);
  try {
    await app.query("select ruta.kyc_bloquear_carga($1, $2, $3, $4)", [usuarioId, solicitudId, tipo, fila]);
    const resultado = await app.query("select * from ruta.kyc_registrar_documento($1, $2, $3, $4, $5, $6, $7, $8)", [
      usuarioId,
      solicitudId,
      tipo,
      fila,
      480_000,
      640,
      480,
      hash(),
    ]);
    await app.query("commit");
    return { ...resultado.rows[0], clave: fila, rows: resultado.rows };
  } catch (error) {
    await app.query("rollback");
    throw error;
  }
}

try {
  await owner.connect();
  await app.connect();
  await reservas.connect();
  const particular = await crearUsuario("particular", "particular");
  const intruso = await crearUsuario("particular", "intruso");
  const carrera = await crearUsuario("particular", "carrera");
  const admin = await crearUsuario("admin", "admin");

  await errorDe(() => como(intruso, "particular", () => app.query("select * from ruta.kyc_estado($1)", [particular])), "42501");
  await errorDe(() => como(intruso, "particular", () => app.query("select * from ruta.kyc_admin_listado()")), "42501");
  await errorDe(() => como(particular, "particular", () => app.query("select * from ruta.kyc_documentos")), "42501");
  await errorDe(() => como(particular, "particular", () => app.query("select * from ruta.archivos_r2_outbox")), "42501");
  await errorDe(() => app.query("select ruta.registrar_borrado_archivo($1, 'kyc')", [`kyc/${randomUUID()}`]), "42501");

  const solicitud = await como(particular, "particular", async () => {
    const resultado = await app.query("select ruta.kyc_iniciar($1, '2026-11-26', '192.0.2.1', 'prueba-kyc') as id", [particular]);
    return resultado.rows[0].id;
  });
  await errorDe(() => como(particular, "particular", () => app.query("select ruta.kyc_iniciar($1, '2026-11-26', null, null)", [particular])), "23505");
  await errorDe(() => documento(intruso, solicitud, 1, "cedula_frente"), "42501");

  const solicitudHuerfana = await como(intruso, "particular", async () => {
    const resultado = await app.query("select ruta.kyc_iniciar($1, '2026-11-26', null, null) as id", [intruso]);
    return resultado.rows[0].id;
  });
  const claveHuerfana = clave(solicitudHuerfana, 1, "selfie");
  clavesR2.add(claveHuerfana);
  const reservaHuerfana = await reservarCarga(intruso, solicitudHuerfana, "selfie", claveHuerfana);
  const archivoHuerfanoId = reservaHuerfana.rows[0].id;
  assert.ok(archivoHuerfanoId);
  const reservaPendiente = await owner.query("select operacion, estado from ruta.archivos_r2_outbox where id = $1", [archivoHuerfanoId]);
  assert.deepEqual(reservaPendiente.rows[0], { operacion: "cargar", estado: "pendiente" });
  await owner.query("update ruta.archivos_r2_outbox set disponible_en = now() - interval '1 minute' where id = $1", [archivoHuerfanoId]);
  await owner.query("begin");
  try {
    await owner.query(`
      update ruta.archivos_r2_outbox
      set disponible_en = now() + interval '1 hour'
      where id <> $1
        and estado = 'pendiente'
        and disponible_en <= now()
    `, [archivoHuerfanoId]);
    await owner.query(`
      update ruta.archivos_r2_outbox
      set bloqueado_hasta = now() + interval '1 hour'
      where id <> $1
        and estado = 'procesando'
        and bloqueado_hasta <= now()
    `, [archivoHuerfanoId]);
    const conciliacion = await owner.query("select * from ruta.conciliar_archivos(1)");
    assert.deepEqual(conciliacion.rows, [{ archivo_id: archivoHuerfanoId, clave_r2: claveHuerfana, uso: "kyc" }]);
    const cargaProcesando = await owner.query("select operacion, estado from ruta.archivos_r2_outbox where id = $1", [archivoHuerfanoId]);
    assert.deepEqual(cargaProcesando.rows[0], { operacion: "borrar", estado: "procesando" });
    const conciliacionTerminada = await owner.query("select ruta.terminar_conciliacion_archivo($1, true) as terminado", [archivoHuerfanoId]);
    assert.equal(conciliacionTerminada.rows[0].terminado, true);
    const cargaBorrada = await owner.query("select estado from ruta.archivos_r2_outbox where id = $1", [archivoHuerfanoId]);
    assert.deepEqual(cargaBorrada.rows[0], { estado: "borrado" });
  } finally {
    await owner.query("rollback");
  }

  const claveSinReserva = clave(solicitudHuerfana, 1, "cedula_frente");
  clavesR2.add(claveSinReserva);
  await errorDe(() => como(intruso, "particular", () => app.query("select * from ruta.kyc_registrar_documento($1, $2, $3, $4, $5, $6, $7, $8)", [
    intruso,
    solicitudHuerfana,
    "cedula_frente",
    claveSinReserva,
    480_000,
    640,
    480,
    hash(),
  ])), "40001");
  const documentosSinReserva = await owner.query("select count(*)::integer as total from ruta.kyc_documentos where solicitud_id = $1 and eliminado_en is null", [solicitudHuerfana]);
  assert.equal(documentosSinReserva.rows[0].total, 0);

  const claveInvalida = `kyc/${solicitudHuerfana}/1/selfie/${randomUUID()}.png`;
  clavesR2.add(claveInvalida);
  await errorDe(() => reservarCarga(intruso, solicitudHuerfana, "selfie", claveInvalida), "22023");
  await errorDe(() => app.query("select ruta.registrar_carga_archivo($1, 'kyc')", [`kyc/${randomUUID()}`]), "23514");

  const solicitudCarrera = await como(carrera, "particular", async () =>
    (await app.query("select ruta.kyc_iniciar($1, '2026-11-26', null, null) as id", [carrera])).rows[0].id
  );
  const claveCarrera = clave(solicitudCarrera, 1, "cedula_frente");
  clavesR2.add(claveCarrera);
  const reservaCarrera = await reservarCarga(carrera, solicitudCarrera, "cedula_frente", claveCarrera);
  await owner.query("update ruta.archivos_r2_outbox set disponible_en = now() - interval '1 minute' where id = $1", [reservaCarrera.rows[0].id]);
  await app.query("begin");
  await app.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [carrera, "particular"]);
  await app.query("select ruta.kyc_bloquear_carga($1, $2, $3, $4)", [carrera, solicitudCarrera, "cedula_frente", claveCarrera]);
  await owner.query("begin");
  try {
    await owner.query(`
      update ruta.archivos_r2_outbox
      set disponible_en = now() + interval '1 hour'
      where clave_r2 <> $1 and estado = 'pendiente' and disponible_en <= now()
    `, [claveCarrera]);
    await owner.query(`
      update ruta.archivos_r2_outbox
      set bloqueado_hasta = now() + interval '1 hour'
      where clave_r2 <> $1 and estado = 'procesando' and bloqueado_hasta <= now()
    `, [claveCarrera]);
    const durantePut = await owner.query("select * from ruta.conciliar_archivos(1)");
    assert.deepEqual(durantePut.rows, []);
  } finally {
    await owner.query("rollback");
  }
  await app.query("rollback");
  await owner.query("begin");
  try {
    await owner.query(`
      update ruta.archivos_r2_outbox
      set disponible_en = now() + interval '1 hour'
      where clave_r2 <> $1 and estado = 'pendiente' and disponible_en <= now()
    `, [claveCarrera]);
    await owner.query(`
      update ruta.archivos_r2_outbox
      set bloqueado_hasta = now() + interval '1 hour'
      where clave_r2 <> $1 and estado = 'procesando' and bloqueado_hasta <= now()
    `, [claveCarrera]);
    const despuesPut = await owner.query("select * from ruta.conciliar_archivos(1)");
    assert.deepEqual(despuesPut.rows, [{ archivo_id: reservaCarrera.rows[0].id, clave_r2: claveCarrera, uso: "kyc" }]);
    await owner.query("select ruta.terminar_conciliacion_archivo($1, true)", [reservaCarrera.rows[0].id]);
  } finally {
    await owner.query("rollback");
  }
  await owner.query("update ruta.archivos_r2_outbox set operacion = 'borrar', estado = 'borrado', completado_en = now() where id = $1", [reservaCarrera.rows[0].id]);
  await errorDe(() => como(carrera, "particular", () => app.query("select ruta.kyc_bloquear_carga($1, $2, $3, $4)", [carrera, solicitudCarrera, "cedula_frente", claveCarrera])), "40001");
  await errorDe(() => como(carrera, "particular", () => app.query("select ruta.kyc_descartar_carga($1, $2, $3, $4)", [carrera, solicitudCarrera, "cedula_frente", claveCarrera])), "40001");
  const tumbaCarrera = await owner.query("select operacion, estado from ruta.archivos_r2_outbox where clave_r2 = $1", [claveCarrera]);
  assert.deepEqual(tumbaCarrera.rows[0], { operacion: "borrar", estado: "borrado" });

  const frente = await documento(particular, solicitud, 1, "cedula_frente");
  const reemplazo = await documento(particular, solicitud, 1, "cedula_frente");
  assert.equal(reemplazo.rows.length, 2);
  assert.equal(reemplazo.rows[1].documento_id, frente.documento_id);
  assert.equal(reemplazo.rows[1].clave_r2, frente.clave);
  const versiones = await owner.query("select eliminado_en, r2_eliminado_en from ruta.kyc_documentos where id = $1", [frente.documento_id]);
  assert.ok(versiones.rows[0].eliminado_en);
  assert.equal(versiones.rows[0].r2_eliminado_en, null);
  await errorDe(() => como(intruso, "particular", () => app.query("select ruta.kyc_r2_eliminado($1, $2)", [intruso, frente.documento_id])), "42501");
  await errorDe(() => como(intruso, "particular", () => app.query("select ruta.kyc_descartar_carga($1, $2, $3, $4)", [particular, solicitud, "cedula_frente", frente.clave])), "42501");
  await errorDe(() => como(particular, "particular", () => app.query("select ruta.kyc_descartar_carga($1, $2, $3, $4)", [particular, solicitud, "cedula_frente", reemplazo.clave])), "42501");
  await como(particular, "particular", () => app.query("select ruta.kyc_r2_eliminado($1, $2)", [particular, frente.documento_id]));

  await documento(particular, solicitud, 1, "selfie");
  await como(particular, "particular", async () => {
    await app.query("select ruta.kyc_enviar($1, $2)", [particular, solicitud]);
    const estado = await app.query("select * from ruta.kyc_estado($1)", [particular]);
    assert.equal(estado.rows[0].estado, "pendiente");
  });
  const revision = (await owner.query(
    "select revision_documentos from ruta.kyc_solicitudes where id = $1",
    [solicitud],
  )).rows[0].revision_documentos;
  assert.match(revision, /^[0-9a-f]{64}$/);
  await errorDe(() => documento(particular, solicitud, 1, "selfie"), "42501");

  const detalle = await como(admin, "admin", () => app.query("select * from ruta.kyc_admin_detalle($1)", [solicitud]));
  assert.equal(detalle.rows[0].revision_documentos, revision);
  assert.equal(detalle.rows.filter((fila) => fila.documento_id).length, 2);
  assert.ok(detalle.rows.filter((fila) => fila.documento_id).every((fila) => /^[0-9a-f]{64}$/.test(fila.documento_hash)));
  await errorDe(() => como(admin, "admin", () => app.query("select ruta.kyc_admin_decidir($1, 'aprobado', null, $2, null, null)", [solicitud, "0".repeat(64)])), "P0004");
  await como(admin, "admin", () => app.query("select ruta.kyc_admin_decidir($1, 'aprobado', null, $2, '192.0.2.2', 'prueba-admin')", [solicitud, revision]));
  const aprobado = await owner.query("select verificado from ruta.usuarios where id = $1", [particular]);
  assert.equal(aprobado.rows[0].verificado, true);

  const solicitudAdmin = await como(admin, "admin", async () => (await app.query("select ruta.kyc_iniciar($1, '2026-11-26', null, null) as id", [admin])).rows[0].id);
  await documento(admin, solicitudAdmin, 1, "cedula_frente");
  await documento(admin, solicitudAdmin, 1, "selfie");
  await como(admin, "admin", async () => {
    await app.query("select ruta.kyc_enviar($1, $2)", [admin, solicitudAdmin]);
  });
  const revisionAdmin = (await owner.query("select revision_documentos from ruta.kyc_solicitudes where id = $1", [solicitudAdmin])).rows[0].revision_documentos;
  await errorDe(() => como(admin, "admin", async () => {
    await app.query("select ruta.kyc_admin_decidir($1, 'aprobado', null, $2, null, null)", [solicitudAdmin, revisionAdmin]);
  }), "42501");

  const eliminados = await como(particular, "particular", () => app.query("select * from ruta.kyc_eliminar($1, $2)", [particular, solicitud]));
  assert.equal(eliminados.rows.length, 2);
  await como(particular, "particular", async () => {
    for (const fila of eliminados.rows) await app.query("select ruta.kyc_r2_eliminado($1, $2)", [particular, fila.documento_id]);
  });
  const desverificado = await owner.query("select verificado from ruta.usuarios where id = $1", [particular]);
  assert.equal(desverificado.rows[0].verificado, false);
  await errorDe(() => documento(particular, solicitud, 1, "selfie"), "42501");

  const borrador = await como(particular, "particular", async () => (await app.query("select ruta.kyc_iniciar($1, '2026-11-26', null, null) as id", [particular])).rows[0].id);
  const documentoBorrador = await documento(particular, borrador, 2, "cedula_frente");
  await owner.query("update ruta.kyc_solicitudes set creado_en = now() - interval '25 hours' where id = $1", [borrador]);
  await owner.query("begin");
  try {
    const expirados = await owner.query("select * from ruta.kyc_expirados()");
    assert.ok(expirados.rows.some((fila) => fila.documento_id === documentoBorrador.documento_id));
    const borradorCancelado = await owner.query("select cancelado_en from ruta.kyc_solicitudes where id = $1", [borrador]);
    assert.ok(borradorCancelado.rows[0].cancelado_en);
    for (const fila of expirados.rows) {
      await owner.query("select set_config('app.usuario_id', $1, true)", [fila.usuario_id]);
      await owner.query("select ruta.kyc_r2_eliminado($1, $2)", [fila.usuario_id, fila.documento_id]);
    }
  } finally {
    await owner.query("rollback");
  }

  const usuarioRechazo = await crearUsuario("particular", "rechazo");
  const rechazo = await como(usuarioRechazo, "particular", async () => (await app.query("select ruta.kyc_iniciar($1, '2026-11-26', null, null) as id", [usuarioRechazo])).rows[0].id);
  await documento(usuarioRechazo, rechazo, 1, "cedula_frente");
  await documento(usuarioRechazo, rechazo, 1, "selfie");
  await como(usuarioRechazo, "particular", async () => {
    await app.query("select ruta.kyc_enviar($1, $2)", [usuarioRechazo, rechazo]);
  });
  const revisionRechazo = (await owner.query("select revision_documentos from ruta.kyc_solicitudes where id = $1", [rechazo])).rows[0].revision_documentos;
  await como(admin, "admin", () => app.query("select ruta.kyc_admin_decidir($1, 'rechazado', 'La foto está borrosa', $2, null, null)", [rechazo, revisionRechazo]));
  await owner.query("begin");
  try {
    await owner.query("alter table ruta.kyc_auditoria disable trigger kyc_auditoria_sin_cambios");
    await errorDe(() => owner.query("delete from ruta.usuarios where id = $1", [admin]), "23001");
  } finally {
    await owner.query("rollback");
  }
  await owner.query("update ruta.kyc_solicitudes set decidido_en = now() - interval '31 days' where id = $1", [rechazo]);
  await owner.query("begin");
  try {
    const idsRechazo = new Set((await owner.query("select id from ruta.kyc_documentos where solicitud_id = $1", [rechazo])).rows.map((fila) => fila.id));
    const rechazoExpirado = await owner.query("select * from ruta.kyc_expirados()");
    assert.equal(rechazoExpirado.rows.filter((fila) => idsRechazo.has(fila.documento_id)).length, 2);
    const estadoRechazo = await owner.query("select estado from ruta.kyc_solicitudes where id = $1", [rechazo]);
    assert.equal(estadoRechazo.rows[0].estado, "rechazado");
    for (const fila of rechazoExpirado.rows) {
      await owner.query("select set_config('app.usuario_id', $1, true)", [fila.usuario_id]);
      await owner.query("select ruta.kyc_r2_eliminado($1, $2)", [fila.usuario_id, fila.documento_id]);
    }
  } finally {
    await owner.query("rollback");
  }

  const auditoria = await owner.query("select id from ruta.kyc_auditoria where solicitud_id = $1 limit 1", [solicitud]);
  await assert.rejects(owner.query("update ruta.kyc_auditoria set detalle = '{}' where id = $1", [auditoria.rows[0].id]), /append-only/);

  console.log("KYC DB: permisos, versiones, revisión, autoaprobación, borrado y retención correctos.");
} finally {
  try {
    if (ids.length > 0) {
      await owner.query("begin");
      try {
        // La limpieza sintética sí puede retirar la auditoría; la prueba ya comprobó su inmutabilidad.
        await owner.query("alter table ruta.kyc_auditoria disable trigger kyc_auditoria_sin_cambios");
        await owner.query("delete from ruta.archivos_r2_outbox where clave_r2 = any($1::text[])", [[...clavesR2]]);
        await owner.query("delete from ruta.kyc_solicitudes where usuario_id = any($1::uuid[]) or revisor_id = any($1::uuid[])", [ids]);
        await owner.query("delete from ruta.usuarios where id = any($1::uuid[])", [ids]);
        await owner.query("alter table ruta.kyc_auditoria enable trigger kyc_auditoria_sin_cambios");
        await owner.query("commit");
      } catch (error) {
        await owner.query("rollback");
        throw error;
      }
    }
  } finally {
    await Promise.allSettled([owner.end(), app.end(), reservas.end()]);
  }
}
