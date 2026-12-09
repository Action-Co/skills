import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadTheme, renderThemedPage, resolveThemeTokens, themeCss, themeSelection, tokenVariable, validateBrand } from "./theme.ts";
import { TOKEN_SPEC, OPTIONAL_TOKEN_SPEC } from "./theme-token-spec.ts";

const baseline = loadTheme().brand;
const template = await Bun.file(new URL("./index.html", import.meta.url)).text();
const sharedCss = await Bun.file(new URL("./app.css", import.meta.url)).text();

test("baseline loads and every shared theme variable resolves to a required token", () => {
  expect(baseline.id).toBe("action");
  expect(baseline.tokens["color.surface.page"]).toBe("#0A1044");
  expect(baseline.tokens["typography.family.ui"]).toBe("'Kanit', system-ui, sans-serif");
  const variables = new Set([...Object.keys(TOKEN_SPEC), ...Object.keys(OPTIONAL_TOKEN_SPEC)].map(tokenVariable));
  for (const match of sharedCss.matchAll(/var\((--theme-[\w-]+)\)/g)) expect(variables.has(match[1])).toBe(true);
  expect(sharedCss).not.toMatch(/#[\da-f]{6}\b|rgba?\(/i);
  expect(sharedCss).toContain("prefers-reduced-motion: reduce");
});

test("incomplete, mistyped, unsafe, and unsupported packages fail validation", () => {
  for (const change of [
    (b: any) => { delete b.tokens["color.surface.page"]; },
    (b: any) => { b.tokens["color.surface.page"] = 42; },
    (b: any) => { b.tokens["color.surface.page"] = "not-a-color"; },
    (b: any) => { b.tokens["layout.chatWidth"] = "wide"; },
    (b: any) => { b.tokens["layout.chatWidth"] = "400px; } body { display:none"; },
    (b: any) => { b.tokens["effect.glow"] = "url(https://example.com)"; },
    (b: any) => { b.tokens["space.typo"] = "4px"; },
    (b: any) => { b.contractVersion = 2; },
    (b: any) => { b.components.sidebarSelection = "unknown"; },
    (b: any) => { b.components.tabs = "pill"; },
    (b: any) => { b.components.surfaceTreatment = "unsupported"; },
    (b: any) => { b.tokens["effect.cardShadow"] = "url(bad)"; },
    (b: any) => { b.tokens["color.border.control"] = "not-a-color"; },
    (b: any) => { b.identity.logoUrl = "javascript:alert(1)"; },
    (b: any) => { b.fontStylesheets = ["https://example.com/style.css"]; },
    (b: any) => { b.appearances = { sepia: {} }; },
  ]) {
    const brand = structuredClone(baseline);
    change(brand);
    expect(() => validateBrand(brand)).toThrow();
  }
});

test("appearance and increased contrast overrides are optional, validated, and ordered", () => {
  const brand = structuredClone(baseline);
  delete brand.nativeColorScheme;
  brand.appearances = { light: { "color.surface.page": "#ffffff", "effect.glow": "none" } };
  brand.increasedContrast = { "color.text.primary": "#000000" };
  const css = themeCss(validateBrand(brand));
  expect(css).toContain("color-scheme: dark");
  expect(css).toContain("prefers-color-scheme: light");
  expect(css).toContain("--theme-color-surface-page: #ffffff;");
  expect(css.indexOf("prefers-contrast: more")).toBeGreaterThan(css.indexOf("prefers-color-scheme: light"));
  brand.appearances.light!["color.surface.page"] = "</style>";
  expect(() => validateBrand(brand)).toThrow();
});

test("same page accepts an alternate package without Action font or identity leakage", () => {
  const alternate = structuredClone(baseline);
  alternate.id = "test-company";
  alternate.displayName = "Test company";
  alternate.fontStylesheets = [];
  alternate.identity = { attribution: 'Company <script> & "partners" $&', logoUrl: null, logoAlt: "Company" };
  alternate.tokens["typography.family.ui"] = "system-ui, sans-serif";
  alternate.tokens["component.sidebar.rowPadding"] = "16px 20px";
  alternate.components.sidebarSelection = "fill";
  const page = renderThemedPage(template, alternate);
  expect(page).toContain('data-theme="test-company" data-sidebar-selection="fill"');
  expect(page).toContain('Company &lt;script&gt; &amp; &quot;partners&quot; $&amp;');
  expect(page).not.toContain("Kanit");
  expect(page).not.toContain("by The Action Co.");
  expect(page).not.toContain('src="/logo.svg"');
  expect(page).not.toContain("<!-- TABBY_THEME_");
  expect(page.indexOf('id="tabby-theme"')).toBeLessThan(page.indexOf("<body>"));
  // The app's workflows and event handlers are not rewritten by a package.
  expect(page.match(/<script>([\s\S]*?)<\/script>/)![1]).toBe(template.match(/<script>([\s\S]*?)<\/script>/)![1]);
});

test("package discovery, malformed selection fallback, and broken baseline fail closed", () => {
  const directory = mkdtempSync(join(tmpdir(), "tabby-themes-"));
  const save = (id: string, value: unknown) => {
    mkdirSync(join(directory, id), { recursive: true });
    writeFileSync(join(directory, id, "brand.json"), JSON.stringify(value));
  };
  try {
    save("action", baseline);
    save("sample", { ...baseline, id: "sample" });
    const warnings: string[] = [];
    expect(loadTheme({ directory, requested: "sample" }).brand.id).toBe("sample");
    save("broken", { ...baseline, id: "broken", tokens: {} });
    save("mismatch", { ...baseline, id: "different" });
    mkdirSync(join(directory, "bad-json"));
    writeFileSync(join(directory, "bad-json", "brand.json"), "{");
    for (const requested of ["missing", "broken", "mismatch", "bad-json", "../action", ""]) {
      const loaded = loadTheme({ directory, requested, warn: message => warnings.push(message) });
      expect(loaded.brand.id).toBe("action");
      expect(loaded.fallbackReason).not.toBeNull();
    }
    expect(warnings).toHaveLength(6);
    save("action", { ...baseline, contractVersion: 99 });
    expect(() => loadTheme({ directory })).toThrow("contractVersion");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test("renderer rejects a mismatched template instead of emitting unthemed markup", () => {
  expect(() => renderThemedPage("<html></html>", baseline)).toThrow("missing");
});

test("chrome translucency is opt-in and invalid materials fail validation", () => {
  const apple = loadTheme({ requested: "apple" }).brand;
  expect(renderThemedPage(template, baseline)).toContain('data-chrome="solid"');
  expect(renderThemedPage(template, apple)).toContain('data-chrome="translucent"');
  expect(themeCss(apple, "light")).toContain("--theme-material-sidebar-fill: rgba(245, 245, 247, .92)");
  expect(themeCss(apple, "dark")).toContain("--theme-material-sidebar-fill: rgba(18, 24, 39, .78)");
  for (const mutate of [
    (b: any) => { b.components.chrome = "glass-everywhere"; },
    (b: any) => { b.tokens["material.sidebar.fill"] = "url(bad)"; },
    (b: any) => { b.tokens["material.chrome.blur"] = "blur(20px)"; },
  ]) {
    const invalid = structuredClone(apple); mutate(invalid);
    expect(() => validateBrand(invalid)).toThrow();
  }
});

test("theme selection respects environment, launch settings, comments, and default", () => {
  expect(themeSelection("AGENT=codex\nTHEME=apple\n")).toBe("apple");
  expect(themeSelection("THEME=apple # review\r\n", "action")).toBe("action");
  expect(themeSelection("THEME=apple # review\r\n")).toBe("apple");
  expect(themeSelection("AGENT=codex\n")).toBe("action");
});

test("Apple package uses the shared page and keeps light/dark review overrides deterministic", () => {
  const { brand, fallbackReason } = loadTheme({ requested: "apple" });
  expect(fallbackReason).toBeNull();
  expect(brand.components.sidebarSelection).toBe("fill");
  const light = renderThemedPage(template, brand, "light");
  const dark = renderThemedPage(template, brand, "dark");
  expect(light).toContain("color-scheme: light");
  expect(dark).toContain("color-scheme: dark");
  expect(light).not.toContain("prefers-color-scheme");
  expect(dark).not.toContain("prefers-color-scheme");
  expect(light).toContain("--theme-color-surface-page: #FFFFFF;");
  expect(dark).toContain("--theme-color-surface-page: #060810;");
  for (const page of [light, dark]) {
    expect(page).not.toContain("Kanit");
    expect(page).not.toContain("by The Action Co.");
    expect(page).not.toContain('src="/logo.svg"');
    expect(page).toContain("--theme-effect-glow: none");
    expect(page.match(/<script>([\s\S]*?)<\/script>/)![1]).toBe(template.match(/<script>([\s\S]*?)<\/script>/)![1]);
  }
  expect(themeCss(brand)).not.toContain("prefers-color-scheme");
  const system = themeCss({ ...brand, followSystemAppearance: true });
  expect(system).toContain("prefers-color-scheme: light");
  expect(system).toContain("(prefers-contrast: more) and (prefers-color-scheme: light)");
  expect(system).toContain("(prefers-contrast: more) and (prefers-color-scheme: dark)");
  const broken = structuredClone(brand) as any;
  broken.increasedContrastByAppearance.dark["color.text.secondary"] = "url(bad)";
  expect(() => validateBrand(broken)).toThrow();
});

function luminance(hex: string) {
  const channels = hex.slice(1).match(/../g)!.map(v => parseInt(v, 16) / 255)
    .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}
function contrast(a: string, b: string) {
  const values = [luminance(a), luminance(b)].sort((a, b) => b - a);
  return (values[0] + .05) / (values[1] + .05);
}
test("Aetna stays light with readable core text, controls, focus, selection and status", () => {
  const loaded = loadTheme({ requested: "aetna" });
  expect(loaded.fallbackReason).toBeNull();
  const brand = loaded.brand;
  expect(themeCss(brand)).not.toContain("prefers-color-scheme");
  expect(renderThemedPage(template, brand)).not.toContain("family=Kanit");
  for (const increased of [false, true]) {
    const t = resolveThemeTokens(brand, "light", increased);
    for (const background of ["color.surface.page", "color.surface.raised", "color.surface.sunken"] as const) {
      for (const foreground of ["color.text.primary", "color.text.secondary", "color.text.heading", "color.action.link", "color.status.danger"] as const)
        expect(contrast(t[foreground], t[background])).toBeGreaterThanOrEqual(4.5);
      for (const foreground of ["color.focus", "color.border.control"] as const)
        expect(contrast(t[foreground]!, t[background])).toBeGreaterThanOrEqual(3);
    }
    for (const action of ["color.action.primary", "color.action.primaryHover"] as const)
      expect(contrast(t["color.action.onPrimary"], t[action])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["color.selection.foreground"], t["color.selection.background"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["color.status.onActive"], t["color.status.active"])).toBeGreaterThanOrEqual(4.5);
  }
});
test("Apple core text, action, selection, and active-status pairs meet contrast in four variants", () => {
  const { brand } = loadTheme({ requested: "apple" });
  for (const appearance of ["light", "dark"] as const) for (const increased of [false, true]) {
    const t = resolveThemeTokens(brand, appearance, increased);
    for (const background of ["color.surface.page", "color.surface.raised", "color.surface.sunken"] as const) {
      for (const foreground of ["color.text.primary", "color.text.secondary", "color.text.heading", "color.text.subheading", "color.action.link"] as const)
        expect(contrast(t[foreground], t[background])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t["color.focus"], t[background])).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(t["color.action.onPrimary"], t["color.action.primary"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["color.action.onPrimary"], t["color.action.primaryHover"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["color.action.onPrimary"], t["color.action.gradientEnd"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["color.selection.foreground"], t["color.selection.background"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["color.status.onActive"], t["color.status.active"])).toBeGreaterThanOrEqual(4.5);
  }
});

test("button experiment reverts to the saved gradient with one preset selection", () => {
  const brand = loadTheme({ requested: "apple" }).brand;
  brand.activeTokenPreset = "electric-blue";
  expect(resolveThemeTokens(brand)["color.action.primary"]).toBe("#0091FF");
  for (const appearance of ["light", "dark"] as const) {
    expect(resolveThemeTokens(brand, appearance)["color.action.onPrimary"]).toBe("#06111E");
  }
  brand.activeTokenPreset = "gradient";
  const restored = resolveThemeTokens(brand);
  expect(restored["color.action.primary"]).toBe("#2563D8");
  expect(restored["color.action.gradientEnd"]).toBe("#7144C5");
  expect(restored["color.action.onPrimary"]).toBe("#FFFFFF");
  expect(themeCss(brand)).toContain("--theme-color-action-gradientEnd: #7144C5");
  brand.activeTokenPreset = "missing";
  expect(() => validateBrand(brand)).toThrow("Unknown activeTokenPreset");
});

test("ambient presentation stays opt-in, validates recipes, and preserves dark-first selection", () => {
  const brand = loadTheme({ requested: "apple" }).brand;
  expect(renderThemedPage(template, brand)).toContain('data-atmosphere="aurora"');
  expect(renderThemedPage(template, baseline)).toContain('data-atmosphere="none"');
  expect(themeCss(brand)).toContain("color-scheme: dark");
  const invalid = structuredClone(brand) as any;
  invalid.components.atmosphere = "custom-script";
  expect(() => validateBrand(invalid)).toThrow();
  invalid.components.atmosphere = "aurora";
  invalid.followSystemAppearance = "never";
  expect(() => validateBrand(invalid)).toThrow();
});
