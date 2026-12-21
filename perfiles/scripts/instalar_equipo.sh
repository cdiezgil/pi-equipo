#!/bin/bash
# Instala el equipo de agentes en macOS o Linux/WSL (portátil de empresa incluido: sin brew ni sudo).
#
# Requisitos: tener en ~/Projects las carpetas "factoria-agentes" (esta) y "pi-equipo",
# y Node.js 22.19+ instalado con nvm. Se puede ejecutar varias veces sin duplicar nada.
#
# Uso: bash ~/Projects/factoria-agentes/scripts/instalar_equipo.sh [--perfil jira-bitbucket|github] [--actualizar] [--pi-equipo RUTA]
#   --actualizar   actualiza Pi y sus extensiones aunque ya estén instalados
#   --pi-equipo    carpeta de pi-equipo si no está junto a factoria-agentes
set -u
FACTORIA="$(cd "$(dirname "$0")/.." && pwd)"
PI_EQUIPO="${PI_EQUIPO_PATH:-$(cd "$FACTORIA/.." && pwd)/pi-equipo}"
PERFIL="jira-bitbucket"; ACTUALIZAR=0
while [ $# -gt 0 ]; do
  case "$1" in
    --perfil) PERFIL="${2:-}"; shift 2 ;;
    --actualizar) ACTUALIZAR=1; shift ;;
    --pi-equipo) PI_EQUIPO="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Opción desconocida: $1"; exit 1 ;;
  esac
done
[ -d "$FACTORIA/$PERFIL" ] || { echo "Perfil desconocido: '$PERFIL' (disponibles: $(cd "$FACTORIA" && ls -d */ | grep -v scripts | tr -d / | tr '\n' ' '))"; exit 1; }
ENVFILE="$HOME/.equipo.env"
SO="$(uname -s)"; grep -qi microsoft /proc/version 2>/dev/null && SO="WSL"
ok()  { echo "  [ok] $*"; }
mal() { echo "  [!!] $*"; }
pregunta() { local v; read -r -p "  $1 [$2]: " v; echo "${v:-$2}"; }

echo "== 1. Node.js"
if ! command -v node >/dev/null; then
  mal "Falta Node.js. Instálalo con nvm (https://github.com/nvm-sh/nvm) y 'nvm install 24', y repite."; exit 1
fi
NODE_MAJOR=$(node -p 'process.versions.node.split(".")[0]')
[ "$NODE_MAJOR" -ge 22 ] && ok "node $(node -v)" || { mal "Node $(node -v) es antiguo: 'nvm install 24'"; exit 1; }
PREFIX=$(npm config get prefix)
case "$PREFIX" in "$HOME"*) ok "npm instala en tu usuario ($PREFIX)" ;; *) mal "npm instala en $PREFIX (necesitaría sudo): usa Node de nvm"; exit 1 ;; esac

echo "== 2. Red de la empresa (proxy y certificados) · sistema: $SO"
RED_LINEAS=""
# Proxy: variables de entorno o configuración de npm
PX="${HTTPS_PROXY:-${https_proxy:-${HTTP_PROXY:-${http_proxy:-}}}}"
if [ -z "$PX" ]; then
  NPX=$(npm config get https-proxy 2>/dev/null); [ "$NPX" = "null" ] && NPX=""
  [ -n "$NPX" ] || { NPX=$(npm config get proxy 2>/dev/null); [ "$NPX" = "null" ] && NPX=""; }
  if [ -n "$NPX" ]; then PX="$NPX"; export HTTPS_PROXY="$PX" HTTP_PROXY="$PX"; RED_LINEAS="export HTTPS_PROXY=\"$PX\" HTTP_PROXY=\"$PX\""; fi
fi
if [ -n "$PX" ]; then
  export NODE_USE_ENV_PROXY=1
  RED_LINEAS="$RED_LINEAS
export NODE_USE_ENV_PROXY=1"
  ok "proxy: $(echo "$PX" | sed -E 's#//[^@/]*@#//***@#')"
fi
# Se prueba contra el registro de npm: algunos dominios (p. ej. pi.dev) los bloquea la red de la empresa
prueba() { node "$@" -e "fetch('https://registry.npmjs.org/').then(()=>process.exit(0)).catch(e=>{console.error('    ('+(e.cause&&e.cause.code||e.message)+')');process.exit(1)})"; }
if prueba 2>/dev/null; then ok "Node conecta por HTTPS"
elif prueba --use-system-ca 2>/dev/null; then RED_LINEAS="$RED_LINEAS
export NODE_OPTIONS=\"--use-system-ca\""; export NODE_OPTIONS="--use-system-ca"; ok "con --use-system-ca"
else
  B="$HOME/.corp-ca-bundle.pem"
  if [ "$SO" = "Darwin" ]; then
    security find-certificate -a -p /Library/Keychains/System.keychain /System/Library/Keychains/SystemRootCertificates.keychain > "$B" 2>/dev/null
  else
    for f in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt; do [ -f "$f" ] && { cp "$f" "$B"; break; }; done
  fi
  if [ -s "$B" ] && NODE_EXTRA_CA_CERTS="$B" prueba; then
    RED_LINEAS="$RED_LINEAS
export NODE_EXTRA_CA_CERTS=\"$B\""; export NODE_EXTRA_CA_CERTS="$B"; ok "con los certificados del sistema ($B)"
  else
    mal "Node no consigue conectar por HTTPS."
    echo "      Si es un timeout: tu red necesita proxy. Define HTTPS_PROXY (o 'npm config set https-proxy <url>') y repite."
    [ "$SO" = "WSL" ] && echo "      En WSL, si el certificado de la empresa solo está en Windows: expórtalo (.crt, Base-64), cópialo a /usr/local/share/ca-certificates/ y ejecuta 'sudo update-ca-certificates' (o pídeselo a IT)."
    exit 1
  fi
fi
echo "== 3. Pi"
if ! command -v pi >/dev/null; then
  npm install -g --ignore-scripts @earendil-works/pi-coding-agent 2>&1 | tail -5
  command -v pi >/dev/null && ok "pi instalado" || { mal "no pude instalar pi con npm (error arriba)"; exit 1; }
elif [ $ACTUALIZAR = 1 ]; then pi update --all 2>&1 | tail -5
fi
# pi-equipo necesita Pi 1.4 o superior
PI_V=$(pi --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+' | head -1)
if [ "$(printf '%s\n1.4\n' "$PI_V" | sort -V | head -1)" = "1.4" ]; then ok "pi $PI_V"
else mal "pi $PI_V es anterior a 1.4: ejecuta 'pi update' y repite"; exit 1; fi

echo "== 4. pi-equipo"
[ -d "$PI_EQUIPO/src" ] || { mal "No encuentro $PI_EQUIPO (clónalo o descomprímelo junto a factoria-agentes)"; exit 1; }
if pi list 2>/dev/null | grep -q "pi-equipo"; then ok "ya instalado"
else pi install "$PI_EQUIPO" && ok "instalado" || { mal "no pude instalar pi-equipo"; exit 1; }; fi

echo "== 5. Tu identidad para los agentes"
# Si ya hay una instalación previa, se reutilizan sus valores sin volver a preguntar
if [ -f "$ENVFILE" ]; then
  [ -n "${EQUIPO_USUARIO:-}" ] || EQUIPO_USUARIO=$(sed -n 's/^export EQUIPO_USUARIO="\(.*\)"$/\1/p' "$ENVFILE")
  [ -n "${EQUIPO_EMAIL:-}" ] || EQUIPO_EMAIL=$(sed -n 's/^export EQUIPO_EMAIL="\(.*\)"$/\1/p' "$ENVFILE")
fi
USUARIO="${EQUIPO_USUARIO:-$(pregunta "Usuario (para tu etiqueta agentes-<usuario>)" "$(id -un)")}"
EMAIL="${EQUIPO_EMAIL:-$(pregunta "Email corporativo (para asignarte tareas en Jira)" "$(git config --global user.email 2>/dev/null)")}"
ok "etiqueta: agentes-$USUARIO · email: $EMAIL"

echo "== 6. Entorno ($ENVFILE, cargado desde zsh y bash)"
# Solo se regenera el bloque marcado: lo que hayas añadido fuera de él se conserva
if [ -f "$ENVFILE" ] && ! grep -q '^# >>> equipo' "$ENVFILE"; then cp "$ENVFILE" "$ENVFILE.bak" && ok "copia de la versión anterior en $ENVFILE.bak"; : > "$ENVFILE"; fi
[ -f "$ENVFILE" ] && sed -i.tmp '/^# >>> equipo/,/^# <<< equipo/d' "$ENVFILE" && rm -f "$ENVFILE.tmp"
{
  echo "# >>> equipo (generado por instalar_equipo.sh; no edites dentro del bloque)"
  echo "export PATH=\"\$HOME/.local/bin:$FACTORIA/$PERFIL:\$PATH\""
  echo "export PI_EQUIPO_DIR=\"$FACTORIA\""
  echo "export EQUIPO_PERFIL=\"$PERFIL\""
  echo "export EQUIPO_USUARIO=\"$USUARIO\""
  echo "export EQUIPO_EMAIL=\"$EMAIL\""
  [ -n "$RED_LINEAS" ] && printf '%s\n' "$RED_LINEAS" | sed '/^$/d'
  echo "# <<< equipo"
} >> "$ENVFILE"
for rc in "$HOME/.zshenv" "$HOME/.bashrc" "$HOME/.profile"; do
  [ "$rc" = "$HOME/.zshenv" ] || [ -f "$rc" ] || [ "$SO" != "Darwin" ] || continue
  touch "$rc"
  grep -q '\.equipo\.env' "$rc" || printf '\n[ -f "$HOME/.equipo.env" ] && . "$HOME/.equipo.env"\n' >> "$rc"
done
ok "entorno en $ENVFILE"
echo "== 7. Comandos 'equipo' y 'nuevo-proyecto'"
mkdir -p "$HOME/.local/bin"
printf '#!/bin/bash\nexec "%s/scripts/start_t3.sh" "$@"\n' "$FACTORIA" > "$HOME/.local/bin/equipo"
printf '#!/bin/bash\nexec "%s/scripts/nuevo-proyecto.sh" "$@"\n' "$FACTORIA" > "$HOME/.local/bin/nuevo-proyecto"
chmod +x "$HOME/.local/bin/equipo" "$HOME/.local/bin/nuevo-proyecto"
ok "~/.local/bin/equipo y ~/.local/bin/nuevo-proyecto"

echo "== 8. T3 Code"
if command -v t3 >/dev/null || [ -x "$HOME/.local/bin/t3" ]; then ok "t3 instalado"
elif curl -fsSL https://t3.codes/install.sh | sh; then ok "t3 instalado"
else mal "no pude instalar t3: 'equipo' usará npx t3@latest"; fi

echo "== 9. Herramientas del perfil $PERFIL"
if [ "$PERFIL" = "jira-bitbucket" ]; then
  command -v acli >/dev/null && { acli jira auth status >/dev/null 2>&1 && ok "acli autenticado" || mal "acli sin sesión: 'acli jira auth login'"; } \
    || mal "Falta acli (Atlassian CLI): descárgalo de developer.atlassian.com/cloud/acli y déjalo en ~/.local/bin"
  [ -s "$HOME/.bitbucket_token" ] && ok "~/.bitbucket_token" || mal "Falta ~/.bitbucket_token (token de Bitbucket con permisos repository + pullrequest; chmod 600)"
else
  command -v gh >/dev/null && { gh auth status >/dev/null 2>&1 && ok "gh autenticado" || mal "gh sin sesión: 'gh auth login'"; } || mal "Falta gh (GitHub CLI)"
fi

echo "== 10. Tu cuenta de Claude"
if pi auth check --provider anthropic >/dev/null 2>&1; then ok "Pi ya tiene tu cuenta de Claude"
else mal "Pi aún no tiene tu cuenta de Claude: abre 'pi', escribe /login, elige Anthropic e inicia sesión en el navegador"; fi

echo
echo "Listo. Abre una Terminal NUEVA (o ejecuta: . ~/.equipo.env) y, en la carpeta de tu proyecto:"
echo "  nuevo-proyecto <carpeta> --perfil $PERFIL ...   (una vez por proyecto)"
echo "  equipo                                          (arranca T3)"
