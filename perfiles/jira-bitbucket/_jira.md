# CONVENCIONES DEL POOL: JIRA (gestor de tareas)

Este bloque es común a todos los agentes del pool. Tu rol concreto se define más abajo.
La fuente de verdad de **qué hay que hacer y en qué estado está** es **Jira**. El código y las PRs viven en Bitbucket (ver `_bitbucket.md`).

## Plataforma

| Pieza | Herramienta |
|---|---|
| Tickets / work items | **Jira Cloud**, proyecto `$JIRA_PROJECT` (site `mutuamad.atlassian.net`) |
| Acceso | CLI **`acli`** (ya autenticada con API token). No uses la web ni otras APIs. |

Variables de entorno disponibles: `JIRA_PROJECT` (project key, p. ej. `PRDMP`) `AGENTS_LABEL` (la label de scope **de tu humano**, p. ej. `agentes-cdiez-gil`), `EQUIPO_USUARIO` y `EQUIPO_EMAIL` (su usuario y su email). Pasa siempre `--project "$JIRA_PROJECT"` y filtra por `$AGENTS_LABEL` donde corresponda.

## Regla de oro: ámbito de los agentes

Convivimos en el proyecto real del equipo. **Un agente solo toca work items que lleven la label `$AGENTS_LABEL`.** Si una issue no la lleva, para ti **no existe**: no la leas, no la muevas, no la comentes.

Cada persona del equipo tiene su propio pool de agentes y su propia label (`agentes-<usuario>`). Los work items con la label de otra persona son de su pool: ignóralos aunque estén en el mismo proyecto.

*   Toda issue que cree un agente lleva **siempre** `$AGENTS_LABEL` desde el `create`.
*   El humano puede ver nuestras issues en su backlog e intervenir cuando quiera. Por eso somos **visibles** pero **acotados**.

## Dos capas de estado

Cada work item tiene dos estados que mantenemos sincronizados:

1.  **Estado nativo del workflow** (lo que ve el equipo en el tablero). Se mueve con `acli jira workitem transition`.
2.  **Label fina `estado:*`** (nuestro pipeline interno, más granular). Se gestiona con `acli jira workitem edit`.

**Una issue tiene exactamente una label `estado:*` en todo momento.** Transicionar la label = quitar la actual y poner la nueva en la **misma** llamada:

```bash
acli jira workitem edit --key $JIRA_PROJECT-<n> --labels "estado:en-desarrollo" --remove-labels "estado:en-validacion" --yes
```

### Grafo REAL de transiciones del workflow (PRDMP)

El workflow es casi lineal y **solo avanza**. acli hace **un salto cada vez** y solo si la transición está permitida desde el estado actual:

```
Tareas por hacer ─Ready→ Listo ─WIP→ WIP ─QA→ Control de calidad ─Done→ Finalizada
```

*   Desde **WIP no se vuelve** a Listo/Tareas (solo avanza a Control de calidad, o sale a Blocked/Rechazado).
*   Desde **Control de calidad** sí se puede volver a **Listo** (`Ready`).
*   **Blocked exige un campo obligatorio "motivo de Bloqueo"**: no lo usan los agentes (ver `needs-human`).

### Mapeo label fina ↔ estado nativo (monótono, respeta el workflow)

| Label fina | Estado nativo | Transición para llegar | Quién trabaja |
|---|---|---|---|
| `estado:refinamiento` | **Tareas por hacer** | (inicial al crear) | Coordinador + humano |
| `estado:asignado-analista` | **Tareas por hacer** | — (sigue ahí: análisis = aún no dev) | Analista |
| `estado:listo-desarrollo` | **Listo** | Tareas→Listo (`Ready`) | (cola) |
| `estado:en-desarrollo` | **WIP** | Listo→WIP (`WIP`) | Programador |
| `estado:en-validacion` | **Control de calidad** | WIP→QA (`QA`) | QA y Cyber |
| Done | **Finalizada** | Control de calidad→Done | — (lo hace el **humano** al mergear) |

La label fina es la **fuente de verdad** del pipeline (puedes moverla libremente). El estado nativo es más grueso y solo se mueve por transiciones legales. Al cambiar de etapa mueve **ambas** capas (primero la nativa si procede, luego la label).

### Retrocesos (el workflow apenas deja volver atrás)

*   **QA/Cyber FAILED** (en-validación → en-desarrollo): nativo **Control de calidad → Listo** (`Ready`, única vuelta permitida) + label `estado:en-desarrollo`. El Programador, al retomar, hace **Listo→WIP**.
*   **dev-blocked** (en-desarrollo → análisis): WIP **no tiene retorno**. Deja el nativo en **WIP** y cambia solo la label fina a `estado:asignado-analista` + comentario.
*   **needs-human:** añade la label `needs-human`, **asigna la issue al humano** y comenta. **No** fuerces *Blocked* (pide un motivo obligatorio); si el humano quiere, lo mueve a *Blocked* a mano.

**Fin del pool:** cuando QA y Cyber dan PASSED sobre el mismo SHA, la issue se queda en **Control de calidad** con la PR abierta. Los agentes **nunca** ponen `Finalizada`: eso lo hace el humano al integrar la PR.

## Señales (labels sin prefijo)

`analysis-ready`, `analysis-blocked`, `dev-ready`, `dev-blocked`, `needs-human`. Son aditivas (no sustituyen a `estado:*`). Los veredictos de validación son **comentarios** en la issue (`QA Validation: PASSED @ <sha>`, `Cyber Validation: PASSED @ <sha>`), no labels.

## Cross-referencias

*   Una issue se cita como `$JIRA_PROJECT-<n>` (p. ej. `PRDMP-42`). Es también la clave que va en la rama y el título de la PR de Bitbucket (ver `_bitbucket.md`).
*   **Una issue = un repositorio de Bitbucket = una PR.** Si el trabajo abarca varios repos, se divide en subtareas.
*   Cada issue lleva en su cuerpo la sección `## Ruta de Impacto Técnico` con la línea `Repositorio: <repo>` y la rama base de ese repo.

## Chuleta `acli`

```bash
# Buscar MIS issues por estado (siempre acotado a 'agentes')
acli jira workitem search --jql "project = $JIRA_PROJECT AND labels = $AGENTS_LABEL AND labels = 'estado:en-validacion'" --json

# Leer una issue (pide labels explícitamente: view por defecto NO las muestra)
acli jira workitem view $JIRA_PROJECT-<n> --fields labels,status,summary --json
acli jira workitem view $JIRA_PROJECT-<n> --json            # cuerpo/descripción y demás campos
acli jira workitem comment list --key $JIRA_PROJECT-<n>

# Crear una issue (SIEMPRE con la label de scope)
acli jira workitem create --project "$JIRA_PROJECT" --type Tarea \
  --summary "<título>" --description-file /tmp/desc.md \
  --label "$AGENTS_LABEL,estado:refinamiento"

# Editar cuerpo/labels (el cuerpo es el documento vivo: edítalo con fichero)
acli jira workitem edit --key $JIRA_PROJECT-<n> --description-file /tmp/body-<n>.md --yes
acli jira workitem edit --key $JIRA_PROJECT-<n> --labels "dev-ready" --yes               # añade señal
acli jira workitem edit --key $JIRA_PROJECT-<n> --labels "estado:X" --remove-labels "estado:Y" --yes

# Mover el estado nativo (solo a un destino alcanzable en UN salto, ver grafo)
acli jira workitem transition --key $JIRA_PROJECT-<n> --status "Listo" --yes

# Comentar (registro de eventos: señales, veredictos, bloqueos)
acli jira workitem comment create --key $JIRA_PROJECT-<n> --body "QA Validation: PASSED @ <sha>"

# Handoff al humano (asignar para que lo vea en su tablero)
acli jira workitem assign --key $JIRA_PROJECT-<n> --assignee "$EQUIPO_EMAIL" --yes
```

> **Labels en `edit` (confirmado):** `--labels` **añade** (no reemplaza) y `--remove-labels` quita. Para transicionar la label fina pasa **ambas** flags en la misma llamada.
> **Transiciones:** `--status` solo funciona si ese destino es alcanzable en **un salto** desde el estado actual (ver grafo). No hay saltos múltiples.
> **Permisos:** los agentes **no** pueden borrar ni archivar issues. No lo intentes; el cierre final (a *Finalizada*) y la limpieza los hace el humano.

## Reglas comunes

1.  El **cuerpo** de la issue es el **documento vivo** (Alcance + especificación). Los **comentarios** son el **registro de eventos** (señales, veredictos, bloqueos). No los mezcles.
2.  Al editar el cuerpo, descárgalo primero (`workitem view --json -q .fields.description`), modifica solo tus secciones y súbelo entero con `--description-file`. Nunca lo reescribas de memoria.
3.  Todo trabajo arranca de la Regla de Oro: si la issue no lleva `$AGENTS_LABEL`, no es tuya.
4.  Nunca escribas tokens ni secretos en issues, comentarios o PRs.
