import { useCallback, useEffect, useRef, useState } from "react";
import type { Foto, Historia, Vehiculo } from "../tipos";
import { iniciales } from "./auth";

export interface PerfilSocial {
  id: string;
  nombre: string;
  usuario: string;
  ciudad: string;
  rol: string;
  creadoEn: string;
  verificado: boolean;
}

export interface FotoSocial {
  id: string;
  url: string;
  mime: string;
  bytes: number;
  ancho: number;
  alto: number;
  orden: number;
}

export interface PublicacionSocial {
  id: string;
  vendedorId: string;
  vendedor: PerfilSocial;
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
  creadoEn: string;
  actualizadoEn: string;
  favorito: boolean;
  fotos: FotoSocial[];
}

export interface HistoriaSocial {
  id: string;
  publicacionId: string | null;
  usuario: PerfilSocial;
  creadoEn: string;
  expiraEn: string;
  imagenUrl: string;
}

export interface HistoriaCreadaSocial {
  id: string;
  publicacionId: string | null;
  creadoEn: string;
  expiraEn: string;
  imagenUrl: string;
}

export interface EntradaPublicacionSocial {
  marca: string;
  modelo: string;
  anio: number;
  precio: number;
  precioAnterior: number | null;
  kilometraje: number;
  transmision: "manual" | "automatica";
  combustible: "gasolina" | "diesel" | "electrico" | "hibrido";
  tipo: PublicacionSocial["tipo"];
  condicion: "nuevo" | "usado";
  ubicacion: string;
  descripcion: string;
  estado: "activa";
}

export interface FiltrosFeedSocial {
  q: string;
  marca: string;
  ciudad: string;
  precioMax: number | null;
  desde: string;
}

export interface VehiculoSocial extends Vehiculo {
  origenSocial: "servidor";
  favorito: boolean;
  vendedorId: string;
  estado: PublicacionSocial["estado"];
  ubicacionSocial: string;
  tipoSocial: PublicacionSocial["tipo"];
  combustibleSocial: PublicacionSocial["combustible"];
  condicionSocial: PublicacionSocial["condicion"];
  actualizadoEn: string;
}

export interface HistoriaVisualSocial extends Historia {
  origenSocial: "servidor";
  usuario: PerfilSocial;
  publicacionId: string | null;
}

export class ErrorSocial extends Error {
  constructor(
    mensaje: string,
    readonly estado: number,
    readonly codigo?: string,
    readonly detalle?: { publicacionId: string },
  ) {
    super(mensaje);
    this.name = "ErrorSocial";
  }
}

export const MAX_FOTOS_PUBLICACION = 12;
export const MAX_FOTO_BYTES = 5 * 1024 * 1024;
const MIMES_FOTO = new Set(["image/jpeg", "image/png", "image/webp"]);

function objetoDe(valor: unknown): Record<string, unknown> {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    throw new ErrorSocial("La API devolvió una respuesta incompleta.", 502, "respuesta");
  }
  return valor as Record<string, unknown>;
}

function textoDe(objeto: Record<string, unknown>, clave: string): string {
  const valor = objeto[clave];
  if (typeof valor !== "string" || valor.trim() === "") {
    throw new ErrorSocial("La API devolvió una respuesta incompleta.", 502, "respuesta");
  }
  return valor;
}

function numeroDe(objeto: Record<string, unknown>, clave: string): number {
  const valor = objeto[clave];
  if (typeof valor !== "number" || !Number.isFinite(valor)) {
    throw new ErrorSocial("La API devolvió una respuesta incompleta.", 502, "respuesta");
  }
  return valor;
}

function booleanoDe(objeto: Record<string, unknown>, clave: string): boolean {
  const valor = objeto[clave];
  if (typeof valor !== "boolean") {
    throw new ErrorSocial("La API devolvió una respuesta incompleta.", 502, "respuesta");
  }
  return valor;
}

function fechaDe(objeto: Record<string, unknown>, clave: string): string {
  const valor = textoDe(objeto, clave);
  if (Number.isNaN(Date.parse(valor))) {
    throw new ErrorSocial("La API devolvió una fecha inválida.", 502, "respuesta");
  }
  return valor;
}

function enumDe<T extends string>(objeto: Record<string, unknown>, clave: string, permitidos: readonly T[]): T {
  const valor = textoDe(objeto, clave);
  const encontrado = permitidos.find((opcion) => opcion === valor);
  if (!encontrado) throw new ErrorSocial("La API devolvió un valor no reconocido.", 502, "respuesta");
  return encontrado;
}

function listaDe(objeto: Record<string, unknown>, clave: string): unknown[] {
  const valor = objeto[clave];
  if (!Array.isArray(valor)) throw new ErrorSocial("La API devolvió una respuesta incompleta.", 502, "respuesta");
  return valor;
}

function perfilDe(valor: unknown): PerfilSocial {
  const perfil = objetoDe(valor);
  return {
    id: textoDe(perfil, "id"),
    nombre: textoDe(perfil, "nombre"),
    usuario: textoDe(perfil, "usuario"),
    ciudad: textoDe(perfil, "ciudad"),
    rol: textoDe(perfil, "rol"),
    creadoEn: fechaDe(perfil, "creadoEn"),
    verificado: booleanoDe(perfil, "verificado"),
  };
}

function fotoDe(valor: unknown): FotoSocial {
  const foto = objetoDe(valor);
  return {
    id: textoDe(foto, "id"),
    url: textoDe(foto, "url"),
    mime: textoDe(foto, "mime"),
    bytes: numeroDe(foto, "bytes"),
    ancho: numeroDe(foto, "ancho"),
    alto: numeroDe(foto, "alto"),
    orden: numeroDe(foto, "orden"),
  };
}

function publicacionDe(valor: unknown): PublicacionSocial {
  const publicacion = objetoDe(valor);
  const anterior = publicacion.precioAnterior;
  if (anterior !== null && typeof anterior !== "number") {
    throw new ErrorSocial("La API devolvió una respuesta incompleta.", 502, "respuesta");
  }
  return {
    id: textoDe(publicacion, "id"),
    vendedorId: textoDe(publicacion, "vendedorId"),
    vendedor: perfilDe(publicacion.vendedor),
    marca: textoDe(publicacion, "marca"),
    modelo: textoDe(publicacion, "modelo"),
    anio: numeroDe(publicacion, "anio"),
    precio: numeroDe(publicacion, "precio"),
    precioAnterior: anterior,
    kilometraje: numeroDe(publicacion, "kilometraje"),
    transmision: enumDe(publicacion, "transmision", ["manual", "automatica"]),
    combustible: enumDe(publicacion, "combustible", ["gasolina", "diesel", "electrico", "hibrido"]),
    tipo: enumDe(publicacion, "tipo", ["sedan", "suv", "pickup", "hatchback", "coupe", "van", "furgon", "moto"]),
    condicion: enumDe(publicacion, "condicion", ["nuevo", "usado"]),
    ubicacion: textoDe(publicacion, "ubicacion"),
    descripcion: textoDe(publicacion, "descripcion"),
    estado: enumDe(publicacion, "estado", ["activa", "pausada", "vendida"]),
    creadoEn: fechaDe(publicacion, "creadoEn"),
    actualizadoEn: fechaDe(publicacion, "actualizadoEn"),
    favorito: booleanoDe(publicacion, "favorito"),
    fotos: listaDe(publicacion, "fotos").map(fotoDe),
  };
}

function historiaDe(valor: unknown): HistoriaSocial {
  const historia = objetoDe(valor);
  const publicacionId = historia.publicacionId;
  if (publicacionId !== null && typeof publicacionId !== "string") {
    throw new ErrorSocial("La API devolvió una respuesta incompleta.", 502, "respuesta");
  }
  return {
    id: textoDe(historia, "id"),
    publicacionId,
    usuario: perfilDe(historia.usuario),
    creadoEn: fechaDe(historia, "creadoEn"),
    expiraEn: fechaDe(historia, "expiraEn"),
    imagenUrl: textoDe(historia, "imagenUrl"),
  };
}

async function pedirSocial(ruta: string, opciones: RequestInit = {}): Promise<unknown> {
  let respuesta: Response;
  try {
    respuesta = await fetch(ruta, {
      credentials: "same-origin",
      cache: "no-store",
      ...opciones,
      headers: {
        ...(typeof opciones.body === "string" ? { "content-type": "application/json" } : {}),
        ...opciones.headers,
      },
    });
  } catch (error) {
    if (opciones.signal?.aborted) throw error;
    throw new ErrorSocial("No pudimos conectar con Car Market. Revisa tu conexión e inténtalo de nuevo.", 0, "red");
  }

  let datos: unknown;
  try {
    datos = await respuesta.json() as unknown;
  } catch {
    throw new ErrorSocial("Car Market respondió de forma inesperada. Inténtalo de nuevo.", respuesta.status, "respuesta");
  }

  if (!respuesta.ok) {
    const error = objetoDe(datos);
    throw new ErrorSocial(
      typeof error.error === "string" ? error.error : "No pudimos completar la operación. Inténtalo de nuevo.",
      respuesta.status,
      typeof error.codigo === "string" ? error.codigo : undefined,
    );
  }
  return datos;
}

function publicacionEnvoltorio(datos: unknown): PublicacionSocial {
  return publicacionDe(objetoDe(datos).publicacion);
}

export async function obtenerFeedSocial(filtros: FiltrosFeedSocial, señal?: AbortSignal): Promise<{ publicaciones: PublicacionSocial[]; historias: HistoriaSocial[] }> {
  const parametros = new URLSearchParams();
  if (filtros.q.trim()) parametros.set("q", filtros.q.trim());
  if (filtros.marca) parametros.set("marca", filtros.marca);
  if (filtros.ciudad) parametros.set("ciudad", filtros.ciudad);
  if (filtros.precioMax !== null && Number.isFinite(filtros.precioMax) && filtros.precioMax > 0) parametros.set("precioMax", String(filtros.precioMax));
  if (filtros.desde) parametros.set("desde", filtros.desde);
  const consulta = parametros.toString();
  const datos = objetoDe(await pedirSocial(`/api/social/feed${consulta ? `?${consulta}` : ""}`, { signal: señal }));
  return {
    publicaciones: listaDe(datos, "publicaciones").map(publicacionDe),
    historias: listaDe(datos, "historias").map(historiaDe),
  };
}

export async function obtenerPublicacionSocial(id: string, señal?: AbortSignal): Promise<PublicacionSocial> {
  return publicacionEnvoltorio(await pedirSocial(`/api/social/publicaciones/${encodeURIComponent(id)}`, { signal: señal }));
}

export async function crearPublicacionSocial(entrada: EntradaPublicacionSocial): Promise<PublicacionSocial> {
  return publicacionEnvoltorio(await pedirSocial("/api/social/publicaciones", {
    method: "POST",
    body: JSON.stringify(entrada),
  }));
}

export async function subirFotoSocial(publicacionId: string, archivo: File): Promise<FotoSocial> {
  const datos = objetoDe(await pedirSocial(`/api/social/publicaciones/${encodeURIComponent(publicacionId)}/fotos`, {
    method: "POST",
    body: archivo,
  }));
  return fotoDe(datos.foto);
}

export async function pausarPublicacionSocial(publicacionId: string): Promise<void> {
  await pedirSocial(`/api/social/publicaciones/${encodeURIComponent(publicacionId)}`, {
    method: "PATCH",
    body: JSON.stringify({ estado: "pausada" }),
  });
}

export async function cambiarFavoritoSocial(publicacionId: string, favorito: boolean): Promise<boolean> {
  const datos = objetoDe(await pedirSocial(`/api/social/publicaciones/${encodeURIComponent(publicacionId)}/favorito`, {
    method: favorito ? "PUT" : "DELETE",
  }));
  return booleanoDe(datos, "favorito");
}

export async function listarFavoritosSociales(señal?: AbortSignal): Promise<PublicacionSocial[]> {
  const datos = objetoDe(await pedirSocial("/api/social/favoritos", { signal: señal }));
  return listaDe(datos, "publicaciones").map(publicacionDe);
}

export async function crearHistoriaSocial(archivo: File, publicacionId?: string | null): Promise<HistoriaCreadaSocial> {
  validarArchivosSociales([archivo]);
  const parametros = new URLSearchParams();
  if (publicacionId) parametros.set("publicacionId", publicacionId);
  const consulta = parametros.toString();
  const datos = objetoDe(await pedirSocial(`/api/social/historias${consulta ? `?${consulta}` : ""}`, {
    method: "POST",
    body: archivo,
  }));
  const historia = objetoDe(datos.historia);
  const vinculo = historia.publicacionId;
  if (vinculo !== null && typeof vinculo !== "string") {
    throw new ErrorSocial("La API devolvió una respuesta incompleta.", 502, "respuesta");
  }
  return {
    id: textoDe(historia, "id"),
    publicacionId: vinculo,
    creadoEn: fechaDe(historia, "creadoEn"),
    expiraEn: fechaDe(historia, "expiraEn"),
    imagenUrl: textoDe(historia, "imagenUrl"),
  };
}

export function validarArchivosSociales(archivos: readonly File[]): void {
  if (archivos.length < 1 || archivos.length > MAX_FOTOS_PUBLICACION) {
    throw new ErrorSocial(`Agrega entre 1 y ${MAX_FOTOS_PUBLICACION} fotos.`, 400, "fotos");
  }
  for (const archivo of archivos) {
    if (!MIMES_FOTO.has(archivo.type)) {
      throw new ErrorSocial("Usa fotos JPG, PNG o WebP.", 415, "formato");
    }
    if (archivo.size < 1 || archivo.size > MAX_FOTO_BYTES) {
      throw new ErrorSocial("Cada foto debe pesar entre 1 byte y 5 MB.", 413, "tamano");
    }
  }
}

export async function crearPublicacionCompleta(
  entrada: EntradaPublicacionSocial,
  archivos: readonly File[],
  alProgresar?: (subidas: number, total: number) => void,
): Promise<VehiculoSocial> {
  validarArchivosSociales(archivos);
  const creada = await crearPublicacionSocial(entrada);
  const fotos = [...creada.fotos];
  try {
    for (const [indice, archivo] of archivos.entries()) {
      fotos.push(await subirFotoSocial(creada.id, archivo));
      alProgresar?.(indice + 1, archivos.length);
    }
  } catch (error) {
    const fallo = error instanceof ErrorSocial
      ? error
      : new ErrorSocial("No pudimos subir las fotos.", 0, "fotos");
    try {
      await pausarPublicacionSocial(creada.id);
    } catch {
      throw new ErrorSocial(
        `La publicación ${creada.id} quedó creada, pero no pudimos completar las fotos ni pausarla. No la agregamos a tu selección.`,
        fallo.estado,
        "publicacion_parcial",
        { publicacionId: creada.id },
      );
    }
    throw new ErrorSocial(
      "No pudimos subir todas las fotos. Pausamos la publicación para que no aparezca en el feed. Corrige las imágenes y crea otra cuando quieras.",
      fallo.estado,
      "fotos",
    );
  }
  return adaptarPublicacionSocial({ ...creada, fotos });
}

const TIPOS_VISUALES: Record<PublicacionSocial["tipo"], string> = {
  sedan: "Sedán",
  suv: "SUV",
  pickup: "Pickup",
  hatchback: "Hatchback",
  coupe: "Coupé",
  van: "Van",
  furgon: "Furgón",
  moto: "Moto",
};

const COMBUSTIBLES_VISUALES: Record<PublicacionSocial["combustible"], string> = {
  gasolina: "Gasolina",
  diesel: "Diésel",
  electrico: "Eléctrico",
  hibrido: "Híbrido",
};

function fotoVisual(foto: FotoSocial, indice: number, publicacion: PublicacionSocial): Foto {
  return {
    src: foto.url,
    srcSet: foto.url,
    alt: `Foto ${indice + 1} de ${publicacion.marca} ${publicacion.modelo}`,
  };
}

export function adaptarPublicacionSocial(publicacion: PublicacionSocial): VehiculoSocial {
  const ubicacion = publicacion.ubicacion.trim();
  const tipoLegado = publicacion.tipo === "suv" || publicacion.tipo === "pickup" || publicacion.tipo === "hatchback"
    ? publicacion.tipo === "suv" ? "SUV" : publicacion.tipo === "pickup" ? "Pickup" : "Hatchback"
    : "Sedán";
  const combustibleLegado = publicacion.combustible === "diesel" ? "Diésel" : publicacion.combustible === "hibrido" ? "Híbrido" : "Gasolina";
  const transmisionLegacy = publicacion.transmision === "manual" ? "Manual" : "Automática";
  const creadoEn = new Date(publicacion.vendedor.creadoEn);
  const miembroDesde = new Intl.DateTimeFormat("es-VE", { month: "long", year: "numeric", timeZone: "America/Caracas" }).format(creadoEn);

  return {
    id: publicacion.id,
    marca: publicacion.marca,
    modelo: publicacion.modelo,
    anio: publicacion.anio,
    precio: publicacion.precio,
    ...(publicacion.precioAnterior === null ? {} : { precioAnterior: publicacion.precioAnterior }),
    kilometraje: publicacion.kilometraje,
    ciudad: ubicacion.toLocaleLowerCase("es-VE") === "san francisco" ? "San Francisco" : "Maracaibo",
    sector: ubicacion,
    tipo: tipoLegado,
    combustible: combustibleLegado,
    transmision: transmisionLegacy,
    condicion: publicacion.condicion === "nuevo" ? "Excelente" : "Muy buena",
    color: "No indicado",
    vendedor: {
      id: publicacion.vendedor.id,
      nombre: publicacion.vendedor.nombre,
      usuario: publicacion.vendedor.usuario,
      tipo: publicacion.vendedor.rol === "concesionario" ? "Concesionario" : "Particular",
      verificado: publicacion.vendedor.verificado,
      iniciales: iniciales(publicacion.vendedor.nombre),
      miembroDesde,
    },
    fotos: publicacion.fotos.map((foto, indice) => fotoVisual(foto, indice, publicacion)),
    descripcion: publicacion.descripcion,
    caracteristicas: [],
    publicadoEn: publicacion.creadoEn,
    origenSocial: "servidor",
    favorito: publicacion.favorito,
    vendedorId: publicacion.vendedorId,
    estado: publicacion.estado,
    ubicacionSocial: ubicacion,
    tipoSocial: publicacion.tipo,
    combustibleSocial: publicacion.combustible,
    condicionSocial: publicacion.condicion,
    actualizadoEn: publicacion.actualizadoEn,
    esNuevo: publicacion.condicion === "nuevo",
  };
}

export function adaptarHistoriaSocial(historia: HistoriaSocial): HistoriaVisualSocial {
  return {
    id: historia.id,
    vendedorId: historia.usuario.id,
    vehiculoId: historia.publicacionId ?? undefined,
    miniatura: {
      src: historia.imagenUrl,
      srcSet: historia.imagenUrl,
      alt: `Historia de ${historia.usuario.nombre}`,
    },
    publicadoEn: historia.creadoEn,
    expiraEn: historia.expiraEn,
    origenSocial: "servidor",
    usuario: historia.usuario,
    publicacionId: historia.publicacionId,
  };
}

export function esVehiculoSocial(vehiculo: Vehiculo): vehiculo is VehiculoSocial {
  return (vehiculo as Vehiculo & { origenSocial?: unknown }).origenSocial === "servidor";
}

export function esHistoriaSocial(historia: Historia): historia is HistoriaVisualSocial {
  return (historia as Historia & { origenSocial?: unknown }).origenSocial === "servidor";
}

export function etiquetaOrigen(vehiculo: Vehiculo): string {
  if (esVehiculoSocial(vehiculo)) return "Publicación";
  return vehiculo.origen === "dispositivo" ? "Sólo en este dispositivo" : "Demostración";
}

export function ubicacionDe(vehiculo: Vehiculo): string {
  return esVehiculoSocial(vehiculo) ? vehiculo.ubicacionSocial : `${vehiculo.ciudad}, sector ${vehiculo.sector}`;
}

export function tipoDe(vehiculo: Vehiculo): string {
  return esVehiculoSocial(vehiculo) ? TIPOS_VISUALES[vehiculo.tipoSocial] : vehiculo.tipo;
}

export function combustibleDe(vehiculo: Vehiculo): string {
  return esVehiculoSocial(vehiculo) ? COMBUSTIBLES_VISUALES[vehiculo.combustibleSocial] : vehiculo.combustible;
}

export function transmisionDe(vehiculo: Vehiculo): string {
  return vehiculo.transmision;
}

export function condicionDe(vehiculo: Vehiculo): string {
  return esVehiculoSocial(vehiculo) ? vehiculo.condicionSocial === "nuevo" ? "Nuevo" : "Usado" : vehiculo.condicion;
}

export function useFeedSocial(filtros: FiltrosFeedSocial) {
  const [estado, setEstado] = useState<{ publicaciones: VehiculoSocial[]; historias: HistoriaVisualSocial[]; cargando: boolean; error: ErrorSocial | null }>({
    publicaciones: [],
    historias: [],
    cargando: true,
    error: null,
  });
  const [intento, setIntento] = useState(0);
  const { q, marca, ciudad, precioMax, desde } = filtros;

  useEffect(() => {
    const controlador = new AbortController();
    setEstado((actual) => ({ ...actual, cargando: true, error: null }));
    obtenerFeedSocial({ q, marca, ciudad, precioMax, desde }, controlador.signal)
      .then((datos) => {
        if (controlador.signal.aborted) return;
        setEstado({
          publicaciones: datos.publicaciones.map(adaptarPublicacionSocial),
          historias: datos.historias.map(adaptarHistoriaSocial),
          cargando: false,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (controlador.signal.aborted) return;
        setEstado((actual) => ({
          ...actual,
          cargando: false,
          error: error instanceof ErrorSocial ? error : new ErrorSocial("No pudimos cargar las publicaciones.", 0),
        }));
      });
    return () => controlador.abort();
  }, [q, marca, ciudad, precioMax, desde, intento]);

  return { ...estado, reintentar: useCallback(() => setIntento((actual) => actual + 1), []) };
}

export function useDetalleSocial(id: string | null) {
  const [estado, setEstado] = useState<{ publicacion: VehiculoSocial | null; cargando: boolean; error: ErrorSocial | null }>({
    publicacion: null,
    cargando: Boolean(id),
    error: null,
  });
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    if (!id) {
      setEstado({ publicacion: null, cargando: false, error: null });
      return;
    }
    const controlador = new AbortController();
    setEstado((actual) => ({ ...actual, cargando: true, error: null }));
    obtenerPublicacionSocial(id, controlador.signal)
      .then((publicacion) => {
        if (controlador.signal.aborted) return;
        setEstado({ publicacion: adaptarPublicacionSocial(publicacion), cargando: false, error: null });
      })
      .catch((error: unknown) => {
        if (controlador.signal.aborted) return;
        setEstado((actual) => ({
          ...actual,
          cargando: false,
          error: error instanceof ErrorSocial ? error : new ErrorSocial("No pudimos cargar la publicación.", 0),
        }));
      });
    return () => controlador.abort();
  }, [id, intento]);

  return { ...estado, reintentar: useCallback(() => setIntento((actual) => actual + 1), []) };
}

export function useGuardadosSociales() {
  const [estado, setEstado] = useState<{ publicaciones: VehiculoSocial[]; cargando: boolean; error: ErrorSocial | null }>({
    publicaciones: [],
    cargando: true,
    error: null,
  });
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    const controlador = new AbortController();
    setEstado((actual) => ({ ...actual, cargando: true, error: null }));
    listarFavoritosSociales(controlador.signal)
      .then((publicaciones) => {
        if (controlador.signal.aborted) return;
        setEstado({ publicaciones: publicaciones.map(adaptarPublicacionSocial), cargando: false, error: null });
      })
      .catch((error: unknown) => {
        if (controlador.signal.aborted) return;
        setEstado((actual) => ({
          ...actual,
          cargando: false,
          error: error instanceof ErrorSocial ? error : new ErrorSocial("No pudimos cargar tus guardados.", 0),
        }));
      });
    return () => controlador.abort();
  }, [intento]);

  return { ...estado, reintentar: useCallback(() => setIntento((actual) => actual + 1), []) };
}

export function useFavoritosSociales(vehiculos: Vehiculo[], favoritos: Set<string>, onFavorito: (id: string) => void) {
  const [estados, setEstados] = useState<Record<string, boolean>>({});
  const [pendientes, setPendientes] = useState<Set<string>>(() => new Set());
  const pendientesRef = useRef(new Set<string>());
  const [error, setError] = useState("");

  const sincronizar = useCallback((publicaciones: readonly Vehiculo[]) => {
    setEstados((actual) => {
      const siguiente = { ...actual };
      for (const publicacion of publicaciones) {
        if (esVehiculoSocial(publicacion)) siguiente[publicacion.id] = publicacion.favorito;
      }
      return siguiente;
    });
  }, []);

  const favoritoDe = useCallback((id: string): boolean => {
    if (Object.prototype.hasOwnProperty.call(estados, id)) return estados[id];
    const vehiculo = vehiculos.find((item) => item.id === id);
    if (vehiculo && esVehiculoSocial(vehiculo)) return vehiculo.favorito;
    return favoritos.has(id);
  }, [estados, vehiculos, favoritos]);

  const alternar = useCallback(async (id: string) => {
    const vehiculo = vehiculos.find((item) => item.id === id);
    if (!vehiculo || !esVehiculoSocial(vehiculo)) {
      onFavorito(id);
      return;
    }
    if (pendientesRef.current.has(id)) return;
    const siguiente = !favoritoDe(id);
    pendientesRef.current.add(id);
    setPendientes(new Set(pendientesRef.current));
    setError("");
    try {
      const favoritoConfirmado = await cambiarFavoritoSocial(id, siguiente);
      setEstados((actual) => ({ ...actual, [id]: favoritoConfirmado }));
      if (favoritos.has(id) !== favoritoConfirmado) onFavorito(id);
    } catch (fallo) {
      setError(fallo instanceof ErrorSocial ? fallo.message : "No pudimos cambiar tu favorito. Inténtalo de nuevo.");
    } finally {
      pendientesRef.current.delete(id);
      setPendientes(new Set(pendientesRef.current));
    }
  }, [favoritoDe, favoritos, onFavorito, vehiculos]);

  return {
    favoritoDe,
    alternar,
    sincronizar,
    pendientes,
    error,
    limpiarError: useCallback(() => setError(""), []),
  };
}
