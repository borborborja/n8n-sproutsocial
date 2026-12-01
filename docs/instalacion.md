# Instalar Sprout Social en n8n

El nodo se distribuye como un paquete `.tgz` en GitHub para **n8n autohospedado**. El archivo incluye el código compilado. npm actúa como instalador local y los pasos requieren acceso a la terminal del servidor que ejecuta n8n. [Releases de GitHub](https://github.com/borborborja/n8n-sproutsocial/releases) · [Instalación manual en n8n](https://docs.n8n.io/integrations/community-nodes/installation-and-management/manual-installation/)

## Requisitos

- n8n autohospedado con acceso a una terminal del servidor o del contenedor. El nodo se ha comprobado en n8n **2.49.8** y **2.49.9**. El paquete declara `n8n-workflow >=2.49.6 <4` como dependencia de n8n y `Node.js >=24` como requisito del paquete.
- Acceso a la API de Sprout Social. Puedes comprobar que el nodo aparece en el editor antes de configurar la cuenta. [Autenticación de Sprout Social](https://api.sproutsocial.com/docs/#accessing-the-apis)
- Si compilas desde el repositorio, usa **Node.js 24** y npm. Si instalas el `.tgz` de GitHub, el código ya viene compilado.

## Descargar y verificar una versión

Ejecuta estos comandos desde el equipo que puede acceder a tu Docker o desde el servidor si n8n funciona sin contenedor. Cambia `version` para elegir otra release. En macOS puedes sustituir `sha256sum -c SHA256SUMS` por `shasum -a 256 -c SHA256SUMS`. La comprobación debe indicar `OK` para el archivo `.tgz`. [Releases de GitHub](https://github.com/borborborja/n8n-sproutsocial/releases)

```bash
version=0.3.0
paquete="n8n-nodes-sprout-social-$version.tgz"
release="https://github.com/borborborja/n8n-sproutsocial/releases/download/v$version"

curl -fLO "$release/$paquete" &&
  curl -fLO "$release/SHA256SUMS" &&
  sha256sum -c SHA256SUMS
```

## Instalar en Docker o Docker Compose

El ejemplo usa el contenedor `n8n` de la imagen oficial, que se ejecuta como usuario `node` y usa `/home/node/.n8n` para sus datos. Cambia `contenedor` si tu contenedor tiene otro nombre. Puedes consultarlo con `docker compose ps`. Usa la carpeta de datos real si la configuraste en otra ubicación. Conserva el volumen montado en `/home/node/.n8n` al recrear el contenedor, ya que el nodo y su archivo de instalación se guardan en él. [Configuración del directorio de datos de n8n](https://docs.n8n.io/hosting/configuration/environment-variables/deployment/)

Si usas Dockge, puedes descargar e instalar el paquete desde **Consola**, donde tienes acceso a Docker. Desde la misma terminal en la que lo descargaste, cópialo al contenedor e instálalo como `node`. El archivo se guarda en `nodes/.local-packages` para que npm pueda volver a localizarlo tras recrear el contenedor.

```bash
contenedor=n8n

docker cp "$paquete" "$contenedor:/tmp/$paquete" &&
  docker exec --user node "$contenedor" sh -ec '
    mkdir -p /home/node/.n8n/nodes/.local-packages
    cd /home/node/.n8n/nodes
    cp "/tmp/$1" ".local-packages/$1"
    npm install --ignore-scripts --legacy-peer-deps --no-audit --no-fund "./.local-packages/$1"
  ' sh "$paquete" &&
  docker restart "$contenedor"
```

El último comando reinicia únicamente el contenedor indicado. Si la instancia usa [modo cola](https://docs.n8n.io/hosting/scaling/queue-mode/), instala la misma versión en los procesos de n8n que cargan o ejecutan workflows, incluidos el proceso principal y los workers. Si sus directorios de nodos son independientes, repite la instalación para cada uno. Reinicia los procesos de n8n afectados.

## Instalar sin Docker

Ejecuta estos comandos como la cuenta del sistema que ejecuta n8n. Si `N8N_USER_FOLDER` se configura solo en tu gestor de servicios, usa la misma ruta en la terminal o ajusta `datos_n8n` a la carpeta `.n8n` que realmente utiliza ese servicio. [Configuración del directorio de datos de n8n](https://docs.n8n.io/hosting/configuration/environment-variables/deployment/)

```bash
datos_n8n="${N8N_USER_FOLDER:-$HOME}/.n8n"

mkdir -p "$datos_n8n/nodes/.local-packages" &&
  cp "$paquete" "$datos_n8n/nodes/.local-packages/$paquete" &&
  cd "$datos_n8n/nodes" &&
  npm install --ignore-scripts --legacy-peer-deps --no-audit --no-fund "./.local-packages/$paquete"
```

Reinicia el proceso de n8n con el mecanismo que uses para gestionarlo, por ejemplo `sudo systemctl restart n8n` si tu servicio de systemd se llama `n8n`.

## Verificar la instalación

1. Comprueba la versión instalada. En Docker, ejecuta el comando siguiente con el nombre de tu contenedor. En una instalación sin contenedor, ejecuta el `node -p` desde la carpeta `nodes`.

   ```bash
   docker exec --user node --workdir /home/node/.n8n/nodes "$contenedor" \
     node -p 'require("./node_modules/n8n-nodes-sprout-social/package.json").version'
   ```

2. Recarga el editor después del reinicio y busca **Sprout Social** al añadir un nodo. Abre **Publishing → Create Draft** para comprobar que **Photo Source → Public URLs** muestra el campo **Photo URLs**. Para esta comprobación basta con abrir el editor.
3. Para comprobar también la conexión con Sprout sin escribir datos, configura una credencial y ejecuta **Metadata → Get Customers**. [Configurar una credencial](../README.md#configurar-una-credencial)

## Actualizar o volver a una versión anterior

Descarga el `.tgz` y `SHA256SUMS` de la versión exacta que quieras instalar. Repite el procedimiento de tu entorno sobre el mismo directorio de nodos, reinicia n8n y verifica la versión. Los workflows que usan el nodo como paquete conservan el tipo `n8n-nodes-sprout-social.sproutSocial`. Antes de volver a una versión anterior, comprueba que las operaciones y parámetros de tus workflows existan en esa versión. [Releases de GitHub](https://github.com/borborborja/n8n-sproutsocial/releases)

## Extensión privada en una imagen Docker

Si prefieres incluir el nodo en tu propia imagen, compila el repositorio con `npm ci` y `npm run build` en Node.js 24. Crea un `Dockerfile` junto a `dist/` con este contenido. La versión de la imagen corresponde a una versión ya probada. [Extensiones privadas de n8n](https://docs.n8n.io/integrations/creating-nodes/deploy/install-private-nodes/)

```dockerfile
FROM docker.n8n.io/n8nio/n8n:2.49.9
ENV N8N_CUSTOM_EXTENSIONS=/opt/n8n-custom
ENV NODE_PATH=/usr/local/lib/node_modules/n8n/node_modules
COPY --chown=node:node dist/ /opt/n8n-custom/
USER node
```

Limita el contexto de compilación a `Dockerfile` y `dist/` con `.dockerignore`. Compila con `docker build -t n8n-sproutsocial:2.49.9 .` y configura n8n para usar la imagen manteniendo su volumen y configuración. Los nodos se cargan con el tipo `CUSTOM.sproutSocial`. Si usas los ejemplos JSON del repositorio con esta modalidad, sustituye `n8n-nodes-sprout-social.sproutSocial` por `CUSTOM.sproutSocial` antes de importarlos.

## Problemas frecuentes

- **El nodo no aparece.** Comprueba la versión instalada, que la carpeta `nodes` está dentro del volumen de datos correcto y que el usuario de n8n puede leer el paquete. Revisa `N8N_COMMUNITY_PACKAGES_ENABLED` y `N8N_COMMUNITY_PACKAGES_PREVENT_LOADING` si tu instancia configura estas opciones. [Variables de nodos](https://docs.n8n.io/hosting/configuration/environment-variables/nodes/)
- **npm indica `ERESOLVE` o intenta instalar otra versión de `n8n-workflow`.** Usa los comandos con `--legacy-peer-deps` de la guía. n8n ya ofrece esa dependencia al ejecutar el nodo. Si `n8n-workflow` sigue sin resolverse, comprueba la versión de n8n y revisa cómo se cargó el paquete.
- **Un workflow importado muestra un nodo desconocido.** Comprueba que el paquete esté instalado y que el tipo de nodo coincida con el método usado. La instalación como paquete y la extensión privada en una imagen usan identificadores distintos.
