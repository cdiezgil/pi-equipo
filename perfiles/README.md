# factoria-agentes

Roles, convenciones y scripts del **equipo de agentes** (coordinador, analista, programador, cyber y qa) para trabajar con [Pi](https://pi.dev) + [T3 Code](https://t3.codes) y la extensión **pi-equipo**.

## Qué hay aquí

| Carpeta | Para qué |
|---|---|
| `jira-bitbucket/` | Perfil para proyectos con tareas en **Jira** y código en **Bitbucket** (el del equipo) |
| `github/` | Perfil para proyectos con tareas en **GitHub Issues** y código en GitHub |
| `scripts/` | Instalación y utilidades |

Cada perfil tiene un `<rol>.md` por rol, unas convenciones comunes (`_*.md`) que se añaden a todos los roles, y un `equipo.json` con el modelo, el razonamiento y qué puede escribir cada rol. `_t3.md` adapta los avisos de tmux (`avisar.sh`) a T3: el coordinador lanza cada rol en un hilo con `delegate_task` y se despierta cuando termina.

## Instalación (una vez por persona)

1. Pon en `~/Projects` las carpetas `factoria-agentes` (este repo) y `pi-equipo`.
2. Asegúrate de tener Node.js 24 con nvm y, para Jira, `acli` y `~/.bitbucket_token`.
3. Ten una suscripción de Claude (Pro o Max) a tu nombre.
4. Ejecuta:
   ```bash
   bash ~/Projects/factoria-agentes/scripts/instalar_equipo.sh
   ```
   Instala Pi, pi-equipo y T3 sin sudo ni brew, configura los certificados de la empresa y tu identidad (`agentes-<usuario>`), y crea los comandos `equipo` y `nuevo-proyecto`.

5. Conecta tu cuenta de Claude: abre `pi`, escribe `/login`, elige **Anthropic** e inicia sesión en el navegador. Pi guarda y renueva la sesión; no hay claves que gestionar. Comprobación: `pi auth check --provider anthropic`.

Opciones (`--perfil`, `--actualizar`…), qué toca en tu máquina, problemas habituales y cómo actualizar o desinstalar: [INSTALACION.md](INSTALACION.md).

## Uso

```bash
nuevo-proyecto mi-pool --perfil jira-bitbucket --jira PRDMP     # una vez por proyecto
cd ~/Projects/mi-pool && equipo                                  # arranca T3
```

En T3: abre un hilo con Pi, `/rol coordinador`, cuéntale la feature y dale el OK. A partir de ahí el coordinador lanza al resto. Tú solo intervienes en `needs-human` y al integrar el PR validado.

## Reglas del equipo

- **Cada persona tiene su etiqueta** (`agentes-<usuario>`): tus agentes solo ven tus tareas.
- **Los agentes actúan con tu identidad** (Jira, Bitbucket y tu suscripción de Claude): todo lo que hagan queda a tu nombre.
- **Nadie salvo el humano integra**: los agentes terminan en un PR validado por QA y Cyber.
- **Los prompts se cambian por PR** en este repo, revisados por el equipo.
