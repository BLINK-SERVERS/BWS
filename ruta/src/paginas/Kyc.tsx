import { useEffect, useState, type ChangeEvent } from "react";
import { Acceso } from "../componentes/Acceso";
import { Icono } from "../componentes/Icono";
import type { Usuario } from "../datos/auth";
import {
  consentirKyc,
  consultarKyc,
  eliminarKyc,
  enviarKyc,
  prepararJpeg,
  subirDocumentoKyc,
  type TipoDocumentoKyc,
  type VerificacionKyc,
} from "../datos/kyc";
import "../estilos/kyc.css";

interface KycProps {
  usuario: Usuario | null;
  comprobando: boolean;
  errorSesion: string;
  onAutenticado: (usuario: Usuario) => void;
}

interface FotoKyc {
  blob: Blob;
  url: string;
}

type FotosKyc = Partial<Record<TipoDocumentoKyc, FotoKyc>>;

const documentos: { tipo: TipoDocumentoKyc; titulo: string; ayuda: string; captura: "user" | "environment"; opcional?: boolean }[] = [
  { tipo: "cedula_frente", titulo: "Cédula frontal", ayuda: "Fotografía la parte frontal completa, sin recortes ni reflejos.", captura: "environment" },
  { tipo: "cedula_reverso", titulo: "Cédula posterior", ayuda: "Opcional. Fotografía la parte posterior si quieres incluirla.", captura: "environment", opcional: true },
  { tipo: "selfie", titulo: "Selfie frontal", ayuda: "Mira a la cámara y mantén el rostro completo dentro del cuadro.", captura: "user" },
];

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : "No pudimos completar la operación. Inténtalo de nuevo.";
}

function fechaLegible(valor: string | null): string {
  if (!valor) return "";
  return new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(valor));
}

export function Kyc({ usuario, comprobando, errorSesion, onAutenticado }: KycProps) {
  const [verificacion, setVerificacion] = useState<VerificacionKyc | null>(null);
  const [cargando, setCargando] = useState(true);
  const [consentimiento, setConsentimiento] = useState(false);
  const [fotos, setFotos] = useState<FotosKyc>({});
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState("");
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);

  useEffect(() => {
    if (!usuario) {
      setVerificacion(null);
      setCargando(false);
      setError("");
      return;
    }
    let activo = true;
    setCargando(true);
    setError("");
    consultarKyc()
      .then((estado) => {
        if (activo) setVerificacion(estado);
      })
      .catch((fallo: unknown) => {
        if (activo) setError(mensajeDe(fallo));
      })
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, [usuario]);

  useEffect(() => () => {
    for (const foto of Object.values(fotos)) if (foto) URL.revokeObjectURL(foto.url);
  }, [fotos]);

  if (!usuario) return <Acceso comprobando={comprobando} errorSesion={errorSesion} onAutenticado={onAutenticado} />;

  async function empezar() {
    if (!verificacion || !consentimiento) return;
    setTrabajando(true);
    setError("");
    try {
      const solicitudId = await consentirKyc(verificacion.consentimientoVersion);
      setVerificacion({ ...verificacion, estado: "no_enviado", solicitudId, intento: verificacion.intento + 1, enviadoEn: null, decididoEn: null, motivoRechazo: null });
      setConsentimiento(false);
    } catch (fallo) {
      setError(mensajeDe(fallo));
    } finally {
      setTrabajando(false);
    }
  }

  async function elegirFoto(evento: ChangeEvent<HTMLInputElement>, tipo: TipoDocumentoKyc) {
    const archivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!archivo) return;
    setTrabajando(true);
    setError("");
    try {
      const blob = await prepararJpeg(archivo);
      setFotos((actuales) => {
        const anterior = actuales[tipo];
        if (anterior) URL.revokeObjectURL(anterior.url);
        return { ...actuales, [tipo]: { blob, url: URL.createObjectURL(blob) } };
      });
    } catch (fallo) {
      setError(mensajeDe(fallo));
    } finally {
      setTrabajando(false);
    }
  }

  async function enviar() {
    if (!verificacion?.solicitudId || !fotos.cedula_frente || !fotos.selfie) {
      setError("Falta la cédula frontal o la selfie.");
      return;
    }
    setTrabajando(true);
    setError("");
    try {
      for (const documento of documentos) {
        const foto = fotos[documento.tipo];
        if (foto) await subirDocumentoKyc(verificacion.solicitudId, documento.tipo, foto.blob);
      }
      await enviarKyc(verificacion.solicitudId);
      setVerificacion({ ...verificacion, estado: "pendiente", enviadoEn: new Date().toISOString(), decididoEn: null, motivoRechazo: null });
      setFotos({});
    } catch (fallo) {
      setError(mensajeDe(fallo));
    } finally {
      setTrabajando(false);
    }
  }

  async function borrar() {
    if (!verificacion?.solicitudId) return;
    setTrabajando(true);
    setError("");
    try {
      await eliminarKyc(verificacion.solicitudId);
      setVerificacion({ ...verificacion, estado: "no_enviado", solicitudId: null, enviadoEn: null, decididoEn: null, motivoRechazo: null });
      setFotos({});
      setConfirmarBorrado(false);
    } catch (fallo) {
      setError(mensajeDe(fallo));
    } finally {
      setTrabajando(false);
    }
  }

  if (cargando) {
    return <div className="pagina kyc" role="status"><span className="acceso__cargando" aria-hidden="true" /><h1>Cargando tu verificación…</h1></div>;
  }
  if (!verificacion) {
    return <div className="pagina kyc"><div className="kyc__error" role="alert"><Icono nombre="info" /><span>{error || "No pudimos cargar la verificación."}</span></div><button className="boton boton--secundario" type="button" onClick={() => window.location.reload()}>Reintentar</button></div>;
  }

  const capturando = verificacion.estado === "no_enviado" && verificacion.solicitudId !== null;
  const puedeBorrar = verificacion.solicitudId !== null && verificacion.estado !== "no_enviado";

  return (
    <div className="pagina kyc">
      <header className="pagina__cabecera">
        <p className="eyebrow">Verificación de identidad</p>
        <h1>Verifica tu cuenta.</h1>
        <p>Revisamos tu cédula y una selfie frontal antes de mostrar la marca de verificado.</p>
      </header>

      <div className="kyc__aviso"><Icono nombre="info" tamano={20} /><span>Piloto de revisión manual. Usa imágenes de prueba hasta que Blink confirme el flujo.</span></div>
      {error && <div className="kyc__error" role="alert"><Icono nombre="info" /><span>{error}</span></div>}

      {verificacion.estado === "aprobado" && (
        <section className="kyc__estado kyc__estado--aprobado" aria-labelledby="kyc-aprobado">
          <span className="kyc__estado__icono"><Icono nombre="verificado" tamano={30} /></span>
          <div><h2 id="kyc-aprobado">Identidad verificada</h2><p>Aprobada el {fechaLegible(verificacion.decididoEn)}. La marca aparece en tu perfil y tus publicaciones.</p></div>
        </section>
      )}

      {verificacion.estado === "pendiente" && (
        <section className="kyc__estado" aria-labelledby="kyc-pendiente">
          <span className="kyc__estado__icono"><Icono nombre="calendario" tamano={30} /></span>
          <div><h2 id="kyc-pendiente">En revisión</h2><p>Enviaste los documentos el {fechaLegible(verificacion.enviadoEn)}. Administración revisará la solicitud.</p></div>
        </section>
      )}

      {verificacion.estado === "rechazado" && (
        <section className="kyc__estado kyc__estado--rechazado" aria-labelledby="kyc-rechazado">
          <span className="kyc__estado__icono"><Icono nombre="info" tamano={30} /></span>
          <div><h2 id="kyc-rechazado">Necesitamos otras imágenes</h2><p>{verificacion.motivoRechazo || "Revisa las fotos y vuelve a enviarlas."}</p></div>
        </section>
      )}

      {(verificacion.estado === "no_enviado" || verificacion.estado === "rechazado") && !capturando && (
        <section className="kyc__consentimiento" aria-labelledby="kyc-consentimiento-titulo">
          <div className="kyc__paso"><span>1</span><div><h2 id="kyc-consentimiento-titulo">Autoriza la revisión</h2><p>Las imágenes se guardan en un bucket privado. No aparecen en el feed ni en el chat. El acceso queda limitado a tu cuenta y administración.</p></div></div>
          <ul className="kyc__privacidad">
            <li><Icono nombre="privacidad" tamano={20} />Los borradores se eliminan a las 24 horas; los archivos de solicitudes pendientes o rechazadas, a los 30 días, y los aprobados, a los 90.</li>
            <li><Icono nombre="escudo" tamano={20} />Conservamos la solicitud, los hashes y la auditoría después de borrar los archivos.</li>
            <li><Icono nombre="escudo" tamano={20} />El servidor quita los metadatos de las fotos antes de guardarlas.</li>
            <li><Icono nombre="basura" tamano={20} />Puedes eliminar tu solicitud y tus documentos desde esta página.</li>
          </ul>
          <label className="kyc__check"><input type="checkbox" checked={consentimiento} onChange={(evento) => setConsentimiento(evento.target.checked)} /><span>Acepto que Car Market guarde estas imágenes para revisar mi identidad. No se publican.</span></label>
          <button className="boton boton--primario" type="button" disabled={!consentimiento || trabajando} onClick={empezar} aria-busy={trabajando}>{trabajando ? "Abriendo…" : verificacion.estado === "rechazado" ? "Enviar otra vez" : "Continuar"}</button>
        </section>
      )}

      {capturando && (
        <section className="kyc__captura" aria-labelledby="kyc-captura-titulo">
          <div className="kyc__paso"><span>2</span><div><h2 id="kyc-captura-titulo">Toma las fotos</h2><p>La cédula frontal y la selfie son obligatorias. La posterior es opcional.</p></div></div>
          <div className="kyc__documentos">
            {documentos.map((documento) => {
              const foto = fotos[documento.tipo];
              return (
                <div className="kyc__documento" key={documento.tipo}>
                  <div className="kyc__previa">
                    {foto ? <img src={foto.url} alt={`Vista previa de ${documento.titulo.toLowerCase()}`} /> : <Icono nombre={documento.tipo === "selfie" ? "usuario" : "tarjeta"} tamano={38} />}
                  </div>
                  <div className="kyc__documento__texto"><h3>{documento.titulo}{documento.opcional && <span>Opcional</span>}</h3><p>{documento.ayuda}</p></div>
                  <label className="boton boton--secundario kyc__elegir">
                    <Icono nombre="camara" tamano={18} />{foto ? "Cambiar" : "Elegir foto"}
                    <input type="file" accept="image/*" capture={documento.captura} onChange={(evento) => void elegirFoto(evento, documento.tipo)} disabled={trabajando} />
                  </label>
                </div>
              );
            })}
          </div>
          <div className="kyc__acciones">
            <button className="boton boton--primario" type="button" onClick={enviar} disabled={trabajando || !fotos.cedula_frente || !fotos.selfie} aria-busy={trabajando}>{trabajando ? "Enviando…" : "Enviar a revisión"}</button>
            <button className="boton boton--secundario" type="button" onClick={borrar} disabled={trabajando}>Cancelar y borrar</button>
          </div>
        </section>
      )}

      {puedeBorrar && (
        <section className="kyc__eliminar">
          {confirmarBorrado ? (
            <><p>Se bloqueará el acceso a los documentos y se quitará la marca de verificado.</p><button className="boton boton--peligro" type="button" onClick={borrar} disabled={trabajando}>Sí, eliminar</button><button className="boton boton--secundario" type="button" onClick={() => setConfirmarBorrado(false)}>Conservar</button></>
          ) : (
            <button className="boton boton--secundario" type="button" onClick={() => setConfirmarBorrado(true)}><Icono nombre="basura" tamano={18} />Eliminar documentos</button>
          )}
        </section>
      )}
    </div>
  );
}
