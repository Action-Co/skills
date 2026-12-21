// Tabby demo app: a small local web server for the demo window.
//
// Serves the side-panel page and runs the view-tableau-dashboard CLI on the
// page's behalf. Dashboards open inside this page (no extra browser tabs).
// Started by "Start Tabby Demo.command"; listens on 127.0.0.1 only.

import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { headerNames, parseCsv } from "../tools/csv.ts";
import { createReportDownloader } from "./report-downloads.ts";
import { createReportStyler } from "./report-theme.ts";
import { loadTheme, renderThemedPage, themeSelection } from "./theme.ts";
import { createDemoThemes } from "./demo-themes.ts";
import { createTableauSessionLoader, type TableauSession } from "./tableau-sessions.ts";
import { buildDemoCatalog, demoSourceContext, type Demo } from "./demo-catalog.ts";
import { createOwidSource, OWID_ID, owidPrompt, owidProvenance, type PreparedOwid } from "./owid.ts";
import { createWorldBankSource, WORLD_BANK_ID, worldBankPrompt, worldBankProvenance, type PreparedWorldBank } from "./world-bank.ts";
import { exportPdf, pdfExportUnavailableReason } from "../../plugins/tableau-analytics/skills/view-tableau-dashboard/src/report-export.ts";
import { findChrome } from "../../plugins/tableau-analytics/skills/view-tableau-dashboard/src/session.ts";

const APP_DIR = import.meta.dir;
const themeConfig = readFileSync(join(APP_DIR, "..", "tabby-demo.conf"), "utf8");
const theme = loadTheme({ requested: themeSelection(themeConfig, process.env.TABBY_THEME) });
const demoThemes = createDemoThemes({ config: themeConfig, defaultBrand: theme.brand,
  labels: { action: "Action", apple: "Apple", aetna: "Aetna" } });
const pageTemplate = readFileSync(join(APP_DIR, "index.html"), "utf8")
  .replace("<!-- TABBY_DEMO_THEME_SWITCHER -->", demoThemes.markup)
  .replace("<!-- TABBY_DEMO_THEME_SCRIPT -->", demoThemes.enabled ? '<script src="/demo-theme-switcher.js"></script>' : "");
const themedPages = new Map(demoThemes.choices.map(({ id }) => {
  const brand = demoThemes.get(id)!;
  const render = (appearance?: "light" | "dark") => renderThemedPage(pageTemplate, brand, appearance)
    .replaceAll('/theme-assets/', `/theme-assets/${id}/`);
  return [id, { system: render(), light: render("light"), dark: render("dark") }];
}));
const REPO_DIR = join(APP_DIR, "..", "..");
const VIEW_DIR = join(REPO_DIR, "plugins/tableau-analytics/skills/view-tableau-dashboard");
const TABLEAU_VIZ = join(VIEW_DIR, "tableau-viz.sh");
const SESSIONS_FILE = join(VIEW_DIR, "temp/sessions.json");
const ARTIFACTS_DIR = join(VIEW_DIR, "artifacts");
const PORT = Number(process.env.TABBY_APP_PORT ?? 4747);
const PLUGIN_DIR = process.env.TABBY_PLUGIN_DIR ?? join(REPO_DIR, "plugins/tableau-analytics");
const DEMO_DIR = join(APP_DIR, "..");
const CONFIG_FILE = join(DEMO_DIR, "tabby-demo.conf");
const HOME = process.env.HOME ?? "";
const CHATS_FILE = join(VIEW_DIR, "temp/chats.json");
// CSV files attached in Ask Tabby. Under the repo (so the agent may read
// them) and ignored by git.
const UPLOADS_DIR = join(VIEW_DIR, "temp/uploads");
const CSV_TOOL = join(DEMO_DIR, "tools/tabby-csv.sh");
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_FILES_PER_MESSAGE = 5;
const WORKFLOW = "daily-executive-summary";
const owid = createOwidSource(join(VIEW_DIR, "temp/owid"));
const worldBank = createWorldBankSource(join(VIEW_DIR, "temp/world-bank"));

type StepState = "ok" | "error" | "retrying";
type Summary = {
  running: boolean;
  startedAt: number;
  ok: boolean | null;
  reportUrl: string | null;
  error: string | null;
  done: Record<string, StepState>;
};

// The demo list comes from the workflow in scripts.json, so dashboards added
// there show up in the menu automatically. The title-area copy shown above
// each dashboard comes from demo/dashboards.json (optional per dashboard).
// That file may also register standalone demos outside the summary workflow.
function loadDemos(): Demo[] {
  const all = JSON.parse(readFileSync(join(VIEW_DIR, "scripts.json"), "utf8"));
  let about = {};
  try {
    about = JSON.parse(readFileSync(join(APP_DIR, "..", "dashboards.json"), "utf8"));
  } catch {
    // No descriptions: dashboards show their title only.
  }
  const wf = all.find((s: { name: string }) => s.name === WORKFLOW);
  return buildDemoCatalog(wf?.steps ?? [], about);
}

const demos = loadDemos();
const shown = new Map<string, TableauSession>();
const ensureTableauSession = createTableauSessionLoader(shown, viz);
let summary: Summary | null = null;

async function viz(
  args: string[],
  env: Record<string, string> = {},
  onStderrLine?: (line: string) => void,
) {
  const proc = Bun.spawn([TABLEAU_VIZ, ...args], {
    cwd: VIEW_DIR,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, ...env },
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    readLines(proc.stderr, onStderrLine),
  ]);
  const code = await proc.exited;
  return { code, stdout, stderr };
}

// Bun looks commands up on the PATH the server started with and ignores later
// changes, so agent commands are found and run with the current PATH (which
// adds the agents' install folders and the presenter's shell PATH).
function which(cmd: string): string | null {
  return Bun.which(cmd, { PATH: process.env.PATH ?? "" });
}
function spawnCmd(cmd: string[], opts: { cwd: string; stdin: "ignore" | Blob; env: NodeJS.ProcessEnv }) {
  return Bun.spawn([which(cmd[0]) ?? cmd[0], ...cmd.slice(1)], { ...opts, stdout: "pipe", stderr: "pipe" });
}

// Reads a stream to the end, calling onLine for each complete line as it
// arrives. Returns the full text.
async function readLines(stream: ReadableStream<Uint8Array>, onLine?: (line: string) => void) {
  const decoder = new TextDecoder();
  let all = "";
  let pending = "";
  for await (const chunk of stream) {
    const text = decoder.decode(chunk, { stream: true });
    all += text;
    pending += text;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    if (onLine) lines.forEach(onLine);
  }
  if (onLine && pending) onLine(pending);
  return all;
}

// Per-dashboard progress from the workflow's log lines.
function stepUpdate(line: string): [string, StepState] | null {
  let m = line.match(/^finished: (\S+) \((ok|error)\)/);
  if (m) return [m[1], m[2] as StepState];
  if ((m = line.match(/^retrying (\S+) after:/))) return [m[1], "retrying"];
  if ((m = line.match(/^retry collected: (\S+) \(ok\)/))) return [m[1], "ok"];
  if ((m = line.match(/^retry for (\S+) (failed|errored):/))) return [m[1], "error"];
  return null;
}

function lastLine(text: string): string {
  const lines = text.trim().split("\n").filter(Boolean);
  return lines[lines.length - 1] ?? "unknown error";
}

function parseJson(text: string): Record<string, unknown> {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  return JSON.parse(text.slice(start, end + 1));
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

// Newest session the workflow opened for a dashboard URL since `since`.
function workflowTab(url: string, since: number): string | null {
  if (!existsSync(SESSIONS_FILE)) return null;
  try {
    const path = new URL(url).pathname;
    const sessions = JSON.parse(readFileSync(SESSIONS_FILE, "utf8")) as {
      url: string;
      tabUrl: string;
      createdAt: number;
    }[];
    const match = sessions
      .filter((s) => s.createdAt >= since && s.url.includes(path))
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    return match?.tabUrl ?? null;
  } catch {
    return null;
  }
}

async function showDemo(id: string, replay: boolean): Promise<Response> {
  const demo = demos.find((d) => d.id === id);
  if (!demo) return json({ error: `unknown demo: ${id}` }, 404);
  try { return json(await ensureTableauSession(demo, replay)); }
  catch (err) { return json({ error: (err as Error).message }, 500); }
}

async function waitReady(session: string): Promise<Response> {
  const r = await viz(["wait", "--session", session, "-f", "json"]);
  return r.code === 0 ? json({ ready: true }) : json({ ready: false, error: lastLine(r.stderr) });
}

function startSummary(): Response {
  if (summary?.running) return summaryStatus();
  const run: Summary = { running: true, startedAt: Date.now(), ok: null, reportUrl: null, error: null, done: {} };
  summary = run;
  // TABLEAU_VIZ_NO_OPEN keeps the workflow from opening browser tabs; this
  // page shows its dashboards and report instead.
  viz(["run", WORKFLOW, "--intent", "Building the daily executive summary", "-f", "json"], {
    TABLEAU_VIZ_NO_OPEN: "1",
  }, (line) => {
    const update = stepUpdate(line);
    if (update) run.done[update[0]] = update[1];
  }).then((r) => {
    run.running = false;
    run.ok = r.code === 0;
    run.reportUrl = workflowReportUrl(r.stdout);
    if (!run.ok) run.error = lastLine(r.stderr);
    else if (!run.reportUrl) run.error = lastLine(r.stderr) || "The workflow didn’t say where the report is.";
  });
  return summaryStatus();
}

// The workflow's JSON summary on stdout carries the served report URL (null
// when the bridge isn't up to serve it).
function workflowReportUrl(stdout: string): string | null {
  try {
    const url = JSON.parse(stdout).reportUrl;
    return typeof url === "string" && url.startsWith("http") ? url : null;
  } catch {
    return null;
  }
}

function summaryStatus(): Response {
  if (!summary) return json({ running: false, steps: [] });
  const since = summary.startedAt - 1000;
  const steps = demos.filter(d => d.inSummary).map((d) => ({
    id: d.id,
    label: d.label,
    tabUrl: workflowTab(d.url, since),
    done: summary?.done[d.id] ?? null,
  }));
  return json({ ...summary, steps });
}

// --- Ask Tabby: chat with the agent ------------------------------------------
// The page talks to the agent through these endpoints. Each agent adapter
// turns its own output into AgentEvents, so the page (and a future React
// chat UI) never depends on which agent is running.

// The dashboard on screen when a question was asked.
type ChatContext = { id: string; name: string; source?: "tableau" | "owid" | "world-bank" };
// `context`: the dashboards a question was about (older chats saved one object).
// `files`: CSV files attached to the question.
type ChatFile = { id: string; name: string; rows: number; columns: number };
type ChatMessage = { role: "user" | "assistant"; text: string; at: number; error?: boolean; context?: ChatContext[] | ChatContext; files?: ChatFile[] };
type Chat = {
  id: string;
  title: string;
  sessionId: string | null; // the agent's own conversation id, for follow-ups
  agent?: string; // which agent sessionId belongs to (chats before Codex: Claude)
  source?: "tableau" | "owid" | "world-bank";
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
};
type AgentEvent =
  | { type: "turn" } // the agent started a new message; drop the draft so far
  | { type: "delta"; text: string }
  | { type: "tool"; status: string }
  | { type: "done"; text: string; sessionId: string | null }
  | { type: "error"; message: string; sessionId: string | null };
type AgentRun = { kill: () => void; finished: Promise<void> };
type AgentAdapter = (text: string, sessionId: string | null, emit: (e: AgentEvent) => void) => AgentRun;

// Plain-language status for a tool call, so the audience sees what Tabby is
// doing without commands or file paths.
function toolStatus(name: string, input: Record<string, unknown>): string {
  if (name === "Bash" && /tabby-csv\.sh\s+sql\b/.test(String(input.command ?? ""))) return "Analyzing your file";
  if (name === "Bash" && /tabby-csv\.sh/.test(String(input.command ?? ""))) return "Reading your file";
  if (name === "Read" && String(input.file_path ?? "").includes("/temp/uploads/")) return "Reading your file";
  if (name === "Bash") {
    const sub = String(input.command ?? "").match(/tableau-viz\.sh\s+([a-z-]+)/)?.[1];
    if (sub === "ls") return "Checking which dashboards are open";
    if (sub === "wait") return "Waiting for the dashboard to load";
    if (sub === "run") return "Running a dashboard walkthrough";
    if (sub === "say") return "Posting a note on the dashboard";
    if (sub === "report" || sub === "export") return "Building the branded report";
    if (sub && ["status", "summary", "describe", "meta", "filter"].includes(sub)) return "Reading the dashboard";
    if (sub) return "Working in the dashboard";
    return "Working";
  }
  if (name === "Read" || name === "Grep" || name === "Glob") return "Reading the dashboard guide";
  if (name === "Write" || name === "Edit") return "Writing the report";
  if (name === "Skill") return "Getting ready";
  return "Thinking";
}

// Claude Code in headless mode, with the same plugin and settings the
// launcher used to start it with in the Terminal.
const claudeAgent: AgentAdapter = (text, sessionId, emit) => {
  const args = [
    "claude", "-p", text,
    "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--plugin-dir", PLUGIN_DIR,
    "--settings", join(DEMO_DIR, "agents/claude-settings.json"),
    "--append-system-prompt", readFileSync(join(DEMO_DIR, "opening-prompt.md"), "utf8"),
  ];
  if (sessionId) args.push("--resume", sessionId);
  const proc = spawnCmd(args, {
    cwd: REPO_DIR, stdin: "ignore",
    env: { ...process.env, TABLEAU_VIZ_NO_PDF: "1" },
  });
  let sid = sessionId;
  let ended = false;
  let stopped = false;
  const end = (e: AgentEvent) => {
    if (ended) return;
    ended = true;
    emit(e);
  };

  const onLine = (line: string) => {
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    if (ev.session_id) sid = ev.session_id;
    if (ev.parent_tool_use_id) return; // subagent chatter
    if (ev.type === "stream_event") {
      const e = ev.event;
      if (e.type === "message_start") emit({ type: "turn" });
      if (e.type === "content_block_delta" && e.delta?.type === "text_delta") emit({ type: "delta", text: e.delta.text });
    } else if (ev.type === "assistant") {
      for (const block of ev.message?.content ?? []) {
        if (block.type === "tool_use") emit({ type: "tool", status: toolStatus(block.name, block.input ?? {}) });
      }
    } else if (ev.type === "result") {
      if (ev.is_error) end({ type: "error", message: String(ev.result || "Tabby couldn’t answer that."), sessionId: sid });
      else end({ type: "done", text: String(ev.result ?? ""), sessionId: sid });
    }
  };

  const finished = Promise.all([readLines(proc.stdout, onLine), new Response(proc.stderr).text()])
    .then(async ([, stderr]) => {
      const code = await proc.exited;
      const message = stopped
        ? "Stopped."
        : code === 0 ? "Tabby stopped without an answer." : `Tabby stopped: ${lastLine(stderr)}`;
      end({ type: "error", message, sessionId: sid });
    });
  const kill = () => {
    stopped = true;
    proc.kill();
  };
  return { kill, finished };
};

// OpenAI Codex CLI (signs in with a ChatGPT plan) in headless mode. Codex has
// no plugin flag or system-prompt flag, so the first message of a chat carries
// the opening prompt and points Codex at the skill guides; follow-ups resume
// the Codex thread, which keeps them. It runs in Codex's workspace-write
// sandbox (the repo folder) with local network on, which tableau-viz.sh needs
// to reach the dashboards, and never stops to ask for approval.
const CODEX_SKILLS = `Your skills are the guides in ${PLUGIN_DIR}/skills/*/SKILL.md. `
  + `Before your first dashboard command in this chat, read ${VIEW_DIR}/SKILL.md, and follow it. `
  + `The dashboard CLI is ${TABLEAU_VIZ}.`;

const codexAgent: AgentAdapter = (text, sessionId, emit) => {
  const prompt = sessionId
    ? `${text}\n\nTabby report delivery: create HTML reports without --pdf. Return the HTML link; Tabby adds HTML and PDF download buttons. Do not launch Chrome or export PDFs from the chat agent.`
    : `${readFileSync(join(DEMO_DIR, "opening-prompt.md"), "utf8")}\n${CODEX_SKILLS}\n\n---\n\n${text}`;
  const args = [
    "codex", "exec", "--json", "--skip-git-repo-check",
    "--cd", REPO_DIR,
    "--sandbox", "workspace-write",
    "-c", "sandbox_workspace_write.network_access=true",
    "-c", 'approval_policy="never"',
  ];
  if (sessionId) args.push("resume", sessionId);
  args.push("-"); // prompt on stdin: the opening prompt is too long for an argument
  const proc = spawnCmd(args, {
    cwd: REPO_DIR, stdin: new Blob([prompt]),
    env: { ...process.env, TABLEAU_VIZ_NO_PDF: "1" },
  });
  let sid = sessionId;
  let answer = "";
  let lastError = "";
  let ended = false;
  let stopped = false;
  const end = (e: AgentEvent) => {
    if (ended) return;
    ended = true;
    emit(e);
  };

  // Codex sends whole messages, not text deltas, so each message replaces
  // the draft on the page.
  const onLine = (line: string) => {
    let ev;
    try { ev = JSON.parse(line); } catch { return; }
    if (ev.type === "thread.started" && ev.thread_id) sid = ev.thread_id;
    const item = ev.item ?? {};
    if (ev.type === "item.started") {
      if (item.type === "command_execution") emit({ type: "tool", status: toolStatus("Bash", { command: item.command }) });
      if (item.type === "file_change") emit({ type: "tool", status: toolStatus("Write", {}) });
    } else if (ev.type === "item.completed" && item.type === "agent_message") {
      answer = String(item.text ?? "");
      emit({ type: "turn" });
      emit({ type: "delta", text: answer });
    } else if (ev.type === "turn.completed") {
      end({ type: "done", text: answer, sessionId: sid });
    } else if (ev.type === "turn.failed") {
      end({ type: "error", message: String(ev.error?.message || lastError || "Tabby couldn’t answer that."), sessionId: sid });
    } else if (ev.type === "error") {
      // Codex also reports connection retries ("Reconnecting... 2/5") as
      // errors, so an error only ends the answer if Codex exits after it.
      lastError = String(ev.message ?? "");
    }
  };

  const finished = Promise.all([readLines(proc.stdout, onLine), new Response(proc.stderr).text()])
    .then(async ([, stderr]) => {
      const code = await proc.exited;
      const message = stopped
        ? "Stopped."
        : code === 0 ? "Tabby stopped without an answer." : `Tabby stopped: ${lastError || lastLine(stderr)}`;
      end({ type: "error", message, sessionId: sid });
    });
  const kill = () => {
    stopped = true;
    proc.kill();
  };
  return { kill, finished };
};

// --- Agents and in-app setup --------------------------------------------------
// One entry per supported agent, in the order AGENT=auto tries them. Each says
// how to install it (without an admin password) and how to sign in, so the
// page can set one up for a presenter who has never used a terminal.

type Agent = {
  id: string;
  name: string;
  command: string;
  adapter: AgentAdapter;
  install: string[];
  signIn: string[];
  // Sign-in with a link and one-time code, for when the browser sign-in can't
  // start (no browser callback needed).
  signInWithCode?: string[];
  signedIn: () => Promise<boolean>;
  // Asks one tiny question, to check the signed-in account can really use
  // the agent (signing in to ChatGPT doesn't mean the plan includes Codex).
  testChat: string[];
};

// Agents install to these folders; Finder-launched apps don't always have them
// on PATH.
function addToPath(...dirs: string[]) {
  const have = (process.env.PATH ?? "").split(":");
  process.env.PATH = [...dirs.filter((d) => d && !have.includes(d)), ...have].join(":");
}
addToPath(join(HOME, ".local/bin"), join(HOME, ".bun/bin"), join(HOME, ".npm-global/bin"), join(HOME, ".volta/bin"));

type RunResult = { code: number; stdout: string; stderr: string; timedOut: boolean };

// Stops a command and the programs it started (agents' commands are often a
// small launcher that starts the real program). SIGKILL, because a process
// the terminal has paused ignores gentler signals.
function killTree(pid: number) {
  Bun.spawnSync(["/usr/bin/pkill", "-KILL", "-P", String(pid)]);
  try { process.kill(pid, "SIGKILL"); } catch {}
}

// Runs a command until it exits or `timeout` ms pass, then kills it. Never
// waits on output that a leftover child keeps open. `detach` runs it in its
// own session with no terminal, so an interactive shell can't take over (and
// get paused by) the Terminal window the launcher runs in. `onSpawn` gets a
// function that stops the command, for Cancel.
async function runCmd(cmd: string[], opts: {
  timeout?: number;
  onLine?: (line: string) => void;
  cwd?: string;
  env?: Record<string, string | undefined>;
  detach?: boolean;
  onSpawn?: (stop: () => void) => void;
} = {}): Promise<RunResult> {
  const { timeout = 10000, onLine, cwd, env, detach = false, onSpawn } = opts;
  const resolved = [which(cmd[0]) ?? cmd[0], ...cmd.slice(1)];
  const full = detach ? ["/usr/bin/perl", "-MPOSIX", "-e", "POSIX::setsid(); exec @ARGV or exit 127", ...resolved] : resolved;
  let proc: ReturnType<typeof Bun.spawn>;
  try {
    proc = Bun.spawn(full, { cwd, env: env ?? { ...process.env }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  } catch (e) {
    return { code: 127, stdout: "", stderr: String(e), timedOut: false };
  }
  const stop = () => killTree(proc.pid);
  onSpawn?.(stop);
  let timedOut = false;
  const timer = timeout ? setTimeout(() => { timedOut = true; stop(); }, timeout) : null;
  const out: string[] = [];
  const err: string[] = [];
  const reading = Promise.all([
    readLines(proc.stdout as ReadableStream<Uint8Array>, (l) => { out.push(l); onLine?.(l); }),
    readLines(proc.stderr as ReadableStream<Uint8Array>, (l) => { err.push(l); onLine?.(l); }),
  ]);
  const code = await proc.exited;
  if (timer) clearTimeout(timer);
  await Promise.race([reading, Bun.sleep(500)]);
  return { code, stdout: out.join("\n"), stderr: err.join("\n"), timedOut };
}

// An agent the presenter already installed (for example with npm under nvm)
// is often only on the PATH their shell profile sets up, so ask their login
// shell for its PATH and add any folders missing here.
async function loadShellPath() {
  const marker = "__TABBY_PATH__";
  const r = await runCmd([process.env.SHELL || "/bin/zsh", "-ilc", `printf '\\n${marker}%s\\n' "$PATH"`], { timeout: 5000, detach: true });
  const line = r.stdout.split("\n").find((l) => l.startsWith(marker));
  if (!line) return; // No shell PATH: the folders above still apply.
  const have = (process.env.PATH ?? "").split(":");
  process.env.PATH = [...have, ...line.slice(marker.length).split(":").filter((d) => d && !have.includes(d))].join(":");
}

const quiet = (cmd: string[], timeout = 10000) => runCmd(cmd, { timeout });

// Codex installed with npm or Bun is a Node.js launcher (`#!/usr/bin/env
// node`), and many Macs don't have Node.js. Bun runs Node programs when it's
// started as "node", so a `node` link to the Bun running this server goes
// last on PATH: a real Node.js still wins, and Macs without one can run Codex.
// Called again after the shell PATH is read, to stay last.
const NODE_SHIM_DIR = join(VIEW_DIR, "temp/node-shim");
function addNodeShim() {
  try {
    mkdirSync(NODE_SHIM_DIR, { recursive: true });
    const link = join(NODE_SHIM_DIR, "node");
    if (!existsSync(link)) symlinkSync(process.execPath, link);
  } catch {
    return; // No shim: Macs with Node.js still work.
  }
  const rest = (process.env.PATH ?? "").split(":").filter((d) => d && d !== NODE_SHIM_DIR);
  process.env.PATH = [...rest, NODE_SHIM_DIR].join(":");
}

const TEST_QUESTION = "Reply with only the word OK.";

const AGENTS: Agent[] = [
  {
    id: "claude",
    name: "Claude Code",
    command: "claude",
    adapter: claudeAgent,
    install: ["bash", "-c", "curl -fsSL https://claude.ai/install.sh | bash"],
    signIn: ["claude", "auth", "login"],
    testChat: ["claude", "-p", TEST_QUESTION, "--output-format", "json"],
    signedIn: async () => {
      const r = await quiet(["claude", "auth", "status"]);
      try { return JSON.parse(r.stdout).loggedIn === true; } catch { return false; }
    },
  },
  {
    id: "codex",
    name: "Codex (ChatGPT)",
    command: "codex",
    adapter: codexAgent,
    install: [process.execPath, "install", "-g", "@openai/codex"], // the Bun running this server
    signIn: ["codex", "login"],
    signInWithCode: ["codex", "login", "--device-auth"],
    testChat: [
      "codex", "exec", "--json", "--skip-git-repo-check", "--ephemeral",
      "--sandbox", "read-only", "-c", 'approval_policy="never"', TEST_QUESTION,
    ],
    signedIn: async () => (await quiet(["codex", "login", "status"])).code === 0,
  },
];

// AGENT= in tabby-demo.conf: auto, none, or an agent id.
function configuredAgent(): string {
  try {
    return readFileSync(CONFIG_FILE, "utf8").match(/^AGENT=(\S*)/m)?.[1] || "auto";
  } catch {
    return "auto";
  }
}
function saveConfiguredAgent(id: string) {
  let text = "";
  try { text = readFileSync(CONFIG_FILE, "utf8"); } catch {}
  text = /^AGENT=/m.test(text) ? text.replace(/^AGENT=.*$/m, `AGENT=${id}`) : `${text}AGENT=${id}\n`;
  writeFileSync(CONFIG_FILE, text);
}

// The last test-question result per agent, so an agent that's signed in but
// can't answer isn't turned on again at the next launch.
type CheckResult = { ok: boolean; code?: string; message?: string; at: number };
const CHECKS_FILE = join(VIEW_DIR, "temp/tabby-agents.json");
function loadChecks(): Record<string, CheckResult> {
  try { return JSON.parse(readFileSync(CHECKS_FILE, "utf8")); } catch { return {}; }
}
function saveCheck(id: string, result: CheckResult) {
  try { writeFileSync(CHECKS_FILE, JSON.stringify({ ...loadChecks(), [id]: result }, null, 2)); } catch {}
}

async function agentStates() {
  const checks = loadChecks();
  return Promise.all(AGENTS.map(async (a) => {
    const installed = Boolean(which(a.command));
    const signedIn = installed && (await a.signedIn());
    return { id: a.id, name: a.name, installed, signedIn, check: checks[a.id] ?? null };
  }));
}

// The agent Ask Tabby uses: the configured one, or for auto the first that is
// installed and signed in. Null turns the chat off.
let agent: Agent | null = null;
async function pickAgent() {
  const wanted = configuredAgent();
  const states = await agentStates();
  const ready = states.find((s) => s.installed && s.signedIn && s.check?.ok !== false
    && (wanted === "auto" || wanted === s.id));
  agent = wanted === "none" ? null : AGENTS.find((a) => a.id === ready?.id) ?? null;
  return states;
}
const firstPick = loadShellPath().then(addNodeShim).then(pickAgent);

type SetupStep = "install" | "signin" | "verify" | "done" | "error";
type SignInMethod = "browser" | "code" | "terminal";
// detail: the newest line of setup output, so a slow step visibly moves.
// code: a short id for the failure (shown to the presenter and in the copied
// details); message: what went wrong and what to do, in plain language.
type Setup = {
  agent: string;
  step: SetupStep;
  message: string | null;
  code: string | null;
  failedAt: SetupStep | null;
  raw: string | null;
  signInUrl: string | null;
  signInCode: string | null; // set when signing in with a code
  method: SignInMethod;
  detail: string | null;
  stepStartedAt: number; // for the elapsed time the dialog shows
  cancelled?: boolean;
};

class SetupError extends Error {
  constructor(public code: string, message: string, public raw = "") {
    super(message);
  }
}

// Turns a failed install's output into a reason the presenter can act on.
// "Codex", not "Codex (ChatGPT)", inside sentences.
const shortName = (a: Agent) => a.name.replace(/ \(.*\)$/, "");

function installError(agentInfo: Agent, output: string, code: number, timedOut: boolean): SetupError {
  const a = { ...agentInfo, name: shortName(agentInfo) };
  const raw = lastLine(output);
  const from = a.id === "codex" ? "npm (registry.npmjs.org)" : "claude.ai and downloads.claude.ai";
  if (timedOut) {
    return new SetupError("INSTALL_TIMEOUT", `Installing ${a.name} took longer than 5 minutes, so Tabby stopped it. The network may be slow or blocking the download. Try again on a different network (for example, off VPN).`, raw);
  }
  if (/ConnectionRefused|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|getaddrinfo|could not resolve|network|proxy|certificate|SSL|TLS|UNABLE_TO_GET_ISSUER|SELF_SIGNED|\b40[37] (Forbidden|Proxy)/i.test(output)) {
    return new SetupError("INSTALL_NETWORK", `Tabby couldn’t download ${a.name}. This Mac’s network may be blocking it (a VPN or company firewall). Try a different network, or ask IT to allow downloads from ${from}.`, raw);
  }
  if (/ENOSPC|no space left/i.test(output)) {
    return new SetupError("INSTALL_DISK", `There isn’t enough free disk space to install ${a.name}. Free up some space and try again.`, raw);
  }
  if (/EACCES|EPERM|permission denied|operation not permitted/i.test(output)) {
    return new SetupError("INSTALL_PERMISSION", `This Mac didn’t let Tabby write to the install folder in your home folder. Ask IT whether software installs are restricted on this Mac.`, raw);
  }
  if (code === 0) {
    return new SetupError("INSTALL_NOT_FOUND", `${a.name} installed, but Tabby can’t find it. Quit the demo (press Return in the Terminal window), start it again, and choose Set up Ask Tabby.`, raw);
  }
  return new SetupError("INSTALL_FAILED", `Installing ${a.name} didn’t finish: ${raw.replace(/^error:\s*/i, "")}`, raw);
}

// Same for a sign-in that didn't leave the agent signed in.
function signInError(agentInfo: Agent, output: string, timedOut: boolean, job: Setup): SetupError {
  const a = { ...agentInfo, name: shortName(agentInfo) };
  const raw = output.trim() ? lastLine(output) : "";
  const account = a.id === "codex" ? "ChatGPT" : "Claude";
  const codeHint = agentInfo.signInWithCode && job.method === "browser" ? " Or choose Sign in with a code." : "";
  if (timedOut) {
    return new SetupError("SIGNIN_TIMEOUT", job.method === "code"
      ? `The sign-in code expired before sign-in was finished. Try again, and enter the new code on the sign-in page.`
      : `Sign-in wasn’t finished within 10 minutes. Try again, and finish signing in in the browser window that opens.${codeHint}`, raw);
  }
  if (/already in use|EADDRINUSE/i.test(output)) {
    return new SetupError("SIGNIN_BUSY", `Another ${a.name} sign-in is already waiting. Close any other ${a.name} sign-in windows (including in Terminal), then try again.`, raw);
  }
  if (/workspace|not enabled|not allowed|disabled|admin|forbidden|\b403\b|unauthorized|\b401\b/i.test(output)) {
    return new SetupError("SIGNIN_NOT_ALLOWED", a.id === "codex"
      ? `Your ChatGPT account signed in, but it isn’t allowed to use Codex. On a ChatGPT Business or Enterprise plan, ask your workspace admin to turn on Codex, then try again.`
      : `Your Claude account signed in, but it isn’t allowed to use Claude Code. Ask your Claude admin to turn it on, then try again.`, raw);
  }
  // The agent quit before it gave a sign-in page: say so, with its own words.
  if (job.method === "browser" && !job.signInUrl) {
    return new SetupError("SIGNIN_NO_PAGE", `${a.name} didn’t start its sign-in page.${raw ? ` It said: “${raw.replace(/[.\s]+$/, "")}”.` : ""}${codeHint || " Try again."}`, raw);
  }
  if (job.method === "code" && !job.signInCode) {
    return new SetupError("SIGNIN_NO_CODE", `${a.name} didn’t give a sign-in code.${raw ? ` It said: “${raw.replace(/[.\s]+$/, "")}”.` : ""} If you use a ChatGPT Business or Enterprise workspace, your admin may need to allow sign-in with a code.`, raw);
  }
  return new SetupError("SIGNIN_FAILED", job.method === "code"
    ? `Sign-in didn’t finish. Try again, and enter the code on the sign-in page with your ${account} account.`
    : `Sign-in didn’t finish. Try again, and sign in with your ${account} account in the browser window that opens.${codeHint}`, raw);
}
// Why an agent that's signed in couldn't answer, from its own error text.
// Used for the setup check and for errors during a chat.
function explainAgentError(agentInfo: Agent, said: string): { code: string; message: string } | null {
  const name = shortName(agentInfo);
  const account = agentInfo.id === "codex" ? "ChatGPT" : "Claude";
  if (/usage limit|rate limit|quota|too many requests|\b429\b|out of credits|credit balance/i.test(said)) {
    return { code: "AGENT_LIMIT", message: `Your ${account} plan has used up its ${name} allowance for now. Try again later, or ask your admin about your plan’s limits.` };
  }
  if (/not logged in|log ?in again|sign ?in again|please (log|sign) ?in|token (has )?expired|invalid token|refresh token|\b401\b|unauthorized/i.test(said)) {
    return { code: "AGENT_SIGNED_OUT", message: `${name} isn’t signed in anymore. Choose Switch AI assistant (lower left) and pick ${account} to sign in again.` };
  }
  if (/plan|upgrade|subscription|not (available|included|enabled|allowed)|entitle|workspace|admin|forbidden|\b403\b|permission/i.test(said)) {
    return {
      code: "AGENT_NO_ACCESS",
      message: agentInfo.id === "codex"
        ? "You’re signed in to ChatGPT, but your plan or workspace can’t use Codex. Codex comes with ChatGPT Plus, Pro, Business, Enterprise and Edu; on Business or Enterprise, your workspace admin also has to turn on Codex."
        : "You’re signed in to Claude, but your plan can’t use Claude Code. Claude Code comes with Claude Pro, Max, Team and Enterprise; on Team or Enterprise, your admin may have to turn it on.",
    };
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|getaddrinfo|network|stream disconnected|error sending request|certificate/i.test(said)) {
    return { code: "AGENT_NETWORK", message: `${name} couldn’t reach ${account}. Check the internet connection (or try off VPN) and try again.` };
  }
  return null;
}

// The answer and any error messages in an agent's JSON output (Codex JSON
// lines, or Claude's single JSON result).
function readAgentOutput(output: string): { answer: string; problem: string } {
  let answer = "";
  let problem = "";
  for (const line of output.split("\n")) {
    let ev;
    try { ev = JSON.parse(line); } catch { continue; }
    if (ev.item?.type === "agent_message") answer += String(ev.item.text ?? "");
    if (ev.type === "result") {
      if (ev.is_error) problem = String(ev.result ?? ev.error ?? "");
      else answer += String(ev.result ?? "");
    }
    if (ev.type === "error" && ev.message) problem = String(ev.message);
    if (ev.type === "turn.failed") problem = String(ev.error?.message ?? problem);
  }
  return { answer, problem };
}

const CHECK_TIMEOUT = 90 * 1000;

// Asks the agent a test question. Returns why it can't answer, or null.
async function checkAgent(a: Agent): Promise<SetupError | null> {
  const r = await setupStep(a.testChat, undefined, CHECK_TIMEOUT);
  const { answer, problem } = readAgentOutput(r.output);
  const name = shortName(a);
  if (!r.timedOut && r.code === 0 && /\bok\b/i.test(answer)) return null;
  const said = problem || (r.output ? lastLine(r.output) : "");
  if (r.timedOut) return new SetupError("CHECK_TIMEOUT", `${name} didn’t answer a test question within 90 seconds. Check the internet connection and try again.`, said);
  const known = explainAgentError(a, said);
  if (known) return new SetupError(known.code, known.message, said);
  return new SetupError("CHECK_FAILED", `${name} is signed in but couldn’t answer a test question.${said ? ` It said: “${said.replace(/[.\s]+$/, "")}”.` : ""}`, said);
}

// "Sign in another way": opens a Terminal window that runs the agent's
// sign-in, so the presenter only signs in in the browser (nothing to type).
const SIGNIN_SCRIPT = join(VIEW_DIR, "temp/tabby-signin.command");
// What the Terminal sign-in printed and its exit status, so Tabby can tell
// when it stopped without signing in instead of waiting the full 10 minutes.
const SIGNIN_OUT = join(VIEW_DIR, "temp/tabby-signin.out");
const SIGNIN_STATUS = join(VIEW_DIR, "temp/tabby-signin.status");
const shq = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;
async function openSignInTerminal(a: Agent) {
  const cmd = [which(a.signIn[0]) ?? a.signIn[0], ...a.signIn.slice(1)].map(shq).join(" ");
  const name = shortName(a);
  for (const f of [SIGNIN_OUT, SIGNIN_STATUS]) rmSync(f, { force: true });
  writeFileSync(SIGNIN_SCRIPT, [
    "#!/bin/bash",
    `export PATH=${shq(process.env.PATH ?? "")}`,
    "clear",
    `echo ${shq(`Signing in to ${name} for Tabby…`)}`,
    `echo ${shq("Your browser should open a sign-in page. Sign in there; you don't need to type anything here.")}`,
    "echo",
    `${cmd} 2>&1 | tee ${shq(SIGNIN_OUT)}`,
    "status=${PIPESTATUS[0]}",
    `echo "$status" > ${shq(SIGNIN_STATUS)}`,
    "echo",
    `if [ "$status" = 0 ]; then echo ${shq("Signed in. You can close this window and go back to Tabby.")}; `
      + `else echo ${shq("Sign-in didn't start. Close this window and go back to Tabby to see what went wrong.")}; fi`,
    "",
  ].join("\n"), { mode: 0o755 });
  logSetup(`open -a Terminal ${SIGNIN_SCRIPT} (${a.signIn.join(" ")})`);
  return runCmd(["/usr/bin/open", "-a", "Terminal", SIGNIN_SCRIPT], { timeout: 15000 });
}

// Waits until the agent is signed in, however that happens (the sign-in
// command, a Terminal window, or another app), checking every few seconds.
// Resolves true when signed in, false on timeout or when stopped.
function waitForSignIn(a: Agent, timeout: number, gaveUp?: () => boolean) {
  let stopped = false;
  const done = (async () => {
    const until = Date.now() + timeout;
    while (!stopped && Date.now() < until) {
      await Bun.sleep(3000);
      if (!stopped && (await a.signedIn())) return true;
      if (gaveUp?.()) return false;
    }
    return false;
  })();
  return { done, stop: () => { stopped = true; } };
}

let setup: Setup | null = null;
let stopSetupStep: (() => void) | null = null;
const SIGN_IN_TIMEOUT = 10 * 60 * 1000;
const SIGN_IN_CODE_TIMEOUT = 15 * 60 * 1000; // how long a Codex sign-in code lasts
const INSTALL_TIMEOUT = 5 * 60 * 1000;
const SETUP_LOG = join(VIEW_DIR, "temp/tabby-setup.log");
const ANSI = /\x1b\[[0-9;]*[a-zA-Z]/g;
function logSetup(line: string) {
  try { appendFileSync(SETUP_LOG, `${new Date().toISOString()} ${line}\n`); } catch {}
}

// Runs one setup command, passing each output line to onLine.
async function setupStep(cmd: string[], onLine: ((line: string) => void) | undefined, timeout: number) {
  logSetup(`$ ${cmd.join(" ")}`);
  const r = await runCmd(cmd, {
    timeout,
    cwd: HOME,
    env: { ...process.env, NO_COLOR: "1" },
    onLine: (raw) => {
      const line = raw.replace(ANSI, "");
      logSetup(line);
      onLine?.(line);
    },
    onSpawn: (stop) => { stopSetupStep = stop; },
  });
  stopSetupStep = null;
  logSetup(`exit ${r.code}${r.timedOut ? " (timed out)" : ""}`);
  return { code: r.code, output: `${r.stdout}\n${r.stderr}`.replace(ANSI, "").trim(), timedOut: r.timedOut };
}

// Installs the agent if needed, then signs in (the agent opens the browser),
// then makes it the demo's agent. The page polls /api/agents/setup.
async function runSetup(a: Agent, method: SignInMethod) {
  const job: Setup = {
    agent: a.id, step: "install", message: null, code: null, failedAt: null, raw: null,
    signInUrl: null, signInCode: null, method, detail: null, stepStartedAt: Date.now(),
  };
  const check = () => { if (job.cancelled) throw new SetupError("CANCELLED", "Setup was cancelled."); };
  const progress = (line: string) => {
    const text = line.trim();
    if (text) job.detail = text.length > 120 ? text.slice(0, 117) + "…" : text;
  };
  setup = job;
  try {
    if (!which(a.command)) { // installed since the demo started?
      await loadShellPath();
      addNodeShim();
    }
    check();
    if (!which(a.command)) {
      const r = await setupStep(a.install, progress, INSTALL_TIMEOUT);
      check();
      // Bun may install global commands outside ~/.bun/bin (BUN_INSTALL).
      const bin = (await quiet([process.execPath, "pm", "bin", "-g"])).stdout.trim();
      if (bin) addToPath(bin);
      if (r.timedOut || r.code !== 0 || !which(a.command)) throw installError(a, r.output, r.code, r.timedOut);
    }
    job.detail = null;
    const signedIn = await a.signedIn();
    check();
    if (!signedIn) {
      job.step = "signin";
      job.stepStartedAt = Date.now();
      let r = { code: 0, output: "", timedOut: false };
      if (method === "terminal") {
        const opened = await openSignInTerminal(a);
        if (opened.code !== 0) throw new SetupError("SIGNIN_TERMINAL", "Tabby couldn’t open a Terminal window for the sign-in. Try again.", lastLine(opened.stderr));
        // The sign-in in Terminal ended without signing in: stop waiting.
        const exited = () => existsSync(SIGNIN_STATUS) && readFileSync(SIGNIN_STATUS, "utf8").trim() !== "0";
        const wait = waitForSignIn(a, SIGN_IN_TIMEOUT, exited);
        stopSetupStep = wait.stop;
        const ok = await wait.done;
        stopSetupStep = null;
        if (!ok && exited() && !(await a.signedIn())) {
          let out = "";
          try { out = readFileSync(SIGNIN_OUT, "utf8").replace(ANSI, "").trim(); } catch {}
          for (const line of out.split("\n")) logSetup(`terminal: ${line}`);
          const said = out ? lastLine(out) : "";
          throw new SetupError("SIGNIN_TERMINAL_FAILED", `${shortName(a)}’s sign-in stopped before it opened a sign-in page.${said ? ` It said: “${said.replace(/[.\s]+$/, "")}”.` : ""} Copy the details below and send them to whoever is helping you.`, said);
        }
        r = { code: ok ? 0 : 1, output: "", timedOut: !ok && !job.cancelled };
      } else {
        // Also notice a sign-in finished somewhere else, and stop waiting.
        const watch = waitForSignIn(a, method === "code" ? SIGN_IN_CODE_TIMEOUT : SIGN_IN_TIMEOUT);
        watch.done.then((ok) => { if (ok) stopSetupStep?.(); });
        const withCode = method === "code" && a.signInWithCode;
        r = await setupStep(withCode ? a.signInWithCode! : a.signIn, (line) => {
          job.signInUrl ??= line.match(/https:\/\/\S+/)?.[0] ?? null;
          if (withCode) job.signInCode ??= line.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,6}\b/)?.[0] ?? null;
        }, withCode ? SIGN_IN_CODE_TIMEOUT : SIGN_IN_TIMEOUT);
        watch.stop();
      }
      job.detail = null;
      check();
      if (!(await a.signedIn())) {
        if (method === "terminal") {
          throw new SetupError("SIGNIN_TIMEOUT", "Sign-in wasn’t finished within 10 minutes. Try again, and sign in in the browser page the Terminal window opens.");
        }
        throw signInError(a, r.output, r.timedOut, job);
      }
    }
    check();
    // Signed in isn't enough: make sure the account can really use the agent.
    job.step = "verify";
    job.stepStartedAt = Date.now();
    const problem = await checkAgent(a);
    check();
    saveCheck(a.id, problem ? { ok: false, code: problem.code, message: problem.message, at: Date.now() } : { ok: true, at: Date.now() });
    if (problem) throw problem;
    saveConfiguredAgent(a.id);
    await pickAgent();
    job.step = "done";
  } catch (e) {
    if (job.cancelled) return; // Cancel already reported it
    job.failedAt = job.step;
    job.step = "error";
    job.message = e instanceof Error ? e.message : String(e);
    job.code = e instanceof SetupError ? e.code : "UNEXPECTED";
    job.raw = e instanceof SetupError ? e.raw : null;
    logSetup(`error ${job.code}: ${job.message}${job.raw ? ` [${job.raw}]` : ""}`);
  }
}

// A plain-text report the presenter copies from the setup dialog and sends to
// whoever helps them. Home folder paths, emails and link parameters are
// removed.
function scrub(text: string): string {
  return text
    .split(HOME).join("~")
    .replace(/\/Users\/[^/\s:]+/g, "~")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "<email>")
    .replace(/(https?:\/\/[^\s?]+)\?\S*/g, "$1?<removed>");
}

async function diagnostics(): Promise<Response> {
  await firstPick;
  const run = async (cmd: string[]) => {
    const r = await quiet(cmd, 5000);
    return (r.stdout.trim() || r.stderr.trim() || `exit ${r.code}`).split("\n")[0];
  };
  const states = await agentStates();
  const lines: string[] = [];
  lines.push("Tabby Ask Tabby setup details");
  lines.push(`Time: ${new Date().toISOString()}`);
  if (setup) {
    lines.push("", "Setup");
    lines.push(`Agent: ${AGENTS.find((a) => a.id === setup?.agent)?.name ?? setup.agent}`);
    lines.push(`Result: ${setup.step}${setup.failedAt ? ` (failed at ${setup.failedAt === "signin" ? "sign-in" : setup.failedAt})` : ""}`);
    if (setup.code) lines.push(`Error code: ${setup.code}`);
    if (setup.message) lines.push(`Message: ${setup.message}`);
    if (setup.raw) lines.push(`Last output: ${setup.raw}`);
  }
  lines.push("", "Agents");
  lines.push(`AGENT setting: ${configuredAgent()}; in use: ${agent?.name ?? "none"}`);
  for (const st of states) {
    const a = AGENTS.find((x) => x.id === st.id)!;
    const path = which(a.command);
    const version = path ? await run([a.command, "--version"]) : "";
    lines.push(`${a.name}: ${path ? `installed at ${path} (${version})` : "not found"}; ${st.signedIn ? "signed in" : "not signed in"}`);
    if (st.check) lines.push(`  Last test question: ${st.check.ok ? "answered" : `failed (${st.check.code}: ${st.check.message})`} at ${new Date(st.check.at).toISOString()}`);
  }
  lines.push("", "This Mac");
  lines.push(`macOS ${await run(["sw_vers", "-productVersion"])} (${process.arch}); shell ${process.env.SHELL ?? "unknown"}; Bun ${Bun.version}`);
  lines.push(`Tabby: ${await run(["git", "-C", REPO_DIR, "rev-parse", "--short", "HEAD"])} on ${await run(["git", "-C", REPO_DIR, "branch", "--show-current"])}`);
  lines.push(`PATH: ${process.env.PATH ?? ""}`);
  let log = "";
  try { log = readFileSync(SETUP_LOG, "utf8"); } catch {}
  const tail = log.trim().split("\n").slice(-40);
  lines.push("", `Setup log (last ${tail.length} lines of view-tableau-dashboard/temp/tabby-setup.log)`, ...tail);
  return json({ text: scrub(lines.join("\n")) });
}

// The setup job as the page sees it, with seconds spent on the current step.
function setupView() {
  return setup && { ...setup, elapsed: Math.round((Date.now() - setup.stepStartedAt) / 1000) };
}

function startSetup(id: string, method: string | null): Response {
  const a = AGENTS.find((x) => x.id === id);
  if (!a) return json({ error: `unknown agent: ${id}` }, 404);
  if (setup && ["install", "signin", "verify"].includes(setup.step)) return json({ error: "Setup is already running." }, 409);
  runSetup(a, method === "code" && a.signInWithCode ? "code" : method === "terminal" ? "terminal" : "browser");
  return json(setupView());
}

// Cancel answers right away, whatever step setup is on: the page shows
// "cancelled" at once, and the step's command (if any) is stopped.
function cancelSetup(): Response {
  const job = setup;
  if (job && ["install", "signin", "verify"].includes(job.step)) {
    job.cancelled = true;
    job.failedAt = job.step;
    job.step = "error";
    job.code = "CANCELLED";
    job.message = "Setup was cancelled.";
    logSetup("error CANCELLED: Setup was cancelled.");
  }
  stopSetupStep?.();
  stopSetupStep = null;
  return json({ cancelled: true, setup: job });
}

function loadChats(): Chat[] {
  try {
    return JSON.parse(readFileSync(CHATS_FILE, "utf8"));
  } catch {
    return [];
  }
}
const chats = loadChats();
const running = new Map<string, AgentRun>();
function saveChats() {
  writeFileSync(CHATS_FILE, JSON.stringify(chats.filter((c) => c.messages.length), null, 2));
}

function chatList(): Response {
  const list = chats
    .filter((c) => c.messages.length)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(({ id, title, updatedAt }) => ({ id, title, updatedAt, running: running.has(id) }));
  return json(list);
}

function createChat(): Response {
  const now = Date.now();
  const chat: Chat = { id: crypto.randomUUID(), title: "", sessionId: null, createdAt: now, updatedAt: now, messages: [] };
  chats.push(chat);
  return json({ id: chat.id });
}

// Deleting a chat stops an answer in progress, drops it from the saved list,
// and deletes the files attached in it.
function deleteChat(chat: Chat): Response {
  running.get(chat.id)?.kill();
  running.delete(chat.id);
  for (const m of chat.messages) for (const f of m.files ?? []) removeUpload(f.id);
  chats.splice(chats.indexOf(chat), 1);
  saveChats();
  return json({ deleted: true });
}

// The page sends the ids of the dashboards a question is about (the one on
// screen, or ones the presenter picked); names and dashboard sessions come
// from this server, not the page.
function contextFor(ids: unknown): ChatContext[] {
  const list = Array.isArray(ids) ? ids : ids ? [ids] : [];
  return demos
    .filter((d) => list.includes(d.id))
    .map((d) => ({ id: d.id, name: d.contextName, source: "tableau" as const }));
}

// Tells the agent which dashboards to answer from. The saved message keeps
// the presenter's own words.
function withContext(text: string, context: ChatContext[]): string {
  if (!context.length) return text;
  const named = context.map((c) => {
    const session = shown.get(c.id)?.session;
    return `${c.name}${session ? ` (dashboard session ${session})` : " (opening in the demo window; wait for it with tableau-viz.sh ls)"}`;
  });
  const which = named.length === 1 ? `the ${named[0]} dashboard` : `these dashboards: ${named.join("; ")}`;
  const notes = context.map(c => demos.find(d => d.id === c.id)).filter((d): d is Demo => Boolean(d))
    .map(d => `${d.contextName}: ${demoSourceContext(d)}`).join("\n");
  return `[Source: Tableau Public. This is the only active provider for this message. Ignore OWID and World Bank data from earlier messages. Context: the presenter wants answers from ${which}. `
    + `Answer from ${context.length === 1 ? "it" : "them"} unless the question clearly asks about something else.]\n${notes}\n\n${text}`;
}

// --- CSV uploads ----------------------------------------------------------------
// The page uploads each file as soon as the presenter attaches it, then sends
// the upload ids with the question. Each upload is a folder with the file
// (under its own name, so the agent sees a meaningful name) and upload.json.

type Upload = ChatFile & { path: string; columnNames: string[] };
const UPLOAD_ID = /^[0-9a-f-]{36}$/;

function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop()!.replace(/[^\w .()-]+/g, "_").replace(/^[.\s]+/, "").slice(0, 100);
  return /\.csv$/i.test(base) ? base : `${base || "file"}.csv`;
}

async function saveUpload(req: Request): Promise<Response> {
  let name = "file.csv";
  try { name = decodeURIComponent(req.headers.get("x-file-name") ?? name); } catch {}
  const type = req.headers.get("content-type") ?? "";
  if (!/\.csv$/i.test(name) && !/csv/i.test(type)) return json({ error: "Only .csv files can be attached." }, 415);
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES) return json({ error: "This file is over 50 MB." }, 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_UPLOAD_BYTES) return json({ error: "This file is over 50 MB." }, 413);
  const text = new TextDecoder("utf-8").decode(bytes);
  if (text.includes("\u0000")) return json({ error: "This doesn’t look like a CSV file." }, 415);
  const rows = parseCsv(text);
  if (rows.length < 2) return json({ error: "This file has no data rows." }, 422);

  const id = crypto.randomUUID();
  const dir = join(UPLOADS_DIR, id);
  mkdirSync(dir, { recursive: true });
  const upload: Upload = {
    id,
    name: safeFileName(name),
    rows: rows.length - 1,
    columns: rows[0].length,
    columnNames: headerNames(rows[0]),
    path: "",
  };
  upload.path = join(dir, upload.name);
  writeFileSync(upload.path, bytes);
  writeFileSync(join(dir, "upload.json"), JSON.stringify(upload, null, 2));
  return json({ id, name: upload.name, rows: upload.rows, columns: upload.columns });
}

function loadUpload(id: unknown): Upload | null {
  if (typeof id !== "string" || !UPLOAD_ID.test(id)) return null;
  try {
    return JSON.parse(readFileSync(join(UPLOADS_DIR, id, "upload.json"), "utf8"));
  } catch {
    return null;
  }
}

function removeUpload(id: string) {
  if (UPLOAD_ID.test(id)) rmSync(join(UPLOADS_DIR, id), { recursive: true, force: true });
}

// Tells the agent where the attached files are and how to analyze them. The
// saved message keeps only the file names.
function withFiles(text: string, uploads: Upload[]): string {
  if (!uploads.length) return text;
  const list = uploads.map((u) => {
    const cols = u.columnNames.slice(0, 40).join(", ") + (u.columnNames.length > 40 ? ", …" : "");
    return `- ${u.name}: ${u.rows.toLocaleString("en-US")} rows; columns: ${cols}. Path: ${u.path}`;
  });
  return `[Files: the presenter attached ${uploads.length === 1 ? "a CSV file" : `${uploads.length} CSV files`} to this message. `
    + `They stay available for the rest of this chat.\n${list.join("\n")}\n`
    + `Analyze them with ${CSV_TOOL} (describe, head, sql), as your instructions explain.]\n\n${text}`;
}

// Streams the agent's answer to the page as Server-Sent Events. The answer
// keeps going (and is saved) if the page goes away mid-answer.
async function sendMessage(chat: Chat, req: Request): Promise<Response> {
  const current = agent;
  if (!current) return json({ error: "No AI agent is running with this demo." }, 503);
  if (running.has(chat.id)) return json({ error: "Tabby is still answering in this chat." }, 409);
  const body = (await req.json().catch(() => ({}))) as { text?: string; context?: string | string[]; files?: unknown; source?: unknown; owidScope?: unknown; worldBankScope?: unknown; snapshotId?: unknown };
  const source = body.source ?? "tableau"; // older clients only know Tableau
  if (source !== "tableau" && source !== "owid" && source !== "world-bank") return json({ error: "Choose a source from the sidebar." }, 400);
  const requested = Array.isArray(body.context) ? body.context : body.context ? [body.context] : [];
  if (requested.some((id) => source === "owid" ? id !== OWID_ID : source === "world-bank" ? id !== WORLD_BANK_ID : !demos.some((d) => d.id === id))) {
    return json({ error: "Use one data source at a time. Choose a provider in the sidebar." }, 400);
  }
  let prepared: PreparedOwid | undefined;
  if (source === "owid") {
    try { prepared = owid.prepare(body.owidScope, body.snapshotId); }
    catch (err) { return json({ error: (err as Error).message }, 400); }
  }
  let preparedWorldBank: PreparedWorldBank | undefined;
  if (source === "world-bank") {
    try { preparedWorldBank = worldBank.prepare(body.worldBankScope, body.snapshotId); }
    catch (err) { return json({ error: (err as Error).message }, 400); }
  }
  const text = String(body.text ?? "").trim();
  const ids = Array.isArray(body.files) ? body.files.slice(0, MAX_FILES_PER_MESSAGE) : [];
  const uploads = ids.map(loadUpload).filter((u): u is Upload => !!u);
  if (ids.length && uploads.length < ids.length) return json({ error: "An attached file is no longer available. Attach it again." }, 410);
  if (!text && !uploads.length) return json({ error: "empty message" }, 400);
  const context: ChatContext[] = prepared
    ? [{ id: OWID_ID, source: "owid", name: `OWID · Life expectancy · ${prepared.analysis.label}` }]
    : preparedWorldBank ? [{ id: WORLD_BANK_ID, source: "world-bank", name: `World Bank · GDP per capita · ${preparedWorldBank.analysis.label}` }]
    : contextFor(body.context);
  const files: ChatFile[] = uploads.map(({ id, name, rows, columns }) => ({ id, name, rows, columns }));
  // A file sent without a question: ask for an overview.
  const question = text || `Give me a quick overview of ${uploads.length === 1 ? "this file" : "these files"}: what's in it and what stands out.`;

  const now = Date.now();
  chat.messages.push({ role: "user", text, at: now, ...(context.length && { context }), ...(files.length && { files }) });
  const titleText = text || files.map((f) => f.name).join(", ");
  if (!chat.title) chat.title = titleText.length > 60 ? titleText.slice(0, 57).trimEnd() + "…" : titleText;
  chat.updatedAt = now;
  // A conversation id only means something to the agent that made it; after
  // switching agents, a follow-up starts a new conversation.
  if (chat.sessionId && ((chat.agent ?? "claude") !== current.id || (chat.source ?? "tableau") !== source)) chat.sessionId = null;
  chat.agent = current.id;
  chat.source = source;
  saveChats();

  const enc = new TextEncoder();
  let open = true;
  let ping: ReturnType<typeof setInterval>;
  const stream = new ReadableStream({
    start(controller) {
      const write = (chunk: string) => {
        if (!open) return;
        try { controller.enqueue(enc.encode(chunk)); } catch { open = false; }
      };
      ping = setInterval(() => write(": ping\n\n"), 15000);
      const prompt = prepared
        ? `${owidPrompt(prepared, CSV_TOOL)}\n\n${withFiles(question, uploads)}`
        : preparedWorldBank ? `${worldBankPrompt(preparedWorldBank, CSV_TOOL)}\n\n${withFiles(question, uploads)}`
        : withContext(withFiles(question, uploads), context);
      const run = current.adapter(prompt, chat.sessionId, (e) => {
        if (e.type === "done" || e.type === "error") {
          if (e.type === "done" && prepared) e = { ...e, text: e.text + owidProvenance(prepared.analysis) };
          if (e.type === "done" && preparedWorldBank) e = { ...e, text: e.text + worldBankProvenance(preparedWorldBank.analysis) };
          chat.sessionId = e.sessionId ?? chat.sessionId;
          if (e.type === "error") {
            const known = explainAgentError(current, e.message);
            if (known) e = { ...e, message: `${known.message}\n\n(${current.name} said: ${e.message})` };
          }
          const reply = e.type === "done" ? e.text : e.message;
          chat.messages.push({ role: "assistant", text: reply, at: Date.now(), ...(e.type === "error" && { error: true }) });
          chat.updatedAt = Date.now();
          saveChats();
        }
        write(`data: ${JSON.stringify(e)}\n\n`);
      });
      running.set(chat.id, run);
      run.finished.finally(() => {
        running.delete(chat.id);
        clearInterval(ping);
        if (open) controller.close();
        open = false;
      });
    },
    cancel() {
      open = false;
      clearInterval(ping);
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
  });
}

// --- Report downloads ----------------------------------------------------------
// HTML downloads need no browser. PDF printing belongs to this host process,
// not the sandboxed chat agent. Only existing report names are accepted.

const REPORT_TITLE = "Superstore daily executive summary";
const pdfUnavailableReason = () => pdfExportUnavailableReason()
  ?? (findChrome() ? null : "Install Google Chrome to download PDF.");
const reportDownloaders = new Map(demoThemes.choices.map(({ id }) => [id, createReportDownloader({
  artifactsDir: ARTIFACTS_DIR, exportPdf, pdfUnavailableReason,
  transformHtml: createReportStyler(demoThemes.get(id)!),
})]));

// Stop answering agents when the demo ends.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    for (const run of running.values()) run.kill();
    process.exit(0);
  });
}

Bun.serve({
  hostname: "127.0.0.1",
  port: PORT,
  idleTimeout: 120, // /api/ready waits up to 90s for a dashboard to load
  async fetch(req) {
    const url = new URL(req.url);
    const { pathname } = url;

    if (pathname === "/") {
      const appearance = url.searchParams.get("appearance");
      const pages = themedPages.get(demoThemes.get(url.searchParams.get("theme"))?.id ?? theme.brand.id)!;
      const page = appearance === "light" || appearance === "dark" ? pages[appearance] : pages.system;
      return new Response(page, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    if (pathname === "/api/demo-theme") {
      if (req.method !== "GET") return json({ error: "Use GET to select a demo theme." }, 405);
      const appearance = url.searchParams.get("appearance");
      const bundle = demoThemes.bundle(url.searchParams.get("id") ?? "", appearance === "light" || appearance === "dark" ? appearance : undefined);
      return bundle ? new Response(JSON.stringify(bundle), { headers: { "content-type": "application/json", "cache-control": "no-store" } })
        : json({ error: "Demo theme is unavailable." }, 404);
    }
    if (pathname === "/demo-theme-switcher.js") {
      return demoThemes.enabled ? new Response(Bun.file(join(APP_DIR, "demo-theme-switcher.js")),
        { headers: { "content-type": "text/javascript; charset=utf-8" } }) : new Response("", { status: 404 });
    }
    if (pathname === "/app.css") {
      return new Response(Bun.file(join(APP_DIR, "app.css")), {
        headers: { "content-type": "text/css; charset=utf-8" },
      });
    }
    // Only flat asset names from the selected package can be served here.
    // No arbitrary filesystem or directory paths are accepted.
    const themeAsset = pathname.match(/^\/theme-assets\/(?:(?<brand>[a-z][a-z0-9-]{0,63})\/)?(?<file>[a-zA-Z0-9_-]+\.(?:css|svg|png|webp|woff2))$/);
    if (themeAsset) {
      const brand = demoThemes.get(themeAsset.groups?.brand);
      if (!brand) return new Response("", { status: 404 });
      const asset = Bun.file(join(APP_DIR, "themes", brand.id, "assets", themeAsset.groups!.file));
      return await asset.exists() ? new Response(asset) : new Response("", { status: 404 });
    }
    if (pathname === "/logo.svg") {
      const logo = Bun.file(join(APP_DIR, "logo.svg"));
      return (await logo.exists()) ? new Response(logo) : new Response("", { status: 404 });
    }
    if (pathname === "/world-bank-chart.js") {
      return new Response(Bun.file(join(APP_DIR, "world-bank-chart.js")), { headers: { "content-type": "text/javascript; charset=utf-8" } });
    }
    if (pathname === "/api/config") {
      await firstPick;
      return json({
        app: "tabby",
        theme: theme.brand.id,
        demoThemes: { enabled: demoThemes.enabled, choices: demoThemes.enabled ? demoThemes.choices : [] },
        agent: agent?.name ?? "",
        chat: Boolean(agent),
        pdf: !pdfUnavailableReason(),
        pdfUnavailableReason: pdfUnavailableReason(),
        demos: demos.map(({ id, label, description, audience, kicker, contextName, inSummary, sourceNote, sourceUrl, suggestions }) =>
          ({ id, label, description, audience, kicker, contextName, inSummary, sourceNote, sourceUrl, suggestions })),
      });
    }
    if (pathname === "/api/owid/life-expectancy" && req.method === "GET"
      || pathname === "/api/owid/life-expectancy/refresh" && req.method === "POST") {
      try { return json(await owid.load(req.method === "POST")); }
      catch (err) { return json({ error: `Life expectancy data could not be loaded: ${(err as Error).message}` }, 503); }
    }
    if (pathname === "/api/owid/life-expectancy/scope" && req.method === "POST") {
      const body = await req.json().catch(() => null);
      try { return json(owid.prepare(body?.scope, body?.snapshotId).analysis); }
      catch (err) { return json({ error: (err as Error).message }, 400); }
    }
    if (pathname === "/api/world-bank/gdp-per-capita" && req.method === "GET"
      || pathname === "/api/world-bank/gdp-per-capita/refresh" && req.method === "POST") {
      try { return json(await worldBank.load(req.method === "POST")); }
      catch (err) { return json({ error: `GDP per capita data could not be loaded: ${(err as Error).message}` }, 503); }
    }
    if (pathname === "/api/world-bank/gdp-per-capita/scope" && req.method === "POST") {
      const body = await req.json().catch(() => null);
      try { return json(worldBank.prepare(body?.scope, body?.snapshotId).analysis); }
      catch (err) { return json({ error: (err as Error).message }, 400); }
    }
    const showMatch = pathname.match(/^\/api\/show\/([a-zA-Z0-9_-]+)$/);
    if (showMatch && req.method === "POST") {
      return showDemo(showMatch[1], url.searchParams.has("replay"));
    }
    const readyMatch = pathname.match(/^\/api\/ready\/([a-zA-Z0-9_-]+)$/);
    if (readyMatch) {
      return waitReady(readyMatch[1]);
    }
    if (pathname === "/api/summary") {
      return req.method === "POST" ? startSummary() : summaryStatus();
    }
    if (pathname === "/api/report/view") {
      if (req.method !== "GET") return json({ error: "Use GET to open a report." }, 405);
      const brand = demoThemes.get(url.searchParams.get("theme"));
      if (!brand) return json({ error: "Theme is unavailable." }, 404);
      const downloadReport = reportDownloaders.get(brand.id)!;
      return downloadReport(url.searchParams.get("name") ?? "", "view");
    }
    if (pathname === "/api/report/download") {
      if (req.method !== "GET") return json({ error: "Use GET to download a report." }, 405);
      const brand = demoThemes.get(url.searchParams.get("theme"));
      if (!brand) return json({ error: "Theme is unavailable." }, 404);
      const downloadReport = reportDownloaders.get(brand.id)!;
      const name = url.searchParams.get("name");
      const htmlName = name ?? summary?.reportUrl?.split("/").pop() ?? "";
      if (!htmlName) return json({ error: "The report isn't ready yet." }, 404);
      return downloadReport(htmlName, url.searchParams.get("format") ?? "", name ? undefined : REPORT_TITLE);
    }
    if (pathname === "/api/agents") {
      await firstPick;
      return json({ agent: agent?.id ?? null, configured: configuredAgent(), agents: await agentStates(), setup: setupView() });
    }
    if (pathname === "/api/agents/setup") {
      return json({ setup: setupView(), agent: agent?.name ?? "" });
    }
    if (pathname === "/api/agents/setup/cancel" && req.method === "POST") return cancelSetup();
    if (pathname === "/api/agents/diagnostics") return diagnostics();
    const setupMatch = pathname.match(/^\/api\/agents\/([a-z]+)\/setup$/);
    if (setupMatch && req.method === "POST") return startSetup(setupMatch[1], url.searchParams.get("method"));
    if (pathname === "/api/uploads" && req.method === "POST") return saveUpload(req);
    const uploadMatch = pathname.match(/^\/api\/uploads\/([0-9a-f-]{36})$/);
    if (uploadMatch && req.method === "DELETE") {
      // Only files not yet sent in a chat; sent ones go with their chat.
      const sent = chats.some((c) => c.messages.some((m) => m.files?.some((f) => f.id === uploadMatch[1])));
      if (!sent) removeUpload(uploadMatch[1]);
      return json({ deleted: !sent });
    }
    if (pathname === "/api/chats") {
      return req.method === "POST" ? createChat() : chatList();
    }
    const chatMatch = pathname.match(/^\/api\/chats\/([a-zA-Z0-9_-]+)(\/messages|\/stop)?$/);
    if (chatMatch) {
      const chat = chats.find((c) => c.id === chatMatch[1]);
      if (!chat) return json({ error: "unknown chat" }, 404);
      if (chatMatch[2] === "/messages" && req.method === "POST") return sendMessage(chat, req);
      if (chatMatch[2] === "/stop" && req.method === "POST") {
        running.get(chat.id)?.kill();
        return json({ stopped: true });
      }
      if (!chatMatch[2] && req.method === "DELETE") return deleteChat(chat);
      return json({ ...chat, running: running.has(chat.id) });
    }
    return new Response("Not found", { status: 404 });
  },
});

console.log(`Tabby demo app on http://127.0.0.1:${PORT}`);
