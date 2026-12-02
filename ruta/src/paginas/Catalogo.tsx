import { useEffect, useMemo, useState } from "react";
import type { Filtros, Orden, Vehiculo } from "../tipos";
import { aplicarFiltros, contarFiltros, filtrosIniciales, ordenarVehiculos } from "../datos/filtros";
import { historiasDemo } from "../datos/historias";
import { esVehiculoSocial, useFavoritosSociales, useFeedSocial } from "../datos/social";
import { Dialogo } from "../componentes/Dialogo";
import { Historias } from "../componentes/Historias";
import { Icono } from "../componentes/Icono";
import { PanelFiltros } from "../componentes/PanelFiltros";
import { TarjetaVehiculo } from "../componentes/TarjetaVehiculo";

interface CatalogoProps {
  vehiculos: Vehiculo[];
  favoritos: Set<string>;
  onFavorito: (id: string) => void;
}

export function Catalogo({ vehiculos, favoritos, onFavorito }: CatalogoProps) {
  const [filtros, setFiltros] = useState<Filtros>(filtrosIniciales);
  const [consultaApi, setConsultaApi] = useState("");
  const [desde, setDesde] = useState("");
  const [orden, setOrden] = useState<Orden>("recientes");
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const cantidadFiltros = contarFiltros(filtros) + (desde ? 1 : 0);
  const precioMax = filtros.precioMax === "" || !Number.isFinite(Number(filtros.precioMax)) || Number(filtros.precioMax) <= 0
    ? null
    : Number(filtros.precioMax);

  useEffect(() => {
    const temporizador = window.setTimeout(() => setConsultaApi(filtros.consulta), 250);
    return () => window.clearTimeout(temporizador);
  }, [filtros.consulta]);

  const feed = useFeedSocial({ q: consultaApi, marca: filtros.marca, ciudad: filtros.ciudad, precioMax, desde });
  const ejemplos = useMemo(() => vehiculos.filter((vehiculo) => !esVehiculoSocial(vehiculo)), [vehiculos]);
  const todos = useMemo(() => [...feed.publicaciones, ...ejemplos], [feed.publicaciones, ejemplos]);
  const { favoritoDe, alternar, sincronizar, error: errorFavorito } = useFavoritosSociales(todos, favoritos, onFavorito);
  const historias = useMemo(() => [...feed.historias, ...historiasDemo], [feed.historias]);

  useEffect(() => sincronizar(feed.publicaciones), [feed.publicaciones, sincronizar]);

  const filtrosDemo: Filtros = {
    ...filtros,
    modelo: "",
    combustible: "",
    transmision: "",
    condicion: "",
    vendedor: "",
    precioMin: "",
    anioMin: "",
    anioMax: "",
    kmMax: "",
    verificado: false,
  };
  const demostraciones = ordenarVehiculos(aplicarFiltros(ejemplos, filtrosDemo), orden);
  const publicaciones = ordenarVehiculos(feed.publicaciones, orden);
  const hayBusqueda = filtros.consulta !== "" || cantidadFiltros > 0;
  const hayLocales = ejemplos.some((vehiculo) => vehiculo.origen === "dispositivo");

  function limpiar() {
    setFiltros(filtrosIniciales);
    setDesde("");
  }

  return (
    <div className="pagina catalogo">
      <section className="buscador__campo" aria-label="Buscar publicaciones">
        <label className="buscador__etiqueta" htmlFor="busqueda">Buscar carros</label>
        <form className="buscador" role="search" onSubmit={(event) => event.preventDefault()}>
          <Icono nombre="buscar" />
          <input id="busqueda" type="search" placeholder="Marca, modelo o ubicación" autoComplete="off" value={filtros.consulta} onChange={(event) => setFiltros({ ...filtros, consulta: event.target.value })} />
          {filtros.consulta && <button className="boton-icono" type="button" onClick={() => setFiltros({ ...filtros, consulta: "" })} aria-label="Borrar búsqueda"><Icono nombre="cerrar" tamano={19} /></button>}
          <button className={`boton boton--filtro ${cantidadFiltros ? "is-active" : ""}`} type="button" onClick={() => setFiltrosAbiertos(true)} aria-expanded={filtrosAbiertos} aria-label={cantidadFiltros ? `Filtros, ${cantidadFiltros} aplicados` : "Filtros"}>
            <Icono nombre="filtro" tamano={19} />
            <span>Filtros</span>
            {cantidadFiltros > 0 && <span className="contador">{cantidadFiltros}</span>}
          </button>
          <p className="sr-only" role="status">{publicaciones.length} {publicaciones.length === 1 ? "publicación" : "publicaciones"} y {demostraciones.length} demostraciones</p>
        </form>
      </section>

      <Historias
        vehiculos={todos}
        historias={historias}
        cargando={feed.cargando}
        error={feed.error?.message}
        onReintentar={feed.reintentar}
      />

      <div className="resultados__cabecera">
        <div>
          <h2>Publicaciones</h2>
          <p>{publicaciones.length} {publicaciones.length === 1 ? "publicación" : "publicaciones"}</p>
          <p>Carros publicados por vendedores en Car Market.</p>
        </div>
        <label className="orden">
          <span>Ordenar por</span>
          <select value={orden} onChange={(event) => setOrden(event.target.value as Orden)}>
            <option value="recientes">Más recientes</option>
            <option value="precio-asc">Menor precio</option>
            <option value="precio-desc">Mayor precio</option>
            <option value="anio-desc">Año más reciente</option>
            <option value="km-asc">Menor kilometraje</option>
          </select>
        </label>
      </div>

      {hayBusqueda && (
        <div className="resumen-filtros">
          <span><Icono nombre="filtro" tamano={17} />{filtros.consulta ? `“${filtros.consulta}”` : `${cantidadFiltros} ${cantidadFiltros === 1 ? "filtro aplicado" : "filtros aplicados"}`}</span>
          <button type="button" onClick={limpiar}>Quitar búsqueda y filtros</button>
        </div>
      )}

      {errorFavorito && <div className="aviso-demo" role="alert"><Icono nombre="info" /><p>{errorFavorito}</p></div>}
      {feed.error && publicaciones.length > 0 && (
        <div className="aviso-demo" role="alert">
          <Icono nombre="info" />
          <p>{feed.error.message}</p>
          <button className="boton boton--secundario" type="button" onClick={feed.reintentar}>Reintentar</button>
        </div>
      )}
      {feed.cargando && publicaciones.length === 0 ? (
        <section className="estado-vacio" role="status"><span className="estado-vacio__icono"><Icono nombre="buscar" tamano={34} /></span><h2>Cargando publicaciones…</h2></section>
      ) : feed.error && publicaciones.length === 0 ? (
        <section className="estado-vacio" aria-labelledby="error-feed">
          <span className="estado-vacio__icono"><Icono nombre="info" tamano={34} /></span>
          <h2 id="error-feed">No pudimos cargar las publicaciones.</h2>
          <p>{feed.error.message}</p>
          <button className="boton boton--primario" type="button" onClick={feed.reintentar}>Reintentar</button>
        </section>
      ) : publicaciones.length > 0 ? (
        <div className="feed-vehiculos" role="group" aria-label="Publicaciones de carros">
          {publicaciones.map((vehiculo) => (
            <TarjetaVehiculo key={vehiculo.id} vehiculo={vehiculo} favorito={favoritoDe(vehiculo.id)} onFavorito={alternar} />
          ))}
        </div>
      ) : (
        <section className="estado-vacio" aria-labelledby="sin-resultados">
          <span className="estado-vacio__icono"><Icono nombre="buscar" tamano={34} /></span>
          <h2 id="sin-resultados">Todavía no hay publicaciones con esos filtros.</h2>
          <p>Prueba ampliar el precio, cambiar la marca o quitar algunos filtros.</p>
          <button className="boton boton--primario" type="button" onClick={limpiar}>Limpiar búsqueda y filtros</button>
        </section>
      )}

      {ejemplos.length > 0 && (
        <section className="similares" aria-labelledby="demostraciones-titulo">
          <div className="seccion__cabecera">
            <div>
              <h2 id="demostraciones-titulo">{hayLocales ? "Contenido local y de demostración" : "Carros de demostración"}</h2>
              <p>{hayLocales ? "Estos ejemplos no se envían al servidor ni están a la venta." : "Estos carros son ejemplos, no publicaciones a la venta."}</p>
            </div>
          </div>
          {demostraciones.length > 0 ? (
            <div className="feed-vehiculos" role="group" aria-label="Carros de demostración">
              {demostraciones.map((vehiculo) => (
                <TarjetaVehiculo key={vehiculo.id} vehiculo={vehiculo} favorito={favoritoDe(vehiculo.id)} onFavorito={alternar} />
              ))}
            </div>
          ) : <p className="historias__vacia">Ninguna demostración coincide con tu búsqueda.</p>}
        </section>
      )}

      <Dialogo abierto={filtrosAbiertos} titulo="Filtrar publicaciones" descripcion="Acota el feed por marca, ciudad, precio o fecha." onCerrar={() => setFiltrosAbiertos(false)} variante="hoja" clase="dialogo__panel--filtros">
        <PanelFiltros
          filtros={filtros}
          onChange={setFiltros}
          onAplicar={() => setFiltrosAbiertos(false)}
          onLimpiar={limpiar}
          modo="feed"
          desde={desde}
          onDesdeChange={setDesde}
        />
      </Dialogo>
    </div>
  );
}
