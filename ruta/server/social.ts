import { createHash } from "node:crypto";
import type { Client } from "pg";
import {
  MAX_FOTO_BYTES,
  bucketDe,
  eliminarArchivo,
  guardarImagen,
  nuevaClaveArchivo,
  respuestaPublicaCaduca,
} from "./archivos";
import { type Usuario, clienteDe, consultarLimite, consultarSesion } from "./db";
import { ErrorHttp, codigoPostgres, cookiesDe, exigirOrigen, hashLimite, json, leerJson } from "./http";
import { nombreCookie } from "./sesion";

const MAX_PUBLICACIONES_FEED = 60;
const MAX_HISTORIAS_FEED = 40;
const MAX_FOTOS_PUBLICACION = 12;
const LIMITE_PUBLICACIONES = { maximo: 10, ventana: 10 * 60 };
const LIMITE_FOTOS = { maximo: 20, ventana: 10 * 60 };
const LIMITE_HISTORIAS = { maximo: 10, ventana: 60 * 60 };
const LIMITE_FAVORITOS = { maximo: 60, ventana: 60 };
const OPCIONES_FOTO_SOCIAL = { maxBytes: MAX_FOTO_BYTES, quitarMetadata: true } as const;
const MAX_LIMPIEZA_ARCHIVOS = 100;

interface PerfilPublico {
  id: string;
  nombre: string;
  usuario: string;
  ciudad: string;
  rol: string;
  creadoEn: string;
  verificado: boolean;
}

interface PerfilFila {
  id: string;
  nombre: string;
  usuario: string;
  ciudad: string;
  rol: string;
  creado_en: string;
  verificado: boolean;
}

interface FotoFila {
  id: string;
  mime: string;
  bytes: number;
  ancho: number;
  alto: number;
  orden: number;
}

interface PublicacionFila {
  id: string;
  vendedor_id: string;
  marca: string;
  modelo: string;
  anio: number;
  precio: string;
  precio_anterior: string | null;
  kilometraje: number;
  transmision: string;
  combustible: string;
  tipo: string;
  condicion: string;
  ubicacion: string;
  descripcion: string;
  estado: string;
  creado_en: Date;
  actualizado_en: Date;
  vendedor: PerfilFila;
  fotos: FotoFila[];
  favorito: boolean;
}

interface HistoriaFila {
  id: string;
  publicacion_id: string | null;
  creado_en: Date;
  expira_en: Date;
  usuario: PerfilFila;
}

interface ContextoSocial {
  cliente: Client;
  usuario: Usuario | null;
}

interface LimiteSocial {
  accion: string;
  maximo: number;
  ventana: number;
}

interface ArchivoPendiente {
  archivo_id: string;
  clave_r2: string;
}

export interface EntradaPublicacion {
  marca: string;
  modelo: string;
  anio: number;
  precio: number;
  precioAnterior: number | null;
  kilometraje: number;
  transmision: "manual" | "automatica";
  combustible: "gasolina" | "diesel" | "electrico" | "hibrido";
  tipo: "sedan" | "suv" | "pickup" | "hatchback" | "coupe" | "van" | "furgon" | "moto";
  condicion: "nuevo" | "usado";
  ubicacion: string;
  descripcion: string;
  estado: "activa" | "pausada" | "vendida";
}

export type EdicionPublicacion = Partial<EntradaPublicacion>;

export interface FiltrosFeed {
  q: string | null;
  marca: string | null;
  ciudad: string | null;
  precioMax: number | null;
  desde: string | null;
}

export interface EntradaHistoria {
  publicacionId: string | null;
}

function objetoDe(entrada: unknown): Record<string, unknown> {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada)) {
    throw new ErrorHttp(400, "Envía un objeto JSON válido.", "json");
  }
  return entrada as Record<string, unknown>;
}

function textoNormalizado(valor: unknown, campo: string, minimo: number, maximo: number): string {
  if (typeof valor !== "string") throw new ErrorHttp(400, `Revisa el campo ${campo}.`, campo);
  const texto = valor
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, "")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const largo = Array.from(texto).length;
  if (largo < minimo || largo > maximo) {
    throw new ErrorHttp(400, `${campo} debe tener entre ${minimo} y ${maximo} caracteres.`, campo);
  }
  return texto;
}

function textoCorto(valor: unknown, campo: string, maximo: number): string {
  if (typeof valor !== "string") throw new ErrorHttp(400, `Revisa el campo ${campo}.`, campo);
  const texto = valor.normalize("NFC").replace(/\s+/g, " ").trim();
  if (texto.length < 1 || texto.length > maximo) {
    throw new ErrorHttp(400, `${campo} no tiene un largo válido.`, campo);
  }
  return texto;
}

function numeroDe(valor: unknown, campo: string, minimo: number, maximo: number, entero = false): number {
  const numero = typeof valor === "number" ? valor : typeof valor === "string" && valor.trim() !== "" ? Number(valor) : NaN;
  if (!Number.isFinite(numero) || numero < minimo || numero > maximo || (entero && !Number.isInteger(numero))) {
    throw new ErrorHttp(400, `Revisa el campo ${campo}.`, campo);
  }
  return entero ? numero : Math.round(numero * 100) / 100;
}

function opcionalNumero(objeto: Record<string, unknown>, campo: string, minimo: number, maximo: number, entero = false): number | null {
  if (objeto[campo] === undefined || objeto[campo] === null) return null;
  return numeroDe(objeto[campo], campo, minimo, maximo, entero);
}

function enumDe<T extends string>(valor: unknown, campo: string, permitidos: readonly T[], aliases: Readonly<Record<string, T>> = {}): T {
  if (typeof valor !== "string") throw new ErrorHttp(400, `Selecciona ${campo}.`, campo);
  const normalizado = valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const canonico = aliases[normalizado] ?? normalizado;
  const encontrado = permitidos.find((permitido) => permitido === canonico);
  if (!encontrado) throw new ErrorHttp(400, `Selecciona un valor válido para ${campo}.`, campo);
  return encontrado;
}

function rechazarDesconocidos(objeto: Record<string, unknown>, permitidos: readonly string[]): void {
  for (const clave of Object.keys(objeto)) {
    if (!permitidos.includes(clave)) throw new ErrorHttp(400, `El campo ${clave} no se puede enviar aquí.`, "campos");
  }
}

const CAMPOS_PUBLICACION = [
  "marca", "modelo", "anio", "precio", "precioAnterior", "kilometraje",
  "transmision", "combustible", "tipo", "condicion", "ubicacion", "descripcion", "estado",
] as const;

const TRANSMISIONES = ["manual", "automatica"] as const;
const COMBUSTIBLES = ["gasolina", "diesel", "electrico", "hibrido"] as const;
const TIPOS = ["sedan", "suv", "pickup", "hatchback", "coupe", "van", "furgon", "moto"] as const;
const CONDICIONES = ["nuevo", "usado"] as const;
const ESTADOS = ["activa", "pausada", "vendida"] as const;

export function validarPublicacion(entrada: unknown): EntradaPublicacion {
  const objeto = objetoDe(entrada);
  rechazarDesconocidos(objeto, CAMPOS_PUBLICACION);
  const anioActual = new Date().getUTCFullYear();
  return {
    marca: textoCorto(objeto.marca, "marca", 40),
    modelo: textoCorto(objeto.modelo, "modelo", 60),
    anio: numeroDe(objeto.anio, "anio", 1900, anioActual + 1, true),
    precio: numeroDe(objeto.precio, "precio", 0.01, 999999999999.99),
    precioAnterior: opcionalNumero(objeto, "precioAnterior", 0.01, 999999999999.99),
    kilometraje: numeroDe(objeto.kilometraje, "kilometraje", 0, 5000000, true),
    transmision: enumDe<(typeof TRANSMISIONES)[number]>(objeto.transmision, "transmision", TRANSMISIONES, { automatica: "automatica" }),
    combustible: enumDe<(typeof COMBUSTIBLES)[number]>(objeto.combustible, "combustible", COMBUSTIBLES, { hibrido: "hibrido" }),
    tipo: enumDe<(typeof TIPOS)[number]>(objeto.tipo, "tipo", TIPOS, { hatch: "hatchback", camioneta: "pickup" }),
    condicion: enumDe(objeto.condicion, "condicion", CONDICIONES),
    ubicacion: textoNormalizado(objeto.ubicacion, "ubicacion", 2, 120).replace(/\n+/g, " "),
    descripcion: textoNormalizado(objeto.descripcion, "descripcion", 20, 2000),
    estado: objeto.estado === undefined ? "activa" : enumDe(objeto.estado, "estado", ESTADOS),
  };
}

export function validarEdicionPublicacion(entrada: unknown): EdicionPublicacion {
  const objeto = objetoDe(entrada);
  rechazarDesconocidos(objeto, CAMPOS_PUBLICACION);
  if (Object.keys(objeto).length === 0) throw new ErrorHttp(400, "No recibimos cambios para la publicación.", "vacio");
  const salida: EdicionPublicacion = {};
  if (objeto.marca !== undefined) salida.marca = textoCorto(objeto.marca, "marca", 40);
  if (objeto.modelo !== undefined) salida.modelo = textoCorto(objeto.modelo, "modelo", 60);
  if (objeto.anio !== undefined) salida.anio = numeroDe(objeto.anio, "anio", 1900, new Date().getUTCFullYear() + 1, true);
  if (objeto.precio !== undefined) salida.precio = numeroDe(objeto.precio, "precio", 0.01, 999999999999.99);
  if (objeto.precioAnterior !== undefined) salida.precioAnterior = opcionalNumero(objeto, "precioAnterior", 0.01, 999999999999.99);
  if (objeto.kilometraje !== undefined) salida.kilometraje = numeroDe(objeto.kilometraje, "kilometraje", 0, 5000000, true);
  if (objeto.transmision !== undefined) salida.transmision = enumDe<(typeof TRANSMISIONES)[number]>(objeto.transmision, "transmision", TRANSMISIONES, { automatica: "automatica" });
  if (objeto.combustible !== undefined) salida.combustible = enumDe<(typeof COMBUSTIBLES)[number]>(objeto.combustible, "combustible", COMBUSTIBLES, { hibrido: "hibrido" });
  if (objeto.tipo !== undefined) salida.tipo = enumDe<(typeof TIPOS)[number]>(objeto.tipo, "tipo", TIPOS, { hatch: "hatchback", camioneta: "pickup" });
  if (objeto.condicion !== undefined) salida.condicion = enumDe(objeto.condicion, "condicion", CONDICIONES);
  if (objeto.ubicacion !== undefined) salida.ubicacion = textoNormalizado(objeto.ubicacion, "ubicacion", 2, 120).replace(/\n+/g, " ");
  if (objeto.descripcion !== undefined) salida.descripcion = textoNormalizado(objeto.descripcion, "descripcion", 20, 2000);
  if (objeto.estado !== undefined) salida.estado = enumDe(objeto.estado, "estado", ESTADOS);
  return salida;
}

export function validarFiltrosFeed(url: URL): FiltrosFeed {
  const q = url.searchParams.get("q")?.replace(/\s+/g, " ").trim().slice(0, 80) || null;
  const marca = url.searchParams.get("marca")?.trim().slice(0, 40) || null;
  const ciudad = url.searchParams.get("ciudad")?.trim().slice(0, 120) || null;
  const precioBruto = url.searchParams.get("precioMax");
  const precioMax = precioBruto === null || precioBruto === "" ? null : numeroDe(precioBruto, "precioMax", 0.01, 999999999999.99);
  const desdeBruto = url.searchParams.get("desde");
  let desde: string | null = null;
  if (desdeBruto) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(desdeBruto)) {
      const fecha = new Date(`${desdeBruto}T00:00:00.000Z`);
      if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== desdeBruto) {
        throw new ErrorHttp(400, "La fecha desde no es válida.", "desde");
      }
      desde = fecha.toISOString();
    } else {
      const fecha = new Date(desdeBruto);
      if (Number.isNaN(fecha.getTime())) throw new ErrorHttp(400, "La fecha desde no es válida.", "desde");
      desde = fecha.toISOString();
    }
  }
  return { q, marca, ciudad, precioMax, desde };
}

export function validarHistoria(entrada: unknown): EntradaHistoria {
  const objeto = objetoDe(entrada);
  rechazarDesconocidos(objeto, ["publicacionId"]);
  if (objeto.publicacionId === undefined || objeto.publicacionId === null || objeto.publicacionId === "") {
    return { publicacionId: null };
  }
  return { publicacionId: uuidDe(objeto.publicacionId) };
}

export function uuidDe(valor: unknown): string {
  if (typeof valor !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(valor)) {
    throw new ErrorHttp(400, "El identificador no es válido.", "id");
  }
  return valor.toLowerCase();
}

function perfilDto(fila: PerfilFila): PerfilPublico {
  return { id: fila.id, nombre: fila.nombre, usuario: fila.usuario, ciudad: fila.ciudad, rol: fila.rol, creadoEn: fila.creado_en, verificado: fila.verificado };
}

function fotoDto(fila: FotoFila): Record<string, unknown> {
  return {
    id: fila.id,
    url: `/api/social/fotos/${fila.id}`,
    mime: fila.mime,
    bytes: fila.bytes,
    ancho: fila.ancho,
    alto: fila.alto,
    orden: fila.orden,
  };
}

function publicacionDto(fila: PublicacionFila): Record<string, unknown> {
  return {
    id: fila.id,
    vendedorId: fila.vendedor_id,
    vendedor: perfilDto(fila.vendedor),
    marca: fila.marca,
    modelo: fila.modelo,
    anio: fila.anio,
    precio: Number(fila.precio),
    precioAnterior: fila.precio_anterior === null ? null : Number(fila.precio_anterior),
    kilometraje: fila.kilometraje,
    transmision: fila.transmision,
    combustible: fila.combustible,
    tipo: fila.tipo,
    condicion: fila.condicion,
    ubicacion: fila.ubicacion,
    descripcion: fila.descripcion,
    estado: fila.estado,
    creadoEn: fila.creado_en,
    actualizadoEn: fila.actualizado_en,
    favorito: fila.favorito,
    fotos: fila.fotos.map(fotoDto),
  };
}

const COLUMNAS_PUBLICACION = `
  p.id, p.vendedor_id, p.marca, p.modelo, p.anio, p.precio::text as precio,
  p.precio_anterior::text as precio_anterior, p.kilometraje, p.transmision,
  p.combustible, p.tipo, p.condicion, p.ubicacion, p.descripcion, p.estado,
  p.creado_en, p.actualizado_en,
  to_jsonb(ruta.perfil_publico(p.vendedor_id)) as vendedor,
  coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', f.id, 'mime', f.mime, 'bytes', f.bytes, 'ancho', f.ancho,
      'alto', f.alto, 'orden', f.orden
    ) order by f.orden, f.id)
    from ruta.publicacion_fotos f where f.publicacion_id = p.id
  ), '[]'::jsonb) as fotos,
  exists (
    select 1 from ruta.favoritos fav
    where fav.publicacion_id = p.id
      and fav.usuario_id = nullif(current_setting('app.usuario_id', true), '')::uuid
  ) as favorito`;

async function cargarPublicaciones(cliente: Client, condicion: string, valores: unknown[]): Promise<PublicacionFila[]> {
  const resultado = await cliente.query<PublicacionFila>(
    `select ${COLUMNAS_PUBLICACION}
     from ruta.publicaciones p
     where ${condicion}
     order by p.creado_en desc, p.id desc
     limit ${MAX_PUBLICACIONES_FEED}`,
    valores,
  );
  return resultado.rows;
}

async function cargarPublicacion(cliente: Client, id: string): Promise<PublicacionFila | null> {
  const resultado = await cliente.query<PublicacionFila>(
    `select ${COLUMNAS_PUBLICACION} from ruta.publicaciones p where p.id = $1`,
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
  if (codigo === "23505") return new ErrorHttp(409, "Ese recurso ya existe.", "duplicado");
  if (codigo === "23503") return new ErrorHttp(409, "El recurso tiene dependencias y no se puede eliminar.", "dependencias");
  if (codigo === "23514") return new ErrorHttp(400, "Los datos no cumplen las reglas.", "validacion");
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

async function consumirLimite(cliente: Client, usuario: Usuario, limite: LimiteSocial): Promise<void> {
  const clave = hashLimite(`social:${limite.accion}:${usuario.id}`);
  const resultado = await consultarLimite(cliente, clave, limite.maximo, limite.ventana);
  if (!resultado.permitido) {
    const segundos = Math.max(1, Math.ceil((new Date(resultado.expira).getTime() - Date.now()) / 1000));
    throw new ErrorHttp(429, "Demasiadas operaciones. Espera un momento.", "limite", { "retry-after": String(segundos) });
  }
}

async function conContexto<T>(
  peticion: Request,
  env: Env,
  requerida: boolean,
  accion: (contexto: ContextoSocial) => Promise<T>,
  limite?: LimiteSocial,
  preparar?: (cliente: Client, usuario: Usuario) => Promise<void>,
): Promise<T> {
  if (peticion.method !== "GET" && peticion.method !== "HEAD") exigirOrigen(peticion, env.ENTORNO, env.APP_ORIGEN);
  const cliente = clienteDe(env);
  try {
    await cliente.connect();
    const token = tokenSesion(peticion, env);
    const usuario = token ? await consultarSesion(cliente, createHash("sha256").update(token).digest("hex")) : null;
    if (requerida && !usuario) throw new ErrorHttp(401, "Inicia sesión para continuar.", "sesion");
    if (limite || preparar) {
      const actor = usuario;
      if (!actor) throw new ErrorHttp(401, "Inicia sesión para continuar.", "sesion");
      await cliente.query("begin");
      try {
        await cliente.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [actor.id, actor.rol]);
        if (limite) await consumirLimite(cliente, actor, limite);
        if (preparar) await preparar(cliente, actor);
        await cliente.query("commit");
      } catch (error) {
        await revertir(cliente);
        throw errorPostgres(error) ?? error;
      }
    }
    await cliente.query("begin");
    try {
      if (usuario) {
        await cliente.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [usuario.id, usuario.rol]);
      }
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

function usuarioDe(contexto: ContextoSocial): Usuario {
  if (!contexto.usuario) throw new ErrorHttp(401, "Inicia sesión para continuar.", "sesion");
  return contexto.usuario;
}

function escaparComodin(valor: string): string {
  return valor.replace(/[\\%_]/g, (caracter) => `\\${caracter}`);
}

export async function feedSocial(peticion: Request, env: Env): Promise<Response> {
  const filtros = validarFiltrosFeed(new URL(peticion.url));
  return conContexto(peticion, env, false, async ({ cliente }) => {
    const condiciones: string[] = ["p.estado = 'activa'"];
    const valores: unknown[] = [];
    if (filtros.q) {
      valores.push(`%${escaparComodin(filtros.q)}%`);
      condiciones.push(`(p.marca ilike $${valores.length} escape '\\' or p.modelo ilike $${valores.length} escape '\\' or p.descripcion ilike $${valores.length} escape '\\' or p.ubicacion ilike $${valores.length} escape '\\')`);
    }
    if (filtros.marca) {
      valores.push(filtros.marca.toLowerCase());
      condiciones.push(`lower(p.marca) = $${valores.length}`);
    }
    if (filtros.ciudad) {
      valores.push(filtros.ciudad.toLowerCase());
      condiciones.push(`lower(p.ubicacion) = $${valores.length}`);
    }
    if (filtros.precioMax !== null) {
      valores.push(filtros.precioMax);
      condiciones.push(`p.precio <= $${valores.length}`);
    }
    if (filtros.desde) {
      valores.push(filtros.desde);
      condiciones.push(`p.creado_en >= $${valores.length}::timestamptz`);
    }
    const publicaciones = await cargarPublicaciones(cliente, condiciones.join(" and "), valores);
    const historias = await cliente.query<HistoriaFila>(
      `select h.id, h.publicacion_id, h.creado_en, h.expira_en,
              to_jsonb(ruta.perfil_publico(h.usuario_id)) as usuario
       from ruta.historias h
       where h.expira_en > now()
       order by h.creado_en desc, h.id desc
       limit ${MAX_HISTORIAS_FEED}`,
    );
    return json({
      publicaciones: publicaciones.map(publicacionDto),
      historias: historias.rows.map((historia) => ({
        id: historia.id,
        publicacionId: historia.publicacion_id,
        usuario: perfilDto(historia.usuario),
        creadoEn: historia.creado_en,
        expiraEn: historia.expira_en,
        imagenUrl: `/api/social/historias/${historia.id}/imagen`,
      })),
    });
  });
}

export async function detallePublicacion(peticion: Request, env: Env, id: string): Promise<Response> {
  const publicacionId = uuidDe(id);
  return conContexto(peticion, env, false, async ({ cliente }) => {
    const publicacion = await cargarPublicacion(cliente, publicacionId);
    if (!publicacion) throw new ErrorHttp(404, "No encontramos esa publicación.", "no_encontrado");
    return json({ publicacion: publicacionDto(publicacion) });
  });
}

export async function crearPublicacion(peticion: Request, env: Env): Promise<Response> {
  exigirOrigen(peticion, env.ENTORNO, env.APP_ORIGEN);
  const datos = validarPublicacion(await leerJson(peticion));
  return conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    const vendedor = usuarioDe({ cliente, usuario });
    const resultado = await cliente.query<{ id: string }>(
      `insert into ruta.publicaciones (
        vendedor_id, marca, modelo, anio, precio, precio_anterior, kilometraje,
        transmision, combustible, tipo, condicion, ubicacion, descripcion, estado
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      returning id`,
      [vendedor.id, datos.marca, datos.modelo, datos.anio, datos.precio, datos.precioAnterior,
        datos.kilometraje, datos.transmision, datos.combustible, datos.tipo, datos.condicion,
        datos.ubicacion, datos.descripcion, datos.estado],
    );
    const publicacion = await cargarPublicacion(cliente, resultado.rows[0].id);
    if (!publicacion) throw new ErrorHttp(500, "No pudimos recuperar la publicación.", "interno");
    return json({ publicacion: publicacionDto(publicacion) }, 201);
  }, { accion: "publicacion.crear", ...LIMITE_PUBLICACIONES });
}

export async function editarPublicacion(peticion: Request, env: Env, id: string): Promise<Response> {
  exigirOrigen(peticion, env.ENTORNO, env.APP_ORIGEN);
  const publicacionId = uuidDe(id);
  const datos = validarEdicionPublicacion(await leerJson(peticion));
  return conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const propietario = await cliente.query<{ id: string }>(
      "select id from ruta.publicaciones where id = $1 and vendedor_id = $2 for update",
      [publicacionId, usuario?.id],
    );
    if (!propietario.rows[0]) throw new ErrorHttp(404, "No encontramos esa publicación.", "no_encontrado");
    const asignaciones: string[] = [];
    const valores: unknown[] = [];
    if (datos.marca !== undefined) { valores.push(datos.marca); asignaciones.push(`marca = $${valores.length}`); }
    if (datos.modelo !== undefined) { valores.push(datos.modelo); asignaciones.push(`modelo = $${valores.length}`); }
    if (datos.anio !== undefined) { valores.push(datos.anio); asignaciones.push(`anio = $${valores.length}`); }
    if (datos.precio !== undefined) { valores.push(datos.precio); asignaciones.push(`precio = $${valores.length}`); }
    if (datos.precioAnterior !== undefined) { valores.push(datos.precioAnterior); asignaciones.push(`precio_anterior = $${valores.length}`); }
    if (datos.kilometraje !== undefined) { valores.push(datos.kilometraje); asignaciones.push(`kilometraje = $${valores.length}`); }
    if (datos.transmision !== undefined) { valores.push(datos.transmision); asignaciones.push(`transmision = $${valores.length}`); }
    if (datos.combustible !== undefined) { valores.push(datos.combustible); asignaciones.push(`combustible = $${valores.length}`); }
    if (datos.tipo !== undefined) { valores.push(datos.tipo); asignaciones.push(`tipo = $${valores.length}`); }
    if (datos.condicion !== undefined) { valores.push(datos.condicion); asignaciones.push(`condicion = $${valores.length}`); }
    if (datos.ubicacion !== undefined) { valores.push(datos.ubicacion); asignaciones.push(`ubicacion = $${valores.length}`); }
    if (datos.descripcion !== undefined) { valores.push(datos.descripcion); asignaciones.push(`descripcion = $${valores.length}`); }
    if (datos.estado !== undefined) { valores.push(datos.estado); asignaciones.push(`estado = $${valores.length}`); }
    valores.push(publicacionId);
    await cliente.query(`update ruta.publicaciones set ${asignaciones.join(", ")} where id = $${valores.length}`, valores);
    const publicacion = await cargarPublicacion(cliente, publicacionId);
    if (!publicacion) throw new ErrorHttp(500, "No pudimos recuperar la publicación.", "interno");
    return json({ publicacion: publicacionDto(publicacion) });
  }, { accion: "publicacion.editar", ...LIMITE_PUBLICACIONES });
}

export async function subirFotoPublicacion(peticion: Request, env: Env, id: string): Promise<Response> {
  const publicacionId = uuidDe(id);
  const clave = nuevaClaveArchivo("publicaciones");
  return conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const publicacion = await cliente.query<{ id: string }>(
      "select id from ruta.publicaciones where id = $1 and vendedor_id = $2 for update",
      [publicacionId, usuario?.id],
    );
    if (!publicacion.rows[0]) throw new ErrorHttp(404, "No encontramos esa publicación.", "no_encontrado");
    const conteo = await cliente.query<{ total: string }>("select count(*)::text as total from ruta.publicacion_fotos where publicacion_id = $1", [publicacionId]);
    if (Number(conteo.rows[0].total) >= MAX_FOTOS_PUBLICACION) {
      throw new ErrorHttp(409, "La publicación ya alcanzó el máximo de fotos.", "fotos");
    }
    try {
      await cliente.query("select ruta.bloquear_carga_archivo($1, $2)", [clave, "publicaciones"]);
      const imagen = await guardarImagen(env, clave, peticion, OPCIONES_FOTO_SOCIAL);
      const orden = await cliente.query<{ id: string; orden: number }>(
        `insert into ruta.publicacion_fotos (publicacion_id, clave_r2, mime, bytes, ancho, alto, orden)
         select $1, $2, $3, $4, $5, $6, coalesce(max(orden), -1) + 1
         from ruta.publicacion_fotos where publicacion_id = $1
         returning id, orden`,
        [publicacionId, clave, imagen.mime, imagen.bytes, imagen.ancho, imagen.alto],
      );
      await cliente.query("select ruta.confirmar_carga_archivo($1)", [clave]);
      const fila = orden.rows[0];
      return json({ foto: fotoDto({ id: fila.id, mime: imagen.mime, bytes: imagen.bytes, ancho: imagen.ancho, alto: imagen.alto, orden: fila.orden }) }, 201);
    } catch (error) {
      try {
        await eliminarArchivo(env, clave);
      } catch (errorLimpieza) {
        console.error(JSON.stringify({ nivel: "error", evento: "social.archivo.no_eliminado", limpieza: errorLimpieza instanceof Error ? errorLimpieza.message : "desconocido" }));
      }
      throw error;
    }
  }, { accion: "publicacion.foto", ...LIMITE_FOTOS }, async (cliente, usuario) => {
    const publicacion = await cliente.query<{ id: string }>(
      "select id from ruta.publicaciones where id = $1 and vendedor_id = $2",
      [publicacionId, usuario.id],
    );
    if (!publicacion.rows[0]) throw new ErrorHttp(404, "No encontramos esa publicación.", "no_encontrado");
    await cliente.query("select ruta.registrar_carga_archivo($1, $2)", [clave, "publicaciones"]);
  });
}

export async function eliminarFotoPublicacion(peticion: Request, env: Env, id: string, fotoId: string): Promise<Response> {
  const publicacionId = uuidDe(id);
  const foto = uuidDe(fotoId);
  const clave = await conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const fila = await cliente.query<{ clave_r2: string }>(
      `select f.clave_r2 from ruta.publicacion_fotos f
       join ruta.publicaciones p on p.id = f.publicacion_id
       where f.id = $1 and f.publicacion_id = $2 and p.vendedor_id = $3
       for update of p`,
      [foto, publicacionId, usuario?.id],
    );
    if (!fila.rows[0]) throw new ErrorHttp(404, "No encontramos esa foto.", "no_encontrado");
    await cliente.query("delete from ruta.publicacion_fotos where id = $1", [foto]);
    return fila.rows[0].clave_r2;
  }, { accion: "publicacion.foto.eliminar", ...LIMITE_FOTOS });
  try {
    await eliminarArchivo(env, clave);
  } catch (error) {
    console.error(JSON.stringify({ nivel: "error", evento: "social.archivo.no_eliminado", limpieza: error instanceof Error ? error.message : "desconocido" }));
  }
  return json({ ok: true });
}

export async function servirFotoPublicacion(peticion: Request, env: Env, id: string): Promise<Response> {
  const fotoId = uuidDe(id);
  return conContexto(peticion, env, false, async ({ cliente }) => {
    const fila = await cliente.query<{ clave_r2: string; mime: string }>(
      `select f.clave_r2, f.mime from ruta.publicacion_fotos f
       join ruta.publicaciones p on p.id = f.publicacion_id
       where f.id = $1 and p.estado = 'activa'`,
      [fotoId],
    );
    if (!fila.rows[0]) throw new ErrorHttp(404, "No encontramos esa foto.", "no_encontrado");
    const objeto = await bucketDe(env).get(fila.rows[0].clave_r2);
    if (!objeto) throw new ErrorHttp(404, "No encontramos esa foto.", "no_encontrado");
    return respuestaPublicaCaduca(objeto, fila.rows[0].mime);
  });
}

export async function ponerFavorito(peticion: Request, env: Env, id: string): Promise<Response> {
  const publicacionId = uuidDe(id);
  return conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    const actor = usuarioDe({ cliente, usuario });
    const resultado = await cliente.query(
      `insert into ruta.favoritos (usuario_id, publicacion_id)
       select $1, $2 where exists (
         select 1 from ruta.publicaciones p where p.id = $2 and p.estado = 'activa'
       ) on conflict (usuario_id, publicacion_id) do nothing
       returning publicacion_id`,
      [actor.id, publicacionId],
    );
    if (!resultado.rows[0]) {
      const existe = await cliente.query("select 1 from ruta.favoritos where usuario_id = $1 and publicacion_id = $2", [actor.id, publicacionId]);
      if (!existe.rows[0]) throw new ErrorHttp(404, "No encontramos esa publicación.", "no_encontrado");
    }
    return json({ favorito: true });
  }, { accion: "favorito.poner", ...LIMITE_FAVORITOS });
}

export async function quitarFavorito(peticion: Request, env: Env, id: string): Promise<Response> {
  const publicacionId = uuidDe(id);
  return conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    const actor = usuarioDe({ cliente, usuario });
    await cliente.query("delete from ruta.favoritos where usuario_id = $1 and publicacion_id = $2", [actor.id, publicacionId]);
    return json({ favorito: false });
  }, { accion: "favorito.quitar", ...LIMITE_FAVORITOS });
}

export async function listarFavoritos(peticion: Request, env: Env): Promise<Response> {
  return conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    usuarioDe({ cliente, usuario });
    const publicaciones = await cargarPublicaciones(
      cliente,
      "exists (select 1 from ruta.favoritos fav where fav.publicacion_id = p.id and fav.usuario_id = nullif(current_setting('app.usuario_id', true), '')::uuid)",
      [],
    );
    return json({ publicaciones: publicaciones.map(publicacionDto) });
  });
}

export async function crearHistoria(peticion: Request, env: Env): Promise<Response> {
  const datos = validarHistoria({
    publicacionId: new URL(peticion.url).searchParams.get("publicacionId") ?? peticion.headers.get("x-publicacion-id"),
  });
  const clave = nuevaClaveArchivo("historias");
  return conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    const actor = usuarioDe({ cliente, usuario });
    if (datos.publicacionId) {
      const publicacion = await cliente.query<{ id: string }>(
        "select id from ruta.publicaciones where id = $1 and vendedor_id = $2",
        [datos.publicacionId, actor.id],
      );
      if (!publicacion.rows[0]) throw new ErrorHttp(404, "No encontramos esa publicación.", "no_encontrado");
    }
    try {
      await cliente.query("select ruta.bloquear_carga_archivo($1, $2)", [clave, "historias"]);
      const imagen = await guardarImagen(env, clave, peticion, OPCIONES_FOTO_SOCIAL);
      const resultado = await cliente.query<{ id: string; creado_en: Date; expira_en: Date }>(
        `insert into ruta.historias (usuario_id, publicacion_id, clave_r2, mime, bytes, ancho, alto)
         values ($1,$2,$3,$4,$5,$6,$7)
         returning id, creado_en, expira_en`,
        [actor.id, datos.publicacionId, clave, imagen.mime, imagen.bytes, imagen.ancho, imagen.alto],
      );
      await cliente.query("select ruta.confirmar_carga_archivo($1)", [clave]);
      const historia = resultado.rows[0];
      return json({ historia: {
        id: historia.id,
        publicacionId: datos.publicacionId,
        creadoEn: historia.creado_en,
        expiraEn: historia.expira_en,
        imagenUrl: `/api/social/historias/${historia.id}/imagen`,
      } }, 201);
    } catch (error) {
      try {
        await eliminarArchivo(env, clave);
      } catch (errorLimpieza) {
        console.error(JSON.stringify({ nivel: "error", evento: "social.archivo.no_eliminado", limpieza: errorLimpieza instanceof Error ? errorLimpieza.message : "desconocido" }));
      }
      throw error;
    }
  }, { accion: "historia.crear", ...LIMITE_HISTORIAS }, async (cliente, usuario) => {
    if (datos.publicacionId) {
      const publicacion = await cliente.query<{ id: string }>(
        "select id from ruta.publicaciones where id = $1 and vendedor_id = $2",
        [datos.publicacionId, usuario.id],
      );
      if (!publicacion.rows[0]) throw new ErrorHttp(404, "No encontramos esa publicación.", "no_encontrado");
    }
    await cliente.query("select ruta.registrar_carga_archivo($1, $2)", [clave, "historias"]);
  });
}

export async function servirImagenHistoria(peticion: Request, env: Env, id: string): Promise<Response> {
  const historiaId = uuidDe(id);
  return conContexto(peticion, env, false, async ({ cliente }) => {
    const fila = await cliente.query<{ clave_r2: string; mime: string }>(
      "select clave_r2, mime from ruta.historias where id = $1 and expira_en > now()",
      [historiaId],
    );
    if (!fila.rows[0]) throw new ErrorHttp(404, "Esa historia ya no está disponible.", "no_encontrado");
    const objeto = await bucketDe(env).get(fila.rows[0].clave_r2);
    if (!objeto) throw new ErrorHttp(404, "Esa historia ya no está disponible.", "no_encontrado");
    return respuestaPublicaCaduca(objeto, fila.rows[0].mime);
  });
}

async function resolverArchivosR2(cliente: Client, env: Env, archivos: readonly ArchivoPendiente[]): Promise<void> {
  for (const archivo of archivos) {
    try {
      await eliminarArchivo(env, archivo.clave_r2);
      await cliente.query("select ruta.terminar_conciliacion_archivo($1, true)", [archivo.archivo_id]);
    } catch (error) {
      const mensaje = (error instanceof Error ? error.message : "No pudimos borrar el archivo.").slice(0, 500);
      console.error(JSON.stringify({ nivel: "error", evento: "social.archivo.no_eliminado", error: mensaje }));
      try {
        await cliente.query("select ruta.terminar_conciliacion_archivo($1, false, $2)", [archivo.archivo_id, mensaje]);
      } catch (errorOutbox) {
        console.error(JSON.stringify({
          nivel: "error",
          evento: "social.archivo.outbox_no_actualizado",
          error: errorOutbox instanceof Error ? errorOutbox.message : "desconocido",
        }));
      }
    }
  }
}

async function reclamarArchivosR2(cliente: Client, consulta: string, valores: unknown[]): Promise<ArchivoPendiente[]> {
  await cliente.query("begin");
  try {
    const resultado = await cliente.query<ArchivoPendiente>(consulta, valores);
    await cliente.query("commit");
    return resultado.rows;
  } catch (error) {
    await revertir(cliente);
    throw error;
  }
}

/** Job programable: expira historias y reintenta todas las compensaciones R2. */
export async function limpiarArchivosSociales(env: Env): Promise<void> {
  const cliente = clienteDe(env);
  try {
    await cliente.connect();
    const historias = await reclamarArchivosR2(
      cliente,
      "select archivo_id, clave_r2 from ruta.limpiar_historias_vencidas($1)",
      [MAX_LIMPIEZA_ARCHIVOS],
    );
    await resolverArchivosR2(cliente, env, historias);
    const pendientes = await reclamarArchivosR2(
      cliente,
      "select archivo_id, clave_r2 from ruta.conciliar_archivos($1)",
      [MAX_LIMPIEZA_ARCHIVOS],
    );
    await resolverArchivosR2(cliente, env, pendientes);
  } finally {
    await cliente.end();
  }
}

async function resumenCuenta(peticion: Request, env: Env): Promise<Response> {
  return conContexto(peticion, env, true, async ({ cliente, usuario }) => {
    if (!usuario) throw new ErrorHttp(401, "Inicia sesión para continuar.", "sesion");
    const publicaciones = await cliente.query<{ cantidad: string }>("select count(*)::text as cantidad from ruta.publicaciones where vendedor_id = $1", [usuario.id]);
    const guardados = await cliente.query<{ cantidad: string }>("select count(*)::text as cantidad from ruta.favoritos where usuario_id = $1", [usuario.id]);
    return json({ publicaciones: Number(publicaciones.rows[0].cantidad), guardados: Number(guardados.rows[0].cantidad) });
  });
}

function metodoNoPermitido(permitidos: string): Response {
  return json({ error: "Método no permitido.", codigo: "metodo" }, 405, { allow: permitidos });
}

/** Devuelve null cuando la ruta no pertenece a social. */
export async function manejarSocial(peticion: Request, env: Env): Promise<Response | null> {
  const ruta = new URL(peticion.url).pathname;
  if (ruta === "/api/social/cuenta") return peticion.method === "GET" ? resumenCuenta(peticion, env) : metodoNoPermitido("GET");
  if (ruta === "/api/social/feed") return peticion.method === "GET" ? feedSocial(peticion, env) : metodoNoPermitido("GET");
  if (ruta === "/api/social/publicaciones") return peticion.method === "POST" ? crearPublicacion(peticion, env) : metodoNoPermitido("POST");
  if (ruta === "/api/social/favoritos") return peticion.method === "GET" ? listarFavoritos(peticion, env) : metodoNoPermitido("GET");
  if (ruta === "/api/social/historias") return peticion.method === "POST" ? crearHistoria(peticion, env) : metodoNoPermitido("POST");

  let coincidencia = ruta.match(/^\/api\/social\/publicaciones\/([^/]+)\/fotos\/([^/]+)$/);
  if (coincidencia) return peticion.method === "DELETE" ? eliminarFotoPublicacion(peticion, env, coincidencia[1], coincidencia[2]) : metodoNoPermitido("DELETE");
  coincidencia = ruta.match(/^\/api\/social\/publicaciones\/([^/]+)\/fotos$/);
  if (coincidencia) return peticion.method === "POST" ? subirFotoPublicacion(peticion, env, coincidencia[1]) : metodoNoPermitido("POST");
  coincidencia = ruta.match(/^\/api\/social\/publicaciones\/([^/]+)\/favorito$/);
  if (coincidencia) {
    if (peticion.method === "PUT") return ponerFavorito(peticion, env, coincidencia[1]);
    if (peticion.method === "DELETE") return quitarFavorito(peticion, env, coincidencia[1]);
    return metodoNoPermitido("PUT, DELETE");
  }
  coincidencia = ruta.match(/^\/api\/social\/publicaciones\/([^/]+)$/);
  if (coincidencia) {
    if (peticion.method === "GET") return detallePublicacion(peticion, env, coincidencia[1]);
    if (peticion.method === "PATCH") return editarPublicacion(peticion, env, coincidencia[1]);
    return metodoNoPermitido("GET, PATCH");
  }
  coincidencia = ruta.match(/^\/api\/social\/fotos\/([^/]+)$/);
  if (coincidencia) return peticion.method === "GET" ? servirFotoPublicacion(peticion, env, coincidencia[1]) : metodoNoPermitido("GET");
  coincidencia = ruta.match(/^\/api\/social\/historias\/([^/]+)\/imagen$/);
  if (coincidencia) return peticion.method === "GET" ? servirImagenHistoria(peticion, env, coincidencia[1]) : metodoNoPermitido("GET");
  return null;
}
