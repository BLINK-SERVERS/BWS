import type { Historia } from "../tipos";
import { vehiculosDemo } from "./vehiculos.ts";

const referencia = Date.now();
const DOCE_HORAS = 12 * 60 * 60 * 1000;

function isoHace(horas: number): string {
  return new Date(referencia - horas * 60 * 60 * 1000).toISOString();
}

function historia(id: string, vendedorId: string, vehiculoId: string, hace: number): Historia {
  const publicadoEn = isoHace(hace);
  return {
    id,
    vendedorId,
    vehiculoId,
    miniatura: { ...vehiculosDemo.find((vehiculo) => vehiculo.id === vehiculoId)!.fotos[0] },
    publicadoEn,
    expiraEn: new Date(Date.parse(publicadoEn) + DOCE_HORAS).toISOString(),
  };
}

export const historiasDemo: Historia[] = [
  historia("historia-andres", "andres-perez", "corolla-2018", 0.75),
  historia("historia-autos-nova", "autos-nova", "sportage-2021", 2.5),
  historia("historia-maria", "maria-rodriguez", "explorer-2016", 5),
  historia("historia-luis", "luis-mendoza", "spark-2014", 11.5),
  historia("historia-diego", "diego-salcedo", "grand-cherokee-2020", 13),
];

export function filtrarHistoriasActivas(historias: Historia[], ahora: Date): Historia[] {
  const instante = ahora.getTime();
  return historias.filter((item) => {
    const publicacion = Date.parse(item.publicadoEn);
    const expiracion = Date.parse(item.expiraEn);
    return Number.isFinite(publicacion)
      && Number.isFinite(expiracion)
      && expiracion - publicacion === DOCE_HORAS
      && publicacion <= instante
      && instante < expiracion;
  });
}
