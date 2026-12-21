# Guion: Programación con agentes (1 hora)

Del LLM a un equipo de agentes, con **Pi** como harness y **T3 Code** como orquestador. Basado en la presentación `Programación con agentes.pptx` (24 diapositivas).

**Cambio respecto a la versión anterior:** el modelo ya no se conecta por Azure. Cada persona usa **su suscripción de Claude (Pro o Max)** directamente desde Pi con `/login`. Afecta a la preparación previa, a la diapositiva 11 (el modelo es intercambiable) y al cierre (diapositiva 24).

## Idea de la hora

Tres ideas, en este orden: **contexto** (el modelo solo sabe lo que tiene delante), **bucle** (un agente es un `while`; el harness ejecuta y pone límites) y **verificación** (diff, tests, issue; nunca lo que el agente dice que ha hecho).

| Min | Bloque | Diapositivas |
|---|---|---|
| 0–5 | Apertura y demo sin explicar | 1–3 |
| 5–15 | 1 · El modelo | 4–7 |
| 15–25 | 2 · El contexto | 8–9 |
| 25–35 | 3 · El agente | 10–12 |
| 35–45 | 4 · La memoria | 13–16 |
| 45–60 | 5 · El equipo, demo y cierre | 17–24 |

## Antes de la sesión (checklist del ponente)

- [ ] Tu sesión de Claude activa en Pi: `pi auth check --provider anthropic` debe responder bien. Si no, abre `pi` y haz `/login` → Anthropic.
- [ ] Revisa tu límite de uso de la suscripción: la demo del equipo lanza varios hilos a la vez y gasta más que un chat normal. Si te quedas corto, usa Sonnet en los hilos hijos.
- [ ] Demo 1 (un solo agente) y demo 2 (el equipo en T3) **grabadas** como plan B. La demo 2 es la que más puede fallar.
- [ ] Repo de demo con un test que falla, un issue preparado y worktree limpio.
- [ ] `pi-equipo` clonado e instalado (`scripts/instalar_equipo.sh`; los perfiles van dentro del mismo repo) y `equipo` arrancando T3 en el repo de demo.
- [ ] Dentro de Pi, `/rol` lista los cinco roles.

**Para los asistentes** (se lo mandas antes, o se hace al final): suscripción de Claude propia, Node 24 con nvm, clonar `pi-equipo` y ejecutar `scripts/instalar_equipo.sh` (guía en `INSTALACION.md`). No hace falta nada de Azure ni claves.

---

## 0 · Apertura (min 0–5) · diapositivas 1–3

**Diap. 1 · Portada (1 min).** «En una hora vais a entender qué es un agente y cómo vamos a trabajar con ellos.» Señala el `while` de la portada: es toda la sesión. Avisa de que al terminar tendrán acceso al repo de GitHub.

**Diap. 2 · La hora de hoy (1 min).** Seis bloques, de la función al equipo. Si solo se llevan una idea, que sea la ventana de contexto. No se entra en la configuración del stack: está en el repo.

**Diap. 3 · Demo en directo (3 min).** Un solo agente en Pi resuelve un test que falla. Pi ya está conectado a tu cuenta de Claude. **No expliques nada mientras trabaja**: que lean lo que hace (lee ficheros, busca, edita, ejecuta tests). Cierra con: «Ahora vamos a desmontar lo que acabáis de ver.»

## 1 · El modelo (min 5–15) · diapositivas 4–7

**Diap. 4 · Una función (3 min).** `f(texto) → siguiente token`. Se llama en bucle, añadiendo cada token. Todo lo que parece inteligencia sale de ahí. Desmonta la idea de que «el modelo sabe» o «se acuerda».

**Diap. 5 · Sin memoria (3 min).** Cada llamada recibe todo el historial. La «memoria» del chat es el cliente reenviando la conversación. Consecuencias: cada vuelta es más cara y más lenta, y lo que no se reenvía desaparece.

**Diap. 6 · Plausible, no correcto (3 min).** Alucina, no es determinista y razonar son más tokens. Cuando tiene el dato, suena bien y es correcto; cuando no, suena igual de bien y es falso. Por eso se verifica con tests. En pi-equipo cada rol tiene su nivel de razonamiento (analista y programador en alto, coordinador en medio): calidad frente a coste y tiempo.

**Diap. 7 · La imagen (1 min).** Un ingeniero brillante con amnesia total cada mañana. Lo que tiene encima de la mesa es el contexto; la nota de cada mañana es `AGENTS.md`; si contratas a varios, se comunican por escrito.

## 2 · El contexto (min 15–25) · diapositivas 8–9

**Diap. 8 · La RAM del modelo (6 min).** La diapositiva más importante. Contexto = system prompt + `AGENTS.md` + definición de herramientas + conversación + salida de cada comando y fichero leído. Si un dato no está, para el modelo no existe, aunque esté en el repo. Demo opcional: el contador de tokens de Pi mientras el agente lee ficheros.

**Diap. 9 · Gestionarlo es el trabajo (4 min).** Es finita y se degrada, cada token se paga, compactar es perder. Error típico: la sesión eterna. Mejor cerrar, escribir lo aprendido (issue o `AGENTS.md`) y abrir sesión limpia. Esto es la razón de fondo de tener varios agentes.

## 3 · El agente (min 25–35) · diapositivas 10–12

**Diap. 10 · Un bucle (4 min).** Dibújalo en la pizarra. El modelo responde con texto; a veces es «quiero ejecutar `grep foo`». El harness lo ejecuta, mete la salida en el contexto y vuelve a llamar. Vuelve a la demo del inicio: cada línea era una vuelta. «El modelo no ejecuta nada: pide.»

**Diap. 11 · El harness (3 min).** El modelo es intercambiable; el harness es lo que estandarizamos. Claude Code, Codex, Cursor o Pi son harnesses. Elegimos Pi porque es pequeño, extensible y nos deja meter las reglas como código.

> **Esto cambia respecto a la versión anterior.** Cuenta cómo se conecta el modelo, en 30 segundos:
> «Pi no trae el modelo dentro: se conecta a él. Yo lo he conectado a mi cuenta de Claude. En Pi se hace con `/login`, eliges Anthropic, te abre el navegador, inicias sesión y ya está. Cada uno usa su propia suscripción: no hay claves que compartir ni infraestructura que montar. Y como el modelo es una pieza, mañana puedes conectar otro sin cambiar tu forma de trabajar.»
>
> Si quieres, hazlo en directo: `/login` → Anthropic → navegador. Tarda menos de un minuto.

**Diap. 12 · Un rol (3 min).** `roles/revisor.md` (rol de serie) son unas 15 líneas. En los perfiles del equipo el equivalente es `qa.md`, bastante más largo. Arriba (herramientas y permisos) lo aplica el código: el revisor no tiene `edit` ni `write`. Abajo (quién es y cómo trabaja) es una sugerencia que el modelo seguirá casi siempre. «Lo que se aplica» frente a «lo que se pide»: vuelve al final.

## 4 · La memoria (min 35–45) · diapositivas 13–16

**Diap. 13 · AGENTS.md (3 min).** La nota de cada mañana. Se carga al empezar cada sesión, así que cada línea tiene que ganarse el sitio. Sí: comandos, convenciones, trampas, un mapa corto. No: lo que el modelo ya sabe o descubre leyendo. Si el agente falla dos veces en lo mismo, añade una línea.

**Diap. 14 · Un AGENTS.md real (2 min).** Ejemplo recortado del canal de clientes: dónde está el agente, qué puede leer pero no modificar y cómo trabajar. No explica React ni la arquitectura.

**Diap. 15 · Las capas (3 min).** Harness → proyecto → rol → tarea. Cambian a distinto ritmo. Las skills resuelven el problema del contexto: un índice de una línea por skill, y el detalle se carga cuando hace falta.

**Diap. 16 · La salida de emergencia (2 min).** Si no le dices qué hacer cuando falta información, se la inventa. «Pregunta, para, escala al humano.» El analista pasa el issue a `dependiente-humano` en lugar de adivinar.

## 5 · El equipo (min 45–60) · diapositivas 17–24

**Diap. 17 · Para qué (1 min).** Varios agentes no es para ir más rápido: es para tener el contexto limpio. El que lleva una hora implementando da por buenas sus decisiones. Uno nuevo, con la especificación y el diff, revisa con ojos frescos.

**Diap. 18 · Cinco roles y un issue (2 min).** Coordinador (contigo) → analista (spec y alcance) → programador (código y PR) → revisor (`qa` en los perfiles del equipo) y cyber a la vez. Tres vueltas máximo; después, al humano. Estados: `analisis` → `desarrollo` → `validacion` → `listo`.

**Diap. 19 · No comparten memoria (2 min).** Todo va al issue. T3 orquesta: el coordinador lanza hilos con `delegate_task` y se despierta cuando terminan. El mensaje es mínimo a propósito: si añade instrucciones, acaban contradiciendo al issue. Un worktree por agente.

**Diap. 20 · El harness obliga (2 min).** Antes: bloquear `edit`/`write` fuera del alcance. Después: `git status` al acabar cada respuesta. Siempre: escalar. Sé honesto: esto es higiene, no seguridad; la seguridad real son los permisos y el modo Supervised de T3.

**Diap. 21 · Dicen que han hecho cosas que no han hecho (1 min).** El coordinador decía «he avisado al programador» sin haber llamado a ninguna herramienta. Misma causa que las alucinaciones. La verdad está en el diff, los tests y el issue.

**Diap. 22 · Demo en directo (5 min).** Un issue pequeño de principio a fin en T3. Enseña el issue a cada paso (spec, bloque `alcance`, etiqueta), los hilos hijos y el PR con las dos revisiones. Si puedes, el bloqueo: el programador intenta tocar un fichero fuera del alcance. Plan B: la grabación.

**Diap. 23 · Tres ideas (1 min).** Contexto, bucle, verificación. Todo lo demás son formas de aplicarlas.

**Diap. 24 · Cómo empezar (1 min + preguntas).**
1. Os doy acceso al repo de GitHub.
2. **Conectad vuestra cuenta de Claude en Pi:** `pi` → `/login` → Anthropic. Con vuestra propia suscripción.
3. Empezad con un solo agente y tareas pequeñas.
4. Revisad cada diff como el de un junior muy rápido.
5. Cuando funcione bien, pasad al equipo: el equipo es el destino, no el punto de partida.

---

## Preguntas que suelen salir

- **¿Cuánto gasta?** Va contra el límite de vuestra suscripción de Claude. Un solo agente gasta poco; el equipo completo gasta bastante más, y por eso se empieza con uno.
- **¿Puedo usar otro modelo?** Sí: el modelo es intercambiable. Con `/login` o `/model` en Pi se cambia sin tocar el equipo.
- **¿Se ve mi código por usar la suscripción?** Aplica la política de datos de vuestro plan de Claude. Si el repo tiene restricciones, consultadlo antes de conectarlo.
- **¿Y si me quedo sin límite a mitad?** Se espera a que se renueve o se cambia de modelo; el trabajo sigue en el issue, así que no se pierde nada.
