# Instalación del equipo de agentes

Guía completa de `scripts/instalar_equipo.sh`. Para un resumen, mira el [README](README.md). Todo vive en este repo: la extensión (`src/`), los perfiles de roles (`perfiles/`) y los scripts (`scripts/`).

## Requisitos

| Qué | Detalle |
|---|---|
| Sistema | macOS, Linux o WSL. No usa brew ni sudo |
| Repo | Clonado, por ejemplo, en `~/Projects/pi-equipo` (puede estar en cualquier ruta) |
| Node.js | 22 o superior, instalado con **nvm** (npm debe instalar dentro de tu usuario; con Node del sistema el script se para) |
| Claude | Suscripción Pro o Max a tu nombre |
| Perfil `jira-bitbucket` | `acli` (Atlassian CLI) en `~/.local/bin` y `~/.bitbucket_token` con permisos `repository` y `pullrequest` (`chmod 600`) |
| Perfil `github` | `gh` (GitHub CLI) |

## Instalar

```bash
bash ~/Projects/pi-equipo/scripts/instalar_equipo.sh [opciones]
```

| Opción | Efecto |
|---|---|
| `--perfil jira-bitbucket\|github` | Perfil por defecto de tu máquina (por defecto `jira-bitbucket`). Cada proyecto puede usar otro |
| `--actualizar` | Ejecuta `pi update --all` (Pi y sus extensiones) aunque ya estén instalados |
| `-h` | Ayuda |

Es idempotente: puedes repetirlo cuando quieras. En una reinstalación reutiliza tu usuario y tu email sin preguntar.

Al terminar, abre una Terminal **nueva** (o ejecuta `. ~/.equipo.env`) y conecta tu cuenta de Claude: abre `pi`, escribe `/login`, elige **Anthropic**. Comprobación: `pi auth check --provider anthropic` debe responder `ready`.

## Qué hace, paso a paso

1. **Node.js**: comprueba la versión y que npm no necesite sudo.
2. **Red de la empresa**: detecta el proxy (`HTTPS_PROXY` o la configuración de npm) y prueba que Node conecta por HTTPS al registro de npm. Si falla, prueba `--use-system-ca` y, después, un paquete de certificados exportado del sistema (`~/.corp-ca-bundle.pem`). La prueba va contra npm porque la red de la empresa bloquea otros dominios, como `pi.dev`.
3. **Pi**: lo instala con npm si falta y exige la versión 1.4 o superior.
4. **pi-equipo**: `pi install` sobre la raíz del repo (queda en `~/.pi/agent/settings.json`).
5. **Identidad**: usuario (tu etiqueta será `agentes-<usuario>`) y email corporativo.
6. **Entorno**: escribe `~/.equipo.env` y lo carga desde `~/.zshenv`, `~/.bashrc` y `~/.profile` (en macOS solo crea `.bashrc` y `.profile` si ya existen).
7. **Comandos**: crea `~/.local/bin/equipo` (arranca T3) y `~/.local/bin/nuevo-proyecto`.
8. **T3 Code**: lo instala con su instalador oficial. Si no puede, `equipo` usará `npx t3@latest`.
9. **Herramientas del perfil**: avisa si falta `acli` (y su sesión), `~/.bitbucket_token` o `gh`.
10. **Cuenta de Claude**: avisa si Pi aún no tiene sesión de Anthropic.

Los avisos `[!!]` no detienen la instalación, salvo los de los pasos 1 a 4. Resuelve lo que indiquen y repite el script.

## Qué toca en tu máquina

| Dónde | Qué |
|---|---|
| `~/.equipo.env` | Variables del equipo: `PATH`, `PI_EQUIPO_DIR`, `EQUIPO_PERFIL`, `EQUIPO_USUARIO`, `EQUIPO_EMAIL` y, si hace falta, proxy y certificados |
| `~/.zshenv`, `~/.bashrc`, `~/.profile` | Una línea que carga `~/.equipo.env` |
| `~/.local/bin/` | `equipo`, `nuevo-proyecto` (y `t3`) |
| `~/.pi/agent/settings.json` | La extensión pi-equipo |
| `~/.corp-ca-bundle.pem` | Solo si Node no confía en los certificados de la empresa |

`~/.equipo.env` solo regenera el bloque entre `# >>> equipo` y `# <<< equipo`: lo que añadas fuera se conserva. Si venía de una versión anterior del script, se guarda una copia en `~/.equipo.env.bak`.

## Empezar con un proyecto

```bash
nuevo-proyecto mi-pool --perfil jira-bitbucket --jira PRDMP    # una vez por proyecto
cd ~/Projects/mi-pool && equipo                                 # arranca T3
```

## Actualizar

```bash
cd ~/Projects/pi-equipo && git pull
bash ~/Projects/pi-equipo/scripts/instalar_equipo.sh --actualizar
```

## Problemas habituales

| Síntoma | Qué hacer |
|---|---|
| `npm instala en /usr/local… (necesitaría sudo)` | Estás usando el Node del sistema. Instala nvm y `nvm install 24` |
| `Node no consigue conectar por HTTPS` con timeout | Tu red necesita proxy: define `HTTPS_PROXY` o `npm config set https-proxy <url>` y repite |
| Mismo error por certificado, en WSL | El certificado de la empresa solo está en Windows. Expórtalo (.crt, Base-64), cópialo a `/usr/local/share/ca-certificates/` y ejecuta `sudo update-ca-certificates` (o pídeselo a IT) |
| `pi es anterior a 1.4` | `pi update` y repite |
| `no pude instalar t3` | Mira el error que muestra el script. Mientras tanto, `equipo` funciona con `npx` |
| `acli sin sesión` | `acli jira auth login` |
| `gh sin sesión` | `gh auth login` |
| `Pi aún no tiene tu cuenta de Claude` | `pi`, `/login`, Anthropic |
| `equipo: command not found` | Abre una Terminal nueva o ejecuta `. ~/.equipo.env` |

## Desinstalar

No hay script. A mano:

```bash
pi remove ~/Projects/pi-equipo
rm -f ~/.local/bin/equipo ~/.local/bin/nuevo-proyecto
sed -i.bak '/\.equipo\.env/d' ~/.zshenv ~/.bashrc ~/.profile 2>/dev/null
rm -f ~/.equipo.env ~/.equipo.env.bak
```

Pi y T3 se quedan instalados (`npm uninstall -g @earendil-works/pi-coding-agent` para quitar Pi).

## Si venías de `factoria-agentes`

Ese repo ya no existe: sus perfiles y scripts están ahora en `perfiles/` y `scripts/` de este. Haz `git pull` en `pi-equipo` y ejecuta de nuevo el instalador: regenera el bloque de `~/.equipo.env` (que apuntaba a `~/Projects/factoria-agentes`) y los comandos `equipo` y `nuevo-proyecto`. Tus proyectos no cambian. Después puedes borrar la carpeta `~/Projects/factoria-agentes`.
