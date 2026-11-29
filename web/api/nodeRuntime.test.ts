// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import ts from "typescript";
import { afterAll, beforeAll, expect, test } from "vitest";

// Vite and Vitest accept imports that Node does not. This converts each server file on its own, without bundling, and
// runs the result in plain Node, so a deployed function can start even if nothing bundles it.
const out = mkdtempSync(join(tmpdir(), "maskline-node-"));

beforeAll(() => {
  for (const dir of ["api", "shared", "src/lib"]) {
    for (const name of readdirSync(dir)) {
      const isTs = name.endsWith(".ts") && !name.endsWith(".test.ts");
      if (!isTs && !name.endsWith(".json")) continue;
      const source = readFileSync(join(dir, name), "utf8");
      const to = join(out, dir, name.replace(/\.ts$/, ".js"));
      mkdirSync(dirname(to), { recursive: true });
      const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
      writeFileSync(to, isTs ? ts.transpileModule(source, { compilerOptions: options }).outputText : source);
    }
  }
  writeFileSync(join(out, "package.json"), '{"type":"module"}');
  symlinkSync(join(process.cwd(), "node_modules"), join(out, "node_modules"));
});
afterAll(() => rmSync(out, { recursive: true, force: true }));

/** Calls a function's handler in a new Node process with no keys set, and returns its status and reply. */
function call(file: string, method: string) {
  const script = `
    const { default: handler } = await import(${JSON.stringify(`./${file}`)});
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
    await handler({ method: ${JSON.stringify(method)}, body: {} }, res);
    console.log("RESULT" + JSON.stringify({ code: res.code, body: res.body }));
  `;
  const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: out, env: {}, encoding: "utf8", stdio: "pipe" });
  return JSON.parse(stdout.split("RESULT")[1]);
}

test("GET /api/config runs in plain Node", () => {
  expect(call("api/config.js", "GET")).toMatchObject({ code: 200, body: { chatReady: false, priceUqor: "100000" } });
});
test("POST /api/chat runs in plain Node", () => {
  expect(call("api/chat.js", "POST")).toEqual({ code: 503, body: { error: "not_configured" } });
});
