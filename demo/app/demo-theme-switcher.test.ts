import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
const source = await Bun.file(new URL("./demo-theme-switcher.js", import.meta.url)).text();
function fixture(saved: string | null = null) {
  const events: Record<string, () => Promise<void>> = {};
  const label = { hidden: true };
  const select = { value: "", disabled: false, append() {}, closest: () => label,
    addEventListener: (name: string, callback: () => Promise<void>) => { events[name] = callback; } };
  const style = { textContent: "apple css" };
  const status = { textContent: "" };
  const by = { textContent: "Apple" };
  const draft = { value: "Keep my draft" };
  function frame(src: string) {
    return { tagName: "IFRAME", src, writes: 0, getAttribute() { return this.src; },
      setAttribute(_key: string, value: string) { this.src = value; this.writes++; } };
  }
  const dashboard = frame("http://127.0.0.1:4900/tableau?filter=selected");
  const report = frame("/api/report/view?name=sample.html");
  const root = { dataset: { theme: "apple", atmosphere: "aurora" } };
  let href = "http://127.0.0.1:4750/";
  let failed = false;
  const calls: string[] = [];
  const fonts: any[] = [];
  const context = {
    URL, URLSearchParams, location: { get href() { return href; }, origin: "http://127.0.0.1:4750" },
    history: { replaceState(_a: unknown, _b: unknown, url: URL) { href = url.href; } },
    localStorage: { getItem() { return saved; }, setItem(_key: string, value: string) { saved = value; } },
    document: { documentElement: root, head: { append(link: unknown) { fonts.push(link); } },
      getElementById: (id: string) => ({ "demo-theme": select, "tabby-theme": style, "demo-theme-status": status, "demo-settings": { showModal() {}, close() {} }, "demo-settings-open": { addEventListener() {} }, "demo-settings-close": { addEventListener() {} }, draft }[id]),
      querySelector: (selector: string) => selector === ".brand .by" ? by : null,
      querySelectorAll: (selector: string) => selector === 'iframe[src], a.file[href]' ? [dashboard, report] : [],
      createElement: () => ({ dataset: {} }) },
    fetch: async (url: string) => {
      calls.push(url);
      const id = new URL(url, href).searchParams.get("id");
      return { ok: !failed, json: async () => ({ id, css: id + " css",
        attributes: { theme: id, atmosphere: id === "apple" ? "aurora" : "none" },
        identity: { attribution: id, logoUrl: null }, fontStylesheets: id === "action" ? ["action.css"] : [] }) };
    },
  };
  runInNewContext(source, context);
  const api = (context as any).TabbyDemoThemes;
  return { api, select, root, style, status, dashboard, report, draft, calls, label, fonts,
    fail() { failed = true; }, change: async (id: string) => { select.value = id; await events.change(); } };
}
const config = { enabled: true, choices: [{ id: "action", label: "Action" }, { id: "apple", label: "Apple" }] };
test("switching updates presentation and reports while preserving dashboard and chat state", async () => {
  const f = fixture();
  await f.api.initialize(config);
  await f.change("action");
  expect(f.root.dataset.theme).toBe("action");
  expect(f.root.dataset.atmosphere).toBe("none");
  expect(f.style.textContent).toBe("action css");
  expect(f.fonts).toHaveLength(1);
  expect(f.dashboard.writes).toBe(0);
  expect(f.dashboard.src).toContain("filter=selected");
  expect(f.draft.value).toBe("Keep my draft");
  expect(f.report.src).toContain("theme=action");
  expect(f.api.reportUrl("sample.html", "pdf")).toBe("/api/report/download?format=pdf&name=sample.html&theme=action");
  expect(f.api.reportUrl(undefined, "html")).toBe("/api/report/download?format=html&theme=action");
  await f.change("apple");
  expect(f.root.dataset.atmosphere).toBe("aurora");
  expect(f.report.src).toContain("theme=apple");
  expect(f.dashboard.writes).toBe(0);
});
test("failed switches retain the current theme and announce an error", async () => {
  const f = fixture(); await f.api.initialize(config); f.fail();
  await f.change("action");
  expect(f.select.value).toBe("apple");
  expect(f.select.disabled).toBe(false);
  expect(f.root.dataset.theme).toBe("apple");
  expect(f.status.textContent).toContain("Try again");
});
test("saved preferences are restricted to allowed themes and disabled mode does nothing", async () => {
  const saved = fixture("action"); await saved.api.initialize(config);
  expect(saved.root.dataset.theme).toBe("action");
  const unknown = fixture("other-client"); await unknown.api.initialize(config);
  expect(unknown.calls).toHaveLength(0);
  const disabled = fixture("action"); await disabled.api.initialize({ enabled: false });
  expect(disabled.label.hidden).toBe(true);
  expect(disabled.calls).toHaveLength(0);
  expect(disabled.api.reportUrl("sample.html")).not.toContain("theme=");
});
