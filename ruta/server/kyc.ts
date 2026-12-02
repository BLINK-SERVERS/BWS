import { createHash } from "node:crypto";
import type { Client } from "pg";
import { bucketDe, leerImagen } from "./archivos";
import { type Usuario, clienteDe, consultarLimite, consultarSesion } from "./db";
import { ErrorHttp, agenteDe, codigoPostgres, cookiesDe, exigirOrigen, hashLimite, ipDe, json, leerJson } from "./http";
import { nombreCookie } from "./sesion";

const VERSION_CONSENTIMIENTO = "2026-11-26";
const MAXIMO_JPEG = 5 * 1024 * 1024;
const MAXIMO_PIXELES = 12_000_000;
const TIPOS = new Set(["cedula_frente", "cedula_reverso", "selfie"]);

interface EstadoKyc {
  estado: string;
  solicitud_id: string;
  intento: number;
  enviado_en: string | null;
  decidido_en: string | null;
  motivo_rechazo: string | null;
}

interface DocumentoKyc {
  documento_id?: string;
  clave_r2: string;
  mime: string;
  bytes: number;
  usuario_id?: string;
}

interface DocumentoR2 {
  documento_id: string;
  clave_r2: string;
}

interface SesionKyc {
  cliente: Client;
  usuario: Usuario;
}

function esUuid(valor: string | null): valor is string {
  return valor !== null && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(valor);
}

function tokenSesion(peticion: Request, env: Env): string | null {
  const token = cookiesDe(peticion)[nombreCookie(env.ENTORNO === "local")];
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function errorLimite(expira: string): ErrorHttp {
  const segundos = Math.max(1, Math.ceil((new Date(expira).getTime() - Date.now()) / 1000));
  return new ErrorHttp(429, "Espera un momento antes de volver a intentarlo.", "limite", { "retry-after": String(segundos) });
}

async function limitar(cliente: Client, accion: string, usuarioId: string, maximo: number, ventana: number): Promise<void> {
  const limite = await consultarLimite(cliente, hashLimite(`kyc:${accion}:${usuarioId}`), maximo, ventana);
  if (!limite.permitido) throw errorLimite(limite.expira);
}

async function abrirSesion(peticion: Request, env: Env, mutacion: boolean): Promise<SesionKyc> {
  if (mutacion) exigirOrigen(peticion, env.ENTORNO, env.APP_ORIGEN);
  const token = tokenSesion(peticion, env);
  if (!token) throw new ErrorHttp(401, "Inicia sesión para continuar.", "sesion");
  const cliente = clienteDe(env);
  try {
    await cliente.connect();
    const usuario = await consultarSesion(cliente, createHash("sha256").update(token).digest("hex"));
    if (!usuario) throw new ErrorHttp(401, "Tu sesión venció. Inicia sesión de nuevo.", "sesion");
    await cliente.query("begin");
    await cliente.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [usuario.id, usuario.rol]);
    return { cliente, usuario };
  } catch (error) {
    try {
      await cliente.query("rollback");
    } catch {
      // La conexión se cierra abajo.
    }
    await cliente.end();
    throw error;
  }
}

async function finalizarSesion(sesion: SesionKyc, exito: boolean): Promise<void> {
  try {
    await sesion.cliente.query(exito ? "commit" : "rollback");
  } finally {
    await sesion.cliente.end();
  }
}

async function eliminarDocumentoR2(env: Env, cliente: Client, actorId: string, documento: DocumentoR2): Promise<void> {
  try {
    await cliente.query("begin");
    await cliente.query("select set_config('app.usuario_id', $1, true)", [actorId]);
    await bucketDe(env).delete(documento.clave_r2);
    await cliente.query("select ruta.kyc_r2_eliminado($1, $2)", [actorId, documento.documento_id]);
    await cliente.query("commit");
  } catch (error) {
    try {
      await cliente.query("rollback");
    } catch {
      // La conexión se cierra al terminar la limpieza.
    }
    throw error;
  }
}

async function limpiarDocumentosKyc(env: Env, actorId: string, documentos: readonly DocumentoR2[]): Promise<void> {
  if (documentos.length === 0) return;
  const cliente = clienteDe(env);
  try {
    await cliente.connect();
    for (const documento of documentos) {
      try {
        await eliminarDocumentoR2(env, cliente, actorId, documento);
      } catch {
        console.error("kyc.limpieza_inmediata_fallida", { documentoId: documento.documento_id });
      }
    }
  } catch {
    return;
  } finally {
    try {
      await cliente.end();
    } catch {
      return;
    }
  }
}

function traducir(error: unknown): never {
  const codigo = codigoPostgres(error);
  if (codigo === "23505") throw new ErrorHttp(409, "Ya existe una verificación activa.", "kyc_activa");
  if (codigo === "42501") throw new ErrorHttp(403, "No puedes realizar esta acción.", "permiso");
  if (codigo === "22023") throw new ErrorHttp(400, "Revisa los datos de la verificación.", "datos");
  if (codigo === "P0002") throw new ErrorHttp(404, "No encontramos esa verificación.", "no_encontrado");
  if (codigo === "P0004") throw new ErrorHttp(409, "Los documentos cambiaron. Vuelve a abrir la solicitud.", "kyc_cambiada");
  if (codigo === "40001") throw new ErrorHttp(409, "No pudimos registrar el documento. Vuelve a intentarlo.", "kyc_carga");
  throw error;
}

function objetoJson(valor: unknown): Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor) ? valor as Record<string, unknown> : {};
}

function solicitudDe(valor: unknown): string {
  if (typeof valor !== "string" || !esUuid(valor)) {
    throw new ErrorHttp(400, "La verificación no es válida.", "solicitud");
  }
  return valor;
}

async function estadoActual(cliente: Client, usuarioId: string): Promise<EstadoKyc> {
  const resultado = await cliente.query<EstadoKyc>("select * from ruta.kyc_estado($1)", [usuarioId]);
  return resultado.rows[0] ?? {
    estado: "no_enviado",
    solicitud_id: "",
    intento: 0,
    enviado_en: null,
    decidido_en: null,
    motivo_rechazo: null,
  };
}

export async function consultarKyc(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, false);
  let exito = false;
  try {
    const estado = await estadoActual(sesion.cliente, sesion.usuario.id);
    exito = true;
    return json({
      estado: estado.estado,
      solicitudId: estado.solicitud_id || null,
      intento: estado.intento,
      enviadoEn: estado.enviado_en,
      decididoEn: estado.decidido_en,
      motivoRechazo: estado.motivo_rechazo,
      consentimientoVersion: VERSION_CONSENTIMIENTO,
    });
  } finally {
    await finalizarSesion(sesion, exito);
  }
}

export async function consentirKyc(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, true);
  let exito = false;
  try {
    await limitar(sesion.cliente, "consentimiento", sesion.usuario.id, 10, 60 * 60);
    const datos = objetoJson(await leerJson(peticion));
    if (datos.version !== VERSION_CONSENTIMIENTO) {
      throw new ErrorHttp(400, "Revisa el consentimiento y vuelve a intentarlo.", "consentimiento");
    }
    try {
      const resultado = await sesion.cliente.query<{ id: string }>("select ruta.kyc_iniciar($1, $2, $3::inet, $4) as id", [
        sesion.usuario.id,
        VERSION_CONSENTIMIENTO,
        ipDe(peticion),
        agenteDe(peticion),
      ]);
      exito = true;
      return json({ solicitudId: resultado.rows[0].id, estado: "no_enviado" }, 201);
    } catch (error) {
      traducir(error);
    }
  } finally {
    await finalizarSesion(sesion, exito);
  }
}

export async function subirDocumentoKyc(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, true);
  let exito = false;
  let anteriores: DocumentoR2[] = [];
  try {
    await limitar(sesion.cliente, "documentos", sesion.usuario.id, 12, 10 * 60);
    const url = new URL(peticion.url);
    const solicitudId = solicitudDe(url.searchParams.get("solicitud"));
    const tipo = url.searchParams.get("tipo");
    if (!tipo || !TIPOS.has(tipo)) throw new ErrorHttp(400, "El tipo de documento no es válido.", "tipo");
    const estado = await estadoActual(sesion.cliente, sesion.usuario.id);
    if (estado.solicitud_id !== solicitudId || estado.estado !== "no_enviado") {
      throw new ErrorHttp(409, "Esta verificación ya no admite documentos.", "kyc_cerrada");
    }
    const imagen = await leerImagen(peticion, {
      formatos: ["jpeg"],
      maxBytes: MAXIMO_JPEG,
      minAncho: 640,
      minAlto: 480,
      maxPixeles: MAXIMO_PIXELES,
      normalizarJpeg: true,
    });
    const clave = `kyc/${solicitudId}/${estado.intento}/${tipo}/${crypto.randomUUID()}.jpg`;
    const hash = createHash("sha256").update(imagen.datos).digest("hex");
    await sesion.cliente.query("select ruta.kyc_reservar_carga($1, $2, $3, $4)", [sesion.usuario.id, solicitudId, tipo, clave]);
    // La reserva debe quedar firme antes del PUT para que el cron elimine objetos huérfanos.
    await sesion.cliente.query("commit");
    await sesion.cliente.query("begin");
    await sesion.cliente.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [sesion.usuario.id, sesion.usuario.rol]);
    try {
      await sesion.cliente.query("select ruta.kyc_bloquear_carga($1, $2, $3, $4)", [sesion.usuario.id, solicitudId, tipo, clave]);
      // El lock de la reserva impide que la conciliación borre la clave durante el PUT.
      const objeto = await bucketDe(env).put(clave, imagen.datos, {
        onlyIf: { etagDoesNotMatch: "*" },
        httpMetadata: { contentType: "image/jpeg", contentDisposition: "attachment" },
        customMetadata: { solicitudId, tipo },
      });
      if (!objeto) throw new ErrorHttp(409, "No pudimos registrar el documento. Vuelve a intentarlo.", "kyc_carga");
      const resultado = await sesion.cliente.query<{ documento_id: string; clave_r2: string | null }>(
        "select * from ruta.kyc_registrar_documento($1, $2, $3, $4, $5, $6, $7, $8)",
        [sesion.usuario.id, solicitudId, tipo, clave, imagen.bytes, imagen.ancho, imagen.alto, hash],
      );
      exito = true;
      anteriores = resultado.rows.slice(1).flatMap((anterior) => anterior.clave_r2
        ? [{ documento_id: anterior.documento_id, clave_r2: anterior.clave_r2 }]
        : []);
      return json({ documentoId: resultado.rows[0].documento_id, ancho: imagen.ancho, alto: imagen.alto }, 201);
    } catch (error) {
      await sesion.cliente.query("rollback");
      try {
        await sesion.cliente.query("begin");
        await sesion.cliente.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [sesion.usuario.id, sesion.usuario.rol]);
        await sesion.cliente.query("select ruta.kyc_descartar_carga($1, $2, $3, $4)", [sesion.usuario.id, solicitudId, tipo, clave]);
        await sesion.cliente.query("commit");
      } catch {
        console.error("kyc.reencolado_fallido", { solicitudId, tipo });
        await sesion.cliente.query("rollback").catch(() => undefined);
      }
      try {
        await bucketDe(env).delete(clave);
      } catch {
        // La tumba durable reintenta el borrado si falla este intento inmediato.
      }
      traducir(error);
    }
  } finally {
    await finalizarSesion(sesion, exito);
    await limpiarDocumentosKyc(env, sesion.usuario.id, anteriores);
  }
}

export async function enviarKyc(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, true);
  let exito = false;
  try {
    await limitar(sesion.cliente, "envio", sesion.usuario.id, 10, 60 * 60);
    const solicitudId = solicitudDe(objetoJson(await leerJson(peticion)).solicitudId);
    try {
      await sesion.cliente.query("select ruta.kyc_enviar($1, $2)", [sesion.usuario.id, solicitudId]);
      exito = true;
      return json({ estado: "pendiente" });
    } catch (error) {
      traducir(error);
    }
  } finally {
    await finalizarSesion(sesion, exito);
  }
}

export async function eliminarKyc(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, true);
  let exito = false;
  let documentos: DocumentoR2[] = [];
  try {
    await limitar(sesion.cliente, "eliminar", sesion.usuario.id, 10, 60 * 60);
    const solicitudId = solicitudDe(new URL(peticion.url).searchParams.get("solicitud"));
    try {
      const resultado = await sesion.cliente.query<DocumentoKyc>("select * from ruta.kyc_eliminar($1, $2)", [sesion.usuario.id, solicitudId]);
      exito = true;
      documentos = resultado.rows.flatMap((documento) => documento.documento_id
        ? [{ documento_id: documento.documento_id, clave_r2: documento.clave_r2 }]
        : []);
      return json({ estado: "no_enviado" });
    } catch (error) {
      traducir(error);
    }
  } finally {
    await finalizarSesion(sesion, exito);
    await limpiarDocumentosKyc(env, sesion.usuario.id, documentos);
  }
}

export async function descargarDocumentoKyc(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, false);
  let exito = false;
  try {
    const documentoId = solicitudDe(new URL(peticion.url).pathname.split("/").at(-1) ?? null);
    const resultado = await sesion.cliente.query<DocumentoKyc>("select * from ruta.kyc_documento_descarga($1, $2)", [sesion.usuario.id, documentoId]);
    const documento = resultado.rows[0];
    if (!documento) throw new ErrorHttp(404, "No encontramos ese documento.", "no_encontrado");
    const objeto = await bucketDe(env).get(documento.clave_r2);
    if (!objeto) throw new ErrorHttp(404, "El documento ya no está disponible.", "no_encontrado");
    exito = true;
    return new Response(objeto.body, {
      headers: {
        "content-type": documento.mime,
        "content-length": String(objeto.size),
        "content-disposition": `attachment; filename="kyc-${documentoId}.jpg"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox",
        "cross-origin-resource-policy": "same-origin",
        "x-frame-options": "DENY",
      },
    });
  } finally {
    await finalizarSesion(sesion, exito);
  }
}

function exigirAdmin(usuario: Usuario): void {
  if (usuario.rol !== "admin") throw new ErrorHttp(403, "Sólo administración puede revisar KYC.", "permiso");
}

export async function listarKycAdmin(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, false);
  let exito = false;
  try {
    exigirAdmin(sesion.usuario);
    const resultado = await sesion.cliente.query("select * from ruta.kyc_admin_listado()");
    exito = true;
    return json({ solicitudes: resultado.rows });
  } finally {
    await finalizarSesion(sesion, exito);
  }
}

export async function detalleKycAdmin(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, false);
  let exito = false;
  try {
    exigirAdmin(sesion.usuario);
    const solicitudId = solicitudDe(new URL(peticion.url).pathname.split("/").at(-1) ?? null);
    const resultado = await sesion.cliente.query("select * from ruta.kyc_admin_detalle($1)", [solicitudId]);
    if (resultado.rowCount === 0) throw new ErrorHttp(404, "No encontramos esa solicitud.", "no_encontrado");
    exito = true;
    return json({ solicitud: resultado.rows[0], documentos: resultado.rows.filter((fila) => fila.documento_id) });
  } finally {
    await finalizarSesion(sesion, exito);
  }
}

export async function decidirKycAdmin(peticion: Request, env: Env): Promise<Response> {
  const sesion = await abrirSesion(peticion, env, true);
  let exito = false;
  try {
    exigirAdmin(sesion.usuario);
    await limitar(sesion.cliente, "decision", sesion.usuario.id, 60, 60);
    const solicitudId = solicitudDe(new URL(peticion.url).pathname.split("/").at(-2) ?? null);
    const datos = objetoJson(await leerJson(peticion));
    if (datos.decision !== "aprobado" && datos.decision !== "rechazado") {
      throw new ErrorHttp(400, "La decisión no es válida.", "decision");
    }
    const revision = typeof datos.revisionDocumental === "string" ? datos.revisionDocumental : "";
    if (!/^[0-9a-f]{64}$/.test(revision)) {
      throw new ErrorHttp(409, "Vuelve a abrir la solicitud antes de decidir.", "kyc_cambiada");
    }
    const motivo = typeof datos.motivo === "string" ? datos.motivo.trim() : null;
    try {
      await sesion.cliente.query("select ruta.kyc_admin_decidir($1, $2, $3, $4, $5::inet, $6)", [
        solicitudId,
        datos.decision,
        motivo,
        revision,
        ipDe(peticion),
        agenteDe(peticion),
      ]);
      exito = true;
      return json({ estado: datos.decision });
    } catch (error) {
      traducir(error);
    }
  } finally {
    await finalizarSesion(sesion, exito);
  }
}

export async function limpiarKyc(env: Env): Promise<void> {
  const cliente = clienteDe(env);
  try {
    await cliente.connect();
    await cliente.query("begin");
    let documentos: (DocumentoKyc & { documento_id: string; usuario_id: string })[] = [];
    try {
      const resultado = await cliente.query<DocumentoKyc & { documento_id: string; usuario_id: string }>("select * from ruta.kyc_expirados(100)");
      documentos = resultado.rows;
      await cliente.query("commit");
    } catch (error) {
      try {
        await cliente.query("rollback");
      } catch {
        // La conexión se cierra abajo.
      }
      throw error;
    }
    for (const documento of documentos) {
      try {
        await eliminarDocumentoR2(env, cliente, documento.usuario_id, documento);
      } catch {
        console.error("kyc.retencion_r2_fallida", { documentoId: documento.documento_id });
      }
    }
  } finally {
    await cliente.end();
  }
}
