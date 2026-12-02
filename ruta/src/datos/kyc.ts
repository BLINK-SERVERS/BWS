export type EstadoKyc = "no_enviado" | "pendiente" | "aprobado" | "rechazado";
export type TipoDocumentoKyc = "cedula_frente" | "cedula_reverso" | "selfie";

export interface VerificacionKyc {
  estado: EstadoKyc;
  solicitudId: string | null;
  intento: number;
  enviadoEn: string | null;
  decididoEn: string | null;
  motivoRechazo: string | null;
  consentimientoVersion: string;
}

export interface SolicitudAdminKyc {
  solicitud_id: string;
  usuario_id: string;
  nombre: string;
  ciudad: string;
  estado: EstadoKyc;
  intento: number;
  enviado_en: string | null;
  creado_en: string | null;
}

export interface DocumentoAdminKyc {
  documento_id: string;
  documento_tipo: TipoDocumentoKyc;
  documento_bytes: number;
  documento_ancho: number;
  documento_alto: number;
  documento_hash: string;
}

export interface DetalleAdminKyc extends SolicitudAdminKyc {
  decidido_en: string | null;
  motivo_rechazo: string | null;
  revision_documentos: string;
}

export class ErrorKyc extends Error {
  constructor(mensaje: string, readonly estado: number) {
    super(mensaje);
    this.name = "ErrorKyc";
  }
}

async function pedir(ruta: string, opciones: RequestInit = {}): Promise<unknown> {
  let respuesta: Response;
  try {
    respuesta = await fetch(ruta, {
      credentials: "same-origin",
      cache: "no-store",
      ...opciones,
    });
  } catch {
    throw new ErrorKyc("No pudimos conectar con Car Market. Revisa tu conexión.", 0);
  }
  let datos: unknown;
  try {
    datos = await respuesta.json() as unknown;
  } catch {
    throw new ErrorKyc("Car Market respondió de forma inesperada.", respuesta.status);
  }
  if (!respuesta.ok) {
    const mensaje = typeof datos === "object" && datos !== null && "error" in datos && typeof datos.error === "string"
      ? datos.error
      : "No pudimos completar la operación.";
    throw new ErrorKyc(mensaje, respuesta.status);
  }
  return datos;
}

function verificacionDe(valor: unknown): VerificacionKyc {
  if (typeof valor !== "object" || valor === null) throw new ErrorKyc("No recibimos el estado de verificación.", 500);
  const datos = valor as Record<string, unknown>;
  if (typeof datos.estado !== "string" || !["no_enviado", "pendiente", "aprobado", "rechazado"].includes(datos.estado)) {
    throw new ErrorKyc("El estado de verificación no es válido.", 500);
  }
  return {
    estado: datos.estado as EstadoKyc,
    solicitudId: typeof datos.solicitudId === "string" ? datos.solicitudId : null,
    intento: typeof datos.intento === "number" ? datos.intento : 0,
    enviadoEn: typeof datos.enviadoEn === "string" ? datos.enviadoEn : null,
    decididoEn: typeof datos.decididoEn === "string" ? datos.decididoEn : null,
    motivoRechazo: typeof datos.motivoRechazo === "string" ? datos.motivoRechazo : null,
    consentimientoVersion: typeof datos.consentimientoVersion === "string" ? datos.consentimientoVersion : "",
  };
}

export async function consultarKyc(): Promise<VerificacionKyc> {
  return verificacionDe(await pedir("/api/kyc"));
}

export async function consentirKyc(version: string): Promise<string> {
  const datos = await pedir("/api/kyc/consentimiento", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ version }),
  });
  if (typeof datos !== "object" || datos === null || !("solicitudId" in datos) || typeof datos.solicitudId !== "string") {
    throw new ErrorKyc("No pudimos iniciar la verificación.", 500);
  }
  return datos.solicitudId;
}

export async function subirDocumentoKyc(solicitudId: string, tipo: TipoDocumentoKyc, imagen: Blob): Promise<string> {
  const datos = await pedir(`/api/kyc/documentos?solicitud=${encodeURIComponent(solicitudId)}&tipo=${encodeURIComponent(tipo)}`, {
    method: "POST",
    headers: { "content-type": "image/jpeg" },
    body: imagen,
  });
  if (typeof datos !== "object" || datos === null || !("documentoId" in datos) || typeof datos.documentoId !== "string") {
    throw new ErrorKyc("No pudimos subir el documento.", 500);
  }
  return datos.documentoId;
}

export async function enviarKyc(solicitudId: string): Promise<void> {
  await pedir("/api/kyc/envios", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ solicitudId }),
  });
}

export async function eliminarKyc(solicitudId: string): Promise<void> {
  await pedir(`/api/kyc?solicitud=${encodeURIComponent(solicitudId)}`, { method: "DELETE" });
}

function objetoDe(valor: unknown): Record<string, unknown> {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    throw new ErrorKyc("Car Market respondió con datos incompletos.", 500);
  }
  return valor as Record<string, unknown>;
}

function textoDe(valor: unknown): string {
  if (typeof valor !== "string") throw new ErrorKyc("Car Market respondió con datos incompletos.", 500);
  return valor;
}

function estadoDe(valor: unknown): EstadoKyc {
  if (valor === "no_enviado" || valor === "pendiente" || valor === "aprobado" || valor === "rechazado") return valor;
  throw new ErrorKyc("El estado de verificación no es válido.", 500);
}

function tipoDocumentoDe(valor: unknown): TipoDocumentoKyc {
  if (valor === "cedula_frente" || valor === "cedula_reverso" || valor === "selfie") return valor;
  throw new ErrorKyc("El tipo de documento no es válido.", 500);
}

function solicitudAdminDe(valor: unknown): SolicitudAdminKyc {
  const datos = objetoDe(valor);
  return {
    solicitud_id: textoDe(datos.solicitud_id),
    usuario_id: textoDe(datos.usuario_id),
    nombre: textoDe(datos.nombre),
    ciudad: textoDe(datos.ciudad),
    estado: estadoDe(datos.estado),
    intento: typeof datos.intento === "number" ? datos.intento : 0,
    enviado_en: typeof datos.enviado_en === "string" ? datos.enviado_en : null,
    creado_en: typeof datos.creado_en === "string" ? datos.creado_en : null,
  };
}

function detalleAdminDe(valor: unknown): DetalleAdminKyc {
  const datos = objetoDe(valor);
  return {
    ...solicitudAdminDe(datos),
    decidido_en: typeof datos.decidido_en === "string" ? datos.decidido_en : null,
    motivo_rechazo: typeof datos.motivo_rechazo === "string" ? datos.motivo_rechazo : null,
    revision_documentos: typeof datos.revision_documentos === "string" ? datos.revision_documentos : "",
  };
}

function documentoAdminDe(valor: unknown): DocumentoAdminKyc {
  const datos = objetoDe(valor);
  return {
    documento_id: textoDe(datos.documento_id),
    documento_tipo: tipoDocumentoDe(datos.documento_tipo),
    documento_bytes: typeof datos.documento_bytes === "number" ? datos.documento_bytes : 0,
    documento_ancho: typeof datos.documento_ancho === "number" ? datos.documento_ancho : 0,
    documento_alto: typeof datos.documento_alto === "number" ? datos.documento_alto : 0,
    documento_hash: textoDe(datos.documento_hash),
  };
}

export async function listarKycAdmin(): Promise<SolicitudAdminKyc[]> {
  const datos = objetoDe(await pedir("/api/kyc/admin/solicitudes"));
  if (!Array.isArray(datos.solicitudes)) throw new ErrorKyc("No pudimos leer las solicitudes.", 500);
  return datos.solicitudes.map(solicitudAdminDe);
}

export async function detalleKycAdmin(solicitudId: string): Promise<{ solicitud: DetalleAdminKyc; documentos: DocumentoAdminKyc[] }> {
  const datos = objetoDe(await pedir(`/api/kyc/admin/solicitudes/${encodeURIComponent(solicitudId)}`));
  if (!Array.isArray(datos.documentos)) throw new ErrorKyc("No pudimos leer la solicitud.", 500);
  return { solicitud: detalleAdminDe(datos.solicitud), documentos: datos.documentos.map(documentoAdminDe) };
}

export async function descargarDocumentoKyc(documentoId: string): Promise<Blob> {
  const respuesta = await fetch(`/api/kyc/documentos/${encodeURIComponent(documentoId)}`, {
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!respuesta.ok) throw new ErrorKyc("No pudimos abrir el documento.", respuesta.status);
  const imagen = await respuesta.blob();
  if (imagen.type !== "image/jpeg") throw new ErrorKyc("El documento no tiene un formato válido.", 500);
  return imagen;
}

export async function decidirKycAdmin(
  solicitudId: string,
  decision: "aprobado" | "rechazado",
  motivo: string,
  revisionDocumental: string,
): Promise<void> {
  await pedir(`/api/kyc/admin/solicitudes/${encodeURIComponent(solicitudId)}/decision`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ decision, motivo, revisionDocumental }),
  });
}

export async function prepararJpeg(archivo: File): Promise<Blob> {
  if (!archivo.type.startsWith("image/") || archivo.type === "image/svg+xml" || archivo.type === "image/gif") {
    throw new ErrorKyc("Elige una foto JPEG, PNG o WebP.", 415);
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(archivo);
  } catch {
    throw new ErrorKyc("No pudimos leer esa foto. Conviértela a JPEG e inténtalo de nuevo.", 415);
  }
  try {
    if (bitmap.width < 640 || bitmap.height < 480 || bitmap.width * bitmap.height > 12_000_000) {
      throw new ErrorKyc("La foto debe medir al menos 640 × 480 y no superar 12 megapíxeles.", 415);
    }
    const escala = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.max(1, Math.round(bitmap.width * escala));
    lienzo.height = Math.max(1, Math.round(bitmap.height * escala));
    const contexto = lienzo.getContext("2d");
    if (!contexto) throw new ErrorKyc("Tu navegador no pudo preparar la foto.", 500);
    contexto.drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
    const blob = await new Promise<Blob | null>((resolve) => lienzo.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new ErrorKyc("Tu navegador no pudo preparar la foto.", 500);
    return blob;
  } finally {
    bitmap.close();
  }
}
