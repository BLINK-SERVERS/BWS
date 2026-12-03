export const MAX_FOTO_CHAT_BYTES = 5 * 1024 * 1024;
export const MAX_MENSAJES_CHAT = 1000;
export const TAMANO_PAGINA_CHAT = 200;
export const DURACION_PRESENCIA_CHAT_MS = 45_000;
export const INTERVALO_PRESENCIA_CHAT_MS = 20_000;
export const TIEMPO_ESPERA_CHAT_MS = 30_000;

const MIMES_FOTO = new Set(["image/jpeg", "image/png", "image/webp"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type TipoMensajeChat = "texto" | "foto" | "ubicacion";

export interface PerfilChat {
  id: string;
  nombre: string;
  usuario: string;
  ciudad: string;
  rol: string;
  creadoEn: string;
  verificado: boolean;
}

export interface PublicacionChat {
  id: string;
  marca: string;
  modelo: string;
  anio: number;
  precio: number;
  estado: string;
}

export interface UltimoMensajeChat {
  seq: number;
  tipo: TipoMensajeChat;
  texto: string | null;
  enviadoEn: string;
}

export interface ConversacionChat {
  id: string;
  publicacion: PublicacionChat;
  comprador: PerfilChat;
  vendedor: PerfilChat;
  ultimoSeq: number;
  actualizadoEn: string;
  noLeidos: number;
  contraparteId: string;
  presencia: { enLinea: boolean; escribiendo: boolean };
  ultimoMensaje: UltimoMensajeChat | null;
}

export interface AdjuntoChat {
  id: string;
  mime: string;
  bytes: number;
  ancho: number;
  alto: number;
}

export interface UbicacionChat {
  id: string;
  latitud: number;
  longitud: number;
  exactitudM: number | null;
}

export interface MensajeChat {
  id: string;
  conversacionId: string;
  seq: number;
  clientId: string;
  autorId: string;
  tipo: TipoMensajeChat;
  texto: string | null;
  enviadoEn: string;
  entregadoEn: string | null;
  leidoEn: string | null;
  adjunto: AdjuntoChat | null;
  ubicacion: UbicacionChat | null;
}

interface MensajeLocalBase {
  id: string;
  conversacionId: string;
  clientId: string;
  autorId: string;
  enviadoEn: string;
  estado: "enviando" | "error";
}

export type MensajeLocalChat =
  | (MensajeLocalBase & { tipo: "texto"; texto: string })
  | (MensajeLocalBase & { tipo: "foto"; texto: null; archivo: File; nombreArchivo: string })
  | (MensajeLocalBase & { tipo: "ubicacion"; texto: null; ubicacion: CoordenadaChat });

export interface PaginaMensajesChat {
  mensajes: MensajeChat[];
  ultimoSeq: number;
  entregadoHasta: number;
}

export interface CoordenadaChat {
  latitud: number;
  longitud: number;
  exactitudM: number | null;
}

export class ErrorChat extends Error {
  readonly estado: number;
  readonly codigo?: string;
  readonly reintentarDespues?: number;

  constructor(
    mensaje: string,
    estado: number,
    codigo?: string,
    reintentarDespues?: number,
  ) {
    super(mensaje);
    this.name = "ErrorChat";
    this.estado = estado;
    this.codigo = codigo;
    this.reintentarDespues = reintentarDespues;
  }
}

function objetoDe(valor: unknown): Record<string, unknown> {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    throw new ErrorChat("Car Market respondió con datos incompletos.", 500, "respuesta");
  }
  return valor as Record<string, unknown>;
}

function textoDe(valor: unknown, campo: string): string {
  if (typeof valor !== "string" || valor.length === 0) {
    throw new ErrorChat(`El campo ${campo} no es válido.`, 500, "respuesta");
  }
  return valor;
}

function textoNuloDe(valor: unknown, campo: string): string | null {
  if (valor === null) return null;
  return textoDe(valor, campo);
}

function fechaDe(valor: unknown, campo: string): string {
  const fecha = textoDe(valor, campo);
  if (Number.isNaN(new Date(fecha).getTime())) {
    throw new ErrorChat(`El campo ${campo} no es válido.`, 500, "respuesta");
  }
  return fecha;
}

function booleanoDe(valor: unknown, campo: string): boolean {
  if (typeof valor !== "boolean") throw new ErrorChat(`El campo ${campo} no es válido.`, 500, "respuesta");
  return valor;
}

function enteroDe(valor: unknown, campo: string, minimo = 0): number {
  if (typeof valor !== "number" || !Number.isSafeInteger(valor) || valor < minimo) {
    throw new ErrorChat(`El campo ${campo} no es válido.`, 500, "respuesta");
  }
  return valor;
}

function decimalDe(valor: unknown, campo: string): number {
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    throw new ErrorChat(`El campo ${campo} no es válido.`, 500, "respuesta");
  }
  return valor;
}

function idDe(valor: unknown, campo: string): string {
  const id = textoDe(valor, campo);
  if (!UUID.test(id)) throw new ErrorChat(`El campo ${campo} no es válido.`, 500, "respuesta");
  return id.toLowerCase();
}

function tipoDe(valor: unknown): TipoMensajeChat {
  if (valor === "texto" || valor === "foto" || valor === "ubicacion") return valor;
  throw new ErrorChat("El tipo de mensaje no es válido.", 500, "respuesta");
}

function perfilDe(valor: unknown): PerfilChat {
  const datos = objetoDe(valor);
  return {
    id: idDe(datos.id, "perfil.id"),
    nombre: textoDe(datos.nombre, "perfil.nombre"),
    usuario: textoDe(datos.usuario, "perfil.usuario"),
    ciudad: textoDe(datos.ciudad, "perfil.ciudad"),
    rol: textoDe(datos.rol, "perfil.rol"),
    creadoEn: fechaDe(datos.creadoEn, "perfil.creadoEn"),
    verificado: booleanoDe(datos.verificado, "perfil.verificado"),
  };
}

function publicacionDe(valor: unknown): PublicacionChat {
  const datos = objetoDe(valor);
  return {
    id: idDe(datos.id, "publicacion.id"),
    marca: textoDe(datos.marca, "publicacion.marca"),
    modelo: textoDe(datos.modelo, "publicacion.modelo"),
    anio: enteroDe(datos.anio, "publicacion.anio", 1),
    precio: decimalDe(datos.precio, "publicacion.precio"),
    estado: textoDe(datos.estado, "publicacion.estado"),
  };
}

function ultimoMensajeDe(valor: unknown): UltimoMensajeChat | null {
  if (valor === null) return null;
  const datos = objetoDe(valor);
  const tipo = tipoDe(datos.tipo);
  const texto = textoNuloDe(datos.texto, "ultimoMensaje.texto");
  if ((tipo === "texto") !== (texto !== null)) {
    throw new ErrorChat("El último mensaje no coincide con su tipo.", 500, "respuesta");
  }
  return {
    seq: enteroDe(datos.seq, "ultimoMensaje.seq", 1),
    tipo,
    texto,
    enviadoEn: fechaDe(datos.enviadoEn, "ultimoMensaje.enviadoEn"),
  };
}

function conversacionDe(valor: unknown): ConversacionChat {
  const datos = objetoDe(valor);
  const presencia = objetoDe(datos.presencia);
  return {
    id: idDe(datos.id, "conversacion.id"),
    publicacion: publicacionDe(datos.publicacion),
    comprador: perfilDe(datos.comprador),
    vendedor: perfilDe(datos.vendedor),
    ultimoSeq: enteroDe(datos.ultimoSeq, "conversacion.ultimoSeq"),
    actualizadoEn: fechaDe(datos.actualizadoEn, "conversacion.actualizadoEn"),
    noLeidos: enteroDe(datos.noLeidos, "conversacion.noLeidos"),
    contraparteId: idDe(datos.contraparteId, "conversacion.contraparteId"),
    presencia: {
      enLinea: booleanoDe(presencia.enLinea, "presencia.enLinea"),
      escribiendo: booleanoDe(presencia.escribiendo, "presencia.escribiendo"),
    },
    ultimoMensaje: ultimoMensajeDe(datos.ultimoMensaje),
  };
}

function adjuntoDe(valor: unknown): AdjuntoChat | null {
  if (valor === null) return null;
  const datos = objetoDe(valor);
  const mime = textoDe(datos.mime, "adjunto.mime");
  if (!MIMES_FOTO.has(mime)) throw new ErrorChat("El adjunto no tiene un formato válido.", 500, "respuesta");
  return {
    id: idDe(datos.id, "adjunto.id"),
    mime,
    bytes: enteroDe(datos.bytes, "adjunto.bytes", 1),
    ancho: enteroDe(datos.ancho, "adjunto.ancho", 1),
    alto: enteroDe(datos.alto, "adjunto.alto", 1),
  };
}

function ubicacionDe(valor: unknown): UbicacionChat | null {
  if (valor === null) return null;
  const datos = objetoDe(valor);
  const latitud = decimalDe(datos.latitud, "ubicacion.latitud");
  const longitud = decimalDe(datos.longitud, "ubicacion.longitud");
  const exactitudM = datos.exactitudM === null ? null : decimalDe(datos.exactitudM, "ubicacion.exactitudM");
  if (
    latitud < -90 || latitud > 90 || longitud < -180 || longitud > 180
    || (exactitudM !== null && (exactitudM < 0 || exactitudM > 100_000))
  ) {
    throw new ErrorChat("La ubicación no es válida.", 500, "respuesta");
  }
  return {
    id: idDe(datos.id, "ubicacion.id"),
    latitud,
    longitud,
    exactitudM,
  };
}

function mensajeDe(valor: unknown): MensajeChat {
  const datos = objetoDe(valor);
  const tipo = tipoDe(datos.tipo);
  const texto = textoNuloDe(datos.texto, "mensaje.texto");
  const adjunto = adjuntoDe(datos.adjunto);
  const ubicacion = ubicacionDe(datos.ubicacion);
  if (
    (tipo === "texto" && (texto === null || adjunto !== null || ubicacion !== null))
    || (tipo === "foto" && (texto !== null || adjunto === null || ubicacion !== null))
    || (tipo === "ubicacion" && (texto !== null || adjunto !== null || ubicacion === null))
  ) {
    throw new ErrorChat("El mensaje no coincide con su tipo.", 500, "respuesta");
  }
  return {
    id: idDe(datos.id, "mensaje.id"),
    conversacionId: idDe(datos.conversacionId, "mensaje.conversacionId"),
    seq: enteroDe(datos.seq, "mensaje.seq", 1),
    clientId: idDe(datos.clientId, "mensaje.clientId"),
    autorId: idDe(datos.autorId, "mensaje.autorId"),
    tipo,
    texto,
    enviadoEn: fechaDe(datos.enviadoEn, "mensaje.enviadoEn"),
    entregadoEn: datos.entregadoEn === null ? null : fechaDe(datos.entregadoEn, "mensaje.entregadoEn"),
    leidoEn: datos.leidoEn === null ? null : fechaDe(datos.leidoEn, "mensaje.leidoEn"),
    adjunto,
    ubicacion,
  };
}

function paginaDe(valor: unknown): PaginaMensajesChat {
  const datos = objetoDe(valor);
  if (!Array.isArray(datos.mensajes)) throw new ErrorChat("No pudimos leer los mensajes.", 500, "respuesta");
  return {
    mensajes: datos.mensajes.map(mensajeDe),
    ultimoSeq: enteroDe(datos.ultimoSeq, "pagina.ultimoSeq"),
    entregadoHasta: enteroDe(datos.entregadoHasta, "pagina.entregadoHasta"),
  };
}

async function pedir(ruta: string, opciones: RequestInit = {}): Promise<unknown> {
  if (opciones.signal?.aborted) throw opciones.signal.reason;
  const controlador = new AbortController();
  let agotoTiempo = false;
  const abortar = () => controlador.abort(opciones.signal?.reason);
  opciones.signal?.addEventListener("abort", abortar, { once: true });
  const temporizador = globalThis.setTimeout(() => {
    agotoTiempo = true;
    controlador.abort();
  }, TIEMPO_ESPERA_CHAT_MS);

  try {
    let respuesta: Response;
    try {
      respuesta = await fetch(ruta, {
        credentials: "same-origin",
        cache: "no-store",
        ...opciones,
        signal: controlador.signal,
        headers: {
          ...(opciones.body && !(opciones.body instanceof Blob) ? { "content-type": "application/json" } : {}),
          ...opciones.headers,
        },
      });
    } catch (error) {
      if (opciones.signal?.aborted) throw error;
      if (agotoTiempo) {
        throw new ErrorChat("La conexión está tardando demasiado. Revisa tu señal y vuelve a intentarlo.", 0, "tiempo");
      }
      throw new ErrorChat("No pudimos conectar con Car Market. Revisa tu conexión e inténtalo de nuevo.", 0, "red");
    }

    let datos: unknown;
    try {
      datos = await respuesta.json() as unknown;
    } catch (error) {
      if (opciones.signal?.aborted) throw error;
      if (agotoTiempo) {
        throw new ErrorChat("La conexión está tardando demasiado. Revisa tu señal y vuelve a intentarlo.", 0, "tiempo");
      }
      throw new ErrorChat("Car Market respondió de forma inesperada. Inténtalo de nuevo.", respuesta.status, "respuesta");
    }

    if (!respuesta.ok) {
      const objeto = typeof datos === "object" && datos !== null ? datos as Record<string, unknown> : {};
      const mensaje = typeof objeto.error === "string" ? objeto.error : "No pudimos completar la operación. Inténtalo de nuevo.";
      const codigo = typeof objeto.codigo === "string" ? objeto.codigo : undefined;
      const retry = Number(respuesta.headers.get("retry-after") ?? 0);
      throw new ErrorChat(mensaje, respuesta.status, codigo, Number.isFinite(retry) && retry > 0 ? retry : undefined);
    }
    return datos;
  } finally {
    globalThis.clearTimeout(temporizador);
    opciones.signal?.removeEventListener("abort", abortar);
  }
}

function idSolicitud(valor: string, campo = "la conversación"): string {
  if (!UUID.test(valor)) throw new ErrorChat(`El identificador de ${campo} no es válido.`, 400, "id");
  return valor.toLowerCase();
}

function coordenadaSolicitud(valor: CoordenadaChat): CoordenadaChat {
  const latitud = decimalDe(valor.latitud, "ubicacion.latitud");
  const longitud = decimalDe(valor.longitud, "ubicacion.longitud");
  const exactitudM = valor.exactitudM === null ? null : decimalDe(valor.exactitudM, "ubicacion.exactitudM");
  if (
    latitud < -90 || latitud > 90 || longitud < -180 || longitud > 180
    || (exactitudM !== null && (exactitudM < 0 || exactitudM > 100_000))
  ) {
    throw new ErrorChat("Revisa la ubicación antes de enviarla.", 400, "ubicacion");
  }
  return { latitud, longitud, exactitudM };
}

function jsonSolicitud(cuerpo: unknown): string {
  return JSON.stringify(cuerpo);
}

export function normalizarTextoChat(valor: string): string {
  const texto = valor
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const largo = Array.from(texto).length;
  if (largo < 1 || largo > MAX_MENSAJES_CHAT) {
    throw new ErrorChat("El mensaje debe tener entre 1 y 1000 caracteres.", 400, "texto");
  }
  return texto;
}

export function validarAdjuntoChat(archivo: Pick<Blob, "size" | "type">): void {
  if (!MIMES_FOTO.has(archivo.type)) throw new ErrorChat("Elige una imagen JPEG, PNG o WebP.", 415, "formato");
  if (archivo.size < 1) throw new ErrorChat("La imagen está vacía.", 400, "vacio");
  if (archivo.size > MAX_FOTO_CHAT_BYTES) throw new ErrorChat("La imagen supera 5 MiB.", 413, "tamano");
}

export function nuevoClienteIdChat(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (!globalThis.crypto?.getRandomValues) throw new ErrorChat("Tu navegador no puede preparar el mensaje.", 500, "seguridad");
  globalThis.crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function fechaMasReciente(actual: string | null, entrante: string | null): string | null {
  if (!entrante) return actual;
  if (!actual) return entrante;
  return new Date(entrante).getTime() >= new Date(actual).getTime() ? entrante : actual;
}

export function unirMensajes(actuales: MensajeChat[], entrantes: MensajeChat[]): MensajeChat[] {
  const porSeq = new Map(actuales.map((mensaje) => [mensaje.seq, mensaje]));
  for (const entrante of entrantes) {
    const actual = porSeq.get(entrante.seq);
    porSeq.set(entrante.seq, actual ? {
      ...actual,
      ...entrante,
      entregadoEn: fechaMasReciente(actual.entregadoEn, entrante.entregadoEn),
      leidoEn: fechaMasReciente(actual.leidoEn, entrante.leidoEn),
    } : entrante);
  }
  return [...porSeq.values()].sort((a, b) => a.seq - b.seq);
}

export function localesPendientesChat(actuales: MensajeLocalChat[], confirmados: MensajeChat[]): MensajeLocalChat[] {
  const clientIds = new Set(confirmados.map((mensaje) => mensaje.clientId));
  return actuales.filter((mensaje) => !clientIds.has(mensaje.clientId));
}

export function combinarConversaciones(actuales: ConversacionChat[], entrantes: ConversacionChat[]): ConversacionChat[] {
  const porId = new Map(actuales.map((conversacion) => [conversacion.id, conversacion]));
  for (const entrante of entrantes) {
    const actual = porId.get(entrante.id);
    if (!actual) {
      porId.set(entrante.id, entrante);
      continue;
    }
    const fechaEntrante = new Date(entrante.actualizadoEn).getTime();
    const fechaActual = new Date(actual.actualizadoEn).getTime();
    const entranteAvanza = entrante.ultimoSeq > actual.ultimoSeq
      || (entrante.ultimoSeq === actual.ultimoSeq && fechaEntrante >= fechaActual);
    const noLeidos = entrante.ultimoSeq > actual.ultimoSeq
      ? entrante.noLeidos
      : entrante.ultimoSeq < actual.ultimoSeq
        ? actual.noLeidos
        : Math.min(actual.noLeidos, entrante.noLeidos);
    porId.set(entrante.id, {
      ...entrante,
      ultimoSeq: Math.max(actual.ultimoSeq, entrante.ultimoSeq),
      actualizadoEn: entranteAvanza ? entrante.actualizadoEn : actual.actualizadoEn,
      noLeidos,
      ultimoMensaje: entranteAvanza ? entrante.ultimoMensaje : actual.ultimoMensaje,
    });
  }
  return [...porId.values()].sort((a, b) => {
    const diferencia = new Date(b.actualizadoEn).getTime() - new Date(a.actualizadoEn).getTime();
    return diferencia || b.id.localeCompare(a.id);
  });
}

export function contraparteDe(conversacion: ConversacionChat, usuarioId: string): PerfilChat {
  return conversacion.comprador.id === usuarioId ? conversacion.vendedor : conversacion.comprador;
}

export function urlAdjuntoChat(adjuntoId: string): string {
  return `/api/chat/adjuntos/${encodeURIComponent(adjuntoId)}`;
}

export function enlaceUbicacionChat(ubicacion: Pick<UbicacionChat, "latitud" | "longitud">): string {
  const latitud = ubicacion.latitud.toFixed(6);
  const longitud = ubicacion.longitud.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${latitud}&mlon=${longitud}#map=17/${latitud}/${longitud}`;
}

export function formatearHoraChat(valor: string): string {
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) return "";
  return new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(fecha);
}

export function resumenMensajeChat(mensaje: UltimoMensajeChat | null): string {
  if (!mensaje) return "Escribe para iniciar la conversación.";
  if (mensaje.tipo === "foto") return "Foto";
  if (mensaje.tipo === "ubicacion") return "Ubicación compartida";
  return mensaje.texto ?? "Mensaje";
}

export async function listarConversacionesChat(signal?: AbortSignal): Promise<ConversacionChat[]> {
  const datos = objetoDe(await pedir("/api/chat/conversaciones", { signal }));
  if (!Array.isArray(datos.conversaciones)) throw new ErrorChat("No pudimos leer tus conversaciones.", 500, "respuesta");
  return datos.conversaciones.map(conversacionDe);
}

export async function crearConversacionChat(publicacionId: string, signal?: AbortSignal): Promise<ConversacionChat> {
  const id = idSolicitud(publicacionId);
  const datos = objetoDe(await pedir("/api/chat/conversaciones", {
    method: "POST",
    body: jsonSolicitud({ publicacionId: id }),
    signal,
  }));
  return conversacionDe(objetoDe(datos).conversacion);
}

export async function listarMensajesChat(conversacionId: string, desde = 0, signal?: AbortSignal): Promise<PaginaMensajesChat> {
  const id = idSolicitud(conversacionId);
  if (!Number.isSafeInteger(desde) || desde < 0) throw new ErrorChat("El cursor no es válido.", 400, "cursor");
  const consulta = new URLSearchParams({ desde: String(desde) });
  return paginaDe(await pedir(`/api/chat/conversaciones/${id}/mensajes?${consulta}`, { signal }));
}

export async function enviarMensajeChat(conversacionId: string, texto: string, clientId: string, signal?: AbortSignal): Promise<MensajeChat> {
  const id = idSolicitud(conversacionId);
  const solicitud = idSolicitud(clientId, "este mensaje");
  const contenido = normalizarTextoChat(texto);
  const datos = objetoDe(await pedir(`/api/chat/conversaciones/${id}/mensajes`, {
    method: "POST",
    body: jsonSolicitud({ texto: contenido, clientId: solicitud }),
    signal,
  }));
  return mensajeDe(objetoDe(datos).mensaje);
}

export async function enviarAdjuntoChat(conversacionId: string, archivo: Blob, clientId: string, signal?: AbortSignal): Promise<MensajeChat> {
  const id = idSolicitud(conversacionId);
  const solicitud = idSolicitud(clientId, "este mensaje");
  validarAdjuntoChat(archivo);
  const datos = objetoDe(await pedir(`/api/chat/conversaciones/${id}/adjuntos`, {
    method: "POST",
    headers: { "content-type": archivo.type, "x-client-id": solicitud },
    body: archivo,
    signal,
  }));
  return mensajeDe(objetoDe(datos).mensaje);
}

export async function enviarUbicacionChat(conversacionId: string, coordenada: CoordenadaChat, clientId: string, signal?: AbortSignal): Promise<MensajeChat> {
  const id = idSolicitud(conversacionId);
  const solicitud = idSolicitud(clientId, "este mensaje");
  const ubicacion = coordenadaSolicitud(coordenada);
  const datos = objetoDe(await pedir(`/api/chat/conversaciones/${id}/ubicaciones`, {
    method: "POST",
    body: jsonSolicitud({ ...ubicacion, clientId: solicitud }),
    signal,
  }));
  return mensajeDe(objetoDe(datos).mensaje);
}

export async function acusarMensajesChat(conversacionId: string, hasta: number, leido = true, signal?: AbortSignal): Promise<void> {
  const id = idSolicitud(conversacionId);
  if (!Number.isSafeInteger(hasta) || hasta < 0) throw new ErrorChat("La secuencia del acuse no es válida.", 400, "seq");
  await pedir(`/api/chat/conversaciones/${id}/acuses`, {
    method: "POST",
    body: jsonSolicitud({ hasta, leido }),
    signal,
  });
}

export async function marcarPresenciaChat(conversacionId: string, presente: boolean, signal?: AbortSignal): Promise<void> {
  const id = idSolicitud(conversacionId);
  await pedir(`/api/chat/conversaciones/${id}/presencia`, {
    method: "PUT",
    body: jsonSolicitud({ presente }),
    signal,
  });
}

export async function marcarEscrituraChat(conversacionId: string, escribiendo: boolean, signal?: AbortSignal): Promise<void> {
  const id = idSolicitud(conversacionId);
  await pedir(`/api/chat/conversaciones/${id}/escritura`, {
    method: "PUT",
    body: jsonSolicitud({ escribiendo }),
    signal,
  });
}
