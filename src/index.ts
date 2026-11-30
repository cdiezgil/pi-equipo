/**
 * pi-equipo: roles y alcance de ficheros para trabajar con varios agentes Pi
 * (coordinador, analista, programador, validación cyber, revisión de código).
 *
 * Cómo se elige el rol de una sesión (el primero que aplique):
 *   - /rol <nombre>                 en la sesión (también por RPC, p. ej. desde T3 Code)
 *   - [rol: <nombre>] al inicio de un mensaje  (útil en prompts de webhooks o delegate_task)
 *   - pi --rol <nombre>
 *   - variable de entorno PI_ROL
 *   - el último rol usado en la sesión (se recuerda al reanudarla)
 *
 * Alcance (roles con `escritura: alcance`):
 *   - /alcance issue <id>   lee el último bloque ```alcance``` del issue (gh, o PI_ALCANCE_CMD para Jira)
 *   - [issue: <id>] en un mensaje lo carga automáticamente si aún no hay alcance
 *   - /alcance fichero <ruta>, /alcance limpiar, /alcance (ver el actual)
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CONFIG_DIR_NAME, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	Alcance,
	esFicheroInterno,
	extraeBloqueAlcance,
	FICHERO_ALCANCE,
	guardaAlcance,
	leeAlcance,
	parseGitStatus,
	parsePatrones,
	relativaARaiz,
	rutaFicheroAlcance,
} from "./alcance.ts";
import { cargaRoles, nombreRol, type Rol } from "./roles.ts";

const TIPO_ENTRADA = "equipo-rol";
const MAX_CORRECCIONES = 2;
const NIVELES_RAZONAMIENTO = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
type Nivel = (typeof NIVELES_RAZONAMIENTO)[number];

const RE_MARCA_ROL = /^\s*\[rol:\s*([\p{L}\w-]+)\s*\]\s*/iu;
const RE_MARCA_ISSUE = /\[issue:\s*([A-Za-z0-9_-]+)\s*\]/i;
const RE_ID_SEGURO = /^[A-Za-z0-9_-]+$/;

export default function equipo(pi: ExtensionAPI): void {
	let roles = new Map<string, Rol>();
	let rol: Rol | undefined;
	let alcance: Alcance | undefined;
	let raiz = process.cwd();
	let esGit = false;
	let herramientasOriginales: string[] | undefined;
	let lineaBase = new Set<string>();
	let correcciones = 0;

	pi.registerFlag("rol", { description: "Rol del agente (coordinador, analista, programador, cyber, revisor…)", type: "string" });

	// ---------- utilidades ----------

	async function git(args: string[], cwd: string): Promise<string | undefined> {
		const r = await pi.exec("git", args, { cwd, timeout: 10_000 });
		return r.code === 0 ? r.stdout : undefined;
	}

	async function ficherosCambiados(): Promise<string[] | undefined> {
		if (!esGit) return undefined;
		const out = await git(["status", "--porcelain", "-z", "--untracked-files=all"], raiz);
		if (out === undefined) return undefined;
		return parseGitStatus(out).filter((f) => !esFicheroInterno(f));
	}

	function actualizaEstado(ctx: ExtensionContext): void {
		if (!ctx.hasUI) return;
		if (!rol) {
			ctx.ui.setStatus("equipo", undefined);
			return;
		}
		let texto = `rol:${rol.nombre}`;
		if (rol.escritura === "ninguna") texto += " · solo lectura";
		if (rol.escritura === "alcance") texto += alcance ? ` · alcance:${alcance.patrones.length}` : " · SIN ALCANCE";
		ctx.ui.setStatus("equipo", ctx.ui.theme.fg("accent", texto));
	}

	function avisa(ctx: ExtensionContext, msg: string, tipo: "info" | "warning" | "error" = "info"): void {
		if (ctx.hasUI) ctx.ui.notify(msg, tipo);
		else console.error(`[equipo] ${msg}`);
	}

	async function aplicaRol(nombre: string, ctx: ExtensionContext, opciones: { guardar: boolean; modelo: boolean }): Promise<boolean> {
		const nuevo = roles.get(nombreRol(nombre));
		if (!nuevo) {
			avisa(ctx, `Rol "${nombre}" desconocido. Disponibles: ${[...roles.keys()].join(", ") || "(ninguno)"}`, "error");
			return false;
		}
		if (herramientasOriginales === undefined) herramientasOriginales = pi.getActiveTools();

		if (nuevo.herramientas.length > 0) {
			const todas = new Set(pi.getAllTools().map((t) => t.name));
			const validas = nuevo.herramientas.filter((t) => todas.has(t));
			const invalidas = nuevo.herramientas.filter((t) => !todas.has(t));
			if (invalidas.length > 0) avisa(ctx, `Rol "${nuevo.nombre}": herramientas desconocidas: ${invalidas.join(", ")}`, "warning");
			if (validas.length > 0) pi.setActiveTools(validas);
		}

		if (opciones.modelo && nuevo.modelo) {
			const [proveedor, ...resto] = nuevo.modelo.split("/");
			const modelo = ctx.modelRegistry.find(proveedor, resto.join("/"));
			if (!modelo) avisa(ctx, `Rol "${nuevo.nombre}": no encuentro el modelo ${nuevo.modelo}`, "warning");
			else if (!(await pi.setModel(modelo))) avisa(ctx, `Rol "${nuevo.nombre}": sin credenciales para ${nuevo.modelo}`, "warning");
		}
		if (opciones.modelo && nuevo.razonamiento) {
			if ((NIVELES_RAZONAMIENTO as readonly string[]).includes(nuevo.razonamiento)) pi.setThinkingLevel(nuevo.razonamiento as Nivel);
			else avisa(ctx, `Rol "${nuevo.nombre}": nivel de razonamiento no válido: ${nuevo.razonamiento}`, "warning");
		}

		rol = nuevo;
		if (opciones.guardar) pi.appendEntry(TIPO_ENTRADA, { nombre: nuevo.nombre });
		actualizaEstado(ctx);
		if (nuevo.escritura === "alcance" && !alcance) {
			avisa(ctx, `Rol "${nuevo.nombre}" sin alcance: carga uno con /alcance issue <id> antes de editar`, "warning");
		}
		return true;
	}

	function quitaRol(ctx: ExtensionContext): void {
		rol = undefined;
		if (herramientasOriginales) pi.setActiveTools(herramientasOriginales);
		pi.appendEntry(TIPO_ENTRADA, { nombre: null });
		actualizaEstado(ctx);
	}

	async function textoDeIssue(id: string): Promise<string> {
		if (!RE_ID_SEGURO.test(id)) throw new Error(`Identificador de issue no válido: ${id}`);
		const plantilla = process.env.PI_ALCANCE_CMD;
		if (plantilla) {
			const r = await pi.exec("sh", ["-c", plantilla.replaceAll("{id}", id)], { cwd: raiz, timeout: 30_000 });
			if (r.code !== 0) throw new Error(`PI_ALCANCE_CMD falló (${r.code}): ${r.stderr.trim()}`);
			return r.stdout;
		}
		const r = await pi.exec("gh", ["issue", "view", id, "--json", "body,comments"], { cwd: raiz, timeout: 30_000 });
		if (r.code !== 0) throw new Error(`gh issue view ${id} falló: ${r.stderr.trim() || r.stdout.trim()}`);
		const datos = JSON.parse(r.stdout) as { body?: string; comments?: Array<{ body?: string }> };
		return [datos.body ?? "", ...(datos.comments ?? []).map((c) => c.body ?? "")].join("\n\n");
	}

	async function cargaAlcanceDeIssue(id: string, ctx: ExtensionContext): Promise<boolean> {
		try {
			const patrones = extraeBloqueAlcance(await textoDeIssue(id));
			if (!patrones) {
				avisa(ctx, `El issue ${id} no tiene un bloque \`\`\`alcance\`\`\`. Pide al analista que lo añada.`, "error");
				return false;
			}
			guardaAlcance(raiz, patrones, `issue ${id}`);
			alcance = leeAlcance(raiz);
			avisa(ctx, `Alcance cargado del issue ${id}: ${patrones.join(", ")}`);
			actualizaEstado(ctx);
			return true;
		} catch (err) {
			avisa(ctx, err instanceof Error ? err.message : String(err), "error");
			return false;
		}
	}

	// ---------- arranque de sesión ----------

	pi.on("session_start", async (_event, ctx) => {
		const top = await git(["rev-parse", "--show-toplevel"], ctx.cwd);
		esGit = top !== undefined;
		raiz = top?.trim() || ctx.cwd;
		roles = cargaRoles(ctx.cwd, ctx.isProjectTrusted());
		alcance = leeAlcance(raiz);
		rol = undefined;

		// 1) último rol guardado en esta rama de la sesión
		let guardado: string | null | undefined;
		for (const e of ctx.sessionManager.getBranch()) {
			if (e.type === "custom" && e.customType === TIPO_ENTRADA) guardado = (e.data as { nombre?: string | null })?.nombre;
		}
		// 2) --rol o PI_ROL tienen prioridad al empezar una sesión nueva
		const pedido = (pi.getFlag("rol") as string | undefined) || process.env.PI_ROL;
		if (pedido && guardado === undefined) await aplicaRol(pedido, ctx, { guardar: true, modelo: true });
		else if (guardado) await aplicaRol(guardado, ctx, { guardar: false, modelo: false });
		actualizaEstado(ctx);
	});

	// ---------- comandos ----------

	pi.registerCommand("rol", {
		description: "Cambia el rol del agente: /rol <nombre> · /rol ninguno · /rol (ver)",
		getArgumentCompletions: (prefijo: string) => {
			const items = [...roles.values(), { nombre: "ninguno", descripcion: "Quitar el rol" }]
				.filter((r) => r.nombre.startsWith(nombreRol(prefijo)))
				.map((r) => ({ value: r.nombre, label: r.nombre, description: r.descripcion }));
			return items.length > 0 ? items : null;
		},
		handler: async (args, ctx) => {
			const nombre = args.trim();
			if (!nombre) {
				const lista = [...roles.values()].map((r) => `${r.nombre === rol?.nombre ? "▶" : " "} ${r.nombre}: ${r.descripcion}`).join("\n");
				avisa(ctx, `Rol actual: ${rol?.nombre ?? "ninguno"}\n${lista}`);
				return;
			}
			if (["ninguno", "none", "off"].includes(nombreRol(nombre))) {
				quitaRol(ctx);
				avisa(ctx, "Rol quitado");
				return;
			}
			if (await aplicaRol(nombre, ctx, { guardar: true, modelo: true })) avisa(ctx, `Rol "${rol?.nombre}" activado`);
		},
	});

	pi.registerCommand("alcance", {
		description: "Ficheros permitidos: /alcance issue <id> · /alcance fichero <ruta> · /alcance limpiar · /alcance",
		handler: async (args, ctx) => {
			const [sub, ...resto] = args.trim().split(/\s+/);
			const valor = resto.join(" ");
			if (!sub) {
				avisa(ctx, alcance ? `Alcance (${rutaFicheroAlcance(raiz)}):\n${alcance.patrones.join("\n")}` : "No hay alcance cargado");
				return;
			}
			if (sub === "issue" && valor) {
				await cargaAlcanceDeIssue(valor, ctx);
				return;
			}
			if (sub === "fichero" && valor) {
				try {
					const contenido = readFileSync(resolve(ctx.cwd, valor), "utf-8");
					const patrones = extraeBloqueAlcance(contenido) ?? parsePatrones(contenido);
					guardaAlcance(raiz, patrones, valor);
					alcance = leeAlcance(raiz);
					avisa(ctx, `Alcance cargado de ${valor}: ${patrones.length} patrones`);
				} catch (err) {
					avisa(ctx, `No se pudo leer ${valor}: ${err}`, "error");
				}
				actualizaEstado(ctx);
				return;
			}
			if (sub === "limpiar") {
				guardaAlcance(raiz, [], "/alcance limpiar");
				alcance = undefined;
				avisa(ctx, "Alcance borrado");
				actualizaEstado(ctx);
				return;
			}
			avisa(ctx, "Uso: /alcance issue <id> · /alcance fichero <ruta> · /alcance limpiar", "warning");
		},
	});

	// ---------- marcas en el mensaje: [rol: x] y [issue: N] ----------

	pi.on("input", async (event, ctx) => {
		if (event.source === "extension") return { action: "continue" };
		let texto = event.text;
		let cambiado = false;

		const marcaRol = texto.match(RE_MARCA_ROL);
		if (marcaRol) {
			await aplicaRol(marcaRol[1], ctx, { guardar: true, modelo: true });
			texto = texto.slice(marcaRol[0].length);
			cambiado = true;
		}

		const marcaIssue = texto.match(RE_MARCA_ISSUE);
		if (marcaIssue && rol?.escritura === "alcance" && !alcance) await cargaAlcanceDeIssue(marcaIssue[1], ctx);

		return cambiado ? { action: "transform", text: texto } : { action: "continue" };
	});

	// ---------- system prompt del rol ----------

	pi.on("before_agent_start", async (event) => {
		correcciones = 0;
		lineaBase = new Set((await ficherosCambiados()) ?? []);
		if (!rol) return;

		let extra = "";
		if (rol.escritura === "ninguna") {
			extra = "Eres un rol de SOLO LECTURA: no modifiques ni crees ficheros del repositorio. Informa de tus hallazgos (por ejemplo, comentando en el PR o en el issue).";
		} else if (rol.escritura === "alcance") {
			extra = alcance
				? `Solo puedes modificar ficheros que casen con estos patrones (rutas relativas a la raíz del repo):\n${alcance.patrones.map((p) => `- ${p}`).join("\n")}\nSi necesitas tocar algo fuera, no lo hagas: explica por qué en el issue para que el analista amplíe el alcance.`
				: "Aún no hay alcance cargado, así que no puedes modificar ficheros. Pide que se cargue con /alcance issue <id>.";
		}

		if (rol.modo === "reemplazar") {
			return { systemPrompt: [rol.prompt, extra].filter(Boolean).join("\n\n") };
		}
		event.systemPromptOptions.sections.rol = `Rol: ${rol.nombre}\n\n${rol.prompt}`;
		if (extra) event.systemPromptOptions.sections.alcance = extra;
	});

	// ---------- bloqueo de escrituras ----------

	pi.on("tool_call", async (event, ctx) => {
		if (!rol || rol.escritura === "libre") return;

		if (event.toolName === "bash") {
			const cmd = String((event.input as { command?: unknown }).command ?? "");
			if (cmd.includes(FICHERO_ALCANCE) && /(>|\btee\b|\bsed\s+-i|\bmv\b|\bcp\b|\brm\b|\btruncate\b|\bperl\s+-i)/.test(cmd)) {
				return { block: true, reason: "El alcance lo define el analista: no se puede modificar desde este rol." };
			}
			return;
		}

		if (event.toolName !== "edit" && event.toolName !== "write") return;
		const ruta = String((event.input as { path?: unknown }).path ?? "");
		const rel = relativaARaiz(ruta, ctx.cwd, raiz);

		if (rel === `${CONFIG_DIR_NAME}/${FICHERO_ALCANCE}`) {
			return { block: true, reason: "El alcance lo define el analista: no se puede modificar desde este rol." };
		}
		if (rol.escritura === "ninguna") {
			return { block: true, reason: `El rol "${rol.nombre}" es de solo lectura: no puede modificar ${rel}.` };
		}
		if (rel.startsWith("..")) {
			return { block: true, reason: `${ruta} está fuera del repositorio.` };
		}
		if (!alcance) {
			return { block: true, reason: "No hay alcance cargado. Hay que cargarlo con /alcance issue <id> antes de editar." };
		}
		if (!alcance.permite(rel)) {
			return {
				block: true,
				reason: `${rel} está fuera del alcance. Permitidos: ${alcance.patrones.join(", ")}. Si de verdad hace falta, explícalo en el issue para que el analista amplíe el alcance.`,
			};
		}
	});

	// ---------- comprobación final con git (atrapa cambios hechos por bash) ----------

	pi.on("agent_before_settle", async (event, ctx) => {
		if (!rol || rol.escritura === "libre" || event.outcome === "aborted") return;
		const cambiados = await ficherosCambiados();
		if (!cambiados) return;

		const nuevos = cambiados.filter((f) => !lineaBase.has(f));
		const fuera =
			rol.escritura === "ninguna" ? nuevos : cambiados.filter((f) => !lineaBase.has(f) && !(alcance?.permite(f) ?? false));
		if (fuera.length === 0) return;

		if (correcciones >= MAX_CORRECCIONES) {
			avisa(ctx, `Siguen cambiados fuera de lo permitido: ${fuera.join(", ")}. Revísalo a mano.`, "error");
			return;
		}
		correcciones++;
		const motivo = rol.escritura === "ninguna" ? `el rol "${rol.nombre}" es de solo lectura` : "están fuera del alcance";
		return {
			entries: [
				...event.entries,
				{
					type: "custom_message",
					customType: "equipo-alcance",
					display: true,
					content: `Has modificado ficheros que no puedes tocar (${motivo}):\n${fuera.map((f) => `- ${f}`).join("\n")}\nDeshaz esos cambios (git checkout -- <fichero> para los versionados, borra los nuevos) y no los vuelvas a tocar. Si hacían falta, explícalo en el issue.`,
				},
			],
			continue: true,
		};
	});
}
