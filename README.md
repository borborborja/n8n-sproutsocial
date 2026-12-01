# Sprout Social para n8n

Nodo comunitario que conecta una instancia autohospedada de n8n con la API pública de Sprout Social. Puedes automatizar informes, consultar mensajes y preparar borradores con fotos desde otros pasos del workflow. [Guía de instalación](docs/instalacion.md) · [Descargar el paquete](https://github.com/borborborja/n8n-sproutsocial/releases/latest)

## Qué puedes hacer

| Recurso en n8n | Operaciones |
| --- | --- |
| **Metadata** | Listar cuentas, perfiles, calendarios o grupos, etiquetas, usuarios, temas, equipos y colas de casos. |
| **Analytics** | Consultar métricas de perfiles y publicaciones. |
| **Listening** | Consultar mensajes y métricas de los temas habilitados en Sprout. |
| **Message** y **Case** | Leer mensajes de la bandeja de entrada y consultar casos existentes. |
| **Publishing** | Crear borradores y recuperar una publicación por ID. Los borradores se revisan y publican en Sprout. |
| **Media** | Subir archivos o URL y obtener identificadores para adjuntarlos a un borrador. |

Las operaciones disponibles dependen del plan, los permisos y los perfiles conectados en Sprout. [Cobertura completa de la API](docs/api-coverage.md)

## Instalación y primera prueba

1. Descarga el archivo `.tgz` de GitHub Releases e instálalo en la carpeta `nodes` del volumen de datos de n8n. Reinicia n8n y busca **Sprout Social** al añadir un nodo. [Pasos para Docker, Dockge y n8n instalado directamente](docs/instalacion.md)
2. Selecciona tu método de autenticación en **Authentication** y crea o asigna la credencial correspondiente. [Configurar una credencial](#configurar-una-credencial)
3. Ejecuta **Metadata → Get Customers**. Cada elemento de salida contiene un `customer_id` y el nombre de la cuenta. Es una consulta de solo lectura y no necesita que indiques un ID de antemano. [Importar el ejemplo Listar clientes](examples/01-listar-clientes.json)

## Configurar una credencial

En Sprout, abre **Settings → Global Features → API**. La cuenta necesita acceso a la API. Para crear tokens o clientes OAuth necesitas el permiso **API Permissions**. [Requisitos de Sprout Social](https://api.sproutsocial.com/docs/#accessing-the-apis)

### Token de API

Abre **API Token Management → Generate API Token**, ponle un nombre y copia el valor. En n8n, elige **API Token** en el nodo, crea la credencial **Sprout Social API Token** y pega el token en su campo **API Token**. [Instrucciones de Sprout para generar un token](https://api.sproutsocial.com/docs/#using-api-tokens)

### OAuth 2.0

| Authentication | Credencial y configuración |
| --- | --- |
| **OAuth2 (Client Credentials)** | **Sprout Social OAuth2 (Client Credentials)**. Crea un cliente *Machine-to-machine* en Sprout e introduce su ID y su secreto en n8n. El nodo usa el alcance `organization_id`. |
| **OAuth2 (User Authorization)** | **Sprout Social OAuth2 (User Authorization)**. Crea un cliente *User-based*, registra como URI permitida la **OAuth Redirect URL** que muestra n8n, introduce el ID y el secreto, y conecta la cuenta en el navegador. |

## Workflows de ejemplo

Descarga el JSON y usa **Import from File** en el menú del editor de n8n. Los ejemplos se entregan inactivos y puedes asignarles una credencial después de importarlos. [Importar un workflow en n8n](https://docs.n8n.io/workflows/export-import/)

| Ejemplo | Cómo probarlo |
| --- | --- |
| [Listar clientes](examples/01-listar-clientes.json) | Selecciona una credencial y ejecuta el workflow manualmente. Es de solo lectura. |
| [Crear un borrador de prueba](examples/02-crear-borrador.json) | Selecciona credencial, cuenta, calendario y perfiles, y revisa el texto antes de ejecutar. Cada ejecución puede crear un borrador real. |
| [Crear un borrador con fotos](examples/03-borrador-con-foto.json) | Configura el nodo de Sprout y abre la URL de prueba de **Subir fotos**. Puedes elegir varios archivos. Cada envío puede crear un borrador real. |

## Crear borradores con fotos

En **Publishing → Create Draft**, selecciona la cuenta, el calendario o grupo, la red y uno o más perfiles conectados. La red filtra la lista de perfiles. Puedes seleccionar etiquetas internas de Sprout y, en **Scheduled Times**, añadir fechas futuras. Aunque tenga fecha, el resultado sigue siendo un borrador. Usa **Select Targets → By ID** para pasar identificadores de otro nodo. Los workflows que usan la versión 1 conservan sus campos por ID. [Creación de borradores en la API de Sprout](https://api.sproutsocial.com/docs/#create-publishing-post-endpoint)

En **Photo Source**, elige cómo llegan las fotos al nodo.

- **Public URLs** permite escribir una URL o pegar una por línea en **Photo URLs**. Sprout debe poder descargar cada imagen desde su URL.
- **Binary Input** adjunta el archivo de la propiedad que indiques en **Photo Binary Property**.
- **All Image Inputs** adjunta las imágenes de las propiedades binarias del elemento de entrada, ordenadas por nombre y por sufijo numérico. En el ejemplo del formulario, el prefijo `photo` coincide con `photo`, `photo_0`, `photo_1` y los campos siguientes.
- **Multiple Photos** permite combinar archivos binarios y URL. Añade una fila por foto en el orden del borrador.

Si las imágenes llegan como una lista de un nodo anterior, activa **Expression** en **Photo URLs**.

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

## Problemas de uso frecuentes

| Síntoma | Qué revisar |
| --- | --- |
| **Photo Source** indica que la URL no es compatible | Cambia **Photo Source** a **Fixed**, selecciona **Public URLs** y pega el enlace o la expresión en **Photo URLs**. |
| No aparecen calendarios o perfiles | Prueba primero **Get Customers**. Después selecciona la cuenta y el calendario. La lista muestra los perfiles accesibles de ese grupo y se filtra por red. |
| Sprout responde con `401` o `403` | Con `401`, comprueba si el token es válido o vuelve a conectar OAuth. Con `403`, revisa el acceso a la cuenta, el perfil y la operación. |

## Compilar desde el código fuente

Usa Node.js 24. `npm test` compila el nodo y ejecuta las pruebas. `npm pack` genera el paquete instalable en el directorio del proyecto.

```bash
npm ci
npm test
npm pack
```

## Verificación

La suite comprueba las rutas, los campos del editor, la paginación, los borradores, los errores y la carga multipartes. En n8n 2.49.9 con una API simulada se probaron la instalación del paquete y de la extensión privada, Listening, borradores, cargas, el token de API y ambos flujos OAuth, incluida la autorización inicial del usuario y la renovación de su token.

En n8n 2.49.9 con un token real se verificaron las lecturas de metadatos v1, analítica, bandeja de entrada, casos y una publicación existente. El token de prueba devolvió una lista de temas de Listening vacía. La ruta de perfiles v2, mencionada en el historial, devolvió `404` en esa cuenta. La tabla de cobertura indica las comprobaciones por operación. [Lista de comprobaciones](docs/api-coverage.md#operaciones-http)
