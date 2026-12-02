import test from "node:test";
import assert from "node:assert/strict";
import {
  CLAVE_FAVORITOS,
  alternarFavorito,
  guardarFavoritos,
  leerFavoritos,
  unirFavoritos,
} from "../src/datos/favoritos.ts";

function almacenamiento(inicial = {}) {
  const datos = new Map(Object.entries(inicial));
  return {
    datos,
    getItem(clave) {
      return datos.get(clave) ?? null;
    },
    setItem(clave, valor) {
      datos.set(clave, valor);
    },
    removeItem(clave) {
      datos.delete(clave);
    },
  };
}

test("migra guardados y gustados por unión a una sola colección", () => {
  const memoria = almacenamiento({
    "ruta.favoritos": JSON.stringify(["corolla-2018", "spark-2014"]),
    "ruta.guardados": JSON.stringify(["corolla-2018", "sportage-2021"]),
    "ruta.gustados": JSON.stringify(["spark-2014", "tucson-2023"]),
  });

  assert.deepEqual([...leerFavoritos(memoria)].sort(), ["corolla-2018", "spark-2014", "sportage-2021", "tucson-2023"]);
  assert.deepEqual(JSON.parse(memoria.datos.get(CLAVE_FAVORITOS)), ["corolla-2018", "spark-2014", "sportage-2021", "tucson-2023"]);
  assert.equal(memoria.datos.has("ruta.guardados"), false);
  assert.equal(memoria.datos.has("ruta.gustados"), false);
});

test("ignora datos malformados y valores que no son identificadores", () => {
  const memoria = almacenamiento({
    "ruta.favoritos": "no es JSON",
    "ruta.guardados": JSON.stringify(["corolla-2018", 4, null, "corolla-2018"]),
    "ruta.gustados": JSON.stringify({ vehiculo: "spark-2014" }),
  });

  assert.deepEqual([...leerFavoritos(memoria)], ["corolla-2018"]);
});

test("el corazón alterna una colección sin mutar el estado anterior", () => {
  const actuales = new Set(["corolla-2018"]);
  const agregado = alternarFavorito(actuales, "sportage-2021");
  assert.deepEqual([...actuales], ["corolla-2018"]);
  assert.deepEqual([...agregado].sort(), ["corolla-2018", "sportage-2021"]);
  assert.deepEqual([...alternarFavorito(agregado, "corolla-2018")], ["sportage-2021"]);
});

test("la unión elimina duplicados y guarda una lista ordenada", () => {
  assert.deepEqual([...unirFavoritos(new Set(["b"]), new Set(["a", "b"]))].sort(), ["a", "b"]);
  const memoria = almacenamiento();
  guardarFavoritos(memoria, new Set(["b", "a"]));
  assert.equal(memoria.datos.get(CLAVE_FAVORITOS), JSON.stringify(["a", "b"]));
});

test("si el navegador bloquea la escritura, conserva la unión en memoria", () => {
  const memoria = almacenamiento({
    "ruta.guardados": JSON.stringify(["corolla-2018"]),
    "ruta.gustados": JSON.stringify(["spark-2014"]),
  });
  memoria.setItem = () => { throw new Error("Cuota llena"); };

  assert.deepEqual([...leerFavoritos(memoria)].sort(), ["corolla-2018", "spark-2014"]);
  assert.equal(memoria.datos.has("ruta.guardados"), true);
});
