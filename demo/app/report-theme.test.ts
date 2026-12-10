import { expect, test } from "bun:test";
import { createReportStyler, reportCss } from "./report-theme.ts";
import { loadTheme } from "./theme.ts";
import { markdownReport } from "../../plugins/tableau-analytics/skills/view-tableau-dashboard/src/report-export.ts";
import { brandedPage } from "../../plugins/tableau-analytics/skills/view-tableau-dashboard/src/brand.ts";

const apple = loadTheme({ requested: "apple" }).brand;

test("Aetna reports preserve source evidence and use self-contained light styling in HTML and print", async () => {
  const brand = loadTheme({ requested: "aetna" }).brand;
  const original = markdownReport({ markdown: "# ER operations\n\nSynthetic RWFD example.\n\n[Source](https://public.tableau.com/app/profile/shreya.arya)" });
  const html = await createReportStyler(brand)(original);
  expect(html).toContain('data-report-theme="aetna"');
  expect(html).toContain("--theme-color-surface-page: #F7F8FC");
  expect(html).toContain('data-surface-treatment="floating"');
  expect(html).toContain('font-family: "CVS Health Sans"');
  expect(html).toContain('url("data:font/woff2;base64,');
  expect(html).not.toContain('url("cvs-health-sans.woff2")');
  expect(html).toContain("@media print");
  expect(html).not.toContain("Kanit");
  expect(html).not.toContain('href="/theme-assets/');
  expect(html.match(/<main>([\s\S]*?)<\/main>/)![1]).toBe(original.match(/<main>([\s\S]*?)<\/main>/)![1]);
});

test("chat and executive report shells take the active theme without changing evidence", async () => {
  const style = createReportStyler(apple);
  for (const original of [
    markdownReport({ markdown: "# Example report\n\nIllustrative only.\n\n| Region | Revenue |\n|---|---:|\n| West | $1,200 |\n\n[Source](https://example.com/source)" }),
    brandedPage({ title: "Executive preview", body: '<section><h2>Findings</h2><div class="kpis"><div class="kpi"><span class="k">Orders</span><span class="v">120</span></div></div><p class="error">Example warning</p></section>' }),
  ]) {
    const html = await style(original);
    expect(html).toContain('data-report-theme="apple"');
    expect(html).toContain("-apple-system");
    expect(html).not.toContain("family=Kanit");
    expect(html).not.toContain("The Action Co.");
    expect(html).toContain("Prepared with Tabby · Analytics workspace");
    expect(html.match(/<main>([\s\S]*?)<\/main>/)![1]).toBe(original.match(/<main>([\s\S]*?)<\/main>/)![1]);
  }
});

test("self-contained HTML has dark screen and light print palettes with local report styles", async () => {
  const html = await createReportStyler(apple)(markdownReport({ markdown: "# Preview\n\nReport text." }));
  expect(html).toContain("@media screen");
  expect(html).toContain("--theme-color-surface-page: #060810");
  expect(html).toContain("--theme-color-surface-page: #FFFFFF");
  expect(html).toContain("@media print");
  expect(html).toContain("background-image: none");
  expect(html).not.toContain('href="/app.css"');
  expect(html).not.toContain('href="/theme-assets/');
  expect(reportCss(apple)).toContain("--theme-color-status-danger");
});

test("custom artifacts are left intact and source markup cannot inject new CSS", async () => {
  expect(await createReportStyler(apple)("<h1>Custom artifact</h1>")).toBe("<h1>Custom artifact</h1>");
  const invalid = structuredClone(apple);
  invalid.tokens["color.surface.page"] = "</style><script>bad()</script>";
  expect(() => createReportStyler(invalid)).toThrow();
  const html = await createReportStyler(apple)(brandedPage({ title: "Custom footer", body: "<p>Evidence</p>", footer: "Confidential · Prepared for Example Team" }));
  expect(html).toContain("Confidential · Prepared for Example Team");
});
