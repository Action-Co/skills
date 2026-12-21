import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LEGACY_ALIASES, TOKEN_SPEC, OPTIONAL_TOKEN_SPEC, type ThemeToken, type ThemeTokens } from "./theme-token-spec.ts";

export type Appearance = "light" | "dark";
export interface BrandPackage {
  contractVersion: 1;
  id: string;
  displayName: string;
  identity: { attribution: string; logoUrl: string | null; logoAlt: string };
  fontStylesheets: string[];
  defaultAppearance: Appearance;
  // Preserve legacy native control rendering when extracting an existing app.
  nativeColorScheme?: "normal" | Appearance;
  followSystemAppearance?: boolean;
  tokens: ThemeTokens;
  tokenPresets?: Record<string, Partial<ThemeTokens>>;
  activeTokenPreset?: string;
  // Full base tokens are required. These optional maps override only named roles.
  appearances?: Partial<Record<Appearance, Partial<ThemeTokens>>>;
  increasedContrast?: Partial<ThemeTokens>;
  increasedContrastByAppearance?: Partial<Record<Appearance, Partial<ThemeTokens>>>;
  components: { sidebarSelection: "rail" | "fill"; chrome?: "solid" | "translucent"; atmosphere?: "none" | "aurora"; surfaceTreatment?: "flat" | "floating" };
  reference: { status: string; sources: string[]; notes: string };
}

type ObjectValue = Record<string, unknown>;
function object(value: unknown, path: string): ObjectValue {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${path} must be an object`);
  return value as ObjectValue;
}
function text(value: unknown, path: string): asserts value is string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${path} must be a nonempty string`);
}
function keys(value: ObjectValue, allowed: readonly string[], path: string) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`${path}.${key} is unsupported`);
}

// Package data cannot inject stylesheets, declarations, URLs, or token references.
// This is a constrained token format, not a general-purpose CSS sanitizer.
function token(value: unknown, name: ThemeToken) {
  text(value, `tokens.${name}`);
  if (value.length > 300 || /[;{}<>@\\\n\r]/.test(value) || /\/\*|\*\//.test(value)
      || /(?:url|var|expression)\s*\(/i.test(value)) throw new Error(`Unsafe CSS value for ${name}`);
  const kind = { ...TOKEN_SPEC, ...OPTIONAL_TOKEN_SPEC }[name];
  const unit = "(?:-?(?:\\d*\\.)?\\d+(?:px|rem|em|vw|vh|%)|0)";
  const color = /^(?:#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})|rgba?\([\d.,%\s]+\)|transparent)$/i;
  const dimensions = new RegExp(`^${unit}(?:\\s+${unit}){0,3}$`);
  if (kind === "color" && !color.test(value)) throw new Error(`Invalid color for ${name}`);
  if (kind === "length" && !new RegExp(`^${unit}$`).test(value)) throw new Error(`Invalid length for ${name}`);
  if (kind === "number" && !/^\d*\.?\d+$/.test(value)) throw new Error(`Invalid number for ${name}`);
  if (kind === "weight" && !/^[1-9]00$/.test(value)) throw new Error(`Invalid font weight for ${name}`);
  if (kind === "font" && !/^[\w\s,'"-]+$/.test(value)) throw new Error(`Invalid font family for ${name}`);
  if (kind === "motion" && !/^(?:\d*\.)?\d+m?s (?:linear|ease|ease-in|ease-out|ease-in-out)$/.test(value)) throw new Error(`Invalid motion for ${name}`);
  if (kind === "case" && !["none", "uppercase"].includes(value)) throw new Error(`Invalid text transform for ${name}`);
  if (kind === "shadow" || name.endsWith(".shadow")) {
    if (value !== "none" && !/^[\d\s.,()%#a-fpxrem-]+$/i.test(value.replace(/rgba?/g, ""))) throw new Error(`Invalid shadow for ${name}`);
  } else if (kind === "css" && !dimensions.test(value)
      && !/^clamp\([\d.\s,rempxvw%+-]+\)$/.test(value)) throw new Error(`Invalid dimension for ${name}`);
}

function tokens(value: unknown, path: string, partial = false) {
  const map = object(value, path);
  keys(map, [...Object.keys(TOKEN_SPEC), ...Object.keys(OPTIONAL_TOKEN_SPEC)], path);
  if (!partial) for (const key of Object.keys(TOKEN_SPEC)) if (!(key in map)) throw new Error(`${path}.${key} is required`);
  for (const [name, value] of Object.entries(map)) token(value, name as ThemeToken);
}

export function validateBrand(value: unknown): BrandPackage {
  const brand = object(value, "brand");
  keys(brand, ["contractVersion", "id", "displayName", "identity", "fontStylesheets", "defaultAppearance", "nativeColorScheme", "followSystemAppearance", "tokens", "tokenPresets", "activeTokenPreset", "appearances", "increasedContrast", "increasedContrastByAppearance", "components", "reference"], "brand");
  if (brand.contractVersion !== 1) throw new Error("Unsupported brand contractVersion; expected 1");
  text(brand.id, "id");
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(brand.id)) throw new Error("Invalid brand id");
  text(brand.displayName, "displayName");
  if (brand.defaultAppearance !== "light" && brand.defaultAppearance !== "dark") throw new Error("Invalid defaultAppearance");
  if (brand.nativeColorScheme !== undefined && !["normal", "light", "dark"].includes(brand.nativeColorScheme as string)) throw new Error("Invalid nativeColorScheme");
  if (brand.followSystemAppearance !== undefined && typeof brand.followSystemAppearance !== "boolean") throw new Error("followSystemAppearance must be boolean");
  const identity = object(brand.identity, "identity");
  keys(identity, ["attribution", "logoUrl", "logoAlt"], "identity");
  text(identity.attribution, "identity.attribution");
  text(identity.logoAlt, "identity.logoAlt");
  if (identity.logoUrl !== null && (typeof identity.logoUrl !== "string"
      || !/^(?:\/logo\.svg|\/theme-assets\/[a-zA-Z0-9_-]+\.(?:svg|png|webp))$/.test(identity.logoUrl))) throw new Error("logoUrl must be null or a supported local image path");
  if (!Array.isArray(brand.fontStylesheets)) throw new Error("fontStylesheets must be an array");
  for (const url of brand.fontStylesheets) {
    text(url, "fontStylesheets entry");
    const parsed = new URL(url, "http://tabby.local");
    const local = /^\/theme-assets\/[\w-]+\.css$/.test(url);
    if (!local && (parsed.origin !== "https://fonts.googleapis.com" || parsed.pathname !== "/css2")) throw new Error("Unsupported font stylesheet URL");
  }
  tokens(brand.tokens, "tokens");
  if (brand.tokenPresets !== undefined) {
    const presets = object(brand.tokenPresets, "tokenPresets");
    for (const [name, values] of Object.entries(presets)) {
      if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)) throw new Error("Invalid token preset name");
      tokens(values, `tokenPresets.${name}`, true);
    }
  }
  if (brand.activeTokenPreset !== undefined) {
    text(brand.activeTokenPreset, "activeTokenPreset");
    const presets = object(brand.tokenPresets, "tokenPresets");
    if (!Object.hasOwn(presets, brand.activeTokenPreset)) throw new Error("Unknown activeTokenPreset");
  }
  if (brand.appearances !== undefined) {
    const variants = object(brand.appearances, "appearances");
    keys(variants, ["light", "dark"], "appearances");
    for (const [name, values] of Object.entries(variants)) tokens(values, `appearances.${name}`, true);
  }
  if (brand.increasedContrast !== undefined) tokens(brand.increasedContrast, "increasedContrast", true);
  if (brand.increasedContrastByAppearance !== undefined) {
    const variants = object(brand.increasedContrastByAppearance, "increasedContrastByAppearance");
    keys(variants, ["light", "dark"], "increasedContrastByAppearance");
    for (const [name, values] of Object.entries(variants)) tokens(values, `increasedContrastByAppearance.${name}`, true);
  }
  const components = object(brand.components, "components");
  keys(components, ["sidebarSelection", "chrome", "atmosphere", "surfaceTreatment"], "components");
  if (!["rail", "fill"].includes(components.sidebarSelection as string)) throw new Error("Unsupported sidebarSelection recipe");
  if (components.chrome !== undefined && !["solid", "translucent"].includes(components.chrome as string)) throw new Error("Unsupported chrome recipe");
  if (components.atmosphere !== undefined && !["none", "aurora"].includes(components.atmosphere as string)) throw new Error("Unsupported atmosphere recipe");
  if (components.surfaceTreatment !== undefined && !["flat", "floating"].includes(components.surfaceTreatment as string)) throw new Error("Unsupported surface treatment");
  const reference = object(brand.reference, "reference");
  keys(reference, ["status", "sources", "notes"], "reference");
  text(reference.status, "reference.status"); text(reference.notes, "reference.notes");
  if (!Array.isArray(reference.sources) || !reference.sources.length) throw new Error("reference.sources must be a nonempty array");
  reference.sources.forEach(source => text(source, "reference.sources entry"));
  return structuredClone(brand) as unknown as BrandPackage;
}

export function tokenVariable(name: string): string {
  return `--theme-${name.replaceAll(".", "-")}`;
}
function declarations(values: Partial<ThemeTokens>): string {
  return Object.entries(values).map(([name, value]) => `  ${tokenVariable(name)}: ${value};`).join("\n");
}
export function resolveThemeTokens(brand: BrandPackage, appearance: Appearance = brand.defaultAppearance, increasedContrast = false): ThemeTokens {
  return {
    ...brand.tokens, ...brand.appearances?.[appearance],
    ...(brand.activeTokenPreset ? brand.tokenPresets?.[brand.activeTokenPreset] : {}),
    ...(increasedContrast ? { ...brand.increasedContrast, ...brand.increasedContrastByAppearance?.[appearance] } : {}),
  };
}
export function themeCss(brand: BrandPackage, appearance?: Appearance): string {
  const requested = appearance ?? (brand.followSystemAppearance === false ? brand.defaultAppearance : undefined);
  const selected = requested && (requested === brand.defaultAppearance || brand.appearances?.[requested])
    ? requested : undefined;
  const aliases = Object.entries(LEGACY_ALIASES).map(([name, target]) => `  --${name}: var(${tokenVariable(target)});`).join("\n");
  const resolved = resolveThemeTokens(brand, selected ?? brand.defaultAppearance);
  const preset = brand.activeTokenPreset ? brand.tokenPresets?.[brand.activeTokenPreset] : {};
  let css = `:root {\n  color-scheme: ${selected ?? brand.nativeColorScheme ?? brand.defaultAppearance};\n${declarations(resolved)}\n${aliases}\n}\n`;
  for (const appearance of ["light", "dark"] as const) {
    const values = brand.appearances?.[appearance];
    if (values && !selected) css += `@media (prefers-color-scheme: ${appearance}) {\n:root {\n  color-scheme: ${appearance};\n${declarations({ ...values, ...preset })}\n}\n}\n`;
  }
  if (brand.increasedContrast) css += `@media (prefers-contrast: more) {\n:root {\n${declarations(brand.increasedContrast)}\n}\n}\n`;
  for (const appearance of ["light", "dark"] as const) {
    const values = brand.increasedContrastByAppearance?.[appearance];
    if (!values) continue;
    if (selected && selected !== appearance) continue;
    const query = selected ? "" : ` and (prefers-color-scheme: ${appearance})`;
    css += `@media (prefers-contrast: more)${query} {\n:root {\n${declarations(values)}\n}\n}\n`;
  }
  return css;
}

/** Environment selection takes precedence over the launcher's plain-text settings. */
export function themeSelection(config: string, environment?: string): string {
  return environment ?? (config.match(/^THEME=([^#\r\n]*)/m)?.[1].trim() || "action");
}

export interface LoadedTheme { brand: BrandPackage; fallbackReason: string | null }
export function loadTheme(options: { requested?: string; directory?: string; warn?: (message: string) => void } = {}): LoadedTheme {
  const directory = options.directory ?? join(import.meta.dir, "themes");
  const read = (id: string) => {
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(id)) throw new Error("Invalid theme selection");
    const brand = validateBrand(JSON.parse(readFileSync(join(directory, id, "brand.json"), "utf8")));
    if (brand.id !== id) throw new Error(`Theme directory and package id disagree: ${id}`);
    return brand;
  };
  // A corrupt baseline is a startup error, never an unstyled page.
  const baseline = read("action");
  const requested = options.requested ?? "action";
  if (requested === "action") return { brand: baseline, fallbackReason: null };
  try { return { brand: read(requested), fallbackReason: null }; }
  catch (error) {
    const fallbackReason = `Tabby theme could not be loaded; using action. ${String(error)}`;
    (options.warn ?? console.warn)(fallbackReason);
    return { brand: baseline, fallbackReason };
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}
export function renderThemedPage(template: string, brand: BrandPackage, appearance?: Appearance): string {
  // Revalidate at the serialization boundary; only package data enters markup.
  const safe = validateBrand(brand);
  const head = safe.fontStylesheets.map(url => `<link rel="stylesheet" data-tabby-theme-font href="${escapeHtml(url)}">`).join("\n")
    + `\n<style id="tabby-theme">\n${themeCss(safe, appearance)}</style>`;
  const logo = safe.identity.logoUrl
    ? `<img src="${escapeHtml(safe.identity.logoUrl)}" alt="${escapeHtml(safe.identity.logoAlt)}" onerror="this.remove()">` : "";
  const slots = {
    "<!-- TABBY_THEME_ATTRIBUTES -->": `data-theme="${safe.id}" data-sidebar-selection="${safe.components.sidebarSelection}" data-chrome="${safe.components.chrome ?? "solid"}" data-atmosphere="${safe.components.atmosphere ?? "none"}" data-surface-treatment="${safe.components.surfaceTreatment ?? "flat"}"`,
    "<!-- TABBY_THEME_HEAD -->": head,
    "<!-- TABBY_THEME_LOGO -->": logo,
    "<!-- TABBY_THEME_ATTRIBUTION -->": escapeHtml(safe.identity.attribution),
  };
  for (const [marker, value] of Object.entries(slots)) {
    if (!template.includes(marker)) throw new Error(`Theme template is missing ${marker}`);
    template = template.replace(marker, () => value);
  }
  return template;
}
