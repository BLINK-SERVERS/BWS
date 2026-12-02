import { useEffect, useRef, useState } from "react";
import type { Usuario } from "../datos/auth";
import {
  type DetalleAdminKyc,
  type DocumentoAdminKyc,
  type SolicitudAdminKyc,
  type EstadoKyc,
  type TipoDocumentoKyc,
  decidirKycAdmin,
  descargarDocumentoKyc,
  detalleKycAdmin,
  listarKycAdmin,
} from "../datos/kyc";
import { Acceso } from "../componentes/Acceso";
import { Icono } from "../componentes/Icono";

interface AdminKycProps {
  usuario: Usuario | null;
  comprobando: boolean;
  errorSesion: string;
  onAutenticado: (usuario: Usuario) => void;
}

type DecisionKyc = "aprobado" | "rechazado";

const estados: Record<EstadoKyc, string> = {
  no_enviado: "Sin enviar",
  pendiente: "Pendiente",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
};

const tipos: Record<TipoDocumentoKyc, string> = {
  cedula_frente: "Cédula frontal",
  cedula_reverso: "Cédula reverso",
  selfie: "Selfie",
};

function fechaLarga(valor: string | null): string {
  if (!valor) return "Sin fecha";
  return new Intl.DateTimeFormat("es-VE", {
    timeZone: "America/Caracas",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(valor));
}

function mensajeDe(error: unknown): string {
  return error instanceof Error ? error.message : "No pudimos completar la operación.";
}

export function AdminKyc({ usuario, comprobando, errorSesion, onAutenticado }: AdminKycProps) {
  const [solicitudes, setSolicitudes] = useState<SolicitudAdminKyc[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [recarga, setRecarga] = useState(0);
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<DetalleAdminKyc | null>(null);
  const [documentos, setDocumentos] = useState<DocumentoAdminKyc[]>([]);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [abriendo, setAbriendo] = useState<string | null>(null);
  const [previa, setPrevia] = useState<{ id: string; url: string } | null>(null);
  const [decision, setDecision] = useState<DecisionKyc | null>(null);
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const peticionFoto = useRef(0);

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    setError("");
    listarKycAdmin()
      .then((lista) => {
        if (vigente) setSolicitudes(lista);
      })
      .catch((fallo: unknown) => {
        if (vigente) setError(mensajeDe(fallo));
      })
      .finally(() => {
        if (vigente) setCargando(false);
      });
    return () => { vigente = false; };
  }, [recarga]);

  useEffect(() => {
    if (!seleccion) {
      setDetalle(null);
      setDocumentos([]);
      return;
    }
    let vigente = true;
    setCargandoDetalle(true);
    setDetalle(null);
    setDocumentos([]);
    setDecision(null);
    setMotivo("");
    detalleKycAdmin(seleccion)
      .then((resultado) => {
        if (vigente) {
          setDetalle(resultado.solicitud);
          setDocumentos(resultado.documentos);
        }
      })
      .catch((fallo: unknown) => {
        if (vigente) setError(mensajeDe(fallo));
      })
      .finally(() => {
        if (vigente) setCargandoDetalle(false);
      });
    return () => { vigente = false; };
  }, [seleccion]);

  useEffect(() => {
    return () => {
      if (previa) URL.revokeObjectURL(previa.url);
    };
  }, [previa]);

  function elegir(id: string) {
    peticionFoto.current += 1;
    setAbriendo(null);
    setSeleccion(id);
  }

  async function abrirDocumento(documento: DocumentoAdminKyc) {
    const peticion = ++peticionFoto.current;
    setAbriendo(documento.documento_id);
    setError("");
    try {
      const imagen = await descargarDocumentoKyc(documento.documento_id);
      if (peticion !== peticionFoto.current) return;
      setPrevia({ id: documento.documento_id, url: URL.createObjectURL(imagen) });
    } catch (fallo) {
      if (peticion === peticionFoto.current) setError(mensajeDe(fallo));
    } finally {
      if (peticion === peticionFoto.current) setAbriendo(null);
    }
  }

  async function confirmarDecision() {
    if (!detalle || !decision) return;
    const razon = motivo.trim();
    if (decision === "rechazado" && razon.length < 3) {
      setError("Explica el motivo del rechazo en al menos 3 caracteres.");
      return;
    }
    setEnviando(true);
    setError("");
    try {
      await decidirKycAdmin(detalle.solicitud_id, decision, razon, detalle.revision_documentos);
      setAviso(decision === "aprobado" ? "Verificación aprobada." : "Solicitud rechazada. La persona ya puede corregir y enviar otra.");
      peticionFoto.current += 1;
      setPrevia(null);
      setSeleccion(null);
      setRecarga((actual) => actual + 1);
    } catch (fallo) {
      setError(mensajeDe(fallo));
    } finally {
      setEnviando(false);
    }
  }

  if (comprobando) {
    return <div className="pagina acceso acceso--cargando" role="status"><span className="acceso__cargando" aria-hidden="true" /><h1>Comprobando tu sesión…</h1></div>;
  }

  if (!usuario) return <Acceso comprobando={false} errorSesion={errorSesion} onAutenticado={onAutenticado} />;

  if (usuario.rol !== "admin") {
    return (
      <div className="pagina kyc-admin">
        <header className="pagina__cabecera">
          <p className="eyebrow">Revisión de identidad</p>
          <h1>Esta sección es sólo para administración.</h1>
        </header>
        <div className="kyc__aviso"><Icono nombre="bloquear" tamano={22} /><span>Tu cuenta no tiene permiso para abrir documentos de identidad.</span></div>
      </div>
    );
  }

  const propia = detalle?.usuario_id === usuario.id;
  const puedeDecidir = detalle?.estado === "pendiente" && !propia;

  return (
    <div className="pagina kyc-admin">
      <header className="pagina__cabecera">
        <p className="eyebrow">Revisión de identidad</p>
        <h1>Verificación manual.</h1>
        <p>Compara la cédula con la selfie. Aprueba sólo cuando los datos coincidan y el documento se pueda leer.</p>
      </header>

      <div className="kyc__aviso"><Icono nombre="privacidad" tamano={22} /><span>Abre cada foto sólo cuando la necesites. No copies estos documentos en el chat ni en otros servicios.</span></div>
      {aviso && <div className="kyc__estado kyc__estado--aprobado" role="status"><Icono nombre="check" tamano={22} /><span>{aviso}</span></div>}
      {error && <div className="kyc__error" role="alert"><Icono nombre="info" tamano={22} /><span>{error}</span></div>}

      <div className="kyc-admin__layout">
        <section className="kyc-admin__lista" aria-labelledby="kyc-lista-titulo" aria-busy={cargando}>
          <div className="kyc-admin__cabecera">
            <h2 id="kyc-lista-titulo">Solicitudes</h2>
            <p>{cargando ? "Cargando…" : `${solicitudes.length} ${solicitudes.length === 1 ? "solicitud" : "solicitudes"}`}</p>
          </div>
          {!cargando && solicitudes.length === 0 && <p className="kyc-admin__vacio">Todavía no hay solicitudes.</p>}
          {solicitudes.map((solicitud) => (
            <button
              type="button"
              className="kyc-admin__solicitud"
              key={solicitud.solicitud_id}
              aria-pressed={seleccion === solicitud.solicitud_id}
              onClick={() => elegir(solicitud.solicitud_id)}
            >
              <strong>{solicitud.nombre}</strong>
              <span>{estados[solicitud.estado]} · Intento {solicitud.intento}</span>
              <span>{solicitud.ciudad} · {fechaLarga(solicitud.enviado_en)}</span>
            </button>
          ))}
        </section>

        <section className="kyc-admin__detalle" aria-labelledby="kyc-detalle-titulo" aria-busy={cargandoDetalle}>
          <div className="kyc-admin__cabecera">
            <h2 id="kyc-detalle-titulo">{detalle?.nombre ?? "Detalle de la solicitud"}</h2>
            <p>{detalle ? `${detalle.ciudad} · ${estados[detalle.estado]} · ${fechaLarga(detalle.enviado_en)}` : "Elige una solicitud para revisarla."}</p>
          </div>

          {cargandoDetalle && <p className="kyc-admin__vacio" role="status">Cargando documentos…</p>}
          {!cargandoDetalle && !detalle && <p className="kyc-admin__vacio">Selecciona una persona de la lista.</p>}

          {detalle && (
            <>
              {detalle.motivo_rechazo && <div className="kyc__aviso"><Icono nombre="info" tamano={20} /><span><strong>Rechazo anterior:</strong> {detalle.motivo_rechazo}</span></div>}
              {propia && detalle.estado === "pendiente" && <div className="kyc__aviso"><Icono nombre="bloquear" tamano={20} /><span>No puedes revisar tu propia solicitud. Pídele la decisión a otra persona administradora.</span></div>}

              <div className="kyc-admin__documentos">
                {documentos.map((documento) => (
                  <figure className="kyc-admin__documento" key={documento.documento_id}>
                    {previa?.id === documento.documento_id ? (
                      <img src={previa.url} alt={`${tipos[documento.documento_tipo]} de ${detalle.nombre}`} />
                    ) : (
                      <div className="kyc-admin__vacio"><Icono nombre="imagen" tamano={28} /><p>Foto sin abrir</p></div>
                    )}
                    <figcaption>
                      <strong>{tipos[documento.documento_tipo]}</strong>
                      <p>{documento.documento_ancho} × {documento.documento_alto} · {Math.ceil(documento.documento_bytes / 1024)} KiB</p>
                      {previa?.id === documento.documento_id ? (
                        <button type="button" className="boton boton--secundario" onClick={() => { peticionFoto.current += 1; setPrevia(null); }}>Cerrar foto</button>
                      ) : (
                        <button type="button" className="boton boton--secundario" disabled={abriendo !== null} onClick={() => abrirDocumento(documento)}>
                          {abriendo === documento.documento_id ? "Abriendo…" : "Abrir foto"}
                        </button>
                      )}
                    </figcaption>
                  </figure>
                ))}
                {!cargandoDetalle && documentos.length === 0 && <p className="kyc-admin__vacio">Esta solicitud no tiene documentos disponibles.</p>}
              </div>

              {puedeDecidir && (
                <div className="kyc-admin__decision">
                  {!decision && (
                    <div className="kyc__acciones">
                      <button type="button" className="boton boton--primario" onClick={() => setDecision("aprobado")}><Icono nombre="verificado" tamano={19} />Aprobar</button>
                      <button type="button" className="boton boton--peligro" onClick={() => setDecision("rechazado")}>Rechazar</button>
                    </div>
                  )}

                  {decision && (
                    <>
                      {decision === "rechazado" && (
                        <label className="campo">
                          <span>Motivo del rechazo</span>
                          <textarea value={motivo} maxLength={500} required onChange={(evento) => setMotivo(evento.target.value)} placeholder="Explica qué debe corregir la persona." aria-describedby="kyc-motivo-ayuda" />
                          <small id="kyc-motivo-ayuda">Entre 3 y 500 caracteres. La persona verá este motivo.</small>
                        </label>
                      )}
                      <div className="kyc__aviso"><Icono nombre="info" tamano={20} /><span>{decision === "aprobado" ? `Vas a marcar a ${detalle.nombre} como verificado.` : `Vas a rechazar la solicitud de ${detalle.nombre}. Podrá enviar otra.`}</span></div>
                      <div className="kyc__acciones">
                        <button type="button" className={`boton ${decision === "rechazado" ? "boton--peligro" : "boton--primario"}`} disabled={enviando} onClick={confirmarDecision}>
                          {enviando ? "Guardando…" : decision === "aprobado" ? "Confirmar aprobación" : "Confirmar rechazo"}
                        </button>
                        <button type="button" className="boton boton--secundario" disabled={enviando} onClick={() => { setDecision(null); setMotivo(""); }}>Volver</button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
