# Sprout Social para n8n

Nodo para usar la API pública de Sprout Social en una instancia autohospedada de n8n. Incluye metadatos de cuentas y perfiles, analítica, Listening, mensajes de la bandeja de entrada, casos, borradores y carga de archivos multimedia. [Consulta las operaciones, los parámetros y sus límites](docs/api-coverage.md).

## Compilar

Usa Node.js 24 para compilar y probar el proyecto. Ejecuta los siguientes comandos desde este directorio. `npm test` compila el nodo y ejecuta las pruebas. `npm pack` deja el archivo `.tgz` local junto a `package.json`.

```bash
npm ci
npm test
npm pack
```

## Instalar en n8n autohospedado

### Paquete de la release

Descarga el `.tgz` de la release de GitHub. Como usuario que ejecuta n8n, instala el paquete en el directorio de nodos de la instancia. Si n8n está en Docker, copia el archivo al contenedor y ejecuta estos comandos allí. Ajusta la ruta al archivo antes de ejecutarlos. [Descargar la última release](https://github.com/borborborja/n8n-sproutsocial/releases/latest)

```bash
mkdir -p "$HOME/.n8n/nodes"
cd "$HOME/.n8n/nodes"
npm install --ignore-scripts --legacy-peer-deps /ruta/al/n8n-nodes-sprout-social-0.3.0.tgz
```

Reinicia n8n y busca **Sprout Social** en el selector de nodos. La instancia debe tener habilitada la carga de paquetes comunitarios. Si usa otro directorio de datos, utiliza su carpeta `nodes`. En modo cola, usa el mismo paquete y versión en todos los procesos de n8n que cargan o ejecutan workflows. Este método conserva el tipo `n8n-nodes-sprout-social.sproutSocial`, que usan los ejemplos. [Instalación manual en n8n](https://docs.n8n.io/integrations/community-nodes/installation-and-management/manual-installation.md).

### Extensión privada en una imagen Docker

Ejecuta `npm run build`, añade el siguiente Dockerfile al contexto que contiene `dist/` y compila una imagen para tu instalación. Usa una versión de n8n compatible con la que empleas para verificar el nodo.

```dockerfile
FROM docker.n8n.io/n8nio/n8n:2.49.9
ENV N8N_CUSTOM_EXTENSIONS=/opt/n8n-custom
ENV NODE_PATH=/usr/local/lib/node_modules/n8n/node_modules
COPY --chown=node:node dist/ /opt/n8n-custom/
USER node
```

Apunta los servicios de n8n a la nueva imagen conservando su configuración y volumen de datos. Para importar los ejemplos con este método, cambia en el JSON `n8n-nodes-sprout-social.sproutSocial` por `CUSTOM.sproutSocial` antes de importarlos. [Extensiones privadas de n8n](https://docs.n8n.io/integrations/creating-nodes/deploy/install-private-nodes/).

## Configurar una credencial

La cuenta debe tener acceso a la API. En Sprout Social, abre **Settings → Global Features → API** y crea la credencial que corresponda. Para administrar tokens y clientes necesitas el permiso **API Permissions**. [Requisitos y autenticación de Sprout Social](https://api.sproutsocial.com/docs/#accessing-the-apis).

| Autenticación | Configuración en n8n |
| --- | --- |
| API Token | Pega el token en la credencial **Sprout Social API Token**. |
| OAuth2 Client Credentials | Crea un cliente *Machine-to-machine* en Sprout. Copia su ID y secreto en **Sprout Social OAuth2 (Client Credentials)**. n8n obtiene el token con el alcance `organization_id`. |
| OAuth2 User Authorization | Crea un cliente *User-based*, registra como URI permitida la **OAuth Redirect URL** que muestra n8n, introduce el ID y el secreto en **Sprout Social OAuth2 (User Authorization)** y conecta tu cuenta en el navegador. |

Selecciona la credencial en el nodo y ejecuta **Metadata → Get Customers**. Cada elemento de salida contiene un `customer_id` y el nombre correspondiente. El token o el secreto se guardan en la credencial de n8n.

## Probar los ejemplos

1. Importa [Listar clientes](examples/01-listar-clientes.json) en n8n, abre el nodo **Sprout Social**, selecciona tu método de autenticación y asigna la credencial. Ejecuta el workflow manualmente. Esta consulta es de solo lectura y no requiere configurar un cliente de antemano.
2. Para probar Publishing, importa [Crear un borrador de prueba](examples/02-crear-borrador.json). Selecciona tu credencial, cuenta, calendario o grupo y perfiles de prueba. Revisa el texto antes de ejecutar. Cada ejecución puede crear un borrador real en Sprout Social.
3. Para cargar fotos desde el navegador, importa [Crear un borrador con fotos](examples/03-borrador-con-foto.json), configura el nodo de Sprout y abre la URL de prueba de **Subir fotos**. Puedes elegir varios archivos en el formulario. Cada envío puede crear un borrador real en Sprout Social.

## Crear borradores con fotos

En **Publishing → Create Draft**, selecciona la cuenta, el calendario o grupo, la red y uno o más perfiles conectados. La red filtra la lista de perfiles. Puedes seleccionar etiquetas internas de Sprout y fechas opcionales. Usa **Select By → By ID** cuando el workflow reciba los identificadores de otro nodo. Los workflows existentes que usan la versión 1 conservan sus campos originales.

En **Photo Source**, elige cómo llegan las fotos al nodo.

- **Public URLs** permite escribir una URL o pegar una por línea en **Photo URLs**. Para usar las URL de un nodo anterior, configura **Photo URLs** en modo **Expression** y usa una expresión como la del ejemplo de abajo.
- **Binary Input** adjunta el archivo de la propiedad que indiques en **Photo Binary Property**.
- **All Image Inputs** adjunta las imágenes de las propiedades binarias del elemento de entrada, ordenadas por nombre y por sufijo numérico. En el ejemplo del formulario, el prefijo `photo` coincide con `photo`, `photo_0`, `photo_1` y los campos siguientes.
- **Multiple Photos** permite combinar archivos binarios y URL. Añade una fila por foto en el orden del borrador.

```javascript
{{ ($json.data.images ?? []).map(image => image.url).filter(Boolean).join('\n') }}
```

El nodo sube cada foto y envía a Sprout los identificadores en orden en una sola solicitud de borrador. El máximo depende de los perfiles de destino. Por ejemplo, X admite hasta 4 fotos, Facebook hasta 10 e Instagram hasta 20. Si seleccionas varios perfiles, aplica el menor límite. [Carga de medios en la API de Sprout](https://api.sproutsocial.com/docs/#simple-media-upload) · [Límites de imágenes por red](https://support.sproutsocial.com/hc/en-us/articles/49485764377229-Image-Requirements-per-Network-with-Sprout-Publishing)

Para una foto de X, añade el texto alternativo al borrador en **Sprout Compose**. Abre el icono del lápiz en la imagen y elige **Add Alt Text**. La API pública de Sprout carece de campos documentados para guardar el texto alternativo o etiquetar personas dentro de una foto de X. **Tags** aplica las etiquetas internas de Sprout al borrador. [Texto alternativo en Sprout Compose](https://support.sproutsocial.com/hc/en-us/articles/360048295771-How-do-I-add-alt-text-to-my-images) · [Referencia de publicación](https://api.sproutsocial.com/docs/#requests---publishing-post-endpoints)

## Resultados, paginación y archivos

- **One Item Per Result** devuelve un elemento de n8n por registro. En las operaciones paginadas, usa **Return All** para recorrer las páginas o desactívalo y fija **Limit** para acotar el número total de registros.
- **Get Topic Metrics** devuelve sus filas en una sola respuesta. Usa **Result Limit** para fijar el número máximo de filas que pide el nodo a Sprout.
- **One Page With Status, Headers and Body** devuelve el estado HTTP, las cabeceras y el cuerpo de una sola página. Si Sprout incluye información de paginación, puedes leerla en el cuerpo.
- En las operaciones con cuerpo JSON, cada clave de **Advanced Request Body** sustituye el valor del campo correspondiente. **Create Draft** siempre envía `is_draft: true`, tal como exige Sprout. [Parámetros por operación](docs/api-coverage.md)
- Para subir un archivo desde otro nodo de n8n, indica el nombre de **Binary Property**. El valor predeterminado es `data`. Para un archivo accesible mediante URL, elige la fuente URL en las operaciones que la admiten.
- **Upload Multipart** y **Complete Multipart Upload** pueden esperar a que Sprout genere el identificador de archivo. Si se agota la espera, guarda el identificador de envío y úsalo en **Complete Multipart Upload** para volver a consultar el estado.

## Verificación

La suite comprueba las rutas, los campos del editor, la paginación, los borradores, los errores y la carga multipartes. En n8n 2.49.9 con una API simulada se probaron la instalación del paquete y de la extensión privada, Listening, borradores, cargas, el token de API y ambos flujos OAuth, incluida la autorización inicial del usuario y la renovación de su token.

En n8n 2.49.9 con un token real se verificaron las lecturas de metadatos v1, analítica, bandeja de entrada, casos y una publicación existente. El token de prueba devolvió una lista de temas de Listening vacía. La ruta de perfiles v2, mencionada en el historial, devolvió `404` en esa cuenta. La tabla de cobertura indica las comprobaciones por operación. [Lista de comprobaciones](docs/api-coverage.md#operaciones-http)
