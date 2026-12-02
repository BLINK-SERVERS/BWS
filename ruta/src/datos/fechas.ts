const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
const ZONA = "America/Caracas";

export type Reloj = () => Date;

interface PartesCaracas {
  anio: number;
  mes: number;
  dia: number;
  hora: string;
  minuto: string;
}

const formatoPartes = new Intl.DateTimeFormat("es-VE", {
  timeZone: ZONA,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function partesEnCaracas(fecha: Date): PartesCaracas {
  const partes = formatoPartes.formatToParts(fecha);
  const valor = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((parte) => parte.type === tipo)?.value ?? "";
  return {
    anio: Number(valor("year")),
    mes: Number(valor("month")),
    dia: Number(valor("day")),
    hora: valor("hour").padStart(2, "0"),
    minuto: valor("minute").padStart(2, "0"),
  };
}

function fechaLocal(partes: PartesCaracas): Date {
  return new Date(Date.UTC(partes.anio, partes.mes - 1, partes.dia));
}

function mismaFecha(a: Date, b: Date): boolean {
  return fechaLocal(partesEnCaracas(a)).getTime() === fechaLocal(partesEnCaracas(b)).getTime();
}

function inicioDeSemana(fecha: Date): number {
  const lunes = fechaLocal(partesEnCaracas(fecha));
  const dia = lunes.getUTCDay() || 7;
  lunes.setUTCDate(lunes.getUTCDate() - dia + 1);
  return lunes.getTime();
}

function dosDigitos(valor: number): string {
  return String(valor).padStart(2, "0");
}

export function formatearFechaRelativa(publicadoEn: string, reloj: Reloj = () => new Date()): string {
  const publicacion = new Date(publicadoEn);
  const ahora = reloj();
  if (Number.isNaN(publicacion.getTime()) || Number.isNaN(ahora.getTime())) {
    throw new RangeError("La fecha no es válida.");
  }

  const transcurrido = Math.max(0, ahora.getTime() - publicacion.getTime());
  if (transcurrido < HORA) return "hace menos de 1 h";
  if (transcurrido < DIA) return `hace ${Math.floor(transcurrido / HORA)} h`;

  const partesPublicacion = partesEnCaracas(publicacion);
  const partesAhora = partesEnCaracas(ahora);
  const fechaPublicacion = fechaLocal(partesPublicacion);
  const fechaAyer = fechaLocal(partesAhora);
  fechaAyer.setUTCDate(fechaAyer.getUTCDate() - 1);
  const hora = `${partesPublicacion.hora}:${partesPublicacion.minuto}`;

  if (fechaPublicacion.getTime() === fechaAyer.getTime()) return `ayer a las ${hora}`;

  if (inicioDeSemana(publicacion) === inicioDeSemana(ahora)) {
    const dias = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
    return `${dias[fechaPublicacion.getUTCDay()]} a las ${hora}`;
  }

  const fechaCorta = `${dosDigitos(partesPublicacion.dia)}/${dosDigitos(partesPublicacion.mes)}`;
  if (partesPublicacion.anio === partesAhora.anio && partesPublicacion.mes === partesAhora.mes) {
    return fechaCorta;
  }
  return `${fechaCorta}/${partesPublicacion.anio}`;
}

export function esMismoDiaLocal(a: Date, b: Date): boolean {
  return mismaFecha(a, b);
}
