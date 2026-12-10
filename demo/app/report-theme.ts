// Restyle the shared generated report shell without changing report content.
import { readFileSync } from "node:fs";
import { themeCss, validateBrand, type BrandPackage } from "./theme.ts";

const layout = readFileSync(new URL("./report.css", import.meta.url), "utf8");
const escape = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Local package fonts travel with downloaded HTML and staged PDF input. They
// must not depend on a running Tabby asset server or a remote font service.
function reportFonts(brand: BrandPackage): string {
  return brand.fontStylesheets.map(url => {
    if (!url.startsWith("/theme-assets/")) return `<link rel="stylesheet" href="${escape(url)}">`;
    const directory = new URL(`./themes/${brand.id}/assets/`, import.meta.url);
    const name = url.slice("/theme-assets/".length);
    const css = readFileSync(new URL(name, directory), "utf8").replace(/url\(\s*["']?([^\s"')]+)["']?\s*\)/g, (_match, asset: string) => {
      if (!/^(?:\.\/)?[\w-]+\.woff2$/.test(asset)) throw new Error(`Unsupported report font asset: ${asset}`);
      const data = readFileSync(new URL(asset, directory)).toString("base64");
      return `url("data:font/woff2;base64,${data}")`;
    });
    if (/<\/style/i.test(css)) throw new Error("Invalid package font stylesheet");
    return `<style data-report-font>${css}</style>`;
  }).join("\n");
}

export function reportCss(brand: BrandPackage): string {
  const print: BrandPackage = {
    ...brand, defaultAppearance: "light", nativeColorScheme: "light", followSystemAppearance: false,
    appearances: undefined, increasedContrast: undefined, increasedContrastByAppearance: undefined,
    tokens: { ...brand.tokens, ...(brand.defaultAppearance === "light" ? {} : brand.appearances?.light ?? {
      // Readable neutral print fallback for packages that only supply dark colors.
      "color.surface.page": "#FFFFFF", "color.surface.raised": "#FFFFFF", "color.surface.sunken": "#F4F5F7",
      "color.text.primary": "#17191F", "color.text.secondary": "#50535C", "color.text.heading": "#17191F",
      "color.text.subheading": "#30343E", "color.border": "#C5C8D0", "color.action.link": "#174FA5",
    }) },
  };
  return `${layout}\n@media screen {\n${themeCss(brand, brand.defaultAppearance)}\n}\n@media print {\n${themeCss(print, "light")}\n}`;
}

export function createReportStyler(input: BrandPackage): (html: string) => Promise<string> {
  const brand = validateBrand(input);
  const css = reportCss(brand);
  const fonts = reportFonts(brand);
  return async html => {
    // Only transform the known shared report shell; leave custom artifacts intact.
    if (!/<header\b[^>]*class="page-head"/.test(html) || !/<footer\b[^>]*class="page-foot"/.test(html)) return html;
    const footer = html.match(/<footer class="page-foot"><div class="inner">([\s\S]*?)<\/div><\/footer>/)?.[1];
    return new HTMLRewriter()
      .on("html", { element(el) {
        el.setAttribute("data-report-theme", brand.id);
        el.setAttribute("data-surface-treatment", brand.components.surfaceTreatment ?? "flat");
      } })
      .on("head > style", { element(el) { el.remove(); } })
      .on('head > link', { element(el) {
        const href = el.getAttribute("href") ?? "";
        if (/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(href)) el.remove();
      } })
      .on("head", { element(el) { el.append(`${fonts}\n<style id="tabby-report-theme">${css}</style>`, { html: true }); } })
      .on("header.page-head .logo", { element(el) { el.remove(); } })
      .on("footer.page-foot .inner", { element(el) {
        if (footer === "Prepared with Tabby by The Action Co.") {
          el.setInnerContent(`Prepared with Tabby · ${escape(brand.identity.attribution.replace(/^by /, ""))}`, { html: true });
        }
      } })
      .transform(new Response(html)).text();
  };
}
