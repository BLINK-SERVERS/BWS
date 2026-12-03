# PWA y publicación de Car Market

La identidad, el color, la tipografía, los componentes y las reglas de interfaz están en `docs/manual-de-marca.md`. Este documento solo cubre la instalación, el almacenamiento en caché y la publicación.

## Favicon y aplicación instalada

- `index.html` usa `car-market/favicon-adaptable.svg`, que sigue el tema del sistema del navegador. El icono de Apple y la imagen de Open Graph usan el PNG claro de 192 y 512 píxeles, respectivamente.
- `public/manifest.webmanifest` usa los PNG claros de 192 y 512 píxeles. Ambos tienen propósito `any`; no se declaran como `maskable` porque no se ha validado una zona segura específica para ese recorte.
- `public/sw.js` guarda en caché el manifiesto, el favicon, los dos logos y los iconos instalables, además de los recursos de la aplicación. Las URL de marca incluyen una versión para evitar reutilizar iconos anteriores. Al cambiar estos recursos, actualiza las versiones en el HTML, el manifiesto, el componente y la lista del service worker, y aumenta el nombre de su caché.
- El tema elegido dentro de la aplicación no cambia el icono instalado ni el favicon: estos dependen del manifiesto y del navegador, respectivamente.

## Construcción y publicación

Desde `ruta/`, ejecuta `npm run typecheck`, `npm test` y `npm run build`. Para comprobar la marca y el funcionamiento sin conexión en Chromium, inicia `npm run preview -- --host 127.0.0.1 --port 4177 --strictPort` y ejecuta `npm run test:marca` en otra terminal. La prueba solo acepta un servidor local y simula la API; `CHROMIUM_PATH` permite indicar otro ejecutable.

El comando `npm run deploy:sin-r2` construye y publica con `wrangler.produccion-sin-r2.jsonc`; consulta `docs/servicios-y-seguridad.md` antes de cambiar los bindings de producción.

R2 sigue pendiente de habilitación en Cloudflare según la última comprobación documentada. Sin el binding `ARCHIVOS`, las cargas y descargas de fotos, historias, adjuntos y documentos KYC responden con `archivos_no_configurados`. La identidad y la PWA no resuelven esa limitación.
