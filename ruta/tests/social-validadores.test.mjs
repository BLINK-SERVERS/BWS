import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsImport } from "tsx/esm/api";

const {
  validarEdicionPublicacion,
  validarFiltrosFeed,
  validarHistoria,
  validarPublicacion,
  uuidDe,
} = await tsImport("../server/social.ts", import.meta.url);

const {
  adaptarPublicacionSocial,
  cambiarFavoritoSocial,
  etiquetaOrigen,
  listarFavoritosSociales,
  obtenerFeedSocial,
  transmisionDe,
} = await tsImport("../src/datos/social.ts", import.meta.url);
const { CarruselFotos } = await tsImport("../src/componentes/CarruselFotos.tsx", import.meta.url);
const { TarjetaVehiculo } = await tsImport("../src/componentes/TarjetaVehiculo.tsx", import.meta.url);
const { Detalle } = await tsImport("../src/paginas/Detalle.tsx", import.meta.url);
const { vehiculosDemo } = await tsImport("../src/datos/vehiculos.ts", import.meta.url);

const publicacionSocial = {
  id: "11111111-1111-4111-8111-111111111111",
  vendedorId: "22222222-2222-4222-8222-222222222222",
  vendedor: {
    id: "22222222-2222-4222-8222-222222222222",
    nombre: "Ana Pérez",
    usuario: "ana_perez",
    ciudad: "Maracaibo",
    rol: "particular",
    creadoEn: "2025-06-12T15:00:00.000Z",
    verificado: true,
  },
  marca: "Toyota",
  modelo: "Corolla",
  anio: 2022,
  precio: 24000,
  precioAnterior: 26000,
  kilometraje: 48000,
  transmision: "manual",
  combustible: "gasolina",
  tipo: "sedan",
  condicion: "usado",
  ubicacion: "Maracaibo, sector La Lago",
  descripcion: "Carro revisado, con servicio al día y único dueño.",
  estado: "activa",
  creadoEn: "2026-11-26T16:00:00.000Z",
  actualizadoEn: "2026-11-26T16:00:00.000Z",
  favorito: true,
  fotos: [{
    id: "33333333-3333-4333-8333-333333333333",
    url: "/api/social/fotos/33333333-3333-4333-8333-333333333333",
    mime: "image/jpeg",
    bytes: 120000,
    ancho: 1200,
    alto: 900,
    orden: 0,
  }],
};

function respuestaJson(datos, estado = 200) {
  return new Response(JSON.stringify(datos), {
    status: estado,
    headers: { "content-type": "application/json" },
  });
}

const publicacionValida = {
  marca: " Toyota ",
  modelo: "Corolla XLEI",
  anio: 2022,
  precio: 26500.5,
  precioAnterior: 28000,
  kilometraje: 43500,
  transmision: "Automática",
  combustible: "Gasolina",
  tipo: "sedan",
  condicion: "usado",
  ubicacion: " Maracaibo ",
  descripcion: "Vehicículo revisado, con servicio al día y único dueño.",
  estado: "activa",
};

test("normaliza una publicación sin aceptar identidad o rol del cliente", () => {
  const resultado = validarPublicacion(publicacionValida);
  assert.equal(resultado.marca, "Toyota");
  assert.equal(resultado.transmision, "automatica");
  assert.equal(resultado.combustible, "gasolina");
  assert.equal(resultado.precio, 26500.5);
  assert.throws(() => validarPublicacion({ ...publicacionValida, vendedorId: crypto.randomUUID() }), { estado: 400 });
  assert.throws(() => validarPublicacion({ ...publicacionValida, rol: "admin" }), { estado: 400 });
});

test("valida precios, año, kilometraje y enums de publicación", () => {
  assert.throws(() => validarPublicacion({ ...publicacionValida, precio: 0 }), { estado: 400 });
  assert.throws(() => validarPublicacion({ ...publicacionValida, anio: 1800 }), { estado: 400 });
  assert.throws(() => validarPublicacion({ ...publicacionValida, kilometraje: -1 }), { estado: 400 });
  assert.throws(() => validarPublicacion({ ...publicacionValida, transmision: "CVT" }), { estado: 400 });
  assert.equal(validarPublicacion({ ...publicacionValida, precioAnterior: null }).precioAnterior, null);
});

test("la edición es parcial y no permite cambiar propietario o timestamps", () => {
  assert.deepEqual(validarEdicionPublicacion({ estado: "pausada", precioAnterior: null }), {
    estado: "pausada",
    precioAnterior: null,
  });
  assert.throws(() => validarEdicionPublicacion({}), { estado: 400 });
  assert.throws(() => validarEdicionPublicacion({ vendedorId: crypto.randomUUID() }), { estado: 400 });
  assert.throws(() => validarEdicionPublicacion({ actualizadoEn: new Date().toISOString() }), { estado: 400 });
});

test("valida filtros del feed y fechas reales", () => {
  const filtros = validarFiltrosFeed(new URL("https://example.test/api/social/feed?q=  Toyota   %&marca=Toyota&ciudad=Maracaibo&precioMax=30000&desde=2026-02-20"));
  assert.deepEqual(filtros, {
    q: "Toyota %",
    marca: "Toyota",
    ciudad: "Maracaibo",
    precioMax: 30000,
    desde: "2026-02-20T00:00:00.000Z",
  });
  assert.throws(() => validarFiltrosFeed(new URL("https://example.test?desde=2026-02-30")), { estado: 400 });
  assert.throws(() => validarFiltrosFeed(new URL("https://example.test?precioMax=NaN")), { estado: 400 });
});

test("valida historias e identificadores opacos", () => {
  const id = crypto.randomUUID();
  assert.deepEqual(validarHistoria({ publicacionId: id }), { publicacionId: id });
  assert.deepEqual(validarHistoria({}), { publicacionId: null });
  assert.throws(() => validarHistoria({ publicacionId: "kyc/documento.jpg" }), { estado: 400 });
  assert.throws(() => uuidDe("../../secreto"), { estado: 400 });
});

test("valida verificado en publicaciones e historias y envía la búsqueda al feed", async (t) => {
  let vendedor = publicacionSocial.vendedor;
  const pedir = t.mock.method(globalThis, "fetch", async () => respuestaJson({
    publicaciones: [{ ...publicacionSocial, vendedor }],
    historias: [{
      id: "44444444-4444-4444-8444-444444444444",
      publicacionId: publicacionSocial.id,
      usuario: vendedor,
      creadoEn: "2026-11-26T16:00:00.000Z",
      expiraEn: "2026-11-27T04:00:00.000Z",
      imagenUrl: "/api/social/fotos/33333333-3333-4333-8333-333333333333",
    }],
  }));
  const filtros = { q: "  Toyota Corolla  ", marca: "Toyota", ciudad: "Maracaibo", precioMax: 30000, desde: "2026-11-01" };
  const datos = await obtenerFeedSocial(filtros);

  assert.equal(datos.publicaciones[0].vendedor.verificado, true);
  assert.equal(datos.historias[0].usuario.verificado, true);
  const [ruta, opciones] = pedir.mock.calls[0].arguments;
  const url = new URL(ruta, "https://example.test");
  assert.equal(url.pathname, "/api/social/feed");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    q: "Toyota Corolla",
    marca: "Toyota",
    ciudad: "Maracaibo",
    precioMax: "30000",
    desde: "2026-11-01",
  });
  assert.equal(opciones.credentials, "same-origin");
  assert.equal(opciones.cache, "no-store");

  for (const verificado of [undefined, null, "true", 1]) {
    vendedor = { ...publicacionSocial.vendedor, verificado };
    await assert.rejects(obtenerFeedSocial(filtros), { name: "ErrorSocial", estado: 502, codigo: "respuesta" });
  }

  vendedor = { ...publicacionSocial.vendedor, verificado: false };
  const sinVerificar = await obtenerFeedSocial(filtros);
  assert.equal(sinVerificar.publicaciones[0].vendedor.verificado, false);
});

test("adapta la verificación del vendedor y la transmisión visual sin cambiar su valor", () => {
  const manual = adaptarPublicacionSocial(publicacionSocial);
  assert.equal(manual.vendedor.verificado, true);
  assert.equal(manual.transmision, "Manual");
  assert.equal(transmisionDe(manual), "Manual");

  const automatica = adaptarPublicacionSocial({
    ...publicacionSocial,
    transmision: "automatica",
    favorito: false,
    vendedor: { ...publicacionSocial.vendedor, verificado: false },
  });
  assert.equal(automatica.vendedor.verificado, false);
  assert.equal(automatica.transmision, "Automática");
  assert.equal(transmisionDe(automatica), "Automática");
  assert.equal(transmisionDe(vehiculosDemo[0]), vehiculosDemo[0].transmision);
});

test("los favoritos reales usan PUT y DELETE y reciben el valor del servidor", async (t) => {
  let favorito = true;
  const pedir = t.mock.method(globalThis, "fetch", async () => respuestaJson({ favorito }));

  assert.equal(await cambiarFavoritoSocial(publicacionSocial.id, true), true);
  assert.equal(pedir.mock.calls[0].arguments[0], `/api/social/publicaciones/${publicacionSocial.id}/favorito`);
  assert.equal(pedir.mock.calls[0].arguments[1].method, "PUT");

  favorito = false;
  assert.equal(await cambiarFavoritoSocial(publicacionSocial.id, false), false);
  assert.equal(pedir.mock.calls[1].arguments[1].method, "DELETE");
});

test("lista favoritos de la cuenta con publicaciones validadas", async (t) => {
  t.mock.method(globalThis, "fetch", async () => respuestaJson({ publicaciones: [publicacionSocial] }));
  const publicaciones = await listarFavoritosSociales();
  assert.equal(publicaciones.length, 1);
  assert.equal(publicaciones[0].favorito, true);
  assert.equal(publicaciones[0].vendedor.verificado, true);
});

test("separa publicaciones reales de demostraciones y contenido local", () => {
  const real = adaptarPublicacionSocial(publicacionSocial);
  const demo = vehiculosDemo[0];
  const local = { ...demo, origen: "dispositivo" };
  assert.equal(etiquetaOrigen(real), "Publicación");
  assert.equal(etiquetaOrigen(demo), "Demostración");
  assert.equal(etiquetaOrigen(local), "Sólo en este dispositivo");

  const htmlReal = renderToStaticMarkup(createElement(TarjetaVehiculo, { vehiculo: real, favorito: true, onFavorito() {} }));
  const htmlDemo = renderToStaticMarkup(createElement(TarjetaVehiculo, { vehiculo: demo, favorito: false, onFavorito() {} }));
  assert.doesNotMatch(htmlReal, /Foto de demostración/);
  assert.match(htmlDemo, /Foto de demostración/);
  assert.doesNotMatch(htmlDemo, />Demostración</);
});

function tarjetaConPrecioAnterior(precioAnterior) {
  const vehiculo = { ...vehiculosDemo[0], precio: 24000 };
  if (precioAnterior !== undefined) vehiculo.precioAnterior = precioAnterior;
  return renderToStaticMarkup(createElement(TarjetaVehiculo, { vehiculo, favorito: false, onFavorito() {} }));
}

function detalleConPrecioAnterior(precioAnterior) {
  const vehiculo = { ...vehiculosDemo[0], precio: 24000 };
  if (precioAnterior !== undefined) vehiculo.precioAnterior = precioAnterior;
  return renderToStaticMarkup(createElement(Detalle, {
    vehiculo,
    similares: [],
    favoritos: new Set(),
    onFavorito() {},
    onChatear() {},
    onAviso() {},
  }));
}

test("las tarjetas sólo muestran un precio anterior mayor que el actual", () => {
  for (const [precioAnterior, esperado] of [[26000, true], [24000, false], [22000, false], [undefined, false]]) {
    assert.equal(tarjetaConPrecioAnterior(precioAnterior).includes("Precio anterior:"), esperado);
  }
});

test("Detalle sólo muestra un precio anterior mayor que el actual", (t) => {
  const ventanaPrevia = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { hash: "" } } });
  t.after(() => {
    if (ventanaPrevia) Object.defineProperty(globalThis, "window", ventanaPrevia);
    else delete globalThis.window;
  });

  for (const [precioAnterior, esperado] of [[26000, true], [24000, false], [22000, false], [undefined, false]]) {
    assert.equal(detalleConPrecioAnterior(precioAnterior).includes("Precio anterior:"), esperado);
  }
});

test("el carrusel expone controles y una pista transformada para varias fotos", () => {
  const fotos = [
    { src: "/foto-1.jpg", srcSet: "/foto-1.jpg", alt: "Foto frontal" },
    { src: "/foto-2.jpg", srcSet: "/foto-2.jpg", alt: "Foto trasera" },
  ];
  const html = renderToStaticMarkup(createElement(CarruselFotos, { fotos, titulo: "Toyota Corolla", clave: "corolla" }));
  assert.match(html, /class="carrusel__pista" style="transform:translate3d\(-0%, 0, 0\)"/);
  assert.match(html, /aria-label="1 de 2"/);
  assert.match(html, /aria-label="Foto anterior"/);
  assert.match(html, /aria-label="Foto siguiente"/);
});
