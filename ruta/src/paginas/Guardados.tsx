import { useEffect, useMemo } from "react";
import type { Vehiculo } from "../tipos";
import { esVehiculoSocial, useFavoritosSociales, useGuardadosSociales } from "../datos/social";
import { Icono } from "../componentes/Icono";
import { TarjetaVehiculo } from "../componentes/TarjetaVehiculo";

interface GuardadosProps {
  vehiculos: Vehiculo[];
  favoritos: Set<string>;
  onFavorito: (id: string) => void;
}

export function Guardados({ vehiculos, favoritos, onFavorito }: GuardadosProps) {
  const guardados = useGuardadosSociales();
  const ejemplos = useMemo(() => vehiculos.filter((vehiculo) => !esVehiculoSocial(vehiculo)), [vehiculos]);
  const todos = useMemo(() => [...guardados.publicaciones, ...ejemplos], [guardados.publicaciones, ejemplos]);
  const { favoritoDe, alternar, sincronizar, error: errorFavorito } = useFavoritosSociales(todos, favoritos, onFavorito);

  useEffect(() => sincronizar(guardados.publicaciones), [guardados.publicaciones, sincronizar]);

  const publicaciones = guardados.publicaciones.filter((vehiculo) => favoritoDe(vehiculo.id));
  const demostraciones = ejemplos.filter((vehiculo) => favoritoDe(vehiculo.id));

  return (
    <div className="pagina guardados">
      <header className="pagina__cabecera">
        <p className="eyebrow">Tu selección</p>
        <h1>Tus carros favoritos.</h1>
        <p>El corazón guarda el carro y marca tu me gusta.</p>
      </header>

      {errorFavorito && <div className="aviso-demo" role="alert"><Icono nombre="info" /><p>{errorFavorito}</p></div>}

      <section aria-labelledby="guardados-cuenta">
        <div className="seccion__cabecera"><h2 id="guardados-cuenta">Guardados en tu cuenta</h2></div>
        {guardados.cargando ? (
          <section className="estado-vacio" role="status"><span className="estado-vacio__icono"><Icono nombre="corazon" tamano={34} /></span><h2>Cargando tus guardados…</h2></section>
        ) : guardados.error?.estado === 401 ? (
          <section className="estado-vacio">
            <span className="estado-vacio__icono"><Icono nombre="info" tamano={34} /></span>
            <h2>Inicia sesión para ver tus guardados.</h2>
            <p>Tus favoritos de la cuenta no se mezclan con los de este navegador.</p>
            <a className="boton boton--primario" href="#/perfil">Ir a mi cuenta</a>
          </section>
        ) : guardados.error ? (
          <section className="estado-vacio">
            <span className="estado-vacio__icono"><Icono nombre="info" tamano={34} /></span>
            <h2>No pudimos cargar tus guardados.</h2>
            <p>{guardados.error.message}</p>
            <button className="boton boton--primario" type="button" onClick={guardados.reintentar}>Reintentar</button>
          </section>
        ) : publicaciones.length > 0 ? (
          <div className="feed-vehiculos feed-vehiculos--guardados" aria-label="Carros favoritos de tu cuenta">
            {publicaciones.map((vehiculo) => (
              <TarjetaVehiculo key={vehiculo.id} vehiculo={vehiculo} favorito={favoritoDe(vehiculo.id)} onFavorito={alternar} />
            ))}
          </div>
        ) : (
          <section className="estado-vacio">
            <span className="estado-vacio__icono"><Icono nombre="corazon" tamano={34} /></span>
            <h2>Todavía no tienes carros favoritos.</h2>
            <p>Pulsa el corazón de una publicación para guardarla en tu cuenta.</p>
            <a className="boton boton--primario" href="#/">Explorar carros</a>
          </section>
        )}
      </section>

      {demostraciones.length > 0 && (
        <section className="similares" aria-labelledby="guardados-demo">
          <div className="seccion__cabecera">
            <div>
              <h2 id="guardados-demo">Demostraciones guardadas aquí</h2>
              <p>Estos favoritos sólo existen en este navegador.</p>
            </div>
          </div>
          <div className="feed-vehiculos feed-vehiculos--guardados" aria-label="Demostraciones favoritas">
            {demostraciones.map((vehiculo) => (
              <TarjetaVehiculo key={vehiculo.id} vehiculo={vehiculo} favorito onFavorito={alternar} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
