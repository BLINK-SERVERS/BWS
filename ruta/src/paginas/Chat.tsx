import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, KeyboardEvent } from "react";
import { Acceso } from "../componentes/Acceso";
import { Icono } from "../componentes/Icono";
import { iniciales, type Usuario } from "../datos/auth";
import { formatearPrecio } from "../datos/filtros";
import {
  ErrorChat,
  INTERVALO_PRESENCIA_CHAT_MS,
  MAX_MENSAJES_CHAT,
  TAMANO_PAGINA_CHAT,
  acusarMensajesChat,
  combinarConversaciones,
  contraparteDe,
  crearConversacionChat,
  enlaceUbicacionChat,
  enviarAdjuntoChat,
  enviarMensajeChat,
  enviarUbicacionChat,
  formatearHoraChat,
  listarConversacionesChat,
  listarMensajesChat,
  localesPendientesChat,
  marcarEscrituraChat,
  marcarPresenciaChat,
  nuevoClienteIdChat,
  normalizarTextoChat,
  resumenMensajeChat,
  unirMensajes,
  urlAdjuntoChat,
  validarAdjuntoChat,
  type ConversacionChat,
  type CoordenadaChat,
  type MensajeChat,
  type MensajeLocalChat,
} from "../datos/chat-api";
import "../estilos/chat.css";

interface ChatProps {
  usuario: Usuario | null;
  comprobando: boolean;
  errorSesion: string;
  onAutenticado: (usuario: Usuario) => void;
}

interface HiloChatProps {
  conversacion: ConversacionChat;
  usuario: Usuario;
  ultimaVez: string | null;
  enfocarCabecera: boolean;
  oferta: boolean;
  onVolver: () => void;
  onMensajeEnviado: (mensaje: MensajeChat) => void;
  onMarcarLeido: (conversacionId: string, hasta: number) => void;
}

type MensajeVista = MensajeChat | MensajeLocalChat;

function SelloKyc({ compacto = false }: { compacto?: boolean }) {
  return (
    <span
      className={`chat__kyc ${compacto ? "chat__kyc--compacto" : ""}`}
      role="img"
      aria-label="Identidad verificada con KYC"
      title="Identidad verificada con KYC"
    >
      <Icono nombre="verificado" tamano={compacto ? 14 : 15} />
      <span aria-hidden="true">KYC verificada</span>
    </span>
  );
}

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : "No pudimos completar la operación. Inténtalo de nuevo.";
}

function rutaActual(): string {
  return window.location.hash.slice(1) || "/chat";
}

const formatoDiaChat = new Intl.DateTimeFormat("es-VE", {
  timeZone: "America/Caracas",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const formatoFechaChat = new Intl.DateTimeFormat("es-VE", {
  timeZone: "America/Caracas",
  day: "2-digit",
  month: "2-digit",
});

function horaEnLista(valor: string | null): string {
  if (!valor) return "";
  const fecha = new Date(valor);
  const mismoDia = formatoDiaChat.format(fecha) === formatoDiaChat.format(new Date());
  if (mismoDia) return formatearHoraChat(valor);
  return formatoFechaChat.format(fecha);
}

function EstadoChat({ titulo, texto, cargando = false, error = false, onReintentar }: {
  titulo: string;
  texto: string;
  cargando?: boolean;
  error?: boolean;
  onReintentar?: () => void;
}) {
  return (
    <div className={`estado-vacio estado-vacio--hilo chat__estado ${error ? "chat__estado--error" : ""}`} role={cargando ? "status" : error ? "alert" : undefined}>
      <span className="estado-vacio__icono">
        {cargando ? <span className="chat__girando" aria-hidden="true" /> : <Icono nombre={error ? "info" : "chat"} tamano={32} />}
      </span>
      <h2>{titulo}</h2>
      <p>{texto}</p>
      {onReintentar && <button className="boton boton--secundario" type="button" onClick={onReintentar}>Reintentar</button>}
    </div>
  );
}

function ImagenMensaje({ mensaje, nombreAutor }: { mensaje: MensajeChat; nombreAutor: string }) {
  const [fallo, setFallo] = useState(false);
  const adjunto = mensaje.adjunto;
  if (!adjunto) return null;
  const url = urlAdjuntoChat(adjunto.id);
  if (fallo) {
    return <a className="mensaje__enlace" href={url} target="_blank" rel="noreferrer">No pudimos cargar la foto. Abrir adjunto</a>;
  }
  return (
    <a className="mensaje__imagen" href={url} target="_blank" rel="noreferrer" aria-label={`Abrir foto enviada por ${nombreAutor}`}>
      <img
        src={url}
        alt={`Foto enviada por ${nombreAutor}`}
        width={adjunto.ancho}
        height={adjunto.alto}
        loading="lazy"
        decoding="async"
        onError={() => setFallo(true)}
      />
    </a>
  );
}

function ImagenLocal({ archivo, nombreArchivo }: { archivo: File; nombreArchivo: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const vista = URL.createObjectURL(archivo);
    setUrl(vista);
    return () => URL.revokeObjectURL(vista);
  }, [archivo]);

  if (!url) {
    return <div className="mensaje__imagen mensaje__imagen--local" role="status">Preparando la foto…</div>;
  }
  return (
    <div className="mensaje__imagen mensaje__imagen--local">
      <img src={url} alt={`Foto lista para enviar: ${nombreArchivo}`} decoding="async" />
      <small>{nombreArchivo}</small>
    </div>
  );
}

function BurbujaMensaje({ mensaje, usuarioId, nombreContraparte, ocupado, onReintentar }: {
  mensaje: MensajeVista;
  usuarioId: string;
  nombreContraparte: string;
  ocupado: boolean;
  onReintentar: (clientId: string) => void;
}) {
  const propio = mensaje.autorId === usuarioId;
  const confirmado = "seq" in mensaje;
  const nombreAutor = propio ? "Tú" : nombreContraparte;
  const hora = formatearHoraChat(mensaje.enviadoEn);
  let estado = "";
  if (!confirmado) estado = mensaje.estado === "enviando" ? "Enviando…" : "No se envió";
  else if (propio && mensaje.leidoEn) estado = `Leído a las ${formatearHoraChat(mensaje.leidoEn)}`;
  else if (propio && mensaje.entregadoEn) estado = `Entregado a las ${formatearHoraChat(mensaje.entregadoEn)}`;
  else if (propio) estado = `Enviado a las ${hora}`;
  const tipoReintento = mensaje.tipo === "foto" ? "foto" : mensaje.tipo === "ubicacion" ? "ubicación" : "mensaje";

  return (
    <article className={`mensaje ${propio ? "mensaje--yo" : "mensaje--otro"} ${!confirmado && mensaje.estado === "error" ? "mensaje--error" : ""}`}>
      <span className="sr-only">{nombreAutor}:</span>
      {mensaje.tipo === "texto" && <p>{mensaje.texto}</p>}
      {confirmado && mensaje.tipo === "foto" && <ImagenMensaje mensaje={mensaje} nombreAutor={nombreAutor} />}
      {!confirmado && mensaje.tipo === "foto" && <ImagenLocal archivo={mensaje.archivo} nombreArchivo={mensaje.nombreArchivo} />}
      {confirmado && mensaje.tipo === "ubicacion" && mensaje.ubicacion && (
        <a className="mensaje__ubicacion" href={enlaceUbicacionChat(mensaje.ubicacion)} target="_blank" rel="noreferrer">
          <Icono nombre="ubicacion" tamano={22} />
          <span>
            <strong>Ver ubicación compartida</strong>
            {mensaje.ubicacion.exactitudM !== null && <small>Precisión aproximada: {Math.round(mensaje.ubicacion.exactitudM)} m</small>}
          </span>
          <Icono nombre="cierre" tamano={16} />
        </a>
      )}
      {!confirmado && mensaje.tipo === "ubicacion" && (
        <div className="mensaje__ubicacion">
          <Icono nombre="ubicacion" tamano={22} />
          <span>
            <strong>Ubicación lista para enviar</strong>
            {mensaje.ubicacion.exactitudM !== null && <small>Precisión aproximada: {Math.round(mensaje.ubicacion.exactitudM)} m</small>}
          </span>
        </div>
      )}
      <footer className="mensaje__meta">
        <time dateTime={mensaje.enviadoEn}>{hora}</time>
        {estado && <span>{estado}</span>}
      </footer>
      {!confirmado && mensaje.estado === "error" && (
        <button className="mensaje__reintentar" type="button" disabled={ocupado} onClick={() => onReintentar(mensaje.clientId)}>Reintentar {tipoReintento}</button>
      )}
    </article>
  );
}

function HiloChat({ conversacion, usuario, ultimaVez, enfocarCabecera, oferta, onVolver, onMensajeEnviado, onMarcarLeido }: HiloChatProps) {
  const contraparte = contraparteDe(conversacion, usuario.id);
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const [locales, setLocales] = useState<MensajeLocalChat[]>([]);
  const [borrador, setBorrador] = useState(() => oferta ? "Hola, me interesa este carro. Te ofrezco Bs. " : "");
  const [cargando, setCargando] = useState(true);
  const [cargaCompleta, setCargaCompleta] = useState(false);
  const [errorSincronizacion, setErrorSincronizacion] = useState("");
  const [errorEnvio, setErrorEnvio] = useState("");
  const [trabajando, setTrabajando] = useState(false);
  const [enviandoTexto, setEnviandoTexto] = useState(false);
  const [geolocalizando, setGeolocalizando] = useState(false);
  const [anuncio, setAnuncio] = useState("");
  const [nuevosMensajes, setNuevosMensajes] = useState(0);

  const cabeceraRef = useRef<HTMLHeadingElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  const textoRef = useRef<HTMLTextAreaElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef(0);
  const sincronizandoRef = useRef(false);
  const controladorRef = useRef<AbortController | null>(null);
  const controladorEnvioRef = useRef<AbortController | null>(null);
  const controladorAcuseRef = useRef<AbortController | null>(null);
  const presenciaRef = useRef<(presente: boolean) => void>(() => undefined);
  const presenciaConversacionRef = useRef<string | null>(null);
  const temporizadorRef = useRef<number | null>(null);
  const generacionRef = useRef(0);
  const sincronizarRef = useRef<(generacion: number, inicial: boolean) => Promise<void>>(async () => undefined);
  const cargaCompletaRef = useRef(false);
  const vistosRef = useRef(new Set<string>());
  const cercaDelFondoRef = useRef(true);
  const ultimoSeqVisualRef = useRef(0);
  const visibleRef = useRef(document.visibilityState === "visible" && document.hasFocus());
  const ultimoAcuseRef = useRef(0);
  const acuseEnCursoRef = useRef(false);
  const acusePendienteRef = useRef(0);
  const trabajoRef = useRef(false);
  const temporizadorEscrituraRef = useRef<number | null>(null);
  const escrituraPromesaRef = useRef<Promise<void>>(Promise.resolve());
  const ultimoEstadoEscrituraRef = useRef(false);
  const ultimaEscrituraEnRef = useRef(0);

  const vistaMensajes = useMemo<MensajeVista[]>(() => [
    ...mensajes,
    ...localesPendientesChat(locales, mensajes),
  ], [mensajes, locales]);
  const contraparteNombre = contraparte.nombre;
  const estadoPresencia = conversacion.presencia.escribiendo
    ? `${contraparteNombre} está escribiendo…`
    : conversacion.presencia.enLinea
      ? "En línea"
      : ultimaVez
        ? `Última vez a las ${formatearHoraChat(ultimaVez)}`
        : "Sin actividad reciente";

  const publicarEscritura = useCallback((escribiendo: boolean, renovar = false) => {
    if (ultimoEstadoEscrituraRef.current === escribiendo && !renovar) return;
    ultimoEstadoEscrituraRef.current = escribiendo;
    ultimaEscrituraEnRef.current = escribiendo ? Date.now() : 0;
    const generacion = generacionRef.current;
    escrituraPromesaRef.current = escrituraPromesaRef.current
      .catch(() => undefined)
      .then(() => marcarEscrituraChat(conversacion.id, escribiendo))
      .catch(() => undefined)
      .then(() => {
        if (generacion !== generacionRef.current) ultimoEstadoEscrituraRef.current = false;
      });
  }, [conversacion.id]);

  const acusarLectura = useCallback(async (hasta: number) => {
    if (!visibleRef.current || !cercaDelFondoRef.current || hasta <= ultimoAcuseRef.current) return;
    acusePendienteRef.current = Math.max(acusePendienteRef.current, hasta);
    if (acuseEnCursoRef.current) return;
    acuseEnCursoRef.current = true;
    while (visibleRef.current && cercaDelFondoRef.current && acusePendienteRef.current > ultimoAcuseRef.current) {
      const secuencia = acusePendienteRef.current;
      const controlador = new AbortController();
      controladorAcuseRef.current = controlador;
      try {
        await acusarMensajesChat(conversacion.id, secuencia, true, controlador.signal);
        ultimoAcuseRef.current = Math.max(ultimoAcuseRef.current, secuencia);
        onMarcarLeido(conversacion.id, secuencia);
      } catch {
        // El siguiente polling vuelve a intentar el mismo acuse.
        break;
      } finally {
        if (controladorAcuseRef.current === controlador) controladorAcuseRef.current = null;
      }
    }
    acusePendienteRef.current = 0;
    acuseEnCursoRef.current = false;
  }, [conversacion.id, onMarcarLeido]);

  const registrarMensajes = useCallback((entrantes: MensajeChat[]) => {
    if (entrantes.length === 0) return;
    setMensajes((actuales) => unirMensajes(actuales, entrantes));
    setLocales((actuales) => actuales.filter((local) => !entrantes.some((mensaje) => mensaje.clientId === local.clientId)));
    for (const mensaje of entrantes) {
      if (vistosRef.current.has(mensaje.clientId)) continue;
      vistosRef.current.add(mensaje.clientId);
      if (cargaCompletaRef.current && mensaje.autorId !== usuario.id && visibleRef.current) {
        const resumen = mensaje.tipo === "texto" ? mensaje.texto : mensaje.tipo === "foto" ? "te envió una foto" : "compartió una ubicación";
        setAnuncio(`${contraparteNombre}: ${resumen ?? "nuevo mensaje"}`);
      }
      cursorRef.current = Math.max(cursorRef.current, mensaje.seq);
    }
  }, [contraparteNombre, usuario.id]);

  const sincronizar = useCallback(async (generacion: number, inicial: boolean) => {
    if (sincronizandoRef.current || generacion !== generacionRef.current) return;
    sincronizandoRef.current = true;
    controladorRef.current?.abort();
    const controlador = new AbortController();
    controladorRef.current = controlador;
    let fallo = false;
    if (inicial) {
      setCargando(true);
      setErrorSincronizacion("");
    }

    try {
      const reanudar = inicial && !cargaCompletaRef.current && cursorRef.current > 0;
      let desde = reanudar ? cursorRef.current : inicial ? 0 : Math.max(0, cursorRef.current - 100);
      while (generacion === generacionRef.current) {
        const cursorAnterior = cursorRef.current;
        const pagina = await listarMensajesChat(conversacion.id, desde, controlador.signal);
        if (generacion !== generacionRef.current) return;
        if (pagina.mensajes.length === TAMANO_PAGINA_CHAT) {
          const ultima = pagina.mensajes[pagina.mensajes.length - 1].seq;
          if (ultima <= cursorAnterior) throw new ErrorChat("El historial no avanzó. Inténtalo de nuevo.", 500, "cursor");
        }
        registrarMensajes(pagina.mensajes);
        cursorRef.current = Math.max(cursorRef.current, pagina.entregadoHasta);
        if (pagina.mensajes.length < TAMANO_PAGINA_CHAT) break;
        desde = cursorRef.current;
      }

      if (generacion !== generacionRef.current) return;
      cargaCompletaRef.current = true;
      setCargaCompleta(true);
      setErrorSincronizacion("");
      if (visibleRef.current && cercaDelFondoRef.current) void acusarLectura(cursorRef.current);
    } catch (error) {
      if (generacion === generacionRef.current && !controlador.signal.aborted) {
        fallo = true;
        setErrorSincronizacion(mensajeDe(error));
      }
    } finally {
      if (controladorRef.current === controlador) {
        sincronizandoRef.current = false;
        controladorRef.current = null;
      }
      if (generacion === generacionRef.current) {
        setCargando(false);
        if (visibleRef.current) {
          temporizadorRef.current = window.setTimeout(() => {
            void sincronizarRef.current(generacion, false);
          }, fallo ? 10_000 : 4000);
        } else {
          temporizadorRef.current = null;
        }
      }
    }
  }, [acusarLectura, conversacion.id, registrarMensajes]);

  sincronizarRef.current = sincronizar;

  const reintentarSincronizacion = useCallback(() => {
    const generacion = generacionRef.current;
    void sincronizarRef.current(generacion, !cargaCompletaRef.current);
  }, []);

  useEffect(() => {
    generacionRef.current += 1;
    const generacion = generacionRef.current;
    // Enfocar el encabezado al entrar roba el punto de partida del teclado y rompe el enlace de salto.
    if (enfocarCabecera) cabeceraRef.current?.focus({ preventScroll: true });
    void sincronizarRef.current(generacion, true);
    return () => {
      generacionRef.current += 1;
      const controlador = controladorRef.current;
      controlador?.abort();
      controladorEnvioRef.current?.abort();
      controladorAcuseRef.current?.abort();
      if (controladorRef.current === controlador) {
        controladorRef.current = null;
        sincronizandoRef.current = false;
      }
      controladorEnvioRef.current = null;
      controladorAcuseRef.current = null;
      acuseEnCursoRef.current = false;
      acusePendienteRef.current = 0;
      ultimoAcuseRef.current = 0;
      trabajoRef.current = false;
      if (temporizadorRef.current !== null) window.clearTimeout(temporizadorRef.current);
      publicarEscritura(false);
    };
  }, [conversacion.id, publicarEscritura]);

  useEffect(() => {
    let activo = true;
    let enviando = false;
    let cola = Promise.resolve();
    let ultimoPresente: boolean | null = null;
    presenciaConversacionRef.current = conversacion.id;

    function presencia(presente: boolean) {
      if (!activo || (!presente && ultimoPresente === false)) return;
      if (presente && ultimoPresente === true && enviando) return;
      ultimoPresente = presente;
      cola = cola
        .catch(() => undefined)
        .then(async () => {
          if (!activo || ultimoPresente !== presente || enviando) return;
          enviando = true;
          try {
            await marcarPresenciaChat(conversacion.id, presente);
          } catch {
            // El siguiente latido o cambio de visibilidad reintenta el estado.
          } finally {
            enviando = false;
          }
        });
    }

    presenciaRef.current = presencia;
    presencia(visibleRef.current);
    const latido = window.setInterval(() => presencia(visibleRef.current), INTERVALO_PRESENCIA_CHAT_MS);
    return () => {
      activo = false;
      window.clearInterval(latido);
      presenciaRef.current = () => undefined;
      if (presenciaConversacionRef.current === conversacion.id) presenciaConversacionRef.current = null;
      void cola
        .catch(() => undefined)
        .then(async () => {
          if (presenciaConversacionRef.current === conversacion.id) return;
          await marcarPresenciaChat(conversacion.id, false).catch(() => undefined);
        });
    };
  }, [conversacion.id]);

  useEffect(() => {
    function actualizarVisibilidad() {
      visibleRef.current = document.visibilityState === "visible" && document.hasFocus();
      presenciaRef.current?.(visibleRef.current);
      if (visibleRef.current) {
        if (temporizadorRef.current !== null) window.clearTimeout(temporizadorRef.current);
        temporizadorRef.current = null;
        void sincronizarRef.current(generacionRef.current, false);
        void acusarLectura(cursorRef.current);
      } else {
        publicarEscritura(false);
      }
    }
    function alConectar() {
      if (navigator.onLine) actualizarVisibilidad();
    }
    function alSalir() {
      visibleRef.current = false;
      publicarEscritura(false);
      presenciaRef.current?.(false);
    }
    document.addEventListener("visibilitychange", actualizarVisibilidad);
    window.addEventListener("focus", actualizarVisibilidad);
    window.addEventListener("blur", actualizarVisibilidad);
    window.addEventListener("online", alConectar);
    window.addEventListener("pagehide", alSalir);
    window.addEventListener("pageshow", actualizarVisibilidad);
    return () => {
      document.removeEventListener("visibilitychange", actualizarVisibilidad);
      window.removeEventListener("focus", actualizarVisibilidad);
      window.removeEventListener("blur", actualizarVisibilidad);
      window.removeEventListener("online", alConectar);
      window.removeEventListener("pagehide", alSalir);
      window.removeEventListener("pageshow", actualizarVisibilidad);
    };
  }, [acusarLectura, publicarEscritura]);

  useEffect(() => {
    if (conversacion.presencia.escribiendo) {
      setAnuncio(`${contraparteNombre} está escribiendo.`);
      if (cercaDelFondoRef.current) {
        window.requestAnimationFrame(() => listaRef.current?.scrollTo({ top: listaRef.current.scrollHeight, behavior: "auto" }));
      }
    }
  }, [conversacion.presencia.escribiendo, contraparteNombre]);

  useEffect(() => {
    if (cargando || vistaMensajes.length === 0) return;
    const ultimo = vistaMensajes[vistaMensajes.length - 1];
    const seq = "seq" in ultimo ? ultimo.seq : ultimoSeqVisualRef.current;
    const cantidadNueva = vistaMensajes.filter((mensaje) => "seq" in mensaje && mensaje.seq > ultimoSeqVisualRef.current).length;
    const localNuevo = !("seq" in ultimo) && ultimo.estado === "enviando";
    const propio = ultimo.autorId === usuario.id;
    const movimientoReducido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animacion = window.requestAnimationFrame(() => {
      const lista = listaRef.current;
      if (!lista) return;
      if (ultimoSeqVisualRef.current === 0 || (propio && (cantidadNueva > 0 || localNuevo)) || cercaDelFondoRef.current) {
        lista.scrollTo({ top: lista.scrollHeight, behavior: ultimoSeqVisualRef.current === 0 || movimientoReducido ? "auto" : "smooth" });
        setNuevosMensajes(0);
      } else if (cantidadNueva > 0) {
        setNuevosMensajes((actuales) => actuales + cantidadNueva);
      }
      ultimoSeqVisualRef.current = seq;
    });
    return () => window.cancelAnimationFrame(animacion);
  }, [cargando, usuario.id, vistaMensajes]);

  useEffect(() => () => {
    if (temporizadorEscrituraRef.current !== null) window.clearTimeout(temporizadorEscrituraRef.current);
  }, []);

  function irAlFondo() {
    listaRef.current?.scrollTo({ top: listaRef.current.scrollHeight, behavior: "auto" });
    cercaDelFondoRef.current = true;
    setNuevosMensajes(0);
    void acusarLectura(cursorRef.current);
    textoRef.current?.focus({ preventScroll: true });
  }

  function alDesplazar() {
    const lista = listaRef.current;
    if (!lista) return;
    cercaDelFondoRef.current = lista.scrollHeight - lista.scrollTop - lista.clientHeight < 120;
    if (cercaDelFondoRef.current) {
      setNuevosMensajes(0);
      void acusarLectura(cursorRef.current);
    }
  }

  function ajustarTexto(evento: ChangeEvent<HTMLTextAreaElement>) {
    const area = evento.currentTarget;
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, 128)}px`;
    setBorrador(area.value);
    setErrorEnvio("");
    if (temporizadorEscrituraRef.current !== null) window.clearTimeout(temporizadorEscrituraRef.current);
    if (area.value.trim()) {
      publicarEscritura(true, Date.now() - ultimaEscrituraEnRef.current >= 3000);
      temporizadorEscrituraRef.current = window.setTimeout(() => publicarEscritura(false), 4000);
    } else {
      publicarEscritura(false);
    }
  }

  async function enviarLocalCon(local: MensajeLocalChat) {
    const generacion = generacionRef.current;
    controladorEnvioRef.current?.abort();
    const controlador = new AbortController();
    controladorEnvioRef.current = controlador;
    trabajoRef.current = true;
    setTrabajando(true);
    setEnviandoTexto(local.tipo === "texto");
    setErrorEnvio("");
    setLocales((actuales) => {
      if (actuales.some((mensaje) => mensaje.clientId === local.clientId)) {
        return actuales.map((mensaje) => mensaje.clientId === local.clientId ? { ...mensaje, estado: "enviando" as const } : mensaje);
      }
      return [...actuales, local];
    });
    if (temporizadorEscrituraRef.current !== null) {
      window.clearTimeout(temporizadorEscrituraRef.current);
      temporizadorEscrituraRef.current = null;
    }
    publicarEscritura(false);

    try {
      let mensaje: MensajeChat;
      if (local.tipo === "texto") {
        mensaje = await enviarMensajeChat(conversacion.id, local.texto, local.clientId, controlador.signal);
      } else if (local.tipo === "foto") {
        mensaje = await enviarAdjuntoChat(conversacion.id, local.archivo, local.clientId, controlador.signal);
      } else {
        mensaje = await enviarUbicacionChat(conversacion.id, local.ubicacion, local.clientId, controlador.signal);
      }
      if (generacion !== generacionRef.current) return;
      registrarMensajes([mensaje]);
      setLocales((actuales) => actuales.filter((actual) => actual.clientId !== local.clientId));
      onMensajeEnviado(mensaje);
      setAnuncio(local.tipo === "texto" ? "Mensaje enviado." : local.tipo === "foto" ? "Foto enviada." : "Ubicación enviada.");
    } catch (error) {
      if (generacion !== generacionRef.current || controlador.signal.aborted) return;
      if (vistosRef.current.has(local.clientId)) {
        setLocales((actuales) => actuales.filter((actual) => actual.clientId !== local.clientId));
        setAnuncio(local.tipo === "texto" ? "Mensaje enviado." : local.tipo === "foto" ? "Foto enviada." : "Ubicación enviada.");
        return;
      }
      setLocales((actuales) => actuales.map((actual) => actual.clientId === local.clientId ? { ...actual, estado: "error" } : actual));
      setErrorEnvio(mensajeDe(error));
    } finally {
      if (controladorEnvioRef.current === controlador) controladorEnvioRef.current = null;
      if (generacion === generacionRef.current) {
        trabajoRef.current = false;
        setTrabajando(false);
        setEnviandoTexto(false);
        setGeolocalizando(false);
      }
    }
  }

  function enviarTexto() {
    if (trabajoRef.current) return;
    let contenido: string;
    let clientId: string;
    try {
      contenido = normalizarTextoChat(borrador);
      clientId = nuevoClienteIdChat();
    } catch (error) {
      setErrorEnvio(mensajeDe(error));
      return;
    }
    const local: MensajeLocalChat = {
      id: `local-${clientId}`,
      conversacionId: conversacion.id,
      clientId,
      autorId: usuario.id,
      tipo: "texto",
      texto: contenido,
      enviadoEn: new Date().toISOString(),
      estado: "enviando",
    };
    setBorrador("");
    if (textoRef.current) textoRef.current.style.height = "auto";
    void enviarLocalCon(local);
  }

  function reintentarLocal(clientId: string) {
    if (trabajoRef.current) return;
    const local = locales.find((mensaje) => mensaje.clientId === clientId && mensaje.estado === "error");
    if (local) void enviarLocalCon(local);
  }

  function elegirArchivo(evento: ChangeEvent<HTMLInputElement>) {
    const archivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!archivo || trabajoRef.current) return;
    let clientId: string;
    try {
      validarAdjuntoChat(archivo);
      clientId = nuevoClienteIdChat();
    } catch (error) {
      setErrorEnvio(mensajeDe(error));
      return;
    }
    const local: MensajeLocalChat = {
      id: `local-${clientId}`,
      conversacionId: conversacion.id,
      clientId,
      autorId: usuario.id,
      tipo: "foto",
      texto: null,
      archivo,
      nombreArchivo: archivo.name,
      enviadoEn: new Date().toISOString(),
      estado: "enviando",
    };
    void enviarLocalCon(local);
  }

  function pedirUbicacion() {
    if (trabajoRef.current) return;
    if (!navigator.geolocation) {
      setErrorEnvio("Tu navegador no permite compartir ubicación. Puedes acordar un punto por mensaje.");
      return;
    }
    let clientId: string;
    try {
      clientId = nuevoClienteIdChat();
    } catch (error) {
      setErrorEnvio(mensajeDe(error));
      return;
    }
    const generacion = generacionRef.current;
    trabajoRef.current = true;
    setTrabajando(true);
    setGeolocalizando(true);
    setErrorEnvio("");
    navigator.geolocation.getCurrentPosition((posicion) => {
      if (generacion !== generacionRef.current) return;
      const exactitud = posicion.coords.accuracy;
      const coordenada: CoordenadaChat = {
        latitud: posicion.coords.latitude,
        longitud: posicion.coords.longitude,
        exactitudM: Number.isFinite(exactitud) && exactitud >= 0 && exactitud <= 100_000 ? exactitud : null,
      };
      const local: MensajeLocalChat = {
        id: `local-${clientId}`,
        conversacionId: conversacion.id,
        clientId,
        autorId: usuario.id,
        tipo: "ubicacion",
        texto: null,
        ubicacion: coordenada,
        enviadoEn: new Date().toISOString(),
        estado: "enviando",
      };
      void enviarLocalCon(local);
    }, (error) => {
      if (generacion !== generacionRef.current) return;
      trabajoRef.current = false;
      setTrabajando(false);
      setGeolocalizando(false);
      setErrorEnvio(error.code === 1
        ? "No autorizaste el acceso a tu ubicación. Puedes intentarlo de nuevo cuando quieras."
        : "No pudimos obtener tu ubicación. Revisa la señal y vuelve a intentarlo.");
    }, { enableHighAccuracy: false, timeout: 12_000, maximumAge: 60_000 });
  }

  function enviarFormulario(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    void enviarTexto();
  }

  function alPresionarEnter(evento: KeyboardEvent<HTMLTextAreaElement>) {
    if (evento.key === "Enter" && !evento.shiftKey && !evento.nativeEvent.isComposing) {
      evento.preventDefault();
      void enviarTexto();
    }
  }

  const caracteres = Array.from(borrador).length;
  const excedeLimite = caracteres > MAX_MENSAJES_CHAT;
  const pendienteError = locales.some((mensaje) => mensaje.estado === "error");
  const errorComposer = errorEnvio
    || (excedeLimite ? "El mensaje supera 1000 caracteres. Acórtalo para poder enviarlo." : "")
    || (pendienteError ? "No pudimos enviar un mensaje. Ábrelo y vuelve a intentarlo." : "");
  const enviandoFoto = locales.some((mensaje) => mensaje.tipo === "foto" && mensaje.estado === "enviando");
  const enviandoUbicacion = locales.some((mensaje) => mensaje.tipo === "ubicacion" && mensaje.estado === "enviando");

  return (
    <section className="hilo hilo--activo" aria-label={`Conversación con ${contraparteNombre}`} aria-busy={cargando}>
      <header className="hilo__cabecera">
        <button className="boton-icono hilo__volver" type="button" onClick={onVolver} aria-label="Volver a conversaciones"><Icono nombre="flecha-izquierda" /></button>
        <span className="avatar" aria-hidden="true">{iniciales(contraparteNombre)}</span>
        <div>
          <div className="hilo__nombre">
            <h2 ref={cabeceraRef} tabIndex={-1}>{contraparteNombre}</h2>
            {contraparte.verificado && <SelloKyc />}
          </div>
          <span className={`hilo__presencia ${conversacion.presencia.enLinea ? "is-en-linea" : ""}`}>
            {conversacion.presencia.enLinea && <span aria-hidden="true" />}
            {estadoPresencia}
          </span>
        </div>
        <span className="hilo__ciudad">{contraparte.ciudad}</span>
      </header>

      <a className="hilo__publicacion" href={`#/auto/${encodeURIComponent(conversacion.publicacion.id)}`}>
        <span>
          <small>Conversación sobre</small>
          <strong>{conversacion.publicacion.marca} {conversacion.publicacion.modelo} {conversacion.publicacion.anio}</strong>
          <span>{formatearPrecio(conversacion.publicacion.precio)}{conversacion.publicacion.estado !== "activa" && ` · ${conversacion.publicacion.estado}`}</span>
        </span>
        <Icono nombre="chevron-derecha" />
      </a>

      {cargando && !cargaCompleta ? (
        <EstadoChat titulo="Cargando los mensajes…" texto="Estamos abriendo el historial de esta conversación." cargando />
      ) : !cargaCompleta && mensajes.length === 0 ? (
        <EstadoChat titulo="No pudimos abrir la conversación." texto={errorSincronizacion || "Revisa tu conexión y vuelve a intentarlo."} error onReintentar={reintentarSincronizacion} />
      ) : (
        <>
          <div className="hilo__cuerpo">
            <div
              className="hilo__mensajes"
              ref={listaRef}
              role="log"
              aria-live="off"
              aria-label={`Mensajes con ${contraparteNombre}`}
              tabIndex={0}
              onScroll={alDesplazar}
            >
              <p className="hilo__aviso"><Icono nombre="privacidad" tamano={16} />No compartas contraseñas, códigos ni datos bancarios.</p>
              {vistaMensajes.length === 0 && (
                <div className="hilo__inicio">
                  <span className="avatar avatar--grande" aria-hidden="true">{iniciales(contraparteNombre)}</span>
                  <h3>Aquí empieza la conversación.</h3>
                  <p>Pregunta por el estado del carro, el precio o cuándo pueden verse.</p>
                </div>
              )}
              {vistaMensajes.map((mensaje) => (
                <BurbujaMensaje
                  key={mensaje.clientId}
                  mensaje={mensaje}
                  usuarioId={usuario.id}
                  nombreContraparte={contraparteNombre}
                  ocupado={trabajando}
                  onReintentar={reintentarLocal}
                />
              ))}
              {conversacion.presencia.escribiendo && (
                <div className="mensaje mensaje--otro mensaje--escribiendo" aria-hidden="true">
                  <span className="mensaje__puntos"><i /><i /><i /></span>
                </div>
              )}
            </div>
            {nuevosMensajes > 0 && (
              <button className="hilo__nuevos" type="button" onClick={irAlFondo}>
                {nuevosMensajes === 1 ? "Llegó un mensaje nuevo" : `Llegaron ${nuevosMensajes} mensajes nuevos`}
                <Icono nombre="chevron-abajo" tamano={16} />
              </button>
            )}
          </div>

          {errorSincronizacion && (
            <div className="chat__aviso-error" role="alert">
              <Icono nombre="info" tamano={18} />
              <span>No pudimos actualizar los mensajes.</span>
              <button type="button" onClick={reintentarSincronizacion}>Reintentar</button>
            </div>
          )}

          <form className="composer" onSubmit={enviarFormulario} aria-busy={trabajando}>
            <input
              className="sr-only"
              ref={archivoRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="Foto a adjuntar al mensaje"
              tabIndex={-1}
              onChange={elegirArchivo}
              disabled={trabajando}
            />
            <button className="boton-icono composer__accion" type="button" onClick={() => archivoRef.current?.click()} disabled={trabajando} aria-label="Adjuntar foto JPEG, PNG o WebP de hasta 5 MiB" title="Adjuntar foto">
              {enviandoFoto ? <span className="chat__girando" aria-hidden="true" /> : <Icono nombre="imagen" tamano={21} />}
            </button>
            <button className="boton-icono composer__accion" type="button" onClick={pedirUbicacion} disabled={trabajando} aria-label="Compartir mi ubicación actual" title="Compartir ubicación">
              {geolocalizando || enviandoUbicacion ? <span className="chat__girando" aria-hidden="true" /> : <Icono nombre="ubicacion" tamano={21} />}
            </button>
            <label className="sr-only" htmlFor={`mensaje-${conversacion.id}`}>Escribe un mensaje</label>
            <textarea
              id={`mensaje-${conversacion.id}`}
              ref={textoRef}
              rows={1}
              maxLength={MAX_MENSAJES_CHAT * 2}
              value={borrador}
              onChange={ajustarTexto}
              onKeyDown={alPresionarEnter}
              placeholder="Escribe un mensaje…"
              aria-invalid={excedeLimite}
              aria-describedby={`ayuda-${conversacion.id}${caracteres > 900 ? ` contador-${conversacion.id}` : ""}${errorComposer ? ` error-${conversacion.id}` : ""}`}
            />
            <button className="boton boton--primario boton--enviar" type="submit" disabled={trabajando || caracteres === 0 || excedeLimite} aria-label={enviandoTexto ? "Enviando mensaje" : "Enviar mensaje"}>
              {enviandoTexto ? <span className="chat__girando" aria-hidden="true" /> : <Icono nombre="enviar" tamano={20} />}
            </button>
            <div className="composer__pie" id={`ayuda-${conversacion.id}`}>
              <span>Enter para enviar · Shift + Enter para nueva línea</span>
              {caracteres > 900 && <span id={`contador-${conversacion.id}`} className={excedeLimite ? "is-excedido" : ""}>{caracteres}/1000</span>}
            </div>
          </form>

          {errorComposer && (
            <div className="composer__error" id={`error-${conversacion.id}`} role="alert">
              <span>{errorComposer}</span>
            </div>
          )}
          <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{anuncio}</div>
        </>
      )}
    </section>
  );
}

function ChatConectado({ usuario }: { usuario: Usuario }) {
  const [ruta, setRuta] = useState(rutaActual);
  const [conversaciones, setConversaciones] = useState<ConversacionChat[]>([]);
  const [cargandoLista, setCargandoLista] = useState(true);
  const [errorLista, setErrorLista] = useState("");
  const [recargaLista, setRecargaLista] = useState(0);
  const [creando, setCreando] = useState(false);
  const [errorRuta, setErrorRuta] = useState("");
  const [reintentoCreacion, setReintentoCreacion] = useState(0);
  const [ultimaVez, setUltimaVez] = useState<Record<string, string>>({});
  const [anuncioLista, setAnuncioLista] = useState("");
  const [ofertaPendiente, setOfertaPendiente] = useState(false);
  const tituloListaRef = useRef<HTMLHeadingElement>(null);
  const presenciaAnteriorRef = useRef(new Map<string, boolean>());
  const creacionesRef = useRef(new Map<string, Promise<ConversacionChat>>());
  const abiertaPorUsuarioRef = useRef(false);

  const consulta = useMemo(() => new URLSearchParams(ruta.split("?")[1] ?? ""), [ruta]);
  const conversacionSolicitada = consulta.get("conversacion")?.trim().toLowerCase() || null;
  const vehiculoSolicitado = consulta.get("vehiculo")?.trim() || null;

  useEffect(() => {
    function cambiarRuta() {
      setRuta(rutaActual());
    }
    window.addEventListener("hashchange", cambiarRuta);
    return () => window.removeEventListener("hashchange", cambiarRuta);
  }, []);

  useEffect(() => {
    if (consulta.get("oferta") === "1") setOfertaPendiente(true);
  }, [consulta]);

  const abrirConversacion = useCallback((id: string) => {
    abiertaPorUsuarioRef.current = true;
    window.location.hash = `/chat?conversacion=${encodeURIComponent(id)}`;
  }, []);

  const volverALista = useCallback(() => {
    window.location.hash = "/chat";
    window.setTimeout(() => tituloListaRef.current?.focus({ preventScroll: true }), 0);
  }, []);

  const seleccionarConversacion = useCallback((id: string) => {
    abrirConversacion(id);
  }, [abrirConversacion]);

  const marcarLeido = useCallback((id: string, hasta: number) => {
    setConversaciones((actuales) => actuales.map((conversacion) =>
      conversacion.id === id && conversacion.ultimoSeq <= hasta && conversacion.noLeidos > 0
        ? { ...conversacion, noLeidos: 0 }
        : conversacion
    ));
  }, []);

  const mensajeEnviado = useCallback((mensaje: MensajeChat) => {
    setConversaciones((actuales) => {
      const conversacion = actuales.find((item) => item.id === mensaje.conversacionId);
      if (!conversacion) return actuales;
      const avanza = mensaje.seq >= conversacion.ultimoSeq;
      const actualizada: ConversacionChat = {
        ...conversacion,
        ultimoSeq: Math.max(conversacion.ultimoSeq, mensaje.seq),
        actualizadoEn: avanza ? mensaje.enviadoEn : conversacion.actualizadoEn,
        noLeidos: conversacion.noLeidos,
        ultimoMensaje: avanza ? {
          seq: mensaje.seq,
          tipo: mensaje.tipo,
          texto: mensaje.texto,
          enviadoEn: mensaje.enviadoEn,
        } : conversacion.ultimoMensaje,
      };
      return combinarConversaciones(actuales.filter((item) => item.id !== conversacion.id), [actualizada]);
    });
  }, []);

  useEffect(() => {
    if (!usuario) return;
    let activo = true;
    let ejecutando = false;
    let fallo = false;
    let temporizador: number | null = null;
    let controlador: AbortController | null = null;

    async function consultar(inicial: boolean) {
      if (ejecutando || !activo) return;
      ejecutando = true;
      controlador = new AbortController();
      if (inicial) {
        fallo = false;
        setCargandoLista(true);
        setErrorLista("");
      }
      try {
        const entrantes = await listarConversacionesChat(controlador.signal);
        if (!activo) return;
        const anteriores = presenciaAnteriorRef.current;
        const ahora = new Date().toISOString();
        const desconectadas = entrantes.filter((conversacion) => anteriores.get(conversacion.id) === true && !conversacion.presencia.enLinea);
        if (desconectadas.length > 0) {
          setUltimaVez((actuales) => {
            const siguientes = { ...actuales };
            for (const conversacion of desconectadas) siguientes[conversacion.id] = ahora;
            return siguientes;
          });
        }
        presenciaAnteriorRef.current = new Map(entrantes.map((conversacion) => [conversacion.id, conversacion.presencia.enLinea]));
        setConversaciones((actuales) => combinarConversaciones(actuales, entrantes));
        fallo = false;
        setErrorLista("");
      } catch (error) {
        if (activo && !controlador.signal.aborted) {
          fallo = true;
          setErrorLista(mensajeDe(error));
        }
      } finally {
        if (activo) {
          ejecutando = false;
          setCargandoLista(false);
          temporizador = window.setTimeout(() => void consultar(false), fallo ? 10_000 : 5000);
        }
      }
    }

    function alConectar() {
      if (navigator.onLine) void consultar(false);
    }

    window.addEventListener("online", alConectar);
    void consultar(true);
    return () => {
      activo = false;
      controlador?.abort();
      if (temporizador !== null) window.clearTimeout(temporizador);
      window.removeEventListener("online", alConectar);
    };
  }, [usuario, recargaLista]);

  useEffect(() => {
    if (!usuario || !vehiculoSolicitado || conversacionSolicitada) return;
    let activo = true;
    const controlador = new AbortController();
    const clave = `${usuario.id}:${vehiculoSolicitado}:${reintentoCreacion}`;
    setCreando(true);
    setErrorRuta("");
    let promesa = creacionesRef.current.get(clave);
    if (!promesa) {
      promesa = crearConversacionChat(vehiculoSolicitado, controlador.signal);
      creacionesRef.current.set(clave, promesa);
      void promesa.catch(() => {
        if (creacionesRef.current.get(clave) === promesa) creacionesRef.current.delete(clave);
      });
    }
    void promesa
      .then((conversacion) => {
        if (!activo) return;
        setConversaciones((actuales) => combinarConversaciones(actuales, [conversacion]));
        setAnuncioLista("Conversación abierta.");
        abrirConversacion(conversacion.id);
      })
      .catch((error: unknown) => {
        if (activo) setErrorRuta(mensajeDe(error));
      })
      .finally(() => {
        if (activo) setCreando(false);
      });
    return () => {
      activo = false;
      controlador.abort();
      if (creacionesRef.current.get(clave) === promesa) creacionesRef.current.delete(clave);
    };
  }, [abrirConversacion, conversacionSolicitada, reintentoCreacion, usuario, vehiculoSolicitado]);

  const seleccionada = conversaciones.find((conversacion) => conversacion.id === conversacionSolicitada) ?? null;
  const sinLeer = conversaciones.reduce((total, conversacion) => total + conversacion.noLeidos, 0);

  let contenidoHilo;
  if (vehiculoSolicitado && !conversacionSolicitada) {
    contenidoHilo = errorRuta ? (
      <EstadoChat titulo="No pudimos abrir la conversación." texto={errorRuta} error onReintentar={() => setReintentoCreacion((actual) => actual + 1)} />
    ) : (
      <EstadoChat titulo={creando ? "Abriendo la conversación…" : "Preparando la conversación…"} texto="Te llevaremos al chat de esta publicación." cargando />
    );
  } else if (conversacionSolicitada && seleccionada) {
    contenidoHilo = (
      <HiloChat
        key={`${usuario.id}:${seleccionada.id}`}
        conversacion={seleccionada}
        usuario={usuario}
        ultimaVez={ultimaVez[seleccionada.id] ?? null}
        enfocarCabecera={abiertaPorUsuarioRef.current}
        oferta={ofertaPendiente}
        onVolver={volverALista}
        onMensajeEnviado={mensajeEnviado}
        onMarcarLeido={marcarLeido}
      />
    );
  } else if (conversacionSolicitada && cargandoLista) {
    contenidoHilo = <EstadoChat titulo="Buscando la conversación…" texto="Estamos revisando tus mensajes." cargando />;
  } else if (conversacionSolicitada && !seleccionada) {
    contenidoHilo = (
      <EstadoChat
        titulo="No encontramos esa conversación."
        texto={errorLista || "Puede que el enlace haya cambiado o que ya no tengas acceso."}
        error
        onReintentar={errorLista ? () => setRecargaLista((actual) => actual + 1) : undefined}
      />
    );
  } else if (cargandoLista && conversaciones.length === 0) {
    contenidoHilo = <EstadoChat titulo="Cargando tus mensajes…" texto="Estamos buscando tus conversaciones." cargando />;
  } else if (errorLista && conversaciones.length === 0) {
    contenidoHilo = <EstadoChat titulo="No pudimos cargar tus mensajes." texto={errorLista} error onReintentar={() => setRecargaLista((actual) => actual + 1)} />;
  } else {
    contenidoHilo = (
      <div className="estado-vacio estado-vacio--hilo chat__bienvenida">
        <span className="estado-vacio__icono"><Icono nombre="chat" tamano={34} /></span>
        <h2>Elige una conversación.</h2>
        <p>Pregunta por el carro, acuerda una visita y coordina la entrega sin compartir tu teléfono.</p>
        {conversaciones.length === 0 && <a className="boton boton--secundario" href="#/">Explorar carros</a>}
      </div>
    );
  }

  return (
    <div className="pagina chat chat--conectado">
      <div className={`chat__diseno ${conversacionSolicitada || vehiculoSolicitado ? "has-seleccion" : ""}`}>
        <aside className="conversaciones" aria-label="Conversaciones">
          <div className="conversaciones__titulo">
            <h1 ref={tituloListaRef} tabIndex={-1}>Mensajes</h1>
            <span>{sinLeer > 0 ? `${sinLeer} sin leer` : "Al día"}</span>
          </div>
          {errorLista && conversaciones.length > 0 && (
            <div className="chat__aviso-error" role="alert">
              <Icono nombre="info" tamano={18} />
              <span>No pudimos actualizar la lista.</span>
              <button type="button" onClick={() => setRecargaLista((actual) => actual + 1)}>Reintentar</button>
            </div>
          )}
          {cargandoLista && conversaciones.length === 0 ? (
            <div className="conversaciones__cargando" role="status"><span className="chat__girando" aria-hidden="true" />Cargando conversaciones…</div>
          ) : errorLista && conversaciones.length === 0 ? (
            <EstadoChat titulo="No pudimos cargar tus conversaciones." texto={errorLista} error onReintentar={() => setRecargaLista((actual) => actual + 1)} />
          ) : conversaciones.length === 0 ? (
            <div className="estado-vacio estado-vacio--chat">
              <Icono nombre="chat" tamano={32} />
              <h2>Aún no tienes conversaciones.</h2>
              <p>Abre una publicación y escribe al vendedor.</p>
              <a className="boton boton--secundario" href="#/">Explorar carros</a>
            </div>
          ) : (
            <div className="conversaciones__lista">
              {conversaciones.map((conversacion) => {
                const contraparte = contraparteDe(conversacion, usuario.id);
                const activa = conversacion.id === conversacionSolicitada;
                const ultimaVezConversacion = ultimaVez[conversacion.id];
                const presenciaTexto = conversacion.presencia.escribiendo
                  ? `${contraparte.nombre} está escribiendo`
                  : conversacion.presencia.enLinea
                    ? `${contraparte.nombre} está en línea`
                    : ultimaVezConversacion
                      ? `Última vez a las ${formatearHoraChat(ultimaVezConversacion)}`
                      : "";
                return (
                  <button
                    key={conversacion.id}
                    className={`conversacion ${activa ? "is-active" : ""}`}
                    type="button"
                    onClick={() => seleccionarConversacion(conversacion.id)}
                    aria-current={activa ? "true" : undefined}
                  >
                    <span className="conversacion__avatar">
                      <span className="avatar" aria-hidden="true">{iniciales(contraparte.nombre)}</span>
                      {conversacion.presencia.enLinea && <span className="conversacion__en-linea" aria-hidden="true" />}
                    </span>
                    {presenciaTexto && <span className="sr-only">{presenciaTexto}.</span>}
                    <span className="conversacion__cuerpo">
                      <span className="conversacion__superior">
                        <span className="conversacion__nombre">
                          <strong>{contraparte.nombre}</strong>
                          {contraparte.verificado && <SelloKyc compacto />}
                        </span>
                        <time dateTime={conversacion.ultimoMensaje?.enviadoEn}>{horaEnLista(conversacion.ultimoMensaje?.enviadoEn ?? conversacion.actualizadoEn)}</time>
                      </span>
                      <span className="conversacion__auto">{conversacion.publicacion.marca} {conversacion.publicacion.modelo} {conversacion.publicacion.anio}</span>
                      <span className={`conversacion__mensaje ${conversacion.presencia.escribiendo ? "is-escribiendo" : ""}`}>
                        {conversacion.presencia.escribiendo ? "Está escribiendo…" : resumenMensajeChat(conversacion.ultimoMensaje)}
                      </span>
                    </span>
                    {conversacion.noLeidos > 0 && <span className="contador" aria-label={`${conversacion.noLeidos} mensajes sin leer`}>{conversacion.noLeidos}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </aside>
        <section className="hilo" aria-label="Conversación seleccionada">{contenidoHilo}</section>
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{anuncioLista}</div>
    </div>
  );
}

export function Chat({ usuario, comprobando, errorSesion, onAutenticado }: ChatProps) {
  if (!usuario) return <Acceso comprobando={comprobando} errorSesion={errorSesion} onAutenticado={onAutenticado} />;
  return <ChatConectado key={usuario.id} usuario={usuario} />;
}
