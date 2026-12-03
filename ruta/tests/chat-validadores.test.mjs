import test from "node:test";
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";
import {
  DURACION_PRESENCIA_CHAT_MS,
  INTERVALO_PRESENCIA_CHAT_MS,
  MAX_FOTO_CHAT_BYTES,
  ErrorChat,
  combinarConversaciones,
  enviarAdjuntoChat,
  enviarMensajeChat,
  enviarUbicacionChat,
  formatearHoraChat,
  listarConversacionesChat,
  localesPendientesChat,
  normalizarTextoChat as normalizarTextoChatWeb,
  nuevoClienteIdChat,
  unirMensajes,
  validarAdjuntoChat,
} from "../src/datos/chat-api.ts";

const {
  errorLimiteChat,
  limitarCursorChat,
  normalizarTextoChat,
  politicaLimiteChat,
  validarAcuseChat,
  validarBooleanoChat,
  validarMensajeChat,
  validarSeq,
  validarUbicacionChat,
  uuidChatDe,
} = await tsImport("../server/chat.ts", import.meta.url);

const clientId = crypto.randomUUID();

const ids = {
  conversacion: "11111111-1111-4111-8111-111111111111",
  usuario: "22222222-2222-4222-8222-222222222222",
  contraparte: "33333333-3333-4333-8333-333333333333",
  publicacion: "44444444-4444-4444-8444-444444444444",
  mensaje: "55555555-5555-4555-8555-555555555555",
  cliente: "66666666-6666-4666-8666-666666666666",
};
const enviadoEn = "2026-11-26T15:04:00.000Z";
const entregadoEn = "2026-11-26T15:05:00.000Z";
const leidoEn = "2026-11-26T15:06:00.000Z";

function perfilChat(id, verificado) {
  return {
    id,
    nombre: id === ids.usuario ? "Tú" : "Andrea Pérez",
    usuario: id === ids.usuario ? "tu_cuenta" : "andrea_perez",
    ciudad: "Maracaibo",
    rol: "comprador",
    creadoEn: "2026-01-10T12:00:00.000Z",
    verificado,
  };
}

function conversacionChat(verificado = true) {
  return {
    id: ids.conversacion,
    publicacion: { id: ids.publicacion, marca: "Toyota", modelo: "Corolla", anio: 2020, precio: 18000, estado: "activa" },
    comprador: perfilChat(ids.usuario, false),
    vendedor: perfilChat(ids.contraparte, verificado),
    ultimoSeq: 0,
    actualizadoEn: enviadoEn,
    noLeidos: 0,
    contraparteId: ids.contraparte,
    presencia: { enLinea: false, escribiendo: false },
    ultimoMensaje: null,
  };
}

function mensajeChat(sobres = {}) {
  return {
    id: ids.mensaje,
    conversacionId: ids.conversacion,
    seq: 1,
    clientId: ids.cliente,
    autorId: ids.usuario,
    tipo: "texto",
    texto: "Hola",
    enviadoEn,
    entregadoEn: null,
    leidoEn: null,
    adjunto: null,
    ubicacion: null,
    ...sobres,
  };
}

function respuestaChat(datos, estado = 200) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { "content-type": "application/json" },
  });
}

test("normaliza texto del chat y exige client_id", () => {
  assert.equal(normalizarTextoChat("  Hola\r\n  cómo   estás?  "), "Hola\ncómo estás?");
  assert.equal(normalizarTextoChat("a\u0000b\n\n\nc"), "ab\n\nc");
  assert.throws(() => normalizarTextoChat("   "), { estado: 400 });
  assert.throws(() => normalizarTextoChat("x".repeat(1001)), { estado: 400 });
  assert.deepEqual(validarMensajeChat({ texto: " Hola ", clientId }), { texto: "Hola", clientId });
  assert.throws(() => validarMensajeChat({ texto: "Hola" }), { estado: 400 });
  assert.throws(() => validarMensajeChat({ texto: "Hola", clientId, autorId: crypto.randomUUID() }), { estado: 400 });
});

test("acepta sólo coordenadas finitas y dentro de rango", () => {
  assert.deepEqual(validarUbicacionChat({ latitud: 10.64, longitud: -71.62, exactitudM: 12, clientId }), {
    latitud: 10.64,
    longitud: -71.62,
    exactitudM: 12,
    clientId,
  });
  for (const entrada of [
    { latitud: Number.NaN, longitud: 0, clientId },
    { latitud: 0, longitud: Number.POSITIVE_INFINITY, clientId },
    { latitud: 91, longitud: 0, clientId },
    { latitud: 0, longitud: -181, clientId },
    { latitud: "10.64", longitud: -71.62, clientId },
  ]) {
    assert.throws(() => validarUbicacionChat(entrada), { estado: 400 });
  }
});

test("valida secuencias y acuses idempotentes", () => {
  assert.equal(validarSeq("42"), 42);
  assert.equal(validarSeq(0), 0);
  assert.throws(() => validarSeq(-1), { estado: 400 });
  assert.throws(() => validarSeq(Number.MAX_SAFE_INTEGER + 1), { estado: 400 });
  assert.deepEqual(validarAcuseChat({ hasta: 8 }), { hasta: 8, leido: true });
  assert.deepEqual(validarAcuseChat({ hasta: 8, leido: false }), { hasta: 8, leido: false });
  assert.throws(() => validarAcuseChat({ hasta: 8, leido: "si" }), { estado: 400 });
});

test("valida presencia, escritura e identificadores", () => {
  assert.equal(validarBooleanoChat({ presente: true }, "presente"), true);
  assert.equal(validarBooleanoChat({ escribiendo: false }, "escribiendo"), false);
  assert.throws(() => validarBooleanoChat({ presente: 1 }, "presente"), { estado: 400 });
  assert.equal(uuidChatDe(clientId.toUpperCase()), clientId);
  assert.throws(() => uuidChatDe("no-es-uuid"), { estado: 400 });
});

test("limita el cursor al último seq sin perder mensajes nuevos", () => {
  assert.equal(limitarCursorChat(0, 10), 0);
  assert.equal(limitarCursorChat(7, 10), 7);
  assert.equal(limitarCursorChat(10, 10), 10);
  assert.equal(limitarCursorChat(999, 10), 10);
  assert.throws(() => limitarCursorChat(-1, 10), { estado: 400 });
  assert.throws(() => limitarCursorChat(0, Number.MAX_SAFE_INTEGER + 1), { estado: 400 });
});

test("configura cuotas persistentes para creación, lectura y escritura", () => {
  assert.deepEqual(politicaLimiteChat("conversacion.crear"), {
    accion: "conversacion.crear", maximo: 20, ventana: 3600,
  });
  assert.deepEqual(politicaLimiteChat("mensajes.leer"), {
    accion: "mensajes.leer", maximo: 60, ventana: 60,
  });
  assert.deepEqual(politicaLimiteChat("escritura"), {
    accion: "escritura", maximo: 30, ventana: 60,
  });
  assert.throws(() => politicaLimiteChat("limite.inexistente"), { estado: 500 });
});

test("convierte la cuota persistente en 429 con retry-after acotado", () => {
  const ahora = Date.UTC(2026, 10, 26, 12, 0, 0);
  assert.equal(errorLimiteChat({ permitido: true, expira: new Date(ahora + 5000) }, ahora), null);
  const rechazado = errorLimiteChat({ permitido: false, expira: new Date(ahora + 2500) }, ahora);
  assert.equal(rechazado?.estado, 429);
  assert.equal(rechazado?.codigo, "limite");
  assert.equal(rechazado?.cabeceras?.["retry-after"], "3");
  assert.equal(errorLimiteChat({ permitido: false, expira: new Date(ahora - 1) }, ahora)?.cabeceras?.["retry-after"], "1");
  assert.equal(errorLimiteChat({ permitido: false, expira: "fecha inválida" }, ahora)?.cabeceras?.["retry-after"], "1");
});

test("normaliza texto y admite sólo JPEG, PNG o WebP de hasta 5 MiB", () => {
  assert.equal(normalizarTextoChatWeb("  Hola\r\n  cómo   estás?  "), "Hola\ncómo estás?");
  assert.throws(() => normalizarTextoChatWeb("x".repeat(1001)), { estado: 400, codigo: "texto" });
  for (const type of ["image/jpeg", "image/png", "image/webp"]) {
    assert.doesNotThrow(() => validarAdjuntoChat({ type, size: MAX_FOTO_CHAT_BYTES }));
  }
  assert.throws(() => validarAdjuntoChat({ type: "image/gif", size: 10 }), { estado: 415 });
  assert.throws(() => validarAdjuntoChat({ type: "image/png", size: 0 }), { estado: 400 });
  assert.throws(() => validarAdjuntoChat({ type: "image/png", size: MAX_FOTO_CHAT_BYTES + 1 }), { estado: 413 });
});

test("lee verificado en los perfiles y no inventa el sello cuando es falso", async (t) => {
  let verificado = true;
  t.mock.method(globalThis, "fetch", async () => respuestaChat({ conversaciones: [conversacionChat(verificado)] }));
  const primera = await listarConversacionesChat();
  assert.equal(primera[0].vendedor.verificado, true);
  verificado = false;
  const segunda = await listarConversacionesChat();
  assert.equal(segunda[0].vendedor.verificado, false);
});

test("rechaza perfiles sin verificado booleano", async (t) => {
  const conversacion = conversacionChat();
  delete conversacion.vendedor.verificado;
  t.mock.method(globalThis, "fetch", async () => respuestaChat({ conversaciones: [conversacion] }));
  await assert.rejects(listarConversacionesChat(), { name: "ErrorChat", estado: 500, codigo: "respuesta" });
});

test("repite el mismo clientId al reintentar un envío de texto", async (t) => {
  const cuerpos = [];
  t.mock.method(globalThis, "fetch", async (url, opciones) => {
    assert.equal(url, `/api/chat/conversaciones/${ids.conversacion}/mensajes`);
    assert.equal(opciones.method, "POST");
    assert.equal(opciones.credentials, "same-origin");
    assert.equal(opciones.cache, "no-store");
    cuerpos.push(JSON.parse(opciones.body));
    return respuestaChat({ mensaje: mensajeChat() });
  });
  const primero = await enviarMensajeChat(ids.conversacion, " Hola ", ids.cliente);
  const segundo = await enviarMensajeChat(ids.conversacion, "Hola", ids.cliente);
  assert.deepEqual(cuerpos, [
    { texto: "Hola", clientId: ids.cliente },
    { texto: "Hola", clientId: ids.cliente },
  ]);
  assert.equal(primero.id, segundo.id);
  assert.equal(segundo.clientId, ids.cliente);
});

test("valida clientId y coordenadas antes de llamar al servidor", async (t) => {
  const fetchSimulado = t.mock.method(globalThis, "fetch", async () => respuestaChat({ mensaje: mensajeChat() }));
  await assert.rejects(enviarMensajeChat(ids.conversacion, "Hola", "no-es-uuid"), { estado: 400, codigo: "id" });
  await assert.rejects(enviarAdjuntoChat(ids.conversacion, new Blob(["foto"], { type: "image/png" }), "no-es-uuid"), { estado: 400, codigo: "id" });
  await assert.rejects(enviarUbicacionChat(ids.conversacion, { latitud: 91, longitud: 0, exactitudM: null }, ids.cliente), { estado: 400, codigo: "ubicacion" });
  await assert.rejects(enviarUbicacionChat(ids.conversacion, { latitud: 10, longitud: 0, exactitudM: -1 }, ids.cliente), { estado: 400, codigo: "ubicacion" });
  assert.equal(fetchSimulado.mock.callCount(), 0);
});

test("conserva entregado y leído al unir recepciones repetidas", () => {
  const actual = [mensajeChat({ entregadoEn })];
  const leido = unirMensajes(actual, [mensajeChat({ leidoEn })]);
  assert.equal(leido[0].entregadoEn, entregadoEn);
  assert.equal(leido[0].leidoEn, leidoEn);
  const repetido = unirMensajes(leido, [mensajeChat()]);
  assert.equal(repetido[0].entregadoEn, entregadoEn);
  assert.equal(repetido[0].leidoEn, leidoEn);
});

test("elimina el local sólo cuando llega su clientId confirmado", () => {
  const local = {
    id: `local-${ids.cliente}`,
    conversacionId: ids.conversacion,
    clientId: ids.cliente,
    autorId: ids.usuario,
    tipo: "texto",
    texto: "Hola",
    enviadoEn,
    estado: "enviando",
  };
  const otro = { ...local, clientId: "77777777-7777-4777-8777-777777777777", texto: "Otro mensaje" };
  assert.deepEqual(localesPendientesChat([local, otro], [mensajeChat()]), [otro]);
});

test("una respuesta vieja no borra el último mensaje ni el KYC nuevo", () => {
  const actual = {
    ...conversacionChat(false),
    ultimoSeq: 10,
    actualizadoEn: leidoEn,
    ultimoMensaje: { seq: 10, tipo: "texto", texto: "Nuevo", enviadoEn: leidoEn },
  };
  const entrante = {
    ...conversacionChat(true),
    ultimoSeq: 9,
    actualizadoEn: enviadoEn,
    noLeidos: 4,
    presencia: { enLinea: true, escribiendo: true },
    ultimoMensaje: { seq: 9, tipo: "texto", texto: "Viejo", enviadoEn: enviadoEn },
  };
  const [combinada] = combinarConversaciones([actual], [entrante]);
  assert.equal(combinada.ultimoSeq, 10);
  assert.equal(combinada.ultimoMensaje.texto, "Nuevo");
  assert.equal(combinada.noLeidos, 0);
  assert.equal(combinada.vendedor.verificado, true);
  assert.equal(combinada.presencia.enLinea, true);
});

test("aborta lecturas sin convertirlas en un error recuperable", async (t) => {
  t.mock.method(globalThis, "fetch", (_url, opciones) => new Promise((_resolver, rechazar) => {
    opciones.signal.addEventListener("abort", () => rechazar(opciones.signal.reason), { once: true });
  }));
  const controlador = new AbortController();
  const lectura = listarConversacionesChat(controlador.signal);
  controlador.abort();
  await assert.rejects(lectura, { name: "AbortError" });
});

test("clasifica los fallos de red y mantiene presencia y hora de Caracas", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("sin red"); });
  await assert.rejects(listarConversacionesChat(), (error) => {
    assert.ok(error instanceof ErrorChat);
    assert.equal(error.estado, 0);
    assert.equal(error.codigo, "red");
    return true;
  });
  assert.equal(formatearHoraChat(enviadoEn), "11:04");
  assert.equal(formatearHoraChat("fecha inválida"), "");
  assert.ok(INTERVALO_PRESENCIA_CHAT_MS < DURACION_PRESENCIA_CHAT_MS);
  assert.match(nuevoClienteIdChat(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
