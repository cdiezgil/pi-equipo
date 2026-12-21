# CONVENCIONES DEL POOL: BITBUCKET (código y Pull Requests)

Este bloque es común a todos los agentes. El **qué/estado** vive en Jira (`_jira.md`); aquí vive el **código**.

## Plataforma y reparto de herramientas

| Operación | Herramienta |
|---|---|
| Clonar, ramas, commit, push, checkout, **diff** | **git** (credenciales en el llavero de macOS; no hace falta token) |
| **Revisar de verdad** (ejecutar tests/lint/build de una PR) | **git** en local (ver QA/Cyber) |
| Crear / leer / comentar una **PR** | **REST** de Bitbucket con `curl` (lo único que git no sabe hacer) |

Variables de entorno: `BB_WORKSPACE` (`mutuamm`). El token para la API está en `~/.bitbucket_token` (scopes de repository + pullrequest). git usa el llavero, no el token.

Helper para las llamadas REST (Bearer):
```bash
BB_TOKEN=$(cat ~/.bitbucket_token)
bbapi() { curl -s -H "Authorization: Bearer $BB_TOKEN" "$@"; }
API="https://api.bitbucket.org/2.0/repositories/$BB_WORKSPACE"
```

## Identidad

Los agentes operan con el token/credenciales personales de su humano (`$EQUIPO_USUARIO`, token en `~/.bitbucket_token`). **El humano nunca hace push:** por tanto, toda rama, commit, push o PR con esa identidad es obra de un agente. No hay cuenta bot todavía.

## Ramas

*   Convención propia, identificable y separada de la del equipo (`feature/*`, `bugfix/*`):
    **`agents/<JIRA-KEY>-<slug>`**  (p. ej. `agents/PRDMP-42-traspaso-mapper`).
*   Nunca empujes a ramas del equipo (`develop`, `master`, `main`, `feature/*`...). Solo a tu rama `agents/*`.

## Rama base de la PR (detectar, no asumir)

La rama base **no es igual en todos los repos** y **no coincide necesariamente con `mainbranch`**. Determínala así, por repo, en este orden:

1.  Si existe `develop` en el remoto → la base es `develop`.
2.  Si no, usa `master`; si tampoco, `main`.

```bash
git ls-remote --heads origin develop | grep -q develop && BASE=develop \
  || { git ls-remote --heads origin master | grep -q master && BASE=master || BASE=main; }
```

## El flujo MUERE en una PR validada: NUNCA se mergea

Ningún agente hace merge. El pipeline termina con la **PR abierta** y los dos veredictos (QA + Cyber) PASSED sobre el **mismo SHA de cabeza**. A partir de ahí la pelota es del **humano**, que integra a mano. Prohibido `git merge`/`push` a la rama base y prohibido cerrar/mergear la PR por API.

## Frescura: trabaja SIEMPRE sobre lo último (equipo grande, repos compartidos)

Antes de empezar cualquier tarea y antes de crear la rama, **trae lo último** de la rama base del repo. Nunca trabajes sobre un árbol de ayer:

```bash
cd <repo>
git fetch origin
git switch "$BASE" && git pull --ff-only        # o, si vas a ramificar, basta fetch: origin/$BASE ya está al día
```

*   El **programador** crea `agents/<KEY>-<slug>` desde `origin/$BASE` recién traído (así no arrastra un base local viejo).
*   El **analista** hace el pull de cada repo afectado **antes** de refrescar el grafo y planificar (ver su Paso 1).
*   Si el `pull --ff-only` no avanza en limpio (divergencias raras), no fuerces: es un caso para el humano.

## Chuleta git (código y revisión)

```bash
cd <repo>                                   # cada repo es un directorio propio
git fetch origin

# Programador: crear rama de trabajo desde la base detectada
git switch -c "agents/$JIRA_PROJECT-<n>-<slug>" "origin/$BASE"
# ...commits...
git push -u origin "agents/$JIRA_PROJECT-<n>-<slug>"

# QA / Cyber: traer la rama de la PR y revisarla DE VERDAD en local
git fetch origin "<rama-de-la-PR>"
git switch --detach FETCH_HEAD              # o: git checkout <headSha>
git log -1 --format=%H                      # SHA de cabeza que estás validando
git diff "origin/$BASE"...FETCH_HEAD         # el cambio real de la PR
# luego: instalar deps y ejecutar tests/lint/build del repo (ver tu rol)
```

## Chuleta REST de PR (`curl` Bearer)

```bash
# Crear PR (programador). Devuelve id y links.
jq -n --arg t "$JIRA_PROJECT-<n>: <título>" --arg src "agents/$JIRA_PROJECT-<n>-<slug>" \
      --arg dst "$BASE" --arg body "Resuelve $JIRA_PROJECT-<n>" \
   '{title:$t, source:{branch:{name:$src}}, destination:{branch:{name:$dst}}, description:$body, close_source_branch:true}' \
 | curl -s -X POST -H "Authorization: Bearer $BB_TOKEN" -H "Content-Type: application/json" \
     "$API/<repo>/pullrequests" -d @- | jq '{id, url:.links.html.href}'

# Listar PRs abiertas / localizar la de una rama
bbapi "$API/<repo>/pullrequests?state=OPEN&q=source.branch.name=\"agents/$JIRA_PROJECT-<n>-<slug>\"" \
  | jq '.values[] | {id, title, state, src:.source.branch.name, dst:.destination.branch.name}'

# Ver una PR y fijar su SHA de cabeza (todo tu análisis se refiere a ESE sha)
bbapi "$API/<repo>/pullrequests/<pr>" \
  | jq '{id, state, headSha:.source.commit.hash, src:.source.branch.name, dst:.destination.branch.name}'

# Ficheros cambiados / diff de la PR (para comprobar alcance)
bbapi "$API/<repo>/pullrequests/<pr>/diffstat?pagelen=100" | jq -r '.values[].new.path'
bbapi "$API/<repo>/pullrequests/<pr>/diff"                                   # diff crudo

# Comentar en la PR (opcional; el veredicto formal va en la issue de Jira)
curl -s -X POST -H "Authorization: Bearer $BB_TOKEN" -H "Content-Type: application/json" \
  "$API/<repo>/pullrequests/<pr>/comments" \
  -d "$(jq -n --arg c '<texto>' '{content:{raw:$c}}')" | jq '.id'
```

## Reglas comunes

1.  **git para el código, REST solo para la PR.** No uses la API para operaciones que git ya resuelve.
2.  Todo análisis de una PR se refiere a su **SHA de cabeza actual** (`source.commit.hash`). Si cambia, tus veredictos previos caducan.
3.  El **veredicto formal** (QA/Cyber) se escribe como comentario en la **issue de Jira** (`_jira.md`), que es la fuente de verdad del estado. El comentario en la PR es opcional.
4.  No se mergea, no se toca la rama base, no se cierra la PR. Nunca escribas tokens/secretos en código, commits, PRs o comentarios.
