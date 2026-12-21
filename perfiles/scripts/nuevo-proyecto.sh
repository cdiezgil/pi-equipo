#!/bin/bash
# Prepara un proyecto para el equipo de agentes (pi-equipo + T3).
#
# Uso:
#   nuevo-proyecto <carpeta> [opciones]
#
#   <carpeta>             nombre dentro de ~/Projects o ruta completa
#   --perfil P            github | jira-bitbucket   (por defecto: $EQUIPO_PERFIL, o github)
#   --repo owner/nombre   (github) repo de GitHub; por defecto, el remoto origin
#   --jira CLAVE          (jira-bitbucket) clave del proyecto de Jira, p. ej. PRDMP
#   --bb-workspace W      (jira-bitbucket) workspace de Bitbucket (por defecto: mutuamm)
#   --sistema nombre      sistema al que pertenece en el catálogo (opcional)
#   --tipo tipo           service | website | library | tool (por defecto: service)
#   --descripcion "..."   descripción corta para el catálogo y AGENTS.md
#   --sin-commit          no hace commit ni push
#
# github:          la carpeta es UN repo. Crea .pi/proyecto.env, .gitignore, catalog-info.yaml,
#                  AGENTS.md (esqueleto), etiquetas en GitHub y hace commit + push en main/master.
# jira-bitbucket:  la carpeta puede agrupar VARIOS repos de Bitbucket (un pool). Crea .pi/proyecto.env,
#                  AGENTS.md del pool y un catalog-info.yaml en cada repo que no lo tenga (sin commit:
#                  los repos son del equipo, súbelo tú cuando toque).
# Nunca sobrescribe ficheros que ya existan.
set -u
ok()  { echo "  [ok] $*"; }
avi() { echo "  [!!] $*"; }
uso() { sed -n '3,22p' "$0" | sed 's/^# \{0,1\}//'; exit 1; }

[ $# -ge 1 ] || uso
CARPETA="$1"; shift
PERFIL="${EQUIPO_PERFIL:-github}"; REPO=""; JIRA=""; BBW="mutuamm"; SISTEMA=""; TIPO="service"; DESC=""; COMMIT=1
while [ $# -gt 0 ]; do
  case "$1" in
    --perfil) PERFIL="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --jira) JIRA="$2"; shift 2 ;;
    --bb-workspace) BBW="$2"; shift 2 ;;
    --sistema) SISTEMA="$2"; shift 2 ;;
    --tipo) TIPO="$2"; shift 2 ;;
    --descripcion) DESC="$2"; shift 2 ;;
    --sin-commit) COMMIT=0; shift ;;
    -h|--help) uso ;;
    *) echo "Opción desconocida: $1"; uso ;;
  esac
done

case "$CARPETA" in /*|~*) DIR="$CARPETA" ;; *) DIR="$HOME/Projects/$CARPETA" ;; esac
[ -d "$DIR" ] || { echo "[-] No existe $DIR"; exit 1; }
NOMBRE="$(basename "$DIR")"
[ -n "$DESC" ] || DESC="$NOMBRE"
ES_GIT=0; { [ -d "$DIR/.git" ] || [ -f "$DIR/.git" ]; } && ES_GIT=1
USUARIO="${EQUIPO_USUARIO:-}"
[ -n "$USUARIO" ] || USUARIO=$(gh api user --jq .login 2>/dev/null)
[ -n "$USUARIO" ] || USUARIO=$(id -un)

slug() { echo "$1" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9]+/-/g; s/^-+|-+$//g'; }

catalogo() { # $1 carpeta  $2 nombre  $3 anotaciones extra (líneas)
  [ -f "$1/catalog-info.yaml" ] && { ok "$(basename "$1")/catalog-info.yaml ya existe"; return 1; }
  {
    echo "apiVersion: backstage.io/v1alpha1"
    echo "kind: Component"
    echo "metadata:"
    echo "  name: $(slug "$2")"
    echo "  title: $2"
    echo "  description: \"$(echo "$DESC" | sed 's/"/\\"/g')\""
    echo "  annotations:"
    printf '%s\n' "$3"
    [ -f "$1/mkdocs.yml" ] && echo "    backstage.io/techdocs-ref: dir:."
    echo "  tags:"
    echo "    - agentes"
    echo "spec:"
    echo "  type: $TIPO"
    echo "  lifecycle: experimental"
    echo "  owner: user:$USUARIO"
    [ -n "$SISTEMA" ] && echo "  system: $SISTEMA"
  } > "$1/catalog-info.yaml"
  ok "$(basename "$1")/catalog-info.yaml creado (revisa descripción, tipo y sistema)"
}

agents_md() {
  [ -f "$DIR/AGENTS.md" ] && { ok "AGENTS.md ya existe"; return 1; }
  cat > "$DIR/AGENTS.md" <<EOF
# $NOMBRE

$DESC

## Cómo trabajar aquí
- Instalar: <!-- p. ej. npm install -->
- Arrancar en local: <!-- p. ej. npm run dev -->
- Tests / lint / build: <!-- p. ej. npm test, npm run lint, npm run build -->
- Si arrancas un servidor de desarrollo para probar, páralo antes de terminar.

## Arquitectura
<!-- Piezas principales y dónde está cada cosa. Si hay DESIGN.md, enlázalo aquí. -->

## Código de referencia (solo lectura)
<!-- Otros repos que se pueden leer pero nunca modificar, con una línea de qué es cada uno. -->
EOF
  ok "AGENTS.md creado (esqueleto: rellénalo o pídeselo al coordinador)"
}

echo "== $NOMBRE (perfil $PERFIL)"
mkdir -p "$DIR/.pi"
NUEVOS=""

case "$PERFIL" in
github)
  [ $ES_GIT = 1 ] || { echo "[-] $DIR no es un repo git"; exit 1; }
  [ -n "$REPO" ] || REPO=$(git -C "$DIR" remote get-url origin 2>/dev/null | sed -E 's#^(https://|git@)github\.com[:/]##; s#\.git$##')
  case "$REPO" in */*) ;; *) echo "[-] No sé el repo de GitHub: usa --repo owner/nombre"; exit 1 ;; esac
  if [ -f "$DIR/.pi/proyecto.env" ]; then ok ".pi/proyecto.env ya existe"; else
    printf 'EQUIPO_PERFIL=github\nGITHUB_REPO=%s\nAGENTS_LABEL=agentes-${EQUIPO_USUARIO}\nEQUIPO_COMUNES=_github_issues.md,_github.md,_t3.md\n' "$REPO" > "$DIR/.pi/proyecto.env"
    NUEVOS="$NUEVOS .pi/proyecto.env"; ok ".pi/proyecto.env creado"; fi
  touch "$DIR/.gitignore"; G=0
  for l in '.pi/alcance.txt' 'graphify-out/'; do grep -qxF "$l" "$DIR/.gitignore" || { printf '%s\n' "$l" >> "$DIR/.gitignore"; G=1; }; done
  [ $G = 1 ] && { NUEVOS="$NUEVOS .gitignore"; ok ".gitignore actualizado"; }
  catalogo "$DIR" "$NOMBRE" "    github.com/project-slug: $REPO" && NUEVOS="$NUEVOS catalog-info.yaml"
  agents_md && NUEVOS="$NUEVOS AGENTS.md"
  F=0; for l in "agentes-$USUARIO" estado:refinamiento estado:asignado-analista estado:listo-desarrollo estado:en-desarrollo estado:en-validacion analysis-ready analysis-blocked dev-ready dev-blocked needs-human; do
    gh label create "$l" -R "$REPO" --force >/dev/null 2>&1 || F=$((F+1)); done
  [ $F = 0 ] && ok "etiquetas en $REPO" || avi "$F etiquetas no se pudieron crear en $REPO (¿gh autenticado?)"
  N=0; for i in $(gh issue list -R "$REPO" --label agentes --state all --limit 500 --json number -q '.[].number' 2>/dev/null); do
    gh issue edit "$i" -R "$REPO" --add-label "agentes-$USUARIO" >/dev/null 2>&1 && N=$((N+1)); done
  [ $N -gt 0 ] && ok "$N issues migrados a agentes-$USUARIO"
  if [ $COMMIT = 1 ] && [ -n "$NUEVOS" ]; then
    RAMA=$(git -C "$DIR" branch --show-current)
    if [ "$RAMA" = main ] || [ "$RAMA" = master ]; then
      # shellcheck disable=SC2086
      git -C "$DIR" add $NUEVOS && git -C "$DIR" commit -q -m "Configuración del equipo de agentes y catálogo" -- $NUEVOS \
        && { git -C "$DIR" pull -q --rebase --autostash && git -C "$DIR" push -q && ok "commit y push en $RAMA" || avi "commit hecho; el push falló (git -C $DIR status)"; }
    else avi "estás en la rama '$RAMA': sube$NUEVOS cuando vuelvas a main"; fi
  fi
  ;;
jira-bitbucket)
  [ -n "$JIRA" ] || { echo "[-] Falta --jira CLAVE (p. ej. --jira PRDMP)"; exit 1; }
  if [ -f "$DIR/.pi/proyecto.env" ]; then ok ".pi/proyecto.env ya existe"; else
    printf 'EQUIPO_PERFIL=jira-bitbucket\nJIRA_PROJECT=%s\nBB_WORKSPACE=%s\nAGENTS_LABEL=agentes-${EQUIPO_USUARIO}\nEQUIPO_COMUNES=_jira.md,_bitbucket.md,_t3.md\n' "$JIRA" "$BBW" > "$DIR/.pi/proyecto.env"
    ok ".pi/proyecto.env creado"; fi
  agents_md
  if [ $ES_GIT = 1 ]; then
    for l in '.pi/alcance.txt' 'graphify-out/'; do grep -qxF "$l" "$DIR/.gitignore" 2>/dev/null || printf '%s\n' "$l" >> "$DIR/.gitignore"; done
    R=$(git -C "$DIR" remote get-url origin 2>/dev/null | sed -E 's#.*bitbucket\.org[:/]##; s#\.git$##')
    catalogo "$DIR" "$NOMBRE" "    bitbucket.org/project-slug: $R
    jira/project-key: $JIRA"
  else
    SUBS=0
    for sub in "$DIR"/*/; do
      sub="${sub%/}"; { [ -d "$sub/.git" ] || [ -f "$sub/.git" ]; } || continue
      SUBS=$((SUBS+1))
      R=$(git -C "$sub" remote get-url origin 2>/dev/null | sed -E 's#.*bitbucket\.org[:/]##; s#\.git$##')
      catalogo "$sub" "$(basename "$sub")" "    bitbucket.org/project-slug: ${R:-$BBW/$(basename "$sub")}
    jira/project-key: $JIRA"
    done
    ok "pool con $SUBS repos"
  fi
  avi "los ficheros nuevos de los repos de Bitbucket no se suben solos: haz commit cuando toque"
  ;;
*) echo "[-] Perfil desconocido: $PERFIL"; exit 1 ;;
esac

echo
echo "  Para T3 (Add project):  $DIR"
