#!/bin/bash
# Prepara un repo para el equipo de agentes (pi-equipo + T3) y lo deja en el catálogo.
#
# Uso:
#   nuevo-proyecto.sh <carpeta> [opciones]
#
#   <carpeta>             nombre dentro de ~/Projects o ruta completa a un repo git
#   --repo owner/nombre   repo de GitHub (por defecto: el remoto origin)
#   --jira CLAVE          proyecto de Jira (tareas en Jira en lugar de GitHub Issues)
#   --sistema nombre      sistema al que pertenece en el catálogo (opcional)
#   --tipo tipo           service | website | library | tool (por defecto: service)
#   --descripcion "..."   descripción corta para el catálogo
#   --sin-commit          no hace commit ni push
#
# Qué hace (sin sobrescribir nada que ya exista):
#   .pi/proyecto.env, .gitignore, catalog-info.yaml (Backstage), AGENTS.md (esqueleto),
#   etiquetas del flujo en GitHub, migración agentes -> agentes-<usuario>,
#   y commit + push de esos ficheros si estás en main/master.
set -u

ok()  { echo "  [ok] $*"; }
avi() { echo "  [!!] $*"; }
uso() { sed -n '3,19p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

[ $# -ge 1 ] || uso
CARPETA="$1"; shift
REPO=""; JIRA=""; SISTEMA=""; TIPO="service"; DESC=""; COMMIT=1
while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    --jira) JIRA="$2"; shift 2 ;;
    --sistema) SISTEMA="$2"; shift 2 ;;
    --tipo) TIPO="$2"; shift 2 ;;
    --descripcion) DESC="$2"; shift 2 ;;
    --sin-commit) COMMIT=0; shift ;;
    -h|--help) uso ;;
    *) echo "Opción desconocida: $1"; uso ;;
  esac
done

case "$CARPETA" in /*|~*) DIR="$CARPETA" ;; *) DIR="$HOME/Projects/$CARPETA" ;; esac
[ -d "$DIR/.git" ] || [ -f "$DIR/.git" ] || { echo "[-] $DIR no es un repo git"; exit 1; }
NOMBRE_DIR="$(basename "$DIR")"

if [ -z "$REPO" ]; then
  REPO=$(git -C "$DIR" remote get-url origin 2>/dev/null | sed -E 's#^(https://|git@)github\.com[:/]##; s#\.git$##')
fi
case "$REPO" in */*) ;; *) echo "[-] No sé el repo de GitHub: usa --repo owner/nombre"; exit 1 ;; esac

USUARIO="${EQUIPO_USUARIO:-$(gh api user --jq .login 2>/dev/null)}"
[ -n "$USUARIO" ] || { echo "[-] gh no está autenticado (gh auth login)"; exit 1; }

echo "== $NOMBRE_DIR ($REPO)"
NUEVOS=""

# --- .pi/proyecto.env
mkdir -p "$DIR/.pi"
if [ -f "$DIR/.pi/proyecto.env" ]; then
  ok ".pi/proyecto.env ya existe (no lo toco)"
else
  if [ -n "$JIRA" ]; then
    COMUNES="_jira.md,_github.md,_t3.md"
    printf 'JIRA_PROJECT=%s\nGITHUB_REPO=%s\nAGENTS_LABEL=agentes-${EQUIPO_USUARIO}\nEQUIPO_COMUNES=%s\n' "$JIRA" "$REPO" "$COMUNES" > "$DIR/.pi/proyecto.env"
  else
    COMUNES="_github_issues.md,_github.md,_t3.md"
    printf 'GITHUB_REPO=%s\nAGENTS_LABEL=agentes-${EQUIPO_USUARIO}\nEQUIPO_COMUNES=%s\n' "$REPO" "$COMUNES" > "$DIR/.pi/proyecto.env"
  fi
  NUEVOS="$NUEVOS .pi/proyecto.env"; ok ".pi/proyecto.env creado"
fi

# --- .gitignore
touch "$DIR/.gitignore"
CAMBIO_GI=0
for l in '.pi/alcance.txt' 'graphify-out/'; do
  grep -qxF "$l" "$DIR/.gitignore" || { printf '%s\n' "$l" >> "$DIR/.gitignore"; CAMBIO_GI=1; }
done
[ $CAMBIO_GI = 1 ] && { NUEVOS="$NUEVOS .gitignore"; ok ".gitignore actualizado"; } || ok ".gitignore ya estaba"

# --- catalog-info.yaml (Backstage)
if [ -f "$DIR/catalog-info.yaml" ]; then
  ok "catalog-info.yaml ya existe (no lo toco)"
else
  SLUG=$(echo "${REPO#*/}" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+|-+$//g')
  [ -n "$DESC" ] || DESC="$NOMBRE_DIR"
  {
    echo "apiVersion: backstage.io/v1alpha1"
    echo "kind: Component"
    echo "metadata:"
    echo "  name: $SLUG"
    echo "  title: $NOMBRE_DIR"
    echo "  description: \"$(echo "$DESC" | sed 's/"/\\"/g')\""
    echo "  annotations:"
    echo "    github.com/project-slug: $REPO"
    [ -n "$JIRA" ] && echo "    jira/project-key: $JIRA"
    [ -f "$DIR/mkdocs.yml" ] && echo "    backstage.io/techdocs-ref: dir:."
    echo "  tags:"
    echo "    - agentes"
    echo "spec:"
    echo "  type: $TIPO"
    echo "  lifecycle: experimental"
    echo "  owner: user:$USUARIO"
    [ -n "$SISTEMA" ] && echo "  system: $SISTEMA"
  } > "$DIR/catalog-info.yaml"
  NUEVOS="$NUEVOS catalog-info.yaml"; ok "catalog-info.yaml creado (revisa descripción, tipo y sistema)"
fi

# --- AGENTS.md (esqueleto)
if [ -f "$DIR/AGENTS.md" ]; then
  ok "AGENTS.md ya existe (no lo toco)"
else
  cat > "$DIR/AGENTS.md" <<EOF
# $NOMBRE_DIR

$DESC

## Cómo trabajar en este repo
- Instalar: <!-- p. ej. npm install -->
- Arrancar en local: <!-- p. ej. npm run dev -->
- Tests / lint / build: <!-- p. ej. npm test, npm run lint, npm run build -->
- Si arrancas un servidor de desarrollo para probar, páralo antes de terminar.

## Arquitectura
<!-- Piezas principales y dónde está cada cosa. Si hay DESIGN.md, enlázalo aquí. -->

## Código de referencia (solo lectura)
<!-- Otros repos que se pueden leer pero nunca modificar, con una línea de qué es cada uno. -->
EOF
  NUEVOS="$NUEVOS AGENTS.md"; ok "AGENTS.md creado (esqueleto: rellénalo o pídeselo al coordinador)"
fi

# --- Etiquetas en GitHub
ETIQUETAS="agentes-$USUARIO estado:refinamiento estado:asignado-analista estado:listo-desarrollo estado:en-desarrollo estado:en-validacion analysis-ready analysis-blocked dev-ready dev-blocked needs-human"
FALLOS=0
for l in $ETIQUETAS; do gh label create "$l" -R "$REPO" --force >/dev/null 2>&1 || FALLOS=$((FALLOS+1)); done
[ $FALLOS = 0 ] && ok "etiquetas del flujo en $REPO" || avi "$FALLOS etiquetas no se pudieron crear en $REPO"
N=0
for i in $(gh issue list -R "$REPO" --label agentes --state all --limit 500 --json number -q '.[].number' 2>/dev/null); do
  gh issue edit "$i" -R "$REPO" --add-label "agentes-$USUARIO" >/dev/null 2>&1 && N=$((N+1))
done
[ $N -gt 0 ] && ok "$N issues migrados a agentes-$USUARIO"

# --- Commit y push (solo los ficheros de este script)
if [ $COMMIT = 0 ] || [ -z "$NUEVOS" ]; then
  [ -z "$NUEVOS" ] && ok "nada nuevo que subir"
else
  RAMA=$(git -C "$DIR" branch --show-current)
  if [ "$RAMA" = main ] || [ "$RAMA" = master ]; then
    # shellcheck disable=SC2086
    git -C "$DIR" add $NUEVOS
    # shellcheck disable=SC2086
    if git -C "$DIR" commit -q -m "Configuración del equipo de agentes y catálogo" -- $NUEVOS; then
      if git -C "$DIR" pull -q --rebase --autostash && git -C "$DIR" push -q; then ok "commit y push en $RAMA"
      else avi "commit hecho, pero el push falló: revísalo con 'git -C $DIR status'"; fi
    fi
  else
    avi "estás en la rama '$RAMA': sube$NUEVOS cuando vuelvas a main"
  fi
fi

echo
echo "  Para T3 (Add project):  $DIR"
