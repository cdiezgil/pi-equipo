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

/** Devuelve el último bloque ```alcance``` (o ```pi-alcance```) de un texto. */
export function extraeBloqueAlcance(texto: string): string[] | undefined {
	const re = /```(?:pi-)?alcance[^\n]*\n([\s\S]*?)```/gi;
	let ultimo: string | undefined;
	for (const m of texto.matchAll(re)) ultimo = m[1];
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
