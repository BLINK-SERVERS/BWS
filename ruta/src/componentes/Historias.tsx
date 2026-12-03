import { useCallback, useEffect, useMemo, useState } from "react";
import type { Historia, Vehiculo } from "../tipos";
import { filtrarHistoriasActivas, historiasDemo } from "../datos/historias";
import { formatearFechaRelativa } from "../datos/fechas";
import { formatearPrecio } from "../datos/filtros";
import { esHistoriaSocial } from "../datos/social";
import { Dialogo } from "./Dialogo";
import { Icono } from "./Icono";

const DURACION_ACTUALIZACION_MS = 30_000;

interface HistoriasProps {
  vehiculos: Vehiculo[];
  historias?: Historia[];
  cargando?: boolean;
  error?: string;
  onReintentar?: () => void;
}

interface VisorHistoriaProps {
  historia?: Historia;
  vehiculos: Vehiculo[];
  indice: number;
  total: number;
  onAnterior: () => void;
  onSiguiente: () => void;
  onCerrar: () => void;
}

function vendedorDeHistoria(historia: Historia | undefined, vehiculos: Vehiculo[]) {
  if (!historia) return undefined;
  if (esHistoriaSocial(historia)) {
    return {
      id: historia.usuario.id,
      nombre: historia.usuario.nombre,
      usuario: historia.usuario.usuario,
      tipo: historia.usuario.rol === "concesionario" ? "Concesionario" : "Particular",
      verificado: historia.usuario.verificado,
      iniciales: "",
      miembroDesde: "",
    };
  }
  return vehiculos.find((vehiculo) => vehiculo.id === historia.vehiculoId)?.vendedor
    ?? vehiculos.find((vehiculo) => vehiculo.vendedor.id === historia.vendedorId)?.vendedor;
}

function vehiculoDeHistoria(historia: Historia, vehiculos: Vehiculo[]) {
  const id = esHistoriaSocial(historia) ? historia.publicacionId : historia.vehiculoId;
  return id ? vehiculos.find((vehiculo) => vehiculo.id === id) : undefined;
}

function VisorHistoria({ historia, vehiculos, indice, total, onAnterior, onSiguiente, onCerrar }: VisorHistoriaProps) {
  const abierto = Boolean(historia);

  useEffect(() => {
    if (!abierto) return;
    const temporizador = window.setTimeout(onSiguiente, DURACION_ACTUALIZACION_MS);
    return () => window.clearTimeout(temporizador);
  }, [abierto, historia?.id, onSiguiente]);

  useEffect(() => {
    if (!abierto) return;
    function alPresionarTecla(event: KeyboardEvent) {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        onAnterior();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onSiguiente();
      }
    }
    document.addEventListener("keydown", alPresionarTecla);
    return () => document.removeEventListener("keydown", alPresionarTecla);
  }, [abierto, onAnterior, onSiguiente]);

  if (!historia) return null;

  const real = esHistoriaSocial(historia);
  const vehiculo = vehiculoDeHistoria(historia, vehiculos);
  const vendedor = vendedorDeHistoria(historia, vehiculos);
  const nombre = vendedor?.nombre ?? "Vendedor";
  const publicacionId = real ? historia.publicacionId : historia.vehiculoId;
  const tituloCarro = vehiculo ? `${vehiculo.marca} ${vehiculo.modelo} ${vehiculo.anio}` : "Publicación vinculada";

  return (
    <Dialogo
      abierto={abierto}
      titulo={`Actualización de ${nombre}`}
      descripcion="La foto se muestra 30 segundos y caduca 12 horas después de publicarse."
      onCerrar={onCerrar}
      clase="dialogo__panel--historia"
    >
      <div className="visor-historia">
        <img className="visor-historia__foto" src={historia.miniatura.src} srcSet={historia.miniatura.srcSet} sizes="100vw" alt={historia.miniatura.alt} />

        <div className="visor-historia__superior">
          <div className="visor-historia__progreso" aria-hidden="true"><span key={historia.id} /></div>
          <div className="visor-historia__usuario">
            <span className="avatar avatar--pequeno" aria-hidden="true">{vendedor?.iniciales || nombre.slice(0, 1).toUpperCase()}</span>
            <div>
              <strong>{nombre}</strong>
              {vendedor?.usuario && <span>@{vendedor.usuario}</span>}
            </div>
            {vendedor?.verificado && (
              <span className="verificado" title="Identidad verificada">
                <Icono nombre="verificado" tamano={16} />
                <span className="sr-only">Identidad verificada</span>
              </span>
            )}
            <button className="boton-icono visor-historia__cerrar" type="button" onClick={onCerrar} aria-label="Cerrar actualización"><Icono nombre="cerrar" tamano={20} /></button>
          </div>
        </div>

        <button className="visor-historia__zona visor-historia__zona--anterior" type="button" onClick={onAnterior} aria-label="Actualización anterior" disabled={total < 2} />
        <button className="visor-historia__zona visor-historia__zona--siguiente" type="button" onClick={onSiguiente} aria-label="Siguiente actualización" disabled={total < 2} />

        <div className="visor-historia__detalle">
          <div>
            <strong>{tituloCarro}</strong>
            <span>
              {vehiculo
                ? `${formatearPrecio(vehiculo.precio)} · ${vehiculo.ciudad}, ${vehiculo.sector}`
                : "Publicada en Car Market"}
            </span>
            <small>Publicada {formatearFechaRelativa(historia.publicadoEn)}</small>
          </div>
          {publicacionId && real ? (
            <div className="visor-historia__acciones">
              <a className="boton boton--primario" href={`#/chat?vehiculo=${encodeURIComponent(publicacionId)}`} onClick={onCerrar}>Enviar mensaje</a>
              <a className="boton boton--secundario" href={`#/chat?vehiculo=${encodeURIComponent(publicacionId)}&oferta=1`} onClick={onCerrar}>Enviar oferta</a>
            </div>
          ) : (
            <p className="visor-historia__nota">Este es un ejemplo: el carro no está a la venta y no tiene chat.</p>
          )}
        </div>
        <span className="sr-only" role="status" aria-live="polite">Actualización {indice + 1} de {total}</span>
      </div>
    </Dialogo>
  );
}

export function Historias({ vehiculos, historias, cargando = false, error, onReintentar }: HistoriasProps) {
  const [ahora, setAhora] = useState(() => new Date());
  const [seleccionada, setSeleccionada] = useState<string | null>(null);
  const fuente = historias ?? historiasDemo;
  const activas = useMemo(() => filtrarHistoriasActivas(fuente, ahora), [fuente, ahora]);
  const indice = activas.findIndex((historia) => historia.id === seleccionada);
  const historia = activas[indice];

  useEffect(() => {
    const instante = ahora.getTime();
    const proximosCambios = fuente
      .flatMap((item) => [Date.parse(item.publicadoEn), Date.parse(item.expiraEn)])
      .filter((fecha) => Number.isFinite(fecha) && fecha > instante);
    if (proximosCambios.length === 0) return;
    const espera = Math.max(0, Math.min(...proximosCambios) - instante);
    const temporizador = window.setTimeout(() => setAhora(new Date()), espera);
    return () => window.clearTimeout(temporizador);
  }, [fuente, ahora]);

  useEffect(() => {
    if (seleccionada && !historia) setSeleccionada(null);
  }, [historia, seleccionada]);

  const anterior = useCallback(() => {
    setSeleccionada((actual) => {
      const posicion = activas.findIndex((item) => item.id === actual);
      return activas[(posicion - 1 + activas.length) % activas.length]?.id ?? null;
    });
  }, [activas]);

  const siguiente = useCallback(() => {
    setSeleccionada((actual) => {
      const posicion = activas.findIndex((item) => item.id === actual);
      const destino = activas[posicion + 1];
      return destino ? destino.id : null;
    });
  }, [activas]);

  return (
    <section className="historias" aria-labelledby="titulo-actualizaciones">
      <div className="historias__cabecera">
        <h2 id="titulo-actualizaciones">Actualizaciones</h2>
        <p>Caducan a las 12 h</p>
      </div>
      {cargando && <p role="status">Cargando actualizaciones…</p>}
      {error && (
        <div className="aviso-demo" role="alert">
          <Icono nombre="info" />
          <p>{error}</p>
          {onReintentar && <button className="boton boton--secundario" type="button" onClick={onReintentar}>Reintentar</button>}
        </div>
      )}
      {activas.length > 0 ? (
        <ul className="historias__lista" aria-label="Actualizaciones activas">
          {activas.map((item) => {
            const vendedor = vendedorDeHistoria(item, vehiculos);
            const nombre = vendedor?.nombre ?? "Vendedor";
            return (
              <li key={item.id}>
                <button className="historia" type="button" onClick={() => setSeleccionada(item.id)} aria-label={`Ver actualización de ${nombre}`}>
                  <span className="historia__miniatura"><img src={item.miniatura.src} srcSet={item.miniatura.srcSet} sizes="64px" alt="" /></span>
                  <span className="historia__nombre">{nombre.split(" ")[0]}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : !cargando && !error && <p className="historias__vacia">No hay actualizaciones activas.</p>}
      <VisorHistoria
        historia={historia}
        vehiculos={vehiculos}
        indice={Math.max(0, indice)}
        total={activas.length}
        onAnterior={anterior}
        onSiguiente={siguiente}
        onCerrar={() => setSeleccionada(null)}
      />
    </section>
  );
}
