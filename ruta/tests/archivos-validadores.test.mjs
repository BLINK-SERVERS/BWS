import test from "node:test";
import assert from "node:assert/strict";
import { tsImport } from "tsx/esm/api";

const {
  inspeccionarImagen,
  leerCuerpoLimitado,
  leerImagen,
  normalizarJpeg,
  quitarMetadataImagen,
} = await tsImport("../server/archivos.ts", import.meta.url);

function segmentoJpeg(marcador, contenido) {
  const largo = contenido.length + 2;
  return Uint8Array.from([0xff, marcador, largo >> 8, largo & 0xff, ...contenido]);
}

function jpegConMetadata() {
  const app0 = segmentoJpeg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const app1 = segmentoJpeg(0xe1, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 1, 2, 3]);
  const app13 = segmentoJpeg(0xed, [0x50, 0x68, 0x6f, 0x74, 0x6f, 0x73, 0x68, 0x6f, 0x70]);
  const sof = segmentoJpeg(0xc0, [8, 0, 2, 0, 2, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]);
  const sos = segmentoJpeg(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 63, 0]);
  const datos = [0xff, 0xd8, ...app0, ...app1, ...app13, ...sof, ...sos, 0x00, 0xff, 0x00, 0xff, 0xd9];
  return Uint8Array.from(datos);
}

function crc32(datos) {
  let crc = 0xffffffff;
  for (const byte of datos) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function concatenar(partes) {
  const total = partes.reduce((suma, parte) => suma + parte.byteLength, 0);
  const salida = new Uint8Array(total);
  let desplazamiento = 0;
  for (const parte of partes) {
    salida.set(parte, desplazamiento);
    desplazamiento += parte.byteLength;
  }
  return salida;
}

function chunkPng(tipo, datos) {
  const nombre = [...tipo].map((caracter) => caracter.charCodeAt(0));
  const largo = Uint8Array.from([datos.length >>> 24, (datos.length >>> 16) & 0xff, (datos.length >>> 8) & 0xff, datos.length & 0xff]);
  const crc = crc32(Uint8Array.from([...nombre, ...datos]));
  return Uint8Array.from([...largo, ...nombre, ...datos, crc >>> 24, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff]);
}

function pngMinimal() {
  const ihdr = chunkPng("IHDR", [0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
  const idat = chunkPng("IDAT", [0]);
  const iend = chunkPng("IEND", []);
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...ihdr, ...idat, ...iend]);
}

function webpMinimal() {
  const contenido = [0x2f, 0x01, 0x40, 0x00, 0x00];
  const chunk = [0x56, 0x50, 0x38, 0x4c, 5, 0, 0, 0, ...contenido, 0];
  const riff = [0x52, 0x49, 0x46, 0x46, chunk.length + 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...chunk];
  return Uint8Array.from(riff);
}

function pngConMetadata() {
  const firma = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = chunkPng("IHDR", [0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]);
  const phys = chunkPng("pHYs", [0, 0, 0, 1, 0, 0, 0, 1, 1]);
  const texto = chunkPng("tEXt", new TextEncoder().encode("Comentario\0metadata"));
  const idat1 = chunkPng("IDAT", [0]);
  const idat2 = chunkPng("IDAT", [1, 2, 3]);
  const iend = chunkPng("IEND", []);
  return {
    original: concatenar([firma, ihdr, phys, texto, idat1, idat2, iend]),
    esperado: concatenar([firma, ihdr, phys, idat1, idat2, iend]),
  };
}

function pngConCantidadChunks(total) {
  const partes = [
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunkPng("IHDR", [0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0]),
    chunkPng("IDAT", [0]),
  ];
  for (let indice = 0; indice < total - 3; indice += 1) partes.push(chunkPng("tEXt", []));
  partes.push(chunkPng("IEND", []));
  return concatenar(partes);
}

function chunkWebp(tipo, datos) {
  const contenido = datos instanceof Uint8Array ? datos : Uint8Array.from(datos);
  const nombre = Uint8Array.from([...tipo].map((caracter) => caracter.charCodeAt(0)));
  const largo = Uint8Array.from([contenido.length, (contenido.length >>> 8) & 0xff, (contenido.length >>> 16) & 0xff, (contenido.length >>> 24) & 0xff]);
  const partes = [nombre, largo, contenido];
  if (contenido.length % 2 === 1) partes.push(Uint8Array.of(0));
  return concatenar(partes);
}

function riffWebp(chunks) {
  const contenido = concatenar(chunks);
  const salida = new Uint8Array(12 + contenido.length);
  salida.set([0x52, 0x49, 0x46, 0x46], 0);
  new DataView(salida.buffer).setUint32(4, contenido.length + 4, true);
  salida.set([0x57, 0x45, 0x42, 0x50], 8);
  salida.set(contenido, 12);
  return salida;
}

function webpConCantidadChunks(total) {
  const chunks = [webpMinimal().subarray(12)];
  for (let indice = 0; indice < total - 1; indice += 1) chunks.push(chunkWebp("JUNK", []));
  return riffWebp(chunks);
}

function webpConMetadata() {
  return riffWebp([
    webpMinimal().subarray(12),
    chunkWebp("EXIF", Uint8Array.of(1, 2, 3)),
    chunkWebp("XMP ", new TextEncoder().encode("<x:xmpmeta/>")),
  ]);
}

test("valida JPEG por bytes y elimina APP1/APP13 sin cambiar dimensiones", () => {
  const original = jpegConMetadata();
  const imagen = inspeccionarImagen(original);
  assert.equal(imagen.mime, "image/jpeg");
  assert.equal(imagen.ancho, 2);
  assert.equal(imagen.alto, 2);
  const normalizado = normalizarJpeg(original);
  assert.ok(normalizado.length < original.length);
  assert.equal(inspeccionarImagen(normalizado).ancho, 2);
  assert.throws(() => inspeccionarImagen(original.subarray(0, original.length - 2)), { estado: 400 });
  assert.throws(() => inspeccionarImagen(Uint8Array.from([...original, 0])), { estado: 400 });
});

test("acepta el tipo detectado aunque el Content-Type declarado sea falso", async () => {
  const peticion = new Request("https://example.test/archivo", {
    method: "POST",
    headers: { "content-type": "image/gif" },
    body: jpegConMetadata(),
  });
  const imagen = await leerImagen(peticion, { formatos: ["jpeg"], normalizarJpeg: true });
  assert.equal(imagen.mime, "image/jpeg");
  assert.ok(imagen.bytes < jpegConMetadata().length);
});

test("rechaza SVG, PDF, GIF, HEIC y formatos no autorizados", () => {
  for (const datos of [
    new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"),
    new TextEncoder().encode("%PDF-1.7"),
    new TextEncoder().encode("GIF89a"),
    Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
  ]) {
    assert.throws(() => inspeccionarImagen(datos), { estado: 415 });
  }
  assert.throws(() => inspeccionarImagen(pngMinimal(), ["jpeg"]), { estado: 415 });
});

test("valida estructura y checksum de PNG", () => {
  const imagen = inspeccionarImagen(pngMinimal());
  assert.equal(imagen.mime, "image/png");
  assert.equal(imagen.ancho, 2);
  assert.equal(imagen.alto, 2);
  const danado = pngMinimal();
  danado[danado.length - 1] ^= 0xff;
  assert.throws(() => inspeccionarImagen(danado), { estado: 400 });
});

test("valida RIFF, chunks y dimensiones de WebP", () => {
  const imagen = inspeccionarImagen(webpMinimal());
  assert.equal(imagen.mime, "image/webp");
  assert.equal(imagen.ancho, 2);
  assert.equal(imagen.alto, 2);
  const danado = webpMinimal();
  danado[4] = 0;
  assert.throws(() => inspeccionarImagen(danado), { estado: 400 });
});

test("elimina metadata PNG y conserva los chunks permitidos y varios IDAT", () => {
  const { original, esperado } = pngConMetadata();
  const normalizado = quitarMetadataImagen(original, "image/png");
  assert.ok(normalizado.length < original.length);
  assert.deepEqual(normalizado, esperado);
  const verificada = inspeccionarImagen(normalizado);
  assert.equal(verificada.mime, "image/png");
  assert.equal(verificada.ancho, 2);
  assert.equal(verificada.alto, 2);
  assert.deepEqual(quitarMetadataImagen(normalizado, "image/png"), normalizado);
});

test("rechaza metadata WebP no compatible y copia los chunks de imagen permitidos", () => {
  const conMetadata = webpConMetadata();
  assert.equal(inspeccionarImagen(conMetadata).mime, "image/webp");
  assert.throws(() => quitarMetadataImagen(conMetadata, "image/webp"), { estado: 415 });

  const conAlfa = riffWebp([webpMinimal().subarray(12), chunkWebp("ALPH", [0])]);
  assert.deepEqual(quitarMetadataImagen(conAlfa, "image/webp"), conAlfa);
});

test("respeta el límite de 10.000 chunks en PNG y WebP", () => {
  const pngLimite = pngConCantidadChunks(10_000);
  assert.equal(inspeccionarImagen(pngLimite).ancho, 2);
  assert.throws(() => inspeccionarImagen(pngConCantidadChunks(10_001)), { estado: 400 });

  const webpLimite = webpConCantidadChunks(10_000);
  assert.equal(inspeccionarImagen(webpLimite).alto, 2);
  assert.throws(() => inspeccionarImagen(webpConCantidadChunks(10_001)), { estado: 400 });
});

test("acepta el cuerpo en el límite exacto y conserva el orden de los trozos", async () => {
  const flujo = new ReadableStream({
    start(controlador) {
      controlador.enqueue(Uint8Array.of(1, 2));
      controlador.enqueue(Uint8Array.of(3, 4));
      controlador.close();
    },
  });
  assert.deepEqual(await leerCuerpoLimitado(flujo, 4), Uint8Array.of(1, 2, 3, 4));
});

test("aplica límite de streaming y cancela el cuerpo excedido", async () => {
  let cancelado = false;
  const flujo = new ReadableStream({
    start(controlador) {
      controlador.enqueue(new Uint8Array([1, 2, 3, 4, 5]));
    },
    cancel() {
      cancelado = true;
    },
  });
  await assert.rejects(leerCuerpoLimitado(flujo, 4), { estado: 413 });
  assert.equal(cancelado, true);
});
