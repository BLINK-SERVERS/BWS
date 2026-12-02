import test from "node:test";
import assert from "node:assert/strict";
import { filtrarHistoriasActivas, historiasDemo } from "../src/datos/historias.ts";

const miniatura = { src: "/demo.webp", srcSet: "/demo.webp", alt: "Foto de demostración" };

function historia(id, publicada, expira) {
  return { id, vendedorId: "vendedor-demo", miniatura, publicadoEn: publicada, expiraEn: expira };
}

test("las historias demo duran exactamente 12 horas", () => {
  for (const item of historiasDemo) {
    assert.equal(Date.parse(item.expiraEn) - Date.parse(item.publicadoEn), 12 * 60 * 60 * 1000);
    assert.equal(item.miniatura.demostracion, true);
  }
});

test("una historia está activa antes de expirar y no a la hora exacta", () => {
  const item = historia("demo", "2026-11-26T10:00:00.000Z", "2026-11-26T22:00:00.000Z");
  assert.deepEqual(filtrarHistoriasActivas([item], new Date("2026-11-26T21:59:59.999Z")), [item]);
  assert.deepEqual(filtrarHistoriasActivas([item], new Date("2026-11-26T22:00:00.000Z")), []);
});

test("no activa una historia antes de su publicación", () => {
  const item = historia("demo", "2026-11-26T10:00:00.000Z", "2026-11-26T22:00:00.000Z");
  assert.deepEqual(filtrarHistoriasActivas([item], new Date("2026-11-26T09:59:59.999Z")), []);
});

test("descarta historias sin duración exacta de 12 horas o con fechas inválidas", () => {
  const corta = historia("corta", "2026-11-26T10:00:00.000Z", "2026-11-26T21:00:00.000Z");
  const invalida = historia("invalida", "fecha inválida", "2026-11-26T22:00:00.000Z");
  assert.deepEqual(filtrarHistoriasActivas([corta, invalida], new Date("2026-11-26T12:00:00.000Z")), []);
});
