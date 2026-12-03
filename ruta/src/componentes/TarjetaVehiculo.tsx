import { useId } from "react";
import type { Vehiculo } from "../tipos";
import { formatearKilometraje, formatearPrecio } from "../datos/filtros";
import { formatearFechaRelativa } from "../datos/fechas";
import { combustibleDe, transmisionDe, ubicacionDe } from "../datos/social";
import { CarruselFotos } from "./CarruselFotos";
import { Icono } from "./Icono";

interface TarjetaVehiculoProps {
  vehiculo: Vehiculo;
  favorito: boolean;
  onFavorito: (id: string) => void;
}

const formatoFechaCompleta = new Intl.DateTimeFormat("es-VE", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "America/Caracas",
});

export function TarjetaVehiculo({ vehiculo, favorito, onFavorito }: TarjetaVehiculoProps) {
  const tituloId = useId();
  const titulo = `${vehiculo.marca} ${vehiculo.modelo} ${vehiculo.anio}`;
  const mostrarPrecioAnterior = vehiculo.precioAnterior !== undefined && vehiculo.precioAnterior > vehiculo.precio;
  const usuario = vehiculo.vendedor.usuario;

  return (
    <article className="tarjeta-vehiculo" aria-labelledby={tituloId}>
      <div className="tarjeta-vehiculo__media">
        <CarruselFotos fotos={vehiculo.fotos} titulo={titulo} clave={vehiculo.id} />
      </div>

      <div className="tarjeta-vehiculo__cuerpo">
        <div className="tarjeta-vehiculo__encabezado">
          <h3 id={tituloId}><a href={`#/auto/${vehiculo.id}`}>{titulo}</a></h3>
          <button
            className={`boton-icono tarjeta-vehiculo__corazon ${favorito ? "is-active" : ""}`}
            type="button"
            onClick={() => onFavorito(vehiculo.id)}
            aria-pressed={favorito}
            aria-label={favorito ? `Quitar ${titulo} de favoritos` : `Dar me gusta y guardar ${titulo}`}
          >
            <Icono nombre="corazon" tamano={24} />
          </button>
        </div>

        <p className="tarjeta-vehiculo__usuario">
          {usuario ? `@${usuario}` : vehiculo.vendedor.nombre}
          {vehiculo.vendedor.verificado && (
            <span className="verificado" title="Identidad verificada">
              <Icono nombre="verificado" tamano={16} />
              <span className="sr-only">Identidad verificada</span>
            </span>
          )}
          <time dateTime={vehiculo.publicadoEn} title={formatoFechaCompleta.format(new Date(vehiculo.publicadoEn))}>
            {formatearFechaRelativa(vehiculo.publicadoEn)}
          </time>
        </p>

        <p className="tarjeta-vehiculo__precio">
          {mostrarPrecioAnterior && (
            <span className="tarjeta-vehiculo__precio-anterior">
              <span className="sr-only">Precio anterior: </span>
              <del>{formatearPrecio(vehiculo.precioAnterior!)}</del>
            </span>
          )}
          <strong>{formatearPrecio(vehiculo.precio)}</strong>
        </p>

        <ul className="tarjeta-vehiculo__datos" aria-label="Datos del vehículo">
          <li>{vehiculo.anio}</li>
          <li>{formatearKilometraje(vehiculo.kilometraje)}</li>
          <li>{transmisionDe(vehiculo)}</li>
          <li>{combustibleDe(vehiculo)}</li>
        </ul>

        <p className="tarjeta-vehiculo__ubicacion">
          <Icono nombre="ubicacion" tamano={17} />
          {ubicacionDe(vehiculo)}
        </p>
        <p className="tarjeta-vehiculo__texto">{vehiculo.descripcion}</p>
      </div>
    </article>
  );
}
