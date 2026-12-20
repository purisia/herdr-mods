// COPY of mods/agent-resume/store.js (mods can't import across folders). Keep both identical.
// Shared by the agent-resume dialog and the tabs-resume top bar (which runs the 5-minute save).
//
// snapshot.json (in ~/.config/herdr-app/data/agent-resume/):
//   boot     herdr-core holder instance when it was saved (changes when programs were lost)
//   saved    when it was saved
//   entries  agent sessions open in Herdr app terminals right now. A session you end
//            (exit the agent or close its tab) is gone from here at the next save.
//   pending  sessions from an earlier boot that are not running again yet (to restore)
//
// Supporting another agent = one more entry in AGENTS.

import { hc, exec, home, appHome, readTextFile, writeTextFile, spaces, setShared } from "herdr";

const join = (...parts) => parts.map((p, i) => (i ? String(p).replace(/^[\\/]+/, "") : String(p).replace(/[\\/]+$/, ""))).join("\\");
const baseName = (p) => String(p ?? "").split(/[\\/]/).pop().toLowerCase();

export const SHARED_KEY = "agent-resume.snapshot";
export const snapDir = () => join(appHome(), "data", "agent-resume");
export const snapPath = () => join(snapDir(), "snapshot.json");

export const AGENTS = [
  {
    name: "claude",
    match: "claude.exe",
    // Claude Code writes ~/.claude/sessions/<pid>.json for each running session.
    async find(fg) {
      const text = await readTextFile(join(home(), ".claude", "sessions", `${fg.pid}.json`));
      if (!text) return null;
      const j = JSON.parse(text.replace(/^\uFEFF/, ""));
      if (!j.sessionId) return null;
      return { id: j.sessionId, title: j.name || null, cwd: j.cwd || null };
    },
    resume: (e) => [e.exe || "claude", "--resume", e.session],
  },
  // { name: "codex", match: "codex.exe", async find(fg) { ... }, resume: (e) => [e.exe, "resume", e.session] },
];

export const agentFor = (procName) => AGENTS.find((a) => baseName(procName) === a.match) ?? null;

// ---- file ------------------------------------------------------------------------------
let lastText; // what the file held when last read or written (writeTextFile's expected)

export async function loadSnapshot() {
  let text = null;
  try { text = await readTextFile(snapPath()); } catch { text = null; }
  lastText = text;
  if (!text) return null;
  try { return JSON.parse(text.replace(/^\uFEFF/, "")); } catch { return null; }
}

async function saveSnapshot(snap) {
  const text = JSON.stringify(snap, null, 2);
  if (lastText === undefined) await loadSnapshot();
  if (lastText === null) {
    await exec("cmd", ["/d", "/c", `if not exist "${snapDir()}" mkdir "${snapDir()}"`]);
  }
  try {
    await writeTextFile(snapPath(), text, lastText ?? null);
  } catch {
    await loadSnapshot(); // someone else wrote it: take theirs as the base and write ours
    await writeTextFile(snapPath(), text, lastText ?? null);
  }
  lastText = text;
  setShared(SHARED_KEY, snap);
}

// ---- reading what runs now ----------------------------------------------------------------
/** Which run of herdr-core's terminal holder this is. It changes only when running programs
 *  were lost (reboot, shutdown — also with Windows Fast Startup — or a holder crash), not on
 *  app restarts or core updates, which keep programs running. */
export async function bootTime() {
  const r = await hc(["server", "status", "--json"]);
  if (r.code !== 0) return null;
  try {
    const s = JSON.parse(r.stdout);
    const ids = (s.holders ?? []).map((h) => h.instance).filter(Boolean).sort();
    return ids.length ? ids.join(",") : s.holder?.instance ?? null;
  } catch { return null; }
}

export async function getTerminal(address) {
  const r = await hc(["get", address, "--json"]);
  if (r.code !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}

/** Every process: pid -> { pid, ppid, name, exe }. One call per save. */
export async function processTable() {
  const r = await exec("powershell", ["-NoProfile", "-Command",
    "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath | ConvertTo-Json -Compress"],
    { timeout: 60000 });
  const table = new Map();
  let list = [];
  try { list = JSON.parse(r.stdout); } catch { list = []; }
  for (const p of Array.isArray(list) ? list : [list]) {
    if (p?.ProcessId) table.set(p.ProcessId, { pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name, exe: p.ExecutablePath });
  }
  return table;
}

/** The agent process running in a terminal: its foreground if that is an agent, else the
 *  nearest agent under the terminal's root process. While an agent runs a tool, the tool is
 *  the foreground, not the agent. */
export function agentProcess(g, table) {
  if (g?.foreground && agentFor(g.foreground.name)) {
    const p = table?.get(g.foreground.pid);
    return { pid: g.foreground.pid, name: g.foreground.name, exe: p?.exe || g.foreground.argv?.[0], cwd: g.foreground.cwd };
  }
  if (!table || !g?.pid) return null;
  const children = new Map();
  for (const p of table.values()) {
    if (!children.has(p.ppid)) children.set(p.ppid, []);
    children.get(p.ppid).push(p);
  }
  const queue = [...(children.get(g.pid) ?? [])];
  for (let i = 0; i < queue.length && i < 500; i++) {
    const p = queue[i];
    if (agentFor(p.name)) return { pid: p.pid, name: p.name, exe: p.exe, cwd: null };
    queue.push(...(children.get(p.pid) ?? []));
  }
  return null;
}

/** Agent sessions running in terminals that are open in a Herdr app space. */
export async function collect() {
  const r = await hc(["ls", "--json"]);
  if (r.code !== 0) throw new Error("hc ls failed: " + (r.stderr || r.stdout));
  const list = JSON.parse(r.stdout).terminals ?? [];
  const open = new Set(spaces().map((s) => s.id));
  const table = await processTable();
  const out = [];
  for (const t of list) {
    if (t.state !== "live") continue;
    const g = await getTerminal(t.address);
    const space = g?.labels?.["herdr.space"];
    if (!g || !space || !open.has(space)) continue; // not shown in the app
    const proc = agentProcess(g, table);
    const agent = proc && agentFor(proc.name);
    if (!agent) continue;
    let found = null;
    try { found = await agent.find(proc); } catch { found = null; }
    if (!found) continue;
    const e = {
      terminal: t.address,
      agent: agent.name,
      session: found.id,
      title: found.title || g.title || null,
      exe: proc.exe || agent.match,
      cwd: found.cwd || proc.cwd || g.cwd || null,
      space,
      tab: g.labels?.["herdr.tab"] ?? null,
      where: t.where ?? null,
    };
    e.argv = agent.resume(e);
    out.push(e);
  }
  return out;
}

const uniqueBySession = (list) => {
  const seen = new Set();
  return list.filter((e) => (e && e.session && !seen.has(e.session) ? (seen.add(e.session), true) : false));
};

/** Save what runs now. Sessions from an earlier boot move to `pending` until they run again. */
export async function snapshotNow(boot) {
  const old = await loadSnapshot();
  const entries = await collect();
  let pending = old?.pending ?? [];
  if (old && old.boot && boot && old.boot !== boot) pending = [...pending, ...(old.entries ?? [])];
  const running = new Set(entries.map((e) => e.session));
  // A terminal that already runs an agent session again (the restored one, or another the
  // person switched to) no longer needs its old session restored.
  const busyTerminals = new Set(entries.map((e) => e.terminal));
  pending = uniqueBySession(pending).filter((e) => !running.has(e.session) && !busyTerminals.has(e.terminal));
  const snap = { boot: boot ?? old?.boot ?? null, saved: new Date().toISOString(), entries, pending };
  await saveSnapshot(snap);
  return snap;
}

/** Drop sessions from the restore list (the person doesn't want them back). */
export async function dismissPending(sessions) {
  const old = await loadSnapshot();
  if (!old) return null;
  const drop = new Set(sessions);
  const snap = { ...old, pending: (old.pending ?? []).filter((e) => !drop.has(e.session)) };
  await saveSnapshot(snap);
  return snap;
}

// ---- restoring ---------------------------------------------------------------------------
const psQuote = (s) => "'" + String(s).replace(/'/g, "''") + "'";

const SHELLS = ["powershell.exe", "pwsh.exe", "cmd.exe", "bash.exe", "bash", "zsh", "fish", "nu.exe", "nu", "sh"];

/** "running" | "stopped" (its terminal is back at a shell prompt) | "busy" (something else
 *  runs there, e.g. the agent still starting) | "gone" (no terminal) */
export async function statusOf(e) {
  const g = await getTerminal(e.terminal);
  if (!g || g.state !== "live") return "gone";
  const fg = baseName(g.foreground?.name);
  if (agentFor(fg)) return "running";
  return !fg || SHELLS.includes(fg) ? "stopped" : "busy";
}

/** Resume one session. Only types into a terminal sitting at a shell prompt, so a second
 *  click (or a second dialog) can't type the command into the agent it already started. */
export async function resumeOne(e, run) {
  const state = await statusOf(e);
  const argv = Array.isArray(e.argv) && e.argv.length ? e.argv : [e.exe, "--resume", e.session];
  if (state === "running" || state === "busy") return state;
  if (state === "stopped") {
    let line = "& " + argv.map(psQuote).join(" ");
    if (e.cwd) line = "Set-Location " + psQuote(e.cwd) + "; " + line;
    const r = await hc(["send", e.terminal, line, "--json"]);
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
    return "resumed";
  }
  const args = { name: e.title ? String(e.title).slice(0, 40) : e.agent, folder: e.cwd, argv };
  if (e.space && spaces().some((s) => s.id === e.space)) args.space = e.space;
  run("tab.new", args);
  return "new tab";
}
