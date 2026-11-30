/**
 * Carga de roles desde ficheros Markdown con frontmatter.
 *
 * Orden de búsqueda (el último gana):
 *   1. roles/ del propio paquete (valores por defecto)
 *   2. ~/.pi/agent/roles/            (tus roles globales)
 *   3. <proyecto>/.pi/roles/         (solo si el proyecto es de confianza)
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_DIR_NAME, getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";

export type Escritura = "libre" | "alcance" | "ninguna";
export type Modo = "anadir" | "reemplazar";

export interface Rol {
	nombre: string;
	descripcion: string;
	/** Herramientas activas. Vacío = no tocar las herramientas actuales. */
	herramientas: string[];
	/** libre: sin límites · alcance: solo ficheros permitidos · ninguna: no puede modificar ficheros */
	escritura: Escritura;
	/** anadir: el rol se añade al system prompt de Pi · reemplazar: el rol ES el system prompt */
	modo: Modo;
	/** Opcional: "proveedor/modelo" */
	modelo?: string;
	/** Opcional: off | minimal | low | medium | high | xhigh | max */
	razonamiento?: string;
	/** Texto del system prompt del rol */
	prompt: string;
	/** De dónde se ha cargado */
	origen: string;
}

const PACKAGE_ROLES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "roles");

function asList(value: unknown): string[] {
	if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
	if (typeof value === "string") {
		return value
			.split(",")
			.map((v) => v.trim())
			.filter(Boolean);
	}
	return [];
}

function normaliza(texto: unknown): string {
	return String(texto ?? "")
		.trim()
		.toLowerCase()
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "");
}

function parseRol(file: string): Rol | undefined {
	try {
		const { frontmatter, body } = parseFrontmatter<Record<string, unknown>>(readFileSync(file, "utf-8"));
		const escritura = normaliza(frontmatter.escritura) as Escritura;
		const modo = normaliza(frontmatter.modo) as Modo;
		return {
			nombre: normaliza(basename(file, ".md")),
			descripcion: String(frontmatter.descripcion ?? frontmatter.description ?? "").trim(),
			herramientas: asList(frontmatter.herramientas ?? frontmatter.tools),
			escritura: ["libre", "alcance", "ninguna"].includes(escritura) ? escritura : "libre",
			modo: modo === "reemplazar" ? "reemplazar" : "anadir",
			modelo: frontmatter.modelo ? String(frontmatter.modelo).trim() : undefined,
			razonamiento: frontmatter.razonamiento ? String(frontmatter.razonamiento).trim() : undefined,
			prompt: body.trim(),
			origen: file,
		};
	} catch (err) {
		console.error(`[equipo] No se pudo leer el rol ${file}: ${err}`);
		return undefined;
	}
}

function cargaDir(dir: string, into: Map<string, Rol>): void {
	if (!existsSync(dir)) return;
	for (const f of readdirSync(dir)) {
		if (!f.endsWith(".md") || f.toLowerCase() === "readme.md") continue;
		const rol = parseRol(join(dir, f));
		if (rol) into.set(rol.nombre, rol);
	}
}

export function cargaRoles(cwd: string, proyectoDeConfianza: boolean): Map<string, Rol> {
	const roles = new Map<string, Rol>();
	cargaDir(PACKAGE_ROLES_DIR, roles);
	cargaDir(join(getAgentDir(), "roles"), roles);
	if (proyectoDeConfianza) cargaDir(join(cwd, CONFIG_DIR_NAME, "roles"), roles);
	return roles;
}

export function nombreRol(texto: string): string {
	return normaliza(texto);
}
