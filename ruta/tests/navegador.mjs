import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium } from "playwright-core";
import pg from "pg";

const require = createRequire(import.meta.url);
const axePath = require.resolve("axe-core/axe.min.js");
const BASE = "http://127.0.0.1:8787/cars/";
const ORIGEN = new URL(BASE).origin;
const CAPTURAS = "/tmp/ruta-capturas-cierre";
const ARCHIVO_NEON = process.env.RUTA_NEON_FILE ?? "/home/prodz/.config/ruta/neon-social-kyc-test.json";
const ARCHIVO_DEV = new URL("../.dev.vars", import.meta.url);
const RAMA_NEON = "br-small-cake-be04aeih";
const FIXTURES = path.resolve("tests/fixtures");
const VIEWPORTS = [
  [1440, 900],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [375, 812],
  [320, 568],
  [844, 390],
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CORRIDA = `${Date.now()}-${randomUUID()}`;
const CORTO = CORRIDA.replaceAll("-", "").slice(0, 12);
const IP_PRUEBA = `192.0.2.${1 + parseInt(CORRIDA.split("-")[1].slice(0, 2), 16) % 200}`;
const MODELO = `Cierre ${CORTO}`;
const TITULO = `Toyota ${MODELO} 2024`;
const DESCRIPCION = `Publicación sintética única ${CORTO}, con dos imágenes de prueba y datos completos.`;
const TEXTO_CHAT = `Mensaje real de cierre ${CORTO}`;
const CLAVE = `CierreSeguro2026!${CORTO}`;
const resultados = [];
const apiAuxiliar = new Set();
const erroresRastreo = [];
const monitores = [];
const contextos = new Map();
const etiquetasContexto = new WeakMap();
const cuentas = new Map();
const publicaciones = new Map();
const historias = new Map();
const conversaciones = new Map();
const solicitudesKyc = new Map();
const favoritos = new Map();
const bloqueos = [];
const revisionesAxe = [];
const respuestasPendientes = new Set();
const solicitudesPendientes = new Map();
const limpieza = { acciones: [], errores: [], limitaciones: [] };
let navegador;
let errorLimpieza = null;
let configNeon = null;

function pass(nombre) {
  resultados.push(nombre);
  console.log(`PASS ${nombre}`);
}

function bloquear(id, motivo, alcance) {
  if (bloqueos.some((bloqueo) => bloqueo.id === id)) return;
  const bloqueo = { id, motivo, alcance };
  bloqueos.push(bloqueo);
  console.log(`BLOQUEO ${id}: ${motivo}`);
}

function cuentaPorId(id) {
  return [...cuentas.values()].find((cuenta) => cuenta.id === id) ?? null;
}

function registrarPublicacion(vendedor, publicacion) {
  assert.ok(UUID.test(publicacion.id), `Publicación sin UUID: ${JSON.stringify(publicacion)}`);
  assert.equal(publicacion.vendedorId, vendedor.id, "La publicación no pertenece a la cuenta sintética");
  assert.equal(publicacion.modelo, MODELO, "La publicación no tiene el modelo sintético único");
  const anterior = publicaciones.get(publicacion.id);
  if (anterior) return anterior;
  const registro = {
    id: publicacion.id,
    contexto: vendedor.contexto,
    etiqueta: vendedor.etiqueta,
    vendedorId: vendedor.id,
    fotos: new Map(),
    conversacionId: null,
    estado: publicacion.estado,
  };
  publicaciones.set(publicacion.id, registro);
  for (const foto of publicacion.fotos ?? []) registrarFoto(publicacion.id, foto);
  return registro;
}

function registrarFoto(publicacionId, foto) {
  const publicacion = publicaciones.get(publicacionId);
  assert.ok(publicacion, `Foto sin publicación sintética registrada: ${publicacionId}`);
  assert.ok(UUID.test(foto.id), `Foto sin UUID: ${JSON.stringify(foto)}`);
  publicacion.fotos.set(foto.id, { id: foto.id, mime: foto.mime, bytes: foto.bytes });
}

function registrarHistoria(vendedor, historia) {
  assert.ok(UUID.test(historia.id), `Historia sin UUID: ${JSON.stringify(historia)}`);
  const publicacion = publicaciones.get(historia.publicacionId);
  assert.equal(publicacion?.vendedorId, vendedor.id, "La historia no pertenece a una publicación sintética del vendedor");
  const registro = { id: historia.id, contexto: vendedor.contexto, etiqueta: vendedor.etiqueta, publicacionId: historia.publicacionId, expiraEn: historia.expiraEn };
  historias.set(historia.id, registro);
  return registro;
}

function registrarConversacion(comprador, conversacion) {
  assert.ok(UUID.test(conversacion.id), `Conversación sin UUID: ${JSON.stringify(conversacion)}`);
  const publicacion = publicaciones.get(conversacion.publicacion.id);
  assert.ok(publicacion, "La conversación no pertenece a la publicación sintética");
  const vendedor = cuentaPorId(conversacion.vendedor.id);
  assert.equal(conversacion.comprador.id, comprador.id, "La conversación no pertenece al comprador sintético");
  assert.ok(vendedor, "La conversación no pertenece al vendedor sintético");
  publicacion.conversacionId = conversacion.id;
  const anterior = conversaciones.get(conversacion.id);
  if (anterior) {
    assert.equal(anterior.publicacionId, publicacion.id);
    assert.equal(anterior.compradorId, comprador.id);
    assert.equal(anterior.vendedorId, vendedor.id);
    return anterior;
  }
  const registro = {
    id: conversacion.id,
    publicacionId: publicacion.id,
    compradorId: comprador.id,
    vendedorId: vendedor.id,
    etiquetas: [comprador.etiqueta, vendedor.etiqueta],
    mensajes: new Map(),
    adjuntos: new Set(),
    ubicaciones: new Set(),
  };
  conversaciones.set(conversacion.id, registro);
  return registro;
}

function registrarMensaje(conversacionId, mensaje) {
  const conversacion = conversaciones.get(conversacionId);
  assert.ok(conversacion, `Mensaje sin conversación sintética registrada: ${conversacionId}`);
  assert.ok(UUID.test(mensaje.id), `Mensaje sin UUID: ${JSON.stringify(mensaje)}`);
  assert.ok([conversacion.compradorId, conversacion.vendedorId].includes(mensaje.autorId), "El mensaje no pertenece a los participantes sintéticos");
  conversacion.mensajes.set(mensaje.id, { id: mensaje.id, tipo: mensaje.tipo, autorId: mensaje.autorId });
  if (mensaje.adjunto?.id) {
    assert.ok(UUID.test(mensaje.adjunto.id), `Adjunto sin UUID: ${JSON.stringify(mensaje.adjunto)}`);
    conversacion.adjuntos.add(mensaje.adjunto.id);
  }
  if (mensaje.ubicacion?.id) {
    assert.ok(UUID.test(mensaje.ubicacion.id), `Ubicación sin UUID: ${JSON.stringify(mensaje.ubicacion)}`);
    conversacion.ubicaciones.add(mensaje.ubicacion.id);
  }
}

function registrarSolicitudKyc(vendedor, solicitudId) {
  assert.ok(UUID.test(solicitudId), `Solicitud KYC sin UUID: ${solicitudId}`);
  const anterior = solicitudesKyc.get(solicitudId);
  if (anterior) return anterior;
  const registro = { id: solicitudId, contexto: vendedor.contexto, etiqueta: vendedor.etiqueta, usuarioId: vendedor.id, documentos: new Set(), eliminada: false };
  solicitudesKyc.set(solicitudId, registro);
  return registro;
}

function registrarDocumentoKyc(solicitudId, documentoId) {
  const solicitud = solicitudesKyc.get(solicitudId);
  assert.ok(solicitud, `Documento KYC sin solicitud sintética registrada: ${solicitudId}`);
  assert.ok(UUID.test(documentoId), `Documento KYC sin UUID: ${documentoId}`);
  solicitud.documentos.add(documentoId);
}

function registrarFavorito(comprador, publicacionId) {
  assert.ok(publicaciones.has(publicacionId), "Favorito de una publicación no sintética");
  favoritos.set(`${comprador.etiqueta}:${publicacionId}`, { contexto: comprador.contexto, etiqueta: comprador.etiqueta, publicacionId });
}

function registrarSesionSintetica(cuenta, usuario) {
  if (!cuenta || !usuario) return;
  assert.equal(usuario.correo, cuenta.correo, "La sesión no pertenece a la cuenta sintética del contexto");
  assert.equal(usuario.rol, cuenta.admin ? "admin" : "particular", "La cuenta sintética cambió de rol");
  assert.ok(UUID.test(usuario.id), `Cuenta sin UUID: ${JSON.stringify(usuario)}`);
  if (cuenta.id) assert.equal(cuenta.id, usuario.id, "La cuenta sintética cambió de UUID");
  cuenta.id = usuario.id;
  cuenta.creada = true;
}

async function validarNeonLocal() {
  assert.equal(process.env.RUTA_ENTORNO, "local", "Esta prueba exige RUTA_ENTORNO=local.");
  assert.equal(new URL(BASE).hostname, "127.0.0.1", "Esta prueba sólo admite el Worker local por loopback.");
  assert.equal((await stat(ARCHIVO_NEON)).mode & 0o777, 0o600, "La configuración privada debe tener permisos 0600.");
  assert.equal((await stat(ARCHIVO_DEV)).mode & 0o777, 0o600, "El archivo local del Worker debe tener permisos 0600.");
  const config = JSON.parse(await readFile(ARCHIVO_NEON, "utf8"));
  assert.equal(config.branchId, RAMA_NEON, "La rama Neon no está autorizada.");
  assert.equal(typeof config.ownerDirect, "string", "Falta la conexión directa de Neon.");
  const owner = new URL(config.ownerDirect);
  assert.ok(["postgres:", "postgresql:"].includes(owner.protocol), "Se requiere una URI PostgreSQL.");
  assert.equal(owner.hostname.includes("-pooler"), false, "La promoción requiere conexión directa, sin pooler.");

  process.loadEnvFile(ARCHIVO_DEV);
  const conexionWorker = process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE;
  assert.equal(typeof conexionWorker, "string", "Falta la conexión Hyperdrive local del Worker.");
  const worker = new URL(conexionWorker);
  const hostPooler = owner.hostname.replace(/^([^.]+)/, "$1-pooler");
  assert.equal(worker.hostname, hostPooler, "El Worker local no apunta al pooler de la rama Neon autorizada.");
  assert.equal(worker.protocol === "postgres:" ? "postgresql:" : worker.protocol, owner.protocol === "postgres:" ? "postgresql:" : owner.protocol, "El protocolo Neon no coincide.");
  assert.equal(worker.port || "5432", owner.port || "5432", "El puerto Neon no coincide.");
  assert.equal(worker.pathname, owner.pathname, "La base Neon no coincide.");
  configNeon = config;
}

async function promoverAdminSintetico(cuenta) {
  assert.equal(new URL(BASE).hostname, "127.0.0.1", "La promoción administrativa sólo se permite en el Worker local.");
  assert.ok(configNeon, "El preflight Neon no se ejecutó.");
  const config = configNeon;
  const uri = new URL(config.ownerDirect);
  uri.searchParams.set("sslmode", "verify-full");
  const cliente = new pg.Client({ connectionString: uri.toString(), connectionTimeoutMillis: 10_000 });
  await cliente.connect();
  try {
    const resultado = await cliente.query(
      "update ruta.usuarios set rol = 'admin' where id = $1 and correo = $2 and rol = 'particular' returning id, rol",
      [cuenta.id, cuenta.correo],
    );
    assert.equal(resultado.rowCount, 1, "No se promocionó la cuenta sintética esperada.");
    assert.equal(resultado.rows[0].rol, "admin");
    cuenta.admin = true;
  } finally {
    await cliente.end();
  }
}

function registrarRecursoDeRespuesta(contexto, etiqueta, metodo, url, estado, datos) {
  if (!etiqueta || estado < 200 || estado >= 300 || !datos || typeof datos !== "object") return;
  const cuenta = cuentas.get(etiqueta);
  if (!cuenta) return;
  const ruta = url.pathname;

  if (ruta === "/api/auth/registro" && metodo === "POST") {
    registrarSesionSintetica(cuenta, datos.usuario);
    return;
  }
  if (ruta === "/api/auth/sesion" && metodo === "GET") {
    registrarSesionSintetica(cuenta, datos.usuario);
    return;
  }

  if (ruta === "/api/social/publicaciones" && metodo === "POST" && datos.publicacion) {
    registrarPublicacion(cuenta, datos.publicacion);
    return;
  }
  if (ruta === "/api/social/feed" && metodo === "GET") {
    for (const publicacion of datos.publicaciones ?? []) {
      if (publicacion.modelo !== MODELO) continue;
      const vendedor = cuentaPorId(publicacion.vendedorId);
      if (vendedor) registrarPublicacion(vendedor, publicacion);
    }
    for (const historia of datos.historias ?? []) {
      const publicacion = publicaciones.get(historia.publicacionId);
      const vendedor = publicacion ? cuentaPorId(publicacion.vendedorId) : null;
      if (vendedor) registrarHistoria(vendedor, historia);
    }
    return;
  }
  if (ruta === "/api/social/favoritos" && metodo === "GET") {
    for (const publicacion of datos.publicaciones ?? []) {
      if (publicaciones.has(publicacion.id)) registrarFavorito(cuenta, publicacion.id);
    }
    return;
  }
  if (ruta === "/api/social/historias" && metodo === "POST" && datos.historia) {
    registrarHistoria(cuenta, datos.historia);
    return;
  }

  const publicacionCoincidente = ruta.match(/^\/api\/social\/publicaciones\/([^/]+)$/);
  if (publicacionCoincidente && datos.publicacion) {
    const publicacionId = decodeURIComponent(publicacionCoincidente[1]);
    const publicacion = datos.publicacion;
    if (publicaciones.has(publicacionId)) {
      const registro = publicaciones.get(publicacionId);
      assert.equal(publicacion.id, publicacionId);
      assert.equal(publicacion.vendedorId, registro.vendedorId);
      assert.equal(publicacion.modelo, MODELO);
      registro.estado = publicacion.estado;
      for (const foto of publicacion.fotos ?? []) registrarFoto(publicacionId, foto);
    } else if (publicacion.modelo === MODELO) {
      const vendedor = cuentaPorId(publicacion.vendedorId);
      if (vendedor) registrarPublicacion(vendedor, publicacion);
    }
    return;
  }
  const fotoCoincidente = ruta.match(/^\/api\/social\/publicaciones\/([^/]+)\/fotos$/);
  if (fotoCoincidente && metodo === "POST" && datos.foto) {
    const publicacionId = decodeURIComponent(fotoCoincidente[1]);
    if (publicaciones.has(publicacionId)) registrarFoto(publicacionId, datos.foto);
    return;
  }
  const favoritoCoincidente = ruta.match(/^\/api\/social\/publicaciones\/([^/]+)\/favorito$/);
  if (favoritoCoincidente && metodo === "PUT") {
    const publicacionId = decodeURIComponent(favoritoCoincidente[1]);
    if (datos.favorito === true && publicaciones.has(publicacionId)) registrarFavorito(cuenta, publicacionId);
    return;
  }

  if (ruta === "/api/chat/conversaciones" && metodo === "POST" && datos.conversacion) {
    if (publicaciones.has(datos.conversacion.publicacion?.id)) registrarConversacion(cuenta, datos.conversacion);
    return;
  }
  if (ruta === "/api/chat/conversaciones" && metodo === "GET") {
    for (const conversacion of datos.conversaciones ?? []) {
      if (!publicaciones.has(conversacion.publicacion?.id)) continue;
      const comprador = cuentaPorId(conversacion.comprador?.id);
      if (comprador) registrarConversacion(comprador, conversacion);
    }
    return;
  }
  const chatCoincidente = ruta.match(/^\/api\/chat\/conversaciones\/([^/]+)\/(mensajes|adjuntos|ubicaciones)$/);
  if (chatCoincidente && ["GET", "POST"].includes(metodo)) {
    const conversacionId = decodeURIComponent(chatCoincidente[1]);
    if (!conversaciones.has(conversacionId)) return;
    if (datos.mensaje) registrarMensaje(conversacionId, datos.mensaje);
    for (const mensaje of datos.mensajes ?? []) registrarMensaje(conversacionId, mensaje);
    return;
  }

  if (ruta === "/api/kyc" && ["GET", "DELETE"].includes(metodo)) {
    const solicitudId = metodo === "DELETE" ? url.searchParams.get("solicitud") : datos.solicitudId;
    if (solicitudId && solicitudesKyc.has(solicitudId)) {
      const solicitud = registrarSolicitudKyc(cuenta, solicitudId);
      if (metodo === "DELETE" && estado === 200) solicitud.eliminada = true;
    }
    return;
  }
  if (ruta === "/api/kyc/consentimiento" && metodo === "POST" && datos.solicitudId) {
    registrarSolicitudKyc(cuenta, datos.solicitudId);
    return;
  }
  if (ruta === "/api/kyc/documentos" && metodo === "POST" && datos.documentoId) {
    const solicitudId = url.searchParams.get("solicitud");
    if (solicitudId && solicitudesKyc.has(solicitudId)) registrarDocumentoKyc(solicitudId, datos.documentoId);
  }
}

function respuestaDeRecurso(metodo, url) {
  const ruta = url.pathname;
  if (ruta === "/api/auth/registro") return metodo === "POST";
  if (ruta === "/api/auth/sesion") return metodo === "GET";
  if (ruta === "/api/social/publicaciones" || ruta === "/api/social/historias") return metodo === "POST";
  if (ruta === "/api/social/feed" || ruta === "/api/social/favoritos") return metodo === "GET";
  if (/^\/api\/social\/publicaciones\/[^/]+$/.test(ruta)) return ["GET", "PATCH"].includes(metodo);
  if (/^\/api\/social\/publicaciones\/[^/]+\/fotos$/.test(ruta)) return metodo === "POST";
  if (/^\/api\/social\/publicaciones\/[^/]+\/favorito$/.test(ruta)) return metodo === "PUT";
  if (ruta === "/api/chat/conversaciones") return ["GET", "POST"].includes(metodo);
  if (/^\/api\/chat\/conversaciones\/[^/]+\/(mensajes|adjuntos|ubicaciones)$/.test(ruta)) return ["GET", "POST"].includes(metodo);
  if (ruta === "/api/kyc") return ["GET", "DELETE"].includes(metodo);
  if (ruta === "/api/kyc/consentimiento") return metodo === "POST";
  if (ruta === "/api/kyc/documentos") return metodo === "POST";
  return false;
}

async function seguirRespuesta(contexto, etiqueta, respuesta) {
  const url = new URL(respuesta.url());
  const metodo = respuesta.request().method();
  if (respuesta.status() < 200 || respuesta.status() >= 300 || !respuestaDeRecurso(metodo, url)) return;
  let datos;
  try {
    datos = await respuesta.json();
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    if (metodo === "GET" && /ERR_ABORTED|aborted|unavailable|Target closed|page has been closed/i.test(mensaje)) return;
    if (/evicted from inspector cache|Response body is not available/i.test(mensaje)) return;
    throw error;
  }
  registrarRecursoDeRespuesta(contexto, etiqueta, metodo, url, respuesta.status(), datos);
}

function seguirSolicitudRecurso(pagina, peticion) {
  const url = new URL(peticion.url());
  if (url.origin !== ORIGEN || !["POST", "PUT", "PATCH", "DELETE"].includes(peticion.method()) || !respuestaDeRecurso(peticion.method(), url)) return;
  let resolver;
  const pendiente = new Promise((resolve) => { resolver = resolve; });
  const limpiar = (completada) => {
    pagina.off("requestfinished", terminada);
    pagina.off("requestfailed", fallida);
    solicitudesPendientes.delete(peticion);
    resolver(completada);
  };
  const terminada = (otra) => { if (otra === peticion) limpiar(true); };
  const fallida = (otra) => { if (otra === peticion) limpiar(false); };
  pagina.on("requestfinished", terminada);
  pagina.on("requestfailed", fallida);
  solicitudesPendientes.set(peticion, pendiente);
}

async function esperarRastreo() {
  while (respuestasPendientes.size > 0) await Promise.allSettled([...respuestasPendientes]);
  assert.deepEqual(erroresRastreo, [], `Errores registrando recursos sintéticos: ${JSON.stringify(erroresRastreo, null, 2)}`);
}

function normalizarTexto(valor) {
  return valor.replace(/\s+/g, " ").trim();
}

function nombreArchivo(nombre) {
  return nombre.replace(/[^a-zA-Z0-9_.-]/g, "-");
}

async function captura(pagina, nombre, fullPage = true) {
  await pagina.screenshot({ path: path.join(CAPTURAS, `${nombreArchivo(nombre)}.png`), fullPage });
}

async function ir(pagina, ruta = "/") {
  await pagina.goto(`${BASE}#${ruta}`, { waitUntil: "domcontentloaded" });
  await pagina.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function esperarHeading(pagina, nombre) {
  await pagina.getByRole("heading", { name: nombre, exact: true }).waitFor();
}

async function api(contexto, ruta, opciones = {}) {
  const metodo = opciones.method ?? "GET";
  const url = new URL(ruta, BASE);
  const esperados = Array.isArray(opciones.esperado) ? opciones.esperado : [opciones.esperado ?? 200];
  const respuesta = await contexto.request.fetch(url.href, {
    method: metodo,
    headers: { origin: ORIGEN, "cf-connecting-ip": IP_PRUEBA, ...(typeof opciones.body === "string" ? { "content-type": "application/json" } : {}), ...opciones.headers },
    data: opciones.body,
  });
  const texto = await respuesta.text();
  let datos = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = texto;
  }
  assert.ok(
    esperados.includes(respuesta.status()),
    `API ${metodo} ${ruta}: esperado ${esperados.join("/")}, recibido ${respuesta.status()} ${texto.slice(0, 500)}`,
  );
  registrarRecursoDeRespuesta(contexto, etiquetasContexto.get(contexto), metodo, url, respuesta.status(), datos);
  return { respuesta, datos };
}

function observar(contexto, etiqueta) {
  const estado = { etiqueta, errores: [], negativa: null, negativasCubiertas: [], negativasRutas: new Set(), offline: false };
  monitores.push(estado);

  function observarPagina(pagina) {
    pagina.on("request", (peticion) => seguirSolicitudRecurso(pagina, peticion));
    pagina.on("pageerror", (error) => estado.errores.push(`pageerror: ${error.message}`));
    pagina.on("console", (mensaje) => {
      if (mensaje.type() !== "error") return;
      const ubicacion = mensaje.location().url;
      const negativa = estado.negativa;
      const coincide = negativa && new URL(ubicacion, BASE).pathname === negativa.path;
      if (coincide && /Failed to load resource/.test(mensaje.text())) return;
      if (/Failed to load resource/.test(mensaje.text()) && estado.negativasRutas.has(new URL(ubicacion, BASE).pathname)) return;
      if (estado.offline && /ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(mensaje.text())) return;
      estado.errores.push(`console: ${mensaje.text()} (${ubicacion})`);
    });
    pagina.on("requestfailed", (peticion) => {
      const fallo = peticion.failure()?.errorText ?? "error de red";
      if (fallo.includes("ERR_ABORTED")) return;
      if (estado.offline && /ERR_INTERNET_DISCONNECTED|ERR_FAILED|ERR_NETWORK_CHANGED/.test(fallo)) return;
      estado.errores.push(`red: ${fallo} ${peticion.url()}`);
    });
    pagina.on("response", (respuesta) => {
      const url = new URL(respuesta.url());
      if (url.origin !== ORIGEN) return;
      if (respuesta.status() < 400) {
        if (respuestaDeRecurso(respuesta.request().method(), url)) {
          const pendiente = seguirRespuesta(contexto, etiqueta, respuesta).catch((error) => {
            erroresRastreo.push(`${etiqueta}: ${respuesta.request().method()} ${url.pathname}: ${error instanceof Error ? error.message : String(error)}`);
          });
          respuestasPendientes.add(pendiente);
          void pendiente.then(() => respuestasPendientes.delete(pendiente));
        }
        return;
      }
      const negativa = estado.negativa;
      if (
        negativa
        && url.pathname === negativa.path
        && respuesta.request().method() === negativa.method
        && respuesta.status() === negativa.status
      ) {
        estado.negativasCubiertas.push(negativa.etiqueta);
        estado.negativasRutas.add(url.pathname);
        return;
      }
      estado.errores.push(`HTTP ${respuesta.status()}: ${respuesta.request().method()} ${url.pathname}${url.search}`);
    });
  }

  contexto.on("page", observarPagina);
  return estado;
}

async function nuevoContexto(etiqueta, opciones = {}) {
  const contexto = await navegador.newContext({
    viewport: { width: 1440, height: 900 },
    locale: "es-VE",
    timezoneId: "America/Caracas",
    bypassCSP: true,
    permissions: opciones.permisos ?? [],
    ...opciones.contexto,
    extraHTTPHeaders: { "cf-connecting-ip": IP_PRUEBA, ...opciones.contexto?.extraHTTPHeaders },
  });
  contextos.set(etiqueta, contexto);
  etiquetasContexto.set(contexto, etiqueta);
  observar(contexto, etiqueta);
  return contexto;
}

function assertSinErrores(etapa) {
  const errores = [
    ...monitores.flatMap((estado) => estado.errores.map((error) => `${estado.etiqueta}: ${error}`)),
    ...erroresRastreo.map((error) => `rastreo: ${error}`),
  ];
  assert.deepEqual(errores, [], `Errores del navegador en ${etapa}:\n${errores.join("\n")}`);
  for (const estado of monitores) {
    if (estado.negativa) assert.ok(estado.negativasCubiertas.includes(estado.negativa.etiqueta), `No se cubrió el negativo aislado ${estado.negativa.etiqueta}`);
  }
}

async function auditar(pagina, nombre) {
  await pagina.addScriptTag({ path: axePath });
  const resultado = await pagina.evaluate(async () => window.axe.run(document, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21aa"] },
  }));
  if (resultado.violations.length > 0) {
    const detalle = resultado.violations.map((violacion) => ({
      id: violacion.id,
      impacto: violacion.impact,
      ayuda: violationAyuda(violacion),
      nodos: violacion.nodes.map((nodo) => ({ objetivo: nodo.target, fallo: nodo.failureSummary })),
    }));
    await writeFile(path.join(CAPTURAS, `axe-${nombreArchivo(nombre)}.json`), JSON.stringify(detalle, null, 2));
    assert.fail(`axe ${nombre}: ${JSON.stringify(detalle, null, 2)}`);
  }
  const incompletos = resultado.incomplete.flatMap((violacion) => {
    if (violacion.nodes.length > 0) return violacion.nodes.map((nodo) => ({ violacion, nodo }));
    return [{ violacion, nodo: null }];
  });
  const objetivosContraste = incompletos
    .filter(({ violacion }) => violacion.id === "color-contrast" && violacion.nodes.length > 0)
    .map(({ nodo }) => nodo.target);
  const contrastes = objetivosContraste.length > 0
    ? await pagina.evaluate((objetivos) => objetivos.map((objetivo) => {
      const revision = (motivo) => ({ estado: "revision", motivo });
      const normalizar = (valor) => valor.replace(/\s+/g, " ").trim();
      const visible = (elemento) => {
        if (!elemento || !(elemento instanceof Element)) return false;
        if (elemento.closest("[aria-hidden='true'], [inert], .sr-only")) return false;
        const estilo = getComputedStyle(elemento);
        const caja = elemento.getBoundingClientRect();
        return estilo.display !== "none" && estilo.visibility !== "hidden" && estilo.opacity !== "0" && caja.width > 0 && caja.height > 0;
      };
      if (!Array.isArray(objetivo) || typeof objetivo[0] !== "string") return revision("El objetivo de Axe no se puede resolver a un elemento del documento.");
      let elemento;
      try {
        elemento = document.querySelector(objetivo[0]);
      } catch {
        return revision("El selector del objetivo de Axe no es válido.");
      }
      if (!elemento) return revision("El elemento señalado por Axe ya no existe.");
      if (!visible(elemento)) return revision("El elemento no es visible; Axe no aporta un caso de contraste visible comprobable.");

      const lienzo = document.createElement("canvas");
      lienzo.width = 1;
      lienzo.height = 1;
      const contexto = lienzo.getContext("2d", { willReadFrequently: true });
      if (!contexto) return revision("El navegador no permitió crear el lienzo para medir colores.");
      const colorDe = (css) => {
        if (!css) return { r: 0, g: 0, b: 0, a: 0 };
        contexto.clearRect(0, 0, 1, 1);
        contexto.fillStyle = "#010203";
        const centinela = contexto.fillStyle;
        contexto.fillStyle = css;
        if (contexto.fillStyle === centinela && css !== centinela) {
          const compacto = css.replace(/\s+/g, "").toLowerCase();
          if (!["#010203", "rgb(1,2,3)", "rgba(1,2,3,1)"].includes(compacto)) return null;
        }
        contexto.fillRect(0, 0, 1, 1);
        const pixel = contexto.getImageData(0, 0, 1, 1).data;
        return { r: pixel[0], g: pixel[1], b: pixel[2], a: pixel[3] / 255 };
      };
      const sobre = (frente, fondo) => {
        const alfa = frente.a + fondo.a * (1 - frente.a);
        if (alfa === 0) return { r: 0, g: 0, b: 0, a: 0 };
        return {
          r: (frente.r * frente.a + fondo.r * fondo.a * (1 - frente.a)) / alfa,
          g: (frente.g * frente.a + fondo.g * fondo.a * (1 - frente.a)) / alfa,
          b: (frente.b * frente.a + fondo.b * fondo.a * (1 - frente.a)) / alfa,
          a: alfa,
        };
      };
      const luminancia = (color) => {
        const canal = (valor) => {
          const lineal = valor / 255;
          return lineal <= 0.04045 ? lineal / 12.92 : ((lineal + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * canal(color.r) + 0.7152 * canal(color.g) + 0.0722 * canal(color.b);
      };
      const muestra = (texto, nodo, estilo, pseudo = null) => {
        if (!normalizar(texto)) return null;
        if (!visible(nodo)) return null;
        if (estilo.textShadow !== "none" || Number.parseFloat(estilo.webkitTextStrokeWidth ?? "0") > 0) {
          return { revision: "El texto tiene sombra o contorno que altera el contraste efectivo y requiere revisión visual." };
        }
        const cadena = [];
        for (let actual = nodo; actual; actual = actual.parentElement) cadena.unshift(actual);
        let fondo = { r: 255, g: 255, b: 255, a: 1 };
        for (const actual of cadena) {
          const fondoEstilo = getComputedStyle(actual);
          if (fondoEstilo.backgroundImage !== "none") return { revision: `El fondo efectivo incluye imagen o degradado en ${actual.tagName.toLowerCase()}; el contraste no se puede reducir con seguridad a un color único.` };
          if (Number.parseFloat(fondoEstilo.opacity) !== 1 || fondoEstilo.filter !== "none" || fondoEstilo.backdropFilter !== "none" || fondoEstilo.mixBlendMode !== "normal") {
            return { revision: `El fondo o una capa ancestra usa opacidad, filtro o mezcla en ${actual.tagName.toLowerCase()}; requiere revisión visual del fondo compuesto.` };
          }
          const colorFondo = colorDe(fondoEstilo.backgroundColor);
          if (!colorFondo) return { revision: `No se pudo interpretar el color de fondo calculado ${fondoEstilo.backgroundColor}.` };
          fondo = sobre(colorFondo, fondo);
        }
        if (pseudo) {
          if (estilo.backgroundImage !== "none") return { revision: "El pseudo-elemento del texto usa una imagen o degradado de fondo." };
          if (Number.parseFloat(estilo.opacity) !== 1 || estilo.filter !== "none" || estilo.mixBlendMode !== "normal") return { revision: "El pseudo-elemento del texto usa opacidad, filtro o mezcla." };
          const colorPseudo = colorDe(estilo.backgroundColor);
          if (!colorPseudo) return { revision: `No se pudo interpretar el color de fondo del pseudo-elemento ${estilo.backgroundColor}.` };
          fondo = sobre(colorPseudo, fondo);
        }
        const frente = colorDe(estilo.color);
        if (!frente) return { revision: `No se pudo interpretar el color de texto calculado ${estilo.color}.` };
        if (frente.a === 0 && estilo.color !== "transparent" && estilo.color !== "rgba(0, 0, 0, 0)") return { revision: `No se pudo interpretar el color de texto calculado ${estilo.color}.` };
        const textoEfectivo = sobre(frente, fondo);
        const tamano = Number.parseFloat(estilo.fontSize);
        const peso = Number.parseFloat(estilo.fontWeight);
        const grande = tamano >= 24 || tamano >= 18.66 && (peso >= 700 || estilo.fontWeight === "bold");
        const minimo = grande ? 3 : 4.5;
        const claro = Math.max(luminancia(textoEfectivo), luminancia(fondo));
        const oscuro = Math.min(luminancia(textoEfectivo), luminancia(fondo));
        const proporcion = (claro + 0.05) / (oscuro + 0.05);
        return {
          texto: normalizar(texto).slice(0, 120),
          colorTexto: estilo.color,
          colorFondo: `rgb(${Math.round(fondo.r)}, ${Math.round(fondo.g)}, ${Math.round(fondo.b)})`,
          tamano,
          peso,
          grande,
          minimo,
          proporcion,
        };
      };

      const muestras = [];
      const recorredor = document.createTreeWalker(elemento, NodeFilter.SHOW_TEXT);
      for (let texto = recorredor.nextNode(); texto; texto = recorredor.nextNode()) {
        if (!texto.parentElement) continue;
        const encontrada = muestra(texto.nodeValue, texto.parentElement, getComputedStyle(texto.parentElement));
        if (encontrada?.revision) return revision(encontrada.revision);
        if (encontrada) muestras.push(encontrada);
      }
      for (const pseudo of ["::before", "::after"]) {
        const estilo = getComputedStyle(elemento, pseudo);
        const contenido = (estilo.content ?? "").replace(/^(["'])(.*)\1$/, "$2");
        if (!contenido || contenido === "none" || contenido === "normal") continue;
        const encontrada = muestra(contenido, elemento, estilo, pseudo);
        if (encontrada?.revision) return revision(encontrada.revision);
        if (encontrada) muestras.push(encontrada);
      }
      if (elemento instanceof HTMLInputElement || elemento instanceof HTMLTextAreaElement) {
        if (elemento.value) {
          const encontrada = muestra(elemento.value, elemento, getComputedStyle(elemento));
          if (encontrada?.revision) return revision(encontrada.revision);
          if (encontrada) muestras.push(encontrada);
        } else if (elemento.placeholder) {
          const estilo = getComputedStyle(elemento, "::placeholder");
          const encontrada = muestra(elemento.placeholder, elemento, estilo, "::placeholder");
          if (encontrada?.revision) return revision(encontrada.revision);
          if (encontrada) muestras.push(encontrada);
        }
      }
      if (muestras.length === 0) return revision("Axe no identificó texto visible cuyo color y fondo se puedan medir de forma determinista.");
      const peor = muestras.reduce((actual, candidata) => candidata.proporcion < actual.proporcion ? candidata : actual);
      return { estado: "comprobado", ...peor, muestras: muestras.length };
    }), objetivosContraste) : [];

  const comprobados = [];
  const revisiones = [];
  let indiceContraste = 0;
  for (const { violacion, nodo } of incompletos) {
    const base = {
      pagina: nombre,
      regla: violacion.id,
      ayuda: violacion.help,
      objetivo: nodo?.target ?? null,
      fallo: nodo?.failureSummary ?? "Axe no devolvió nodos individuales.",
    };
    if (violacion.id === "color-contrast" && nodo) {
      const comprobacion = contrastes[indiceContraste];
      indiceContraste += 1;
      if (comprobacion.estado === "comprobado") {
        if (comprobacion.proporcion + 0.000001 < comprobacion.minimo) {
          comprobados.push({ ...base, ...comprobacion, estado: "incumplimiento" });
        } else {
          comprobados.push({ ...base, ...comprobacion });
        }
      } else {
        const revision = {
          ...base,
          estado: "revision_manual",
          motivo: comprobacion.motivo,
          instruccion: "Revisar visualmente el texto y su fondo efectivo en esta vista; confirmar 4,5:1, o 3:1 si es texto grande, y registrar evidencia antes de darlo por superado.",
        };
        revisiones.push(revision);
        revisionesAxe.push(revision);
      }
    } else {
      const revision = {
        ...base,
        estado: "revision_manual",
        motivo: `Axe devolvió incomplete para ${violacion.id}; ${nodo?.failureSummary ?? "la regla no produjo un resultado determinista"}. El test no convierte esa indefinición en cumplimiento.`,
        instruccion: `Revisar manualmente el objetivo según “${violacion.help}”, repetir la condición indicada por Axe y registrar el resultado WCAG; no existe una comprobación automática fiable para este caso.`,
      };
      revisiones.push(revision);
      revisionesAxe.push(revision);
    }
  }
  await writeFile(
    path.join(CAPTURAS, `axe-${nombreArchivo(nombre)}-incompleto.json`),
    JSON.stringify({ pagina: nombre, incumplimientosAutomaticos: 0, comprobados, revisiones }, null, 2),
  );
  const fallosContraste = comprobados.filter((comprobacion) => comprobacion.estado === "incumplimiento");
  assert.deepEqual(fallosContraste, [], `Contraste manual insuficiente en ${nombre}: ${JSON.stringify(fallosContraste, null, 2)}`);
  if (comprobados.length > 0) {
    const proporciones = comprobados.filter((comprobacion) => comprobacion.estado === "comprobado").map((comprobacion) => comprobacion.proporcion);
    const peor = proporciones.length > 0 ? Math.min(...proporciones) : null;
    pass(`contraste manual calculado ${nombre}: ${proporciones.length} nodos incomplete de Axe resueltos${peor === null ? "" : `, peor ratio ${peor.toFixed(2)}:1`}`);
  }
  for (const revision of revisiones) console.log(`REVISION axe ${nombre}: ${revision.regla} ${JSON.stringify(revision.objetivo)}: ${revision.motivo}`);
  if (revisiones.length > 0) {
    console.log(`REVISION axe ${nombre}: 0 incumplimientos automáticos, ${revisiones.length} casos incomplete documentados sin declarar PASS`);
  } else {
    pass(`axe WCAG 2.1 A/AA/21AA ${nombre}: 0 incumplimientos${comprobados.length ? `, ${comprobados.length} incomplete comprobados por contraste calculado` : ""}`);
  }
}

function violationAyuda(violacion) {
  return `${violacion.help} — ${violacion.helpUrl}`;
}

async function medirLayout(pagina, opciones = {}) {
  await pagina.evaluate(async () => {
    const finitas = document.getAnimations().filter((animacion) => animacion.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.all(finitas.map((animacion) => animacion.finished.catch(() => undefined)));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const medida = await pagina.evaluate((internos) => {
    const visibles = (elemento) => {
      const estilo = getComputedStyle(elemento);
      const caja = elemento.getBoundingClientRect();
      return estilo.display !== "none" && estilo.visibility !== "hidden" && estilo.opacity !== "0" && caja.width > 0 && caja.height > 0;
    };
    const nombre = (elemento) => (elemento.getAttribute("aria-label")
      ?? elemento.getAttribute("title")
      ?? elemento.innerText
      ?? elemento.textContent
      ?? elemento.tagName).replace(/\s+/g, " ").trim().slice(0, 140);
    const selector = [
      "a[href]",
      "button",
      "input:not([type='hidden'])",
      "select",
      "textarea",
      "[role='button']",
      "[tabindex='0']",
      "label:has(input[type='file'])",
    ].join(",");
    const elementos = [...document.querySelectorAll(selector)].flatMap((elemento) => {
      if (elemento.closest("[aria-hidden='true'], [inert], .sr-only")) return [];
      if (elemento.matches("input[type='checkbox'], input[type='radio']")) {
        const etiqueta = elemento.closest("label");
        return etiqueta ? [etiqueta] : [];
      }
      if (elemento.matches("input[type='file']")) {
        const etiqueta = elemento.closest("label");
        return etiqueta ? [etiqueta] : [];
      }
      if (elemento.matches("input") && elemento.tabIndex < 0 && elemento.closest("label")) return [];
      return [elemento];
    });
    const unicos = [...new Set(elementos)].filter(visibles);
    const pequenos = unicos.flatMap((elemento) => {
      const caja = elemento.getBoundingClientRect();
      if (caja.width >= 44 && caja.height >= 44) return [];
      return [{
        elemento: elemento.tagName,
        nombre: nombre(elemento),
        ancho: Number(caja.width.toFixed(2)),
        alto: Number(caja.height.toFixed(2)),
      }];
    });
    const desbordesInternos = internos
      ? [...document.querySelectorAll(".chat__diseno, .hilo, .composer, .hilo__mensajes, .conversaciones__lista")]
        .filter(visibles)
        .flatMap((elemento) => elemento.scrollWidth > elemento.clientWidth + 1
          ? [{ clase: elemento.className, ancho: elemento.clientWidth, contenido: elemento.scrollWidth }]
          : [])
      : [];
    const culpables = [...document.querySelectorAll("body *")].flatMap((elemento) => {
      const caja = elemento.getBoundingClientRect();
      if (caja.width === 0 && caja.height === 0) return [];
      if (caja.right <= document.documentElement.clientWidth + 1 && caja.left >= -1) return [];
      return [{
        etiqueta: `${elemento.tagName.toLowerCase()}${elemento.className ? `.${String(elemento.className).trim().split(/\\s+/).join(".")}` : ""}`,
        izquierda: Number(caja.left.toFixed(1)),
        derecha: Number(caja.right.toFixed(1)),
        texto: (elemento.innerText ?? "").replace(/\\s+/g, " ").trim().slice(0, 60),
      }];
    });
    return {
      ancho: document.documentElement.clientWidth,
      documento: document.documentElement.scrollWidth,
      cuerpo: document.body.scrollWidth,
      pequenos,
      desbordesInternos,
      culpables: culpables.slice(0, 30),
    };
  }, Boolean(opciones.internos));
  assert.ok(
    medida.documento <= medida.ancho + 1 && medida.cuerpo <= medida.ancho + 1,
    `Desbordamiento horizontal: ${JSON.stringify(medida)}`,
  );  assert.deepEqual(medida.desbordesInternos, [], `Desbordamiento interno: ${JSON.stringify(medida.desbordesInternos)}`);
  if (opciones.tactiles !== false) assert.deepEqual(medida.pequenos, [], `Objetivos táctiles menores de 44 px: ${JSON.stringify(medida.pequenos, null, 2)}`);
  return medida;
}

async function comprobarFoco(pagina, traza = []) {
  const estado = await pagina.evaluate(() => {
    const activo = document.activeElement;
    if (!activo) return { visible: false, motivo: "sin elemento activo" };
    const objetivo = activo.matches("input[type='file']")
      ? activo.closest("label") ?? activo
      : activo.closest(".campo__prefijo") ?? activo;
    const estilo = getComputedStyle(objetivo);
    const ancho = Number.parseFloat(estilo.outlineWidth);
    const visible = objetivo.getClientRects().length > 0 && (estilo.outlineStyle !== "none" && ancho >= 2 || estilo.boxShadow !== "none");
    return {
      visible,
      motivo: `${objetivo.tagName} ${(objetivo.getAttribute("aria-label") ?? objetivo.innerText ?? objetivo.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 100)}`,
      focoVisible: activo.matches(":focus-visible")
        || objetivo.matches(":focus-visible, :focus-within")
        || Boolean(activo.closest("[role='dialog']") && activo.matches(":focus")),
    };
  });
  assert.ok(estado.visible && estado.focoVisible, `Foco visible ausente: ${JSON.stringify(estado)} traza=${JSON.stringify(traza)}`);
}

async function comprobarTeclado(pagina, nombre) {
  await pagina.reload();
  await pagina.locator(".skip-link").waitFor();
  await pagina.waitForFunction(() => {
    const contenido = document.querySelector("#contenido");
    if (!contenido) return false;
    if (contenido.querySelector('[aria-busy="true"]')) return false;
    return Boolean(contenido.querySelector('a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]'));
  }, undefined, { timeout: 30000 });
  await pagina.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await pagina.keyboard.press("Tab");
  await pagina.getByRole("link", { name: "Saltar al contenido" }).waitFor();
  await comprobarFoco(pagina);
  await pagina.keyboard.press("Enter");
  assert.equal(await pagina.evaluate(() => document.activeElement?.id), "contenido");
  const traza = [];
  for (let indice = 0; indice < 10; indice += 1) {
    const anterior = await pagina.evaluate(() => {
      const activo = document.activeElement;
      if (!(activo instanceof HTMLElement)) return { etiqueta: "sin elemento", conectado: false };
      return {
        etiqueta: `${activo.tagName.toLowerCase()}.${String(activo.className ?? "").trim().split(/\s+/).join(".")}${activo.id ? `#${activo.id}` : ""}`,
        conectado: activo.isConnected,
      };
    });
    traza.push(anterior.etiqueta);
    await pagina.keyboard.press("Tab");
    const fuera = await pagina.evaluate(() => document.activeElement === document.body);
    if (fuera) {
      assert.ok(anterior.conectado, `El foco se perdió al recargar la vista: ${JSON.stringify(traza)}`);
      break;
    }
    await comprobarFoco(pagina, traza);
  }
  pass(`foco visible y navegación por teclado ${nombre}`);
}

async function comprobarDialogoTeclado(pagina, disparador, nombreDialogo) {
  await disparador.click();
  const dialogo = pagina.getByRole("dialog", { name: nombreDialogo, exact: true });
  await dialogo.waitFor();
  await pagina.waitForFunction(() => Boolean(document.activeElement?.closest("[role='dialog']")));
  await comprobarFoco(pagina);
  const cantidad = await dialogo.evaluate((panel) => panel.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex='0']").length);
  for (let indice = 0; indice < cantidad + 2; indice += 1) {
    await pagina.keyboard.press("Tab");
    assert.ok(await pagina.evaluate(() => Boolean(document.activeElement?.closest("[role='dialog']"))), "El foco escapó del diálogo");
    await comprobarFoco(pagina);
  }
  await pagina.keyboard.press("Escape");
  await dialogo.waitFor({ state: "hidden" });
  const elementoDisparador = await disparador.elementHandle();
  await pagina.waitForFunction((elemento) => document.activeElement === elemento, elementoDisparador);
  await elementoDisparador.dispose();
  pass(`diálogo ${nombreDialogo}: foco atrapado, Escape y retorno al disparador`);
}

async function comprobarMovimientoReducido(pagina, nombre) {
  await pagina.emulateMedia({ reducedMotion: "reduce" });
  const pendientes = await pagina.evaluate(() => [...document.querySelectorAll("*")].flatMap((elemento) => {
    const estados = [getComputedStyle(elemento), getComputedStyle(elemento, "::before"), getComputedStyle(elemento, "::after")];
    return estados.flatMap((estilo, indice) => {
      const animacion = estilo.animationName !== "none" && estilo.animationDuration.split(",").some((duracion) => Number.parseFloat(duracion) > 0.01);
      const transicion = estilo.transitionDuration.split(",").some((duracion) => Number.parseFloat(duracion) > 0.01);
      return animacion || transicion ? [{ elemento: elemento.tagName, pseudo: indice, animacion, transicion }] : [];
    });
  }));
  assert.deepEqual(pendientes, [], `Movimiento no reducido en ${nombre}: ${JSON.stringify(pendientes)}`);
  assert.equal(await pagina.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), "auto");
  await captura(pagina, `movimiento-reducido-${nombre}-390`);
  pass(`prefers-reduced-motion ${nombre}`);
}

async function registrarCuenta(contexto, etiqueta, ciudad) {
  const correo = `cierre-${etiqueta}-${CORRIDA}@example.com`;
  const nombre = `Cuenta ${etiqueta} ${CORTO}`;
  const usuario = `cierre_${etiqueta}_${CORRIDA}`.toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 30);
  const cuenta = { contexto, etiqueta, correo, usuario, clave: CLAVE, nombre, ciudad, id: null, creada: false, sesionCerrada: false };
  cuentas.set(etiqueta, cuenta);
  const pagina = await contexto.newPage();
  await ir(pagina, "/perfil");
  await esperarHeading(pagina, "Qué bueno verte de nuevo.");
  await pagina.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await pagina.getByLabel("Nombre", { exact: true }).fill(nombre);
  await pagina.getByLabel("Nombre de usuario", { exact: true }).fill(usuario);
  await pagina.getByLabel("Correo", { exact: true }).fill(correo);
  await pagina.getByRole("combobox", { name: /Ciudad/ }).selectOption({ label: ciudad });
  await pagina.locator("input[name='clave']").fill(CLAVE);
  await pagina.getByRole("button", { name: "Crear mi cuenta", exact: true }).click();
  await esperarHeading(pagina, "Tu espacio en Car Market.");
  await esperarHeading(pagina, nombre);
  const sesion = await api(contexto, "/api/auth/sesion");
  assert.equal(sesion.datos.usuario.correo, correo);
  assert.equal(sesion.datos.usuario.usuario, usuario);
  assert.equal(sesion.datos.usuario.rol, "particular");
  assert.ok(UUID.test(sesion.datos.usuario.id));
  registrarSesionSintetica(cuenta, sesion.datos.usuario);
  cuenta.pagina = pagina;
  const galletas = await contexto.cookies();
  const sesionCookie = galletas.find((galleta) => galleta.name === "ruta_sesion");
  assert.ok(sesionCookie?.httpOnly);
  assert.equal(sesionCookie.sameSite, "Lax");
  apiAuxiliar.add("ID de cuenta leído por /api/auth/sesion (la UI no expone el UUID)");
  pass(`registro UI real ${etiqueta}, sesión HttpOnly y UUID`);
  return cuenta;
}

async function verificarPublicarSinSesion(visitante) {
  await ir(visitante.pagina, "/publicar");
  await esperarHeading(visitante.pagina, "Inicia sesión para publicar.");
  const acceso = visitante.pagina.getByRole("link", { name: "Ir a mi cuenta", exact: true });
  await acceso.waitFor();
  assert.equal(await acceso.getAttribute("href"), "#/perfil");
  assert.equal(await visitante.pagina.getByRole("button", { name: "Elegir fotos", exact: true }).count(), 0);
  pass("formulario de publicación sin sesión: acceso bloqueado y enlace real a /perfil");
}

async function publicarCarro(vendedor) {
  const { pagina, contexto } = vendedor;
  await ir(pagina, "/publicar");
  await esperarHeading(pagina, "Publica tu carro.");
  await pagina.getByRole("button", { name: "Continuar", exact: true }).click();
  await esperarHeading(pagina, "Datos del vehículo");
  assert.equal(await pagina.locator(".campo__error").count(), 10);
  const marca = pagina.getByLabel("Marca", { exact: true });
  assert.equal(await marca.getAttribute("aria-invalid"), "true");
  assert.equal(await marca.getAttribute("aria-describedby"), "error-marca");
  await pagina.waitForFunction(() => document.activeElement?.getAttribute("aria-describedby") === "error-marca");
  pass("formulario de publicación: 10 errores accesibles y foco en el primer campo inválido");

  await marca.fill("Toyota");
  await pagina.getByLabel("Modelo", { exact: true }).fill(MODELO);
  await pagina.getByLabel("Año", { exact: true }).fill("2024");
  await pagina.getByLabel("Kilometraje", { exact: true }).fill("12345");
  await pagina.getByRole("combobox", { name: /^Tipo de carro/ }).selectOption("suv");
  await pagina.getByRole("combobox", { name: /^Condición/ }).selectOption("usado");
  await pagina.getByRole("combobox", { name: /^Combustible/ }).selectOption("hibrido");
  await pagina.getByRole("combobox", { name: /^Transmisión/ }).selectOption("automatica");
  await pagina.getByRole("combobox", { name: /^Ciudad/ }).selectOption({ label: "Maracaibo" });
  await pagina.getByLabel("Sector o urbanización", { exact: true }).fill(`Prueba ${CORTO}`);
  await pagina.getByRole("button", { name: "Continuar", exact: true }).click();
  await esperarHeading(pagina, "Fotos y precio");
  await pagina.getByRole("button", { name: "Revisar", exact: true }).click();
  assert.equal(await pagina.locator(".campo__error").count(), 3);
  const precio = pagina.getByRole("spinbutton", { name: /^Precio en dólares/ });
  assert.equal(await precio.getAttribute("aria-invalid"), "true");
  assert.equal(await precio.getAttribute("aria-describedby"), "error-precio");
  await pagina.waitForFunction(() => document.activeElement?.getAttribute("aria-describedby") === "error-precio");
  pass("formulario de publicación: foto, precio y descripción obligatorios con error asociado y foco accesible");

  const selectorArchivo = pagina.waitForEvent("filechooser");
  await pagina.getByRole("button", { name: "Elegir fotos", exact: true }).click();
  const archivos = await selectorArchivo;
  await archivos.setFiles([path.join(FIXTURES, "sintetico.jpg"), path.join(FIXTURES, "sintetico.png")]);
  await pagina.getByRole("img", { name: "Vista previa 1" }).waitFor();
  await pagina.getByRole("img", { name: "Vista previa 2" }).waitFor();
  await pagina.getByRole("spinbutton", { name: /^Precio en dólares/ }).fill("21000");
  await pagina.getByRole("spinbutton", { name: /^Precio anterior/ }).fill("23500");
  await pagina.getByRole("textbox", { name: /^Descripción/ }).fill(DESCRIPCION);
  await pagina.getByRole("button", { name: "Atrás", exact: true }).click();
  await esperarHeading(pagina, "Datos del vehículo");
  assert.equal(await marca.inputValue(), "Toyota");
  assert.equal(await pagina.getByLabel("Modelo", { exact: true }).inputValue(), MODELO);
  await pagina.getByRole("button", { name: "Continuar", exact: true }).click();
  await esperarHeading(pagina, "Fotos y precio");
  await pagina.getByRole("img", { name: "Vista previa 1" }).waitFor();
  await pagina.getByRole("img", { name: "Vista previa 2" }).waitFor();
  assert.equal(await precio.inputValue(), "21000");
  assert.equal(await pagina.getByRole("textbox", { name: /^Descripción/ }).inputValue(), DESCRIPCION);
  pass("formulario de publicación: datos y dos fotos persisten al volver atrás y continuar");

  await pagina.getByRole("button", { name: "Revisar", exact: true }).click();
  await esperarHeading(pagina, "Revisa tu publicación");
  const publicar = pagina.getByRole("button", { name: "Publicar carro", exact: true });
  assert.equal(await publicar.isDisabled(), true);
  const resumen = normalizarTexto(await pagina.locator("main").innerText());
  assert.ok(resumen.includes(TITULO));
  assert.ok(resumen.includes(DESCRIPCION));
  await auditar(pagina, "publicación revisión");
  await pagina.getByRole("checkbox", { name: /Confirmo que la información/ }).check();
  assert.equal(await publicar.isDisabled(), false);
  await pagina.getByRole("button", { name: "Publicar carro", exact: true }).click();
  await pagina.waitForURL(/#\/auto\/([0-9a-f-]{36})$/i);
  const id = decodeURIComponent(new URL(pagina.url()).hash.slice(1).split("/").at(-1));
  assert.ok(UUID.test(id));
  assert.ok(!id.startsWith("publicacion-"));
  await esperarHeading(pagina, TITULO);
  await captura(pagina, "detalle-1440");
  pass(`publicación UI real con modelo único y URL UUID ${id}`);

  const detalle = await api(contexto, `/api/social/publicaciones/${id}`);
  assert.equal(detalle.datos.publicacion.modelo, MODELO);
  assert.equal(detalle.datos.publicacion.fotos.length, 2);
  assert.equal(detalle.datos.publicacion.descripcion, DESCRIPCION);
  assert.equal(detalle.datos.publicacion.precioAnterior, 23500);
  assert.equal(detalle.datos.publicacion.vendedorId, vendedor.id);
  await esperarRastreo();
  assert.equal(publicaciones.get(id)?.fotos.size, 2, "Las respuestas de creación no registraron las dos fotos sintéticas");
  assert.equal(normalizarTexto(await pagina.locator(".descripcion p").innerText()), DESCRIPCION);
  const ficha = normalizarTexto(await pagina.locator(".ficha").innerText());
  for (const esperado of ["Marca Toyota", `Modelo ${MODELO}`, "Año 2024", "Color No indicado", "Combustible Híbrido", "Transmisión Automática", "Condición Usado", "Publicación Publicación"]) {
    assert.ok(ficha.includes(esperado), `Ficha sin ${esperado}: ${ficha}`);
  }
  await pagina.reload({ waitUntil: "domcontentloaded" });
  await esperarHeading(pagina, TITULO);
  assert.equal(normalizarTexto(await pagina.locator(".descripcion p").innerText()), DESCRIPCION);
  await auditar(pagina, "detalle publicación");
  apiAuxiliar.add("persistencia, UUID, propietario, descripción y dos fotos verificados por API y deep-link recargado");

  await pagina.getByRole("button", { name: "Foto siguiente", exact: true }).click();
  await pagina.getByRole("button", { name: "Ampliar foto 2 de 2", exact: true }).waitFor();
  await pagina.getByRole("button", { name: "Ver foto 1", exact: true }).click();
  await pagina.getByRole("button", { name: "Ampliar foto 1 de 2", exact: true }).waitFor();
  const galeria = pagina.getByRole("region", { name: `Galería de ${TITULO}`, exact: true });
  await galeria.getByRole("button", { name: "Foto siguiente", exact: true }).waitFor();
  assert.match(await pagina.locator(".detalle__precio-anterior del").innerText(), /23[\s.\u00a0]500/);
  assert.match(await pagina.locator(".detalle__publicada").innerText(), /Publicado hace menos de 1 h/);
  const datos = pagina.locator(".detalle__datos");
  assert.equal(normalizarTexto(await datos.innerText()), normalizarTexto("Año 2024 Kilometraje 12.345 km Transmisión Automática Combustible Híbrido Carrocería SUV Condición Usado"));
  assert.match(await pagina.locator(".detalle__ubicacion").innerText(), /Maracaibo, sector Prueba/);
  pass("carrusel de dos fotos sin abrir imagen, precio anterior, specs, ubicación, km y fecha relativa");

  const ampliar = pagina.getByRole("button", { name: "Ampliar galería", exact: true });
  await ampliar.click();
  let zoom = pagina.getByRole("dialog", { name: `${TITULO} · Foto 1`, exact: true });
  await zoom.waitFor();
  await pagina.waitForFunction(() => Boolean(document.activeElement?.closest("[role='dialog']")));
  await comprobarFoco(pagina);
  await zoom.getByRole("button", { name: "Siguiente", exact: true }).click();
  zoom = pagina.getByRole("dialog", { name: `${TITULO} · Foto 2`, exact: true });
  await zoom.waitFor();
  await zoom.getByRole("button", { name: "Anterior", exact: true }).click();
  zoom = pagina.getByRole("dialog", { name: `${TITULO} · Foto 1`, exact: true });
  await zoom.waitFor();
  await pagina.keyboard.press("Escape");
  await zoom.waitFor({ state: "hidden" });
  const elementoAmpliar = await ampliar.elementHandle();
  await pagina.waitForFunction((elemento) => document.activeElement === elemento, elementoAmpliar);
  await elementoAmpliar.dispose();
  pass("detalle por deep-link y recarga: descripción, ficha y zoom navegable con Escape y retorno de foco");
  return id;
}

async function verificarFeedYFavorito(comprador, publicacionId) {
  const { pagina, contexto } = comprador;
  await ir(pagina, "/");
  const feed = pagina.locator(".feed-vehiculos").first();
  await feed.getByRole("link", { name: TITULO, exact: true }).waitFor();
  const tarjeta = pagina.getByRole("article").filter({ has: pagina.getByRole("link", { name: TITULO, exact: true }) });
  await tarjeta.waitFor();
  assert.equal(await tarjeta.count(), 1);
  assert.doesNotMatch(await pagina.locator("body").innerText(), /Maracaibo y San Francisco/i);
  for (const tipo of ["Sedán", "SUV", "Hatchback", "Pickup"]) {
    assert.equal(await pagina.getByRole("button", { name: tipo, exact: true }).count(), 0, `Filtro rápido inesperado: ${tipo}`);
  }
  assert.equal(await pagina.locator("main").getByRole("link", { name: "Publicar carro", exact: true }).count(), 0);
  assert.equal(await pagina.locator("main").getByRole("button", { name: "Publicar carro", exact: true }).count(), 0);
  const columnas = await feed.evaluate((elemento) => getComputedStyle(elemento).gridTemplateColumns);
  assert.equal(columnas.trim().split(/\s+/).length, 1);
  const cajas = await feed.getByRole("article").evaluateAll((articulos) => articulos.slice(0, 2).map((articulo) => {
    const caja = articulo.getBoundingClientRect();
    return { izquierda: caja.left, superior: caja.top, ancho: caja.width };
  }));
  if (cajas.length === 2) assert.ok(cajas[1].superior >= cajas[0].superior + 400 && Math.abs(cajas[0].izquierda - cajas[1].izquierda) < 1);

  const buscador = pagina.getByRole("search");
  const cajaBuscador = await buscador.boundingBox();
  const cajaFeed = await feed.boundingBox();
  assert.ok(cajaBuscador.y < cajaFeed.y);
  await pagina.getByLabel("Buscar carros", { exact: true }).fill(MODELO);
  await feed.getByRole("link", { name: TITULO, exact: true }).waitFor();
  await pagina.waitForFunction(() => document.querySelectorAll(".feed-vehiculos")[0]?.querySelectorAll("article").length === 1);
  assert.equal(await feed.getByRole("article").count(), 1);
  await pagina.getByRole("button", { name: "Borrar búsqueda", exact: true }).click();
  await feed.getByRole("link", { name: TITULO, exact: true }).waitFor();
  pass("feed real de una columna, búsqueda superior por modelo único y ausencia de filtros rápidos/publicar dentro del feed");

  const carrusel = tarjeta.getByRole("region", { name: `Fotos de ${TITULO}`, exact: true });
  await carrusel.focus();
  await carrusel.press("ArrowRight");
  await carrusel.getByRole("status").filter({ hasText: "2 / 2" }).waitFor();
  await carrusel.press("Home");
  await carrusel.getByRole("status").filter({ hasText: "1 / 2" }).waitFor();
  assert.match(await tarjeta.locator("del").innerText(), /23[\s.\u00a0]500/);
  assert.match(await tarjeta.locator(".tarjeta-vehiculo__datos").innerText(), /12[\s.\u00a0]345 km/);
  assert.match(await tarjeta.locator(".tarjeta-vehiculo__datos").innerText(), /Automática/);
  assert.match(await tarjeta.locator(".tarjeta-vehiculo__datos").innerText(), /Híbrido/);
  assert.match(await tarjeta.locator(".tarjeta-vehiculo__ubicacion").innerText(), /Maracaibo, sector Prueba/);
  assert.match(await tarjeta.locator("time").innerText(), /hace menos de 1 h/);
  pass("carrusel por teclado, precio anterior, specs, ubicación, km y fecha relativa en tarjeta");

  await tarjeta.getByRole("button", { name: `Dar me gusta y guardar ${TITULO}`, exact: true }).click();
  const quitar = tarjeta.getByRole("button", { name: `Quitar ${TITULO} de favoritos`, exact: true });
  await quitar.waitFor();
  assert.equal(await quitar.getAttribute("aria-pressed"), "true");
  const persistido = await api(contexto, `/api/social/publicaciones/${publicacionId}`);
  assert.equal(persistido.datos.publicacion.favorito, true);
  const locales = await pagina.evaluate(() => JSON.parse(localStorage.getItem("ruta.favoritos") ?? "[]"));
  assert.ok(locales.includes(publicacionId));
  await pagina.getByRole("link", { name: "Guardados", exact: true }).click();
  await esperarHeading(pagina, "Tus carros favoritos.");
  await pagina.getByRole("heading", { name: "Guardados en tu cuenta", exact: true }).waitFor();
  const guardados = pagina.locator(".feed-vehiculos--guardados[aria-label='Carros favoritos de tu cuenta']");
  await guardados.getByRole("link", { name: TITULO, exact: true }).waitFor();
  assert.equal(await guardados.getByRole("article").count(), 1);
  let listaGuardados = await api(contexto, "/api/social/favoritos");
  assert.deepEqual(listaGuardados.datos.publicaciones.map((publicacion) => publicacion.id), [publicacionId]);
  await pagina.reload({ waitUntil: "domcontentloaded" });
  await guardados.getByRole("link", { name: TITULO, exact: true }).waitFor();
  assert.equal(await guardados.getByRole("article").count(), 1);

  await guardados.getByRole("link", { name: TITULO, exact: true }).click();
  await esperarHeading(pagina, TITULO);
  assert.match(pagina.url(), /#\/auto\/[0-9a-f-]{36}$/i);
  assert.equal(normalizarTexto(await pagina.locator(".descripcion p").innerText()), DESCRIPCION);
  await pagina.reload({ waitUntil: "domcontentloaded" });
  await esperarHeading(pagina, TITULO);
  assert.equal(normalizarTexto(await pagina.locator(".descripcion p").innerText()), DESCRIPCION);

  await ir(pagina, "/guardados");
  const tarjetaGuardada = guardados.getByRole("article").filter({ has: pagina.getByRole("link", { name: TITULO, exact: true }) });
  await tarjetaGuardada.getByRole("button", { name: `Quitar ${TITULO} de favoritos`, exact: true }).click();
  await esperarHeading(pagina, "Todavía no tienes carros favoritos.");
  listaGuardados = await api(contexto, "/api/social/favoritos");
  assert.deepEqual(listaGuardados.datos.publicaciones, []);
  await pagina.waitForFunction((id) => !(JSON.parse(localStorage.getItem("ruta.favoritos") ?? "[]").includes(id)), publicacionId);
  assert.equal(await guardados.count(), 0);

  await pagina.getByRole("link", { name: "Explorar carros", exact: true }).click();
  const tarjetaFeed = pagina.getByRole("article").filter({ has: pagina.getByRole("link", { name: TITULO, exact: true }) });
  await tarjetaFeed.getByRole("button", { name: `Dar me gusta y guardar ${TITULO}`, exact: true }).click();
  await tarjetaFeed.getByRole("button", { name: `Quitar ${TITULO} de favoritos`, exact: true }).waitFor();
  await ir(pagina, "/guardados");
  await guardados.getByRole("link", { name: TITULO, exact: true }).waitFor();
  listaGuardados = await api(contexto, "/api/social/favoritos");
  assert.deepEqual(listaGuardados.datos.publicaciones.map((publicacion) => publicacion.id), [publicacionId]);
  const localesFinales = await pagina.evaluate(() => JSON.parse(localStorage.getItem("ruta.favoritos") ?? "[]"));
  assert.ok(localesFinales.includes(publicacionId));
  apiAuxiliar.add("favorito combinado servidor/localStorage comprobado por API, recarga, detalle, vacío y restauración en Guardados");
  pass("Guardados: una publicación exacta, deep-link recargado, estado vacío al quitar y restauración del favorito");
}

async function crearHistoria(vendedor, publicacionId) {
  const imagen = await readFile(path.join(FIXTURES, "sintetico.jpg"));
  const creada = await api(vendedor.contexto, `/api/social/historias?publicacionId=${encodeURIComponent(publicacionId)}`, {
    method: "POST",
    headers: { "content-type": "image/jpeg" },
    body: imagen,
    esperado: 201,
  });
  assert.equal(creada.datos.historia.publicacionId, publicacionId);
  assert.equal(Date.parse(creada.datos.historia.expiraEn) - Date.parse(creada.datos.historia.creadoEn), 12 * 60 * 60 * 1000);
  apiAuxiliar.add("historia creada por API porque no existe control UI de publicación; cadencia 12 h verificada");
  return creada.datos.historia;
}

async function verificarHistorias(comprador, vendedor, historia) {
  const { pagina } = comprador;
  const respuestaFeed = pagina.waitForResponse((respuesta) => {
    const url = new URL(respuesta.url());
    return url.origin === ORIGEN && url.pathname === "/api/social/feed" && respuesta.request().method() === "GET";
  }, { timeout: 15000 });
  await pagina.reload({ waitUntil: "domcontentloaded" });
  const feed = await respuestaFeed;
  assert.equal(feed.status(), 200, "El feed no respondió correctamente al consultar historias.");
  assert.ok((await feed.json()).historias.some((item) => item.id === historia.id), "La historia creada no llegó al feed del navegador.");
  const disparador = pagina.getByRole("button", { name: `Ver actualización de ${vendedor.nombre}`, exact: true });
  await disparador.waitFor();
  const circulos = await pagina.locator(".historia__miniatura").evaluateAll((elementos) => elementos.map((elemento) => {
    const estilo = getComputedStyle(elemento);
    const caja = elemento.getBoundingClientRect();
    return { radio: estilo.borderRadius, ancho: caja.width, alto: caja.height };
  }));
  assert.ok(circulos.length > 0);
  assert.ok(circulos.every((circulo) => circulo.radio === "50%" && circulo.ancho === circulo.alto && circulo.ancho >= 44));
  await disparador.click();
  const dialogo = pagina.getByRole("dialog", { name: `Actualización de ${vendedor.nombre}`, exact: true });
  await dialogo.waitFor();
  assert.match(await pagina.locator(".historias__cabecera").innerText(), /caducan a las 12 h/i);
  assert.equal(await dialogo.getByRole("img").count(), 1);
  assert.match(await disparador.innerText(), new RegExp(vendedor.nombre.split(" ")[0]));
  assert.match(await dialogo.innerText(), new RegExp(TITULO.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  await pagina.keyboard.press("Escape");
  await dialogo.waitFor({ state: "hidden" });
  assert.equal(historia.publicacionId, await api(comprador.contexto, `/api/social/publicaciones/${historia.publicacionId}`).then((r) => r.datos.publicacion.id));
  pass("historias circulares, historia única vinculada, visor accesible y duración 12 h");
}

async function verificarPerfil(cuenta, publicaciones, guardados) {
  const { pagina, contexto } = cuenta;
  await ir(pagina, "/perfil");
  await esperarHeading(pagina, cuenta.nombre);
  await pagina.waitForFunction(() => document.querySelector(".perfil__metricas")?.getAttribute("aria-busy") === "false");
  const resumen = await api(contexto, "/api/social/cuenta");
  assert.deepEqual(resumen.datos, { publicaciones, guardados });
  const metricas = pagina.locator(".perfil__metricas");
  assert.equal(normalizarTexto(await metricas.getByRole("link", { name: /Publicaciones/ }).innerText()), `${publicaciones} Publicaciones`);
  assert.equal(normalizarTexto(await metricas.getByRole("link", { name: /Carros guardados/ }).innerText()), `${guardados} Carros guardados`);
  const publicar = cuenta.pagina.locator(".perfil__acciones").getByRole("link", { name: "Publicar carro", exact: true });
  const salir = cuenta.pagina.locator(".perfil__acciones").getByRole("button", { name: "Cerrar sesión", exact: true });
  const cajaPublicar = await publicar.boundingBox();
  const cajaSalir = await salir.boundingBox();
  assert.equal(cajaPublicar.height, 48);
  assert.equal(cajaSalir.height, 48);
  assert.ok(cajaPublicar.width <= 220 && cajaSalir.width <= 220);
  apiAuxiliar.add("cifras de perfil comparadas con /api/social/cuenta");
  pass(`perfil ${cuenta.nombre}: cifras reales ${publicaciones}/${guardados} y botones reducidos de 48 px`);
}

async function verificarChat(comprador, vendedor, publicacionId) {
  const { pagina } = comprador;
  await ir(pagina, `/auto/${publicacionId}`);
  await esperarHeading(pagina, TITULO);
  await pagina.getByRole("button", { name: `Chatear con ${vendedor.nombre.split(" ")[0]}`, exact: true }).click();
  await pagina.waitForURL(/#\/chat\?conversacion=([0-9a-f-]{36})/i);
  const conversacionId = pagina.url().match(/conversacion=([0-9a-f-]{36})/i)?.[1];
  assert.ok(UUID.test(conversacionId));
  await pagina.getByRole("textbox", { name: "Escribe un mensaje" }).waitFor();

  const medidas = await pagina.evaluate(() => {
    const shell = document.querySelector(".app-shell").getBoundingClientRect();
    const hilo = document.querySelector(".hilo--activo").getBoundingClientRect();
    return { viewport: innerHeight, shell: shell.height, hilo: hilo.height, pie: getComputedStyle(document.querySelector(".pie")).display };
  });
  assert.ok(Math.abs(medidas.shell - medidas.viewport) <= 1);
  assert.equal(medidas.pie, "none");
  assert.ok(medidas.hilo > medidas.viewport * 0.8);
  pass(`chat real a pantalla completa entre cuentas, conversación UUID ${conversacionId}`);

  await ir(vendedor.pagina, "/chat");
  await vendedor.pagina.getByRole("heading", { name: "Mensajes", exact: true }).waitFor();
  const conversacionVendedor = vendedor.pagina.getByRole("button").filter({ hasText: comprador.nombre });
  await conversacionVendedor.waitFor();

  await api(comprador.contexto, `/api/chat/conversaciones/${conversacionId}/presencia`, { method: "PUT", body: JSON.stringify({ presente: true }) });
  await api(vendedor.contexto, `/api/chat/conversaciones/${conversacionId}/presencia`, { method: "PUT", body: JSON.stringify({ presente: true }) });
  const presenciaComprador = await api(comprador.contexto, "/api/chat/conversaciones");
  const presenciaVendedor = await api(vendedor.contexto, "/api/chat/conversaciones");
  assert.equal(presenciaComprador.datos.conversaciones.find((conversacion) => conversacion.id === conversacionId)?.presencia.enLinea, true);
  assert.equal(presenciaVendedor.datos.conversaciones.find((conversacion) => conversacion.id === conversacionId)?.presencia.enLinea, true);
  await pagina.locator(".hilo__presencia").filter({ hasText: "En línea" }).waitFor({ timeout: 12000 });
  pass("presencia de chat en ambos sentidos por API y estado En línea visible en el hilo");

  const cuadro = pagina.getByRole("textbox", { name: "Escribe un mensaje" });
  const respuestaEscritura = pagina.waitForResponse((respuesta) => {
    if (!respuesta.url().includes(`/api/chat/conversaciones/${conversacionId}/escritura`) || respuesta.request().method() !== "PUT") return false;
    try {
      return respuesta.request().postDataJSON()?.escribiendo === true;
    } catch {
      return false;
    }
  });
  await cuadro.fill(TEXTO_CHAT);
  assert.equal((await respuestaEscritura).status(), 200);
  const estadoEscritura = await api(vendedor.contexto, "/api/chat/conversaciones");
  assert.equal(estadoEscritura.datos.conversaciones.find((conversacion) => conversacion.id === conversacionId)?.presencia.escribiendo, true);
  pass("indicador de escritura del comprador persistido y disponible para el vendedor por API");
  await cuadro.press("Enter");
  const burbuja = pagina.getByRole("article").filter({ hasText: TEXTO_CHAT });
  await burbuja.getByText(/^Enviado a las/).waitFor({ timeout: 5000 });
  let mensajes = await api(comprador.contexto, `/api/chat/conversaciones/${conversacionId}/mensajes?desde=0`);
  const original = mensajes.datos.mensajes.find((mensaje) => mensaje.texto === TEXTO_CHAT);
  assert.ok(original);
  assert.equal(original.entregadoEn, null);
  assert.equal(original.leidoEn, null);
  pass("texto enviado por UI y estado Enviado confirmado por API");

  let liberarAcuse;
  const esperaAcuse = new Promise((resolve) => { liberarAcuse = resolve; });
  await vendedor.pagina.route("**/api/chat/conversaciones/*/acuses", async (route) => {
    await esperaAcuse;
    await route.continue();
  });
  try {
    await conversacionVendedor.click();
    await vendedor.pagina.getByRole("article").filter({ hasText: TEXTO_CHAT }).waitFor();
    await burbuja.getByText(/^Entregado a las/).waitFor({ timeout: 12000 });
    mensajes = await api(comprador.contexto, `/api/chat/conversaciones/${conversacionId}/mensajes?desde=0`);
    const entregado = mensajes.datos.mensajes.find((mensaje) => mensaje.texto === TEXTO_CHAT);
    assert.ok(entregado.entregadoEn);
    assert.equal(entregado.leidoEn, null);
    pass("estado Entregado visible y receipt de entrega confirmado por API");
    liberarAcuse();
    await burbuja.getByText(/^Leído a las/).waitFor({ timeout: 12000 });
    mensajes = await api(comprador.contexto, `/api/chat/conversaciones/${conversacionId}/mensajes?desde=0`);
    const leido = mensajes.datos.mensajes.find((mensaje) => mensaje.texto === TEXTO_CHAT);
    assert.ok(leido.leidoEn);
    pass("estado Leído visible y receipt de lectura confirmado por API");
  } finally {
    liberarAcuse();
    await vendedor.pagina.unroute("**/api/chat/conversaciones/*/acuses");
  }

  const selectorFoto = pagina.waitForEvent("filechooser");
  await pagina.getByRole("button", { name: "Adjuntar foto JPEG, PNG o WebP de hasta 5 MiB", exact: true }).click();
  const chooserFoto = await selectorFoto;
  await chooserFoto.setFiles(path.join(FIXTURES, "sintetico.jpg"));
  await pagina.getByRole("link", { name: "Abrir foto enviada por Tú", exact: true }).waitFor();
  await vendedor.pagina.getByRole("link", { name: `Abrir foto enviada por ${comprador.nombre}`, exact: true }).waitFor({ timeout: 12000 });
  pass("foto sintética enviada por UI y recibida por la otra cuenta");

  await pagina.getByRole("button", { name: "Compartir mi ubicación actual", exact: true }).click();
  const ubicacion = pagina.getByRole("link", { name: /Ver ubicación compartida/ });
  await ubicacion.waitFor();
  const href = await ubicacion.getAttribute("href");
  assert.match(href, /mlat=10\.650000&mlon=-71\.630000/);
  assert.match(await ubicacion.innerText(), /Precisión aproximada: 25 m/);
  await vendedor.pagina.getByRole("link", { name: /Ver ubicación compartida/ }).waitFor({ timeout: 12000 });
  mensajes = await api(comprador.contexto, `/api/chat/conversaciones/${conversacionId}/mensajes?desde=0`);
  const foto = mensajes.datos.mensajes.find((mensaje) => mensaje.tipo === "foto");
  const ubicacionApi = mensajes.datos.mensajes.find((mensaje) => mensaje.tipo === "ubicacion");
  assert.equal(foto.adjunto.mime, "image/jpeg");
  assert.ok(foto.adjunto.bytes > 0 && foto.adjunto.ancho > 0 && foto.adjunto.alto > 0);
  assert.equal(ubicacionApi.ubicacion.latitud, 10.65);
  assert.equal(ubicacionApi.ubicacion.longitud, -71.63);
  assert.equal(ubicacionApi.ubicacion.exactitudM, 25);
  apiAuxiliar.add("adjunto y ubicación simulada verificados en el historial API de la misma conversación");
  pass("ubicación simulada por geolocalización, enlace y precisión visibles y persistidos");
  await captura(pagina, "chat-1440", false);
  return conversacionId;
}

async function verificarPrivacidadChat(tercero, comprador, conversacionId) {
  await ir(tercero.pagina, `/chat?conversacion=${conversacionId}`);
  await esperarHeading(tercero.pagina, "No encontramos esa conversación.");
  const contenido = await tercero.pagina.locator("main").innerText();
  assert.doesNotMatch(contenido, new RegExp(TEXTO_CHAT));
  assert.doesNotMatch(contenido, /Abrir foto enviada|Ver ubicación compartida/);
  const ajeno = await api(tercero.contexto, `/api/chat/conversaciones/${conversacionId}/mensajes?desde=0`, { esperado: 404 });
  assert.equal(ajeno.datos.codigo, "no_encontrado");
  const historial = await api(comprador.contexto, `/api/chat/conversaciones/${conversacionId}/mensajes?desde=0`);
  const foto = historial.datos.mensajes.find((mensaje) => mensaje.tipo === "foto");
  const adjuntoAjeno = await api(tercero.contexto, `/api/chat/adjuntos/${foto.adjunto.id}`, { esperado: 404 });
  assert.equal(adjuntoAjeno.datos.codigo, "no_encontrado");
  apiAuxiliar.add("privacidad de chat ajena: deep-link sin datos y GET negativos aislados de historial/adjunto con 404");
  pass("chat privado: tercero sin acceso por UI ni API, respuestas 404 aisladas");
}

async function verificarKyc(vendedor, tercero) {
  const { pagina, contexto } = vendedor;
  await ir(pagina, "/kyc");
  await esperarHeading(pagina, "Verifica tu cuenta.");
  await esperarHeading(pagina, "Autoriza la revisión");
  assert.match(await pagina.locator(".kyc__consentimiento").innerText(), /bucket privado/);
  assert.match(await pagina.locator(".kyc__consentimiento").innerText(), /No aparecen en el feed ni en el chat/);
  const continuar = pagina.getByRole("button", { name: "Continuar", exact: true });
  assert.equal(await continuar.isDisabled(), true);
  await captura(pagina, "kyc-consentimiento-1440");
  await auditar(pagina, "KYC consentimiento");

  const consentimiento = pagina.getByRole("checkbox", { name: /Acepto que Car Market guarde estas imágenes/ });
  await consentimiento.focus();
  await pagina.keyboard.press("Space");
  await comprobarFoco(pagina);
  assert.equal(await consentimiento.isChecked(), true);
  await continuar.click();
  await esperarHeading(pagina, "Toma las fotos");
  const estado = await api(contexto, "/api/kyc");
  assert.equal(estado.datos.estado, "no_enviado");
  assert.ok(UUID.test(estado.datos.solicitudId));
  const solicitudId = estado.datos.solicitudId;
  const frente = pagina.locator(".kyc__documento").filter({ has: pagina.getByRole("heading", { name: /Cédula frontal/ }) });
  const selfie = pagina.locator(".kyc__documento").filter({ has: pagina.getByRole("heading", { name: /Selfie frontal/ }) });
  await frente.locator("input[type='file']").setInputFiles(path.join(FIXTURES, "sintetico.jpg"));
  await frente.getByRole("img", { name: "Vista previa de cédula frontal" }).waitFor();
  await selfie.locator("input[type='file']").setInputFiles(path.join(FIXTURES, "sintetico.png"));
  await selfie.getByRole("img", { name: "Vista previa de selfie frontal" }).waitFor();
  await captura(pagina, "kyc-carga-sintetica-1440");
  await auditar(pagina, "KYC carga sintética");
  pass("KYC por UI: consentimiento por teclado y carga de fixtures sintéticos 640×480, sin identidad real");

  await pagina.getByRole("button", { name: "Enviar a revisión", exact: true }).click();
  await esperarHeading(pagina, "En revisión");
  await esperarRastreo();
  assert.equal(solicitudesKyc.get(solicitudId)?.documentos.size, 2, "No se registraron los dos documentos KYC sintéticos para su limpieza");
  const pendiente = await api(contexto, "/api/kyc");
  assert.equal(pendiente.datos.estado, "pendiente");
  await captura(pagina, "kyc-pendiente-1440");
  await auditar(pagina, "KYC pendiente");
  pass("KYC sintético enviado a revisión manual y estado pendiente");

  const monitorTercero = monitores.find((estado) => estado.etiqueta === "tercero");
  monitorTercero.negativa = { path: "/api/kyc/admin/solicitudes", method: "GET", status: 403, etiqueta: "admin KYC particular" };
  const respuestaAdmin = tercero.pagina.waitForResponse((respuesta) => respuesta.url().includes("/api/kyc/admin/solicitudes") && respuesta.request().method() === "GET");
  await ir(tercero.pagina, "/admin/kyc");
  await esperarHeading(tercero.pagina, "Esta sección es sólo para administración.");
  assert.match(await tercero.pagina.locator(".kyc__aviso").innerText(), /no tiene permiso para abrir documentos de identidad/);
  assert.equal((await respuestaAdmin).status(), 403);
  assert.ok(monitorTercero.negativasCubiertas.includes("admin KYC particular"));
  monitorTercero.negativa = null;
  const listaAjenas = await api(tercero.contexto, "/api/kyc/admin/solicitudes", { esperado: 403 });
  assert.equal(listaAjenas.datos.codigo, "permiso");
  const detalleAjeno = await api(tercero.contexto, `/api/kyc/admin/solicitudes/${solicitudId}`, { esperado: 403 });
  assert.equal(detalleAjeno.datos.codigo, "permiso");
  await auditar(tercero.pagina, "admin KYC denegado");
  apiAuxiliar.add("privacidad KYC ajena por UI y peticiones negativas API aisladas (403), sin control UI para solicitud de otra cuenta");
  pass("KYC privado: admin denegado por UI y API, acceso ajeno aislado con 403");

  await promoverAdminSintetico(tercero);
  await ir(tercero.pagina, "/admin/kyc");
  await tercero.pagina.reload({ waitUntil: "domcontentloaded" });
  await esperarHeading(tercero.pagina, "Verificación manual.");
  const solicitudAdmin = tercero.pagina.locator(".kyc-admin__solicitud").filter({ hasText: vendedor.nombre });
  await solicitudAdmin.waitFor();
  await solicitudAdmin.click();
  await esperarHeading(tercero.pagina, vendedor.nombre);
  const documentosAdmin = tercero.pagina.locator(".kyc-admin__documento");
  await documentosAdmin.first().waitFor();
  assert.equal(await documentosAdmin.count(), 2);
  for (const documento of await documentosAdmin.all()) {
    const respuestaDocumento = tercero.pagina.waitForResponse((respuesta) => {
      const url = new URL(respuesta.url());
      return url.origin === ORIGEN && /^\/api\/kyc\/documentos\/[0-9a-f-]{36}$/i.test(url.pathname) && respuesta.request().method() === "GET";
    });
    await documento.getByRole("button", { name: "Abrir foto", exact: true }).click();
    const descarga = await respuestaDocumento;
    assert.equal(descarga.status(), 200);
    assert.equal(descarga.headers()["cache-control"], "no-store");
    assert.match(descarga.headers()["content-type"], /^image\/jpeg/);
    const imagen = documento.getByRole("img");
    await imagen.waitFor();
    await imagen.evaluate((elemento) => elemento.decode());
    const medidas = await imagen.evaluate((elemento) => ({ ancho: elemento.naturalWidth, alto: elemento.naturalHeight, completa: elemento.complete }));
    assert.equal(medidas.completa, true);
    assert.ok(medidas.ancho >= 640 && medidas.alto >= 480);
    await documento.getByRole("button", { name: "Cerrar foto", exact: true }).click();
  }
  await auditar(tercero.pagina, "admin KYC autorizado");
  await tercero.pagina.getByRole("button", { name: "Aprobar", exact: true }).click();
  await tercero.pagina.getByRole("button", { name: "Confirmar aprobación", exact: true }).click();
  await tercero.pagina.getByText("Verificación aprobada.", { exact: true }).waitFor();
  const listaAdmin = await api(tercero.contexto, "/api/kyc/admin/solicitudes");
  assert.equal(listaAdmin.datos.solicitudes.find((solicitud) => solicitud.solicitud_id === solicitudId)?.estado, "aprobado");
  assert.equal((await api(vendedor.contexto, "/api/kyc")).datos.estado, "aprobado");
  await ir(pagina, "/kyc");
  await pagina.reload({ waitUntil: "domcontentloaded" });
  await esperarHeading(pagina, "Identidad verificada");
  assert.equal((await api(contexto, "/api/auth/sesion")).datos.usuario.verificado, true);
  apiAuxiliar.add("admin KYC: cuenta sintética promovida sólo en la rama Neon aislada; listado, detalle, dos descargas privadas y aprobación por UI/API");
  pass("KYC administrativo autorizado: documentos privados abiertos, solicitud aprobada y marca verificada visible");

  await ir(pagina, "/kyc");
  await pagina.getByRole("button", { name: "Eliminar documentos", exact: true }).click();
  await pagina.getByRole("button", { name: "Sí, eliminar", exact: true }).click();
  await esperarHeading(pagina, "Autoriza la revisión");
  pass("limpieza UI de documentos KYC sintéticos");
  return solicitudId;
}

async function estadosGate(comprador, vendedor, visitante, conversacionId, publicacionId) {
  return [
    {
      nombre: "feed",
      preparar: async () => {
        await ir(comprador.pagina, "/");
        await comprador.pagina.locator(".feed-vehiculos").first().getByRole("link", { name: TITULO, exact: true }).waitFor();
      },
      pagina: comprador.pagina,
      internos: false,
    },
    {
      nombre: "chat",
      preparar: async () => {
        await ir(comprador.pagina, `/chat?conversacion=${conversacionId}`);
        await comprador.pagina.getByRole("textbox", { name: "Escribe un mensaje" }).waitFor();
        await comprador.pagina.getByRole("article").filter({ hasText: TEXTO_CHAT }).waitFor();
      },
      pagina: comprador.pagina,
      internos: true,
    },
    {
      nombre: "perfil",
      preparar: async () => {
        await ir(comprador.pagina, "/perfil");
        await esperarHeading(comprador.pagina, comprador.nombre);
        await comprador.pagina.waitForFunction(() => document.querySelector(".perfil__metricas")?.getAttribute("aria-busy") === "false");
      },
      pagina: comprador.pagina,
      internos: false,
    },
    {
      nombre: "acceso",
      preparar: async () => {
        await ir(visitante.pagina, "/perfil");
        await visitante.pagina.reload({ waitUntil: "domcontentloaded" });
        await esperarHeading(visitante.pagina, "Qué bueno verte de nuevo.");
      },
      pagina: visitante.pagina,
      internos: false,
    },
    {
      nombre: "registro",
      preparar: async () => {
        await ir(visitante.pagina, "/perfil");
        await esperarHeading(visitante.pagina, "Qué bueno verte de nuevo.");
        await visitante.pagina.getByRole("button", { name: "Crear cuenta", exact: true }).click();
        await esperarHeading(visitante.pagina, "Crea tu cuenta en Car Market.");
      },
      pagina: visitante.pagina,
      internos: false,
    },
    {
      nombre: "kyc",
      preparar: async () => {
        await ir(vendedor.pagina, "/kyc");
        await esperarHeading(vendedor.pagina, "Verifica tu cuenta.");
        await vendedor.pagina.getByRole("heading", { name: "Autoriza la revisión", exact: true }).waitFor();
      },
      pagina: vendedor.pagina,
      internos: false,
    },
  ];
}

async function gatesResponsivos(estados) {
  for (const [ancho, alto] of VIEWPORTS) {
    for (const estado of estados) {
      await estado.pagina.setViewportSize({ width: ancho, height: alto });
      await estado.preparar();
      await medirLayout(estado.pagina, { internos: estado.internos });
      if ((ancho === 1440 && estado.nombre === "feed") || ancho === 390) await captura(estado.pagina, `${estado.nombre}-${ancho}x${alto}`);
    }
    pass(`viewport ${ancho}x${alto}: feed/chat/perfil/acceso/registro/KYC sin overflow ni objetivos menores de 44 px`);
  }

  for (const estado of estados) {
    await estado.pagina.setViewportSize({ width: 320, height: 568 });
    await estado.preparar();
    const estilo = await estado.pagina.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await medirLayout(estado.pagina, { internos: estado.internos });
    await captura(estado.pagina, `texto-200-${estado.nombre}-320`);
    await estilo.evaluate((elemento) => elemento.remove());
    await estado.pagina.setViewportSize({ width: 390, height: 844 });
    await estado.preparar();
    await medirLayout(estado.pagina, { internos: estado.internos });
    pass(`texto 200% ${estado.nombre}: 320 y 390 px sin overflow ni objetivos menores de 44 px`);
  }

  for (const estado of estados) {
    await estado.pagina.setViewportSize({ width: 1440, height: 900 });
    await estado.preparar();
    await comprobarTeclado(estado.pagina, estado.nombre);
  }
}

async function gatesMedios(estados) {
  for (const estado of estados) {
    await estado.pagina.setViewportSize({ width: 390, height: 844 });
    await estado.preparar();
    await comprobarMovimientoReducido(estado.pagina, estado.nombre);
  }
  for (const estado of estados) {
    await estado.pagina.setViewportSize({ width: 390, height: 844 });
    await estado.pagina.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    await estado.preparar();
    await medirLayout(estado.pagina, { internos: estado.internos });
    await auditar(estado.pagina, `${estado.nombre} colores forzados`);
    await captura(estado.pagina, `colores-forzados-${estado.nombre}-390`);
    await estado.pagina.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" });
  }
}

async function gateDialogoFeed(comprador) {
  const { pagina } = comprador;
  await pagina.setViewportSize({ width: 390, height: 844 });
  await ir(pagina, "/");
  await pagina.locator(".feed-vehiculos").first().getByRole("link", { name: TITULO, exact: true }).waitFor();
  await comprobarDialogoTeclado(pagina, pagina.getByRole("button", { name: "Filtros", exact: true }), "Filtrar publicaciones");
  assert.equal(await pagina.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Filtros");
  await pagina.setViewportSize({ width: 1440, height: 900 });
}

async function gateChatMovil(comprador, conversacionId) {
  const { pagina } = comprador;
  await pagina.setViewportSize({ width: 390, height: 844 });
  await ir(pagina, `/chat?conversacion=${conversacionId}`);
  await pagina.getByRole("textbox", { name: "Escribe un mensaje" }).waitFor();
  assert.equal(await pagina.locator(".conversaciones").isVisible(), false);
  assert.equal(await pagina.locator(".hilo--activo").isVisible(), true);
  assert.equal(await pagina.getByRole("button", { name: "Volver a conversaciones", exact: true }).isVisible(), true);
  await medirLayout(pagina, { internos: true });
  await pagina.getByRole("button", { name: "Volver a conversaciones", exact: true }).click();
  await pagina.waitForURL(/#\/chat$/);
  await pagina.getByRole("heading", { name: "Mensajes", exact: true }).waitFor();
  assert.equal(await pagina.locator(".conversaciones").isVisible(), true);
  pass("chat móvil 390 px: hilo a pantalla completa, retorno accesible y sin overflow");
}

async function gateOffline(comprador) {
  const activo = await comprador.pagina.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return false;
    const registros = await navigator.serviceWorker.getRegistrations();
    if (registros.length === 0) return false;
    await navigator.serviceWorker.ready;
    return Boolean(navigator.serviceWorker.controller);
  });
  if (!activo) {
    pass("offline omitido: no hay service worker activo; no se exige PWA");
    return;
  }
  const estado = monitores.find((item) => item.etiqueta === "comprador");
  estado.offline = true;
  try {
    await ir(comprador.pagina, "/");
    await comprador.pagina.getByRole("search").waitFor();
    await comprador.contexto.setOffline(true);
    await comprador.pagina.reload({ waitUntil: "domcontentloaded" });
    await comprador.pagina.getByRole("search").waitFor();
    const urles = await comprador.pagina.evaluate(async () => {
      const nombres = await caches.keys();
      const entradas = await Promise.all(nombres.map((nombre) => caches.open(nombre).then((cache) => cache.keys())));
      return entradas.flat().map((entrada) => entrada.url);
    });
    assert.ok(urles.every((url) => !url.includes("/api/") && !url.includes("kyc")), `Datos sensibles en caché: ${urles.join(", ")}`);
    pass("offline con service worker activo: shell utilizable y sin API/KYC sensible en caché");
  } finally {
    await comprador.contexto.setOffline(false);
    estado.offline = false;
  }
}

async function ejecutarLimpieza(tipo, detalle, accion) {
  try {
    await accion();
    limpieza.acciones.push({ tipo, ...detalle });
  } catch (error) {
    const fallo = { tipo, ...detalle, error: error instanceof Error ? error.message : String(error) };
    limpieza.errores.push(fallo);
    console.error(`LIMPIEZA ${tipo}: ${fallo.error}`);
  }
}

function recursosParaLimpieza() {
  return {
    cuentas: [...cuentas.values()].map(({ etiqueta, id, correo, creada, sesionCerrada }) => ({ etiqueta, id, correo, creada, sesionCerrada })),
    publicaciones: [...publicaciones.values()].map((publicacion) => ({
      id: publicacion.id,
      etiqueta: publicacion.etiqueta,
      vendedorId: publicacion.vendedorId,
      estado: publicacion.estado,
      fotos: [...publicacion.fotos.keys()],
      conversacionId: publicacion.conversacionId,
    })),
    historias: [...historias.values()].map(({ id, etiqueta, publicacionId, expiraEn }) => ({ id, etiqueta, publicacionId, expiraEn })),
    conversaciones: [...conversaciones.values()].map((conversacion) => ({
      id: conversacion.id,
      publicacionId: conversacion.publicacionId,
      compradorId: conversacion.compradorId,
      vendedorId: conversacion.vendedorId,
      mensajes: [...conversacion.mensajes.values()],
      adjuntos: [...conversacion.adjuntos],
      ubicaciones: [...conversacion.ubicaciones],
    })),
    kyc: [...solicitudesKyc.values()].map((solicitud) => ({
      id: solicitud.id,
      etiqueta: solicitud.etiqueta,
      usuarioId: solicitud.usuarioId,
      documentos: [...solicitud.documentos],
      eliminada: solicitud.eliminada,
    })),
    favoritos: [...favoritos.values()].map(({ etiqueta, publicacionId }) => ({ etiqueta, publicacionId })),
  };
}

async function limpiarRecursos() {
  await mkdir(CAPTURAS, { recursive: true });
  try {
    if (solicitudesPendientes.size > 0) {
      let temporizador;
      const resultado = await Promise.race([
        Promise.all([...solicitudesPendientes.values()]).then(() => "completas"),
        new Promise((resolve) => { temporizador = setTimeout(() => resolve("tiempo"), 10000); }),
      ]);
      clearTimeout(temporizador);
      if (resultado === "tiempo") {
        limpieza.limitaciones.push(`Había ${solicitudesPendientes.size} mutaciones de recursos aún en vuelo tras 10 s; se cierran las páginas, pero no se puede garantizar su identificación si el servidor termina después.`);
      }
    }
    await Promise.allSettled([...respuestasPendientes]);
    for (const contexto of contextos.values()) {
      await contexto.setOffline(false).catch(() => {});
      for (const pagina of contexto.pages()) await pagina.close({ runBeforeUnload: false }).catch(() => {});
    }
    await Promise.allSettled([...respuestasPendientes]);

    for (const cuenta of cuentas.values()) {
      await ejecutarLimpieza("recuperar-sesion", { etiqueta: cuenta.etiqueta }, async () => {
        const sesion = await api(cuenta.contexto, "/api/auth/sesion");
        if (sesion.datos.usuario) {
          registrarSesionSintetica(cuenta, sesion.datos.usuario);
        } else {
          assert.equal(cuenta.creada, false, `La cuenta sintética ${cuenta.etiqueta} existe sin sesión recuperable`);
        }
      });
    }

    const vendedor = cuentas.get("vendedor");
    if (vendedor?.id) {
      await ejecutarLimpieza("kyc-consultar", { etiqueta: vendedor.etiqueta }, async () => {
        const estado = await api(vendedor.contexto, "/api/kyc");
        if (estado.datos.solicitudId) registrarSolicitudKyc(vendedor, estado.datos.solicitudId);
      });
    }
    for (const solicitud of solicitudesKyc.values()) {
      await ejecutarLimpieza("kyc-eliminar", { solicitudId: solicitud.id }, async () => {
        await api(solicitud.contexto, `/api/kyc?solicitud=${encodeURIComponent(solicitud.id)}`, {
          method: "DELETE",
          esperado: [200, 404],
        });
        solicitud.eliminada = true;
      });
      for (const documentoId of solicitud.documentos) {
        await ejecutarLimpieza("kyc-verificar-documento", { solicitudId: solicitud.id, documentoId }, async () => {
          await api(solicitud.contexto, `/api/kyc/documentos/${encodeURIComponent(documentoId)}`, { esperado: 404 });
        });
      }
      await ejecutarLimpieza("kyc-verificar-estado", { solicitudId: solicitud.id }, async () => {
        const estado = await api(solicitud.contexto, "/api/kyc");
        assert.equal(estado.datos.estado, "no_enviado");
        assert.equal(estado.datos.solicitudId, null);
      });
    }
    if (solicitudesKyc.size > 0) {
      limpieza.limitaciones.push("KYC marca los documentos como eliminados y cancela la solicitud; conserva metadatos/auditoría por diseño y el borrado físico R2 es best-effort sin API de verificación.");
    }

    for (const favorito of favoritos.values()) {
      await ejecutarLimpieza("favorito-eliminar", { etiqueta: favorito.etiqueta, publicacionId: favorito.publicacionId }, async () => {
        await api(favorito.contexto, `/api/social/publicaciones/${encodeURIComponent(favorito.publicacionId)}/favorito`, {
          method: "DELETE",
        });
        const detalle = await api(favorito.contexto, `/api/social/publicaciones/${encodeURIComponent(favorito.publicacionId)}`);
        assert.equal(detalle.datos.publicacion.favorito, false);
      });
    }

    for (const conversacion of conversaciones.values()) {
      for (const etiqueta of conversacion.etiquetas) {
        const cuenta = cuentas.get(etiqueta);
        await ejecutarLimpieza("chat-presencia-cerrar", { conversacionId: conversacion.id, etiqueta }, async () => {
          await api(cuenta.contexto, `/api/chat/conversaciones/${encodeURIComponent(conversacion.id)}/presencia`, {
            method: "PUT",
            body: JSON.stringify({ presente: false }),
          });
        });
        await ejecutarLimpieza("chat-escritura-cerrar", { conversacionId: conversacion.id, etiqueta }, async () => {
          await api(cuenta.contexto, `/api/chat/conversaciones/${encodeURIComponent(conversacion.id)}/escritura`, {
            method: "PUT",
            body: JSON.stringify({ escribiendo: false }),
          });
        });
      }
      for (const etiqueta of conversacion.etiquetas) {
        const cuenta = cuentas.get(etiqueta);
        await ejecutarLimpieza("chat-verificar-estado", { conversacionId: conversacion.id, etiqueta }, async () => {
          const lista = await api(cuenta.contexto, "/api/chat/conversaciones");
          const estado = lista.datos.conversaciones.find((conversacionListada) => conversacionListada.id === conversacion.id);
          assert.equal(estado?.presencia.enLinea, false);
          assert.equal(estado?.presencia.escribiendo, false);
        });
      }
    }

    for (const publicacion of publicaciones.values()) {
      await ejecutarLimpieza("publicacion-pausar", { publicacionId: publicacion.id }, async () => {
        const pausada = await api(publicacion.contexto, `/api/social/publicaciones/${encodeURIComponent(publicacion.id)}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ estado: "pausada" }),
        });
        assert.equal(pausada.datos.publicacion.estado, "pausada");
        publicacion.estado = "pausada";
      });
      if (publicacion.conversacionId) {
        limpieza.acciones.push({ tipo: "publicacion-fotos-retenidas-por-trigger", publicacionId: publicacion.id, conversacionId: publicacion.conversacionId });
        limpieza.limitaciones.push(`Las fotos de ${publicacion.id} no se pueden borrar por API mientras exista la conversación ${publicacion.conversacionId}; se intenta impedir su servicio pausando la publicación y cualquier fallo queda en errores.`);
        bloquear(
          "publicacion-fotos-con-chat",
          "El trigger publicacion_fotos_con_chat_no_borrar impide eliminar fotos asociadas a una conversación y no existe DELETE de conversaciones.",
          `Fotos sintéticas de ${publicacion.id}; la pausada es la mitigación disponible y su verificación depende de las acciones de limpieza.`,
        );
        continue;
      }
      await ejecutarLimpieza("publicacion-eliminar-fotos", { publicacionId: publicacion.id }, async () => {
        const detalle = await api(publicacion.contexto, `/api/social/publicaciones/${encodeURIComponent(publicacion.id)}`);
        const fotos = new Set([...publicacion.fotos.keys(), ...detalle.datos.publicacion.fotos.map((foto) => foto.id)]);
        for (const fotoId of fotos) {
          await api(publicacion.contexto, `/api/social/publicaciones/${encodeURIComponent(publicacion.id)}/fotos/${encodeURIComponent(fotoId)}`, {
            method: "DELETE",
            esperado: [200, 404],
          });
          publicacion.fotos.delete(fotoId);
          limpieza.acciones.push({ tipo: "publicacion-foto-eliminar", publicacionId: publicacion.id, fotoId });
        }
        const verificado = await api(publicacion.contexto, `/api/social/publicaciones/${encodeURIComponent(publicacion.id)}`);
        assert.deepEqual(verificado.datos.publicacion.fotos, []);
      });
    }

    if (limpieza.acciones.some((accion) => accion.tipo === "publicacion-foto-eliminar")) {
      limpieza.limitaciones.push("La API elimina las filas de fotos y hace un borrado R2 best-effort; no existe endpoint para verificar la desaparición física de los objetos.");
    }

    for (const cuenta of cuentas.values()) {
      await ejecutarLimpieza("cuenta-cerrar-sesion", { etiqueta: cuenta.etiqueta, cuentaId: cuenta.id }, async () => {
        await api(cuenta.contexto, "/api/auth/salir", { method: "POST", body: "{}" });
        const sesion = await api(cuenta.contexto, "/api/auth/sesion");
        assert.equal(sesion.datos.usuario, null);
        cuenta.sesionCerrada = true;
      });
    }

    if ([...publicaciones.values()].some((publicacion) => publicacion.vendedorId)) {
      bloquear("publicaciones-sin-delete", "La API social no expone borrado de publicaciones; PATCH pausada sólo oculta la fila del feed.", "Filas sintéticas conservadas; se intenta pausarlas y eliminar sus fotos cuando no hay conversación.");
    }
    if (historias.size > 0) {
      bloquear("historias-sin-delete", "La API social no expone borrado de historias y no se invoca el cron de limpieza.", "Historias sintéticas y sus objetos R2 conservados hasta su expiración de 12 h.");
    }
    if (conversaciones.size > 0) {
      bloquear("chat-sin-delete", "La API chat no expone borrado de conversaciones, mensajes, adjuntos, ubicaciones ni receipts.", "Filas sintéticas conservadas; se intenta poner presencia y escritura en false para ambos participantes.");
    }
    if ([...cuentas.values()].some((cuenta) => cuenta.creada)) {
      bloquear("cuentas-sin-delete", "La API de autenticación no expone borrado de cuentas.", "Cuentas sintéticas conservadas; se intenta revocar y verificar su sesión.");
    }
  } catch (error) {
    errorLimpieza = error;
    limpieza.errores.push({ tipo: "limpieza-general", error: error instanceof Error ? error.message : String(error) });
  }
  for (const error of erroresRastreo) {
    if (!limpieza.errores.some((fallo) => fallo.tipo === "rastreo" && fallo.error === error)) {
      limpieza.errores.push({ tipo: "rastreo", error });
    }
  }
  try {
    await writeFile(path.join(CAPTURAS, "limpieza.json"), JSON.stringify({
      corrida: CORRIDA,
      estado: errorLimpieza || limpieza.errores.length > 0 ? "fallo" : bloqueos.length > 0 ? "completado_con_bloqueos" : "completado",
      recursos: recursosParaLimpieza(),
      acciones: limpieza.acciones,
      errores: limpieza.errores,
      limitaciones: [...new Set(limpieza.limitaciones)],
      bloqueos,
      revisionesAxe: revisionesAxe.length,
    }, null, 2));
  } catch (error) {
    errorLimpieza = error;
    console.error(`No se pudo escribir limpieza.json: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function principal() {
  validarNeonLocal();
  await mkdir(CAPTURAS, { recursive: true });
  await rm(path.join(CAPTURAS, "fallo.json"), { force: true });
  navegador = await chromium.launch({
    executablePath: "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-proxy-server"],
  });

  const contextoVisitante = await nuevoContexto("visitante");
  const contextoSeller = await nuevoContexto("vendedor");
  const contextoBuyer = await nuevoContexto("comprador", {
    permisos: ["geolocation"],
    contexto: { geolocation: { latitude: 10.65, longitude: -71.63, accuracy: 25 } },
  });
  const contextoTercero = await nuevoContexto("tercero");

  const visitante = { pagina: await contextoVisitante.newPage(), contexto: contextoVisitante };
  await ir(visitante.pagina, "/perfil");
  await esperarHeading(visitante.pagina, "Qué bueno verte de nuevo.");
  await auditar(visitante.pagina, "acceso");
  await captura(visitante.pagina, "acceso-1440");
  await visitante.pagina.getByRole("button", { name: "Crear cuenta", exact: true }).click();
  await esperarHeading(visitante.pagina, "Crea tu cuenta en Car Market.");
  await auditar(visitante.pagina, "registro");
  await visitante.pagina.setViewportSize({ width: 390, height: 844 });
  await captura(visitante.pagina, "registro-390");
  await verificarPublicarSinSesion(visitante);

  const vendedor = await registrarCuenta(contextoSeller, "vendedor", "Maracaibo");
  const comprador = await registrarCuenta(contextoBuyer, "comprador", "San Francisco");
  const tercero = await registrarCuenta(contextoTercero, "tercero", "Maracaibo");
  const publicacionId = await publicarCarro(vendedor);
  await verificarFeedYFavorito(comprador, publicacionId);
  await ir(comprador.pagina, "/");
  await comprador.pagina.locator(".feed-vehiculos").first().getByRole("link", { name: TITULO, exact: true }).waitFor();
  await auditar(comprador.pagina, "feed");
  await captura(comprador.pagina, "feed-1440");
  await comprobarTeclado(comprador.pagina, "feed inicial");
  await gateDialogoFeed(comprador);

  const historia = await crearHistoria(vendedor, publicacionId);
  await verificarHistorias(comprador, vendedor, historia);
  await verificarPerfil(vendedor, 1, 0);
  await verificarPerfil(comprador, 0, 1);
  await auditar(comprador.pagina, "perfil");
  await captura(comprador.pagina, "perfil-1440");

  const conversacionId = await verificarChat(comprador, vendedor, publicacionId);
  await comprador.pagina.setViewportSize({ width: 1440, height: 900 });
  await auditar(comprador.pagina, "chat");
  await gateChatMovil(comprador, conversacionId);
  await verificarPrivacidadChat(tercero, comprador, conversacionId);
  await verificarKyc(vendedor, tercero);

  const estados = await estadosGate(comprador, vendedor, visitante, conversacionId, publicacionId);
  await gatesResponsivos(estados);
  await gatesMedios(estados);
  await gateOffline(comprador);
  assertSinErrores("cierre");
  pass("cero console errors, pageerrors, fallos de red inesperados y HTTP >=400 fuera de negativos aislados");
  console.log(`API AUXILIAR: ${[...apiAuxiliar].join(" | ")}`);
}

let errorPrincipal = null;
try {
  await principal();
} catch (error) {
  errorPrincipal = error;
  await mkdir(CAPTURAS, { recursive: true });
  const detalle = {
    corrida: CORRIDA,
    error: error instanceof Error ? { mensaje: error.message, pila: error.stack } : String(error),
    resultados,
    apiAuxiliar: [...apiAuxiliar],
    bloqueos,
    revisionesAxe: revisionesAxe.length,
    erroresRastreo,
    erroresNavegador: monitores.flatMap((estado) => ({ contexto: estado.etiqueta, errores: estado.errores })),
  };
  await writeFile(path.join(CAPTURAS, "fallo.json"), JSON.stringify(detalle, null, 2));
  console.error(`NAVEGADOR: FAIL · ${error instanceof Error ? error.message : String(error)}`);
  console.error(`Detalle: ${path.join(CAPTURAS, "fallo.json")}`);
  process.exitCode = 1;
} finally {
  try {
    await limpiarRecursos();
  } catch (error) {
    errorLimpieza = error;
    console.error(`NAVEGADOR: LIMPIEZA FAIL · ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  } finally {
    try {
      await navegador?.close();
    } catch (error) {
      errorLimpieza = error;
      limpieza.errores.push({ tipo: "cerrar-navegador", error: error instanceof Error ? error.message : String(error) });
      process.exitCode = 1;
    }
  }
}

if (!errorPrincipal && (errorLimpieza || limpieza.errores.length > 0 || erroresRastreo.length > 0)) {
  console.error(`NAVEGADOR: LIMPIEZA FAIL · ${limpieza.errores.length} errores · detalle ${path.join(CAPTURAS, "limpieza.json")}`);
  process.exitCode = 1;
} else if (!errorPrincipal && (bloqueos.length > 0 || revisionesAxe.length > 0)) {
  console.log(`NAVEGADOR: INCOMPLETO · ${resultados.length} gates · ${bloqueos.length} bloqueos · ${revisionesAxe.length} revisiones Axe manuales · limpieza ${path.join(CAPTURAS, "limpieza.json")}`);
  process.exitCode = 1;
} else if (!errorPrincipal) {
  console.log(`NAVEGADOR: PASS · ${resultados.length} gates · Worker real ${BASE} · capturas ${CAPTURAS}`);
}
