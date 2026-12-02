# Car Market: contratos de servicios y seguridad

## Alcance y estado

Esta nota describe el código local de `ruta/`. Todas las referencias son rutas relativas a `ruta/` y sus números de línea corresponden a los archivos revisados.

El documento no certifica un despliegue por sí solo. Las catorce migraciones `0001` a `0014` sí están aplicadas en la base productiva desde el 2026-12-02, verificado con una lectura del ledger `ruta.migraciones`, de las tablas del esquema `ruta` y de los atributos del rol `ruta_app`. Lo que no se comprobó es que Hyperdrive productivo apunte a la base prevista desde el Worker en vivo, que el cron haya limpiado algo ni que R2 productivo responda. El archivo de configuración declara bindings, pero esa declaración no demuestra su estado remoto (`wrangler.jsonc:37-56`).

R2 productivo sigue bloqueado por Cloudflare `10042`, que responde "Please enable R2 through the Cloudflare Dashboard" al crear o listar buckets. El bucket `car-market-archivos` no existe, el despliegue publicado del 2026-12-02 se hizo sin el binding `ARCHIVOS` (`wrangler.produccion-sin-r2.jsonc`) y `bucketDe` responde 503 `archivos_no_configurados` cuando una carga o descarga llega a esa capa (`server/archivos.ts:54-66`). El bloqueo afecta las cargas y descargas de fotos, historias, adjuntos y documentos KYC; no afecta por sí solo a los endpoints JSON que no tocan R2.

El flujo KYC es un piloto de revisión manual, no una verificación automática ni biométrica. La interfaz pide usar imágenes de prueba hasta que Blink confirme el flujo (`src/paginas/Kyc.tsx:184`). KYC no se anuncia como operativo hasta resolver R2, desplegar y verificar el flujo con administración, incluida la descarga privada.

## 1. Arquitectura

| Componente | Responsabilidad | Evidencia |
| --- | --- | --- |
| Worker | Atiende la API, aplica seguridad y entrega la SPA. | `worker.ts:83-158` |
| Static Assets | Sirve `dist` con fallback de aplicación de una sola página. | `wrangler.jsonc:31-36` |
| Neon/PostgreSQL | Guarda cuentas, sesiones, catálogo, chat, KYC, límites y conciliación. | `server/db.ts:37-47`, `migrations/0001_cuentas.sql:1-46` |
| Hyperdrive | Es la vía de conexión del Worker a PostgreSQL. | `wrangler.jsonc:40-42`, `server/db.ts:37-43` |
| React | Sirve la SPA con navegación por hash. El catálogo combina publicaciones del servidor con `vehiculosDemo`; no todo lo visible es persistencia real. | `src/App.tsx:39`, `src/App.tsx:156-180` |
| R2 privado | Es el destino de fotos, historias, adjuntos y documentos KYC. Ningún DTO entrega una URL pública directa del bucket. | `wrangler.jsonc:43-45`, `server/archivos.ts:438-509` |
| Durable Object `Clave` | Ejecuta scrypt para contraseñas. No coordina el chat. | `worker.ts:51-76`, `server/clave.ts:2-9` |
| Cron | Reintenta limpieza KYC y concilia archivos sociales cada hora, en el minuto 17. | `wrangler.jsonc:46`, `worker.ts:141-145` |

### Flujo de una petición

1. El Worker ejecuta primero en `/api`, `/api/*` y en las rutas de `/cars`. El resto pasa por Static Assets. Una ruta API desconocida termina en JSON 404, no en la SPA (`wrangler.jsonc:31-36`, `worker.ts:101-105`, `worker.ts:147-158`).
2. `/` y `/cars` redirigen con 308 a `/cars/`. El Worker quita el prefijo `/cars` antes de pedirle el activo a `ASSETS` (`worker.ts:108-113`).
3. La API valida método, sesión cuando corresponde y `Origin` en las mutaciones. Después abre Postgres y fija la identidad dentro de las transacciones. Social y chat pueden confirmar una transacción preliminar de límite o preparación antes de abrir la principal (`server/http.ts:89-98`, `server/db.ts:45-47`, `server/social.ts:396-440`, `server/chat.ts:395-434`).
4. La respuesta recibe `nosniff`, política de referente, `DENY` contra marcos, política de permisos y CSP. HSTS se aplica fuera de local (`worker.ts:115-138`).

La CSP permite scripts, estilos, imágenes, fuentes y conexiones desde el mismo origen; admite `data:` y `blob:` sólo en imágenes, y estilos en línea. Bloquea objetos, bases dinámicas y marcos con `frame-ancestors 'none'`; no declara `frame-src` ni `form-action`. Las respuestas de fotos, historias y adjuntos de chat fijan `form-action 'none'` mediante `cabecerasSeguras` (`server/archivos.ts:474-484`). No se configura CORS: el cliente y la API comparten `cars.blink.com.ve` (`worker.ts:121-137`, `wrangler.jsonc:37-39`).

### Cabeceras de respuesta

- JSON: `Content-Type: application/json; charset=utf-8` y `Cache-Control: no-store` (`server/http.ts:15-24`).
- Fotos públicas servidas por la API: `no-store`, `Cross-Origin-Resource-Policy: same-origin`, `DENY` y CSP sin fuentes activas. El helper pone `no-referrer`, pero el Worker sustituye esa cabecera por `strict-origin-when-cross-origin` (`server/archivos.ts:474-499`, `worker.ts:115-138`).
- Adjuntos privados: `no-store`, descarga como `attachment`, CSP `sandbox` y `Cross-Origin-Resource-Policy: same-origin`. KYC aplica `sandbox`, `DENY` y la misma política de recursos. El Worker también fija `strict-origin-when-cross-origin` (`server/archivos.ts:501-509`, `server/kyc.ts:322-348`, `worker.ts:115-138`).
- HSTS: un año e incluye subdominios cuando `ENTORNO` no es `local` (`worker.ts:137`).

## 2. Convenciones HTTP

### Cuerpos

- JSON: exige un `Content-Type` que contenga `application/json`, limita el cuerpo a 16 KiB tanto por declaración como por lectura real y rechaza JSON inválido (`server/http.ts:26-58`).
- Imágenes: el cuerpo es binario. El límite se aplica por streaming y se cancela el cuerpo si excede 5 MiB (`server/archivos.ts:3-6`, `server/archivos.ts:72-105`, `server/archivos.ts:438-458`).
- El formato de imagen se detecta por bytes. Sólo se admiten JPEG, PNG y WebP con estructura y dimensiones válidas; el parser PNG comprueba los CRC. Un `Content-Type` falso no convierte un PNG en JPEG ni habilita SVG, PDF, GIF o HEIC (`server/archivos.ts:119-422`, `server/archivos.ts:424-436`).
- Social y chat aplican `quitarMetadataImagen` antes de guardar y vuelven a inspeccionar los bytes saneados. KYC restringe el formato a JPEG y también lo normaliza (`server/archivos.ts:286-291`, `server/archivos.ts:446-455`, `server/social.ts:22`, `server/chat.ts:24`, `server/kyc.ts:224-231`).
- Al sanear PNG y WebP, el servidor acumula rangos de bytes y copia directamente a un `Uint8Array`. Así evita los arrays numéricos intermedios que duplicaban la memoria con archivos de 5 MiB (`server/archivos.ts:231-284`). Las pruebas cubren metadata, varios IDAT, idempotencia, chunks permitidos y el límite de 10.000 chunks (`tests/archivos-validadores.test.mjs:183-212`).
- Social y chat rechazan campos desconocidos en sus validadores. Autenticación y KYC no aplican esa misma regla de forma uniforme (`server/social.ts:184-188`, `server/chat.ts:123-127`, `server/auth.ts:35-64`, `server/kyc.ts:141-149`).
- Postgres guarda `timestamptz`; JSON serializa fechas ISO en UTC. El formatter relativo de publicaciones usa `America/Caracas`; chat y KYC también formatean sus fechas en esa zona (`src/datos/fechas.ts:15-23`, `src/datos/fechas.ts:56-85`, `src/datos/chat-api.ts:498-507`, `src/paginas/Kyc.tsx:41-50`).

### CSRF por Origin

No existe un token CSRF. Toda mutación exige `Origin`. En producción la única entrada permitida es `https://cars.blink.com.ve`, definida en `APP_ORIGEN`. En local también se admiten el origen de la petición, `localhost` y `127.0.0.1` en su mismo puerto, además del origen configurado. Una cabecera ausente produce 403 (`server/http.ts:89-98`, `wrangler.jsonc:9-24`).

- Registro, ingreso y salida siempre exigen Origin (`server/auth.ts:93-94`, `server/auth.ts:116-118`, `server/auth.ts:157-159`).
- Social y chat lo exigen en todo método distinto de GET/HEAD (`server/social.ts:396-404`, `server/chat.ts:395-403`).
- KYC lo exige en consentimiento, carga, envío, eliminación y decisión administrativa (`server/kyc.ts:58-69`).
- GET no exige Origin. Algunos GET sí tienen efectos: leer mensajes registra entrega y descargar KYC inserta auditoría (`server/chat.ts:487-509`, `migrations/0003_chat.sql:404-478`, `migrations/0004_kyc.sql:566-592`).

La protección se apoya en una cookie `SameSite=Lax`, un origen permitido y ausencia de CORS. Cambiar `APP_ORIGEN` o admitir orígenes comodín requiere revisar el modelo de CSRF.

Los clientes de auth, social, KYC y chat usan rutas relativas, `credentials: "same-origin"` y `cache: "no-store"`. No adjuntan un token bearer ni credenciales cruzadas (`src/datos/auth.ts:27-38`, `src/datos/social.ts:245-256`, `src/datos/kyc.ts:47-54`, `src/datos/chat-api.ts:330-339`).

### Errores

El cuerpo controlado es `{ "error": "mensaje", "codigo": "codigo" }`. Un método inválido devuelve 405 y `Allow` (`worker.ts:79-81`).

| Estado | Uso principal |
| --- | --- |
| 400 | Datos, JSON, secuencia o dimensiones inválidos. |
| 401 | Sesión ausente, vencida o credenciales incorrectas. |
| 403 | Origin no permitido o falta de permiso. |
| 404 | Recurso inexistente o no visible para esa identidad. |
| 405 | Método no admitido. |
| 409 | Duplicado, dependencia, estado cerrado, cambio de revisión o conflicto de conciliación. |
| 413 | Cuerpo JSON o archivo demasiado grande. |
| 415 | Formato de cuerpo o imagen no admitido. |
| 429 | Límite persistente excedido; incluye `Retry-After`. |
| 500 | Error no controlado; respuesta genérica. |
| 503 | Binding R2 ausente o sin la interfaz esperada. |

Las traducciones de Postgres están en `server/social.ts:368-377`, `server/chat.ts:369-378` y `server/kyc.ts:130-139`. El Worker registra errores desconocidos sin devolver su detalle al cliente (`worker.ts:152-158`).

## 3. Cuentas, sesiones y contraseñas

### Rutas de autenticación

| Método y ruta | Cuerpo | Respuesta principal |
| --- | --- | --- |
| `POST /api/auth/registro` | `{ nombre, correo, ciudad, clave }` | 201 `{ usuario }` y cookie de sesión. |
| `POST /api/auth/ingreso` | `{ correo, clave }` | 200 `{ usuario }` y cookie de sesión. |
| `GET /api/auth/sesion` | Ninguno | 200 `{ usuario }` o `{ usuario: null }`. |
| `POST /api/auth/salir` | No lo lee; el cliente envía `{}` | 200 `{ ok: true }`, revoca la sesión actual y borra la cookie. |

Contratos y validaciones: `server/auth.ts:35-65`, `server/auth.ts:89-172`. El cliente envía `{}` al salir (`src/datos/auth.ts:92-94`); el servidor no lee ese cuerpo.

- Nombre: 2 a 80 caracteres después de normalizar espacios.
- Correo: válido, máximo 254 y guardado en minúsculas.
- Ciudad: sólo `Maracaibo` o `San Francisco`.
- Clave: 10 a 128 caracteres.
- Roles: `particular`, `concesionario` y `admin`. El registro crea `particular` (`migrations/0001_cuentas.sql:4-14`).
- `verificado` forma parte del usuario desde `0004`; `0005` añade la función `perfil_publico` (`migrations/0004_kyc.sql:1-2`, `migrations/0005_perfil_verificado.sql:3-13`).

Registro e ingreso comparten límites persistentes por IP y correo. El límite por correo es la mitad del de IP, con mínimo 3. Los hashes de límite usan SHA-256; no se guarda el correo o la IP como clave de cuota (`server/auth.ts:67-87`, `server/http.ts:74-76`).

### Sesión

- Token aleatorio de 32 bytes en base64url, 43 caracteres.
- La base guarda sólo su SHA-256 (`server/sesion.ts:11-17`).
- Duración: 12 horas. Cada ingreso crea otra sesión; no hay rotación de las anteriores ni revocación global (`server/db.ts:114-129`).
- Cookie: `__Host-ruta_sesion` fuera de local y `ruta_sesion` en local.
- Atributos: `Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age`, `Expires` y `Secure` fuera de local (`server/sesion.ts:20-42`).
- Una sesión es válida si no está revocada, no venció y el usuario sigue activo. Rol y verificación se leen de la base en cada consulta (`migrations/0004_kyc.sql:28-50`).
- Si la cookie no tiene el formato de token, `GET /api/auth/sesion` devuelve `{ usuario: null }` sin borrarla. Si tiene formato válido pero no corresponde a una sesión vigente, sí devuelve una cookie vacía (`server/auth.ts:138-154`).

### Contraseña

El Durable Object usa scrypt con `N=32768`, `r=8`, `p=1`, sal de 16 bytes y derivada de 64 bytes. El hash almacenado incluye parámetros, sal y derivada. La comparación usa `timingSafeEqual`; si no existe hash, se ejecuta una derivación descartable para igualar el trabajo (`worker.ts:20-76`).

El hash nuevo usa el objeto `hash`. La verificación reparte el trabajo según los primeros 8 caracteres hexadecimales de la sal; una sal inválida va a una partición de relleno (`server/clave.ts:2-9`). El Durable Object no almacena mensajes ni recepciones del chat.

## 4. RLS, permisos y auditoría

### Identidad

El cliente de Hyperdrive se crea con timeout de 5 s y `application_name: ruta_app` (`server/db.ts:37-43`). En las transacciones autenticadas se fijan `app.usuario_id` y `app.rol` con `set_config(..., true)`; esos valores desaparecen al terminar la transacción (`server/db.ts:45-47`).

Social y chat autentican antes de abrir la transacción principal. Cuando hay un límite o una preparación, abren una transacción preliminar, fijan `app.usuario_id` y `app.rol`, y la confirman antes de abrir otra transacción y volver a fijar la identidad (`server/social.ts:396-440`, `server/chat.ts:395-434`). La identidad transaccional sigue siendo la que alimenta las políticas RLS y las funciones sensibles.

KYC reserva la carga, la deja firme con un commit y vuelve a abrir una transacción con `app.usuario_id` y `app.rol`. `kyc_bloquear_carga` toma la solicitud y la reserva con `FOR UPDATE` antes del PUT. El registro del documento y la confirmación de la reserva ocurren después, en la misma transacción (`server/kyc.ts:232-251`, `migrations/0011_kyc_cargas_outbox.sql:123-161`, `migrations/0012_kyc_outbox_seguridad.sql:3-54`, `migrations/0011_kyc_cargas_outbox.sql:165-244`).

El runner de migraciones exige que `ruta_app` no sea superusuario ni tenga `BYPASSRLS`, creación de bases, creación de roles o replicación. Eso describe el rol que debe usarse; no demuestra que producción lo tenga aplicado (`scripts/db-migrar.mjs:12-35`, `scripts/db-migrar.mjs:69-80`).

### Reglas principales

- Usuarios, sesiones, límites y eventos tienen RLS habilitada y forzada (`migrations/0001_cuentas.sql:48-87`).
- Publicaciones: lectura pública sólo si están `activas`; el dueño también lee y edita las suyas pausadas o vendidas. No se concede eliminación directa (`migrations/0002_social.sql:85-111`, `migrations/0002_social.sql:213-230`).
- Fotos: visibilidad ligada a la publicación; inserción y borrado sólo del dueño (`migrations/0002_social.sql:113-144`).
- Favoritos: sólo de la cuenta autenticada (`migrations/0002_social.sql:146-159`).
- Historias: lectura sólo mientras no hayan expirado; inserción sólo propia y, si hay publicación asociada, debe ser propia (`migrations/0002_social.sql:161-178`).
- Chat: lectura sólo para comprador o vendedor. `ruta_app` recibe `SELECT` directo; mensajes, receipts, adjuntos, ubicaciones, presencia y escritura se escriben mediante funciones (`migrations/0003_chat.sql:102-198`, `migrations/0003_chat.sql:595-630`).
- KYC: no se conceden permisos directos sobre solicitudes, documentos, auditoría ni outbox. Las funciones comprueban dueño o administrador; `0011` limita la reserva y confirmación de cargas al actor propio y revoca los permisos públicos (`migrations/0004_kyc.sql:127-136`, `migrations/0004_kyc.sql:166-219`, `migrations/0011_kyc_cargas_outbox.sql:247-258`).

El estado final de la outbox lo cierran `0013` y `0014`. `ruta_app` ejecuta el registro y bloqueo de cargas y los descartes específicos de chat y KYC. No tiene ejecución directa de `registrar_borrado_archivo`: `0012` la revocó y `0014` la reafirma después de reemplazar la función. La función final valida las claves KYC, chat anidadas y sociales, y permite reencolar un borrado. La suite comprueba el permiso negativo y el permitido para descartar chat (`migrations/0013_cargas_seguras.sql:164-172`, `migrations/0014_borrado_cargas_seguro.sql:1-55`, `tests/social-chat-db.mjs:465-513`).

Las funciones sensibles son `SECURITY DEFINER` con `search_path` fijo. No confíes sólo en RLS para ellas: la función debe comprobar actor, estado y rol. Así ocurre en creación de chat, envíos, receipts, KYC y decisión administrativa (`migrations/0003_chat.sql:198-280`, `migrations/0004_kyc.sql:221-271`, `migrations/0004_kyc.sql:504-593`).

### Auditoría

- `ruta.eventos` es append-only para `UPDATE` y `DELETE`; registra creación de cuenta e inicio/cierre de sesión (`migrations/0001_cuentas.sql:184-211`, `server/db.ts:49-62`, `server/db.ts:90-142`).
- `ruta.kyc_auditoria` es append-only incluso contra `TRUNCATE`; registra consentimiento, documentos, envío, decisión, eliminación, retención y descarga (`migrations/0004_kyc.sql:114-164`).
- La auditoría KYC conserva IP, agente, versión, hashes, revisión y motivo cuando corresponde. No guarda los bytes del documento (`migrations/0004_kyc.sql:267-268`, `migrations/0004_kyc.sql:341-342`, `migrations/0004_kyc.sql:555-561`).
- Social y chat no tienen una auditoría de dominio equivalente en el código actual. No asumas que sus cambios quedan registrados en `ruta.eventos`.

## 5. Servicios sociales

### Validación de publicaciones

`POST` valida los campos obligatorios de una publicación. `precioAnterior` puede omitirse o ser `null`; si falta `estado`, la API usa `activa`. `PATCH` admite un subconjunto no vacío. Ambos rechazan campos desconocidos (`server/social.ts:184-240`).

| Campo | Regla |
| --- | --- |
| `marca`, `modelo` | 1-40 y 1-60 caracteres. |
| `anio` | Entero entre 1900 y año UTC actual + 1. |
| `precio`, `precioAnterior` | 0,01 a 999.999.999.999,99. `precioAnterior` es opcional en alta; `null` lo borra en edición. |
| `kilometraje` | Entero entre 0 y 5.000.000. |
| `transmision` | `manual` o `automatica`. |
| `combustible` | `gasolina`, `diesel`, `electrico` o `hibrido`. |
| `tipo` | `sedan`, `suv`, `pickup`, `hatchback`, `coupe`, `van`, `furgon` o `moto`. |
| `condicion` | `nuevo` o `usado`. |
| `ubicacion` | 2-120 caracteres. |
| `descripcion` | 20-2.000 caracteres. |
| `estado` | `activa` por defecto; también `pausada` o `vendida`. |

No existe una máquina de transiciones más estricta: el dueño puede cambiar entre los tres estados mediante `PATCH`. El feed y la creación de chat sólo aceptan `activas` (`server/social.ts:201-240`, `migrations/0003_chat.sql:200-235`).

### Rutas

| Método y ruta | Acceso | Cuerpo o consulta | Respuesta principal |
| --- | --- | --- | --- |
| `GET /api/social/cuenta` | Sesión | Ninguno | `{ publicaciones, guardados }`, conteos propios. |
| `GET /api/social/feed` | Público, sesión opcional | `q`, `marca`, `ciudad`, `precioMax`, `desde` | `{ publicaciones, historias }`. |
| `GET /api/social/publicaciones/{id}` | Público o dueño | Ninguno | `{ publicacion }`. |
| `POST /api/social/publicaciones` | Sesión | Publicación; `precioAnterior` opcional y `estado` con defecto `activa` | 201 `{ publicacion }`. |
| `PATCH /api/social/publicaciones/{id}` | Dueño | Campos parciales | 200 `{ publicacion }`. |
| `POST /api/social/publicaciones/{id}/fotos` | Dueño | Imagen binaria | 201 `{ foto }`. |
| `DELETE /api/social/publicaciones/{id}/fotos/{fotoId}` | Dueño | Ninguno | 200 `{ ok: true }`. |
| `GET /api/social/fotos/{fotoId}` | Público si la publicación está activa | Ninguno | Imagen. |
| `PUT /api/social/publicaciones/{id}/favorito` | Sesión | Ninguno | 200 `{ favorito: true }`. |
| `DELETE /api/social/publicaciones/{id}/favorito` | Sesión | Ninguno | 200 `{ favorito: false }`, idempotente. |
| `GET /api/social/favoritos` | Sesión | Ninguno | `{ publicaciones }`, máximo 60. |
| `POST /api/social/historias` | Sesión | Imagen y `publicacionId` opcional en query o `x-publicacion-id` | 201 `{ historia }`. |
| `GET /api/social/historias/{id}/imagen` | Público mientras vigente | Ninguno | Imagen. |

Despachador: `server/social.ts:824-853`. Contratos específicos: `server/social.ts:451-808`.

`crearPublicacion` y `editarPublicacion` llaman a `exigirOrigen` antes de leer y validar el JSON (`server/social.ts:508-560`). `conContexto` vuelve a exigirlo en toda mutación (`server/social.ts:396-404`).

### Detalles del contrato

- Feed: máximo 60 publicaciones y 40 historias. Las historias se devuelven aunque no correspondan a una publicación del resultado (`server/social.ts:15-16`, `server/social.ts:451-496`).
- `q` busca en marca, modelo, descripción y ubicación. `marca` compara exactamente, sin distinguir mayúsculas. `desde` valida `YYYY-MM-DD` como fecha real; cualquier otra cadena debe ser interpretable por `new Date()` (`server/social.ts:243-264`, `server/social.ts:451-475`).
- El parámetro llamado `ciudad` compara con `publicaciones.ubicacion`, no con `ruta.usuarios.ciudad`. No lo tomes como un filtro del perfil del vendedor (`server/social.ts:463-466`).
- Detalle y favoritos respetan RLS: el dueño puede recuperar una publicación propia no activa; el resto sólo ve activas. El conteo `/cuenta` incluye todas las publicaciones propias. Su conteo de guardados consulta `favoritos` sin filtrar el estado de la publicación, así que puede superar lo que devuelve la lista sujeta a RLS (`migrations/0002_social.sql:94-111`, `server/social.ts:677-687`, `server/social.ts:810-817`).
- `PUT /favorito` no crea un favorito nuevo si la publicación no está activa. Si ya existía, lo devuelve con `favorito: true`; si no existe y la publicación está inactiva, responde 404 (`server/social.ts:648-666`).
- Máximo 12 fotos por publicación. La orden se asigna al insertar (`server/social.ts:17`, `server/social.ts:563-605`).
- Borrar una foto de una publicación que ya tiene conversaciones falla con 409; se conserva la evidencia del chat (`migrations/0003_chat.sql:553-593`).
- Las historias duran exactamente 12 horas. La API deja de servirlas al expirar; el borrado físico ocurre en una limpieza posterior (`migrations/0002_social.sql:68-83`, `server/social.ts:689-753`).
- No hay endpoints `DELETE` para publicaciones completas, historias, mensajes, conversaciones ni cuentas. Los únicos borrados de esta API son los de foto, favorito y KYC. Tampoco existe moderación social administrativa en este código (`worker.ts:83-105`, `server/social.ts:824-853`, `server/chat.ts:713-737`).
- Los DTO no exponen correo, hash, estado de actividad ni claves R2. Una foto devuelve `id`, URL relativa de la API, MIME, bytes, dimensiones y orden (`server/social.ts:283-341`).
- El cliente crea primero la publicación y sube las fotos en serie. Si una carga falla, intenta pausar la publicación. Si tampoco puede pausarla, devuelve `publicacion_parcial` con `publicacionId`; la pantalla muestra ese aviso (`src/datos/social.ts:374-408`, `src/paginas/Publicar.tsx:197-220`).

## 6. Chat

### Rutas

Todas exigen sesión y, salvo los GET, Origin.

| Método y ruta | Cuerpo o consulta | Respuesta principal |
| --- | --- | --- |
| `GET /api/chat/conversaciones` | Ninguno | `{ conversaciones }`, máximo 100. |
| `POST /api/chat/conversaciones` | `{ publicacionId }` | 201 si crea; 200 si ya existía; `{ conversacion }`. |
| `GET /api/chat/conversaciones/{id}/mensajes` | `?desde=0` | `{ mensajes, ultimoSeq, entregadoHasta }`. |
| `POST /api/chat/conversaciones/{id}/mensajes` | `{ texto, clientId }` | 201 nuevo o 200 repetido; `{ mensaje }`. |
| `POST /api/chat/conversaciones/{id}/adjuntos` | Imagen y UUID en `x-client-id` o `?clientId` | 201 nuevo; 200 si se repite la misma imagen; 409 `idempotencia` si cambia; `{ mensaje }`. |
| `POST /api/chat/conversaciones/{id}/ubicaciones` | `{ latitud, longitud, exactitudM?, clientId }` | 201 nuevo o 200 repetido; `{ mensaje }`. |
| `POST /api/chat/conversaciones/{id}/acuses` | `{ hasta, leido? }`; `leido` vale `true` por defecto | `{ ok: true, hasta, leido }`. |
| `PUT /api/chat/conversaciones/{id}/presencia` | `{ presente }` | `{ presente, contraparte: { id, enLinea } }`. |
| `PUT /api/chat/conversaciones/{id}/escritura` | `{ escribiendo }` | `{ escribiendo, contraparte: { id, escribiendo } }`. |
| `GET /api/chat/adjuntos/{id}` | Ninguno | Imagen privada como descarga. |

Rutas y respuestas: `server/chat.ts:713-737`. Implementación: `server/chat.ts:441-711`. Validaciones: `server/chat.ts:116-226`.

### Conversación y mensaje

- Crear conversación exige publicación activa, no permite chat propio y resuelve el conflicto por `(publicacion, comprador)`. La comprobación de publicación activa ocurre antes de buscar una conversación existente: después de pausar o vender la publicación, repetir el POST devuelve 404 aunque el chat ya exista (`migrations/0003_chat.sql:200-235`).
- Una conversación existente sigue aceptando mensajes si la publicación pasa a `pausada` o `vendida`. Los envíos comprueban participación, no el estado actual de la publicación; el resumen sigue disponible para los participantes (`migrations/0009_chat_idempotencia_carga.sql:2-165`, `migrations/0003_chat.sql:380-402`).
- La conversación incluye resumen de publicación, comprador, vendedor, `ultimoSeq`, `noLeidos`, presencia y último mensaje. Los perfiles incluyen `verificado` (`server/chat.ts:228-257`).
- Un mensaje incluye `id`, `conversacionId`, `seq`, `clientId`, autor, tipo, texto, fecha, entrega, lectura, adjunto y ubicación. El adjunto incluye una URL relativa de la API (`server/chat.ts:259-286`).
- Texto: 1 a 1.000 caracteres después de normalizar. Ubicación: latitud -90 a 90, longitud -180 a 180 y exactitud opcional entre 0 y 100.000 metros (`server/chat.ts:136-177`).
- La lista de conversaciones no tiene paginación; devuelve las 100 más recientes (`server/chat.ts:15-16`, `server/chat.ts:449-468`).

### Secuencia e idempotencia

- `client_id` es un UUID global, no único sólo por conversación (`migrations/0003_chat.sql:23-39`). La versión vigente de las tres funciones de envío está en `migrations/0009_chat_idempotencia_carga.sql:2-163`.
- Todas comparan conversación, autor y tipo. Un texto sólo se repite si también coincide el texto, con `is distinct from` para distinguir nulo de vacío (`migrations/0009_chat_idempotencia_carga.sql:2-46`).
- Un adjunto exige además la misma clave R2, MIME, bytes, ancho y alto (`migrations/0009_chat_idempotencia_carga.sql:50-105`). Una ubicación exige la misma latitud, longitud y exactitud, también con `is distinct from` (`migrations/0009_chat_idempotencia_carga.sql:107-165`).
- Si toda la carga coincide, la función devuelve el mensaje existente con `nuevo=false`, sin crear otra secuencia. Si cambia conversación, autor, tipo o cualquier dato de la carga, lanza `23505`; el handler lo traduce a 409 `duplicado` (`server/chat.ts:369-378`). En adjuntos, el endpoint detecta antes un cambio de MIME, bytes, dimensiones o SHA-256 y responde 409 `idempotencia` (`server/chat.ts:599-620`).
- Los envíos bloquean la conversación con `FOR UPDATE`, calculan `ultimo_seq + 1`, insertan el mensaje y actualizan la conversación. Existe `unique (conversacion_id, seq)` (`migrations/0003_chat.sql:23-39`, `migrations/0009_chat_idempotencia_carga.sql:2-165`).
- Conserva el mismo `clientId` al reintentar texto, ubicación o foto. La interfaz reintenta el mensaje local completo y elimina el local cuando llega la confirmación con ese ID (`src/paginas/Chat.tsx:308-321`, `src/paginas/Chat.tsx:561-646`, `src/datos/chat-api.ts:417-451`). No generes uno nuevo por cada intento de red.

El endpoint HTTP de adjuntos crea `chat/{conversacionId}/{uuid}` en el primer envío y reserva la carga antes del PUT. Al repetir el mismo `clientId`, recupera la clave original y compara MIME, bytes, ancho y alto. Si el objeto sigue en R2, compara también el SHA-256 de sus bytes con los recibidos; una diferencia devuelve 409 `idempotencia`. Sólo vuelve a escribir R2 cuando el objeto falta, y usa de nuevo la clave original (`server/chat.ts:528-637`).

La prueba de servicios cubre la carga nueva, la repetición exacta con el mismo `id` y `seq`, y una imagen alternativa con los mismos metadatos que produce 409 `idempotencia` (`tests/servicios-api.mjs:258-274`).

### Lectura y receipts

- `desde` es exclusivo. La API devuelve hasta 200 mensajes ordenados por `seq` ascendente (`server/chat.ts:338-350`, `server/chat.ts:487-509`).
- Leer toma el mismo lock que los envíos. Primero fija `ultimoSeq`, limita el cursor a ese valor y registra entrega de los mensajes devueltos; después vuelve a leerlos para incluir las fechas actualizadas (`migrations/0003_chat.sql:404-425`, `server/chat.ts:487-509`).
- `entregadoHasta` es el último `seq` devuelto o el cursor si la página está vacía. Un cursor futuro se limita a `ultimoSeq` (`server/chat.ts:185-187`, `server/chat.ts:492-509`).
- `POST /acuses` exige `hasta <= ultimoSeq`. Crea o actualiza un receipt por mensaje y receptor, sólo para mensajes ajenos (`migrations/0003_chat.sql:427-479`).
- `entregado_en` y `leido_en` son monotónicos: un acuse de entrega no borra una lectura previa. Los campos agregados del mensaje toman el receipt más temprano (`migrations/0003_chat.sql:452-476`).
- `noLeidos` cuenta mensajes ajenos cuyo `leido_en` agregado sigue nulo (`server/chat.ts:288-313`).
- El GET de mensajes registra entrega aunque la interfaz no marque lectura. El acuse explícito de lectura sólo se envía con la pestaña visible y el usuario a menos de 120 px del fondo (`src/paginas/Chat.tsx:284-306`, `src/paginas/Chat.tsx:536-544`).

### Presencia y tiempo real

- Presencia: 45 segundos en servidor. El cliente la renueva cada 20 segundos (`migrations/0003_chat.sql:481-515`, `migrations/0006_chat_presencia_y_receipts.sql:1-79`, `src/datos/chat-api.ts:4-5`).
- Escritura: 5 segundos en servidor. El cliente la apaga a los 4 segundos y la reactiva como máximo cada 3 (`migrations/0003_chat.sql:517-551`, `src/paginas/Chat.tsx:546-559`).
- No hay WebSocket ni Durable Object de chat. Con la pestaña visible, el hilo consulta cada 4 segundos; tras un error espera 10. La lista consulta cada 5 o 10 si falla. `App.tsx` actualiza el total de no leídos cada 10 (`src/paginas/Chat.tsx:323-378`, `src/paginas/Chat.tsx:947-1007`, `src/App.tsx:92-116`). Mide ese polling en latencia, carga y consumo de PostgreSQL.
- El cliente HTTP de chat aborta a los 30 segundos y conserva `Retry-After` cuando el servidor lo envía (`src/datos/chat-api.ts:1-6`, `src/datos/chat-api.ts:316-370`).

## 7. KYC

### Rutas

| Método y ruta | Cuerpo o consulta | Respuesta principal |
| --- | --- | --- |
| `GET /api/kyc` | Ninguno | `{ estado, solicitudId, intento, enviadoEn, decididoEn, motivoRechazo, consentimientoVersion }`. |
| `POST /api/kyc/consentimiento` | `{ version: "2026-11-26" }` | 201 `{ solicitudId, estado: "no_enviado" }`. |
| `POST /api/kyc/documentos` | JPEG y `?solicitud={uuid}&tipo={tipo}` | 201 `{ documentoId, ancho, alto }`. |
| `POST /api/kyc/envios` | `{ solicitudId }` | 200 `{ estado: "pendiente" }`. |
| `DELETE /api/kyc` | `?solicitud={uuid}` | 200 `{ estado: "no_enviado" }`. |
| `GET /api/kyc/documentos/{documentoId}` | Ninguno | JPEG privado como descarga si la sesión es dueña o admin. |
| `GET /api/kyc/admin/solicitudes` | Ninguno, admin | `{ solicitudes }`. |
| `GET /api/kyc/admin/solicitudes/{id}` | Ninguno, admin | `{ solicitud, documentos }`. |
| `POST /api/kyc/admin/solicitudes/{id}/decision` | `{ decision, motivo?, revisionDocumental }` | 200 `{ estado }`. |

Despachador: `worker.ts:89-100`. Implementación: `server/kyc.ts:152-415`.

Las respuestas públicas de KYC usan camelCase. El listado y detalle administrativos conservan snake_case porque devuelven las columnas de las funciones SQL; el cliente las adapta (`server/kyc.ts:354-379`, `src/datos/kyc.ts:152-198`).

### Documentos

- Tipos: `cedula_frente`, `cedula_reverso` y `selfie`.
- Sólo JPEG, máximo 5 MiB, mínimo 640×480, máximo 12.000 por lado y 12 megapíxeles (`server/kyc.ts:8-11`, `server/kyc.ts:224-231`, `server/archivos.ts:3-11`, `server/archivos.ts:107-116`).
- El servidor normaliza JPEG y quita segmentos APP0-APP15 y COM antes de guardar. El hash SHA-256 se calcula sobre esos bytes normalizados (`server/archivos.ts:211-229`, `server/kyc.ts:224-233`).
- Clave: `kyc/{solicitud}/{intento}/{tipo}/{uuid}.jpg`. La clave no sale en los DTO. `0011` exige UUID canónicos en minúsculas y valida que solicitud, intento y tipo coincidan con la fila bloqueada; `0013` mantiene esa forma al registrar la carga (`server/kyc.ts:232`, `migrations/0004_kyc.sql:91-109`, `migrations/0011_kyc_cargas_outbox.sql:36-71`, `migrations/0011_kyc_cargas_outbox.sql:147-161`, `migrations/0013_cargas_seguras.sql:16-18`).
- Sólo se cargan documentos en una solicitud propia `no_enviado` no cancelada. Enviar exige cédula frontal y selfie; la cédula posterior es opcional (`server/kyc.ts:220-234`, `migrations/0011_kyc_cargas_outbox.sql:123-161`, `migrations/0004_kyc.sql:351-393`).
- Antes de subir, el cliente convierte la imagen a JPEG, exige 640×480 y 12 megapíxeles, reduce el lado mayor a 2.000 px y exporta con calidad 0,9. El servidor vuelve a validar los bytes y sigue siendo la autoridad (`src/datos/kyc.ts:224-250`, `server/kyc.ts:224-231`).

### Consentimiento y privacidad

- La versión aceptada es exactamente `2026-11-26`, tanto en TypeScript como en SQL (`server/kyc.ts:8`, `migrations/0004_kyc.sql:245-247`).
- Se guardan versión, fecha, IP y agente. El esquema actual no guarda una copia ni un hash del texto legal mostrado (`migrations/0004_kyc.sql:57-80`, `migrations/0004_kyc.sql:221-271`, `src/paginas/Kyc.tsx:210-217`).
- La interfaz informa bucket privado, acceso limitado a la cuenta y administración, ausencia de publicación en feed/chat y retención de 30/90 días. También indica la retención de borradores de 24 horas y distingue el borrado de archivos de la solicitud, los hashes y la auditoría que se conservan (`src/paginas/Kyc.tsx:210-217`, `migrations/0004_kyc.sql:608-661`).
- R2 queda detrás de la API. La descarga comprueba dueño o admin y documento no eliminado; no se expone la clave (`migrations/0004_kyc.sql:566-592`).
- Un administrador no puede decidir su propia solicitud. Además, el rol administrativo se comprueba tanto en la sesión como en la base (`migrations/0004_kyc.sql:176-191`, `migrations/0004_kyc.sql:545-547`).

### Versiones documentales y revisión SHA-256

Cada tipo tiene una única versión activa. Al reemplazar un documento, `kyc_registrar_documento` crea una fila nueva, marca la anterior con `eliminado_en` y confirma la carga de la nueva en la misma transacción. Si no existe una reserva válida, la operación falla con `40001` y no deja el documento insertado (`migrations/0011_kyc_cargas_outbox.sql:165-244`, `server/kyc.ts:232-251`). El archivo anterior se borra después del commit; cada borrado abre su propia transacción y sólo marca `r2_eliminado_en` si R2 acepta el borrado (`server/kyc.ts:90-128`, `server/kyc.ts:252-278`).

Al enviar, Postgres calcula una revisión de 64 hexadecimales:

```text
SHA-256 en UTF-8 de:
  id_documento_1:hash_sha256_1:id_documento_2:hash_sha256_2:...
  ordenado por tipo de documento
```

La fórmula exacta usa `string_agg(d.id::text || ':' || d.hash_sha256, ':' order by d.tipo)` y `sha256(convert_to(..., 'UTF8'))` (`migrations/0004_kyc.sql:383-392`).

La decisión administrativa debe incluir esa misma revisión en 64 hexadecimales minúsculas. Si los documentos cambiaron o falta frontal/selfie, devuelve 409 `kyc_cambiada` (`server/kyc.ts:382-415`, `migrations/0004_kyc.sql:533-547`). Un rechazo exige motivo de 3 a 500 caracteres; una aprobación no lo guarda (`migrations/0004_kyc.sql:526-531`, `migrations/0004_kyc.sql:549-561`). La interfaz administrativa toma la revisión del detalle y sólo ofrece decisión para una solicitud pendiente que no sea propia (`src/paginas/AdminKyc.tsx:141-183`). Es un control de concurrencia documental, no una firma digital ni una prueba de autenticidad de la identidad.

`0004` ya exige `revisor_id is not null` cuando el estado es `aprobado` o `rechazado` (`migrations/0004_kyc.sql:73-79`). `0010` cambia la FK de `kyc_solicitudes.revisor_id` a `ON DELETE RESTRICT` para conservar la identidad de quien decidió (`migrations/0010_kyc_revisor_protegido.sql:1-4`). La FK devuelve SQLSTATE `23001` al intentar borrar un revisor referenciado por una decisión.

### Estados

No existe un estado `cancelado`. La cancelación se representa con `cancelado_en` sobre una solicitud `no_enviado` y queda oculta para el usuario (`migrations/0004_kyc.sql:73-79`, `migrations/0004_kyc.sql:193-218`).

| Estado | Acceso y transiciones | Retención de archivos |
| --- | --- | --- |
| `no_enviado` | Permite cargar documentos y enviar. Bloquea otro intento activo. | Borradores a las 24 h desde `creado_en`. |
| `pendiente` | No admite más documentos. Admin aprueba o rechaza; el usuario puede eliminar. | A los 30 d desde `enviado_en` se cancela y se quita acceso. |
| `aprobado` | Marca `verificado=true`. Bloquea otro intento hasta eliminar o expirar. | A los 90 d desde `decidido_en` se cancela y se quita verificación. |
| `rechazado` | `verificado=false`; permite iniciar otro intento. | A los 30 d desde `decidido_en` se eliminan archivos; la solicitud y auditoría permanecen. |

Condiciones de retención: `migrations/0004_kyc.sql:608-661`.

### Eliminación y retención real

`DELETE /api/kyc` no borra las filas de solicitud o auditoría. Marca los documentos como eliminados, cancela la solicitud y, si estaba aprobada, quita `verificado` (`migrations/0004_kyc.sql:396-435`). La retención aplica la misma separación entre archivo, acceso y metadatos.

Por tanto:

- Se eliminan los objetos R2 cuando la limpieza tiene éxito.
- Se bloquea el acceso en cuanto `eliminado_en` deja de ser nulo, aunque R2 falle.
- Se conservan solicitud, versiones de documento, hashes y auditoría. No uses la palabra “eliminar” para prometer borrado completo de esos metadatos.

### Descarga privada

El despachador admite el UUID en `/api/kyc/documentos/{documentoId}`. `descargarDocumentoKyc` toma el último segmento de la ruta, lo valida y llama a `kyc_documento_descarga`; no consulta un parámetro `?documento=` (`worker.ts:97`, `server/kyc.ts:322-348`). El cliente usa esa misma ruta (`src/datos/kyc.ts:200-204`). La respuesta exige sesión, dueño o admin y documento no eliminado. R2 productivo sigue sin estar disponible, así que este contrato no demuestra una descarga operativa en producción (`migrations/0004_kyc.sql:566-592`).

## 8. R2 privado y limpieza reintentable

### Decisiones de acceso

- Fotos de publicaciones: sólo si la publicación está activa (`server/social.ts:632-646`).
- Historias: sólo mientras `expira_en > now()` (`server/social.ts:741-753`).
- Adjuntos de chat: sólo participantes de la conversación (`server/chat.ts:695-711`).
- KYC: dueño o admin y documento no eliminado (`migrations/0004_kyc.sql:566-592`).
- Claves aleatorias: las fotos sociales usan `uso/uuid` y los adjuntos de chat usan `chat/{conversacionId}/{uuid}`; ninguna URL de bucket aparece en los DTO (`server/archivos.ts:68-70`, `server/social.ts:287-297`, `server/chat.ts:271-285`, `server/chat.ts:597`, `migrations/0013_cargas_seguras.sql:20-22`).
- El bucket debe permanecer privado y sin acceso `r2.dev` directo. El Worker es la puerta.

`bucketDe` sólo comprueba que el binding tenga `get`, `put` y `delete`. No comprueba existencia remota, permisos ni conectividad (`server/archivos.ts:54-66`).

### Outbox de archivos

El outbox `ruta.archivos_r2_outbox` usa estados `pendiente`, `procesando` y `borrado`. `0011` amplía el uso `kyc`, valida sus claves y reconoce como referencia activa sólo un documento KYC con `eliminado_en is null` (`migrations/0011_kyc_cargas_outbox.sql:1-71`).

1. Social y chat registran la carga antes del PUT, con disponibilidad a 5 minutos. `conContexto` confirma una transacción preliminar de límite y reserva antes de abrir la principal. Dentro de ésta, ambos llaman a `bloquear_carga_archivo`, que toma la fila pendiente con `FOR UPDATE` antes de escribir en R2 (`migrations/0013_cargas_seguras.sql:32-64`, `server/social.ts:411-425`, `server/social.ts:578`, `server/social.ts:598-605`, `server/chat.ts:409-421`, `server/chat.ts:541-558`, `server/chat.ts:575-621`).
2. KYC llama a `kyc_reservar_carga`, que bloquea la solicitud, comprueba actor, estado, intento, tipo y clave, y deja una carga pendiente. El Worker deja firme la reserva con un commit, abre otra transacción con RLS y toma la solicitud y la outbox con `kyc_bloquear_carga` antes del PUT (`migrations/0011_kyc_cargas_outbox.sql:123-163`, `migrations/0012_kyc_outbox_seguridad.sql:3-54`, `server/kyc.ts:232-246`).
3. Si Postgres confirma la referencia, elimina la reserva de carga. En KYC, `kyc_registrar_documento` inserta el documento y llama a `confirmar_carga_archivo` en la misma transacción; sin reserva devuelve `40001` (`migrations/0011_kyc_cargas_outbox.sql:226-235`). El handler traduce ese conflicto a HTTP 409 (`server/kyc.ts:130-139`).
4. Una carga sin referencia activa se convierte en borrado. Si el PUT falla, si el Worker muere antes de registrar o si falla el registro, la reserva permanece y el cron la recupera. El borrado inmediato tras un fallo es best-effort; la outbox queda como respaldo (`server/kyc.ts:232-273`, `migrations/0002_social.sql:404-459`). Los PUT de social, chat y KYC usan `onlyIf: { etagDoesNotMatch: "*" }` para no sobrescribir una clave existente (`server/archivos.ts:460-467`, `server/chat.ts:542-559`, `server/kyc.ts:242-247`).
5. Un borrado social deja una tumba en la misma transacción. Las tumbas completadas conservan la clave para impedir reutilización (`migrations/0002_social.sql:232-234`, `migrations/0002_social.sql:339-402`).
6. El cron toma hasta 100 historias vencidas y hasta 100 trabajos pendientes por pasada. Usa `SKIP LOCKED` y lease de 10 minutos (`server/social.ts:755-808`, `migrations/0002_social.sql:407-459`).
7. Si falla R2, registra error y programa reintentos de 2, 4, 8, 16, 32 y 64 minutos. A partir del sexto fallo permanece en 64: `least(v_intentos, 6)` impide llegar al tope teórico de una hora. Si el Worker muere, el lease vencido permite recuperar el trabajo (`migrations/0002_social.sql:461-514`).

El borrado inmediato después de borrar una foto es best-effort; la tumba queda como respaldo. El endpoint puede responder 200 aunque R2 aún conserve el objeto, que se limpiará en otra pasada (`server/social.ts:608-630`).

### Limpieza KYC

Cada documento conserva `eliminado_en` y `r2_eliminado_en` (`migrations/0004_kyc.sql:91-112`). Las cargas nuevas usan además la outbox anterior.

- Reemplazo, eliminación del usuario y retención marcan primero `eliminado_en`.
- El Worker intenta borrar R2 y después marca `r2_eliminado_en`; cada documento usa una transacción propia (`server/kyc.ts:90-128`, `server/kyc.ts:417-445`).
- Si falla cualquiera de los dos pasos, la siguiente pasada vuelve a entregar el documento. El commit de Postgres no vuelve atómico el borrado físico en R2 (`migrations/0012_kyc_outbox_seguridad.sql:131-161`).
- El cron corre cada hora en el minuto 17; no hay garantía de borrado físico inmediato (`wrangler.jsonc:46`, `worker.ts:141-145`).
- `kyc_expirados(p_limite)` limita a 100 por defecto, con un máximo aceptado de 500, tanto el backlog ya eliminado como las solicitudes nuevas que vencer (`migrations/0012_kyc_outbox_seguridad.sql:163-228`, `server/kyc.ts:417-445`).

La ventana huérfana de carga KYC quedó cerrada en el código local: toda escritura va precedida por una reserva durable y un fallo posterior deja un trabajo de conciliación. Las migraciones `0011`-`0014` están aplicadas en la rama temporal; falta comprobar el flujo completo en producción.

## 9. Estados y límites implementados

### Límites persistentes

`ruta.consumir_limite` hace un upsert atómico y mantiene una ventana fija hasta su expiración. Cuando vence, reinicia el conteo (`migrations/0001_cuentas.sql:151-182`). El 429 incluye `Retry-After` en segundos.

| Servicio | Acción | Máximo | Ventana |
| --- | --- | --- | --- |
| Auth | Registro por IP | 10 | 15 min |
| Auth | Registro por correo | 5 | 15 min |
| Auth | Ingreso por IP | 20 | 15 min |
| Auth | Ingreso por correo | 10 | 15 min |
| Social | Crear publicación | 10 | 10 min |
| Social | Editar publicación | 10 | 10 min |
| Social | Subir foto | 20 | 10 min |
| Social | Borrar foto | 20 | 10 min |
| Social | Crear historia | 10 | 1 h |
| Social | Poner favorito | 60 | 1 min |
| Social | Quitar favorito | 60 | 1 min |
| Chat | Crear conversación | 20 | 1 h |
| Chat | Leer mensajes | 60 | 1 min |
| Chat | Enviar texto o ubicación | 20 | 1 min |
| Chat | Enviar foto | 5 | 10 min |
| Chat | Acusar recibido/leído | 60 | 1 min |
| Chat | Presencia | 30 | 1 min |
| Chat | Escritura | 30 | 1 min |
| KYC | Consentimiento | 10 | 1 h |
| KYC | Carga de documentos | 12 | 10 min |
| KYC | Envío | 10 | 1 h |
| KYC | Eliminación | 10 | 1 h |
| KYC | Decisión admin | 60 | 1 min |

Fuentes: `server/auth.ts:67-86`, `server/social.ts:15-23`, `server/chat.ts:15-24`, `server/kyc.ts:8-11`, `server/kyc.ts:184-415`.

Los límites por IP de auth agrupan a quienes no tienen IP como `sin-ip`. Las cuotas de chat y social se comparten entre todos los recursos de una cuenta, no por conversación o publicación. Cada acción social tiene su propia clave; crear y editar no comparten conteo, tampoco subir y borrar foto ni poner y quitar favorito (`server/social.ts:387-393`, `server/social.ts:526`, `server/social.ts:560`, `server/social.ts:598`, `server/social.ts:623`, `server/social.ts:665`, `server/social.ts:674`, `server/social.ts:729`).

### Topes de tamaño y cardinalidad

| Concepto | Tope |
| --- | --- |
| JSON | 16 KiB. |
| Foto social o chat | 5 MiB, 12.000 por lado, 40 megapíxeles. |
| JPEG KYC | 5 MiB, 640×480 mínimo, 12.000 por lado, 12 megapíxeles. |
| Fotos por publicación | 12. |
| Feed | 60 publicaciones y 40 historias. |
| Conversaciones | 100. |
| Mensajes por página | 200. |
| Texto de chat | 1.000 caracteres. |
| Limpieza social por pasada | 100 historias y 100 archivos del outbox. |
| KYC en limpieza | 100 por llamada; máximo configurable 500. |

Fuentes: `server/http.ts:26-58`, `server/archivos.ts:3-6`, `server/social.ts:15-23`, `server/chat.ts:15-24`, `server/kyc.ts:8-11`, `migrations/0002_social.sql:519-550`, `migrations/0012_kyc_outbox_seguridad.sql:163-228`.

No hay límite de peticiones para feeds, detalles, imágenes públicas, estado KYC o listados administrativos. No hay paginación de publicaciones, favoritos, historias ni conversaciones; sus topes son 60 publicaciones en feed o favoritos, 40 historias y 100 conversaciones. El chat sí usa cursor.

### Otros relojes

- Sesión: 12 h (`server/sesion.ts:3-17`).
- Historia: 12 h (`migrations/0002_social.sql:68-83`).
- Presencia: 45 s; latido cliente 20 s (`migrations/0003_chat.sql:481-515`, `src/datos/chat-api.ts:4-5`).
- Escritura: 5 s; cliente apaga a los 4 s (`migrations/0003_chat.sql:517-551`, `src/paginas/Chat.tsx:546-559`).
- Reserva de carga R2: 5 min (`migrations/0013_cargas_seguras.sql:32-38`).
- Lease de conciliación: 10 min (`migrations/0002_social.sql:446-455`).

## 10. Pendientes para producción

### Bloqueos y correcciones necesarias

1. **R2 productivo bloqueado.** Cloudflare responde `10042` con el mensaje "Please enable R2 through the Cloudflare Dashboard" tanto al listar buckets como al crearlos; no es un permiso de token y no se puede resolver desde aquí. El bucket `car-market-archivos` no existe, así que el despliegue del 2026-12-02 se hizo sin el binding `ARCHIVOS` (`wrangler.produccion-sin-r2.jsonc`). Con esa ausencia la aplicación responde 503 `archivos_no_configurados` en cada carga o descarga de foto, historia, adjunto y documento KYC; el resto de la API funciona (`server/archivos.ts:54-66`, `worker.ts:121-135`). No des por operativas las cargas ni las descargas de archivos. Cuando el dueño habilite R2 y cree el bucket, hay que desplegar con `wrangler.jsonc`, que sí declara el binding, y borrar `wrangler.produccion-sin-r2.jsonc`.
2. **Migraciones aplicadas en producción.** El 2026-12-02 se aplicaron `0002` a `0014` en la base productiva con `RUTA_NEON_FILE=/home/prodz/.config/ruta/neon.json npm run db:migrate`, por conexión directa y con registro por nombre (`scripts/db-migrar.mjs:4-61`). La verificación de sólo lectura confirma las catorce entradas del ledger `ruta.migraciones`, diecinueve tablas del esquema `ruta`, cuarenta y cinco funciones y un rol `ruta_app` con `rolsuper` falso, `rolbypassrls` falso y `rolcanlogin` verdadero. El registro por nombre no detecta un archivo ya aplicado que después cambie.
3. **KYC sigue en piloto.** No lo anuncies como operativo: la revisión manual y la descarga privada funcionan, pero el almacenamiento de los documentos depende de R2, que sigue bloqueado. La interfaz pide imágenes de prueba y el acceso productivo depende de validar el flujo manual con administración, incluida la descarga privada (`src/paginas/Kyc.tsx:184`, `src/paginas/AdminKyc.tsx:182-190`, `server/kyc.ts:322-348`, `server/kyc.ts:350-415`).
4. **Privacidad y consentimiento.** Revisa el texto legal y conserva evidencia versionada del texto aceptado. La interfaz ya distingue archivos de metadatos e incluye la retención de borradores. Define retención de solicitudes, hashes, auditoría, respaldos y demás metadatos; hoy no hay una política de borrado completo (`migrations/0004_kyc.sql:57-164`, `migrations/0004_kyc.sql:608-661`, `src/paginas/Kyc.tsx:210-217`).
5. **Ventana residual entre PUT y commit.** Si el Worker muere después del PUT y antes de confirmar el mensaje, la conciliación elimina el objeto. En el primer envío la clave es nueva; al repetir, el endpoint recupera la clave original y la reutiliza. El cliente conserva el mismo `clientId`, así que no se pierde un mensaje ya confirmado (`server/chat.ts:528-637`, `migrations/0002_social.sql:404-459`).
6. **Beacon de Web Analytics bloqueado por la CSP.** Cloudflare inyecta su script de analítica en `cars.blink.com.ve` y la política `script-src 'self'` lo rechaza, así que cada visita deja un error de consola y la analítica no llega a ejecutarse. El token de Wrangler no alcanza para leer ni cambiar los ajustes de zona, y afinar la CSP de un sitio que recibe documentos de identidad es una decisión del dueño: o se permite `https://static.cloudflareinsights.com` y `https://cloudflareinsights.com` en la política, o se desactiva Web Analytics para el host (`worker.ts:121-135`).

### Comprobaciones de despliegue

Hecho el 2026-12-02: el rol `ruta_app` de producción no tiene `rolsuper` ni `rolbypassrls` y puede ingresar; el Durable Object `Clave` y su migración `v1` están desplegados, porque el registro y el ingreso publicados funcionan (`wrangler.jsonc:47-52`, `server/clave.ts:2-9`); el Origin ajeno se rechaza con 403 y la cookie de producción sale `HttpOnly`, `SameSite=Lax`, `Path=/` y `Secure`.

Pendiente: verificar que Hyperdrive productivo use SSL y apunte a la base prevista desde el Worker en vivo, más el rol con el que conecta; observar el cron y su ejecución real, tanto `limpiarKyc` como `limpiarArchivosSociales` (`worker.ts:141-145`); repetir la prueba de extremo a extremo en producción, con Origin, cookie `__Host`, RLS entre dos usuarios, secuencia e idempotencia de chat, receipts, decisión KYC y reintento de limpieza, porque la descarga privada depende de R2; y confirmar que no exista acceso público directo al bucket ni URLs `r2.dev` fuera del Worker, tarea que queda sin objeto mientras el bucket no existe.

### Endurecimiento operativo

- La limpieza KYC ya tiene lote y registra fallos en consola, pero no conserva un historial durable de cada fallo ni expone una alerta; necesita monitoreo (`migrations/0012_kyc_outbox_seguridad.sql:163-228`, `server/kyc.ts:417-445`).
- `observability` tiene muestreo de cabecera 1. Ajusta costo, privacidad y retención de observabilidad antes de producción (`wrangler.jsonc:53-56`).
- No hay verificación de correo, recuperación de clave, MFA administrativa, revocación de todas las sesiones ni endpoint para crear administradores. Define un procedimiento seguro de bootstrap y soporte.
- No hay reportes, bloqueos ni moderación social. El cierre y el reporte de `Detalle.tsx` siguen como demostración de interfaz, no como servicios backend (`src/paginas/Detalle.tsx:125-130`, `src/paginas/Detalle.tsx:270-285`). Define abuso y apelaciones antes de ofrecer esas acciones.
- Las filas vencidas de sesiones, límites, presencia, escritura y receipts no tienen una purga global. Las tumbas completadas del outbox conservan la clave sin una purga equivalente. Las funciones de presencia/escritura limpian sólo la conversación que tocan (`migrations/0003_chat.sql:47-59`, `migrations/0003_chat.sql:497-507`, `migrations/0003_chat.sql:533-543`, `migrations/0002_social.sql:232-254`).
- El feed no pagina y el parámetro `ciudad` filtra ubicación de publicación. Corrige o documenta esa semántica en la interfaz (`server/social.ts:463-466`).
- Añade índices, métricas y pruebas de carga para PostgreSQL y los 200 mensajes por página. Mide el polling del hilo, la lista y el total de no leídos bajo uso real (`src/paginas/Chat.tsx:323-378`, `src/paginas/Chat.tsx:947-1007`, `src/App.tsx:92-116`).

## 11. Alcance de esta revisión

- Contrasté los contratos con `worker.ts`, `server/`, las migraciones `0001` a `0014`, `scripts/db-migrar.mjs`, los clientes de `src/datos/` y las pantallas citadas.
- En la rama Neon temporal `br-small-cake-be04aeih` (creada el 2026-11-30, aislada de producción), quedaron aplicadas las migraciones `0002`-`0014`. Verifiqué que `ruta_app` puede ingresar y no tiene `rolsuper` ni `rolbypassrls`. La rama anterior `br-twilight-base-be09u2l4` expiró y Neon la eliminó, lo que dejó el Worker local sin autenticación contra la base.
- `npm run test:kyc-db` pasó: permisos, reserva durable, versiones, revisión, autoaprobación, borrado, retención, auditoría y conciliación de una carga huérfana.
- `npm run test:social-chat-db` pasó con `57 PASS, 0 FAIL, 0 BLOCKED`: RLS social/chat, publicaciones, fotos, favoritos, conversaciones, mensajes, secuencia, adjuntos, ubicaciones, receipts, presencia, escritura, límites y borrado. También comprueba que `ruta_app` no ejecuta `registrar_borrado_archivo` (`tests/social-chat-db.mjs:465-513`).
- `RUTA_ENTORNO=local npm run test:servicios` pasó contra el Worker local reiniciado con esa rama: feed, fotos, favoritos, chat, receipts, presencia, idempotencia de adjuntos y KYC privado. `npm run test:auth` también pasó con una cuenta sintética.
- En esta ronda pasaron `npm run typecheck`, `npm test` con 62 pruebas, `npm run build` y `npm audit --omit=dev --audit-level=high` con 0 vulnerabilidades.
- El arnés HTTP vuelve a activar `eventos_sin_cambios` y `kyc_auditoria_sin_cambios` después de su limpieza. Una corrida ya no deja desprotegidas las tablas append-only (`tests/servicios-api.mjs:446-447`).
- Las pruebas DB y HTTP exigen configuración Neon privada en `0600`, rama autorizada y `sslmode=verify-full` (`tests/social-chat-db.mjs:6-30`, `tests/kyc-db.mjs:6-27`). El gate de navegador añade un preflight fail-closed: exige `RUTA_ENTORNO=local`, valida la rama, los permisos y que el pooler local corresponda al endpoint directo antes de crear contextos (`tests/navegador.mjs:185-207`).
- `npm run test:browser` se ejecutó el 2026-12-02 con 80 gates, cero fallos, cinco bloqueos documentados y trece revisiones Axe pendientes de revisión visual. Por eso el arnés lo marca INCOMPLETO y no PASS: no conviertes las revisiones manuales en cumplimiento. Cubre Playwright, axe WCAG 2.1 A/AA/21AA, responsive, teclado, movimiento reducido, colores forzados, sin conexión, chat, KYC sintético y capturas (`tests/navegador.mjs:1167-1200`, `tests/navegador.mjs:1218-1346`, `tests/navegador.mjs:1347-1454`, `tests/navegador.mjs:1522-1628`).
- En esa ronda se corrigieron dos defectos reales. El KYC se desbordaba al 200 % de texto porque los hijos flexibles conservaban su ancho mínimo intrínseco; ahora `flex-wrap`, `min-width: 0` y `overflow-wrap: anywhere` dejan que el bloque baje de línea (`src/estilos/kyc.css:17`, `src/estilos/kyc.css:102`, `src/estilos/kyc.css:131`, `src/estilos/kyc.css:150`, `src/estilos/kyc.css:201`). Y el hilo de chat robaba el foco al montar, incluso al recargar la URL, lo que desplazaba el punto de partida de la navegación secuencial y rompía el enlace de salto; ahora el encabezado sólo recibe el foco cuando la conversación se abre desde la lista en la sesión actual (`src/paginas/Chat.tsx:392`, `src/paginas/Chat.tsx:895`, `src/paginas/Chat.tsx:1066`).
- El arnés también tenía tres defectos propios: el gate sin conexión recargaba la página del perfil, donde no existe la barra de búsqueda que exige; la lectura de la caché declaraba una variable que sombreaba el global `caches`; y el eco en consola del 403 administrativo ya verificado se contaba como error. Se corrigieron sin tocar el producto (`tests/navegador.mjs:456`, `tests/navegador.mjs:487`, `tests/navegador.mjs:1657`, `tests/navegador.mjs:1662`).
- El 2026-12-02 se aplicaron `0002` a `0014` en la base productiva, se publicó la versión `6e4d9307-4cf6-480d-b32f-b95cb6c3dfdc` sin el binding de R2 y se comprobó en vivo: `/cars/` y `/api/social/feed` responden 200, `/api/kyc` y `/api/chat/conversaciones` responden 401 con el mensaje de sesión, y `RUTA_ENTORNO=produccion RUTA_URL=https://cars.blink.com.ve npm run test:auth` pasó el registro, el ingreso, la salida y el rechazo de Origin. En el navegador el feed muestra las cuatro historias de demostración, el buscador funciona y el perfil sin sesión saluda al visitante.
- El commit `eac706d` toca sólo `ruta/`. Los archivos ajenos de la raíz del repositorio (`index.html`, `src/lib/contenido.ts`, `.capturas-antes/`, `.cubo/`, `.qoder/`, `docs/estilo/`) siguen sin tocarse.

Producción tiene las migraciones aplicadas y la aplicación publicada; contra ese backend funcionan el feed, el registro, el ingreso y la sesión. Quedan sin operación real las cargas de archivos (fotos, historias, adjuntos y documentos KYC) y la revisión manual del KYC con documentos, porque R2 sigue bloqueado por `10042`.
