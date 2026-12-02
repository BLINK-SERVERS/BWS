export const CLAVE_FAVORITOS = "ruta.favoritos";
const CLAVES_ANTERIORES = ["ruta.guardados", "ruta.gustados"] as const;

export interface AlmacenamientoPreferencias {
  getItem: (clave: string) => string | null;
  setItem: (clave: string, valor: string) => void;
  removeItem: (clave: string) => void;
}

function leerConjunto(almacenamiento: AlmacenamientoPreferencias, clave: string): Set<string> {
  try {
    const valor: unknown = JSON.parse(almacenamiento.getItem(clave) ?? "[]");
    return new Set(Array.isArray(valor) ? valor.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

export function unirFavoritos(...conjuntos: Iterable<string>[]): Set<string> {
  return new Set([...conjuntos].flatMap((conjunto) => [...conjunto]));
}

export function guardarFavoritos(almacenamiento: AlmacenamientoPreferencias, favoritos: Set<string>): void {
  almacenamiento.setItem(CLAVE_FAVORITOS, JSON.stringify([...favoritos].sort()));
}

export function leerFavoritos(almacenamiento: AlmacenamientoPreferencias): Set<string> {
  const favoritos = unirFavoritos(
    leerConjunto(almacenamiento, CLAVE_FAVORITOS),
    ...CLAVES_ANTERIORES.map((clave) => leerConjunto(almacenamiento, clave)),
  );

  try {
    guardarFavoritos(almacenamiento, favoritos);
    for (const clave of CLAVES_ANTERIORES) almacenamiento.removeItem(clave);
  } catch {
    // La colección sigue en memoria y App reintentará guardarla al cambiar.
  }

  return favoritos;
}

export function alternarFavorito(actuales: Set<string>, id: string): Set<string> {
  const nuevos = new Set(actuales);
  if (nuevos.has(id)) nuevos.delete(id);
  else nuevos.add(id);
  return nuevos;
}
