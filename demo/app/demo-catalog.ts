// Keep optional industry demos outside the fixed Superstore report workflow.
export type Demo = {
  id: string; label: string; url: string; script?: string; inSummary: boolean;
  contextName: string; description?: string; audience?: string; kicker?: string;
  sourceNote?: string; sourceUrl?: string; guide?: string; suggestions?: string[];
};
type Step = { name: string; label?: string; url: string; script?: string };
type About = Partial<Omit<Demo, "id" | "inSummary">>;

export function buildDemoCatalog(steps: Step[], about: Record<string, About>): Demo[] {
  const demos: Demo[] = steps.map(st => ({
    ...about[st.name], id: st.name, label: st.label || st.name, url: st.url,
    script: st.script, inSummary: true,
    contextName: about[st.name]?.contextName || `Superstore ${(st.label || st.name).split(" — ")[0]}`,
  }));
  for (const [id, info] of Object.entries(about)) {
    if (!info.url || demos.some(d => d.id === id)) continue;
    const url = new URL(info.url);
    if (url.origin !== "https://public.tableau.com" || !url.pathname.startsWith("/views/")) {
      throw new Error(`Demo ${id} must use a Tableau Public view URL`);
    }
    demos.push({ ...info, id, label: info.label || id, url: url.href,
      contextName: info.contextName || info.label || id, inSummary: false });
  }
  return demos;
}

export function demoSourceContext(demo: Demo): string {
  return [demo.sourceNote, demo.sourceUrl && `Source: ${demo.sourceUrl}`,
    demo.guide && `Read ${demo.guide} for this dashboard's observed fields and limitations.`]
    .filter(Boolean).join(" ");
}
