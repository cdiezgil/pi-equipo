import assert from "node:assert/strict";
import { Alcance, extraeBloqueAlcance, globARegex, parseGitStatus, relativaARaiz } from "../src/alcance.ts";

const a = new Alcance(["src/pagos/**", "tests/pagos/*.test.ts", "README.md", "docs/"]);
assert.ok(a.permite("src/pagos/x.ts"));
assert.ok(a.permite("src/pagos/sub/y.ts"));
assert.ok(!a.permite("src/pagosx/y.ts"));
assert.ok(a.permite("tests/pagos/a.test.ts"));
assert.ok(!a.permite("tests/pagos/sub/a.test.ts"));
assert.ok(a.permite("README.md"));
assert.ok(!a.permite("READMExmd"));
assert.ok(a.permite("docs/a/b.md"));
assert.ok(globARegex("**/*.ts").test("a.ts"));
assert.ok(globARegex("**/*.ts").test("x/y/a.ts"));

const issue = "texto\n```alcance\nsrc/a.ts # comentario\n\nsrc/b/**\n```\nmás\n```alcance\nsrc/final.ts\n```";
assert.deepEqual(extraeBloqueAlcance(issue), ["src/final.ts"]);
assert.equal(extraeBloqueAlcance("sin bloque"), undefined);

assert.deepEqual(parseGitStatus(" M src/a.ts\0?? nuevo.txt\0R  nuevo/n.ts\0viejo/v.ts\0"), ["src/a.ts", "nuevo.txt", "nuevo/n.ts", "viejo/v.ts"]);
assert.equal(relativaARaiz("src/a.ts", "/repo/pkg", "/repo"), "pkg/src/a.ts");
assert.equal(relativaARaiz("/repo/src/a.ts", "/repo", "/repo"), "src/a.ts");
assert.ok(relativaARaiz("/otro/a.ts", "/repo", "/repo").startsWith(".."));
console.log("ok: alcance");
