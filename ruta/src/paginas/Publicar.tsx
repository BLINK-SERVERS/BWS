import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, FormEvent } from "react";
import type { Vehiculo } from "../tipos";
import { consultarSesion, type Usuario } from "../datos/auth";
import { formatearKilometraje, formatearPrecio } from "../datos/filtros";
import { marcas } from "../datos/vehiculos";
import {
  crearPublicacionCompleta,
  MAX_FOTOS_PUBLICACION,
  MAX_FOTO_BYTES,
  type EntradaPublicacionSocial,
  type ErrorSocial,
} from "../datos/social";
import { Icono } from "../componentes/Icono";

interface PublicarProps {
  onPublicar: (vehiculo: Vehiculo) => void;
  onAviso: (mensaje: string) => void;
}

interface FotoPendiente {
  id: string;
  archivo: File;
}

interface FormularioPublicacion {
  marca: string;
  modelo: string;
  anio: string;
  kilometraje: string;
  ciudad: string;
  sector: string;
  tipo: string;
  combustible: string;
  transmision: string;
  condicion: string;
  precio: string;
  precioAnterior: string;
  descripcion: string;
}

const formularioInicial: FormularioPublicacion = {
  marca: "",
  modelo: "",
  anio: "",
  kilometraje: "",
  ciudad: "",
  sector: "",
  tipo: "",
  combustible: "",
  transmision: "",
  condicion: "",
  precio: "",
  precioAnterior: "",
  descripcion: "",
};

const pasos = [
  { numero: 1, titulo: "Vehículo", texto: "Marca, modelo y uso" },
  { numero: 2, titulo: "Fotos y precio", texto: "Cómo se ve y cuánto cuesta" },
  { numero: 3, titulo: "Revisar", texto: "Confirma la publicación" },
];

const MIMES_FOTO = new Set(["image/jpeg", "image/png", "image/webp"]);
const ANIO_MAXIMO = new Date().getUTCFullYear() + 1;

export function Publicar({ onPublicar, onAviso }: PublicarProps) {
  const [paso, setPaso] = useState(1);
  const [formulario, setFormulario] = useState<FormularioPublicacion>(formularioInicial);
  const [fotos, setFotos] = useState<FotoPendiente[]>([]);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [confirmado, setConfirmado] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [progreso, setProgreso] = useState({ actual: 0, total: 0 });
  const [errorGeneral, setErrorGeneral] = useState("");
  const [arrastrando, setArrastrando] = useState(false);
  const [sesion, setSesion] = useState<{ usuario: Usuario | null; comprobando: boolean; error: string }>({ usuario: null, comprobando: true, error: "" });
  const [intentoSesion, setIntentoSesion] = useState(0);
  const resumenRef = useRef<HTMLDivElement>(null);
  const entradaRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let activo = true;
    setSesion((actual) => ({ ...actual, comprobando: true, error: "" }));
    consultarSesion()
      .then((usuario) => {
        if (activo) setSesion({ usuario, comprobando: false, error: "" });
      })
      .catch((error: unknown) => {
        if (activo) setSesion({ usuario: null, comprobando: false, error: error instanceof Error ? error.message : "No pudimos comprobar tu sesión." });
      });
    return () => { activo = false; };
  }, [intentoSesion]);

  const previstas = useMemo(
    () => fotos.map((foto) => ({ ...foto, url: URL.createObjectURL(foto.archivo) })),
    [fotos],
  );

  useEffect(() => () => previstas.forEach((foto) => URL.revokeObjectURL(foto.url)), [previstas]);

  function cambiar(campo: keyof FormularioPublicacion, valor: string) {
    setFormulario({ ...formulario, [campo]: valor });
    if (errores[campo]) setErrores({ ...errores, [campo]: "" });
  }

  function validarPaso(numero: number): boolean {
    const nuevos: Record<string, string> = {};
    if (numero === 1) {
      if (!formulario.marca.trim()) nuevos.marca = "Escribe la marca.";
      else if (formulario.marca.trim().length > 40) nuevos.marca = "La marca no puede pasar de 40 caracteres.";
      if (!formulario.modelo.trim()) nuevos.modelo = "Escribe el modelo.";
      else if (formulario.modelo.trim().length > 60) nuevos.modelo = "El modelo no puede pasar de 60 caracteres.";
      if (!Number.isInteger(Number(formulario.anio)) || Number(formulario.anio) < 1900 || Number(formulario.anio) > ANIO_MAXIMO) nuevos.anio = `Escribe un año entre 1900 y ${ANIO_MAXIMO}.`;
      if (!formulario.kilometraje.trim() || !Number.isInteger(Number(formulario.kilometraje)) || Number(formulario.kilometraje) < 0 || Number(formulario.kilometraje) > 5_000_000) nuevos.kilometraje = "Escribe un kilometraje entre 0 y 5.000.000.";
      if (!formulario.ciudad) nuevos.ciudad = "Elige la ciudad.";
      if (!formulario.sector.trim()) nuevos.sector = "Escribe el sector o urbanización.";
      if (!formulario.tipo) nuevos.tipo = "Elige el tipo de carro.";
      if (!formulario.combustible) nuevos.combustible = "Elige el combustible.";
      if (!formulario.transmision) nuevos.transmision = "Elige la transmisión.";
      if (!formulario.condicion) nuevos.condicion = "Elige la condición.";
    }
    if (numero === 2) {
      if (fotos.length === 0) nuevos.fotos = "Agrega al menos una foto.";
      if (!Number.isFinite(Number(formulario.precio)) || Number(formulario.precio) <= 0) nuevos.precio = "Escribe un precio mayor que cero.";
      if (formulario.precioAnterior && (!Number.isFinite(Number(formulario.precioAnterior)) || Number(formulario.precioAnterior) <= 0)) nuevos.precioAnterior = "Escribe un precio anterior mayor que cero.";
      if (formulario.descripcion.trim().length < 20) nuevos.descripcion = "Describe el carro en al menos 20 caracteres.";
      else if (formulario.descripcion.trim().length > 2000) nuevos.descripcion = "La descripción no puede pasar de 2000 caracteres.";
    }
    setErrores(nuevos);
    if (Object.keys(nuevos).length > 0) {
      window.requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
      return false;
    }
    return true;
  }

  function continuar(event: FormEvent) {
    event.preventDefault();
    if (!validarPaso(paso)) return;
    setPaso((actual) => Math.min(3, actual + 1));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function agregarArchivos(lista: FileList | File[]) {
    const entradas = Array.from(lista);
    const disponibles = MAX_FOTOS_PUBLICACION - fotos.length;
    const validos: File[] = [];
    for (const archivo of entradas) {
      if (!MIMES_FOTO.has(archivo.type)) {
        onAviso("Usa fotos JPG, PNG o WebP.");
        continue;
      }
      if (archivo.size < 1 || archivo.size > MAX_FOTO_BYTES) {
        onAviso("Cada foto debe pesar entre 1 byte y 5 MB.");
        continue;
      }
      validos.push(archivo);
    }
    if (validos.length > disponibles) onAviso(`Puedes agregar ${MAX_FOTOS_PUBLICACION} fotos en total.`);
    const aceptadas = validos.slice(0, Math.max(0, disponibles));
    if (aceptadas.length) {
      setFotos((actuales) => [...actuales, ...aceptadas.map((archivo) => ({ id: crypto.randomUUID(), archivo }))]);
      setErrores({ ...errores, fotos: "" });
    }
  }

  function alElegirArchivos(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) agregarArchivos(event.target.files);
    event.target.value = "";
  }

  function alSoltar(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setArrastrando(false);
    if (event.dataTransfer.files.length) agregarArchivos(event.dataTransfer.files);
  }

  function entradaPublicacion(): EntradaPublicacionSocial {
    return {
      marca: formulario.marca.trim(),
      modelo: formulario.modelo.trim(),
      anio: Number(formulario.anio),
      precio: Number(formulario.precio),
      precioAnterior: formulario.precioAnterior ? Number(formulario.precioAnterior) : null,
      kilometraje: Number(formulario.kilometraje),
      transmision: formulario.transmision as EntradaPublicacionSocial["transmision"],
      combustible: formulario.combustible as EntradaPublicacionSocial["combustible"],
      tipo: formulario.tipo as EntradaPublicacionSocial["tipo"],
      condicion: formulario.condicion as EntradaPublicacionSocial["condicion"],
      ubicacion: `${formulario.ciudad}, sector ${formulario.sector.trim()}`,
      descripcion: formulario.descripcion.trim(),
      estado: "activa",
    };
  }

  async function publicar(event: FormEvent) {
    event.preventDefault();
    if (!sesion.usuario) {
      setErrorGeneral("Inicia sesión para publicar.");
      return;
    }
    if (!validarPaso(1) || !validarPaso(2) || !confirmado) return;
    setPublicando(true);
    setErrorGeneral("");
    setProgreso({ actual: 0, total: fotos.length });
    try {
      const vehiculo = await crearPublicacionCompleta(
        entradaPublicacion(),
        fotos.map((foto) => foto.archivo),
        (actual, total) => setProgreso({ actual, total }),
      );
      onPublicar(vehiculo);
      onAviso("Publicación creada y fotos subidas al servidor.");
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : "No pudimos crear la publicación. Inténtalo de nuevo.";
      setErrorGeneral(mensaje);
      if ((error as ErrorSocial).detalle?.publicacionId) onAviso(mensaje);
    } finally {
      setPublicando(false);
    }
  }

  const error = (campo: string) => errores[campo] ? <span className="campo__error" id={`error-${campo}`}>{errores[campo]}</span> : null;
  const accesibilidad = (campo: string) => errores[campo] ? { "aria-invalid": true, "aria-describedby": `error-${campo}` } : {};

  return (
    <div className="pagina publicar">
      <nav className="migas"><a href="#/"><Icono nombre="flecha-izquierda" tamano={17} />Volver a explorar</a></nav>
      <header className="publicar__cabecera">
        <p className="eyebrow">Publicar carro</p>
        <h1>Publica tu carro.</h1>
        <p>Agrega los datos y las fotos. Revisa todo antes de crear la publicación.</p>
      </header>

      {sesion.comprobando ? (
        <section className="estado-vacio estado-vacio--pagina" role="status"><span className="estado-vacio__icono"><Icono nombre="usuario" tamano={34} /></span><h2>Comprobando tu sesión…</h2></section>
      ) : sesion.error ? (
        <section className="estado-vacio estado-vacio--pagina">
          <span className="estado-vacio__icono"><Icono nombre="info" tamano={34} /></span>
          <h2>No pudimos comprobar tu sesión.</h2>
          <p>{sesion.error}</p>
          <button className="boton boton--primario" type="button" onClick={() => setIntentoSesion((actual) => actual + 1)}>Reintentar</button>
        </section>
      ) : !sesion.usuario ? (
        <section className="estado-vacio estado-vacio--pagina">
          <span className="estado-vacio__icono"><Icono nombre="usuario" tamano={34} /></span>
          <h2>Inicia sesión para publicar.</h2>
          <p>Necesitamos tu cuenta para asociar la publicación y sus fotos a tu perfil.</p>
          <a className="boton boton--primario" href="#/perfil">Ir a mi cuenta</a>
        </section>
      ) : (
        <>
          <div className="publicar__aviso"><Icono nombre="info" /><p><strong>Tu publicación se guarda en el servidor.</strong> Si no podemos subir todas las fotos, no la mostraremos como terminada.</p></div>
          <div className="publicar__diseno">
            <aside className="pasos" aria-label="Progreso de publicación">
              {pasos.map((item) => (
                <button key={item.numero} type="button" className={`paso ${paso === item.numero ? "is-active" : ""} ${paso > item.numero ? "is-completo" : ""}`} onClick={() => item.numero < paso && setPaso(item.numero)} disabled={item.numero > paso || publicando} aria-current={paso === item.numero ? "step" : undefined}>
                  <span className="paso__numero">{paso > item.numero ? <Icono nombre="check" tamano={17} /> : item.numero}</span>
                  <span><strong>{item.titulo}</strong><small>{item.texto}</small></span>
                </button>
              ))}
              <div className="pasos__consejo"><Icono nombre="camara" /><p><strong>Muestra el carro por fuera y por dentro.</strong> Incluye frente, atrás, interior y tablero. Evita filtros que cambien el color.</p></div>
            </aside>

            <div className="publicar__formulario">
              {paso === 1 && (
                <form onSubmit={continuar} noValidate>
                  <div className="formulario__titulo"><span>Paso 1 de 3</span><h2>Datos del vehículo</h2><p>Usa la información de los documentos del carro.</p></div>
                  <div className="campos-2">
                    <label className="campo"><span>Marca</span><input aria-label="Marca" list="marcas" value={formulario.marca} onChange={(event) => cambiar("marca", event.target.value)} placeholder="Ej. Toyota" maxLength={40} required {...accesibilidad("marca")} />{error("marca")}</label>
                    <datalist id="marcas">{marcas.map((marca) => <option key={marca} value={marca} />)}</datalist>
                    <label className="campo"><span>Modelo</span><input aria-label="Modelo" value={formulario.modelo} onChange={(event) => cambiar("modelo", event.target.value)} placeholder="Ej. Corolla" maxLength={60} required {...accesibilidad("modelo")} />{error("modelo")}</label>
                    <label className="campo"><span>Año</span><input aria-label="Año" type="number" min="1900" max={ANIO_MAXIMO} inputMode="numeric" value={formulario.anio} onChange={(event) => cambiar("anio", event.target.value)} placeholder="2018" required {...accesibilidad("anio")} />{error("anio")}</label>
                    <label className="campo"><span>Kilometraje</span><input aria-label="Kilometraje" type="number" min="0" max="5000000" step="1" inputMode="numeric" value={formulario.kilometraje} onChange={(event) => cambiar("kilometraje", event.target.value)} placeholder="92000" required {...accesibilidad("kilometraje")} />{error("kilometraje")}</label>
                  </div>
                  <div className="campos-2">
                    <label className="campo"><span>Tipo de carro</span><select aria-label="Tipo de carro" value={formulario.tipo} onChange={(event) => cambiar("tipo", event.target.value)} required {...accesibilidad("tipo")}><option value="">Elige una opción</option><option value="sedan">Sedán</option><option value="suv">SUV</option><option value="pickup">Pickup</option><option value="hatchback">Hatchback</option><option value="coupe">Coupé</option><option value="van">Van</option><option value="furgon">Furgón</option><option value="moto">Moto</option></select>{error("tipo")}</label>
                    <label className="campo"><span>Condición</span><select aria-label="Condición" value={formulario.condicion} onChange={(event) => cambiar("condicion", event.target.value)} required {...accesibilidad("condicion")}><option value="">Elige una opción</option><option value="nuevo">Nuevo</option><option value="usado">Usado</option></select>{error("condicion")}</label>
                    <label className="campo"><span>Combustible</span><select aria-label="Combustible" value={formulario.combustible} onChange={(event) => cambiar("combustible", event.target.value)} required {...accesibilidad("combustible")}><option value="">Elige una opción</option><option value="gasolina">Gasolina</option><option value="diesel">Diésel</option><option value="electrico">Eléctrico</option><option value="hibrido">Híbrido</option></select>{error("combustible")}</label>
                    <label className="campo"><span>Transmisión</span><select aria-label="Transmisión" value={formulario.transmision} onChange={(event) => cambiar("transmision", event.target.value)} required {...accesibilidad("transmision")}><option value="">Elige una opción</option><option value="automatica">Automática</option><option value="manual">Manual</option></select>{error("transmision")}</label>
                  </div>
                  <div className="campos-2">
                    <label className="campo"><span>Ciudad</span><select aria-label="Ciudad" value={formulario.ciudad} onChange={(event) => cambiar("ciudad", event.target.value)} required {...accesibilidad("ciudad")}><option value="">Elige una opción</option><option>Maracaibo</option><option>San Francisco</option></select>{error("ciudad")}</label>
                    <label className="campo"><span>Sector o urbanización</span><input aria-label="Sector o urbanización" value={formulario.sector} onChange={(event) => cambiar("sector", event.target.value)} placeholder="Ej. La Lago" maxLength={80} required {...accesibilidad("sector")} />{error("sector")}</label>
                  </div>
                  <div className="formulario__acciones"><span /><button className="boton boton--primario" type="submit">Continuar<Icono nombre="flecha-derecha" tamano={18} /></button></div>
                </form>
              )}

              {paso === 2 && (
                <form onSubmit={continuar} noValidate>
                  <div className="formulario__titulo"><span>Paso 2 de 3</span><h2>Fotos y precio</h2><p>Agrega hasta {MAX_FOTOS_PUBLICACION} fotos. La primera será la portada.</p></div>
                  <div className={`zona-fotos ${arrastrando ? "is-arrastrando" : ""} ${errores.fotos ? "has-error" : ""}`} onDragOver={(event) => { event.preventDefault(); setArrastrando(true); }} onDragLeave={() => setArrastrando(false)} onDrop={alSoltar}>
                    <span className="zona-fotos__icono"><Icono nombre="galeria" tamano={30} /></span>
                    <h3>Arrastra tus fotos aquí</h3>
                    <p>JPG, PNG o WebP · hasta 5 MB por foto</p>
                    <button className="boton boton--secundario" type="button" onClick={() => entradaRef.current?.click()}><Icono nombre="agregar" tamano={18} />Elegir fotos</button>
                    <input ref={entradaRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={alElegirArchivos} tabIndex={-1} />
                    {error("fotos")}
                  </div>
                  {previstas.length > 0 && <div className="fotos-preview" aria-label="Fotos seleccionadas">{previstas.map((foto, indice) => <div key={foto.id} className="fotos-preview__item"><img src={foto.url} alt={`Vista previa ${indice + 1}`} />{indice === 0 && <span>Portada</span>}<button className="boton-icono boton-icono--flotante" type="button" onClick={() => setFotos((actuales) => actuales.filter((item) => item.id !== foto.id))} aria-label={`Quitar foto ${indice + 1}`}><Icono nombre="basura" tamano={18} /></button></div>)}</div>}
                  <div className="separador" />
                  <div className="campos-2">
                    <label className="campo campo--precio"><span>Precio en dólares</span><div className="campo__prefijo"><span>$</span><input aria-label="Precio en dólares" type="number" min="0.01" step="0.01" inputMode="decimal" value={formulario.precio} onChange={(event) => cambiar("precio", event.target.value)} placeholder="14500" required {...accesibilidad("precio")} /></div>{error("precio")}</label>
                    <label className="campo campo--precio"><span>Precio anterior <small>(opcional)</small></span><div className="campo__prefijo"><span>$</span><input aria-label="Precio anterior" type="number" min="0.01" step="0.01" inputMode="decimal" value={formulario.precioAnterior} onChange={(event) => cambiar("precioAnterior", event.target.value)} placeholder="15900" {...accesibilidad("precioAnterior")} /></div>{error("precioAnterior")}</label>
                  </div>
                  <label className="campo"><span>Descripción</span><textarea aria-label="Descripción" rows={5} minLength={20} maxLength={2000} value={formulario.descripcion} onChange={(event) => cambiar("descripcion", event.target.value)} placeholder="Cuenta el estado real, mantenimiento reciente y detalles que el comprador debe conocer." required {...accesibilidad("descripcion")} />{error("descripcion")}<small className="campo__ayuda">{formulario.descripcion.length} / 2000 caracteres</small></label>
                  <div className="formulario__acciones"><button className="boton boton--secundario" type="button" onClick={() => setPaso(1)}><Icono nombre="flecha-izquierda" tamano={18} />Atrás</button><button className="boton boton--primario" type="submit">Revisar<Icono nombre="flecha-derecha" tamano={18} /></button></div>
                </form>
              )}

              {paso === 3 && (
                <form onSubmit={publicar}>
                  <div className="formulario__titulo"><span>Paso 3 de 3</span><h2>Revisa tu publicación</h2><p>Así se verá cuando la crees en Car Market.</p></div>
                  {errorGeneral && <div className="aviso-demo" role="alert"><Icono nombre="info" /><p>{errorGeneral}</p></div>}
                  <div className="revision" ref={resumenRef}>
                    <img src={previstas[0]?.url} alt="Foto de portada seleccionada" />
                    <div><span className="etiqueta etiqueta--verificado">Vista previa</span><h3>{formulario.marca} {formulario.modelo} {formulario.anio}</h3><strong>{formatearPrecio(Number(formulario.precio))}</strong><p><Icono nombre="ubicacion" tamano={16} />{formulario.ciudad} · {formulario.sector}</p><span>{formatearKilometraje(Number(formulario.kilometraje))} · {formulario.transmision === "manual" ? "Manual" : "Automática"} · {formulario.combustible === "diesel" ? "Diésel" : formulario.combustible === "electrico" ? "Eléctrico" : formulario.combustible === "hibrido" ? "Híbrido" : "Gasolina"}</span></div>
                  </div>
                  <dl className="revision__datos"><div><dt>Tipo</dt><dd>{formulario.tipo}</dd></div><div><dt>Condición</dt><dd>{formulario.condicion === "nuevo" ? "Nuevo" : "Usado"}</dd></div><div><dt>Fotos</dt><dd>{fotos.length}</dd></div><div><dt>Vendedor</dt><dd>{sesion.usuario.nombre}</dd></div></dl>
                  <div className="revision__descripcion"><h3>Descripción</h3><p>{formulario.descripcion}</p></div>
                  <label className="confirmacion"><input type="checkbox" checked={confirmado} onChange={(event) => setConfirmado(event.target.checked)} required /><span>Confirmo que la información es correcta y que las fotos corresponden a este carro.</span></label>
                  <div className="aviso-demo"><Icono nombre="info" /><p>Crearemos la publicación en el servidor y subiremos las fotos en este orden. Si alguna carga falla, pausaremos la publicación.</p></div>
                  <div className="formulario__acciones"><button className="boton boton--secundario" type="button" onClick={() => setPaso(2)} disabled={publicando}><Icono nombre="flecha-izquierda" tamano={18} />Atrás</button><button className="boton boton--primario" type="submit" disabled={!confirmado || publicando}>{publicando ? progreso.total ? `Subiendo foto ${progreso.actual} de ${progreso.total}…` : "Creando publicación…" : "Publicar carro"}<Icono nombre="publicar" tamano={18} /></button></div>
                </form>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
