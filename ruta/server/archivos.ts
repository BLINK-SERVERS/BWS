import { ErrorHttp } from "./http";

export const MAX_FOTO_BYTES = 5 * 1024 * 1024;
export const MAX_KYC_BYTES = 5 * 1024 * 1024;
export const MAX_DIMENSION_IMAGEN = 12_000;
export const MAX_PIXELES_IMAGEN = 40_000_000;

export type TipoImagen = "jpeg" | "png" | "webp";
export const FORMATOS_SOCIALES: readonly TipoImagen[] = ["jpeg", "png", "webp"];

const MIMES: Record<TipoImagen, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export interface ImagenValidada {
  datos: Uint8Array;
  mime: string;
  ancho: number;
  alto: number;
  bytes: number;
}

export interface OpcionesImagen {
  formatos?: readonly TipoImagen[];
  maxBytes?: number;
  minAncho?: number;
  minAlto?: number;
  maxAncho?: number;
  maxAlto?: number;
  maxPixeles?: number;
  normalizarJpeg?: boolean;
  quitarMetadata?: boolean;
}

interface RangoBinario {
  inicio: number;
  fin: number;
}

interface SegmentoJpeg {
  inicio: number;
  fin: number;
  marcador: number;
}

interface JpegAnalizado {
  ancho: number;
  alto: number;
  segmentos: SegmentoJpeg[];
}

function esR2Bucket(valor: unknown): valor is R2Bucket {
  if (typeof valor !== "object" || valor === null) return false;
  return "get" in valor && typeof valor.get === "function"
    && "put" in valor && typeof valor.put === "function"
    && "delete" in valor && typeof valor.delete === "function";
}

export function bucketDe(entorno: Env): R2Bucket {
  if (!("ARCHIVOS" in entorno) || !esR2Bucket(entorno.ARCHIVOS)) {
    throw new ErrorHttp(503, "El almacenamiento de archivos no está disponible.", "archivos_no_configurados");
  }
  return entorno.ARCHIVOS;
}

export function nuevaClaveArchivo(uso: "publicaciones" | "historias" | "chat" | "kyc"): string {
  return `${uso}/${crypto.randomUUID()}`;
}

export async function leerCuerpoLimitado(flujo: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new ErrorHttp(500, "El límite de archivo no es válido.", "configuracion");
  }
  const lector = flujo.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await lector.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await lector.cancel();
        } catch {
          // El cuerpo ya se rechazó; cancelar es solo una limpieza best-effort.
        }
        throw new ErrorHttp(413, "El archivo supera el tamaño permitido.", "tamano");
      }
      trozos.push(value);
    }
  } finally {
    lector.releaseLock();
  }

  const salida = new Uint8Array(total);
  let desplazamiento = 0;
  for (const trozo of trozos) {
    salida.set(trozo, desplazamiento);
    desplazamiento += trozo.byteLength;
  }
  return salida;
}

function validarDimensiones(ancho: number, alto: number, opciones: OpcionesImagen): void {
  const minAncho = opciones.minAncho ?? 1;
  const minAlto = opciones.minAlto ?? 1;
  const maxAncho = opciones.maxAncho ?? MAX_DIMENSION_IMAGEN;
  const maxAlto = opciones.maxAlto ?? MAX_DIMENSION_IMAGEN;
  const maxPixeles = opciones.maxPixeles ?? MAX_PIXELES_IMAGEN;
  if (!Number.isSafeInteger(ancho) || !Number.isSafeInteger(alto) || ancho < minAncho || alto < minAlto
    || ancho > maxAncho || alto > maxAlto || ancho * alto > maxPixeles) {
    throw new ErrorHttp(400, "Las dimensiones de la imagen no son válidas.", "dimensiones");
  }
}

function parsearJpeg(datos: Uint8Array): JpegAnalizado {
  if (datos.length < 4 || datos[0] !== 0xff || datos[1] !== 0xd8) {
    throw new ErrorHttp(415, "El archivo no es un JPEG válido.", "formato");
  }

  const segmentos: SegmentoJpeg[] = [];
  let posicion = 2;
  let ancho: number | null = null;
  let alto: number | null = null;
  let componentes: number | null = null;
  let vioSos = false;
  let vioEoi = false;

  while (posicion < datos.length) {
    const inicio = posicion;
    if (datos[posicion] !== 0xff) throw new ErrorHttp(400, "El JPEG está truncado o dañado.", "imagen");
    while (posicion < datos.length && datos[posicion] === 0xff) posicion += 1;
    if (posicion >= datos.length) throw new ErrorHttp(400, "El JPEG está truncado.", "imagen");
    const marcador = datos[posicion];
    posicion += 1;

    if (marcador === 0x00) throw new ErrorHttp(400, "El JPEG contiene datos de marcador inválidos.", "imagen");
    if (marcador === 0xd8) throw new ErrorHttp(400, "El JPEG contiene un SOI duplicado.", "imagen");
    if (marcador === 0xd9) {
      if (posicion !== datos.length) throw new ErrorHttp(400, "El JPEG contiene datos después de EOI.", "imagen");
      segmentos.push({ inicio, fin: posicion, marcador });
      vioEoi = true;
      break;
    }

    if (marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) {
      segmentos.push({ inicio, fin: posicion, marcador });
      continue;
    }
    if (posicion + 2 > datos.length) throw new ErrorHttp(400, "El JPEG está truncado.", "imagen");
    const largo = (datos[posicion] << 8) | datos[posicion + 1];
    if (largo < 2 || posicion + largo > datos.length) throw new ErrorHttp(400, "Un segmento JPEG excede el archivo.", "imagen");
    const finSegmento = posicion + largo;

    if (marcador === 0xda) {
      if (!vioSos && (ancho === null || alto === null || componentes === null)) {
        throw new ErrorHttp(400, "El JPEG no tiene un encabezado de imagen válido.", "imagen");
      }
      const ns = datos[posicion + 2];
      if (ns < 1 || largo !== 6 + 2 * ns || ns !== componentes) {
        throw new ErrorHttp(400, "El componente SOS del JPEG no es válido.", "imagen");
      }
      let cursor = finSegmento;
      while (cursor < datos.length) {
        if (datos[cursor] !== 0xff) {
          cursor += 1;
          continue;
        }
        if (cursor + 1 >= datos.length) throw new ErrorHttp(400, "El JPEG está truncado.", "imagen");
        const siguiente = datos[cursor + 1];
        if (siguiente === 0x00 || (siguiente >= 0xd0 && siguiente <= 0xd7)) {
          cursor += 2;
          continue;
        }
        break;
      }
      if (cursor >= datos.length) throw new ErrorHttp(400, "El JPEG no tiene EOI.", "imagen");
      segmentos.push({ inicio, fin: cursor, marcador });
      posicion = cursor;
      vioSos = true;
      continue;
    }

    if (marcador >= 0xc0 && marcador <= 0xcf && marcador !== 0xc4 && marcador !== 0xc8 && marcador !== 0xcc) {
      if (ancho !== null) throw new ErrorHttp(400, "El JPEG tiene múltiples encabezados SOF.", "imagen");
      if (largo < 11) throw new ErrorHttp(400, "El encabezado SOF está truncado.", "imagen");
      const precision = datos[posicion + 2];
      const nuevoAlto = (datos[posicion + 3] << 8) | datos[posicion + 4];
      const nuevoAncho = (datos[posicion + 5] << 8) | datos[posicion + 6];
      const nuevosComponentes = datos[posicion + 7];
      if (precision !== 8 || (nuevosComponentes !== 1 && nuevosComponentes !== 3) || largo !== 8 + 3 * nuevosComponentes) {
        throw new ErrorHttp(400, "La codificación del JPEG no es compatible.", "imagen");
      }
      ancho = nuevoAncho;
      alto = nuevoAlto;
      componentes = nuevosComponentes;
    }
    segmentos.push({ inicio, fin: finSegmento, marcador });
    posicion = finSegmento;
  }

  if (!vioSos || !vioEoi || ancho === null || alto === null) {
    throw new ErrorHttp(400, "El JPEG está incompleto.", "imagen");
  }
  return { ancho, alto, segmentos };
}

export function normalizarJpeg(entrada: Uint8Array): Uint8Array {
  const analizado = parsearJpeg(entrada);
  const conservar = analizado.segmentos.filter((segmento) => !((segmento.marcador >= 0xe0 && segmento.marcador <= 0xef) || segmento.marcador === 0xfe));
  const total = 2 + conservar.reduce((suma, segmento) => suma + segmento.fin - segmento.inicio, 0);
  const salida = new Uint8Array(total);
  salida[0] = 0xff;
  salida[1] = 0xd8;
  let desplazamiento = 2;
  for (const segmento of conservar) {
    const trozo = entrada.subarray(segmento.inicio, segmento.fin);
    salida.set(trozo, desplazamiento);
    desplazamiento += trozo.byteLength;
  }
  const verificado = parsearJpeg(salida);
  if (verificado.ancho !== analizado.ancho || verificado.alto !== analizado.alto) {
    throw new ErrorHttp(400, "No pudimos normalizar la imagen.", "imagen");
  }
  return salida;
}

function normalizarPng(entrada: Uint8Array): Uint8Array {
  parsearPng(entrada);
  const permitidos = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "bKGD", "pHYs", "hIST"]);
  const rangos: RangoBinario[] = [{ inicio: 0, fin: 8 }];
  let total = 8;
  let posicion = 8;
  while (posicion < entrada.length) {
    const largo = (entrada[posicion] * 0x1000000) + (entrada[posicion + 1] << 16) + (entrada[posicion + 2] << 8) + entrada[posicion + 3];
    const fin = posicion + 12 + largo;
    const tipo = String.fromCharCode(entrada[posicion + 4], entrada[posicion + 5], entrada[posicion + 6], entrada[posicion + 7]);
    if (tipo === "acTL") throw new ErrorHttp(415, "No aceptamos PNG animados.", "formato");
    if (permitidos.has(tipo)) {
      rangos.push({ inicio: posicion, fin });
      total += fin - posicion;
    }
    posicion = fin;
  }
  const salida = new Uint8Array(total);
  let desplazamiento = 0;
  for (const rango of rangos) {
    salida.set(entrada.subarray(rango.inicio, rango.fin), desplazamiento);
    desplazamiento += rango.fin - rango.inicio;
  }
  return salida;
}

function normalizarWebp(entrada: Uint8Array): Uint8Array {
  parsearWebp(entrada);
  const permitidos = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF"]);
  const rangos: RangoBinario[] = [{ inicio: 0, fin: 12 }];
  let total = 12;
  let posicion = 12;
  while (posicion < entrada.length) {
    const tipo = String.fromCharCode(entrada[posicion], entrada[posicion + 1], entrada[posicion + 2], entrada[posicion + 3]);
    const largo = uint32Le(entrada, posicion + 4);
    const fin = posicion + 8 + largo + (largo % 2);
    if (!permitidos.has(tipo)) throw new ErrorHttp(415, "El WebP contiene un formato no compatible.", "formato");
    rangos.push({ inicio: posicion, fin });
    total += fin - posicion;
    posicion = fin;
  }
  const salida = new Uint8Array(total);
  let desplazamiento = 0;
  for (const rango of rangos) {
    salida.set(entrada.subarray(rango.inicio, rango.fin), desplazamiento);
    desplazamiento += rango.fin - rango.inicio;
  }
  const tamano = salida.length - 8;
  salida[4] = tamano & 0xff;
  salida[5] = (tamano >>> 8) & 0xff;
  salida[6] = (tamano >>> 16) & 0xff;
  salida[7] = (tamano >>> 24) & 0xff;
  return salida;
}

export function quitarMetadataImagen(entrada: Uint8Array, mime: string): Uint8Array {
  if (mime === MIMES.jpeg) return normalizarJpeg(entrada);
  if (mime === MIMES.png) return normalizarPng(entrada);
  if (mime === MIMES.webp) return normalizarWebp(entrada);
  throw new ErrorHttp(415, "El formato de imagen no está permitido.", "formato");
}

function crc32(datos: Uint8Array, inicio: number, fin: number): number {
  let crc = 0xffffffff;
  for (let posicion = inicio; posicion < fin; posicion += 1) {
    crc ^= datos[posicion];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) === 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function parsearPng(datos: Uint8Array): { ancho: number; alto: number } {
  const firma = [137, 80, 78, 71, 13, 10, 26, 10];
  if (datos.length < firma.length || firma.some((byte, indice) => datos[indice] !== byte)) {
    throw new ErrorHttp(415, "El archivo no es un PNG válido.", "formato");
  }
  let posicion = 8;
  let ancho: number | null = null;
  let alto: number | null = null;
  let vioIdat = false;
  let vioIend = false;
  let trozos = 0;
  while (posicion < datos.length) {
    trozos += 1;
    if (trozos > 10_000 || posicion + 12 > datos.length) throw new ErrorHttp(400, "El PNG está truncado o dañado.", "imagen");
    const largo = (datos[posicion] * 0x1000000) + (datos[posicion + 1] << 16) + (datos[posicion + 2] << 8) + datos[posicion + 3];
    const fin = posicion + 12 + largo;
    if (fin > datos.length) throw new ErrorHttp(400, "Un chunk PNG excede el archivo.", "imagen");
    const tipo = String.fromCharCode(datos[posicion + 4], datos[posicion + 5], datos[posicion + 6], datos[posicion + 7]);
    if (!/^[A-Za-z]{4}$/.test(tipo)) throw new ErrorHttp(400, "El PNG tiene un chunk inválido.", "imagen");
    const crc = (datos[fin - 4] * 0x1000000) + (datos[fin - 3] << 16) + (datos[fin - 2] << 8) + datos[fin - 1];
    if (crc32(datos, posicion + 4, fin - 4) !== crc) throw new ErrorHttp(400, "El checksum del PNG no coincide.", "imagen");

    if (posicion === 8 && tipo !== "IHDR") throw new ErrorHttp(400, "El PNG no comienza con IHDR.", "imagen");
    if (tipo === "IHDR") {
      if (ancho !== null || largo !== 13) throw new ErrorHttp(400, "El IHDR del PNG no es válido.", "imagen");
      ancho = (datos[posicion + 8] * 0x1000000) + (datos[posicion + 9] << 16) + (datos[posicion + 10] << 8) + datos[posicion + 11];
      alto = (datos[posicion + 12] * 0x1000000) + (datos[posicion + 13] << 16) + (datos[posicion + 14] << 8) + datos[posicion + 15];
      const profundidad = datos[posicion + 16];
      const color = datos[posicion + 17];
      const profundidadesValidas = color === 0 ? [1, 2, 4, 8, 16]
        : color === 2 ? [8, 16]
          : color === 3 ? [1, 2, 4, 8]
            : color === 4 || color === 6 ? [8, 16] : [];
      if (!profundidadesValidas.includes(profundidad) || datos[posicion + 18] !== 0
        || datos[posicion + 19] !== 0 || datos[posicion + 20] > 1) {
        throw new ErrorHttp(400, "La codificación del PNG no es compatible.", "imagen");
      }
    } else if (tipo === "IDAT") {
      if (largo < 1) throw new ErrorHttp(400, "El PNG no contiene datos de imagen.", "imagen");
      vioIdat = true;
    } else if (tipo === "IEND") {
      if (largo !== 0 || !vioIdat || fin !== datos.length) throw new ErrorHttp(400, "El IEND del PNG no es válido.", "imagen");
      vioIend = true;
      posicion = fin;
      break;
    } else if (/^[A-Z]/.test(tipo) && tipo !== "PLTE") {
      throw new ErrorHttp(400, "El PNG contiene un chunk crítico desconocido.", "imagen");
    }
    posicion = fin;
  }
  if (!vioIend || !vioIdat || ancho === null || alto === null) throw new ErrorHttp(400, "El PNG está incompleto.", "imagen");
  return { ancho, alto };
}

function uint16Le(datos: Uint8Array, posicion: number): number {
  return datos[posicion] | (datos[posicion + 1] << 8);
}

function uint32Le(datos: Uint8Array, posicion: number): number {
  return (datos[posicion] | (datos[posicion + 1] << 8) | (datos[posicion + 2] << 16) | (datos[posicion + 3] << 24)) >>> 0;
}

function parsearWebp(datos: Uint8Array): { ancho: number; alto: number } {
  if (datos.length < 20 || datos[0] !== 0x52 || datos[1] !== 0x49 || datos[2] !== 0x46 || datos[3] !== 0x46
    || datos[8] !== 0x57 || datos[9] !== 0x45 || datos[10] !== 0x42 || datos[11] !== 0x50) {
    throw new ErrorHttp(415, "El archivo no es un WebP válido.", "formato");
  }
  const largoRiff = uint32Le(datos, 4);
  if (largoRiff + 8 !== datos.length) throw new ErrorHttp(400, "El WebP contiene un tamaño RIFF inválido.", "imagen");
  let posicion = 12;
  let ancho: number | null = null;
  let alto: number | null = null;
  let vioImagen = false;
  let trozos = 0;
  while (posicion < datos.length) {
    trozos += 1;
    if (trozos > 10_000 || posicion + 8 > datos.length) throw new ErrorHttp(400, "El WebP está truncado o dañado.", "imagen");
    const tipo = String.fromCharCode(datos[posicion], datos[posicion + 1], datos[posicion + 2], datos[posicion + 3]);
    if (!/^[A-Za-z0-9 ]{4}$/.test(tipo)) throw new ErrorHttp(400, "El WebP tiene un chunk inválido.", "imagen");
    const largo = uint32Le(datos, posicion + 4);
    const inicioDatos = posicion + 8;
    const finDatos = inicioDatos + largo;
    const fin = finDatos + (largo % 2);
    if (fin > datos.length) throw new ErrorHttp(400, "Un chunk WebP excede el archivo.", "imagen");
    let nuevoAncho: number | null = null;
    let nuevoAlto: number | null = null;
    if (tipo === "VP8X") {
      if (largo < 10) throw new ErrorHttp(400, "El chunk VP8X está truncado.", "imagen");
      nuevoAncho = 1 + datos[inicioDatos + 4] + (datos[inicioDatos + 5] << 8) + (datos[inicioDatos + 6] << 16);
      nuevoAlto = 1 + datos[inicioDatos + 7] + (datos[inicioDatos + 8] << 8) + (datos[inicioDatos + 9] << 16);
    } else if (tipo === "VP8L") {
      if (largo < 5 || datos[inicioDatos] !== 0x2f) throw new ErrorHttp(400, "El chunk VP8L es inválido.", "imagen");
      const bits = uint32Le(datos, inicioDatos + 1);
      nuevoAncho = (bits & 0x3fff) + 1;
      nuevoAlto = ((bits >>> 14) & 0x3fff) + 1;
      vioImagen = true;
    } else if (tipo === "VP8 ") {
      if (largo < 10 || (datos[inicioDatos] & 1) !== 0 || datos[inicioDatos + 3] !== 0x9d
        || datos[inicioDatos + 4] !== 0x01 || datos[inicioDatos + 5] !== 0x2a) {
        throw new ErrorHttp(400, "El chunk VP8 no contiene un keyframe válido.", "imagen");
      }
      nuevoAncho = uint16Le(datos, inicioDatos + 6) & 0x3fff;
      nuevoAlto = uint16Le(datos, inicioDatos + 8) & 0x3fff;
      vioImagen = true;
    }
    if (nuevoAncho !== null && nuevoAlto !== null) {
      if ((ancho !== null && ancho !== nuevoAncho) || (alto !== null && alto !== nuevoAlto)) {
        throw new ErrorHttp(400, "Las dimensiones del WebP son inconsistentes.", "imagen");
      }
      ancho = nuevoAncho;
      alto = nuevoAlto;
    }
    posicion = fin;
  }
  if (!vioImagen || ancho === null || alto === null || posicion !== datos.length) {
    throw new ErrorHttp(400, "El WebP está incompleto.", "imagen");
  }
  return { ancho, alto };
}

export function inspeccionarImagen(datos: Uint8Array, formatos: readonly TipoImagen[] = FORMATOS_SOCIALES): ImagenValidada {
  if (datos.byteLength === 0) throw new ErrorHttp(400, "No recibimos una imagen.", "vacio");
  let tipo: TipoImagen;
  if (datos[0] === 0xff && datos[1] === 0xd8) tipo = "jpeg";
  else if (datos[0] === 0x89 && datos[1] === 0x50 && datos[2] === 0x4e && datos[3] === 0x47) tipo = "png";
  else if (datos[0] === 0x52 && datos[1] === 0x49 && datos[2] === 0x46 && datos[3] === 0x46) tipo = "webp";
  else throw new ErrorHttp(415, "Sólo aceptamos JPEG, PNG o WebP verificados por sus bytes.", "formato");
  if (!formatos.includes(tipo)) throw new ErrorHttp(415, "Ese formato de imagen no está permitido.", "formato");

  const dimensiones = tipo === "jpeg" ? parsearJpeg(datos) : tipo === "png" ? parsearPng(datos) : parsearWebp(datos);
  validarDimensiones(dimensiones.ancho, dimensiones.alto, {});
  return { datos, mime: MIMES[tipo], ancho: dimensiones.ancho, alto: dimensiones.alto, bytes: datos.byteLength };
}

export async function leerImagen(peticion: Request, opciones: OpcionesImagen = {}): Promise<ImagenValidada> {
  const maxBytes = opciones.maxBytes ?? MAX_FOTO_BYTES;
  const declarado = Number(peticion.headers.get("content-length") ?? "0");
  if (Number.isFinite(declarado) && declarado > maxBytes) throw new ErrorHttp(413, "El archivo supera el tamaño permitido.", "tamano");
  if (!peticion.body) throw new ErrorHttp(400, "No recibimos una imagen.", "vacio");
  const datos = await leerCuerpoLimitado(peticion.body, maxBytes);
  const imagen = inspeccionarImagen(datos, opciones.formatos ?? FORMATOS_SOCIALES);
  validarDimensiones(imagen.ancho, imagen.alto, opciones);
  if (opciones.normalizarJpeg) {
    if (imagen.mime !== MIMES.jpeg) throw new ErrorHttp(415, "Esta operación sólo acepta JPEG.", "formato");
    const normalizados = normalizarJpeg(imagen.datos);
    return { ...imagen, datos: normalizados, bytes: normalizados.byteLength };
  }
  if (opciones.quitarMetadata) {
    const saneados = quitarMetadataImagen(imagen.datos, imagen.mime);
    const formato: TipoImagen = imagen.mime === MIMES.jpeg ? "jpeg" : imagen.mime === MIMES.png ? "png" : "webp";
    const verificada = inspeccionarImagen(saneados, [formato]);
    return { ...imagen, datos: saneados, bytes: saneados.byteLength, ancho: verificada.ancho, alto: verificada.alto };
  }
  return imagen;
}

export async function guardarImagen(entorno: Env, clave: string, peticion: Request, opciones: OpcionesImagen = {}): Promise<ImagenValidada> {
  const imagen = await leerImagen(peticion, opciones);
  const objeto = await bucketDe(entorno).put(clave, imagen.datos, {
    onlyIf: { etagDoesNotMatch: "*" },
    httpMetadata: { contentType: imagen.mime },
  });
  if (!objeto) throw new ErrorHttp(409, "Ese archivo ya existe.", "archivo");
  return imagen;
}

export async function eliminarArchivo(entorno: Env, clave: string): Promise<void> {
  await bucketDe(entorno).delete(clave);
}

function cabecerasSeguras(mime: string): Headers {
  const cabeceras = new Headers({
    "content-type": mime,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "cross-origin-resource-policy": "same-origin",
    "content-security-policy": "default-src 'none'; base-uri 'none'; form-action 'none'",
  });
  return cabeceras;
}

export function respuestaPublicaInmutable(objeto: R2ObjectBody, mime: string): Response {
  const cabeceras = cabecerasSeguras(mime);
  cabeceras.set("cache-control", "public, max-age=31536000, immutable");
  cabeceras.set("etag", objeto.httpEtag);
  cabeceras.set("content-length", String(objeto.size));
  return new Response(objeto.body, { status: 200, headers: cabeceras });
}

export function respuestaPublicaCaduca(objeto: R2ObjectBody, mime: string): Response {
  const cabeceras = cabecerasSeguras(mime);
  cabeceras.set("cache-control", "no-store");
  cabeceras.set("content-length", String(objeto.size));
  return new Response(objeto.body, { status: 200, headers: cabeceras });
}

export function respuestaPrivada(objeto: R2ObjectBody, mime: string): Response {
  const extension = mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
  const cabeceras = cabecerasSeguras(mime);
  cabeceras.set("cache-control", "no-store");
  cabeceras.set("content-disposition", `attachment; filename="archivo.${extension}"`);
  cabeceras.set("content-security-policy", "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'");
  cabeceras.set("content-length", String(objeto.size));
  return new Response(objeto.body, { status: 200, headers: cabeceras });
}
