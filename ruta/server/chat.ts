import { createHash } from "node:crypto";
import type { Client } from "pg";
import {
  type ImagenValidada,
  MAX_FOTO_BYTES,
  bucketDe,
  eliminarArchivo,
  leerImagen,
  respuestaPrivada,
} from "./archivos";
import { type Usuario, clienteDe, consultarLimite, consultarSesion } from "./db";
import { ErrorHttp, codigoPostgres, cookiesDe, exigirOrigen, hashLimite, json, leerJson } from "./http";
import { nombreCookie } from "./sesion";

const MAX_MENSAJES_PAGINA = 200;
const MAX_CONVERSACIONES = 100;
const LIMITE_MENSAJES = { accion: "mensaje", maximo: 20, ventana: 60 };
const LIMITE_FOTOS = { accion: "foto", maximo: 5, ventana: 10 * 60 };
const LIMITE_ACUSES = { accion: "acuse", maximo: 60, ventana: 60 };
const LIMITE_PRESENCIA = { accion: "presencia", maximo: 30, ventana: 60 };
const LIMITE_CONVERSACIONES = { accion: "conversacion.crear", maximo: 20, ventana: 60 * 60 };
const LIMITE_LECTURAS = { accion: "mensajes.leer", maximo: 60, ventana: 60 };
const LIMITE_ESCRITURA = { accion: "escritura", maximo: 30, ventana: 60 };
const OPCIONES_FOTO_CHAT = { maxBytes: MAX_FOTO_BYTES, quitarMetadata: true } as const;

interface PerfilFila {
  id: string;
  nombre: string;
  usuario: string;
  ciudad: string;
  rol: string;
  creado_en: string;
  verificado: boolean;
}

interface PerfilPublico {
  id: string;
  nombre: string;
  usuario: string;
  ciudad: string;
  rol: string;
  creadoEn: string;
  verificado: boolean;
}

interface ConversacionFila {
  id: string;
  publicacion_id: string;
  marca: string;
  modelo: string;
  anio: number;
  precio: string;
  estado: string;
  comprador: PerfilFila;
  vendedor: PerfilFila;
  ultimo_seq: string;
  actualizado_en: Date;
  ultimo_mensaje_seq: string | null;
  ultimo_mensaje_tipo: string | null;
  ultimo_mensaje_texto: string | null;
  ultimo_mensaje_enviado_en: Date | null;
  no_leidos: string;
  contraparte_id: string;
  contraparte_presente: boolean;
  contraparte_escribiendo: boolean;
}

interface MensajeFila {
  id: string;
  conversacion_id: string;
  seq: string;
  client_id: string;
  autor_id: string;
  tipo: string;
  texto: string | null;
  enviado_en: Date;
  entregado_en: Date | null;
  leido_en: Date | null;
  adjunto_id: string | null;
  adjunto_mime: string | null;
  adjunto_bytes: number | null;
  adjunto_ancho: number | null;
  adjunto_alto: number | null;
  ubicacion_id: string | null;
  latitud: number | null;
  longitud: number | null;
  exactitud_m: number | null;
}

interface ContextoChat {
  cliente: Client;
  usuario: Usuario | null;
}

interface LimiteChat {
  accion: string;
  maximo: number;
  ventana: number;
}

export interface EntradaMensajeChat {
  texto: string;
  clientId: string;
}

export interface EntradaUbicacionChat {
  latitud: number;
  longitud: number;
  exactitudM: number | null;
  clientId: string;
}

export interface EntradaAcuseChat {
  hasta: number;
  leido: boolean;
}

function objetoDe(entrada: unknown): Record<string, unknown> {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada)) {
    throw new ErrorHttp(400, "Envía un objeto JSON válido.", "json");
  }
  return entrada as Record<string, unknown>;
}

function rechazarDesconocidos(objeto: Record<string, unknown>, permitidos: readonly string[]): void {
  for (const clave of Object.keys(objeto)) {
    if (!permitidos.includes(clave)) throw new ErrorHttp(400, `El campo ${clave} no se puede enviar aquí.`, "campos");
  }
}

export function uuidChatDe(valor: unknown): string {
  if (typeof valor !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(valor)) {
    throw new ErrorHttp(400, "El identificador no es válido.", "id");
  }
  return valor.toLowerCase();
}

export function normalizarTextoChat(valor: unknown): string {
  if (typeof valor !== "string") throw new ErrorHttp(400, "Escribe un mensaje.", "texto");
  const texto = valor
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const largo = Array.from(texto).length;
  if (largo < 1 || largo > 1000) throw new ErrorHttp(400, "El mensaje debe tener entre 1 y 1000 caracteres.", "texto");
  return texto;
}

export function validarMensajeChat(entrada: unknown): EntradaMensajeChat {
  const objeto = objetoDe(entrada);
  rechazarDesconocidos(objeto, ["texto", "clientId"]);
  return { texto: normalizarTextoChat(objeto.texto), clientId: uuidChatDe(objeto.clientId) };
}

function coordenadaDe(valor: unknown, campo: string, minimo: number, maximo: number): number {
  if (typeof valor !== "number" || !Number.isFinite(valor) || valor < minimo || valor > maximo) {
    throw new ErrorHttp(400, `Revisa el campo ${campo}.`, campo);
  }
  return valor;
}

export function validarUbicacionChat(entrada: unknown): EntradaUbicacionChat {
  const objeto = objetoDe(entrada);
  rechazarDesconocidos(objeto, ["latitud", "longitud", "exactitudM", "clientId"]);
  let exactitudM: number | null = null;
  if (objeto.exactitudM !== undefined && objeto.exactitudM !== null) {
    exactitudM = coordenadaDe(objeto.exactitudM, "exactitudM", 0, 100000);
  }
  return {
    latitud: coordenadaDe(objeto.latitud, "latitud", -90, 90),
    longitud: coordenadaDe(objeto.longitud, "longitud", -180, 180),
    exactitudM,
    clientId: uuidChatDe(objeto.clientId),
  };
}

export function validarSeq(valor: unknown): number {
  const numero = typeof valor === "number" ? valor : typeof valor === "string" && /^\d+$/.test(valor) ? Number(valor) : NaN;
  if (!Number.isSafeInteger(numero) || numero < 0) throw new ErrorHttp(400, "La secuencia no es válida.", "seq");
  return numero;
}

export function limitarCursorChat(desde: number, ultimoSeq: number): number {
  return Math.min(validarSeq(desde), validarSeq(ultimoSeq));
}

export function politicaLimiteChat(accion: string): LimiteChat {
  switch (accion) {
    case LIMITE_CONVERSACIONES.accion:
      return LIMITE_CONVERSACIONES;
    case LIMITE_LECTURAS.accion:
      return LIMITE_LECTURAS;
    case LIMITE_ESCRITURA.accion:
      return LIMITE_ESCRITURA;
    default:
      throw new ErrorHttp(500, "La política de límite no está configurada.", "configuracion");
  }
}

export function errorLimiteChat(
  resultado: { permitido: boolean; expira: string | Date },
  ahora = Date.now(),
): ErrorHttp | null {
  if (resultado.permitido) return null;
  const expira = new Date(resultado.expira).getTime();
  const segundos = Number.isFinite(expira) ? Math.max(1, Math.ceil((expira - ahora) / 1000)) : 1;
  return new ErrorHttp(429, "Demasiadas operaciones. Espera un momento.", "limite", { "retry-after": String(segundos) });
}

export function validarAcuseChat(entrada: unknown): EntradaAcuseChat {
  const objeto = objetoDe(entrada);
  rechazarDesconocidos(objeto, ["hasta", "leido"]);
  if (objeto.leido !== undefined && typeof objeto.leido !== "boolean") {
    throw new ErrorHttp(400, "El campo leido debe ser booleano.", "leido");
  }
  return { hasta: validarSeq(objeto.hasta), leido: objeto.leido === undefined ? true : objeto.leido };
}

export function validarBooleanoChat(entrada: unknown, campo: "presente" | "escribiendo"): boolean {
  const objeto = objetoDe(entrada);
  rechazarDesconocidos(objeto, [campo]);
  if (typeof objeto[campo] !== "boolean") throw new ErrorHttp(400, `El campo ${campo} debe ser booleano.`, campo);
  return objeto[campo];
}

function perfilDto(fila: PerfilFila): PerfilPublico {
  return { id: fila.id, nombre: fila.nombre, usuario: fila.usuario, ciudad: fila.ciudad, rol: fila.rol, creadoEn: fila.creado_en, verificado: fila.verificado };
}

function conversacionDto(fila: ConversacionFila): Record<string, unknown> {
  return {
    id: fila.id,
    publicacion: {
      id: fila.publicacion_id,
      marca: fila.marca,
      modelo: fila.modelo,
      anio: fila.anio,
      precio: Number(fila.precio),
      estado: fila.estado,
    },
    comprador: perfilDto(fila.comprador),
    vendedor: perfilDto(fila.vendedor),
    ultimoSeq: validarSeq(fila.ultimo_seq),
    actualizadoEn: fila.actualizado_en,
    noLeidos: validarSeq(fila.no_leidos),
    contraparteId: fila.contraparte_id,
    presencia: { enLinea: fila.contraparte_presente, escribiendo: fila.contraparte_escribiendo },
    ultimoMensaje: fila.ultimo_mensaje_seq === null ? null : {
      seq: validarSeq(fila.ultimo_mensaje_seq),
      tipo: fila.ultimo_mensaje_tipo,
      texto: fila.ultimo_mensaje_texto,
      enviadoEn: fila.ultimo_mensaje_enviado_en,
    },
  };
}

function mensajeDto(fila: MensajeFila): Record<string, unknown> {
  return {
    id: fila.id,
    conversacionId: fila.conversacion_id,
    seq: validarSeq(fila.seq),
    clientId: fila.client_id,
    autorId: fila.autor_id,
    tipo: fila.tipo,
    texto: fila.texto,
    enviadoEn: fila.enviado_en,
    entregadoEn: fila.entregado_en,
    leidoEn: fila.leido_en,
    adjunto: fila.adjunto_id === null ? null : {
      id: fila.adjunto_id,
      url: `/api/chat/adjuntos/${fila.adjunto_id}`,
      mime: fila.adjunto_mime,
      bytes: fila.adjunto_bytes,
      ancho: fila.adjunto_ancho,
      alto: fila.adjunto_alto,
    },
    ubicacion: fila.ubicacion_id === null ? null : {
      id: fila.ubicacion_id,
      latitud: fila.latitud,
      longitud: fila.longitud,
      exactitudM: fila.exactitud_m,
    },
  };
}

const COLUMNAS_CONVERSACION = `
  c.id, c.publicacion_id, p.marca, p.modelo, p.anio, p.precio::text as precio, p.estado,
  to_jsonb(ruta.perfil_publico(c.comprador_id)) as comprador,
  to_jsonb(ruta.perfil_publico(c.vendedor_id)) as vendedor,
  c.ultimo_seq::text as ultimo_seq, c.actualizado_en,
  um.seq::text as ultimo_mensaje_seq, um.tipo as ultimo_mensaje_tipo,
  um.texto as ultimo_mensaje_texto, um.enviado_en as ultimo_mensaje_enviado_en,
  (select count(*)::text from ruta.mensajes sin_leer
   where sin_leer.conversacion_id = c.id and sin_leer.autor_id <> nullif(current_setting('app.usuario_id', true), '')::uuid
     and sin_leer.leido_en is null) as no_leidos,
  case when c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
    then c.vendedor_id else c.comprador_id end as contraparte_id,
  exists (
    select 1 from ruta.chat_presencia cp
    where cp.conversacion_id = c.id and cp.usuario_id = case
      when c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
      then c.vendedor_id else c.comprador_id end
      and cp.expira_en > now()
  ) as contraparte_presente,
  exists (
    select 1 from ruta.chat_escritura ce
    where ce.conversacion_id = c.id and ce.usuario_id = case
      when c.comprador_id = nullif(current_setting('app.usuario_id', true), '')::uuid
      then c.vendedor_id else c.comprador_id end
      and ce.expira_en > now()
  ) as contraparte_escribiendo`;

const COLUMNAS_MENSAJE = `
  m.id, m.conversacion_id, m.seq::text as seq, m.client_id, m.autor_id, m.tipo, m.texto,
  m.enviado_en, m.entregado_en, m.leido_en,
  a.id as adjunto_id, a.mime as adjunto_mime, a.bytes as adjunto_bytes,
  a.ancho as adjunto_ancho, a.alto as adjunto_alto,
  u.id as ubicacion_id, u.latitud, u.longitud, u.exactitud_m`;

async function cargarConversacion(cliente: Client, id: string): Promise<ConversacionFila | null> {
  const resultado = await cliente.query<ConversacionFila>(
    `select ${COLUMNAS_CONVERSACION}
     from ruta.conversaciones c
     join lateral ruta.publicacion_conversacion(c.id) p on true
     left join lateral (
       select mm.seq, mm.tipo, mm.texto, mm.enviado_en
       from ruta.mensajes mm where mm.conversacion_id = c.id
       order by mm.seq desc limit 1
     ) um on true
     where c.id = $1`,
    [id],
  );
  return resultado.rows[0] ?? null;
}

async function cargarMensajes(cliente: Client, conversacionId: string, desde: number): Promise<MensajeFila[]> {
  const resultado = await cliente.query<MensajeFila>(
    `select ${COLUMNAS_MENSAJE}
     from ruta.mensajes m
     left join ruta.mensaje_adjuntos a on a.mensaje_id = m.id
     left join ruta.mensaje_ubicaciones u on u.mensaje_id = m.id
     where m.conversacion_id = $1 and m.seq > $2
     order by m.seq asc
     limit ${MAX_MENSAJES_PAGINA}`,
    [conversacionId, desde],
  );
  return resultado.rows;
}

async function cargarMensaje(cliente: Client, id: string): Promise<MensajeFila | null> {
  const resultado = await cliente.query<MensajeFila>(
    `select ${COLUMNAS_MENSAJE}
     from ruta.mensajes m
     left join ruta.mensaje_adjuntos a on a.mensaje_id = m.id
     left join ruta.mensaje_ubicaciones u on u.mensaje_id = m.id
     where m.id = $1`,
    [id],
  );
  return resultado.rows[0] ?? null;
}

function tokenSesion(peticion: Request, env: Env): string | null {
  const token = cookiesDe(peticion)[nombreCookie(env.ENTORNO === "local")];
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

function errorPostgres(error: unknown): ErrorHttp | null {
  const codigo = codigoPostgres(error);
  if (codigo === "P0002") return new ErrorHttp(404, "No encontramos ese recurso.", "no_encontrado");
  if (codigo === "23505") return new ErrorHttp(409, "Ese mensaje ya fue enviado.", "duplicado");
  if (codigo === "23503") return new ErrorHttp(409, "El recurso tiene dependencias.", "dependencias");
  if (codigo === "23514") return new ErrorHttp(400, "Los datos no son válidos.", "validacion");
  if (codigo === "42501") return new ErrorHttp(403, "No tienes permiso para esta operación.", "permiso");
  if (codigo === "40001") return new ErrorHttp(409, "La carga se está conciliando. Inténtalo de nuevo.", "conciliacion");
  return null;
}

async function revertir(cliente: Client): Promise<void> {
  try {
    await cliente.query("rollback");
  } catch {
    return;
  }
}

async function consumirLimite(cliente: Client, usuario: Usuario, limite: LimiteChat): Promise<void> {
  const clave = hashLimite(`chat:${limite.accion}:${usuario.id}`);
  const resultado = await consultarLimite(cliente, clave, limite.maximo, limite.ventana);
  const error = errorLimiteChat(resultado);
  if (error) throw error;
}

async function conContexto(
  peticion: Request,
  env: Env,
  accion: (contexto: ContextoChat) => Promise<Response>,
  limite?: LimiteChat,
  preparar?: (cliente: Client, usuario: Usuario) => Promise<void>,
): Promise<Response> {
  if (peticion.method !== "GET" && peticion.method !== "HEAD") exigirOrigen(peticion, env.ENTORNO, env.APP_ORIGEN);
  const cliente = clienteDe(env);
  try {
    await cliente.connect();
    const token = tokenSesion(peticion, env);
    const usuario = token ? await consultarSesion(cliente, createHash("sha256").update(token).digest("hex")) : null;
    if (!usuario) throw new ErrorHttp(401, "Inicia sesión para continuar.", "sesion");
    if (limite || preparar) {
      await cliente.query("begin");
      try {
        await cliente.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [usuario.id, usuario.rol]);
        if (limite) await consumirLimite(cliente, usuario, limite);
        if (preparar) await preparar(cliente, usuario);
        await cliente.query("commit");
      } catch (error) {
        await revertir(cliente);
        throw errorPostgres(error) ?? error;
      }
    }
    await cliente.query("begin");
    try {
      await cliente.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [usuario.id, usuario.rol]);
      const respuesta = await accion({ cliente, usuario });
      await cliente.query("commit");
      return respuesta;
    } catch (error) {
      await revertir(cliente);
      throw errorPostgres(error) ?? error;
    }
  } finally {
    await cliente.end();
  }
}

function usuarioDe(contexto: ContextoChat): Usuario {
  if (!contexto.usuario) throw new ErrorHttp(401, "Inicia sesión para continuar.", "sesion");
  return contexto.usuario;
}

async function limpiarArchivo(env: Env, clave: string): Promise<void> {
  try {
    await eliminarArchivo(env, clave);
  } catch (error) {
    console.error(JSON.stringify({ nivel: "error", evento: "chat.archivo.no_eliminado", limpieza: error instanceof Error ? error.message : "desconocido" }));
  }
}

export async function listarConversaciones(peticion: Request, env: Env): Promise<Response> {
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const resultado = await cliente.query<ConversacionFila>(
      `select ${COLUMNAS_CONVERSACION}
       from ruta.conversaciones c
       join lateral ruta.publicacion_conversacion(c.id) p on true
       left join lateral (
         select mm.seq, mm.tipo, mm.texto, mm.enviado_en
         from ruta.mensajes mm where mm.conversacion_id = c.id
         order by mm.seq desc limit 1
       ) um on true
       where c.comprador_id = $1 or c.vendedor_id = $1
       order by c.actualizado_en desc, c.id desc
       limit ${MAX_CONVERSACIONES}`,
      [usuario?.id],
    );
    return json({ conversaciones: resultado.rows.map(conversacionDto) });
  });
}

export async function crearConversacion(peticion: Request, env: Env): Promise<Response> {
  const datos = objetoDe(await leerJson(peticion));
  rechazarDesconocidos(datos, ["publicacionId"]);
  const publicacionId = uuidChatDe(datos.publicacionId);
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const resultado = await cliente.query<{ conversacion_id: string; nuevo: boolean }>(
      "select conversacion_id, nuevo from ruta.crear_conversacion($1)",
      [publicacionId],
    );
    const creada = resultado.rows[0];
    const conversacion = await cargarConversacion(cliente, creada.conversacion_id);
    if (!conversacion) throw new ErrorHttp(500, "No pudimos recuperar la conversación.", "interno");
    return json({ conversacion: conversacionDto(conversacion) }, creada.nuevo ? 201 : 200);
  }, politicaLimiteChat("conversacion.crear"));
}

export async function listarMensajes(peticion: Request, env: Env, id: string): Promise<Response> {
  const conversacionId = uuidChatDe(id);
  const desde = validarSeq(new URL(peticion.url).searchParams.get("desde") ?? "0");
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const inicio = await cliente.query<{ ultimo_seq: string }>(
      "select ruta.iniciar_lectura($1) as ultimo_seq",
      [conversacionId],
    );
    const ultimoSeq = validarSeq(inicio.rows[0].ultimo_seq);
    const cursor = limitarCursorChat(desde, ultimoSeq);
    const primeraLectura = await cargarMensajes(cliente, conversacionId, cursor);
    if (primeraLectura.length > 0) {
      const ultimoLeido = validarSeq(primeraLectura[primeraLectura.length - 1].seq);
      await cliente.query("select ruta.acusar_mensajes($1, $2, false)", [conversacionId, ultimoLeido]);
    }
    const mensajes = await cargarMensajes(cliente, conversacionId, cursor);
    return json({
      mensajes: mensajes.map(mensajeDto),
      ultimoSeq,
      entregadoHasta: mensajes.length > 0 ? validarSeq(mensajes[mensajes.length - 1].seq) : cursor,
    });
  }, politicaLimiteChat("mensajes.leer"));
}

export async function enviarMensaje(peticion: Request, env: Env, id: string): Promise<Response> {
  const conversacionId = uuidChatDe(id);
  const datos = validarMensajeChat(await leerJson(peticion));
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const resultado = await cliente.query<{ mensaje_id: string; seq: string; nuevo: boolean }>(
      "select mensaje_id, seq::text as seq, nuevo from ruta.enviar_mensaje($1,$2,$3)",
      [conversacionId, datos.clientId, datos.texto],
    );
    const enviado = resultado.rows[0];
    const mensaje = await cargarMensaje(cliente, enviado.mensaje_id);
    if (!mensaje) throw new ErrorHttp(500, "No pudimos recuperar el mensaje.", "interno");
    return json({ mensaje: mensajeDto(mensaje) }, enviado.nuevo ? 201 : 200);
  }, LIMITE_MENSAJES);
}

export async function enviarAdjunto(peticion: Request, env: Env, id: string): Promise<Response> {
  const conversacionId = uuidChatDe(id);
  const clientId = uuidChatDe(peticion.headers.get("x-client-id") ?? new URL(peticion.url).searchParams.get("clientId"));
  let clave: string | null = null;
  let imagen: ImagenValidada | null = null;
  let existente: { mensajeId: string; clave: string; mime: string; bytes: number; ancho: number; alto: number } | null = null;
  let cargaRegistrada = false;
  let borrarInmediato = false;
  try {
    const respuesta = await conContexto(peticion, env, async ({ cliente }) => {
      if (!clave || !imagen) throw new ErrorHttp(500, "No pudimos preparar la imagen.", "interno");
      if (existente) {
        if (cargaRegistrada) {
          await cliente.query("select ruta.bloquear_carga_archivo($1, $2)", [clave, "chat"]);
          const objeto = await bucketDe(env).put(clave, imagen.datos, {
            onlyIf: { etagDoesNotMatch: "*" },
            httpMetadata: { contentType: imagen.mime },
          });
          if (!objeto) throw new ErrorHttp(409, "Ese archivo ya existe.", "archivo");
          await cliente.query("select ruta.confirmar_carga_archivo($1)", [clave]);
        }
        const mensaje = await cargarMensaje(cliente, existente.mensajeId);
        if (!mensaje) throw new ErrorHttp(500, "No pudimos recuperar el mensaje.", "interno");
        return json({ mensaje: mensajeDto(mensaje) });
      }

      await cliente.query("select ruta.bloquear_carga_archivo($1, $2)", [clave, "chat"]);
      const objeto = await bucketDe(env).put(clave, imagen.datos, {
        onlyIf: { etagDoesNotMatch: "*" },
        httpMetadata: { contentType: imagen.mime },
      });
      if (!objeto) throw new ErrorHttp(409, "Ese archivo ya existe.", "archivo");
      const resultado = await cliente.query<{ mensaje_id: string; seq: string; nuevo: boolean }>(
        `select mensaje_id, seq::text as seq, nuevo
         from ruta.enviar_adjunto($1,$2,$3,$4,$5,$6,$7)`,
        [conversacionId, clientId, clave, imagen.mime, imagen.bytes, imagen.ancho, imagen.alto],
      );
      const enviado = resultado.rows[0];
      if (enviado.nuevo) {
        await cliente.query("select ruta.confirmar_carga_archivo($1)", [clave]);
      } else {
        await cliente.query("select ruta.chat_descartar_carga($1, $2)", [conversacionId, clave]);
        borrarInmediato = true;
      }
      const mensaje = await cargarMensaje(cliente, enviado.mensaje_id);
      if (!mensaje) throw new ErrorHttp(500, "No pudimos recuperar el mensaje.", "interno");
      return json({ mensaje: mensajeDto(mensaje) }, enviado.nuevo ? 201 : 200);
    }, LIMITE_FOTOS, async (cliente, usuario) => {
      const acceso = await cliente.query<{ id: string }>(
        "select id from ruta.conversaciones where id = $1 and (comprador_id = $2 or vendedor_id = $2)",
        [conversacionId, usuario.id],
      );
      if (!acceso.rows[0]) throw new ErrorHttp(404, "No encontramos esa conversación.", "no_encontrado");
      const anterior = await cliente.query<{ mensaje_id: string; clave_r2: string; mime: string; bytes: number; ancho: number; alto: number }>(
        `select m.id as mensaje_id, a.clave_r2, a.mime, a.bytes, a.ancho, a.alto
         from ruta.mensajes m
         join ruta.mensaje_adjuntos a on a.mensaje_id = m.id
         where m.client_id = $1 and m.conversacion_id = $2 and m.autor_id = $3 and m.tipo = 'foto'`,
        [clientId, conversacionId, usuario.id],
      );
      const fila = anterior.rows[0];
      existente = fila ? {
        mensajeId: fila.mensaje_id,
        clave: fila.clave_r2,
        mime: fila.mime,
        bytes: fila.bytes,
        ancho: fila.ancho,
        alto: fila.alto,
      } : null;
      clave = existente?.clave ?? `chat/${conversacionId}/${crypto.randomUUID()}`;
      imagen = await leerImagen(peticion, OPCIONES_FOTO_CHAT);
      if (existente && (
        existente.mime !== imagen.mime || existente.bytes !== imagen.bytes
        || existente.ancho !== imagen.ancho || existente.alto !== imagen.alto
      )) {
        throw new ErrorHttp(409, "Ese identificador ya se usó con otra imagen.", "idempotencia");
      }
      if (!existente) {
        await cliente.query("select ruta.registrar_carga_archivo($1, $2)", [clave, "chat"]);
        cargaRegistrada = true;
        return;
      }
      const almacenado = await bucketDe(env).get(clave);
      if (!almacenado) {
        await cliente.query("select ruta.registrar_carga_archivo($1, $2)", [clave, "chat"]);
        cargaRegistrada = true;
        return;
      }
      const huella = createHash("sha256").update(new Uint8Array(await almacenado.arrayBuffer())).digest("hex");
      const recibida = createHash("sha256").update(imagen.datos).digest("hex");
      if (huella !== recibida) {
        throw new ErrorHttp(409, "Ese identificador ya se usó con otra imagen.", "idempotencia");
      }
    });
    if (borrarInmediato && clave) await limpiarArchivo(env, clave);
    return respuesta;
  } catch (error) {
    if (cargaRegistrada && clave) {
      try {
        await conContexto(peticion, env, async ({ cliente }) => {
          await cliente.query("select ruta.chat_descartar_carga($1, $2)", [conversacionId, clave]);
          return json({ ok: true });
        });
        await limpiarArchivo(env, clave);
      } catch (limpieza) {
        console.error(JSON.stringify({ nivel: "error", evento: "chat.carga.no_descartada", limpieza: limpieza instanceof Error ? limpieza.message : "desconocido" }));
      }
    }
    throw error;
  }
}

export async function enviarUbicacion(peticion: Request, env: Env, id: string): Promise<Response> {
  const conversacionId = uuidChatDe(id);
  const datos = validarUbicacionChat(await leerJson(peticion));
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const resultado = await cliente.query<{ mensaje_id: string; seq: string; nuevo: boolean }>(
      `select mensaje_id, seq::text as seq, nuevo
       from ruta.enviar_ubicacion($1,$2,$3,$4,$5)`,
      [conversacionId, datos.clientId, datos.latitud, datos.longitud, datos.exactitudM],
    );
    const enviado = resultado.rows[0];
    const mensaje = await cargarMensaje(cliente, enviado.mensaje_id);
    if (!mensaje) throw new ErrorHttp(500, "No pudimos recuperar el mensaje.", "interno");
    return json({ mensaje: mensajeDto(mensaje) }, enviado.nuevo ? 201 : 200);
  }, LIMITE_MENSAJES);
}

export async function acusarMensajes(peticion: Request, env: Env, id: string): Promise<Response> {
  const conversacionId = uuidChatDe(id);
  const datos = validarAcuseChat(await leerJson(peticion));
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    await cliente.query("select ruta.acusar_mensajes($1,$2,$3)", [conversacionId, datos.hasta, datos.leido]);
    return json({ ok: true, hasta: datos.hasta, leido: datos.leido });
  }, LIMITE_ACUSES);
}

export async function marcarPresencia(peticion: Request, env: Env, id: string): Promise<Response> {
  const conversacionId = uuidChatDe(id);
  const presente = validarBooleanoChat(await leerJson(peticion), "presente");
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const resultado = await cliente.query<{ usuario_id: string; en_linea: boolean }>(
      "select usuario_id, en_linea from ruta.marcar_presencia($1,$2)",
      [conversacionId, presente],
    );
    const estado = resultado.rows[0];
    return json({ presente, contraparte: { id: estado.usuario_id, enLinea: estado.en_linea } });
  }, LIMITE_PRESENCIA);
}

export async function marcarEscritura(peticion: Request, env: Env, id: string): Promise<Response> {
  const conversacionId = uuidChatDe(id);
  const escribiendo = validarBooleanoChat(await leerJson(peticion), "escribiendo");
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const resultado = await cliente.query<{ usuario_id: string; escribiendo: boolean }>(
      "select usuario_id, escribiendo from ruta.marcar_escritura($1,$2)",
      [conversacionId, escribiendo],
    );
    const estado = resultado.rows[0];
    return json({ escribiendo, contraparte: { id: estado.usuario_id, escribiendo: estado.escribiendo } });
  }, politicaLimiteChat("escritura"));
}

export async function servirAdjuntoPrivado(peticion: Request, env: Env, id: string): Promise<Response> {
  const adjuntoId = uuidChatDe(id);
  return conContexto(peticion, env, async ({ cliente, usuario }) => {
    const actor = usuarioDe({ cliente, usuario });
    const fila = await cliente.query<{ clave_r2: string; mime: string }>(
      `select a.clave_r2, a.mime from ruta.mensaje_adjuntos a
       join ruta.mensajes m on m.id = a.mensaje_id
       join ruta.conversaciones c on c.id = m.conversacion_id
       where a.id = $1 and (c.comprador_id = $2 or c.vendedor_id = $2)`,
      [adjuntoId, actor.id],
    );
    if (!fila.rows[0]) throw new ErrorHttp(404, "No encontramos ese adjunto.", "no_encontrado");
    const objeto = await bucketDe(env).get(fila.rows[0].clave_r2);
    if (!objeto) throw new ErrorHttp(404, "No encontramos ese adjunto.", "no_encontrado");
    return respuestaPrivada(objeto, fila.rows[0].mime);
  });
}

function metodoNoPermitido(permitidos: string): Response {
  return json({ error: "Método no permitido.", codigo: "metodo" }, 405, { allow: permitidos });
}

/** Devuelve null cuando la ruta no pertenece a chat. */
export async function manejarChat(peticion: Request, env: Env): Promise<Response | null> {
  const ruta = new URL(peticion.url).pathname;
  if (ruta === "/api/chat/conversaciones") return peticion.method === "GET" ? listarConversaciones(peticion, env) : peticion.method === "POST" ? crearConversacion(peticion, env) : metodoNoPermitido("GET, POST");

  let coincidencia = ruta.match(/^\/api\/chat\/conversaciones\/([^/]+)\/mensajes$/);
  if (coincidencia) return peticion.method === "GET" ? listarMensajes(peticion, env, coincidencia[1]) : peticion.method === "POST" ? enviarMensaje(peticion, env, coincidencia[1]) : metodoNoPermitido("GET, POST");
  coincidencia = ruta.match(/^\/api\/chat\/conversaciones\/([^/]+)\/adjuntos$/);
  if (coincidencia) return peticion.method === "POST" ? enviarAdjunto(peticion, env, coincidencia[1]) : metodoNoPermitido("POST");
  coincidencia = ruta.match(/^\/api\/chat\/conversaciones\/([^/]+)\/ubicaciones$/);
  if (coincidencia) return peticion.method === "POST" ? enviarUbicacion(peticion, env, coincidencia[1]) : metodoNoPermitido("POST");
  coincidencia = ruta.match(/^\/api\/chat\/conversaciones\/([^/]+)\/acuses$/);
  if (coincidencia) return peticion.method === "POST" ? acusarMensajes(peticion, env, coincidencia[1]) : metodoNoPermitido("POST");
  coincidencia = ruta.match(/^\/api\/chat\/conversaciones\/([^/]+)\/presencia$/);
  if (coincidencia) return peticion.method === "PUT" ? marcarPresencia(peticion, env, coincidencia[1]) : metodoNoPermitido("PUT");
  coincidencia = ruta.match(/^\/api\/chat\/conversaciones\/([^/]+)\/escritura$/);
  if (coincidencia) return peticion.method === "PUT" ? marcarEscritura(peticion, env, coincidencia[1]) : metodoNoPermitido("PUT");
  coincidencia = ruta.match(/^\/api\/chat\/adjuntos\/([^/]+)$/);
  if (coincidencia) return peticion.method === "GET" ? servirAdjuntoPrivado(peticion, env, coincidencia[1]) : metodoNoPermitido("GET");
  return null;
}
