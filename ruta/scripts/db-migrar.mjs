import { readdir, readFile, stat } from "node:fs/promises";
import pg from "pg";

const archivo = process.env.RUTA_NEON_FILE ?? "/home/prodz/.config/ruta/neon.json";
const modo = (await stat(archivo)).mode & 0o777;
if (modo !== 0o600) throw new Error("La configuración local de Neon debe tener permisos 0600.");
const config = JSON.parse(await readFile(archivo, "utf8"));
if (!config.ownerDirect || !config.appPassword) throw new Error("Falta la configuración local de Neon.");
if (process.env.RUTA_NEON_BRANCH && config.branchId !== process.env.RUTA_NEON_BRANCH) {
  throw new Error("La rama Neon no coincide con la autorizada para esta migración.");
}
const uri = new URL(config.ownerDirect);
if (uri.hostname.includes("-pooler")) throw new Error("Las migraciones requieren una conexión directa, sin pooler.");
uri.searchParams.set("sslmode", "verify-full");
const conexion = uri.toString();

const cliente = new pg.Client({ connectionString: conexion });
await cliente.connect();

try {
  await cliente.query("begin");
  const rol = await cliente.query(`
    select rolsuper, rolbypassrls, rolcanlogin, rolcreatedb, rolcreaterole, rolreplication
    from pg_roles
    where rolname = 'ruta_app'
  `);
  try {
    if (rol.rowCount === 0) {
      await cliente.query(`create role ruta_app login nosuperuser nocreatedb nocreaterole noreplication nobypassrls password ${cliente.escapeLiteral(config.appPassword)}`);
    } else {
      const atributos = rol.rows[0];
      if (atributos.rolsuper || atributos.rolbypassrls || !atributos.rolcanlogin || atributos.rolcreatedb || atributos.rolcreaterole || atributos.rolreplication) {
        throw new Error("El rol ruta_app tiene privilegios que esta aplicación no admite.");
      }
      await cliente.query(`alter role ruta_app password ${cliente.escapeLiteral(config.appPassword)}`);
    }
  } catch (error) {
    if (error instanceof Error && error.message === "El rol ruta_app tiene privilegios que esta aplicación no admite.") throw error;
    throw new Error("No pudimos preparar el rol ruta_app con la configuración local.");
  }
  await cliente.query("create schema if not exists ruta");
  await cliente.query(`
    create table if not exists ruta.migraciones (
      nombre text primary key,
      aplicada_en timestamptz not null default now()
    )
  `);

  const directorio = new URL("../migrations/", import.meta.url);
  const migraciones = (await readdir(directorio))
    .filter((nombre) => /^\d{4}_[\w-]+\.sql$/.test(nombre))
    .sort();
  for (const nombre of migraciones) {
    const aplicada = await cliente.query("select 1 from ruta.migraciones where nombre = $1", [nombre]);
    if (aplicada.rowCount > 0) continue;
    const sql = await readFile(new URL(nombre, directorio), "utf8");
    await cliente.query(sql);
    await cliente.query("insert into ruta.migraciones (nombre) values ($1)", [nombre]);
    console.log(`Migración aplicada: ${nombre}`);
  }
  await cliente.query("commit");
} catch (error) {
  await cliente.query("rollback");
  throw error;
} finally {
  await cliente.end();
}

const verificacion = new pg.Client({ connectionString: conexion });
await verificacion.connect();
try {
  const rol = await verificacion.query(`
    select rolsuper, rolbypassrls, rolcanlogin
    from pg_roles
    where rolname = 'ruta_app'
  `);
  console.log(`Migración aplicada; rol ruta_app: ${JSON.stringify(rol.rows[0])}`);
} finally {
  await verificacion.end();
}
