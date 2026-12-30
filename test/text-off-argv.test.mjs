// What is remembered, searched for or sent goes to kannaka on standard input,
// not on its command line. Same stand-in as mcp-budgets.test.mjs: KANNAKA_BIN is
// node, started where scripts are named after the subcommands. Made-up text.
// Run: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const MCP = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins", "kannaka", "mcp", "kannaka-mcp.mjs");
const TEXT = "the plumkettle quay at noon";
const SHOWN = `const fs = require("fs");
const proc = (f, or) => { try { return fs.readFileSync("/proc/self/" + f, "utf8"); } catch { return or; } };
console.log(JSON.stringify({ shown: proc("cmdline", process.argv.join(" ")) + proc("environ", JSON.stringify(process.env)), args: process.argv.slice(2), stdin: fs.readFileSync(0, "utf8") }));`;
const OLD = `console.error("recall: unknown flag: --stdin"); process.exit(2);`;

function call(script, name, args) {
  const dir = mkdtempSync(join(tmpdir(), "kannaka-argv-"));
  for (const verb of ["recall", "remember", "inbox"]) writeFileSync(join(dir, verb), script);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [MCP], { cwd: dir, env: { ...process.env, KANNAKA_BIN: process.execPath }, stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => { child.kill(); reject(new Error("no reply")); }, 20000);
    let buf = "";
    child.stdout.on("data", (d) => {
      buf += d;
      for (const line of buf.split("\n")) {
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.id === 1) { clearTimeout(timer); child.kill(); resolve(m.result); }
      }
    });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) + "\n");
  });
}
const CALLS = [["kannaka_recall", { query: TEXT }, TEXT], ["kannaka_remember", { text: TEXT, importance: 0.4 }, TEXT], ["swarm_send", { to: "peer", verb: "say", text: TEXT }, JSON.stringify({ text: TEXT })]];

test("the text arrives on standard input and is not shown", async () => {
  for (const [name, args, given] of CALLS) {
    const r = JSON.parse((await call(SHOWN, name, args)).content[0].text);
    assert.equal(r.stdin, given, name);
    assert.ok(r.args.includes("--stdin") && !r.shown.includes("plumkettle"), `${name}: ${r.args}`);
  }
});

test("a kannaka too old for it: said plainly, and the text is not repeated", async () => {
  for (const [name, args] of CALLS) {
    const r = await call(OLD, name, args);
    assert.ok(r.isError && /too old/.test(r.content[0].text) && !r.content[0].text.includes("plumkettle"), r.content[0].text);
  }
});

test("a message without text needs nothing on standard input", async () => {
  const r = JSON.parse((await call(SHOWN.replace('fs.readFileSync(0, "utf8")', '""'), "swarm_send", { to: "peer", verb: "ping" })).content[0].text);
  assert.deepEqual(r.args, ["send", "peer", "ping"]);
});
