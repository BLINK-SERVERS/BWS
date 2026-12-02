import { useCallback, useEffect, useMemo, useState } from "react";
import type { Historia, Vehiculo } from "../tipos";
import { filtrarHistoriasActivas, historiasDemo } from "../datos/historias";
import { formatearFechaRelativa } from "../datos/fechas";
import { esHistoriaSocial } from "../datos/social";
import { Dialogo } from "./Dialogo";
import { Icono } from "./Icono";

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
    function alPresionarTecla(event: KeyboardEvent) {
      if (total < 2) return;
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
  }, [abierto, onAnterior, onSiguiente, total]);

  if (!historia) return null;

  const real = esHistoriaSocial(historia);
  const vehiculo = vehiculoDeHistoria(historia, vehiculos);
  const vendedor = vendedorDeHistoria(historia, vehiculos);
  const nombre = vendedor?.nombre ?? "Vendedor";
  const publicacionId = real ? historia.publicacionId : historia.vehiculoId;

  return (
    <Dialogo
      abierto={abierto}
      titulo={`Historia de ${nombre}`}
      descripcion={real ? "Esta historia caduca 12 horas después de publicarse." : "Historia de demostración. Dura 12 horas."}
      onCerrar={onCerrar}
      clase="dialogo__panel--historia"
    >
      <div className="visor-historia">
        {!real && <span className="etiqueta etiqueta--neutral visor-historia__demo">Demostración</span>}
        <img src={historia.miniatura.src} srcSet={historia.miniatura.srcSet} sizes="min(90vw, 26rem)" alt={historia.miniatura.alt} />
        {total > 1 && (
          <>
            <button className="boton-icono boton-icono--flotante visor-historia__anterior" type="button" onClick={onAnterior} aria-label="Historia anterior"><Icono nombre="flecha-izquierda" /></button>
            <button className="boton-icono boton-icono--flotante visor-historia__siguiente" type="button" onClick={onSiguiente} aria-label="Historia siguiente"><Icono nombre="flecha-derecha" /></button>
          </>
        )}
        <div className="visor-historia__pie">
          <div>
            <strong>{vehiculo ? `${vehiculo.marca} ${vehiculo.modelo} ${vehiculo.anio}` : real ? "Publicación vinculada" : "Publicación de demostración"}</strong>
            <span>Publicada {formatearFechaRelativa(historia.publicadoEn)}</span>
          </div>
          {publicacionId && <a className="boton boton--secundario" href={`#/auto/${encodeURIComponent(publicacionId)}`} onClick={onCerrar}>Ver carro</a>}
        </div>
        {total > 1 && <span className="sr-only" role="status" aria-live="polite">Historia {indice + 1} de {total}</span>}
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
      return activas[(posicion + 1) % activas.length]?.id ?? null;
    });
  }, [activas]);

  return (
    <section className="historias" aria-labelledby="titulo-historias">
      <div className="historias__cabecera">
        <h2 id="titulo-historias">Historias</h2>
        <p>Caducan a las 12 h</p>
      </div>
      {cargando && <p role="status">Cargando historias…</p>}
      {error && (
        <div className="aviso-demo" role="alert">
          <Icono nombre="info" />
          <p>{error}</p>
          {onReintentar && <button className="boton boton--secundario" type="button" onClick={onReintentar}>Reintentar</button>}
        </div>
      )}
      {activas.length > 0 ? (
        <ul className="historias__lista" aria-label="Historias activas">
          {activas.map((item) => {
            const real = esHistoriaSocial(item);
            const nombre = vendedorDeHistoria(item, vehiculos)?.nombre ?? "Vendedor";
            return (
              <li key={item.id}>
                <button className="historia" type="button" onClick={() => setSeleccionada(item.id)} aria-label={`Ver historia de ${nombre}`}>
                  <span className="historia__miniatura"><img src={item.miniatura.src} srcSet={item.miniatura.srcSet} sizes="64px" alt="" /></span>
                  <span className="historia__nombre">{nombre.split(" ")[0]}</span>
                  <small>{real ? "12 h" : "Demostración"}</small>
                </button>
              </li>
            );
          })}
        </ul>
      ) : !cargando && !error && <p className="historias__vacia">No hay historias activas.</p>}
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
