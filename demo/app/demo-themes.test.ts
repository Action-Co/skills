import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDemoThemes } from "./demo-themes.ts";
import { loadTheme } from "./theme.ts";

const apple = loadTheme({ requested: "apple" }).brand;
test("demo switcher defaults off and exposes only the configured brand", () => {
  const themes = createDemoThemes({ config: "DEMO_THEMES=action,apple", defaultBrand: apple });
  expect(themes.enabled).toBe(false);
  expect(themes.markup).toBe("");
  expect(themes.get("action")).toBeUndefined();
  expect(themes.get()).toBe(apple);
  expect(themes.bundle("apple")).toBeNull();
});
test("Aetna surface recipe and font assets switch independently from the other packages", () => {
  const themes = createDemoThemes({ config: "DEMO_THEME_SWITCHER=1\nDEMO_THEMES=action,apple,aetna", defaultBrand: apple });
  const aetna = themes.bundle("aetna")!;
  expect(aetna.attributes.surfaceTreatment).toBe("floating");
  expect(aetna.fontStylesheets).toEqual(["/theme-assets/aetna/fonts.css"]);
  expect(themes.bundle("apple")!.attributes.surfaceTreatment).toBe("flat");
  expect(themes.bundle("apple")!.fontStylesheets).toEqual([]);
  expect(themes.bundle("action")!.attributes.surfaceTreatment).toBe("flat");
});
test("demo allows only validated packages and compiles distinct complete bundles", () => {
  const themes = createDemoThemes({ config: "DEMO_THEME_SWITCHER=1\nDEMO_THEMES=action,apple", defaultBrand: apple });
  expect(themes.choices.map(c => c.id).sort()).toEqual(["action", "apple"]);
  expect(themes.bundle("apple")?.css).not.toBe(themes.bundle("action")?.css);
  expect(themes.bundle("apple")?.attributes.atmosphere).toBe("aurora");
  expect(themes.bundle("action")?.attributes.atmosphere).toBe("none");
  expect(themes.bundle("../action")).toBeNull();
  expect(() => createDemoThemes({ config: "DEMO_THEME_SWITCHER=1\nDEMO_THEMES=missing,apple", defaultBrand: apple })).toThrow("unavailable");
  expect(() => createDemoThemes({ config: "DEMO_THEME_SWITCHER=1\nDEMO_THEMES=action", defaultBrand: apple })).toThrow("default theme");
});
test("a client and Apple allowlist excludes Action without app changes", () => {
  const directory = mkdtempSync(join(tmpdir(), "tabby-demo-brands-"));
  try {
    const client = structuredClone(loadTheme().brand);
    client.id = "client"; client.displayName = "Client";
    client.identity.logoUrl = "/theme-assets/client.svg";
    for (const brand of [loadTheme().brand, apple, client]) {
      mkdirSync(join(directory, brand.id));
      writeFileSync(join(directory, brand.id, "brand.json"), JSON.stringify(brand));
    }
    const themes = createDemoThemes({ config: "DEMO_THEME_SWITCHER=1\nDEMO_THEMES=client,apple", defaultBrand: client, directory });
    expect(themes.get("action")).toBeUndefined();
    expect(themes.bundle("client")?.identity.logoUrl).toBe("/theme-assets/client/client.svg");
    expect(themes.choices.map(c => c.id)).toEqual(["client", "apple"]);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
