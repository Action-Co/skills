import { loadTheme, themeCss, type Appearance, type BrandPackage } from "./theme.ts";

export function createDemoThemes(options: {
  config: string;
  defaultBrand: BrandPackage;
  directory?: string;
  enabled?: boolean;
  labels?: Record<string, string>;
}) {
  const setting = (name: string) => options.config.match(new RegExp(`^${name}=([^#\\r\\n]*)`, "m"))?.[1].trim();
  const enabled = options.enabled ?? setting("DEMO_THEME_SWITCHER") === "1";
  const brands = new Map<string, BrandPackage>([[options.defaultBrand.id, options.defaultBrand]]);
  if (enabled) {
    const ids = (setting("DEMO_THEMES") ?? "action,apple").split(",").map(id => id.trim()).filter(Boolean);
    for (const id of ids) {
      const loaded = loadTheme({ requested: id, directory: options.directory, warn() {} });
      if (loaded.fallbackReason || loaded.brand.id !== id) throw new Error(`Demo theme is unavailable: ${id}`);
      brands.set(id, loaded.brand);
    }
    // An allowlist is explicit: the configured default must also be permitted.
    if (!ids.includes(options.defaultBrand.id)) throw new Error("DEMO_THEMES must include the default theme");
  }
  const choices = [...brands.values()].map(brand => ({ id: brand.id, label: options.labels?.[brand.id] ?? brand.displayName }));
  const get = (id?: string | null) => brands.get(id ?? options.defaultBrand.id);
  const assetUrl = (id: string, url: string) => url.startsWith("/theme-assets/")
    ? `/theme-assets/${id}/${url.slice("/theme-assets/".length)}` : url;
  return {
    enabled, choices, get,
    markup: enabled ? `<label class="demo-theme-switcher" hidden><span>Demo theme</span><span class="demo-theme-control"><select id="demo-theme" aria-label="Demo theme" aria-describedby="demo-theme-help"></select><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 10 4 4 4-4"/></svg></span></label><p class="muted" id="demo-theme-help">Switch branding instantly. Your chat and dashboards stay open.</p><p id="demo-theme-status" role="status"></p>` : "",
    bundle(id: string, appearance?: Appearance) {
      const brand = get(id);
      if (!brand || !enabled) return null;
      return {
        id: brand.id, css: themeCss(brand, appearance),
        attributes: {
          theme: brand.id, sidebarSelection: brand.components.sidebarSelection,
          chrome: brand.components.chrome ?? "solid", atmosphere: brand.components.atmosphere ?? "none",
          surfaceTreatment: brand.components.surfaceTreatment ?? "flat",
        },
        identity: { ...brand.identity, logoUrl: brand.identity.logoUrl ? assetUrl(id, brand.identity.logoUrl) : null },
        fontStylesheets: brand.fontStylesheets.map(url => assetUrl(id, url)),
      };
    },
  };
}
