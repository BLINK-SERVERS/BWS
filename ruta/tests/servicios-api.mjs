import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import pg from "pg";

const urlBase = new URL(process.env.RUTA_URL ?? "http://127.0.0.1:8787");
if (process.env.RUTA_ENTORNO !== "local") {
  throw new Error("Esta prueba crea datos sintéticos y exige RUTA_ENTORNO=local.");
}
if (urlBase.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(urlBase.hostname)) {
  throw new Error("Esta prueba sólo puede apuntar a un Worker local por loopback HTTP.");
}
const baseURL = urlBase.toString().replace(/\/$/, "");
const origen = urlBase.origin;

const archivoConfig = process.env.RUTA_NEON_FILE ?? "/home/prodz/.config/ruta/neon-social-kyc-test.json";
const modo = (await stat(archivoConfig)).mode & 0o777;
if (modo !== 0o600) throw new Error("La configuración local de Neon debe tener permisos 0600.");
const config = JSON.parse(await readFile(archivoConfig, "utf8"));
if (config.branchId !== "br-small-cake-be04aeih" || !config.ownerDirect) {
  throw new Error("Esta prueba sólo admite la rama Neon temporal social-kyc-test.");
}

const uriOwner = new URL(config.ownerDirect);
if (uriOwner.hostname.includes("-pooler")) throw new Error("La prueba requiere una conexión directa, sin pooler.");
uriOwner.searchParams.set("sslmode", "verify-full");
const owner = new pg.Client({ connectionString: uriOwner.toString(), connectionTimeoutMillis: 10_000 });
const sesiones = [];
const cuentas = [];
const idsUsuarios = new Set();
const idsPublicaciones = new Set();
const idsFotos = new Set();
const idsHistorias = new Set();
const idsConversaciones = new Set();
const idsSolicitudes = new Set();
const idsDocumentos = new Set();
const clavesR2 = new Set();
const clavesLimite = new Set();
const clave = "PruebaSegura2026!";
const jpeg = await readFile(new URL("./fixtures/sintetico.jpg", import.meta.url));
const png = await readFile(new URL("./fixtures/sintetico.png", import.meta.url));
const sufijo = randomUUID();
const ipPrueba = `192.0.2.${1 + (parseInt(sufijo.slice(0, 2), 16) % 200)}`;

async function pedir(ruta, opciones = {}) {
  const respuesta = await fetch(`${baseURL}${ruta}`, {
    redirect: "manual",
    ...opciones,
    body: opciones.json !== undefined ? JSON.stringify(opciones.json) : opciones.body,
    headers: {
      origin: origen,
      "cf-connecting-ip": ipPrueba,
      ...(opciones.json !== undefined ? { "content-type": "application/json" } : {}),
      ...(opciones.cookie ? { cookie: opciones.cookie } : {}),
      ...opciones.headers,
    },
  });
  const tipo = respuesta.headers.get("content-type") ?? "";
  const datos = tipo.includes("application/json")
    ? JSON.parse(await respuesta.text())
    : tipo.startsWith("image/")
      ? Buffer.from(await respuesta.arrayBuffer())
      : await respuesta.text();
  return { respuesta, datos };
}

function cuerpo(valor, cookie, metodo = "POST") {
  return { method: metodo, json: valor, cookie };
}

function claveLimite(valor) {
  return createHash("sha256").update(valor).digest("hex");
}

async function registrar(etiqueta) {
  const correo = `servicios-${etiqueta}-${sufijo}@example.test`;
  const usuarioPublico = `serv_${etiqueta}_${sufijo}`.toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 30);
  const resultado = await pedir("/api/auth/registro", cuerpo({ nombre: `Prueba ${etiqueta}`, usuario: usuarioPublico, correo, ciudad: "Maracaibo", clave }));
  assert.equal(resultado.respuesta.status, 201, JSON.stringify(resultado.datos));
  const cookie = resultado.respuesta.headers.get("set-cookie").split(";")[0];
  const cuenta = { cookie, usuario: resultado.datos.usuario, correo, clave };
  cuentas.push(cuenta);
  sesiones.push(cookie);
  idsUsuarios.add(cuenta.usuario.id);
  clavesLimite.add(claveLimite(`registro:ip:${ipPrueba}`));
  clavesLimite.add(claveLimite(`registro:correo:${correo}`));
  return cuenta;
}

async function promoverAdmin(cuenta) {
  const resultado = await owner.query("update ruta.usuarios set rol = 'admin' where id = $1 returning id", [cuenta.usuario.id]);
  assert.equal(resultado.rowCount, 1);
  const sesion = await pedir("/api/auth/sesion", { cookie: cuenta.cookie });
  assert.equal(sesion.datos.usuario.rol, "admin");
}

function assertPrivado(respuesta) {
  assert.equal(respuesta.headers.get("cache-control"), "no-store");
  assert.equal(respuesta.headers.get("x-content-type-options"), "nosniff");
  assert.equal(respuesta.headers.get("x-frame-options"), "DENY");
}

let ownerConectado = false;
let pruebaCompletada = false;
let errorPrueba;

try {
  await owner.connect();
  ownerConectado = true;
  const vendedor = await registrar("vendedor");
  const comprador = await registrar("comprador");
  const tercero = await registrar("tercero");
  const admin = await registrar("admin");
  await promoverAdmin(admin);

  const sinSesion = await pedir("/api/social/publicaciones", cuerpo({
    marca: "Prueba", modelo: "Sin sesión", anio: 2024, precio: 10000, precioAnterior: null,
    kilometraje: 1000, transmision: "automatica", combustible: "gasolina", tipo: "sedan",
    condicion: "usado", ubicacion: "Maracaibo", descripcion: "Publicación sintética de prueba sin sesión.", estado: "activa",
  }));
  assert.equal(sinSesion.respuesta.status, 401);

  const origenInvalido = await pedir("/api/social/publicaciones", {
    method: "POST",
    cookie: vendedor.cookie,
    headers: { origin: "https://origen-no-permitido.example", "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(origenInvalido.respuesta.status, 403);
  assert.equal(origenInvalido.datos.codigo, "origen");

  const modelo = `Sintético ${sufijo.slice(0, 8)}`;
  const creada = await pedir("/api/social/publicaciones", cuerpo({
    marca: "Prueba", modelo, anio: 2024, precio: 20000, precioAnterior: 22000,
    kilometraje: 15000, transmision: "automatica", combustible: "hibrido", tipo: "suv",
    condicion: "usado", ubicacion: "Maracaibo", descripcion: "Vehículo sintético creado exclusivamente para validar el servicio.", estado: "activa",
  }, vendedor.cookie));
  assert.equal(creada.respuesta.status, 201, JSON.stringify(creada.datos));
  const publicacion = creada.datos.publicacion;
  idsPublicaciones.add(publicacion.id);
  assert.equal(publicacion.vendedor.id, vendedor.usuario.id);
  assert.equal(publicacion.precioAnterior, 22000);
  assert.equal(publicacion.favorito, false);
  assert.deepEqual(publicacion.fotos, []);
  assert.equal("clave_r2" in publicacion, false);
  assert.equal((await pedir("/api/social/cuenta")).respuesta.status, 401);
  const resumenVendedor = await pedir("/api/social/cuenta", { cookie: vendedor.cookie });
  assert.equal(resumenVendedor.respuesta.status, 200);
  assert.equal(resumenVendedor.datos.publicaciones, 1);
  assertPrivado(resumenVendedor.respuesta);

  const foto = await pedir(`/api/social/publicaciones/${publicacion.id}/fotos`, {
    method: "POST",
    cookie: vendedor.cookie,
    headers: { "content-type": "image/png" },
    body: png,
  });
  assert.equal(foto.respuesta.status, 201, JSON.stringify(foto.datos));
  const fotoId = foto.datos.foto.id;
  idsFotos.add(fotoId);
  const imagen = await pedir(`/api/social/fotos/${fotoId}`);
  assert.equal(imagen.respuesta.status, 200);
  assert.match(imagen.respuesta.headers.get("content-type") ?? "", /^image\/png/);
  assertPrivado(imagen.respuesta);

  const historia = await pedir(`/api/social/historias?publicacionId=${encodeURIComponent(publicacion.id)}`, {
    method: "POST",
    cookie: vendedor.cookie,
    headers: { "content-type": "image/jpeg" },
    body: jpeg,
  });
  assert.equal(historia.respuesta.status, 201, JSON.stringify(historia.datos));
  idsHistorias.add(historia.datos.historia.id);
  assert.equal(
    Date.parse(historia.datos.historia.expiraEn) - Date.parse(historia.datos.historia.creadoEn),
    12 * 60 * 60 * 1000,
  );
  const miniatura = await pedir(historia.datos.historia.imagenUrl);
  assert.equal(miniatura.respuesta.status, 200);
  assertPrivado(miniatura.respuesta);

  const feed = await pedir(`/api/social/feed?q=${encodeURIComponent(modelo)}`, { cookie: comprador.cookie });
  assert.equal(feed.respuesta.status, 200);
  assert.equal(feed.datos.publicaciones.length, 1);
  assert.equal(feed.datos.publicaciones[0].id, publicacion.id);
  assert.ok(feed.datos.historias.some((item) => item.id === historia.datos.historia.id));
  assert.equal(feed.datos.publicaciones[0].fotos[0].id, fotoId);

  for (let intento = 0; intento < 2; intento += 1) {
    const favorito = await pedir(`/api/social/publicaciones/${publicacion.id}/favorito`, { method: "PUT", cookie: comprador.cookie });
    assert.equal(favorito.respuesta.status, 200);
    assert.equal(favorito.datos.favorito, true);
  }
  const guardados = await pedir("/api/social/favoritos", { cookie: comprador.cookie });
  assert.equal(guardados.respuesta.status, 200);
  assert.ok(guardados.datos.publicaciones.some((item) => item.id === publicacion.id && item.favorito));
  const resumenComprador = await pedir("/api/social/cuenta", { cookie: comprador.cookie });
  assert.equal(resumenComprador.respuesta.status, 200);
  assert.equal(resumenComprador.datos.guardados, 1);
  assertPrivado(resumenComprador.respuesta);
  const feedFavorito = await pedir(`/api/social/feed?q=${encodeURIComponent(modelo)}`, { cookie: comprador.cookie });
  assert.equal(feedFavorito.datos.publicaciones[0].favorito, true);
  await pedir(`/api/social/publicaciones/${publicacion.id}/favorito`, { method: "DELETE", cookie: comprador.cookie });
  const sinFavorito = await pedir("/api/social/favoritos", { cookie: comprador.cookie });
  assert.equal(sinFavorito.datos.publicaciones.some((item) => item.id === publicacion.id), false);
  const resumenSinFavorito = await pedir("/api/social/cuenta", { cookie: comprador.cookie });
  assert.equal(resumenSinFavorito.datos.guardados, 0);

  const ajeno = await pedir(`/api/social/publicaciones/${publicacion.id}`, cuerpo({ precio: 1 }, tercero.cookie, "PATCH"));
  assert.equal(ajeno.respuesta.status, 404);
  const historiaAjena = await pedir(`/api/social/historias?publicacionId=${encodeURIComponent(publicacion.id)}`, {
    method: "POST", cookie: tercero.cookie, headers: { "content-type": "image/jpeg" }, body: jpeg,
  });
  assert.equal(historiaAjena.respuesta.status, 404);

  const editada = await pedir(`/api/social/publicaciones/${publicacion.id}`, cuerpo({ precio: 18000, precioAnterior: 20000 }, vendedor.cookie, "PATCH"));
  assert.equal(editada.respuesta.status, 200);
  assert.equal(editada.datos.publicacion.precio, 18000);
  assert.equal(editada.datos.publicacion.precioAnterior, 20000);

  const conversacionCreada = await pedir("/api/chat/conversaciones", cuerpo({ publicacionId: publicacion.id }, comprador.cookie));
  assert.equal(conversacionCreada.respuesta.status, 201, JSON.stringify(conversacionCreada.datos));
  const conversacion = conversacionCreada.datos.conversacion;
  idsConversaciones.add(conversacion.id);
  const conversacionRepetida = await pedir("/api/chat/conversaciones", cuerpo({ publicacionId: publicacion.id }, comprador.cookie));
  assert.equal(conversacionRepetida.respuesta.status, 200);
  assert.equal(conversacionRepetida.datos.conversacion.id, conversacion.id);
  const conversacionVendedor = await pedir("/api/chat/conversaciones", cuerpo({ publicacionId: publicacion.id }, vendedor.cookie));
  assert.ok([400, 404, 409].includes(conversacionVendedor.respuesta.status));

  const chatAjeno = await pedir(`/api/chat/conversaciones/${conversacion.id}/mensajes`, { cookie: tercero.cookie });
  assert.equal(chatAjeno.respuesta.status, 404);
  const adjuntoAjeno = await pedir(`/api/chat/adjuntos/${randomUUID()}`, { cookie: tercero.cookie });
  assert.equal(adjuntoAjeno.respuesta.status, 404);

  await pedir(`/api/chat/conversaciones/${conversacion.id}/presencia`, cuerpo({ presente: true }, vendedor.cookie, "PUT"));
  await pedir(`/api/chat/conversaciones/${conversacion.id}/escritura`, cuerpo({ escribiendo: true }, vendedor.cookie, "PUT"));
  const conversacionesComprador = await pedir("/api/chat/conversaciones", { cookie: comprador.cookie });
  const vistaComprador = conversacionesComprador.datos.conversaciones.find((item) => item.id === conversacion.id);
  assert.equal(vistaComprador.presencia.enLinea, true);
  assert.equal(vistaComprador.presencia.escribiendo, true);

  const clientId = randomUUID();
  const texto = await pedir(`/api/chat/conversaciones/${conversacion.id}/mensajes`, cuerpo({ texto: "Mensaje sintético de prueba.", clientId }, vendedor.cookie));
  assert.equal(texto.respuesta.status, 201, JSON.stringify(texto.datos));
  const textoRepetido = await pedir(`/api/chat/conversaciones/${conversacion.id}/mensajes`, cuerpo({ texto: "Mensaje sintético de prueba.", clientId }, vendedor.cookie));
  assert.equal(textoRepetido.respuesta.status, 200);
  assert.equal(textoRepetido.datos.mensaje.id, texto.datos.mensaje.id);
  assert.equal(textoRepetido.datos.mensaje.seq, texto.datos.mensaje.seq);

  const jpegAlterno = Buffer.from(jpeg);
  for (let indice = 2; indice < jpegAlterno.length - 5; indice += 1) {
    if (jpegAlterno[indice] === 0xff && jpegAlterno[indice + 1] === 0xdb) {
      jpegAlterno[indice + 5] ^= 1;
      break;
    }
  }
  assert.notDeepEqual(jpegAlterno, jpeg);
  const clientIdAdjunto = randomUUID();
  const adjunto = await pedir(`/api/chat/conversaciones/${conversacion.id}/adjuntos`, {
    method: "POST", cookie: vendedor.cookie, headers: { "content-type": "image/jpeg", "x-client-id": clientIdAdjunto }, body: jpeg,
  });
  assert.equal(adjunto.respuesta.status, 201, JSON.stringify(adjunto.datos));
  assert.equal(adjunto.datos.mensaje.tipo, "foto");
  const adjuntoRepetido = await pedir(`/api/chat/conversaciones/${conversacion.id}/adjuntos`, {
    method: "POST", cookie: vendedor.cookie, headers: { "content-type": "image/jpeg", "x-client-id": clientIdAdjunto }, body: jpeg,
  });
  assert.equal(adjuntoRepetido.respuesta.status, 200, JSON.stringify(adjuntoRepetido.datos));
  assert.equal(adjuntoRepetido.datos.mensaje.id, adjunto.datos.mensaje.id);
  assert.equal(adjuntoRepetido.datos.mensaje.seq, adjunto.datos.mensaje.seq);
  const adjuntoConflictivo = await pedir(`/api/chat/conversaciones/${conversacion.id}/adjuntos`, {
    method: "POST", cookie: vendedor.cookie, headers: { "content-type": "image/jpeg", "x-client-id": clientIdAdjunto }, body: jpegAlterno,
  });
  assert.equal(adjuntoConflictivo.respuesta.status, 409, JSON.stringify(adjuntoConflictivo.datos));
  assert.equal(adjuntoConflictivo.datos.codigo, "idempotencia");
  const ubicacion = await pedir(`/api/chat/conversaciones/${conversacion.id}/ubicaciones`, cuerpo({
    latitud: 10.6427, longitud: -71.6127, exactitudM: 25, clientId: randomUUID(),
  }, vendedor.cookie));
  assert.equal(ubicacion.respuesta.status, 201, JSON.stringify(ubicacion.datos));
  assert.equal(ubicacion.datos.mensaje.ubicacion.latitud, 10.6427);

  const antesDeLeer = await pedir("/api/chat/conversaciones", { cookie: comprador.cookie });
  assert.equal(antesDeLeer.datos.conversaciones.find((item) => item.id === conversacion.id).noLeidos, 3);
  const recibidos = await pedir(`/api/chat/conversaciones/${conversacion.id}/mensajes`, { cookie: comprador.cookie });
  assert.equal(recibidos.datos.mensajes.length, 3);
  assert.ok(recibidos.datos.mensajes.every((item) => item.entregadoEn));
  assert.ok(recibidos.datos.mensajes.every((item) => item.leidoEn === null));

  const urlAdjunto = recibidos.datos.mensajes.find((item) => item.tipo === "foto").adjunto.url;
  const archivoPrivado = await pedir(urlAdjunto, { cookie: comprador.cookie });
  assert.equal(archivoPrivado.respuesta.status, 200);
  assertPrivado(archivoPrivado.respuesta);
  assert.equal((await pedir(urlAdjunto, { cookie: tercero.cookie })).respuesta.status, 404);

  const acuse = await pedir(`/api/chat/conversaciones/${conversacion.id}/acuses`, cuerpo({ hasta: Number(texto.datos.mensaje.seq), leido: true }, comprador.cookie));
  assert.equal(acuse.respuesta.status, 200);
  const leidos = await pedir(`/api/chat/conversaciones/${conversacion.id}/mensajes`, { cookie: vendedor.cookie });
  assert.ok(leidos.datos.mensajes.find((item) => item.id === texto.datos.mensaje.id).leidoEn);
  const sinNoLeidos = await pedir("/api/chat/conversaciones", { cookie: comprador.cookie });
  assert.equal(sinNoLeidos.datos.conversaciones.find((item) => item.id === conversacion.id).noLeidos, 2);

  const kycInicial = await pedir("/api/kyc", { cookie: vendedor.cookie });
  assert.equal(kycInicial.datos.estado, "no_enviado");
  assert.equal(kycInicial.datos.consentimientoVersion, "2026-11-26");
  assert.equal((await pedir("/api/kyc/admin/solicitudes", { cookie: comprador.cookie })).respuesta.status, 403);
  assert.equal((await pedir("/api/kyc/consentimiento", cuerpo({ version: "incorrecta" }, vendedor.cookie))).respuesta.status, 400);
  const consentimiento = await pedir("/api/kyc/consentimiento", cuerpo({ version: "2026-11-26" }, vendedor.cookie));
  assert.equal(consentimiento.respuesta.status, 201, JSON.stringify(consentimiento.datos));
  const solicitudId = consentimiento.datos.solicitudId;
  idsSolicitudes.add(solicitudId);

  const formatoInvalido = await pedir(`/api/kyc/documentos?solicitud=${solicitudId}&tipo=cedula_frente`, {
    method: "POST", cookie: vendedor.cookie, headers: { "content-type": "image/png" }, body: png,
  });
  assert.equal(formatoInvalido.respuesta.status, 415);
  const documentos = [];
  for (const tipo of ["cedula_frente", "cedula_reverso", "selfie"]) {
    const subido = await pedir(`/api/kyc/documentos?solicitud=${solicitudId}&tipo=${tipo}`, {
      method: "POST", cookie: vendedor.cookie, headers: { "content-type": "image/jpeg" }, body: jpeg,
    });
    assert.equal(subido.respuesta.status, 201, JSON.stringify(subido.datos));
    documentos.push(subido.datos.documentoId);
    idsDocumentos.add(subido.datos.documentoId);
  }
  const enviado = await pedir("/api/kyc/envios", cuerpo({ solicitudId }, vendedor.cookie));
  assert.equal(enviado.respuesta.status, 200, JSON.stringify(enviado.datos));
  assert.equal((await pedir("/api/kyc", { cookie: vendedor.cookie })).datos.estado, "pendiente");
  assert.equal((await pedir(`/api/kyc/documentos?solicitud=${solicitudId}&tipo=selfie`, {
    method: "POST", cookie: vendedor.cookie, headers: { "content-type": "image/jpeg" }, body: jpeg,
  })).respuesta.status, 409);

  const descargaPropia = await pedir(`/api/kyc/documentos/${documentos[0]}`, { cookie: vendedor.cookie });
  assert.equal(descargaPropia.respuesta.status, 200);
  assert.match(descargaPropia.respuesta.headers.get("content-disposition") ?? "", /^attachment;/);
  assertPrivado(descargaPropia.respuesta);
  assert.equal((await pedir(`/api/kyc/documentos/${documentos[0]}`, { cookie: tercero.cookie })).respuesta.status, 404);

  const listadoAdmin = await pedir("/api/kyc/admin/solicitudes", { cookie: admin.cookie });
  assert.equal(listadoAdmin.respuesta.status, 200);
  assert.ok(listadoAdmin.datos.solicitudes.some((item) => item.solicitud_id === solicitudId));
  const detalleAdmin = await pedir(`/api/kyc/admin/solicitudes/${solicitudId}`, { cookie: admin.cookie });
  assert.equal(detalleAdmin.respuesta.status, 200);
  const revision = detalleAdmin.datos.solicitud.revision_documentos;
  assert.match(revision, /^[0-9a-f]{64}$/);
  assert.equal(detalleAdmin.datos.documentos.length, 3);
  assert.equal((await pedir(`/api/kyc/admin/solicitudes/${solicitudId}/decision`, cuerpo({
    decision: "aprobado", revisionDocumental: "0".repeat(64),
  }, admin.cookie))).respuesta.status, 409);
  const aprobado = await pedir(`/api/kyc/admin/solicitudes/${solicitudId}/decision`, cuerpo({
    decision: "aprobado", revisionDocumental: revision,
  }, admin.cookie));
  assert.equal(aprobado.respuesta.status, 200, JSON.stringify(aprobado.datos));
  assert.equal((await pedir("/api/kyc", { cookie: vendedor.cookie })).datos.estado, "aprobado");
  assert.equal((await pedir("/api/auth/sesion", { cookie: vendedor.cookie })).datos.usuario.verificado, true);
  const feedVerificado = await pedir("/api/social/feed", { cookie: vendedor.cookie });
  assert.equal(feedVerificado.respuesta.status, 200, JSON.stringify(feedVerificado.datos));
  assert.equal(feedVerificado.datos.publicaciones.find((item) => item.id === publicacion.id)?.vendedor.verificado, true);
  const conversacionesVerificadas = await pedir("/api/chat/conversaciones", { cookie: comprador.cookie });
  assert.equal(conversacionesVerificadas.respuesta.status, 200, JSON.stringify(conversacionesVerificadas.datos));
  assert.equal(conversacionesVerificadas.datos.conversaciones.find((item) => item.id === conversacion.id)?.vendedor.verificado, true);
  assert.equal((await pedir(`/api/kyc?solicitud=${solicitudId}`, { method: "DELETE", cookie: vendedor.cookie })).respuesta.status, 200);
  assert.equal((await pedir("/api/auth/sesion", { cookie: vendedor.cookie })).datos.usuario.verificado, false);

  const segundoConsentimiento = await pedir("/api/kyc/consentimiento", cuerpo({ version: "2026-11-26" }, vendedor.cookie));
  assert.equal(segundoConsentimiento.respuesta.status, 201);
  const segundaSolicitud = segundoConsentimiento.datos.solicitudId;
  idsSolicitudes.add(segundaSolicitud);
  for (const tipo of ["cedula_frente", "selfie"]) {
    assert.equal((await pedir(`/api/kyc/documentos?solicitud=${segundaSolicitud}&tipo=${tipo}`, {
      method: "POST", cookie: vendedor.cookie, headers: { "content-type": "image/jpeg" }, body: jpeg,
    })).respuesta.status, 201);
  }
  assert.equal((await pedir("/api/kyc/envios", cuerpo({ solicitudId: segundaSolicitud }, vendedor.cookie))).respuesta.status, 200);
  const segundoDetalle = await pedir(`/api/kyc/admin/solicitudes/${segundaSolicitud}`, { cookie: admin.cookie });
  const rechazado = await pedir(`/api/kyc/admin/solicitudes/${segundaSolicitud}/decision`, cuerpo({
    decision: "rechazado", motivo: "La imagen sintética no permite revisar una identidad real.", revisionDocumental: segundoDetalle.datos.solicitud.revision_documentos,
  }, admin.cookie));
  assert.equal(rechazado.respuesta.status, 200, JSON.stringify(rechazado.datos));
  assert.equal((await pedir("/api/kyc", { cookie: vendedor.cookie })).datos.estado, "rechazado");
  assert.equal((await pedir(`/api/kyc?solicitud=${segundaSolicitud}`, { method: "DELETE", cookie: vendedor.cookie })).respuesta.status, 200);
  assert.equal((await pedir("/api/kyc", { cookie: vendedor.cookie })).datos.estado, "no_enviado");

  pruebaCompletada = true;
} catch (error) {
  errorPrueba = error;
  throw error;
} finally {
  await Promise.all(sesiones.map((cookie) => pedir("/api/auth/salir", { method: "POST", cookie }).catch(() => undefined)));
  let errorLimpieza;
  try {
    if (ownerConectado) {
      for (const cuenta of cuentas) {
        for (const [prefijo, acciones] of [
          ["social", ["publicacion.crear", "publicacion.editar", "publicacion.foto", "publicacion.foto.eliminar", "favorito.poner", "favorito.quitar", "historia.crear"]],
          ["chat", ["conversacion.crear", "mensajes.leer", "escritura", "mensaje", "foto", "acuse", "presencia"]],
          ["kyc", ["consentimiento", "documentos", "envio", "eliminar", "decision"]],
        ]) {
          for (const accion of acciones) clavesLimite.add(claveLimite(`${prefijo}:${accion}:${cuenta.usuario.id}`));
        }
      }

      await owner.query("begin");
      const listas = {
        usuarios: [...idsUsuarios],
        publicaciones: [...idsPublicaciones],
        fotos: [...idsFotos],
        historias: [...idsHistorias],
        conversaciones: [...idsConversaciones],
        solicitudes: [...idsSolicitudes],
        documentos: [...idsDocumentos],
      };
      for (const [sql, parametros] of [
        ["select clave_r2 from ruta.publicacion_fotos where id = any($1::uuid[])", [listas.fotos]],
        ["select clave_r2 from ruta.historias where id = any($1::uuid[])", [listas.historias]],
        ["select clave_r2 from ruta.kyc_documentos where id = any($1::uuid[])", [listas.documentos]],
        ["select clave_r2 from ruta.kyc_documentos where solicitud_id = any($1::uuid[])", [listas.solicitudes]],
        ["select a.clave_r2 from ruta.mensaje_adjuntos a join ruta.mensajes m on m.id = a.mensaje_id where m.conversacion_id = any($1::uuid[])", [listas.conversaciones]],
      ]) {
        const resultado = await owner.query(sql, parametros);
        for (const fila of resultado.rows) clavesR2.add(fila.clave_r2);
      }

      await owner.query("alter table ruta.eventos disable trigger eventos_sin_cambios");
      await owner.query("alter table ruta.kyc_auditoria disable trigger kyc_auditoria_sin_cambios");
      await owner.query("delete from ruta.eventos where actor = any($1::uuid[]) or entidad_id = any($2::uuid[])", [
        listas.usuarios,
        [...idsUsuarios, ...idsPublicaciones, ...idsFotos, ...idsHistorias, ...idsConversaciones, ...idsSolicitudes, ...idsDocumentos],
      ]);
      await owner.query("delete from ruta.mensaje_receipts r using ruta.mensajes m where r.mensaje_id = m.id and m.conversacion_id = any($1::uuid[])", [listas.conversaciones]);
      await owner.query("delete from ruta.mensaje_adjuntos a using ruta.mensajes m where a.mensaje_id = m.id and m.conversacion_id = any($1::uuid[])", [listas.conversaciones]);
      await owner.query("delete from ruta.mensaje_ubicaciones u using ruta.mensajes m where u.mensaje_id = m.id and m.conversacion_id = any($1::uuid[])", [listas.conversaciones]);
      await owner.query("delete from ruta.mensajes where conversacion_id = any($1::uuid[])", [listas.conversaciones]);
      await owner.query("delete from ruta.chat_presencia where conversacion_id = any($1::uuid[])", [listas.conversaciones]);
      await owner.query("delete from ruta.chat_escritura where conversacion_id = any($1::uuid[])", [listas.conversaciones]);
      await owner.query("delete from ruta.conversaciones where id = any($1::uuid[])", [listas.conversaciones]);
      await owner.query("delete from ruta.favoritos where publicacion_id = any($1::uuid[]) or usuario_id = any($2::uuid[])", [listas.publicaciones, listas.usuarios]);
      await owner.query("delete from ruta.historias where id = any($1::uuid[])", [listas.historias]);
      await owner.query("delete from ruta.publicacion_fotos where id = any($1::uuid[])", [listas.fotos]);
      await owner.query("delete from ruta.kyc_auditoria where solicitud_id = any($1::uuid[])", [listas.solicitudes]);
      await owner.query("delete from ruta.kyc_documentos where id = any($1::uuid[]) or solicitud_id = any($2::uuid[])", [listas.documentos, listas.solicitudes]);
      await owner.query("delete from ruta.kyc_solicitudes where id = any($1::uuid[])", [listas.solicitudes]);
      await owner.query("delete from ruta.archivos_r2_outbox where clave_r2 = any($1::text[])", [[...clavesR2]]);
      await owner.query("delete from ruta.publicaciones where id = any($1::uuid[])", [listas.publicaciones]);
      await owner.query("delete from ruta.sesiones where usuario_id = any($1::uuid[])", [listas.usuarios]);
      await owner.query("delete from ruta.usuarios where id = any($1::uuid[])", [listas.usuarios]);
      await owner.query("delete from ruta.limites where clave = any($1::text[])", [[...clavesLimite]]);
      await owner.query("alter table ruta.eventos enable trigger eventos_sin_cambios");
      await owner.query("alter table ruta.kyc_auditoria enable trigger kyc_auditoria_sin_cambios");

      const verificaciones = [
        ["select count(*)::int as n from ruta.usuarios where id = any($1::uuid[])", [listas.usuarios]],
        ["select count(*)::int as n from ruta.publicaciones where id = any($1::uuid[])", [listas.publicaciones]],
        ["select count(*)::int as n from ruta.publicacion_fotos where id = any($1::uuid[])", [listas.fotos]],
        ["select count(*)::int as n from ruta.historias where id = any($1::uuid[])", [listas.historias]],
        ["select count(*)::int as n from ruta.conversaciones where id = any($1::uuid[])", [listas.conversaciones]],
        ["select count(*)::int as n from ruta.mensajes where conversacion_id = any($1::uuid[])", [listas.conversaciones]],
        ["select count(*)::int as n from ruta.kyc_solicitudes where id = any($1::uuid[])", [listas.solicitudes]],
        ["select count(*)::int as n from ruta.kyc_documentos where id = any($1::uuid[]) or solicitud_id = any($2::uuid[])", [listas.documentos, listas.solicitudes]],
        ["select count(*)::int as n from ruta.kyc_auditoria where solicitud_id = any($1::uuid[])", [listas.solicitudes]],
        ["select count(*)::int as n from ruta.sesiones where usuario_id = any($1::uuid[])", [listas.usuarios]],
        ["select count(*)::int as n from ruta.archivos_r2_outbox where clave_r2 = any($1::text[])", [[...clavesR2]]],
        ["select count(*)::int as n from ruta.limites where clave = any($1::text[])", [[...clavesLimite]]],
      ];
      for (const [sql, parametros] of verificaciones) {
        const resultado = await owner.query(sql, parametros);
        assert.equal(resultado.rows[0].n, 0, `Quedaron datos sintéticos: ${sql}`);
      }
      await owner.query("commit");
    }
  } catch (error) {
    if (ownerConectado) await owner.query("rollback").catch(() => undefined);
    errorLimpieza = error;
    console.error("No se pudo limpiar la prueba HTTP:", error);
  } finally {
    await owner.end().catch(() => undefined);
  }
  if (errorLimpieza && !errorPrueba) throw errorLimpieza;
}

if (pruebaCompletada && !errorPrueba) {
  console.log(`SERVICIOS API: PASS · ${baseURL} · feed, fotos, favoritos, chat, receipts, presencia y KYC privado`);
}
