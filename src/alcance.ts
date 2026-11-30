/**
 * Alcance: la lista de ficheros que un rol con `escritura: alcance` puede tocar.
 *
 * El analista la deja en el issue dentro de un bloque:
 *
 *   ```alcance
 *   src/pagos/**
 *   tests/pagos/*.test.ts
 *   ```
 *
 * y se guarda en <raíz del repo>/.pi/alcance.txt (un patrón por línea, # para comentarios).
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { CONFIG_DIR_NAME } from "@earendil-works/pi-coding-agent";

export const FICHERO_ALCANCE = "alcance.txt";

/** Convierte un patrón glob sencillo (*, **, ?) en una expresión regular. */
export function globARegex(patron: string): RegExp {
	let p = patron.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\//, "");
	if (p.endsWith("/")) p += "**";
	let re = "";
	for (let i = 0; i < p.length; i++) {
		const c = p[i];
		if (c === "*") {
			if (p[i + 1] === "*") {
				// "**/" casa con cero o más directorios; "**" al final casa con todo
				if (p[i + 2] === "/") {
					re += "(?:.*/)?";
					i += 2;
				} else {
					re += ".*";
					i += 1;
				}
			} else {
				re += "[^/]*";
			}
		} else if (c === "?") {
			re += "[^/]";
		} else if ("\\^$+.()|{}[]".includes(c)) {
			re += `\\${c}`;
		} else {
			re += c;
		}
	}
	return new RegExp(`^${re}$`);
}

export function parsePatrones(texto: string): string[] {
	return texto
		.split(/\r?\n/)
		.map((l) => l.replace(/#.*$/, "").trim())
		.filter(Boolean);
}

export class Alcance {
	readonly patrones: string[];
	private readonly regex: RegExp[];

	constructor(patrones: string[]) {
		this.patrones = patrones;
		this.regex = patrones.map(globARegex);
	}

	permite(rutaRelativa: string): boolean {
		const r = rutaRelativa.replace(/\\/g, "/").replace(/^\.\//, "");
		return this.regex.some((re) => re.test(r));
	}
}

export function rutaFicheroAlcance(raiz: string): string {
	return join(raiz, CONFIG_DIR_NAME, FICHERO_ALCANCE);
}

export function leeAlcance(raiz: string): Alcance | undefined {
	const f = rutaFicheroAlcance(raiz);
	if (!existsSync(f)) return undefined;
	const patrones = parsePatrones(readFileSync(f, "utf-8"));
	return patrones.length > 0 ? new Alcance(patrones) : undefined;
}

export function guardaAlcance(raiz: string, patrones: string[], origen: string): void {
	const f = rutaFicheroAlcance(raiz);
	mkdirSync(dirname(f), { recursive: true });
	const cabecera = `# Alcance cargado desde ${origen} el ${new Date().toISOString()}\n# Un patrón por línea. Solo estos ficheros se pueden modificar.\n`;
	writeFileSync(f, `${cabecera}${patrones.join("\n")}\n`, "utf-8");
}

/** Devuelve el último bloque ```alcance``` (o ```pi-alcance```) de un texto, Markdown o JSON de Jira. */
export function extraeBloqueAlcance(texto: string): string[] | undefined {
	const re = /```(?:pi-)?alcance[^\n]*\n([\s\S]*?)```/gi;
	let ultimo: string | undefined;
	for (const m of texto.matchAll(re)) ultimo = m[1];
	// Jira Server/wiki: {code:alcance} ... {code}
	for (const m of texto.matchAll(/\{code:(?:pi-)?alcance[^}]*\}([\s\S]*?)\{code\}/gi)) ultimo = m[1];
	if (ultimo === undefined) return undefined;
	const patrones = parsePatrones(ultimo);
	return patrones.length > 0 ? patrones : undefined;
}

/** Ruta de una herramienta (absoluta o relativa al cwd) → relativa a la raíz del repo. */
export function relativaARaiz(ruta: string, cwd: string, raiz: string): string {
	const abs = isAbsolute(ruta) ? ruta : resolve(cwd, ruta);
	return relative(raiz, abs).split(sep).join("/");
}

/** Ficheros que Pi gestiona y que nunca cuentan como cambios del agente. */
export function esFicheroInterno(rel: string): boolean {
	return rel === CONFIG_DIR_NAME || rel.startsWith(`${CONFIG_DIR_NAME}/`);
}

/** Parsea `git status --porcelain -z` en rutas relativas a la raíz. */
export function parseGitStatus(salida: string): string[] {
	const partes = salida.split("\0").filter(Boolean);
	const rutas: string[] = [];
	for (let i = 0; i < partes.length; i++) {
		const linea = partes[i];
		const estado = linea.slice(0, 2);
		rutas.push(linea.slice(3));
		// En renombrados y copias, la siguiente entrada es la ruta de origen
		if (estado.includes("R") || estado.includes("C")) {
			rutas.push(partes[i + 1]);
			i++;
		}
	}
	return rutas;
}

function sinAcentos(t: string): string {
	return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/**
 * Formato de la factoría: sección "## Ruta de Impacto Técnico" con bloques
 *   ### [MODIFICAR] ruta   ·   ### [CREAR] ruta
 *   - Test asociado: ruta [MODIFICAR|CREAR]
 * [SOLO LECTURA] y [REGRESIÓN] no dan permiso de escritura. Usa la primera sección (el cuerpo del issue).
 */
export function extraeRutaDeImpacto(texto: string): string[] | undefined {
	const lineas = texto.split(/\r?\n/);
	const inicio = lineas.findIndex((l) => /^##\s+ruta de impacto tecnico\b/.test(sinAcentos(l.trim())));
	if (inicio < 0) return undefined;
	const rutas: string[] = [];
	const limpia = (r: string) => r.replace(/[`*]/g, "").replace(/::.*$/, "").trim();
	for (let i = inicio + 1; i < lineas.length; i++) {
		const l = lineas[i].trim();
		if (/^##\s/.test(l)) break; // siguiente sección de nivel 2
		const cab = l.match(/^###\s*\[(MODIFICAR|CREAR)\]\s*(\S+)/i);
		if (cab) {
			rutas.push(limpia(cab[2]));
			continue;
		}
		const test = l.match(/test asociado:\s*(\S+)\s*\[(MODIFICAR|CREAR)\]/i);
		if (test) rutas.push(limpia(test[1]));
	}
	const unicas = [...new Set(rutas.filter(Boolean))];
	return unicas.length > 0 ? unicas : undefined;
}

/** Convierte un documento ADF de Jira (o un nodo) en texto con forma de Markdown. */
export function adfATexto(nodo: unknown): string {
	if (Array.isArray(nodo)) return nodo.map(adfATexto).join("");
	if (!nodo || typeof nodo !== "object") return "";
	const n = nodo as { type?: string; text?: string; attrs?: Record<string, unknown>; content?: unknown[] };
	const hijos = () => adfATexto(n.content ?? []);
	switch (n.type) {
		case "text":
			return n.text ?? "";
		case "hardBreak":
			return "\n";
		case "heading":
			return `${"#".repeat(Number(n.attrs?.level ?? 2))} ${hijos()}\n\n`;
		case "paragraph":
			return `${hijos()}\n\n`;
		case "codeBlock":
			return `\`\`\`${String(n.attrs?.language ?? "")}\n${hijos()}\n\`\`\`\n\n`;
		case "listItem":
			return `- ${hijos().replace(/\n\n$/, "")}\n`;
		case "bulletList":
		case "orderedList":
			return `${hijos()}\n`;
		default:
			return hijos();
	}
}

/** Texto legible de una respuesta JSON de Jira (acli --json): documentos ADF y textos de descripción y comentarios. */
export function textoDeJson(json: unknown): string {
	const partes: string[] = [];
	const visita = (v: unknown, clave = ""): void => {
		if (Array.isArray(v)) return v.forEach((x) => visita(x, clave));
		if (v && typeof v === "object") {
			const o = v as { type?: unknown };
			if (o.type === "doc") {
				partes.push(adfATexto(v));
				return;
			}
			for (const [k, x] of Object.entries(v)) visita(x, k);
			return;
		}
		if (typeof v === "string" && /^(description|body|renderedBody)$/i.test(clave)) partes.push(v);
	};
	visita(json);
	return partes.join("\n\n");
}

/** Alcance de un issue: bloque ```alcance``` si lo hay; si no, la Ruta de Impacto Técnico. Acepta Markdown o JSON de Jira. */
export function extraeAlcance(texto: string): string[] | undefined {
	let t = texto;
	if (/^\s*[[{]/.test(texto)) {
		try {
			t = textoDeJson(JSON.parse(texto));
		} catch {
			// no es JSON
		}
	}
	return extraeBloqueAlcance(t) ?? extraeRutaDeImpacto(t);
}
