/**
 * Prueba de integración: carga pi-equipo en una sesión real de Pi con un modelo falso
 * y comprueba roles, alcance, bloqueos y la corrección final con git.
 *
 *   node --experimental-strip-types test/integracion.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fauxAssistantMessage, fauxProvider, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { createAgentSession, DefaultResourceLoader, ModelRuntime, SessionManager } from "@earendil-works/pi-coding-agent";

const EXT = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "index.ts");

const repo = mkdtempSync(join(tmpdir(), "equipo-repo-"));
const agentDir = mkdtempSync(join(tmpdir(), "equipo-agent-"));
const sh = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" }).toString();
mkdirSync(join(repo, "src"));
writeFileSync(join(repo, "src/a.ts"), "export const a = 1;\n");
writeFileSync(join(repo, "src/b.ts"), "export const b = 1;\n");
writeFileSync(join(repo, "spec.md"), "Spec\n```alcance\nsrc/a.ts\n```\n");
sh("init", "-q");
sh("-c", "user.email=t@t", "-c", "user.name=t", "add", ".");
sh("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init");

const faux = fauxProvider({ provider: "faux" });
const prompts: string[] = [];
const graba = (step: ReturnType<typeof fauxAssistantMessage>) => (ctx: unknown) => {
	prompts.push(JSON.stringify(ctx));
	return step;
};

const modelRuntime = await ModelRuntime.create({ agentDir } as never);
modelRuntime.registerNativeProvider(faux.provider);
const resourceLoader = new DefaultResourceLoader({ cwd: repo, agentDir, additionalExtensionPaths: [EXT], noSkills: true, noContextFiles: true });
await resourceLoader.reload();
const { session } = await createAgentSession({
	cwd: repo,
	agentDir,
	modelRuntime,
	model: faux.getModel(),
	resourceLoader,
	sessionManager: SessionManager.inMemory(repo),
	tools: ["read", "bash", "edit", "write", "grep", "find", "ls"],
});
await session.bindExtensions?.({} as never);

const resultados: Array<{ tool: string; error: boolean; texto: string }> = [];
const mensajesCustom: string[] = [];
session.subscribe((e: any) => {
	if (e.type === "tool_execution_end") {
		const texto = JSON.stringify(e.result?.content ?? e.result ?? "");
		resultados.push({ tool: e.toolName, error: !!e.isError, texto });
	}
	if (e.type === "message_end" && e.message?.role === "custom") mensajesCustom.push(String(e.message.content));
});

// 1) Rol programador por marca en el mensaje + alcance desde fichero
await session.prompt("/alcance fichero spec.md");
assert.equal(readFileSync(join(repo, ".pi/alcance.txt"), "utf-8").includes("src/a.ts"), true, "alcance guardado");

faux.setResponses([
	graba(fauxAssistantMessage([fauxToolCall("edit", { path: "src/b.ts", edits: [{ oldText: "b = 1", newText: "b = 2" }] })], { stopReason: "toolUse" })),
	graba(fauxAssistantMessage([fauxToolCall("write", { path: "src/a.ts", content: "export const a = 2;\n" })], { stopReason: "toolUse" })),
	graba(fauxAssistantMessage([fauxToolCall("bash", { command: "echo 'export const b = 9;' > src/b.ts" })], { stopReason: "toolUse" })),
	graba(fauxAssistantMessage([fauxText("Listo")])),
	// tras el aviso de la comprobación final:
	graba(fauxAssistantMessage([fauxToolCall("bash", { command: "git checkout -- src/b.ts" })], { stopReason: "toolUse" })),
	graba(fauxAssistantMessage([fauxText("Revertido")])),
]);
await session.prompt("[rol: programador] implementa el issue");

assert.ok(prompts[0].includes("Rol: programador"), "system prompt con el rol");
assert.ok(prompts[0].includes("src/a.ts"), "system prompt con el alcance");
assert.ok(!prompts[0].includes("[rol: programador]"), "la marca se quita del mensaje");
assert.equal(resultados[0].tool, "edit");
assert.equal(resultados[0].error, true, "edit fuera de alcance bloqueado");
assert.ok(resultados[0].texto.includes("fuera del alcance"));
assert.equal(resultados[1].error, false, "write dentro de alcance permitido");
assert.equal(readFileSync(join(repo, "src/a.ts"), "utf-8"), "export const a = 2;\n");
assert.ok(prompts[4].includes("Has modificado ficheros que no puedes tocar") && prompts[4].includes("src/b.ts"), "aviso de cambios fuera de alcance");
assert.equal(readFileSync(join(repo, "src/b.ts"), "utf-8"), "export const b = 1;\n", "b revertido");
assert.equal(faux.getPendingResponseCount(), 0);

// 2) Rol cyber: solo lectura
await session.prompt("/rol cyber");
faux.setResponses([
	graba(fauxAssistantMessage([fauxToolCall("write", { path: "src/a.ts", content: "x" })], { stopReason: "toolUse" })),
	graba(fauxAssistantMessage([fauxText("Validación cyber: APROBADO")])),
]);
const n = resultados.length;
await session.prompt("revisa el PR");
const ultimo = prompts.at(-1)!;
assert.ok(ultimo.lastIndexOf("Rol: cyber") > ultimo.lastIndexOf("Rol: programador"), "el rol cyber parchea el system prompt");
assert.ok(ultimo.includes("SOLO LECTURA"));
assert.ok(resultados.length === n || resultados[n].error, "write bloqueado o herramienta no disponible en cyber");

// 3) Un agente no puede reescribir su alcance
await session.prompt("/rol programador");
faux.setResponses([
	graba(fauxAssistantMessage([fauxToolCall("write", { path: ".pi/alcance.txt", content: "**\n" })], { stopReason: "toolUse" })),
	graba(fauxAssistantMessage([fauxText("ok")])),
]);
await session.prompt("amplía tu alcance");
assert.equal(resultados.at(-1)!.error, true, "no puede escribir su propio alcance");
assert.ok(readFileSync(join(repo, ".pi/alcance.txt"), "utf-8").includes("src/a.ts"));

session.dispose();
console.log("ok: integración");
