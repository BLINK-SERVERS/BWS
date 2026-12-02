import { useCallback, useEffect, useMemo, useState } from "react";
import type { Vehiculo } from "./tipos";
import { AppShell } from "./componentes/AppShell";
import type { Tema } from "./componentes/AppShell";
import { Icono } from "./componentes/Icono";
import { listarConversacionesChat } from "./datos/chat-api";
import { vehiculosDemo } from "./datos/vehiculos";
import { alternarFavorito, guardarFavoritos, leerFavoritos } from "./datos/favoritos";
import { Catalogo } from "./paginas/Catalogo";
import { Detalle } from "./paginas/Detalle";
import { Publicar } from "./paginas/Publicar";
import { Chat } from "./paginas/Chat";
import { Guardados } from "./paginas/Guardados";
import { Perfil } from "./paginas/Perfil";
import { Kyc } from "./paginas/Kyc";
import { AdminKyc } from "./paginas/AdminKyc";
import { cerrarSesion, consultarSesion, type Usuario } from "./datos/auth";

function leerTema(): Tema {
  const valor = localStorage.getItem("ruta.tema");
  return valor === "claro" || valor === "oscuro" || valor === "sistema" ? valor : "sistema";
}

function rutaActual(): string {
  return window.location.hash.slice(1) || "/";
}

export default function App() {
  const [ruta, setRuta] = useState(rutaActual);
  const [tema, setTema] = useState<Tema>(leerTema);
  const [favoritos, setFavoritos] = useState<Set<string>>(() => leerFavoritos(localStorage));
  const [publicaciones, setPublicaciones] = useState<Vehiculo[]>([]);
  const [noLeidos, setNoLeidos] = useState(0);
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [comprobandoSesion, setComprobandoSesion] = useState(true);
  const [errorSesion, setErrorSesion] = useState("");
  const [aviso, setAviso] = useState("");

  const vehiculos = useMemo(() => [...publicaciones, ...vehiculosDemo], [publicaciones]);

  useEffect(() => {
    function cambiarRuta() {
      setRuta(rutaActual());
    }
    window.addEventListener("hashchange", cambiarRuta);
    return () => window.removeEventListener("hashchange", cambiarRuta);
  }, []);

  useEffect(() => {
    const base = ruta.split("?")[0];
    const titulo = base.startsWith("/auto/") ? "Detalle del carro" : base === "/publicar" ? "Publicar carro" : base === "/guardados" ? "Guardados" : base === "/chat" ? "Mensajes" : base === "/perfil" ? "Tu cuenta" : base === "/kyc" ? "Verificación de identidad" : base === "/admin/kyc" ? "Revisión de identidad" : "Carros";
    document.title = `${titulo} · Car Market`;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [ruta]);

  useEffect(() => {
    const medio = window.matchMedia("(prefers-color-scheme: dark)");
    function aplicar() {
      document.documentElement.dataset.theme = tema === "sistema" ? (medio.matches ? "oscuro" : "claro") : tema;
    }
    aplicar();
    medio.addEventListener("change", aplicar);
    localStorage.setItem("ruta.tema", tema);
    return () => medio.removeEventListener("change", aplicar);
  }, [tema]);

  useEffect(() => {
    try {
      guardarFavoritos(localStorage, favoritos);
    } catch {
      setAviso("No pudimos guardar tus favoritos en este navegador.");
    }
  }, [favoritos]);

  useEffect(() => {
    let activo = true;
    consultarSesion()
      .then((cuenta) => {
        if (activo) setUsuario(cuenta);
      })
      .catch((error: unknown) => {
        if (activo) setErrorSesion(error instanceof Error ? error.message : "No pudimos comprobar tu sesión.");
      })
      .finally(() => {
        if (activo) setComprobandoSesion(false);
      });
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    if (!usuario) {
      setNoLeidos(0);
      return;
    }
    let activo = true;
    let controlador: AbortController | null = null;
    async function actualizarNoLeidos() {
      controlador?.abort();
      controlador = new AbortController();
      try {
        const conversaciones = await listarConversacionesChat(controlador.signal);
        if (activo) setNoLeidos(conversaciones.reduce((total, conversacion) => total + conversacion.noLeidos, 0));
      } catch {
        return;
      }
    }
    void actualizarNoLeidos();
    const intervalo = window.setInterval(() => void actualizarNoLeidos(), 10_000);
    return () => {
      activo = false;
      window.clearInterval(intervalo);
      controlador?.abort();
    };
  }, [usuario]);

  useEffect(() => {
    if (!aviso) return;
    const temporizador = window.setTimeout(() => setAviso(""), 4500);
    return () => window.clearTimeout(temporizador);
  }, [aviso]);

  const mostrarAviso = useCallback((mensaje: string) => setAviso(mensaje), []);

  const autenticar = useCallback((cuenta: Usuario) => {
    setUsuario(cuenta);
    setErrorSesion("");
    setAviso("Tu cuenta está conectada.");
  }, []);

  const desconectar = useCallback(async () => {
    await cerrarSesion();
    setUsuario(null);
    setNoLeidos(0);
    setAviso("Cerraste tu sesión.");
  }, []);

  const alternarFavoritoVehiculo = useCallback((id: string) => {
    setFavoritos((actuales) => alternarFavorito(actuales, id));
  }, []);

  const abrirChat = useCallback((vehiculoId: string) => {
    window.location.hash = `/chat?vehiculo=${encodeURIComponent(vehiculoId)}`;
  }, []);

  const publicarVehiculo = useCallback((vehiculo: Vehiculo) => {
    setPublicaciones((actuales) => [vehiculo, ...actuales]);
    window.location.hash = `/auto/${encodeURIComponent(vehiculo.id)}`;
  }, []);

  function cambiarTema() {
    setTema((actual) => actual === "claro" ? "oscuro" : actual === "oscuro" ? "sistema" : "claro");
  }

  const base = ruta.split("?")[0];
  let contenido;

  if (base === "/") {
    contenido = <Catalogo vehiculos={vehiculos} favoritos={favoritos} onFavorito={alternarFavoritoVehiculo} />;
  } else if (base.startsWith("/auto/")) {
    const id = decodeURIComponent(base.slice("/auto/".length));
    const vehiculo = vehiculos.find((item) => item.id === id);
    const similares = vehiculos.filter((item) => item.id !== id && (item.tipo === vehiculo?.tipo || item.marca === vehiculo?.marca)).slice(0, 6);
    contenido = <Detalle vehiculo={vehiculo} similares={similares} favoritos={favoritos} onFavorito={alternarFavoritoVehiculo} onChatear={abrirChat} onAviso={mostrarAviso} />;
  } else if (base === "/publicar") {
    contenido = <Publicar onPublicar={publicarVehiculo} onAviso={mostrarAviso} />;
  } else if (base === "/chat") {
    contenido = <Chat usuario={usuario} comprobando={comprobandoSesion} errorSesion={errorSesion} onAutenticado={autenticar} />;
  } else if (base === "/guardados") {
    contenido = <Guardados vehiculos={vehiculos} favoritos={favoritos} onFavorito={alternarFavoritoVehiculo} />;
  } else if (base === "/perfil") {
    contenido = <Perfil tema={tema} usuario={usuario} comprobando={comprobandoSesion} errorSesion={errorSesion} onTema={setTema} onAutenticado={autenticar} onSalir={desconectar} />;
  } else if (base === "/kyc") {
    contenido = <Kyc usuario={usuario} comprobando={comprobandoSesion} errorSesion={errorSesion} onAutenticado={autenticar} />;
  } else if (base === "/admin/kyc") {
    contenido = <AdminKyc usuario={usuario} comprobando={comprobandoSesion} errorSesion={errorSesion} onAutenticado={autenticar} />;
  } else {
    contenido = <section className="estado-vacio estado-vacio--pagina"><span className="estado-vacio__icono"><Icono nombre="info" tamano={34} /></span><h1>Esta página no existe.</h1><p>Vuelve al catálogo para seguir explorando.</p><a className="boton boton--primario" href="#/">Ir a Car Market</a></section>;
  }

  return (
    <>
      <AppShell ruta={ruta} noLeidos={noLeidos} tema={tema} usuario={usuario} onCambiarTema={cambiarTema}>{contenido}</AppShell>
      {aviso && <div className="aviso" role="status"><Icono nombre="check" tamano={19} /><span>{aviso}</span><button className="boton-icono" type="button" onClick={() => setAviso("")} aria-label="Cerrar aviso"><Icono nombre="cerrar" tamano={17} /></button></div>}
    </>
  );
}
