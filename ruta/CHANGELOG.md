# Changelog

## 2026-12-03

### Nombres de usuario

- El registro pide un nombre de usuario público con `@`. Se aceptan letras sin acentos, números, puntos y guiones bajos, entre 3 y 30 caracteres, con al menos una letra y sin empezar ni terminar en signo. La migración `0015_usuario_publico.sql` lo hace obligatorio, único y validado en la base.
- El servidor diferencia el correo repetido del usuario repetido y responde 409 con el campo correcto. El perfil, las tarjetas, el detalle y las conversaciones muestran `@usuario`.

### Feed y actualizaciones

- El feed es una columna a todo el ancho, sin encabezado de publicaciones ni selector de orden. Cada tarjeta muestra título, `@usuario`, precio, datos, ubicación y descripción; el corazón queda en la fila del título.
- El buscador se limita a 42 rem y usa el texto `Buscar...`. Filtra el catálogo sin alterar el orden del feed.
- Las historias pasan a llamarse actualizaciones, caducan a las 12 h y se abren a pantalla completa con barra de 30 s, zonas de toque en lugar de flechas y acciones para mensaje y oferta. Los ejemplos avisan que no están a la venta.
- El pie queda en copyright y `Powered by Blink`.

### Sistema visual y documentación

- Se eliminaron los espaciados de letra personalizados; toda la interfaz usa el espaciado estándar de sus fuentes.
- El verificador va relleno y el check usa el color de la superficie.
- `docs/manual-de-marca.md` reúne identidad, color, tipografía, retícula, movimiento, componentes, feed, actualizaciones, cuentas, iconografía, PWA y accesibilidad. `docs/identidad-y-pwa.md` queda enfocado en instalación y publicación.

## 2026-12-02

### Identidad y aplicación

- Se incorporó el logo de Car Market en la navegación de escritorio y en la cabecera móvil, con variantes para los temas claro y oscuro.
- El favicon, el icono de Apple, los iconos instalables y la imagen de Open Graph usan el isotipo aprobado. El service worker guarda los nuevos recursos para uso sin conexión.
- La identidad conserva la bolsa de referencia y usa la silueta lateral seleccionada para el carro. El nombre en Samsung Sharp Sans Bold está convertido a contornos. Una versión anterior con el carro de frente fue reemplazada durante el diseño.
- Se prepararon versiones SVG y PNG claras y oscuras del isotipo, el logo completo, los iconos de aplicación y los favicons. El inventario y las verificaciones están en `public/car-market/manifiesto.json`.

### Sistema visual

- Se añadieron los tokens `--accion-enfasis-*` y la variante `boton--enfasis`, inspirados en el degradado y los estados de un botón de Cloudflare.

### Documentación y límites

- `docs/identidad-y-pwa.md` describe los archivos de marca, la caché, el botón y la publicación.
- La configuración de producción sin R2 no permite cargas ni descargas de fotos, historias, adjuntos o documentos KYC. El estado de los servicios se detalla en `docs/servicios-y-seguridad.md`.
