import { useEffect, useState } from "react";
import type { Tema } from "../componentes/AppShell";
import { Icono } from "../componentes/Icono";
import type { IconoNombre } from "../componentes/Icono";
import { Acceso } from "../componentes/Acceso";
import { iniciales, type Usuario } from "../datos/auth";
import { consultarKyc, type VerificacionKyc } from "../datos/kyc";

interface PerfilProps {
  tema: Tema;
  usuario: Usuario | null;
  comprobando: boolean;
  errorSesion: string;
  onTema: (tema: Tema) => void;
  onAutenticado: (usuario: Usuario) => void;
  onSalir: () => Promise<void>;
}

interface ResumenCuenta {
  publicaciones: number;
  guardados: number;
}

function rolLegible(rol: string): string {
  if (rol === "concesionario") return "Concesionario";
  if (rol === "admin") return "Administración";
  return "Particular";
}

async function consultarResumenCuenta(signal: AbortSignal): Promise<ResumenCuenta> {
  let respuesta: Response;
  try {
    respuesta = await fetch("/api/social/cuenta", { credentials: "same-origin", cache: "no-store", signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("No pudimos cargar tus cifras. Revisa tu conexión.");
  }
  let datos: unknown;
  try {
    datos = await respuesta.json() as unknown;
  } catch {
    throw new Error("No pudimos leer las cifras de tu cuenta.");
  }
  if (!respuesta.ok) {
    const mensaje = typeof datos === "object" && datos !== null && "error" in datos && typeof datos.error === "string"
      ? datos.error
      : "No pudimos cargar tus cifras.";
    throw new Error(mensaje);
  }
  if (typeof datos !== "object" || datos === null) throw new Error("No recibimos las cifras de tu cuenta.");
  const { publicaciones, guardados } = datos as Record<string, unknown>;
  if (
    typeof publicaciones !== "number" || !Number.isSafeInteger(publicaciones) || publicaciones < 0
    || typeof guardados !== "number" || !Number.isSafeInteger(guardados) || guardados < 0
  ) {
    throw new Error("Las cifras de tu cuenta no son válidas.");
  }
  return { publicaciones, guardados };
}

export function Perfil({ tema, usuario, comprobando, errorSesion, onTema, onAutenticado, onSalir }: PerfilProps) {
  const [saliendo, setSaliendo] = useState(false);
  const [errorSalir, setErrorSalir] = useState("");
  const [verificacion, setVerificacion] = useState<VerificacionKyc | null>(null);
  const [errorVerificacion, setErrorVerificacion] = useState("");
  const [resumenCuenta, setResumenCuenta] = useState<ResumenCuenta | null>(null);
  const [errorCuenta, setErrorCuenta] = useState("");
  const [intentoCuenta, setIntentoCuenta] = useState(0);

  useEffect(() => {
    if (!usuario) return;
    let vigente = true;
    setErrorVerificacion("");
    consultarKyc()
      .then((estado) => { if (vigente) setVerificacion(estado); })
      .catch((error: unknown) => {
        if (vigente) setErrorVerificacion(error instanceof Error ? error.message : "No pudimos consultar la verificación.");
      });
    return () => { vigente = false; };
  }, [usuario]);

  useEffect(() => {
    if (!usuario) {
      setResumenCuenta(null);
      setErrorCuenta("");
      return;
    }
    const controlador = new AbortController();
    setResumenCuenta(null);
    setErrorCuenta("");
    consultarResumenCuenta(controlador.signal)
      .then((resumen) => {
        if (!controlador.signal.aborted) setResumenCuenta(resumen);
      })
      .catch((error: unknown) => {
        if (!controlador.signal.aborted) setErrorCuenta(error instanceof Error ? error.message : "No pudimos cargar tus cifras.");
      });
    return () => controlador.abort();
  }, [usuario, intentoCuenta]);

  if (!usuario) return <Acceso comprobando={comprobando} errorSesion={errorSesion} onAutenticado={onAutenticado} />;

  const estadoKyc = verificacion?.estado ?? (usuario.verificado ? "aprobado" : "no_enviado");
  const textoKyc = {
    aprobado: {
      titulo: "Identidad verificada",
      detalle: "Tu cédula y tu selfie ya fueron aprobadas.",
      accion: "Administrar verificación",
      icono: "verificado" as IconoNombre,
    },
    pendiente: {
      titulo: "Revisión pendiente",
      detalle: "Administración está revisando tus documentos.",
      accion: "Ver solicitud",
      icono: "calendario" as IconoNombre,
    },
    rechazado: {
      titulo: "Necesitas corregir la verificación",
      detalle: verificacion?.motivoRechazo ? `Motivo: ${verificacion.motivoRechazo}` : "Revisa el motivo y vuelve a enviar tus documentos.",
      accion: "Corregir verificación",
      icono: "info" as IconoNombre,
    },
    no_enviado: {
      titulo: "Verifica tu identidad",
      detalle: "Necesitamos una foto de tu cédula y una selfie frontal.",
      accion: "Verificar identidad",
      icono: "escudo" as IconoNombre,
    },
  }[estadoKyc];

  async function salir() {
    setSaliendo(true);
    setErrorSalir("");
    try {
      await onSalir();
    } catch (error) {
      setErrorSalir(error instanceof Error ? error.message : "No pudimos cerrar la sesión. Inténtalo de nuevo.");
      setSaliendo(false);
    }
  }

  return (
    <div className="pagina perfil">
      <header className="pagina__cabecera"><p className="eyebrow">Cuenta activa</p><h1>Tu espacio en Car Market.</h1><p>Administra tu cuenta y preferencias.</p></header>
      <section className="perfil__identidad">
        <span className="avatar avatar--muy-grande">{iniciales(usuario.nombre)}</span>
        <div className="perfil__datos"><h2>{usuario.nombre}</h2><p className="perfil__usuario">@{usuario.usuario}</p><p>{rolLegible(usuario.rol)} · {usuario.ciudad}</p><span className="perfil__correo">{usuario.correo}</span>{estadoKyc === "aprobado" ? <span className="etiqueta etiqueta--verificado"><Icono nombre="verificado" tamano={14} />Identidad verificada</span> : <span className="etiqueta etiqueta--neutral">Sesión iniciada</span>}</div>
        <div className="perfil__acciones">
          <a className="boton boton--primario perfil__accion" href="#/publicar"><Icono nombre="publicar" tamano={17} />Publicar carro</a>
          <button className="boton boton--secundario perfil__accion" type="button" onClick={salir} disabled={saliendo} aria-busy={saliendo}><Icono nombre="salir" tamano={17} />{saliendo ? "Cerrando…" : "Cerrar sesión"}</button>
        </div>
      </section>
      {errorSalir && <div className="acceso__error perfil__error" role="alert"><Icono nombre="info" tamano={20} /><span>{errorSalir}</span></div>}

      <div className="perfil__metricas" aria-busy={resumenCuenta === null && !errorCuenta}>
        <a href="#/publicar"><strong>{resumenCuenta?.publicaciones ?? "—"}</strong><span>Publicaciones</span></a>
        <a href="#/guardados"><strong>{resumenCuenta?.guardados ?? "—"}</strong><span>Carros guardados</span></a>
      </div>
      {errorCuenta && <div className="acceso__error perfil__error" role="alert"><Icono nombre="info" tamano={20} /><span>{errorCuenta}</span><button className="boton boton--secundario perfil__accion" type="button" onClick={() => setIntentoCuenta((intento) => intento + 1)}>Reintentar</button></div>}

      <div className="perfil__diseno">
        <section className="tarjeta-ajustes" aria-labelledby="identidad-titulo">
          <div className="tarjeta-ajustes__titulo"><span><Icono nombre="escudo" /></span><div><h2 id="identidad-titulo">Verificación de identidad</h2><p>KYC de cédula y selfie frontal</p></div></div>
          <div className="estado-verificacion"><span className="estado-verificacion__icono"><Icono nombre={textoKyc.icono} /></span><div><strong>{textoKyc.titulo}</strong><p>{errorVerificacion || textoKyc.detalle}</p></div></div>
          <a className="boton boton--secundario boton--ancho" href="#/kyc"><Icono nombre="escudo" tamano={19} />{textoKyc.accion}</a>
          {usuario.rol === "admin" && <a className="perfil__admin" href="#/admin/kyc">Abrir revisión de identidad</a>}
        </section>

        <section className="tarjeta-ajustes" aria-labelledby="apariencia-titulo">
          <div className="tarjeta-ajustes__titulo"><span><Icono nombre="sol" /></span><div><h2 id="apariencia-titulo">Apariencia</h2><p>Elige cómo quieres ver Car Market</p></div></div>
          <div className="opciones-tema" role="group" aria-label="Tema de la aplicación">
            {([
              ["claro", "Claro", "sol"],
              ["oscuro", "Oscuro", "luna"],
              ["sistema", "Sistema", "monitor"],
            ] as [Tema, string, IconoNombre][]).map(([valor, etiqueta, icono]) => (
              <button key={valor} className={tema === valor ? "is-active" : ""} type="button" onClick={() => onTema(valor)} aria-pressed={tema === valor}><Icono nombre={icono} />{etiqueta}</button>
            ))}
          </div>
        </section>
      </div>

      <section className="perfil__privacidad">
        <Icono nombre="privacidad" tamano={26} />
        <div><h2>Qué se guarda y dónde</h2><p>Tu cuenta, sesión, publicaciones, guardados y mensajes se guardan en el servidor. Los documentos de identidad van a un bucket privado y administración los revisa de forma manual.</p></div>
      </section>
    </div>
  );
}
