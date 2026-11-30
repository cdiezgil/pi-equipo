#!/bin/bash
# Configura Pi para usar Azure AI Foundry de Mutua con tu cuenta corporativa.
# No usa sudo ni brew y no guarda ninguna clave: el token se pide a Azure CLI cada vez.
# Se puede ejecutar varias veces sin duplicar nada.
#
# Requisito previo: que un administrador de Azure te haya dado acceso al recurso de Foundry
# (rol "Azure AI User" o "Cognitive Services User").
set -u

# --- Datos del recurso (internos de Mutua: no publicar este fichero fuera de la empresa)
TENANT="a341e1ed-779d-40e2-bfa2-038614b129c8"
BASE_URL="https://aisvc-domain-pro-02-arqfoundry-ia.services.ai.azure.com/anthropic"
PROVEEDOR="azure-foundry"
# Despliegues comprobados el 30/11/2026 (el endpoint no permite listarlos: se probaron uno a uno).
# maxTokens conservador: súbelo si el despliegue lo admite.
MODELOS_JSON='[
  { "id": "claude-opus-5-5",   "name": "Claude Opus 5.5 (Azure Foundry)",   "contextWindow": 200000, "maxTokens": 8192, "reasoning": true, "input": ["text", "image"] },
  { "id": "claude-sonnet-4-6", "name": "Claude Sonnet 4.6 (Azure Foundry)", "contextWindow": 200000, "maxTokens": 8192, "reasoning": true, "input": ["text", "image"] },
  { "id": "claude-haiku-4-5",  "name": "Claude Haiku 4.5 (Azure Foundry)",  "contextWindow": 200000, "maxTokens": 8192, "reasoning": true, "input": ["text", "image"] }
]'

AZ_ENV="$HOME/.azure-cli-env"
AZ="$AZ_ENV/bin/az"
TOKEN_SH="$HOME/.pi/get-azure-token.sh"
MODELS="$HOME/.pi/agent/models.json"

ok()  { echo "  [ok] $*"; }
mal() { echo "  [!!] $*"; }

echo "== Comprobaciones"
command -v node >/dev/null && ok "node $(node -v)" || { mal "Falta Node.js (instálalo con nvm)"; exit 1; }
command -v pi >/dev/null && ok "pi $(pi --version 2>/dev/null)" || { mal "Falta pi"; exit 1; }
command -v python3 >/dev/null && ok "$(python3 --version 2>&1)" || { mal "Falta python3 (necesario para Azure CLI)"; exit 1; }

# Certificados de la empresa: Azure CLI (Python) también los necesita
if [ -z "${REQUESTS_CA_BUNDLE:-}" ] && [ -n "${NODE_EXTRA_CA_CERTS:-}" ] && [ -f "$NODE_EXTRA_CA_CERTS" ]; then
  export REQUESTS_CA_BUNDLE="$NODE_EXTRA_CA_CERTS"
  ok "uso $NODE_EXTRA_CA_CERTS como certificados para Azure CLI"
fi

echo "== Azure CLI"
if [ -x "$AZ" ]; then
  ok "ya instalado en $AZ_ENV"
else
  python3 -m venv "$AZ_ENV" || { mal "no pude crear el entorno de Python"; exit 1; }
  "$AZ_ENV/bin/pip" install -q --upgrade pip >/dev/null 2>&1
  if "$AZ_ENV/bin/pip" install -q azure-cli || "$AZ_ENV/bin/pip" install -q --use-feature=truststore azure-cli; then
    ok "instalado en $AZ_ENV"
  else
    mal "pip no pudo descargar azure-cli. Si es por el certificado de la empresa, exporta REQUESTS_CA_BUNDLE y PIP_CERT con la ruta de tu .pem y repite."
    exit 1
  fi
fi

echo "== Script del token"
mkdir -p "$HOME/.pi"
cat > "$TOKEN_SH" <<'EOF'
#!/bin/bash
# Token de Azure AI Foundry para Pi. Los errores quedan en ~/.pi/azure-token.log (nunca el token).
AZ="$HOME/.azure-cli-env/bin/az"
LOG="$HOME/.pi/azure-token.log"
[ -n "${REQUESTS_CA_BUNDLE:-}" ] || { [ -n "${NODE_EXTRA_CA_CERTS:-}" ] && export REQUESTS_CA_BUNDLE="$NODE_EXTRA_CA_CERTS"; }
echo "--- $(date '+%F %T') pid=$$" >> "$LOG"
TOKEN=$("$AZ" account get-access-token --resource https://ai.azure.com --query accessToken -o tsv 2>>"$LOG")
[ -n "$TOKEN" ] || TOKEN=$("$AZ" account get-access-token --resource https://cognitiveservices.azure.com --query accessToken -o tsv 2>>"$LOG")
if [ -z "$TOKEN" ]; then echo "SIN TOKEN (prueba: az login)" >> "$LOG"; exit 1; fi
echo "OK" >> "$LOG"
printf '%s' "$TOKEN"
EOF
chmod 700 "$TOKEN_SH"
ok "$TOKEN_SH"

echo "== Proveedor en Pi ($MODELS)"
mkdir -p "$(dirname "$MODELS")"
[ -f "$MODELS" ] && cp "$MODELS" "$MODELS.bak.$(date +%Y%m%d%H%M%S)"
PROVEEDOR="$PROVEEDOR" BASE_URL="$BASE_URL" TOKEN_SH="$TOKEN_SH" MODELOS_JSON="$MODELOS_JSON" MODELS="$MODELS" node -e '
  const fs = require("fs");
  const f = process.env.MODELS;
  let cfg = {};
  if (fs.existsSync(f)) {
    try { cfg = JSON.parse(fs.readFileSync(f, "utf8")); }
    catch (e) { console.error("  [!!] models.json no es JSON válido; no lo toco"); process.exit(1); }
  }
  cfg.providers = cfg.providers || {};
  const prev = cfg.providers[process.env.PROVEEDOR] || {};
  cfg.providers[process.env.PROVEEDOR] = {
    ...prev,
    baseUrl: process.env.BASE_URL,
    api: "anthropic-messages",
    apiKey: "!" + process.env.TOKEN_SH,
    authHeader: true,
    models: JSON.parse(process.env.MODELOS_JSON),
  };
  fs.writeFileSync(f, JSON.stringify(cfg, null, 2) + "\n");
' && ok "proveedor $PROVEEDOR configurado (copia de seguridad del anterior junto al fichero)" || exit 1

echo "== Sesión de Azure"
if "$TOKEN_SH" >/dev/null 2>&1; then
  ok "ya tienes sesión: $("$AZ" account show --query user.name -o tsv 2>/dev/null)"
else
  echo "  Se abrirá el navegador para entrar con tu cuenta de Mutua…"
  "$AZ" login --tenant "$TENANT" --scope "https://ai.azure.com/.default" >/dev/null || { mal "az login falló"; exit 1; }
  "$TOKEN_SH" >/dev/null 2>&1 && ok "sesión iniciada" || { mal "sigo sin token: mira ~/.pi/azure-token.log"; exit 1; }
fi

echo "== Prueba con Foundry"
RESP=$(pi --model "$PROVEEDOR/claude-sonnet-4-6" -p "Responde solo: OK" --no-session 2>&1 | tail -3)
case "$RESP" in
  *OK*) ok "Foundry responde" ;;
  *401*|*403*) mal "Azure rechaza el acceso (401/403): pide a un administrador acceso al recurso de Foundry" ;;
  *) mal "respuesta inesperada: $RESP" ;;
esac

echo
echo "Listo. Modelos: $PROVEEDOR/claude-opus-5-5, $PROVEEDOR/claude-sonnet-4-6 y $PROVEEDOR/claude-haiku-4-5."
