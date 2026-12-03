# Manual de marca de Car Market

Documento maestro. Reúne la identidad, la estética y las reglas de interfaz del marketplace. Cuando algo cambie en el producto, se actualiza aquí primero y después se ajusta el código.

Car Market es un marketplace de carros usados y nuevos, independiente, powered by Blink. Se sirve bajo `/cars/` y comparte dominio con Blink, pero no comparte catálogo, cuentas ni lenguaje visual.

## 1. Esencia

| Campo | Valor |
| --- | --- |
| Nombre | Car Market |
| Descriptor | Marketplace de carros |
| Firma | Powered by Blink |
| Promesa | Publicar y encontrar carros cerca, sin intermediarios que cobren por la conversación |
| Tono | Directo, tranquilo, sin euforia de concesionario |
| Público | Compradores y vendedores particulares y concesionarios pequeños en Venezuela |

La marca no promete inspección, garantía ni custodia del vehículo. La interfaz lo dice de frente donde puede haber confusión (detalle, chat, pie de publicación).

## 2. Nombre y voz

El nombre se escribe `Car Market` en prosa y `car market` dentro del lockup, en minúsculas, tal como está dibujado. No se traduce ni se abrevia como CM.

Reglas de voz:

- Tuteo. Nunca voseo.
- Frases cortas en acciones, frases completas en avisos. Nada de mayúsculas sostenidas.
- Los botones dicen lo que hacen: `Chatear con Ana`, `Guardar y dar me gusta`, `Proponer un cierre`.
- Los errores explican qué pasó y qué puede hacer la persona. No culpan al usuario ni usan códigos internos.
- Nada de "demostración" como etiqueta decorativa. Si un carro es de ejemplo, se dice con una frase completa y se bloquea el chat.
- Los números de precio, kilometraje y fecha usan el formato venezolano que aplican `formatearPrecio`, `formatearKilometraje` y `formatearFechaRelativa`.

## 3. Logotipo e isotipo

El isotipo es una bolsa con la silueta lateral de un carro adentro. El lockup suma la palabra `car market` en Samsung Sharp Sans Bold, convertida a contornos.

| Versión | Archivo | Uso |
| --- | --- | --- |
| Lockup claro | `public/logo-claro.svg` | Interfaz en tema claro |
| Lockup oscuro | `public/logo-oscuro.svg` | Interfaz en tema oscuro |
| Isotipo claro / oscuro | `public/car-market/isotipo-{claro,oscuro}.svg` | Espacios cuadrados, sellos |
| App icon | `public/car-market/app-icon-{claro,oscuro}.svg` | Instalación, stores |
| Favicon adaptable | `public/car-market/favicon-adaptable.svg` | Pestaña del navegador |

`src/componentes/Marca.tsx` decide qué versión mostrar según el tema y enlaza al inicio. La marca aparece en la barra lateral en escritorio y en la cabecera compacta en móvil, incluido el catálogo (`barra-superior--catalogo`).

Reglas:

- No se redibuja, recolorea, inclina, recorta ni se le agrega sombra o degradado.
- El área libre alrededor del lockup es al menos el alto de la bolsa.
- Sobre foto se usa la versión clara con velo suficiente para mantener contraste.
- El isotipo no se separa del lockup en la cabecera principal. En contextos cuadrados se usa solo, sin texto adicional.
- El paquete de marca y sus medidas viven en `public/car-market/manifiesto.json`. Los SVG son la fuente; los PNG son derivados.

El favicon, el manifiesto y el componente de marca están versionados con `?v=` en HTML, manifiesto, componente y service worker. Al tocar un asset se suben las versiones y se renombra la caché.

## 4. Color

La base es negro, hueso y gris. El color no decora: marca acción, estado y jerarquía. Todos los valores salen de `src/estilos/tokens.css`.

| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `--fondo` / `--superficie` | `#FFFEFB` | `#000000` / `#111110` | Fondo de página y tarjetas |
| `--superficie-alterna` | `#F1F0EC` | `#1C1B19` | Bloques secundarios, fichas |
| `--texto` | `#000000` | `#FFFEFB` | Texto principal |
| `--texto-secundario` | `#424242` | `#C9C7C1` | Apoyo, metadatos |
| `--texto-terciario` | `#6B6862` | `#A6A39C` | Placeholder, marcas de tiempo |
| `--borde` / `--borde-suave` | `#C9C7C1` / `#E0DED9` | `#424242` / `#2B2A28` | Bordes y separadores |
| `--accion` | negro | hueso | Botón primario |
| `--verificado` | `#276749` | `#7FD6A9` | Insignia de identidad verificada |
| `--peligro` | `#B42318` | `#FF9B92` | Errores, acciones destructivas |
| `--foco` | negro | hueso | Anillo de foco |

Reglas:

- El negro y el hueso son los únicos colores de marca. Verde y rojo son estados, no identidad.
- No se usan colores fuera de los tokens. Si hace falta uno nuevo, se agrega al token y se documenta aquí.
- La variante `boton--enfasis` reproduce el degradado del botón de referencia de Cloudflare y se define con `--accion-enfasis-*`. No se usa en acciones destructivas.
- El contraste mínimo es 4.5:1 para texto y 3:1 para elementos gráficos y bordes de foco.

## 5. Tipografía

| Rol | Fuente | Peso | Dónde |
| --- | --- | --- | --- |
| Marca | Samsung Sharp Sans | 700 | Lockup dibujado; no se compone en vivo |
| Interfaz | Inter | 400, 500, 700 | Todo el producto |

Inter se sirve desde `/cars/fonts/` en OTF y WOFF2, con `font-display: swap`. La utilidad de marca existe como respaldo, pero el lockup aprobado no depende de que la fuente esté instalada.

Reglas:

- Sin `letter-spacing` personalizado. El espaciado es el estándar que trae cada fuente. Si una pieza parece apretada, se corrige el tamaño o el peso, no el tracking.
- Jerarquía por tamaño y peso, no por color. Un título no se vuelve gris para verse secundario.
- Texto corrido entre 15 y 17 px con interlineado 1.5. Metadatos no bajan de 12 px.
- Nada de mayúsculas sostenidas en cuerpos de texto. Las etiquetas cortas en versalitas se reservan para insignias.
- Cifras y precios alineados a la izquierda dentro de su bloque, nunca justificados.

## 6. Retícula, espacio y forma

Los tokens de espacio van de `--espacio-1` (4 px) a `--espacio-24` (96 px). Los radios son `--radio-xs` 8 px, `--radio-sm` 12 px, `--radio-md` 20 px, `--radio-lg` 28 px y `--radio-pill` para píldoras.

- Escala de espacio en pasos de 4 px. No se inventan valores intermedios.
- Tarjetas con `--radio-md` y borde de 1 px. La sombra `--sombra-1` es sutil; las tarjetas no flotan.
- El feed ocupa todo el ancho disponible de la columna de contenido, sin max-width propio (`feed-vehiculos`, `src/estilos/ruta.css:897`).
- El buscador sí tiene límite: `max-width: 42rem` (`src/estilos/ruta.css:761`). No compite en ancho con el feed.
- Objetivo táctil mínimo de 48 px (`--objetivo-tactil`). Los iconos sueltos llevan área de 44 px o más.
- En móvil, la barra superior se reduce a la marca compacta y las acciones. El contenido nunca queda debajo de la barra ni del área segura.

## 7. Movimiento

| Token | Valor | Uso |
| --- | --- | --- |
| `--duracion-rapida` | 120 ms | Hover, color, borde |
| `--duracion-base` | 200 ms | Aparición de controles |
| `--duracion-lenta` | 300 ms | Paneles |
| `--duracion-entrada` | 500 ms | Entrada de páginas |
| `--curva` | `cubic-bezier(0.22, 0.25, 0, 1)` | Todas las transiciones |

El movimiento confirma una acción o explica un cambio de estado. No hay animaciones de adorno en el feed ni bucles infinitos fuera del visor de actualizaciones.

`prefers-reduced-motion` apaga transiciones y entradas. La única excepción es la barra de 30 s del visor de actualizaciones, que conserva su duración porque es información, no decoración (`src/estilos/ruta.css:4131`).

## 8. Componentes

Los componentes viven en `src/componentes/` y las clases en `src/estilos/ruta.css`, `chat.css` y `kyc.css`.

- **Botones.** `boton--primario` para la acción principal, `boton--secundario` para apoyo, `boton--terciario` para enlaces de acción, `boton--icono-texto` para icono con texto oculto accesible, `boton-icono` para icono suelto con `aria-label`.
- **Insignias.** `etiqueta` para origen o condición; `verificado` para identidad confirmada. La insignia verificada va rellena en color de estado y el check se dibuja con el color de la superficie (`src/estilos/ruta.css:404`).
- **Campos.** Etiqueta visible siempre. El placeholder es ejemplo, no etiqueta. El error se muestra debajo del campo, con `role="alert"`.
- **Diálogos.** `Dialogo` usa portal, atrapa el foco, cierra con Escape y devuelve el foco al salir (`src/componentes/Dialogo.tsx`). Variantes `centro`, `hoja` y `zoom`.
- **Fotos.** `CarruselFotos` conserva relación de aspecto y no recorta la silueta del carro. Las miniaturas usan `sizes` explícito.
- **Estados vacíos.** Icono, título y una frase que dice qué hacer. Nunca un vacío mudo.

## 9. Publicaciones en el feed

Cada publicación es una tarjeta vertical a todo el ancho:

1. Fotografías en carrusel, sin píldoras encima ni corazón flotante.
2. Título del carro: `Marca Modelo Año`.
3. Nombre de usuario del vendedor con `@`, y la insignia verificada si aplica.
4. Precio, con el anterior tachado cuando exista.
5. Datos breves: año, kilometraje, transmisión, combustible.
6. Ubicación.
7. Descripción.
8. Corazón a la derecha del título, alineado con la fila del nombre de usuario. Es la única acción de guardado en la tarjeta.

El feed no tiene encabezado de "Publicaciones" ni selector de orden. El buscador es independiente de las publicaciones: filtra el catálogo, no reordena el feed social.

Los carros de ejemplo se marcan con la etiqueta de origen correspondiente. No se presentan como inventario real y su botón de chat queda bloqueado con un aviso.

## 10. Actualizaciones

Las historias se llaman actualizaciones. Caducan a las 12 horas y se muestran en una fila horizontal sobre el feed.

Al abrir una actualización:

- La foto ocupa la pantalla completa, con `object-fit: contain` y fondo negro.
- Arriba, una barra de progreso tarda 30 s en llenarse. Debajo, el avatar, el nombre y el `@usuario`, con la insignia verificada.
- No hay flechas. Se avanza o retrocede tocando las mitades izquierda y derecha de la pantalla, o con las flechas del teclado.
- Abajo, los datos del carro y los botones `Enviar mensaje` y `Enviar oferta` cuando la publicación es real. Si es un ejemplo, un aviso dice que no está a la venta y no tiene chat.
- La barra se reinicia al cambiar de actualización. Al terminar la última, el visor se cierra.

## 11. Cuentas y nombres de usuario

Cada cuenta tiene un nombre de usuario público con `@`, visible en publicaciones, perfil y conversaciones.

| Regla | Valor |
| --- | --- |
| Longitud | 3 a 30 caracteres |
| Caracteres | `a-z`, `0-9`, `.`, `_` |
| Acentos y ñ | No se permiten; se normaliza a minúsculas |
| Inicio y fin | Letra o número |
| Contenido | Al menos una letra; no puede ser solo números |
| Unicidad | Índice único en la base; el servidor responde 409 si ya existe |

La validación existe en el formulario, en el servidor y en la base. El formulario muestra el prefijo `@` y una ayuda corta. El nombre se guarda normalizado y nunca se muestra con mayúsculas.

## 12. Iconografía

Los iconos son SVG propios en `src/componentes/Icono.tsx`, trazo de 2 px, extremos redondeados y retícula de 24 px. No se usan emojis como iconos ni se mezclan familias.

- El icono acompaña una etiqueta cuando la acción no es obvia. Si va solo, lleva `aria-label`.
- El corazón se rellena al guardar. El verificador se rellena siempre.
- Los iconos de estado (escudo, bandera, candado) no se usan como decoración.

## 13. Instalación y PWA

- `index.html` apunta el favicon a `car-market/favicon-adaptable.svg`, que sigue el tema del sistema.
- `public/manifest.webmanifest` declara los PNG claros de 192 y 512 con propósito `any`. No hay `maskable` hasta validar una zona segura.
- `public/sw.js` cachea manifiesto, favicon, logos, iconos instalables y recursos de la app. Al cambiar assets se sube la versión y se renombra la caché.
- El tema elegido dentro de la app no cambia el icono instalado ni el favicon.

El detalle operativo de PWA y publicación está en `docs/identidad-y-pwa.md`. La seguridad, los bindings y los servicios están en `docs/servicios-y-seguridad.md`.

## 14. Accesibilidad

- Contraste mínimo 4.5:1 en texto y 3:1 en gráficos.
- Foco visible en todo elemento interactivo, con anillo de 3 px.
- Navegación por teclado en carruseles, diálogos y visor de actualizaciones.
- Texto al 200 % sin pérdida de contenido ni solapamientos.
- Estados anunciados con `role="status"` o `role="alert"` según corresponda.
- `prefers-reduced-motion` respetado, salvo la barra de tiempo del visor.
- `forced-colors` conserva bordes y foco.

## 15. Usos incorrectos

- No cambiar el negro por un color "más amable" ni el hueso por blanco puro.
- No agregar degradados fuera de `boton--enfasis`.
- No usar la tipografía de marca para cuerpos de texto.
- No aplicar tracking manual, sombras de texto ni contornos al lockup.
- No presentar fotos de ejemplo como carros en venta.
- No llenar el feed de píldoras sobre la imagen ni de controles flotantes.
- No inventar copys con signos de admiración ni promesas de financiamiento.
- No tocar el favicon, el cubo descartado ni el lockup sin pedido expreso del dueño.

## 16. Archivos de referencia

| Qué | Dónde |
| --- | --- |
| Tokens de color, espacio, movimiento | `src/estilos/tokens.css` |
| Estilos base y componentes | `src/estilos/ruta.css` |
| Chat | `src/estilos/chat.css` |
| KYC | `src/estilos/kyc.css` |
| Marca | `src/componentes/Marca.tsx` |
| Iconos | `src/componentes/Icono.tsx` |
| Assets de marca | `public/car-market/` |
| Manifiesto de marca | `public/car-market/manifiesto.json` |
| PWA y publicación | `docs/identidad-y-pwa.md` |
| Servicios y seguridad | `docs/servicios-y-seguridad.md` |
| Historial de cambios | `CHANGELOG.md` |

Este manual se edita junto con el código. Un cambio de color, tipografía, espaciado o comportamiento visual que no esté aquí se considera incompleto.
