import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import pg from "pg";

const ARCHIVO_CONFIG = "/home/prodz/.config/ruta/neon-social-kyc-test.json";
const RAMA_AUTORIZADA = "br-small-cake-be04aeih";
const modo = (await stat(ARCHIVO_CONFIG)).mode & 0o777;
assert.equal(modo, 0o600, "La configuración privada debe tener permisos 0600.");
const config = JSON.parse(await readFile(ARCHIVO_CONFIG, "utf8"));
assert.equal(config.branchId, RAMA_AUTORIZADA, "La rama Neon no está autorizada.");
assert.equal(typeof config.ownerDirect, "string");
assert.ok(config.ownerDirect.length > 0, "Falta ownerDirect.");
assert.equal(typeof config.appPassword, "string");
assert.ok(config.appPassword.length > 0, "Falta appPassword.");

function uriVerifyFull(valor) {
  const uri = new URL(valor);
  assert.ok(uri.protocol === "postgres:" || uri.protocol === "postgresql:", "Se requiere una URI PostgreSQL.");
  uri.searchParams.set("sslmode", "verify-full");
  return uri.toString();
}

const uriOwner = uriVerifyFull(config.ownerDirect);
const uriApp = new URL(uriOwner);
uriApp.username = "ruta_app";
uriApp.password = config.appPassword;
const opciones = { connectionTimeoutMillis: 10_000, query_timeout: 30_000 };
const owner = new pg.Client({ connectionString: uriOwner, application_name: "ruta_social_chat_test_owner", ...opciones });
let app = new pg.Client({ connectionString: uriApp.toString(), application_name: "ruta_social_chat_test_app", ...opciones });
const clientesAuxiliares = [];
const resultados = { pass: [], fail: [], blocked: [] };
const idsUsuarios = new Set();
const idsPublicaciones = new Set();
const clavesR2 = new Set();
const clavesLimite = new Set();
const idsConversaciones = new Set();
const idsMensajes = new Set();
const corrida = `${Date.now()}-${randomUUID()}`;
const corto = randomUUID().replaceAll("-", "").slice(0, 12);
const marcaSintetica = `SC${corto}`;
const prefijoCorreo = `social-chat-db-${corrida}-`;
const modeloSintetico = `Sintetico ${corto}`;
let ownerConectado = false;
let appConectado = false;
let errorInfraestructura = null;
let errorLimpieza = null;
let selectReceipts = false;

const actores = {};
let publicacion = null;
let publicacionSecundaria = null;
let fotoPrincipal = null;
let fotoAEliminar = null;
let conversacionA = null;
let conversacionB = null;
const mensajes = {};

function textoError(error) {
  const codigo = error && typeof error === "object" && "code" in error ? ` [${error.code}]` : "";
  const mensaje = error instanceof Error ? error.message : String(error);
  return `${codigo} ${mensaje}`.slice(0, 700);
}

async function caso(nombre, accion) {
  try {
    await accion();
    resultados.pass.push(nombre);
    console.log(`PASS ${nombre}`);
  } catch (error) {
    resultados.fail.push({ nombre, error: textoError(error) });
    console.log(`FAIL ${nombre}: ${textoError(error)}`);
  }
}

function bloqueo(nombre, motivo) {
  resultados.blocked.push({ nombre, motivo });
  console.log(`BLOCKED ${nombre}: ${motivo}`);
}

async function falla(operacion, codigo) {
  let capturado = null;
  try {
    await operacion();
  } catch (error) {
    capturado = error;
  }
  assert.ok(capturado, "La operación debía fallar.");
  assert.equal(capturado.code, codigo, `Se esperaba SQLSTATE ${codigo}: ${textoError(capturado)}`);
  return capturado;
}

async function como(usuarioId, rol, accion, cliente = app) {
  await cliente.query("begin");
  try {
    await cliente.query("select set_config('app.usuario_id', $1, true), set_config('app.rol', $2, true)", [usuarioId, rol]);
    const salida = await accion();
    await cliente.query("commit");
    return salida;
  } catch (error) {
    await cliente.query("rollback").catch(() => undefined);
    throw error;
  }
}

function hashLimite(valor) {
  return createHash("sha256").update(valor).digest("hex");
}

async function prepararRol() {
  await owner.query("begin");
  try {
    const rol = await owner.query(`
      select rolsuper, rolbypassrls, rolcanlogin, rolcreatedb, rolcreaterole, rolreplication
      from pg_roles where rolname = 'ruta_app'
    `);
    if (rol.rowCount === 0) {
      await owner.query(`create role ruta_app login nosuperuser nocreatedb nocreaterole noreplication nobypassrls password ${pg.escapeLiteral(config.appPassword)}`);
    } else {
      const atributos = rol.rows[0];
      assert.equal(atributos.rolsuper, false, "ruta_app no puede ser superusuario.");
      assert.equal(atributos.rolbypassrls, false, "ruta_app no puede omitir RLS.");
      assert.equal(atributos.rolcanlogin, true, "ruta_app debe poder iniciar sesión.");
      assert.equal(atributos.rolcreatedb, false, "ruta_app no puede crear bases.");
      assert.equal(atributos.rolcreaterole, false, "ruta_app no puede crear roles.");
      assert.equal(atributos.rolreplication, false, "ruta_app no puede replicar.");
      await owner.query(`alter role ruta_app password ${pg.escapeLiteral(config.appPassword)}`);
    }
    await owner.query("commit");
  } catch (error) {
    await owner.query("rollback").catch(() => undefined);
    throw error;
  }
}

async function crearUsuario(etiqueta, rol) {
  const id = randomUUID();
  const usuario = `sc_${etiqueta}_${randomUUID().slice(0, 8)}`.toLowerCase().replace(/[^a-z0-9._]/g, "").slice(0, 30);
  await owner.query(`
    insert into ruta.usuarios (id, correo, clave_hash, nombre, usuario, ciudad, rol, activo)
    values ($1, $2, $3, $4, $5, $6, $7, true)
  `, [
    id,
    `${prefijoCorreo}${etiqueta}@example.test`,
    "test$sin-acceso$normal",
    `Prueba Social Chat ${etiqueta}`,
    usuario,
    "Maracaibo",
    rol,
  ]);
  idsUsuarios.add(id);
  return { id, rol };
}

function datosPublicacion(adicionales = {}) {
  return {
    marca: marcaSintetica,
    modelo: modeloSintetico,
    anio: 2024,
    precio: 20000,
    precioAnterior: 22000,
    kilometraje: 15000,
    transmision: "automatica",
    combustible: "hibrido",
    tipo: "suv",
    condicion: "usado",
    ubicacion: "Maracaibo",
    descripcion: "Vehículo sintético creado exclusivamente para validar social y chat.",
    estado: "activa",
    ...adicionales,
  };
}

async function crearPublicacion(actor, adicionales = {}, cliente = app) {
  const datos = datosPublicacion(adicionales);
  return como(actor.id, actor.rol, async () => {
    const resultado = await cliente.query(`
      insert into ruta.publicaciones (
        vendedor_id, marca, modelo, anio, precio, precio_anterior, kilometraje,
        transmision, combustible, tipo, condicion, ubicacion, descripcion, estado
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      returning *
    `, [
      actor.id, datos.marca, datos.modelo, datos.anio, datos.precio, datos.precioAnterior,
      datos.kilometraje, datos.transmision, datos.combustible, datos.tipo, datos.condicion,
      datos.ubicacion, datos.descripcion, datos.estado,
    ]);
    const fila = resultado.rows[0];
    idsPublicaciones.add(fila.id);
    return fila;
  }, cliente);
}

function nuevaClave(uso, conversacionId = uso === "chat" ? conversacionA : null) {
  if (uso === "chat" && !conversacionId) throw new Error("Las claves de chat requieren su conversación.");
  const clave = uso === "chat" ? `${uso}/${conversacionId}/${randomUUID()}` : `${uso}/${randomUUID()}`;
  clavesR2.add(clave);
  return clave;
}

async function insertarFoto(actor, publicacionId, orden, adicionales = {}) {
  const clave = nuevaClave("publicaciones");
  const datos = { mime: "image/jpeg", bytes: 1024, ancho: 640, alto: 480, ...adicionales };
  return como(actor.id, actor.rol, async () => {
    const resultado = await app.query(`
      insert into ruta.publicacion_fotos (publicacion_id, clave_r2, mime, bytes, ancho, alto, orden)
      values ($1,$2,$3,$4,$5,$6,$7) returning *
    `, [publicacionId, clave, datos.mime, datos.bytes, datos.ancho, datos.alto, orden]);
    return resultado.rows[0];
  });
}

async function feed(actor) {
  return como(actor.id, actor.rol, async () => {
    const resultado = await app.query(`
      select p.id, p.estado, p.vendedor_id,
             to_jsonb(ruta.perfil_publico(p.vendedor_id)) as vendedor,
             exists (
               select 1 from ruta.favoritos f
               where f.publicacion_id = p.id
                 and f.usuario_id = nullif(current_setting('app.usuario_id', true), '')::uuid
             ) as favorito,
             (select count(*)::integer from ruta.publicacion_fotos pf where pf.publicacion_id = p.id) as fotos
      from ruta.publicaciones p
      where p.estado = 'activa' and p.marca = $1
      order by p.creado_en desc, p.id desc
      limit 60
    `, [marcaSintetica]);
    return resultado.rows;
  });
}

async function favoritosDe(actor) {
  return como(actor.id, actor.rol, async () => {
    const resultado = await app.query(`
      select p.id from ruta.publicaciones p
      where p.estado = 'activa'
        and exists (
          select 1 from ruta.favoritos f
          where f.publicacion_id = p.id
            and f.usuario_id = nullif(current_setting('app.usuario_id', true), '')::uuid
        )
      order by p.id
    `);
    return resultado.rows.map((fila) => fila.id).sort();
  });
}

async function crearConversacion(actor, publicacionId) {
  const resultado = await como(actor.id, actor.rol, () => app.query("select conversacion_id, nuevo from ruta.crear_conversacion($1)", [publicacionId]));
  idsConversaciones.add(resultado.rows[0].conversacion_id);
  return resultado.rows[0];
}

async function conversacionesDe(actor) {
  return como(actor.id, actor.rol, async () => {
    const resultado = await app.query(`
      select id, publicacion_id, comprador_id, vendedor_id, ultimo_seq
      from ruta.conversaciones
      where comprador_id = $1 or vendedor_id = $1
      order by id
    `, [actor.id]);
    return resultado.rows;
  });
}

async function enviarTexto(actor, conversacionId, clientId, texto, cliente = app) {
  const resultado = await como(actor.id, actor.rol, () => cliente.query(
    "select mensaje_id, seq, nuevo from ruta.enviar_mensaje($1,$2,$3)",
    [conversacionId, clientId, texto],
  ), cliente);
  idsMensajes.add(resultado.rows[0].mensaje_id);
  return resultado.rows[0];
}

async function enviarAdjunto(actor, conversacionId, clientId, clave, adicionales = {}) {
  const datos = { mime: "image/jpeg", bytes: 2048, ancho: 800, alto: 600, ...adicionales };
  const resultado = await como(actor.id, actor.rol, () => app.query(
    "select mensaje_id, seq, nuevo from ruta.enviar_adjunto($1,$2,$3,$4,$5,$6,$7)",
    [conversacionId, clientId, clave, datos.mime, datos.bytes, datos.ancho, datos.alto],
  ));
  idsMensajes.add(resultado.rows[0].mensaje_id);
  return resultado.rows[0];
}

async function enviarUbicacion(actor, conversacionId, clientId, latitud, longitud, exactitudM) {
  const resultado = await como(actor.id, actor.rol, () => app.query(
    "select mensaje_id, seq, nuevo from ruta.enviar_ubicacion($1,$2,$3,$4,$5)",
    [conversacionId, clientId, latitud, longitud, exactitudM],
  ));
  idsMensajes.add(resultado.rows[0].mensaje_id);
  return resultado.rows[0];
}

async function acusar(actor, conversacionId, hasta, leido) {
  return como(actor.id, actor.rol, async () => {
    const resultado = await app.query("select ruta.acusar_mensajes($1,$2,$3) as conteo", [conversacionId, hasta, leido]);
    return resultado.rows[0].conteo;
  });
}

async function presencia(actor, conversacionId, presente) {
  return como(actor.id, actor.rol, async () => {
    const resultado = await app.query("select usuario_id, en_linea from ruta.marcar_presencia($1,$2)", [conversacionId, presente]);
    return resultado.rows[0];
  });
}

async function escritura(actor, conversacionId, escribiendo) {
  return como(actor.id, actor.rol, async () => {
    const resultado = await app.query("select usuario_id, escribiendo from ruta.marcar_escritura($1,$2)", [conversacionId, escribiendo]);
    return resultado.rows[0];
  });
}

async function clienteAppNuevo() {
  const cliente = new pg.Client({ connectionString: uriApp.toString(), application_name: "ruta_social_chat_test_concurrencia", ...opciones });
  await cliente.connect();
  clientesAuxiliares.push(cliente);
  return cliente;
}

async function limpiarSinteticos() {
  if (!ownerConectado) return;
  await owner.query("begin");
  try {
    const u = [...idsUsuarios];
    const p = [...idsPublicaciones];
    const mensajesSinteticos = `
      select m.id from ruta.mensajes m
      where m.autor_id = any($1::uuid[])
         or m.conversacion_id in (
           select c.id from ruta.conversaciones c
           where c.comprador_id = any($1::uuid[]) or c.vendedor_id = any($1::uuid[])
              or c.publicacion_id = any($2::uuid[])
         )
    `;
    const parametrosMensajes = [u, p];
    for (const [tabla, uso, consulta, parametros] of [
      ["publicacion_fotos", "publicaciones", "select id, clave_r2 from ruta.publicacion_fotos where publicacion_id = any($1::uuid[]) and (clave_r2 !~ '^publicaciones/[^/]+$' or strpos(clave_r2, '..') > 0)", [p]],
      ["historias", "historias", "select id, clave_r2 from ruta.historias where (usuario_id = any($1::uuid[]) or publicacion_id = any($2::uuid[])) and (clave_r2 !~ '^historias/[^/]+$' or strpos(clave_r2, '..') > 0)", [u, p]],
      ["mensaje_adjuntos", "chat", `select id, clave_r2 from ruta.mensaje_adjuntos where mensaje_id in (${mensajesSinteticos}) and (clave_r2 !~ '^chat/[^/]+$' or strpos(clave_r2, '..') > 0)`, parametrosMensajes],
    ]) {
      const invalidas = await owner.query(consulta, parametros);
      for (const fila of invalidas.rows) {
        await owner.query("delete from ruta.archivos_r2_outbox where clave_r2 = $1", [fila.clave_r2]);
        const claveValida = `${uso}/${randomUUID()}`;
        await owner.query(`update ruta.${tabla} set clave_r2 = $1 where id = $2`, [claveValida, fila.id]);
      }
    }
    for (const consulta of [
      ["select clave_r2 from ruta.publicacion_fotos where publicacion_id = any($1::uuid[])", [p]],
      ["select clave_r2 from ruta.historias where usuario_id = any($1::uuid[]) or publicacion_id = any($2::uuid[])", [u, p]],
      [`select clave_r2 from ruta.mensaje_adjuntos where mensaje_id in (${mensajesSinteticos})`, parametrosMensajes],
    ]) {
      const clavesEncontradas = await owner.query(consulta[0], consulta[1]);
      for (const fila of clavesEncontradas.rows) clavesR2.add(fila.clave_r2);
    }

    await owner.query(`delete from ruta.mensaje_receipts where usuario_id = any($1::uuid[]) or mensaje_id in (${mensajesSinteticos})`, parametrosMensajes);
    await owner.query(`delete from ruta.mensaje_adjuntos where mensaje_id in (${mensajesSinteticos})`, parametrosMensajes);
    await owner.query(`delete from ruta.mensaje_ubicaciones where mensaje_id in (${mensajesSinteticos})`, parametrosMensajes);
    await owner.query(`delete from ruta.mensajes where id in (${mensajesSinteticos})`, parametrosMensajes);
    await owner.query(`
      delete from ruta.chat_presencia
      where usuario_id = any($1::uuid[]) or conversacion_id in (
        select id from ruta.conversaciones
        where comprador_id = any($1::uuid[]) or vendedor_id = any($1::uuid[]) or publicacion_id = any($2::uuid[])
      )
    `, [u, p]);
    await owner.query(`
      delete from ruta.chat_escritura
      where usuario_id = any($1::uuid[]) or conversacion_id in (
        select id from ruta.conversaciones
        where comprador_id = any($1::uuid[]) or vendedor_id = any($1::uuid[]) or publicacion_id = any($2::uuid[])
      )
    `, [u, p]);
    await owner.query(`
      delete from ruta.conversaciones
      where comprador_id = any($1::uuid[]) or vendedor_id = any($1::uuid[]) or publicacion_id = any($2::uuid[])
    `, [u, p]);
    await owner.query("delete from ruta.favoritos where usuario_id = any($1::uuid[]) or publicacion_id = any($2::uuid[])", [u, p]);
    await owner.query("delete from ruta.historias where usuario_id = any($1::uuid[]) or publicacion_id = any($2::uuid[])", [u, p]);
    await owner.query("delete from ruta.publicacion_fotos where publicacion_id = any($1::uuid[])", [p]);
    await owner.query("delete from ruta.archivos_r2_outbox where clave_r2 = any($1::text[])", [[...clavesR2]]);
    await owner.query("delete from ruta.publicaciones where id = any($1::uuid[])", [p]);
    await owner.query("delete from ruta.limites where clave = any($1::text[])", [[...clavesLimite]]);
    await owner.query("delete from ruta.usuarios where id = any($1::uuid[])", [u]);
    await owner.query("commit");
  } catch (error) {
    await owner.query("rollback").catch(() => undefined);
    throw error;
  }

  const restantes = await owner.query(`
    select
      (select count(*) from ruta.usuarios where id = any($1::uuid[]))::integer as usuarios,
      (select count(*) from ruta.publicaciones where id = any($2::uuid[]))::integer as publicaciones,
      (select count(*) from ruta.archivos_r2_outbox where clave_r2 = any($3::text[]))::integer as outbox,
      (select count(*) from ruta.limites where clave = any($4::text[]))::integer as limites
  `, [
    [...idsUsuarios], [...idsPublicaciones], [...clavesR2], [...clavesLimite],
  ]);
  assert.deepEqual(restantes.rows[0], { usuarios: 0, publicaciones: 0, outbox: 0, limites: 0 }, "Quedaron filas sintéticas.");
}

try {
  await owner.connect();
  ownerConectado = true;
  await prepararRol();
  await app.connect();
  appConectado = true;

  await caso("conexión: rama autorizada, TLS verify-full configurado e identidad ruta_app", async () => {
    assert.equal(config.branchId, RAMA_AUTORIZADA);
    assert.equal(new URL(uriOwner).searchParams.get("sslmode"), "verify-full");
    assert.equal(new URL(uriApp.toString()).searchParams.get("sslmode"), "verify-full");
    const identidad = await app.query("select current_user, session_user, current_setting('app.usuario_id', true) as actor");
    assert.equal(identidad.rows[0].current_user, "ruta_app");
    assert.equal(identidad.rows[0].session_user, "ruta_app");
    assert.equal(identidad.rows[0].actor, null);
  });

  await caso("esquema: tablas y funciones social/chat presentes", async () => {
    const tablas = [
      "usuarios", "publicaciones", "publicacion_fotos", "favoritos", "conversaciones",
      "mensajes", "mensaje_receipts", "mensaje_adjuntos", "mensaje_ubicaciones",
      "chat_presencia", "chat_escritura", "limites", "archivos_r2_outbox",
    ];
    const faltantes = await owner.query("select nombre from unnest($1::text[]) nombre where to_regclass('ruta.' || nombre) is null", [tablas]);
    assert.deepEqual(faltantes.rows, []);
    const funciones = [
      "ruta.perfil_publico(uuid)", "ruta.crear_conversacion(uuid)",
      "ruta.enviar_mensaje(uuid,uuid,text)", "ruta.enviar_adjunto(uuid,uuid,text,text,integer,integer,integer)",
      "ruta.enviar_ubicacion(uuid,uuid,double precision,double precision,real)",
      "ruta.publicacion_conversacion(uuid)", "ruta.iniciar_lectura(uuid)",
      "ruta.acusar_mensajes(uuid,bigint,boolean)", "ruta.marcar_presencia(uuid,boolean)",
      "ruta.marcar_escritura(uuid,boolean)", "ruta.consumir_limite(text,integer,integer)",
      "ruta.registrar_carga_archivo(text,text)", "ruta.bloquear_carga_archivo(text,text)",
      "ruta.confirmar_carga_archivo(text)", "ruta.chat_descartar_carga(uuid,text)",
    ];
    const firmasFaltantes = await owner.query("select firma from unnest($1::text[]) firma where to_regprocedure(firma) is null", [funciones]);
    assert.deepEqual(firmasFaltantes.rows, []);
  });

  await caso("RLS: force activo y ruta_app sin bypass", async () => {
    const rol = await owner.query("select rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname = 'ruta_app'");
    assert.deepEqual(rol.rows[0], { rolsuper: false, rolbypassrls: false, rolcanlogin: true });
    const tablas = [
      "usuarios", "publicaciones", "publicacion_fotos", "favoritos", "conversaciones",
      "mensajes", "mensaje_receipts", "mensaje_adjuntos", "mensaje_ubicaciones",
      "chat_presencia", "chat_escritura", "limites",
    ];
    const rls = await owner.query(`
      select c.relname, c.relrowsecurity, c.relforcerowsecurity, pg_get_userbyid(c.relowner) as dueno
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'ruta' and c.relname = any($1::text[])
    `, [tablas]);
    assert.equal(rls.rowCount, tablas.length);
    for (const fila of rls.rows) {
      assert.equal(fila.relrowsecurity, true, fila.relname);
      assert.equal(fila.relforcerowsecurity, true, fila.relname);
      assert.notEqual(fila.dueno, "ruta_app", fila.relname);
    }
  });

  await caso("privilegios: social acotado y chat sin escritura directa", async () => {
    const tablas = [
      "usuarios", "publicaciones", "publicacion_fotos", "favoritos", "conversaciones",
      "mensajes", "mensaje_receipts", "mensaje_adjuntos", "mensaje_ubicaciones",
      "chat_presencia", "chat_escritura",
    ];
    const resultado = await owner.query(`
      select nombre,
        has_table_privilege('ruta_app', 'ruta.' || nombre, 'SELECT') as select,
        has_table_privilege('ruta_app', 'ruta.' || nombre, 'INSERT') as insert,
        has_table_privilege('ruta_app', 'ruta.' || nombre, 'UPDATE') as update,
        has_table_privilege('ruta_app', 'ruta.' || nombre, 'DELETE') as delete
      from unnest($1::text[]) nombre
    `, [tablas]);
    const permisos = Object.fromEntries(resultado.rows.map((fila) => [fila.nombre, fila]));
    assert.deepEqual(permisos.usuarios, { nombre: "usuarios", select: true, insert: false, update: false, delete: false });
    assert.deepEqual(permisos.publicaciones, { nombre: "publicaciones", select: true, insert: false, update: false, delete: false });
    for (const columna of [
      "vendedor_id", "marca", "modelo", "anio", "precio", "precio_anterior", "kilometraje",
      "transmision", "combustible", "tipo", "condicion", "ubicacion", "descripcion", "estado",
    ]) {
      assert.equal(await owner.query("select has_column_privilege('ruta_app', 'ruta.publicaciones', $1, 'INSERT')", [columna]).then((r) => r.rows[0].has_column_privilege), true, `INSERT ${columna}`);
    }
    for (const columna of [
      "marca", "modelo", "anio", "precio", "precio_anterior", "kilometraje",
      "transmision", "combustible", "tipo", "condicion", "ubicacion", "descripcion", "estado",
    ]) {
      assert.equal(await owner.query("select has_column_privilege('ruta_app', 'ruta.publicaciones', $1, 'UPDATE')", [columna]).then((r) => r.rows[0].has_column_privilege), true, `UPDATE ${columna}`);
    }
    assert.equal(await owner.query("select has_column_privilege('ruta_app', 'ruta.publicaciones', 'vendedor_id', 'UPDATE')").then((r) => r.rows[0].has_column_privilege), false);
    assert.deepEqual(permisos.publicacion_fotos, { nombre: "publicacion_fotos", select: true, insert: true, update: false, delete: true });
    assert.deepEqual(permisos.favoritos, { nombre: "favoritos", select: true, insert: true, update: false, delete: true });
    for (const nombre of ["conversaciones", "mensajes", "mensaje_receipts", "mensaje_adjuntos", "mensaje_ubicaciones", "chat_presencia", "chat_escritura"]) {
      assert.equal(permisos[nombre].insert, false, nombre);
      assert.equal(permisos[nombre].update, false, nombre);
      assert.equal(permisos[nombre].delete, false, nombre);
    }
    for (const nombre of ["conversaciones", "mensajes", "mensaje_adjuntos", "mensaje_ubicaciones", "chat_presencia", "chat_escritura"]) {
      assert.equal(permisos[nombre].select, true, nombre);
    }
    selectReceipts = permisos.mensaje_receipts.select;
    const politica = await owner.query(`
      select policyname, cmd from pg_policies
      where schemaname = 'ruta' and tablename = 'mensaje_receipts'
    `);
    assert.ok(politica.rows.some((fila) => fila.policyname === "mensaje_receipts_leer_participantes" && fila.cmd === "SELECT"));
    assert.equal((await owner.query("select has_function_privilege('ruta_app', 'ruta.registrar_borrado_archivo(text,text)', 'EXECUTE') as permitido")).rows[0].permitido, false);
    assert.equal((await owner.query("select has_function_privilege('ruta_app', 'ruta.chat_descartar_carga(uuid,text)', 'EXECUTE') as permitido")).rows[0].permitido, true);
  });

  await caso("usuarios: preparación sintética aislada", async () => {
    actores.vendedor = await crearUsuario("vendedor", "concesionario");
    actores.comprador = await crearUsuario("comprador", "particular");
    actores.otroComprador = await crearUsuario("otro-comprador", "particular");
    actores.intruso = await crearUsuario("intruso", "particular");
    assert.equal(idsUsuarios.size, 4);
  });

  await caso("usuarios: perfil público sin correo, clave ni estado privado", async () => {
    const perfil = await como(actores.comprador.id, actores.comprador.rol, async () => {
      const resultado = await app.query("select * from ruta.perfil_publico($1)", [actores.vendedor.id]);
      return resultado.rows[0];
    });
    assert.deepEqual(Object.keys(perfil).sort(), ["ciudad", "creado_en", "id", "nombre", "rol", "usuario", "verificado"]);
    assert.equal(perfil.id, actores.vendedor.id);
    assert.match(perfil.usuario, /^[a-z0-9][a-z0-9._]{1,28}[a-z0-9]$/);
    assert.equal(perfil.verificado, false);
  });

  await caso("usuarios: intruso sólo lee su fila y no actualiza", async () => {
    const filas = await como(actores.intruso.id, actores.intruso.rol, () => app.query("select id from ruta.usuarios"));
    assert.deepEqual(filas.rows.map((fila) => fila.id), [actores.intruso.id]);
    await falla(() => como(actores.intruso.id, actores.intruso.rol, () => app.query("update ruta.usuarios set nombre = $2 where id = $1", [actores.intruso.id, "Nombre no permitido"])), "42501");
  });

  await caso("publicaciones: vendedor crea dos publicaciones sintéticas", async () => {
    publicacion = await crearPublicacion(actores.vendedor);
    publicacionSecundaria = await crearPublicacion(actores.vendedor, { modelo: `${modeloSintetico} B`, precio: 31000 });
    assert.equal(publicacion.vendedor_id, actores.vendedor.id);
    assert.equal(publicacion.estado, "activa");
    assert.equal(publicacionSecundaria.estado, "activa");
    assert.equal(idsPublicaciones.size, 2);
  });

  await caso("publicaciones: intruso no inserta como vendedor ni edita ajeno", async () => {
    const datos = datosPublicacion();
    await falla(() => como(actores.intruso.id, actores.intruso.rol, () => app.query(`
      insert into ruta.publicaciones (
        vendedor_id, marca, modelo, anio, precio, precio_anterior, kilometraje,
        transmision, combustible, tipo, condicion, ubicacion, descripcion, estado
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
    `, [
      actores.vendedor.id, datos.marca, datos.modelo, datos.anio, datos.precio, datos.precioAnterior,
      datos.kilometraje, datos.transmision, datos.combustible, datos.tipo, datos.condicion,
      datos.ubicacion, datos.descripcion, datos.estado,
    ])), "42501");
    const edicion = await como(actores.intruso.id, actores.intruso.rol, () => app.query("update ruta.publicaciones set precio = 1 where id = $1", [publicacion.id]));
    assert.equal(edicion.rowCount, 0);
    await falla(() => como(actores.vendedor.id, actores.vendedor.rol, () => app.query("update ruta.publicaciones set vendedor_id = $2 where id = $1", [publicacion.id, actores.comprador.id])), "42501");
    const intacta = await owner.query("select precio, vendedor_id from ruta.publicaciones where id = $1", [publicacion.id]);
    assert.equal(intacta.rows[0].precio, "20000.00");
    assert.equal(intacta.rows[0].vendedor_id, actores.vendedor.id);
  });

  await caso("publicaciones: restricciones de año, precio y descripción", async () => {
    await falla(() => crearPublicacion(actores.vendedor, { anio: 1899 }), "23514");
    await falla(() => crearPublicacion(actores.vendedor, { precio: 0 }), "23514");
    await falla(() => crearPublicacion(actores.vendedor, { descripcion: "corta" }), "23514");
    assert.equal(idsPublicaciones.size, 2);
  });

  await caso("publicaciones: vendedor edita valores y mantiene fechas coherentes", async () => {
    const anterior = publicacion.actualizado_en;
    publicacion = await como(actores.vendedor.id, actores.vendedor.rol, async () => {
      const resultado = await app.query(`
        update ruta.publicaciones set precio = 18500, precio_anterior = 20000, modelo = $2
        where id = $1 returning *
      `, [publicacion.id, `${modeloSintetico} editado`]);
      return resultado.rows[0];
    });
    assert.equal(publicacion.precio, "18500.00");
    assert.equal(publicacion.precio_anterior, "20000.00");
    assert.ok(Date.parse(publicacion.actualizado_en) >= Date.parse(anterior));
    assert.ok(Date.parse(publicacion.actualizado_en) >= Date.parse(publicacion.creado_en));
  });

  await caso("feed: compradores ven publicaciones activas y su favorito", async () => {
    for (const actor of [actores.comprador, actores.otroComprador]) {
      const filas = await feed(actor);
      assert.deepEqual(filas.map((fila) => fila.id).sort(), [publicacion.id, publicacionSecundaria.id].sort());
      assert.ok(filas.every((fila) => fila.favorito === false));
      assert.ok(filas.every((fila) => Object.keys(fila.vendedor).sort().join(",") === "ciudad,creado_en,id,nombre,rol,usuario,verificado"));
    }
  });

  await caso("feed: pausada sólo es visible para el vendedor", async () => {
    publicacion = await como(actores.vendedor.id, actores.vendedor.rol, async () => {
      const resultado = await app.query("update ruta.publicaciones set estado = 'pausada' where id = $1 returning *", [publicacion.id]);
      return resultado.rows[0];
    });
    assert.ok(!(await feed(actores.comprador)).some((fila) => fila.id === publicacion.id));
    const propias = await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select id, estado from ruta.publicaciones where id = $1", [publicacion.id]));
    assert.equal(propias.rows[0].estado, "pausada");
    publicacion = await como(actores.vendedor.id, actores.vendedor.rol, async () => {
      const resultado = await app.query("update ruta.publicaciones set estado = 'activa' where id = $1 returning *", [publicacion.id]);
      return resultado.rows[0];
    });
  });

  await caso("fotos: vendedor crea 12 fotos lógicas y comprador las ve", async () => {
    const fotos = [];
    for (let orden = 0; orden < 12; orden += 1) fotos.push(await insertarFoto(actores.vendedor, publicacion.id, orden));
    fotoPrincipal = fotos[0];
    fotoAEliminar = fotos[1];
    const conteo = await owner.query("select count(*)::integer as total from ruta.publicacion_fotos where publicacion_id = $1", [publicacion.id]);
    assert.equal(conteo.rows[0].total, 12);
    const visibles = await como(actores.comprador.id, actores.comprador.rol, () => app.query("select id, orden from ruta.publicacion_fotos where publicacion_id = $1 order by orden", [publicacion.id]));
    assert.equal(visibles.rowCount, 12);
    assert.deepEqual(visibles.rows.map((fila) => fila.orden), Array.from({ length: 12 }, (_, indice) => indice));
    const feedComprador = await feed(actores.comprador);
    assert.equal(feedComprador.find((fila) => fila.id === publicacion.id).fotos, 12);
  });

  await caso("fotos: orden máximo y metadatos inválidos se rechazan", async () => {
    await falla(() => insertarFoto(actores.vendedor, publicacion.id, 12), "23514");
    await falla(() => insertarFoto(actores.vendedor, publicacionSecundaria.id, 0, { bytes: 0 }), "23514");
    await falla(() => insertarFoto(actores.vendedor, publicacionSecundaria.id, 0, { ancho: 0 }), "23514");
    await falla(() => insertarFoto(actores.vendedor, publicacionSecundaria.id, 0, { mime: "image/gif" }), "23514");
    const conteo = await owner.query("select count(*)::integer as total from ruta.publicacion_fotos where publicacion_id = $1", [publicacionSecundaria.id]);
    assert.equal(conteo.rows[0].total, 0);
  });

  await caso("fotos: intruso no inserta ni elimina fotos ajenas", async () => {
    await falla(() => insertarFoto(actores.intruso, publicacionSecundaria.id, 0), "42501");
    const borrado = await como(actores.intruso.id, actores.intruso.rol, () => app.query("delete from ruta.publicacion_fotos where id = $1", [fotoAEliminar.id]));
    assert.equal(borrado.rowCount, 0);
    const intacta = await owner.query("select id from ruta.publicacion_fotos where id = $1", [fotoAEliminar.id]);
    assert.equal(intacta.rowCount, 1);
  });

  await caso("fotos: eliminación propia deja tumba R2 coherente", async () => {
    const borrado = await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("delete from ruta.publicacion_fotos where id = $1 returning clave_r2", [fotoAEliminar.id]));
    assert.equal(borrado.rowCount, 1);
    const tumba = await owner.query("select operacion, estado from ruta.archivos_r2_outbox where clave_r2 = $1", [fotoAEliminar.clave_r2]);
    assert.deepEqual(tumba.rows[0], { operacion: "borrar", estado: "pendiente" });
    assert.equal((await owner.query("select count(*)::integer as total from ruta.publicacion_fotos where id = $1", [fotoAEliminar.id])).rows[0].total, 0);
  });

  await caso("favoritos: idempotencia y aislamiento por comprador", async () => {
    const poner = (actor, publicacionId) => como(actor.id, actor.rol, () => app.query(`
      insert into ruta.favoritos (usuario_id, publicacion_id)
      select $1, $2 where exists (select 1 from ruta.publicaciones p where p.id = $2 and p.estado = 'activa')
      on conflict (usuario_id, publicacion_id) do nothing returning publicacion_id
    `, [actor.id, publicacionId]));
    assert.equal((await poner(actores.comprador, publicacion.id)).rowCount, 1);
    assert.equal((await poner(actores.comprador, publicacion.id)).rowCount, 0);
    assert.equal((await poner(actores.otroComprador, publicacionSecundaria.id)).rowCount, 1);
    assert.deepEqual(await favoritosDe(actores.comprador), [publicacion.id]);
    assert.deepEqual(await favoritosDe(actores.otroComprador), [publicacionSecundaria.id]);
    assert.deepEqual(await favoritosDe(actores.intruso), []);
    const feedA = await feed(actores.comprador);
    const feedB = await feed(actores.otroComprador);
    assert.equal(feedA.find((fila) => fila.id === publicacion.id).favorito, true);
    assert.equal(feedA.find((fila) => fila.id === publicacionSecundaria.id).favorito, false);
    assert.equal(feedB.find((fila) => fila.id === publicacion.id).favorito, false);
    assert.equal(feedB.find((fila) => fila.id === publicacionSecundaria.id).favorito, true);
    const total = await owner.query("select count(*)::integer as total from ruta.favoritos where usuario_id = any($1::uuid[])", [[actores.comprador.id, actores.otroComprador.id]]);
    assert.equal(total.rows[0].total, 2);
  });

  await caso("favoritos: intruso no suplanta ni borra favoritos ajenos", async () => {
    await falla(() => como(actores.comprador.id, actores.comprador.rol, () => app.query("insert into ruta.favoritos (usuario_id, publicacion_id) values ($1,$2)", [actores.otroComprador.id, publicacion.id])), "42501");
    const borrado = await como(actores.comprador.id, actores.comprador.rol, () => app.query("delete from ruta.favoritos where usuario_id = $1 and publicacion_id = $2", [actores.otroComprador.id, publicacionSecundaria.id]));
    assert.equal(borrado.rowCount, 0);
    const intacto = await owner.query("select 1 from ruta.favoritos where usuario_id = $1 and publicacion_id = $2", [actores.otroComprador.id, publicacionSecundaria.id]);
    assert.equal(intacto.rowCount, 1);
  });

  await caso("favoritos: eliminación propia idempotente y reincorporación", async () => {
    const borrar = () => como(actores.comprador.id, actores.comprador.rol, () => app.query("delete from ruta.favoritos where usuario_id = $1 and publicacion_id = $2", [actores.comprador.id, publicacion.id]));
    assert.equal((await borrar()).rowCount, 1);
    assert.equal((await borrar()).rowCount, 0);
    assert.deepEqual(await favoritosDe(actores.comprador), []);
    const reponer = await como(actores.comprador.id, actores.comprador.rol, () => app.query("insert into ruta.favoritos (usuario_id, publicacion_id) values ($1,$2) returning publicacion_id", [actores.comprador.id, publicacion.id]));
    assert.equal(reponer.rowCount, 1);
  });

  await caso("conversaciones: comprador crea una vez y vendedor no habla consigo", async () => {
    const creada = await crearConversacion(actores.comprador, publicacion.id);
    conversacionA = creada.conversacion_id;
    assert.equal(creada.nuevo, true);
    const repetida = await crearConversacion(actores.comprador, publicacion.id);
    assert.equal(repetida.nuevo, false);
    assert.equal(repetida.conversacion_id, conversacionA);
    await falla(() => crearConversacion(actores.vendedor, publicacion.id), "23514");
    const total = await owner.query("select count(*)::integer as total from ruta.conversaciones where publicacion_id = $1 and comprador_id = $2", [publicacion.id, actores.comprador.id]);
    assert.equal(total.rows[0].total, 1);
  });

  await caso("conversaciones: una publicación pausada no inicia chat", async () => {
    await owner.query("update ruta.publicaciones set estado = 'pausada' where id = $1", [publicacionSecundaria.id]);
    await falla(() => crearConversacion(actores.otroComprador, publicacionSecundaria.id), "P0002");
    await owner.query("update ruta.publicaciones set estado = 'activa' where id = $1", [publicacionSecundaria.id]);
  });

  await caso("conversaciones: compradores separados y visibilidad por participante", async () => {
    const creada = await crearConversacion(actores.otroComprador, publicacion.id);
    conversacionB = creada.conversacion_id;
    assert.notEqual(conversacionB, conversacionA);
    assert.deepEqual((await conversacionesDe(actores.comprador)).map((fila) => fila.id), [conversacionA]);
    assert.deepEqual((await conversacionesDe(actores.otroComprador)).map((fila) => fila.id), [conversacionB]);
    assert.deepEqual((await conversacionesDe(actores.vendedor)).map((fila) => fila.id).sort(), [conversacionA, conversacionB].sort());
    assert.deepEqual(await conversacionesDe(actores.intruso), []);
  });

  await caso("conversaciones: intruso no lee ni invoca operaciones privadas", async () => {
    const actor = actores.intruso;
    const ocultas = await como(actor.id, actor.rol, async () => {
      const conversaciones = await app.query("select id from ruta.conversaciones where id = $1", [conversacionA]);
      const mensajes = await app.query("select id from ruta.mensajes where conversacion_id = $1", [conversacionA]);
      return [conversaciones.rowCount, mensajes.rowCount];
    });
    assert.deepEqual(ocultas, [0, 0]);
    await falla(() => como(actor.id, actor.rol, () => app.query("select ruta.iniciar_lectura($1)", [conversacionA])), "P0002");
    await falla(() => enviarTexto(actor, conversacionA, randomUUID(), "No autorizado"), "P0002");
    await falla(() => enviarAdjunto(actor, conversacionA, randomUUID(), nuevaClave("chat")), "P0002");
    await falla(() => enviarUbicacion(actor, conversacionA, randomUUID(), 10, -71, 5), "P0002");
    await falla(() => acusar(actor, conversacionA, 0, false), "P0002");
    await falla(() => presencia(actor, conversacionA, true), "P0002");
    await falla(() => escritura(actor, conversacionA, true), "P0002");
    const resumen = await como(actor.id, actor.rol, () => app.query("select * from ruta.publicacion_conversacion($1)", [conversacionA]));
    assert.equal(resumen.rowCount, 0);
  });

  await caso("chat: toda escritura directa de mensajes y estado está denegada", async () => {
    const actor = actores.comprador;
    await falla(() => como(actor.id, actor.rol, () => app.query("insert into ruta.conversaciones (publicacion_id, comprador_id, vendedor_id) values ($1,$2,$3)", [publicacion.id, actor.id, actores.vendedor.id])), "42501");
    await falla(() => como(actor.id, actor.rol, () => app.query("insert into ruta.mensajes (conversacion_id, seq, client_id, autor_id, tipo, texto) values ($1,999,$2,$3,'texto','No permitido')", [conversacionA, randomUUID(), actor.id])), "42501");
    await falla(() => como(actor.id, actor.rol, () => app.query("insert into ruta.mensaje_receipts (mensaje_id, usuario_id, entregado_en) values ($1,$2,now())", [randomUUID(), actor.id])), "42501");
    await falla(() => como(actor.id, actor.rol, () => app.query("insert into ruta.mensaje_adjuntos (mensaje_id, clave_r2, mime, bytes, ancho, alto) values ($1,$2,'image/jpeg',1,1,1)", [randomUUID(), nuevaClave("chat")])), "42501");
    await falla(() => como(actor.id, actor.rol, () => app.query("insert into ruta.mensaje_ubicaciones (mensaje_id, latitud, longitud) values ($1,0,0)", [randomUUID()])), "42501");
    await falla(() => como(actor.id, actor.rol, () => app.query("insert into ruta.chat_presencia (conversacion_id, usuario_id, expira_en) values ($1,$2,now()+interval '1 minute')", [conversacionA, actor.id])), "42501");
    await falla(() => como(actor.id, actor.rol, () => app.query("insert into ruta.chat_escritura (conversacion_id, usuario_id, expira_en) values ($1,$2,now()+interval '1 minute')", [conversacionA, actor.id])), "42501");
    await falla(() => como(actor.id, actor.rol, () => app.query("update ruta.mensajes set texto = 'No permitido' where conversacion_id = $1", [conversacionA])), "42501");
    await falla(() => como(actor.id, actor.rol, () => app.query("delete from ruta.mensajes where conversacion_id = $1", [conversacionA])), "42501");
  });

  await caso("mensajes: texto, secuencia e idempotencia por client_id", async () => {
    const clientId = randomUUID();
    mensajes.textoVendedor = { ...await enviarTexto(actores.vendedor, conversacionA, clientId, "Mensaje sintético del vendedor."), client_id: clientId };
    assert.equal(mensajes.textoVendedor.seq, "1");
    assert.equal(mensajes.textoVendedor.nuevo, true);
    const repetido = await enviarTexto(actores.vendedor, conversacionA, clientId, "Mensaje sintético del vendedor.");
    assert.equal(repetido.seq, "1");
    assert.equal(repetido.nuevo, false);
    assert.equal(repetido.mensaje_id, mensajes.textoVendedor.mensaje_id);
    mensajes.textoComprador = await enviarTexto(actores.comprador, conversacionA, randomUUID(), "Mensaje sintético del comprador.");
    assert.equal(mensajes.textoComprador.seq, "2");
    assert.equal(mensajes.textoComprador.nuevo, true);
    const filas = await owner.query("select seq, client_id, autor_id from ruta.mensajes where conversacion_id = $1 order by seq", [conversacionA]);
    assert.deepEqual(filas.rows.map((fila) => Number(fila.seq)), [1, 2]);
    assert.equal(filas.rows[0].client_id, clientId);
    assert.equal(filas.rows[0].autor_id, actores.vendedor.id);
  });

  await caso("mensajes: client_id es global e irreutilizable", async () => {
    const clientId = mensajes.textoVendedor.client_id;
    await falla(() => enviarTexto(actores.comprador, conversacionA, clientId, "Otro autor"), "23505");
    await falla(() => enviarTexto(actores.vendedor, conversacionB, clientId, "Otra conversación"), "23505");
    await falla(() => enviarUbicacion(actores.vendedor, conversacionA, clientId, 10, -71, 5), "23505");
    const total = await owner.query("select count(*)::integer as total from ruta.mensajes where client_id = $1", [clientId]);
    assert.equal(total.rows[0].total, 1);
  });

  await caso("mensajes: texto inválido no consume secuencia", async () => {
    for (const texto of [null, "", "   ", "x".repeat(1001)]) {
      await falla(() => enviarTexto(actores.vendedor, conversacionA, randomUUID(), texto), "23514");
    }
    const secuencia = await owner.query("select ultimo_seq from ruta.conversaciones where id = $1", [conversacionA]);
    assert.equal(secuencia.rows[0].ultimo_seq, "2");
  });

  await caso("adjuntos: carga lógica, confirmación y lectura sólo de participantes", async () => {
    const clave = nuevaClave("chat");
    const clientId = randomUUID();
    const carga = await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.registrar_carga_archivo($1,'chat') as id", [clave]));
    assert.ok(carga.rows[0].id);
    const bloqueada = await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.bloquear_carga_archivo($1,'chat') as id", [clave]));
    assert.equal(bloqueada.rows[0].id, carga.rows[0].id);
    await falla(() => como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.registrar_carga_archivo($1,'chat')", [`chat/${randomUUID()}`])), "23514");
    mensajes.foto = await como(actores.vendedor.id, actores.vendedor.rol, async () => {
      const resultado = await app.query("select mensaje_id, seq, nuevo from ruta.enviar_adjunto($1,$2,$3,$4,$5,$6,$7)", [conversacionA, clientId, clave, "image/jpeg", 2048, 800, 600]);
      const confirmada = await app.query("select ruta.confirmar_carga_archivo($1) as confirmada", [clave]);
      assert.equal(confirmada.rows[0].confirmada, true);
      idsMensajes.add(resultado.rows[0].mensaje_id);
      return resultado.rows[0];
    });
    assert.equal(mensajes.foto.seq, "3");
    assert.equal(mensajes.foto.nuevo, true);
    const fila = await owner.query(`
      select a.clave_r2, a.mime, a.bytes, a.ancho, a.alto, m.tipo
      from ruta.mensaje_adjuntos a join ruta.mensajes m on m.id = a.mensaje_id
      where a.mensaje_id = $1
    `, [mensajes.foto.mensaje_id]);
    assert.deepEqual(fila.rows[0], { clave_r2: clave, mime: "image/jpeg", bytes: 2048, ancho: 800, alto: 600, tipo: "foto" });
    assert.equal((await owner.query("select count(*)::integer as total from ruta.archivos_r2_outbox where clave_r2 = $1", [clave])).rows[0].total, 0);
    const comprador = await como(actores.comprador.id, actores.comprador.rol, () => app.query("select id from ruta.mensaje_adjuntos where mensaje_id = $1", [mensajes.foto.mensaje_id]));
    const intruso = await como(actores.intruso.id, actores.intruso.rol, () => app.query("select id from ruta.mensaje_adjuntos where mensaje_id = $1", [mensajes.foto.mensaje_id]));
    assert.equal(comprador.rowCount, 1);
    assert.equal(intruso.rowCount, 0);
    await falla(() => como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.chat_descartar_carga($1, $2)", [conversacionA, clave])), "42501");
    const claveDescartada = nuevaClave("chat");
    await falla(() => como(actores.intruso.id, actores.intruso.rol, () => app.query("select ruta.chat_descartar_carga($1, $2)", [conversacionA, claveDescartada])), "P0002");
    await falla(() => como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.chat_descartar_carga($1, $2)", [conversacionA, claveDescartada])), "40001");
    const claveAjena = nuevaClave("chat", conversacionB);
    await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.registrar_carga_archivo($1,'chat')", [claveAjena]));
    await falla(() => como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.chat_descartar_carga($1, $2)", [conversacionA, claveAjena])), "23514");
    await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.registrar_carga_archivo($1,'chat')", [claveDescartada]));
    await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.chat_descartar_carga($1, $2)", [conversacionA, claveDescartada]));
    await falla(() => como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select ruta.chat_descartar_carga($1, $2)", [conversacionA, claveDescartada])), "40001");
    const tumbaChat = await owner.query("select operacion, estado from ruta.archivos_r2_outbox where clave_r2 = $1", [claveDescartada]);
    assert.deepEqual(tumbaChat.rows[0], { operacion: "borrar", estado: "pendiente" });
  });

  await caso("adjuntos: metadatos inválidos revierten mensaje y secuencia", async () => {
    for (const adicionales of [
      { mime: "image/gif" },
      { bytes: 0 },
      { bytes: 5_242_881 },
      { ancho: 0 },
      { alto: 12_001 },
    ]) {
      const clientId = randomUUID();
      await falla(() => enviarAdjunto(actores.vendedor, conversacionA, clientId, nuevaClave("chat"), adicionales), "23514");
      assert.equal((await owner.query("select count(*)::integer as total from ruta.mensajes where client_id = $1", [clientId])).rows[0].total, 0);
    }
    const secuencia = await owner.query("select ultimo_seq from ruta.conversaciones where id = $1", [conversacionA]);
    assert.equal(secuencia.rows[0].ultimo_seq, "3");
  });

  await caso("ubicaciones: coordenadas válidas, inválidas y aislamiento", async () => {
    mensajes.ubicacion = await enviarUbicacion(actores.comprador, conversacionA, randomUUID(), 10.6427, -71.6127, 25);
    assert.equal(mensajes.ubicacion.seq, "4");
    assert.equal(mensajes.ubicacion.nuevo, true);
    for (const coordenadas of [[91, -71, 5], [10, 181, 5], [10, -71, -1], [10, -71, 100_001], [null, -71, 5]]) {
      const clientId = randomUUID();
      await falla(() => enviarUbicacion(actores.vendedor, conversacionA, clientId, ...coordenadas), "23514");
      assert.equal((await owner.query("select count(*)::integer as total from ruta.mensajes where client_id = $1", [clientId])).rows[0].total, 0);
    }
    const fila = await owner.query("select latitud, longitud, exactitud_m from ruta.mensaje_ubicaciones where mensaje_id = $1", [mensajes.ubicacion.mensaje_id]);
    assert.deepEqual(fila.rows[0], { latitud: 10.6427, longitud: -71.6127, exactitud_m: 25 });
    const visible = await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select id from ruta.mensaje_ubicaciones where mensaje_id = $1", [mensajes.ubicacion.mensaje_id]));
    const oculta = await como(actores.intruso.id, actores.intruso.rol, () => app.query("select id from ruta.mensaje_ubicaciones where mensaje_id = $1", [mensajes.ubicacion.mensaje_id]));
    assert.equal(visible.rowCount, 1);
    assert.equal(oculta.rowCount, 0);
    const secuencia = await owner.query("select ultimo_seq from ruta.conversaciones where id = $1", [conversacionA]);
    assert.equal(secuencia.rows[0].ultimo_seq, "4");
  });

  await caso("mensajes: envíos concurrentes mantienen secuencia contigua", async () => {
    const clientes = await Promise.all(Array.from({ length: 4 }, () => clienteAppNuevo()));
    const resultadosConcurrentes = await Promise.all(clientes.map((cliente, indice) => enviarTexto(
      actores.vendedor,
      conversacionA,
      randomUUID(),
      `Mensaje concurrente sintético ${indice + 1}.`,
      cliente,
    )));
    mensajes.concurrentes = resultadosConcurrentes;
    assert.deepEqual(resultadosConcurrentes.map((fila) => Number(fila.seq)).sort((a, b) => a - b), [5, 6, 7, 8]);
    assert.equal(new Set(resultadosConcurrentes.map((fila) => fila.mensaje_id)).size, 4);
    assert.ok(resultadosConcurrentes.every((fila) => fila.nuevo === true));
  });

  await caso("conversaciones: ultimo_seq coincide con el máximo y no hay duplicados", async () => {
    const conversacion = await owner.query("select ultimo_seq from ruta.conversaciones where id = $1", [conversacionA]);
    const mensajesFila = await owner.query(`
      select seq, client_id from ruta.mensajes where conversacion_id = $1 order by seq
    `, [conversacionA]);
    assert.equal(conversacion.rows[0].ultimo_seq, "8");
    assert.deepEqual(mensajesFila.rows.map((fila) => Number(fila.seq)), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(new Set(mensajesFila.rows.map((fila) => fila.client_id)).size, 8);
    assert.equal((await owner.query("select ultimo_seq from ruta.conversaciones where id = $1", [conversacionB])).rows[0].ultimo_seq, "0");
  });

  await caso("receipts: entrega por usuario sin marcar leído", async () => {
    const inicio = await como(actores.comprador.id, actores.comprador.rol, () => app.query("select ruta.iniciar_lectura($1) as ultimo_seq", [conversacionA]));
    assert.equal(inicio.rows[0].ultimo_seq, "8");
    assert.equal(await acusar(actores.comprador, conversacionA, 4, false), 2);
    const receipts = await owner.query(`
      select r.mensaje_id, r.usuario_id, r.entregado_en, r.leido_en, m.seq
      from ruta.mensaje_receipts r join ruta.mensajes m on m.id = r.mensaje_id
      where r.usuario_id = $1 order by m.seq
    `, [actores.comprador.id]);
    assert.deepEqual(receipts.rows.map((fila) => Number(fila.seq)), [1, 3]);
    assert.ok(receipts.rows.every((fila) => fila.entregado_en && fila.leido_en === null));
    const estados = await owner.query("select seq, entregado_en, leido_en from ruta.mensajes where conversacion_id = $1 and seq <= 4 order by seq", [conversacionA]);
    assert.ok(estados.rows.every((fila) => Number(fila.seq) === 2 || Number(fila.seq) === 4 || fila.entregado_en));
    assert.ok(estados.rows.every((fila) => fila.leido_en === null));
  });

  await caso("receipts: segunda entrega es idempotente", async () => {
    const antes = await owner.query("select mensaje_id, entregado_en, leido_en, actualizado_en from ruta.mensaje_receipts where usuario_id = $1 order by mensaje_id", [actores.comprador.id]);
    assert.equal(await acusar(actores.comprador, conversacionA, 4, false), 2);
    const despues = await owner.query("select mensaje_id, entregado_en, leido_en, actualizado_en from ruta.mensaje_receipts where usuario_id = $1 order by mensaje_id", [actores.comprador.id]);
    assert.deepEqual(despues.rows, antes.rows);
  });

  await caso("receipts: lectura separada e idempotente para cada participante", async () => {
    assert.equal(await acusar(actores.comprador, conversacionA, 1, true), 1);
    let propios = await owner.query(`
      select m.seq, r.entregado_en, r.leido_en from ruta.mensaje_receipts r
      join ruta.mensajes m on m.id = r.mensaje_id where r.usuario_id = $1 order by m.seq
    `, [actores.comprador.id]);
    assert.ok(propios.rows.every((fila) => fila.entregado_en));
    assert.ok(propios.rows[0].leido_en);
    assert.equal(propios.rows[1].leido_en, null);
    const lecturaInicial = propios.rows[0].leido_en;
    assert.equal(await acusar(actores.comprador, conversacionA, 1, true), 1);
    propios = await owner.query(`
      select m.seq, r.entregado_en, r.leido_en from ruta.mensaje_receipts r
      join ruta.mensajes m on m.id = r.mensaje_id where r.usuario_id = $1 order by m.seq
    `, [actores.comprador.id]);
    assert.deepEqual(propios.rows[0].leido_en, lecturaInicial);

    assert.equal(await acusar(actores.vendedor, conversacionA, 4, false), 2);
    assert.equal(await acusar(actores.vendedor, conversacionA, 4, true), 2);
    const delVendedor = await owner.query(`
      select m.seq, r.entregado_en, r.leido_en from ruta.mensaje_receipts r
      join ruta.mensajes m on m.id = r.mensaje_id where r.usuario_id = $1 order by m.seq
    `, [actores.vendedor.id]);
    assert.deepEqual(delVendedor.rows.map((fila) => Number(fila.seq)), [2, 4]);
    assert.ok(delVendedor.rows.every((fila) => fila.entregado_en && fila.leido_en));
    assert.equal(await acusar(actores.comprador, conversacionA, 4, true), 2);
    const estados = await owner.query("select seq, entregado_en, leido_en from ruta.mensajes where conversacion_id = $1 and seq <= 4 order by seq", [conversacionA]);
    assert.ok(estados.rows.every((fila) => fila.entregado_en && fila.leido_en));
    const sinLeer = await owner.query("select count(*)::integer as total from ruta.mensajes where conversacion_id = $1 and seq > 4 and leido_en is null", [conversacionA]);
    assert.equal(sinLeer.rows[0].total, 4);
    const total = await owner.query("select count(*)::integer as total from ruta.mensaje_receipts where mensaje_id in (select id from ruta.mensajes where conversacion_id = $1)", [conversacionA]);
    assert.equal(total.rows[0].total, 4);
  });

  await caso("receipts: secuencias inválidas no crean recepciones", async () => {
    for (const hasta of [null, -1, 9]) {
      await falla(() => acusar(actores.comprador, conversacionA, hasta, true), "23514");
    }
    const total = await owner.query("select count(*)::integer as total from ruta.mensaje_receipts where mensaje_id in (select id from ruta.mensajes where conversacion_id = $1)", [conversacionA]);
    assert.equal(total.rows[0].total, 4);
  });

  await caso("receipts: política RLS existe y SELECT directo es exigible", async () => {
    if (!selectReceipts) {
      bloqueo("receipts: SELECT directo bajo RLS", "ruta_app no tiene SELECT sobre ruta.mensaje_receipts; las funciones y el owner sí verifican entregado_en/leido_en por usuario.");
      return;
    }
    const visibles = await como(actores.comprador.id, actores.comprador.rol, () => app.query("select mensaje_id, usuario_id from ruta.mensaje_receipts where mensaje_id in (select id from ruta.mensajes where conversacion_id = $1)", [conversacionA]));
    assert.ok(visibles.rows.length > 0);
    assert.ok(visibles.rows.every((fila) => [actores.comprador.id, actores.vendedor.id].includes(fila.usuario_id)));
    const ocultas = await como(actores.intruso.id, actores.intruso.rol, () => app.query("select mensaje_id from ruta.mensaje_receipts where mensaje_id in (select id from ruta.mensajes where conversacion_id = $1)", [conversacionA]));
    assert.equal(ocultas.rowCount, 0);
  });

  await caso("presencia: alta, baja y lectura de la contraparte", async () => {
    assert.deepEqual(await presencia(actores.vendedor, conversacionA, true), { usuario_id: actores.comprador.id, en_linea: false });
    assert.deepEqual(await presencia(actores.comprador, conversacionA, true), { usuario_id: actores.vendedor.id, en_linea: true });
    const filas = await owner.query("select usuario_id, actualizado_en, expira_en from ruta.chat_presencia where conversacion_id = $1 order by usuario_id", [conversacionA]);
    assert.equal(filas.rowCount, 2);
    for (const fila of filas.rows) assert.equal(Date.parse(fila.expira_en) - Date.parse(fila.actualizado_en), 45_000);
    const compradorVe = await como(actores.comprador.id, actores.comprador.rol, () => app.query("select usuario_id from ruta.chat_presencia where conversacion_id = $1 order by usuario_id", [conversacionA]));
    const intrusoVe = await como(actores.intruso.id, actores.intruso.rol, () => app.query("select usuario_id from ruta.chat_presencia where conversacion_id = $1", [conversacionA]));
    assert.equal(compradorVe.rowCount, 2);
    assert.equal(intrusoVe.rowCount, 0);
    assert.deepEqual(await presencia(actores.vendedor, conversacionA, false), { usuario_id: actores.comprador.id, en_linea: true });
    assert.deepEqual(await presencia(actores.comprador, conversacionA, false), { usuario_id: actores.vendedor.id, en_linea: false });
    assert.equal((await owner.query("select count(*)::integer as total from ruta.chat_presencia where conversacion_id = $1", [conversacionA])).rows[0].total, 0);
  });

  await caso("presencia: la expiración sintética se limpia al actualizar", async () => {
    await presencia(actores.vendedor, conversacionA, true);
    await owner.query("update ruta.chat_presencia set actualizado_en = now() - interval '2 minutes', expira_en = now() - interval '1 minute' where conversacion_id = $1 and usuario_id = $2", [conversacionA, actores.vendedor.id]);
    assert.deepEqual(await presencia(actores.comprador, conversacionA, true), { usuario_id: actores.vendedor.id, en_linea: false });
    const restantes = await owner.query("select usuario_id from ruta.chat_presencia where conversacion_id = $1", [conversacionA]);
    assert.deepEqual(restantes.rows, [{ usuario_id: actores.comprador.id }]);
    await presencia(actores.comprador, conversacionA, false);
  });

  await caso("escritura: alta, baja y expiración de cinco segundos", async () => {
    assert.deepEqual(await escritura(actores.vendedor, conversacionA, true), { usuario_id: actores.comprador.id, escribiendo: false });
    assert.deepEqual(await escritura(actores.comprador, conversacionA, true), { usuario_id: actores.vendedor.id, escribiendo: true });
    const filas = await owner.query("select usuario_id, actualizado_en, expira_en from ruta.chat_escritura where conversacion_id = $1 order by usuario_id", [conversacionA]);
    assert.equal(filas.rowCount, 2);
    for (const fila of filas.rows) assert.equal(Date.parse(fila.expira_en) - Date.parse(fila.actualizado_en), 5_000);
    const intruso = await como(actores.intruso.id, actores.intruso.rol, () => app.query("select usuario_id from ruta.chat_escritura where conversacion_id = $1", [conversacionA]));
    assert.equal(intruso.rowCount, 0);
    assert.deepEqual(await escritura(actores.vendedor, conversacionA, false), { usuario_id: actores.comprador.id, escribiendo: true });
    await owner.query("update ruta.chat_escritura set actualizado_en = now() - interval '2 minutes', expira_en = now() - interval '1 minute' where conversacion_id = $1 and usuario_id = $2", [conversacionA, actores.comprador.id]);
    assert.deepEqual(await escritura(actores.vendedor, conversacionA, true), { usuario_id: actores.comprador.id, escribiendo: false });
    const restantes = await owner.query("select usuario_id from ruta.chat_escritura where conversacion_id = $1", [conversacionA]);
    assert.deepEqual(restantes.rows, [{ usuario_id: actores.vendedor.id }]);
    await escritura(actores.vendedor, conversacionA, false);
  });

  await caso("chat: resumen de publicación pausada sólo para participantes", async () => {
    await owner.query("update ruta.publicaciones set estado = 'pausada' where id = $1", [publicacion.id]);
    const comprador = await como(actores.comprador.id, actores.comprador.rol, () => app.query("select id, estado from ruta.publicacion_conversacion($1)", [conversacionA]));
    const vendedor = await como(actores.vendedor.id, actores.vendedor.rol, () => app.query("select id, estado from ruta.publicacion_conversacion($1)", [conversacionA]));
    const intruso = await como(actores.intruso.id, actores.intruso.rol, () => app.query("select id, estado from ruta.publicacion_conversacion($1)", [conversacionA]));
    assert.deepEqual(comprador.rows, [{ id: publicacion.id, estado: "pausada" }]);
    assert.deepEqual(vendedor.rows, [{ id: publicacion.id, estado: "pausada" }]);
    assert.equal(intruso.rowCount, 0);
    assert.ok(!(await feed(actores.comprador)).some((fila) => fila.id === publicacion.id));
    assert.deepEqual(await favoritosDe(actores.comprador), []);
    await owner.query("update ruta.publicaciones set estado = 'activa' where id = $1", [publicacion.id]);
  });

  await caso("borrado: foto, publicación y conversación con chat quedan protegidas", async () => {
    await falla(() => como(actores.vendedor.id, actores.vendedor.rol, () => app.query("delete from ruta.publicacion_fotos where id = $1", [fotoPrincipal.id])), "23503");
    assert.equal((await owner.query("select count(*)::integer as total from ruta.publicacion_fotos where id = $1", [fotoPrincipal.id])).rows[0].total, 1);
    assert.equal((await owner.query("select count(*)::integer as total from ruta.archivos_r2_outbox where clave_r2 = $1", [fotoPrincipal.clave_r2])).rows[0].total, 0);
    await falla(() => owner.query("delete from ruta.publicaciones where id = $1", [publicacion.id]), "23503");
    await falla(() => owner.query("delete from ruta.conversaciones where id = $1", [conversacionA]), "23001");
    await falla(() => como(actores.vendedor.id, actores.vendedor.rol, () => app.query("delete from ruta.publicaciones where id = $1", [publicacion.id])), "42501");
    assert.equal((await owner.query("select count(*)::integer as total from ruta.publicaciones where id = $1", [publicacion.id])).rows[0].total, 1);
    assert.equal((await owner.query("select count(*)::integer as total from ruta.conversaciones where id = $1", [conversacionA])).rows[0].total, 1);
  });

  const politicasLimite = [
    { nombre: "social publicación crear", valor: `social:publicacion.crear:${actores.vendedor?.id}`, maximo: 10, ventana: 600, actor: "vendedor" },
    { nombre: "social publicación editar", valor: `social:publicacion.editar:${actores.vendedor?.id}`, maximo: 10, ventana: 600, actor: "vendedor" },
    { nombre: "social foto crear", valor: `social:publicacion.foto:${actores.vendedor?.id}`, maximo: 20, ventana: 600, actor: "vendedor" },
    { nombre: "social foto eliminar", valor: `social:publicacion.foto.eliminar:${actores.vendedor?.id}`, maximo: 20, ventana: 600, actor: "vendedor" },
    { nombre: "social favorito poner", valor: `social:favorito.poner:${actores.comprador?.id}`, maximo: 60, ventana: 60, actor: "comprador" },
    { nombre: "social favorito quitar", valor: `social:favorito.quitar:${actores.comprador?.id}`, maximo: 60, ventana: 60, actor: "comprador" },
    { nombre: "chat mensaje", valor: `chat:mensaje:${actores.comprador?.id}`, maximo: 20, ventana: 60, actor: "comprador" },
    { nombre: "chat foto", valor: `chat:foto:${actores.vendedor?.id}`, maximo: 5, ventana: 600, actor: "vendedor" },
    { nombre: "chat acuse", valor: `chat:acuse:${actores.comprador?.id}`, maximo: 60, ventana: 60, actor: "comprador" },
    { nombre: "chat presencia", valor: `chat:presencia:${actores.comprador?.id}`, maximo: 30, ventana: 60, actor: "comprador" },
    { nombre: "chat conversación crear", valor: `chat:conversacion.crear:${actores.comprador?.id}`, maximo: 20, ventana: 3600, actor: "comprador" },
    { nombre: "chat mensajes leer", valor: `chat:mensajes.leer:${actores.comprador?.id}`, maximo: 60, ventana: 60, actor: "comprador" },
    { nombre: "chat escritura", valor: `chat:escritura:${actores.comprador?.id}`, maximo: 30, ventana: 60, actor: "comprador" },
  ];

  for (const politica of politicasLimite) {
    await caso(`límite: ${politica.nombre} (${politica.maximo}/${politica.ventana}s)`, async () => {
      const actor = actores[politica.actor];
      assert.ok(actor?.id, "Falta el actor sintético de la política.");
      const clave = hashLimite(politica.valor);
      clavesLimite.add(clave);
      const consumos = [];
      for (let indice = 0; indice < politica.maximo + 1; indice += 1) {
        const consumo = await como(actor.id, actor.rol, () => app.query(
          "select permitido, restantes, expira from ruta.consumir_limite($1,$2,$3)",
          [clave, politica.maximo, politica.ventana],
        ));
        consumos.push(consumo.rows[0]);
      }
      assert.ok(consumos.slice(0, politica.maximo).every((fila) => fila.permitido === true));
      assert.deepEqual(consumos.slice(0, politica.maximo).map((fila) => fila.restantes), Array.from({ length: politica.maximo }, (_, indice) => politica.maximo - indice - 1));
      assert.deepEqual(consumos.at(-1), { permitido: false, restantes: 0, expira: consumos.at(-1).expira });
      const fila = await owner.query("select intentos, extract(epoch from (expira - ventana_inicio))::float8 as segundos from ruta.limites where clave = $1", [clave]);
      assert.equal(fila.rows[0].intentos, politica.maximo + 1);
      assert.ok(Math.abs(fila.rows[0].segundos - politica.ventana) < 0.01);
      await owner.query("update ruta.limites set expira = now() - interval '1 second' where clave = $1", [clave]);
      const reinicio = await como(actor.id, actor.rol, () => app.query("select permitido, restantes from ruta.consumir_limite($1,$2,$3)", [clave, politica.maximo, politica.ventana]));
      assert.deepEqual(reinicio.rows[0], { permitido: true, restantes: politica.maximo - 1 });
      assert.equal((await owner.query("select intentos from ruta.limites where clave = $1", [clave])).rows[0].intentos, 1);
    });
  }
} catch (error) {
  errorInfraestructura = textoError(error);
  resultados.fail.push({ nombre: "infraestructura/preparación", error: errorInfraestructura });
  console.log(`FAIL infraestructura/preparación: ${errorInfraestructura}`);
} finally {
  try {
    await limpiarSinteticos();
    console.log("PASS limpieza: todas las filas sintéticas fueron eliminadas y verificadas");
    resultados.pass.push("limpieza sintética verificada");
  } catch (error) {
    errorLimpieza = textoError(error);
    resultados.fail.push({ nombre: "limpieza sintética", error: errorLimpieza });
    console.log(`FAIL limpieza sintética: ${errorLimpieza}`);
  }
  await Promise.allSettled([
    ...(appConectado ? [app.end()] : []),
    ...(ownerConectado ? [owner.end()] : []),
    ...clientesAuxiliares.map((cliente) => cliente.end()),
  ]);
}

const estado = resultados.fail.length > 0 ? "FAIL" : resultados.blocked.length > 0 ? "INCOMPLETO" : "PASS";
console.log(`SOCIAL-CHAT DB: ${estado}`);
console.log(`Rama: ${RAMA_AUTORIZADA}`);
console.log(`Resultado exacto: ${resultados.pass.length} PASS, ${resultados.fail.length} FAIL, ${resultados.blocked.length} BLOCKED`);
console.log("Cobertura: RLS social/chat, publicaciones/fotos, feed/favoritos, conversaciones, mensajes/client_id/seq, adjuntos/ubicaciones, receipts, presencia/escritura, límites y borrado coherente.");
for (const fallo of resultados.fail) console.log(`FALLO ${fallo.nombre}: ${fallo.error}`);
for (const pendiente of resultados.blocked) console.log(`BLOQUEO ${pendiente.nombre}: ${pendiente.motivo}`);
if (errorInfraestructura) console.log(`Infraestructura: ${errorInfraestructura}`);
if (errorLimpieza) console.log(`Limpieza: ${errorLimpieza}`);
if (resultados.fail.length > 0 || resultados.blocked.length > 0 || errorLimpieza) process.exitCode = 1;
