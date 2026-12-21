#!/bin/bash
# Arranca T3 Code con el entorno de la factoría. Lánzalo desde la carpeta del proyecto
# (T3 crea ahí el proyecto si no existe). Uso: equipo [opciones de t3]
RAIZ="$(cd "$(dirname "$(readlink -f "$0" 2>/dev/null || echo "$0")")/.." && pwd)"
export PI_EQUIPO_DIR="${PI_EQUIPO_DIR:-$RAIZ/perfiles}"
export PATH="$HOME/.local/bin:$PATH"
unset POOL_ROL POOL_TMUX_SESSION POOL_DIR

command -v pi >/dev/null || { echo "[-] Falta 'pi'"; exit 1; }
[ -f .pi/proyecto.env ] || echo "[!] Esta carpeta no tiene .pi/proyecto.env: ejecuta antes 'nuevo-proyecto' aquí"
PERFIL=$(grep -h '^EQUIPO_PERFIL=' .pi/proyecto.env 2>/dev/null | cut -d= -f2); PERFIL="${PERFIL:-${EQUIPO_PERFIL:-}}"
case "$PERFIL" in
  jira-bitbucket)
    command -v acli >/dev/null && acli jira auth status >/dev/null 2>&1 || echo "[!] 'acli' no está o no está autenticado (acli jira auth login)"
    [ -s "$HOME/.bitbucket_token" ] || echo "[!] Falta ~/.bitbucket_token" ;;
  github)
    command -v gh >/dev/null && gh auth status >/dev/null 2>&1 || echo "[!] 'gh' no está o no está autenticado (gh auth login)" ;;
esac
pi auth check --provider anthropic >/dev/null 2>&1 || echo "[!] Pi no tiene tu cuenta de Claude: abre 'pi' y escribe /login"
if command -v t3 >/dev/null; then exec t3 "$@"; else exec npx t3@latest "$@"; fi
