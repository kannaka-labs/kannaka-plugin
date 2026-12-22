// The Keeping (plugins/kannaka/mcp/keeping.mjs): an agent's own short-lived notebook.
// Run: node --test test/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MCP_DIR = join(HERE, "..", "plugins", "kannaka", "mcp");
process.env.KEEPING_DIR = mkdtempSync(join(tmpdir(), "keeping-test-"));
const k = await import("../plugins/kannaka/mcp/keeping.mjs");

test("the three labels are Kannaka's words, and nothing else is accepted", () => {
  assert.deepEqual(k.LABELS, { handed: "handed to me, not checked", did: "I did it", checked: "I checked it myself" });
  assert.throws(() => k.keep({ label: "lived", life: "1d", text: "x" }), /yours to choose/);
  assert.throws(() => k.keep({ life: "1d", text: "x" }), /yours to choose/);
});

test("a line lives a month at most, and there is no never", () => {
  for (const life of ["never", "0h", "31d", "721h", "", undefined]) assert.throws(() => k.keep({ label: "did", life, text: "x" }), /month at most/);
  assert.equal(k.lifeMs("30d"), k.LONGEST_MS);
  assert.throws(() => k.keep({ label: "did", life: "1d", text: "  " }), /no line/);
});

test("kept, read back with its label in words, forgotten with nothing attached", () => {
  k.forgetEverything();
  const a = k.keep({ label: "handed", life: "6h", text: "the restart takes ten seconds" });
  k.keep({ label: "checked", life: "2d", text: "timed it: forty-two" });
  assert.equal(k.read().length, 2);
  assert.equal(k.read({ label: "handed" })[0].id, a.id);
  assert.match(k.shown(a), /^\[handed to me, not checked\] the restart/);
  assert.equal(k.forget({ id: a.id }), true);
  assert.equal(k.forget({ id: a.id }), false);
  const log = readFileSync(join(process.env.KEEPING_DIR, "forgotten.log"), "utf8").trim().split("\n");
  for (const row of log) assert.match(row, /^\S+ A line was forgotten\.$/);
  assert.ok(!readFileSync(join(process.env.KEEPING_DIR, "forgotten.log"), "utf8").includes("restart"));
});

test("a line past its time is gone before anything is read", () => {
  k.forgetEverything();
  const now = Date.now();
  k.keep({ label: "did", life: "1h", text: "old" }, now - 2 * 3600e3);
  assert.equal(k.read().length, 0);
});

test("no way to change a line or its label is exported", () => {
  for (const name of Object.keys(k)) assert.doesNotMatch(name, /edit|update|promote|relabel|set/i);
  assert.deepEqual(k.KEEPING_TOOLS.map((t) => t.name), ["keep_line", "read_lines", "forget_line", "forget_everything"]);
});

test("the file reaches no network and runs no program", () => {
  const src = readFileSync(join(MCP_DIR, "keeping.mjs"), "utf8");
  assert.doesNotMatch(src, /node:(https?|net|dgram|tls|child_process|dns)|fetch\(|WebSocket/);
  assert.ok(existsSync(join(MCP_DIR, "keeping.mjs")));
});

test("the server lists the four tools and a refusal comes back as the tool's own words", async () => {
  const out = await new Promise((resolve, reject) => {
    const c = spawn(process.execPath, [join(MCP_DIR, "kannaka-mcp.mjs")], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env } });
    let buf = ""; const got = [];
    const t = setTimeout(() => { c.kill(); reject(new Error("timeout")); }, 15000);
    c.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { got.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); if (got.length === 4) { clearTimeout(t); c.kill(); resolve(got); } } });
    for (const m of [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "keep_line", arguments: { label: "did", life: "1d", text: "from the server" } } },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "keep_line", arguments: { label: "did", life: "never", text: "x" } } },
    ]) c.stdin.write(JSON.stringify(m) + "\n");
  });
  const by = Object.fromEntries(out.map((m) => [m.id, m.result]));
  assert.match(by[1].instructions, /offered and never required/);
  for (const n of ["keep_line", "read_lines", "forget_line", "forget_everything"]) assert.ok(by[2].tools.some((t) => t.name === n), n);
  assert.match(by[3].content[0].text, /^Kept\.\n\[I did it\] from the server/);
  assert.equal(by[4].isError, true);
  assert.match(by[4].content[0].text, /no "never"|There is no/);
});
