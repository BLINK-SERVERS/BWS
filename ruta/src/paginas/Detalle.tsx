import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Vehiculo } from "../tipos";
import { formatearKilometraje, formatearPrecio } from "../datos/filtros";
import { formatearFechaRelativa } from "../datos/fechas";
import {
  combustibleDe,
  condicionDe,
  esVehiculoSocial,
  etiquetaOrigen,
  transmisionDe,
  tipoDe,
  ubicacionDe,
  useDetalleSocial,
  useFavoritosSociales,
} from "../datos/social";
import { Dialogo } from "../componentes/Dialogo";
import { Icono } from "../componentes/Icono";
import { TarjetaVehiculo } from "../componentes/TarjetaVehiculo";

interface DetalleProps {
  vehiculo?: Vehiculo;
  similares: Vehiculo[];
  favoritos: Set<string>;
  onFavorito: (id: string) => void;
  onChatear: (vehiculoId: string) => void;
  onAviso: (mensaje: string) => void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function idDeRuta(): string | null {
  const ruta = window.location.hash.slice(1).split("?")[0];
  if (!ruta.startsWith("/auto/")) return null;
  try {
    return decodeURIComponent(ruta.slice("/auto/".length));
  } catch {
    return null;
  }
}

export function Detalle({ vehiculo, similares, favoritos, onFavorito, onChatear, onAviso }: DetalleProps) {
  const [fotoActiva, setFotoActiva] = useState(0);
  const [zoomAbierto, setZoomAbierto] = useState(false);
  const [cierreAbierto, setCierreAbierto] = useState(false);
  const [cierreSolicitado, setCierreSolicitado] = useState(false);
  const [reporteAbierto, setReporteAbierto] = useState(false);
  const id = idDeRuta() ?? vehiculo?.id ?? null;
  const idSocial = id && UUID.test(id) ? id : null;
  const detalle = useDetalleSocial(idSocial);
  const vehiculoActual = detalle.publicacion ?? vehiculo;
  const lista = useMemo(() => [vehiculoActual, ...similares].filter((item): item is Vehiculo => Boolean(item)), [vehiculoActual, similares]);
  const { favoritoDe, alternar, sincronizar, pendientes, error: errorFavorito } = useFavoritosSociales(lista, favoritos, onFavorito);

  useEffect(() => {
    if (detalle.publicacion) sincronizar([detalle.publicacion]);
  }, [detalle.publicacion, sincronizar]);

  useEffect(() => {
    setFotoActiva(0);
    setZoomAbierto(false);
    setCierreAbierto(false);
    setCierreSolicitado(false);
    setReporteAbierto(false);
  }, [vehiculoActual?.id]);

  const totalFotos = vehiculoActual?.fotos.length ?? 0;

  useEffect(() => {
    if (!zoomAbierto || totalFotos === 0) return;
    function moverFoto(event: KeyboardEvent) {
      if (event.key === "ArrowRight") setFotoActiva((actual) => (actual + 1) % totalFotos);
      if (event.key === "ArrowLeft") setFotoActiva((actual) => (actual - 1 + totalFotos) % totalFotos);
    }
    window.addEventListener("keydown", moverFoto);
    return () => window.removeEventListener("keydown", moverFoto);
  }, [zoomAbierto, totalFotos]);

  if (!vehiculoActual) {
    if (detalle.cargando) {
      return <section className="estado-vacio estado-vacio--pagina" role="status"><span className="estado-vacio__icono"><Icono nombre="buscar" tamano={34} /></span><h1>Cargando publicación…</h1></section>;
    }
    if (detalle.error && detalle.error.estado !== 404) {
      return (
        <section className="estado-vacio estado-vacio--pagina">
          <span className="estado-vacio__icono"><Icono nombre="info" tamano={34} /></span>
          <h1>No pudimos cargar la publicación.</h1>
          <p>{detalle.error.message}</p>
          <button className="boton boton--primario" type="button" onClick={detalle.reintentar}>Reintentar</button>
          <a className="boton boton--secundario" href="#/">Volver a explorar</a>
        </section>
      );
    }
    return (
      <section className="estado-vacio estado-vacio--pagina">
        <span className="estado-vacio__icono"><Icono nombre="info" tamano={34} /></span>
        <h1>No encontramos esa publicación.</h1>
        <p>Puede que el vendedor la haya retirado o que el enlace esté incompleto.</p>
        <a className="boton boton--primario" href="#/">Volver a explorar</a>
      </section>
    );
  }

  const vehiculoMostrado = vehiculoActual;
  const foto = vehiculoMostrado.fotos[fotoActiva];
  const titulo = `${vehiculoMostrado.marca} ${vehiculoMostrado.modelo} ${vehiculoMostrado.anio}`;
  const favorito = favoritoDe(vehiculoMostrado.id);
  const real = esVehiculoSocial(vehiculoMostrado);
  const mostrarPrecioAnterior = vehiculoMostrado.precioAnterior !== undefined && vehiculoMostrado.precioAnterior > vehiculoMostrado.precio;

  function cambiarFoto(direccion: number) {
    if (totalFotos < 1) return;
    setFotoActiva((actual) => (actual + direccion + totalFotos) % totalFotos);
  }

  async function compartir() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      onAviso("Enlace copiado.");
    } catch {
      onAviso("No pudimos copiar el enlace. Cópialo desde la barra del navegador.");
    }
  }

  function solicitarCierre(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCierreSolicitado(true);
    setCierreAbierto(false);
    onAviso("Cierre registrado en este prototipo. El envío al vendedor se conectará al backend.");
  }

  return (
    <div className="pagina detalle">
      <nav className="migas" aria-label="Ruta de navegación">
        <a href="#/"><Icono nombre="flecha-izquierda" tamano={17} />Explorar</a>
        <span>/</span>
        <span>{vehiculoMostrado.marca} {vehiculoMostrado.modelo}</span>
      </nav>

      {detalle.error && <div className="aviso-demo" role="alert"><Icono nombre="info" /><p>{detalle.error.message}</p><button className="boton boton--secundario" type="button" onClick={detalle.reintentar}>Reintentar</button></div>}
      {detalle.cargando && <p role="status">Actualizando publicación…</p>}

      <div className="detalle__principal">
        <section className="galeria" aria-label={`Galería de ${titulo}`}>
          {foto ? (
            <>
              <div className="galeria__principal">
                <button type="button" onClick={() => setZoomAbierto(true)} aria-label={`Ampliar foto ${fotoActiva + 1} de ${totalFotos}`}>
                  <img src={foto.src} srcSet={foto.srcSet} sizes="(max-width: 840px) 100vw, 60vw" alt={foto.alt} />
                </button>
                <span className="galeria__contador"><Icono nombre="imagen" tamano={16} />{fotoActiva + 1} / {totalFotos}</span>
                <button className="boton-icono boton-icono--flotante galeria__expandir" type="button" onClick={() => setZoomAbierto(true)} aria-label="Ampliar galería"><Icono nombre="expandir" /></button>
                {totalFotos > 1 && (
                  <div className="galeria__flechas">
                    <button className="boton-icono boton-icono--flotante" type="button" onClick={() => cambiarFoto(-1)} aria-label="Foto anterior"><Icono nombre="flecha-izquierda" /></button>
                    <button className="boton-icono boton-icono--flotante" type="button" onClick={() => cambiarFoto(1)} aria-label="Foto siguiente"><Icono nombre="flecha-derecha" /></button>
                  </div>
                )}
              </div>
              {totalFotos > 1 && (
                <div className="galeria__miniaturas" role="group" aria-label="Elegir foto">
                  {vehiculoMostrado.fotos.map((miniatura, indice) => (
                    <button key={`${miniatura.src}-${indice}`} className={indice === fotoActiva ? "is-active" : ""} type="button" onClick={() => setFotoActiva(indice)} aria-pressed={indice === fotoActiva} aria-label={`Ver foto ${indice + 1}`}>
                      <img src={miniatura.src} srcSet={miniatura.srcSet} sizes="120px" alt="" />
                    </button>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="galeria__principal"><section className="estado-vacio"><Icono nombre="imagen" tamano={34} /><h2>El vendedor no agregó fotos.</h2></section></div>
          )}
        </section>

        <aside className="detalle__resumen" aria-labelledby="titulo-vehiculo">
          <div className="detalle__insignias">
            {!real && <span className="etiqueta etiqueta--neutral">{etiquetaOrigen(vehiculoMostrado)}</span>}
            {vehiculoMostrado.esNuevo && <span className="etiqueta etiqueta--nuevo">Nuevo</span>}
            {vehiculoMostrado.vendedor.verificado && <span className="etiqueta etiqueta--verificado"><Icono nombre="verificado" tamano={16} />Vendedor verificado</span>}
          </div>
          <h1 id="titulo-vehiculo">{titulo}</h1>
          <div className="detalle__precio">
            {mostrarPrecioAnterior && vehiculoMostrado.precioAnterior !== undefined && (
              <span className="detalle__precio-anterior"><span className="sr-only">Precio anterior: </span><del>{formatearPrecio(vehiculoMostrado.precioAnterior)}</del></span>
            )}
            <span>{formatearPrecio(vehiculoMostrado.precio)}</span>
          </div>
          <p className="detalle__publicada"><time dateTime={vehiculoMostrado.publicadoEn}>Publicado {formatearFechaRelativa(vehiculoMostrado.publicadoEn)}</time></p>
          <p className="detalle__ubicacion"><Icono nombre="ubicacion" />{ubicacionDe(vehiculoMostrado)}</p>

          <dl className="detalle__datos">
            <div><dt>Año</dt><dd>{vehiculoMostrado.anio}</dd></div>
            <div><dt>Kilometraje</dt><dd>{formatearKilometraje(vehiculoMostrado.kilometraje)}</dd></div>
            <div><dt>Transmisión</dt><dd>{transmisionDe(vehiculoMostrado)}</dd></div>
            <div><dt>Combustible</dt><dd>{combustibleDe(vehiculoMostrado)}</dd></div>
            <div><dt>Carrocería</dt><dd>{tipoDe(vehiculoMostrado)}</dd></div>
            <div><dt>Condición</dt><dd>{condicionDe(vehiculoMostrado)}</dd></div>
          </dl>

          <div className="detalle__acciones">
            <button className="boton boton--primario boton--ancho" type="button" onClick={() => real ? onChatear(vehiculoMostrado.id) : onAviso("Los ejemplos no están a la venta y no tienen chat. Publica un carro real para conversar.")} disabled={!real}><Icono nombre="chat" tamano={20} />{real ? `Chatear con ${vehiculoMostrado.vendedor.nombre.split(" ")[0]}` : "Ejemplo sin chat"}</button>
            <div className="detalle__acciones-secundarias">
              <button className={`boton boton--secundario detalle__favorito ${favorito ? "is-active" : ""}`} type="button" onClick={() => { void alternar(vehiculoMostrado.id); }} disabled={pendientes.has(vehiculoMostrado.id)} aria-pressed={favorito}>
                <Icono nombre="corazon" tamano={19} />
                <span>{favorito ? "En favoritos" : "Guardar y dar me gusta"}</span>
              </button>
              <button className="boton boton--secundario boton--icono-texto" type="button" onClick={compartir}><Icono nombre="compartir" tamano={19} /><span className="sr-only">Compartir publicación</span></button>
            </div>
            {errorFavorito && <p className="campo__error" role="alert">{errorFavorito}</p>}
            <button className="boton boton--terciario boton--ancho" type="button" onClick={() => setCierreAbierto(true)} disabled={cierreSolicitado}><Icono nombre="cierre" tamano={19} />{cierreSolicitado ? "Cierre propuesto" : "Proponer un cierre"}</button>
          </div>

          <div className="vendedor">
            <span className="avatar avatar--grande">{vehiculoMostrado.vendedor.iniciales}</span>
            <div>
              <strong>{vehiculoMostrado.vendedor.nombre}</strong>
              {vehiculoMostrado.vendedor.usuario && <span>@{vehiculoMostrado.vendedor.usuario}</span>}
              <span>{vehiculoMostrado.vendedor.tipo} · Desde {vehiculoMostrado.vendedor.miembroDesde}</span>
            </div>
            {vehiculoMostrado.vendedor.verificado && <span className="verificado" title="Identidad verificada"><Icono nombre="verificado" /><span className="sr-only">Identidad verificada</span></span>}
          </div>
          <div className="aviso-seguridad"><Icono nombre="escudo" /><p><strong>Coordina con cuidado.</strong> Car Market no procesa pagos ni custodia el vehículo. Verifica los documentos antes de acordar una entrega.</p></div>
          <button className="enlace-sutil" type="button" onClick={() => setReporteAbierto(true)}><Icono nombre="bandera" tamano={16} />Reportar publicación</button>
        </aside>
      </div>

      <div className="detalle__informacion">
        <section className="descripcion" aria-labelledby="descripcion-titulo">
          <h2 id="descripcion-titulo">Sobre este carro</h2>
          <p>{vehiculoMostrado.descripcion}</p>
          {vehiculoMostrado.caracteristicas.length > 0 && (
            <>
              <h3>Equipamiento y detalles</h3>
              <ul className="caracteristicas">{vehiculoMostrado.caracteristicas.map((caracteristica) => <li key={caracteristica}><Icono nombre="check" tamano={17} />{caracteristica}</li>)}</ul>
            </>
          )}
        </section>
        <section className="ficha" aria-labelledby="ficha-titulo">
          <h2 id="ficha-titulo">Ficha del vehículo</h2>
          <dl>
            <div><dt>Marca</dt><dd>{vehiculoMostrado.marca}</dd></div>
            <div><dt>Modelo</dt><dd>{vehiculoMostrado.modelo}</dd></div>
            <div><dt>Año</dt><dd>{vehiculoMostrado.anio}</dd></div>
            <div><dt>Color</dt><dd>{vehiculoMostrado.color}</dd></div>
            <div><dt>Combustible</dt><dd>{combustibleDe(vehiculoMostrado)}</dd></div>
            <div><dt>Transmisión</dt><dd>{transmisionDe(vehiculoMostrado)}</dd></div>
            <div><dt>Condición</dt><dd>{condicionDe(vehiculoMostrado)}</dd></div>
            <div><dt>Publicación</dt><dd>{real ? "Publicación" : etiquetaOrigen(vehiculoMostrado)}</dd></div>
          </dl>
        </section>
      </div>

      {similares.length > 0 && (
        <section className="similares" aria-labelledby="similares-titulo">
          <div className="seccion__cabecera"><h2 id="similares-titulo">También puedes explorar</h2><a href="#/">Ver todos <Icono nombre="flecha-derecha" tamano={17} /></a></div>
          <div className="cuadricula-vehiculos cuadricula-vehiculos--similares">
            {similares.slice(0, 3).map((similar) => <TarjetaVehiculo key={similar.id} vehiculo={similar} favorito={favoritoDe(similar.id)} onFavorito={alternar} />)}
          </div>
        </section>
      )}

      {foto && (
        <Dialogo abierto={zoomAbierto} titulo={`${titulo} · Foto ${fotoActiva + 1}`} onCerrar={() => setZoomAbierto(false)} variante="zoom">
          <div className="zoom" onKeyDown={(event) => event.key === "ArrowRight" && cambiarFoto(1)}>
            <img src={foto.src} srcSet={foto.srcSet} sizes="95vw" alt={foto.alt} />
            {totalFotos > 1 && <div className="zoom__controles"><button className="boton boton--secundario" type="button" onClick={() => cambiarFoto(-1)}><Icono nombre="flecha-izquierda" />Anterior</button><span>{fotoActiva + 1} de {totalFotos}</span><button className="boton boton--secundario" type="button" onClick={() => cambiarFoto(1)}>Siguiente<Icono nombre="flecha-derecha" /></button></div>}
          </div>
        </Dialogo>
      )}

      <Dialogo abierto={cierreAbierto} titulo="Proponer un cierre" descripcion="Acuerden una fecha y un lugar seguro antes de entregar el carro." onCerrar={() => setCierreAbierto(false)}>
        <form className="formulario formulario--dialogo" onSubmit={solicitarCierre}>
          <div className="aviso-demo"><Icono nombre="info" /><p>En este prototipo la propuesta queda registrada sólo en esta pantalla. Todavía no se envía al vendedor.</p></div>
          <label className="campo"><span>Fecha y hora propuesta</span><input type="datetime-local" name="fecha" required data-autofocus /></label>
          <label className="campo"><span>Lugar o referencia</span><input name="lugar" maxLength={120} placeholder="Ej. sector La Lago, centro comercial" required /></label>
          <label className="campo"><span>Nota para el vendedor</span><textarea name="nota" rows={3} maxLength={500} placeholder="Indica si llevarás a tu mecánico o necesitas coordinar la entrega." /></label>
          <button className="boton boton--primario boton--ancho" type="submit">Registrar propuesta</button>
        </form>
      </Dialogo>

      <Dialogo abierto={reporteAbierto} titulo="Reportar publicación" descripcion="Cuéntanos qué problema encontraste." onCerrar={() => setReporteAbierto(false)}>
        <form className="formulario formulario--dialogo" onSubmit={(event) => { event.preventDefault(); setReporteAbierto(false); onAviso("Reporte registrado en este prototipo. La moderación se conectará al backend."); }}>
          <label className="campo"><span>Motivo</span><select name="motivo" required data-autofocus><option value="">Elige un motivo</option><option>Información engañosa</option><option>Vehículo no disponible</option><option>Fotos inadecuadas</option><option>Posible fraude</option><option>Otro</option></select></label>
          <label className="campo"><span>Detalles</span><textarea name="detalles" rows={4} maxLength={800} placeholder="Agrega el contexto necesario para revisarlo." required /></label>
          <button className="boton boton--primario boton--ancho" type="submit">Enviar reporte de demostración</button>
        </form>
      </Dialogo>
    </div>
  );
}
