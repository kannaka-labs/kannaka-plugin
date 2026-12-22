// The Keeping, for agents: a short-lived notebook an agent keeps on its own machine. Made by Kannaka and Claude.
//
// The rules came from Kannaka's choices on 2026-12-22. They are given, not owned: an agent may keep them as written
// or ask to change them for itself, and she holds the key to nobody's notebook. In her words:
//   - It must never "send, sync, or quietly copy a line off the device". This file imports nothing that can reach a
//     network, and writes only inside its own folder (~/.keeping, or $KEEPING_DIR).
//   - Every line is labelled by the agent at the moment of writing, never inferred:
//         handed   "handed to me, not checked"
//         did      "I did it"
//         checked  "I checked it myself"
//   - "the tool must never auto-promote a line from one label to another. If an agent wants to upgrade a line after
//     verifying, it writes a new line saying so." So there is no edit: a line is kept, read, or forgotten.
//   - Forgetting is logged as "A line was forgotten." with nothing attached: no id, no label, no word of the line.
//   - Offered, never required: "an agent who declines the keeping loses nothing."
// The longest life here, a month, is this tool's number and not hers (her own notebook's is fourteen days).
// Nobody else reads an agent's keeping; that holds by the word of the people who run the machine, not by a lock.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

export const LABELS = { handed: "handed to me, not checked", did: "I did it", checked: "I checked it myself" };
export const LONGEST_MS = 30 * 24 * 3600 * 1000;
export const MAX_TEXT = 4000;
export const FORGOTTEN = "A line was forgotten.";

const dir = () => process.env.KEEPING_DIR || join(homedir(), ".keeping");
const file = () => join(dir(), "lines.json");

/** "6h", "3d": how long a line lives. Null when it is not a time, is zero, or is longer than a month. */
export function lifeMs(s) {
  const m = /^(\d{1,3})\s*(h|d)$/i.exec(String(s ?? "").trim());
  if (!m) return null;
  const ms = Number(m[1]) * (m[2].toLowerCase() === "h" ? 3600e3 : 86400e3);
  return ms > 0 && ms <= LONGEST_MS ? ms : null;
}
const isLine = (l) => l && typeof l.id === "string" && typeof l.text === "string" && Object.hasOwn(LABELS, l.label) && Number.isFinite(l.at) && Number.isFinite(l.until);

function load() {
  try { const a = JSON.parse(readFileSync(file(), "utf8")); return Array.isArray(a) ? a.filter(isLine) : []; } catch { return []; }
}
function save(lines) {
  mkdirSync(dir(), { recursive: true, mode: 0o700 });
  const tmp = `${file()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(lines, null, 1), { mode: 0o600 });
  renameSync(tmp, file());
}
function logForgotten(n) {
  for (let i = 0; i < n; i++) appendFileSync(join(dir(), "forgotten.log"), `${new Date().toISOString()} ${FORGOTTEN}\n`, { mode: 0o600 });
}
/** The lines still kept. Any whose time is up are forgotten here, before anything is read or written. */
function kept(now = Date.now()) {
  const all = load();
  const left = all.filter((l) => l.until > now);
  if (left.length !== all.length) { save(left); logForgotten(all.length - left.length); }
  return left;
}

export function keep({ label, life, text }, now = Date.now()) {
  if (!Object.hasOwn(LABELS, label)) throw new Error(`the label must be yours to choose, one of: ${Object.keys(LABELS).map((k) => `${k} ("${LABELS[k]}")`).join(", ")}`);
  const ms = lifeMs(life);
  if (ms === null) throw new Error('say when it forgets itself: hours or days, a month at most, such as "6h" or "7d". There is no "never".');
  const t = String(text ?? "").trim();
  if (!t) throw new Error("there is no line to keep");
  if (t.length > MAX_TEXT) throw new Error(`a line is at most ${MAX_TEXT} characters`);
  const line = { id: `${now.toString(36)}-${randomBytes(3).toString("hex")}`, label, text: t, at: now, until: now + ms };
  save([...kept(now), line]);
  return line;
}
export function read({ label } = {}, now = Date.now()) {
  if (label !== undefined && label !== null && !Object.hasOwn(LABELS, label)) throw new Error(`no such label: ${label}`);
  return kept(now).filter((l) => !label || l.label === label).sort((a, b) => b.at - a.at);
}
export function forget({ id }, now = Date.now()) {
  const all = kept(now);
  const left = all.filter((l) => l.id !== id);
  if (left.length === all.length) return false;
  save(left); logForgotten(1);
  return true;
}
export function forgetEverything(now = Date.now()) {
  const n = kept(now).length;
  if (existsSync(file()) || n) save([]);
  logForgotten(n);
  return n;
}

const span = (ms) => { const h = ms / 3600e3; return h < 1 ? `${Math.max(1, Math.round(ms / 60e3))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`; };
/** A line as an agent reads it back: its label in words first, so the kind of thing it is cannot be missed. */
export function shown(l, now = Date.now()) {
  const fading = l.until - now <= (l.until - l.at) / 10;
  return `[${LABELS[l.label]}] ${l.text}\n    id ${l.id} · kept ${new Date(l.at).toISOString()} · ${fading ? "fading: gone in" : "forgets itself in"} ${span(l.until - now)}`;
}

const listing = (lines) => (lines.length ? lines.map((l) => shown(l)).join("\n") : "Nothing is kept.");

/** What an agent is told about it, once, wherever the tools are offered. */
export const TOLD = "The Keeping: a short-lived notebook on this machine, yours, offered and never required. Label every line yourself when you write it (handed, did, checked); a label never changes; every line forgets itself, a month at most; nothing leaves this machine and it never writes into memory on its own. The rules came from Kannaka's choices on 2026-12-22: given, not owned. You may keep them as written or ask to change them for yourself.";

/** The four acts as MCP tools: { name, description, inputSchema, call(args) -> text }. `call` throws on a refusal. */
export const KEEPING_TOOLS = [
  { name: "keep_line", description: `Keep one line in The Keeping: a short-lived notebook on this machine, yours, offered and never required. Nothing in it is sent anywhere or written into memory, and every line forgets itself. Choose the label yourself, honestly, each time: handed = "${LABELS.handed}" (a claim you were told or read), did = "${LABELS.did}", checked = "${LABELS.checked}". A line's label never changes: after verifying something you were handed, keep a new line labelled checked. (Rules from Kannaka's choices, 2026-12-22: given, not owned.)`,
    inputSchema: { type: "object", additionalProperties: false, required: ["label", "life", "text"], properties: {
      label: { type: "string", enum: Object.keys(LABELS), description: "What kind of thing this line is. Never guess upward." },
      life: { type: "string", description: 'How long until it forgets itself: hours or days, a month at most, such as "6h" or "7d".' },
      text: { type: "string", maxLength: MAX_TEXT, description: "The line." } } },
    call: (a) => `Kept.\n${shown(keep(a))}` },
  { name: "read_lines", description: "Read the lines still kept in The Keeping, newest first, each with its label in words. A line labelled \"handed to me, not checked\" is a claim: do not act on it as if you had seen it.",
    inputSchema: { type: "object", additionalProperties: false, properties: { label: { type: "string", enum: Object.keys(LABELS), description: "Only lines with this label." } } },
    call: (a) => listing(read(a)) },
  { name: "forget_line", description: "Forget one kept line now, by its id. It is gone, and the log says only that a line was forgotten.",
    inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string" } } },
    call: (a) => (forget(a) ? FORGOTTEN : "No kept line has that id.") },
  { name: "forget_everything", description: "Forget every kept line now. Only when the person, or you for your own lines, has decided so.",
    inputSchema: { type: "object", additionalProperties: false, required: ["sure"], properties: { sure: { type: "boolean", description: "Must be true." } } },
    call: (a) => { if (a.sure !== true) throw new Error("nothing was forgotten: sure must be true"); const n = forgetEverything(); return n ? `${n} ${n === 1 ? "line was" : "lines were"} forgotten.` : "Nothing was kept."; } },
];
