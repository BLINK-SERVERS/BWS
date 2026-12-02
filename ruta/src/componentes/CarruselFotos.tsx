import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import type { Foto } from "../tipos";
import { Icono } from "./Icono";

interface CarruselFotosProps {
  fotos: Foto[];
  titulo: string;
  clave: string;
}

export function CarruselFotos({ fotos, titulo, clave }: CarruselFotosProps) {
  const [activa, setActiva] = useState(0);
  const inicioRef = useRef<{ x: number; y: number; puntero: number } | null>(null);
  const regionId = useId();
  const pistaId = `${regionId}-pista`;
  const total = fotos.length;

  useEffect(() => setActiva(0), [clave]);
  useEffect(() => {
    if (activa >= total) setActiva(0);
  }, [activa, total]);

  function mover(direccion: number) {
    if (total < 2) return;
    setActiva((actual) => (actual + direccion + total) % total);
  }

  function alPresionarTecla(event: KeyboardEvent<HTMLElement>) {
    if (total < 2) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      mover(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      mover(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiva(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiva(total - 1);
    }
  }

  function alPresionarPuntero(event: PointerEvent<HTMLElement>) {
    if (total < 2 || event.button !== 0) return;
    inicioRef.current = { x: event.clientX, y: event.clientY, puntero: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function alSoltarPuntero(event: PointerEvent<HTMLElement>) {
    const inicio = inicioRef.current;
    inicioRef.current = null;
    if (!inicio || inicio.puntero !== event.pointerId || total < 2) return;
    const diferenciaX = event.clientX - inicio.x;
    const diferenciaY = event.clientY - inicio.y;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (Math.abs(diferenciaX) < 40 || Math.abs(diferenciaX) <= Math.abs(diferenciaY)) return;
    mover(diferenciaX < 0 ? 1 : -1);
  }

  if (total === 0) return null;

  return (
    <section
      id={regionId}
      className="carrusel"
      role="region"
      aria-roledescription="carrusel"
      aria-label={`Fotos de ${titulo}`}
      tabIndex={0}
      onKeyDown={alPresionarTecla}
      onPointerDown={alPresionarPuntero}
      onPointerUp={alSoltarPuntero}
      onPointerCancel={() => { inicioRef.current = null; }}
    >
      <div id={pistaId} className="carrusel__pista" style={{ transform: `translate3d(-${activa * 100}%, 0, 0)` }}>
        {fotos.map((foto, indice) => (
          <div
            key={`${clave}-${foto.src}-${indice}`}
            className="carrusel__diapositiva"
            role="group"
            aria-roledescription="diapositiva"
            aria-label={`${indice + 1} de ${total}`}
            aria-hidden={indice !== activa}
            inert={indice !== activa}
          >
            <img src={foto.src} srcSet={foto.srcSet} sizes="(max-width: 48rem) 100vw, 46rem" alt={indice === activa ? foto.alt : ""} loading="lazy" decoding="async" />
          </div>
        ))}
      </div>

      {fotos[activa]?.demostracion && <span className="etiqueta etiqueta--neutral carrusel__demo">Foto de demostración</span>}

      {total > 1 && (
        <>
          <button className="boton-icono boton-icono--flotante carrusel__anterior" type="button" onClick={() => mover(-1)} aria-label="Foto anterior" aria-controls={pistaId}>
            <Icono nombre="flecha-izquierda" />
          </button>
          <button className="boton-icono boton-icono--flotante carrusel__siguiente" type="button" onClick={() => mover(1)} aria-label="Foto siguiente" aria-controls={pistaId}>
            <Icono nombre="flecha-derecha" />
          </button>
        </>
      )}
      <span className="carrusel__contador" role="status" aria-live="polite" aria-atomic="true">
        <span className="sr-only">Foto </span>{activa + 1} / {total}
      </span>
    </section>
  );
}
