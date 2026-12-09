import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildDemoCatalog, demoSourceContext } from "./demo-catalog.ts";

const workflows = JSON.parse(readFileSync(new URL("../../plugins/tableau-analytics/skills/view-tableau-dashboard/scripts.json", import.meta.url), "utf8"));
const steps = workflows.find((w: { name: string }) => w.name === "daily-executive-summary").steps;
const about = JSON.parse(readFileSync(new URL("../dashboards.json", import.meta.url), "utf8"));

test("healthcare opens independently and cannot enter the six-view Superstore summary", () => {
  const demos = buildDemoCatalog(steps, about);
  expect(demos.filter(d => d.inSummary).map(d => d.id)).toEqual(steps.map((s: { name: string }) => s.name));
  expect(demos.filter(d => d.inSummary)).toHaveLength(6);
  const er = demos.find(d => d.id === "healthcare-er")!;
  expect(er.inSummary).toBe(false);
  expect(er.script).toBeUndefined();
  expect(er.contextName).not.toContain("Superstore");
  expect(er.suggestions).toHaveLength(3);
  expect(demoSourceContext(er)).toContain("Synthetic demonstration data");
  expect(demoSourceContext(er)).toContain("Not Aetna data");
  expect(demoSourceContext(er)).toContain(er.sourceUrl!);
  expect(demoSourceContext(er)).toContain("demo/docs/healthcare-er.md");
});

test("optional demos accept only canonical Tableau Public views", () => {
  for (const url of ["https://example.com/views/a/b", "https://public.tableau.com.evil.test/views/a/b", "https://public.tableau.com/app/profile/a", "http://public.tableau.com/views/a/b"]) {
    expect(() => buildDemoCatalog([], { er: { url } })).toThrow();
  }
});
