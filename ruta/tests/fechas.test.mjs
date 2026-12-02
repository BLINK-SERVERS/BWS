import test from "node:test";
import assert from "node:assert/strict";
import { formatearFechaRelativa } from "../src/datos/fechas.ts";

function reloj(iso) {
  return () => new Date(iso);
}

test("muestra menos de una hora y horas durante las primeras 24 h", () => {
  const ahora = "2026-11-26T18:00:00.000Z";
  assert.equal(formatearFechaRelativa("2026-11-26T17:30:00.000Z", reloj(ahora)), "hace menos de 1 h");
  assert.equal(formatearFechaRelativa("2026-11-26T16:00:00.000Z", reloj(ahora)), "hace 2 h");
  assert.equal(formatearFechaRelativa("2026-11-26T14:00:00.000Z", reloj(ahora)), "hace 4 h");
});

test("a las 24 h exactas cambia a la fecha relativa del día anterior", () => {
  assert.equal(
    formatearFechaRelativa("2026-11-25T18:00:00.000Z", reloj("2026-11-26T18:00:00.000Z")),
    "ayer a las 14:00",
  );
});

test("la medianoche en Caracas mantiene la prioridad de ayer", () => {
  assert.equal(
    formatearFechaRelativa("2026-11-25T02:30:00.000Z", reloj("2026-11-26T03:00:00.000Z")),
    "ayer a las 22:30",
  );
});

test("ayer tiene prioridad sobre el formato de misma semana", () => {
  assert.equal(
    formatearFechaRelativa("2026-11-29T03:00:00.000Z", reloj("2026-11-30T03:00:00.000Z")),
    "ayer a las 23:00",
  );
});

test("usa el día de la semana dentro de la semana de lunes a domingo", () => {
  assert.equal(
    formatearFechaRelativa("2026-11-23T16:00:00.000Z", reloj("2026-11-25T18:00:00.000Z")),
    "lunes a las 12:00",
  );
});

test("el cambio de semana y de mes usa la fecha correspondiente", () => {
  assert.equal(
    formatearFechaRelativa("2026-11-27T16:00:00.000Z", reloj("2026-11-30T16:00:00.000Z")),
    "27/11",
  );
  assert.equal(
    formatearFechaRelativa("2026-11-02T16:00:00.000Z", reloj("2026-11-30T16:00:00.000Z")),
    "02/11",
  );
  assert.equal(
    formatearFechaRelativa("2026-11-28T16:00:00.000Z", reloj("2026-12-01T16:00:00.000Z")),
    "28/11/2026",
  );
});

test("calcula el día y la hora en America/Caracas", () => {
  assert.equal(
    formatearFechaRelativa("2026-03-09T23:30:00.000Z", reloj("2026-03-10T02:00:00.000Z")),
    "hace 2 h",
  );
  assert.equal(
    formatearFechaRelativa("2026-03-09T01:30:00.000Z", reloj("2026-03-10T02:00:00.000Z")),
    "ayer a las 21:30",
  );
});
