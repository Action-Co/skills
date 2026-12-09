import { expect, test } from "bun:test";
import { mkdtemp, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReportDownloader } from "./report-downloads.ts";

async function withReports(run: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "tabby-download-test-"));
  try {
    await writeFile(join(dir, "region.html"), "<!doctype html><h1>Regional profit</h1>");
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("HTML downloads preserve report bytes and work when PDF is unavailable", () => withReports(async (dir) => {
  let exports = 0;
  const download = createReportDownloader({
    artifactsDir: dir,
    exportPdf: async () => { exports++; },
    pdfUnavailableReason: () => "Chrome is blocked.",
  });
  const response = await download("region.html", "html");
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(response.headers.get("content-disposition")).toBe('attachment; filename="region.html"');
  expect(await response.text()).toBe(await Bun.file(join(dir, "region.html")).text());
  const blocked = await download("region.html", "pdf");
  expect(blocked.status).toBe(503);
  expect((await blocked.json()).error).toContain("download HTML");
  expect(exports).toBe(0);
}));

test("downloads reject unknown formats, paths, missing reports and escaping symlinks", () => withReports(async (dir) => {
  let exports = 0;
  const download = createReportDownloader({ artifactsDir: dir, exportPdf: async () => { exports++; }, pdfUnavailableReason: () => null });
  expect((await download("region.html", "xlsx")).status).toBe(400);
  for (const name of ["../region.html", "sub/region.html", ".env", "region.html\r\n"]) {
    expect((await download(name, "html")).status).toBe(400);
  }
  expect((await download("absent.html", "html")).status).toBe(404);
  await symlink("/etc/hosts", join(dir, "outside.html"));
  expect((await download("outside.html", "html")).status).toBe(404);
  // A dangling output symlink must not let Chrome write outside artifacts/.
  await symlink(join(dir, "..", `outside-${crypto.randomUUID()}.pdf`), join(dir, "region.pdf"));
  expect((await download("region.html", "pdf")).status).toBe(400);
  expect(exports).toBe(0);
}));

test("PDF clicks share one conversion, reuse the result, and refresh changed reports", () => withReports(async (dir) => {
  let exports = 0;
  let start!: () => void;
  let finish!: () => void;
  const started = new Promise<void>((resolve) => { start = resolve; });
  const printing = new Promise<void>((resolve) => { finish = resolve; });
  const download = createReportDownloader({
    artifactsDir: dir, pdfUnavailableReason: () => null,
    exportPdf: async (_html, pdf) => {
      exports++;
      start();
      await printing;
      await writeFile(pdf, "%PDF-test");
    },
  });
  const first = download("region.html", "pdf", "Executive summary");
  await started;
  const second = download("region.html", "pdf");
  finish();
  const responses = await Promise.all([first, second]);
  expect(exports).toBe(1);
  expect(responses.every((r) => r.status === 200)).toBe(true);
  expect(responses[0].headers.get("content-type")).toBe("application/pdf");
  expect(responses[0].headers.get("content-disposition")).toBe('attachment; filename="Executive summary.pdf"');
  expect(await responses[1].text()).toBe("%PDF-test");
  expect((await download("region.html", "pdf")).status).toBe(200);
  expect(exports).toBe(1);
  const past = new Date(Date.now() - 10_000);
  await utimes(join(dir, "region.pdf"), past, past);
  expect((await download("region.html", "pdf")).status).toBe(200);
  expect(exports).toBe(2);
}));

test("failed PDF conversion leaves HTML downloadable and allows another attempt", () => withReports(async (dir) => {
  let exports = 0;
  const download = createReportDownloader({
    artifactsDir: dir, pdfUnavailableReason: () => null,
    exportPdf: async (_html, pdf) => {
      if (++exports === 1) throw new Error("Printing failed.");
      await writeFile(pdf, "%PDF-test");
    },
  });
  const failed = await download("region.html", "pdf");
  expect(failed.status).toBe(500);
  expect((await failed.json()).error).toContain("download HTML");
  expect((await download("region.html", "html")).status).toBe(200);
  expect((await download("region.html", "pdf")).status).toBe(200);
  expect(exports).toBe(2);
}));

test("themed view/download/PDF share content, preserve originals, and cache by themed bytes", () => withReports(async dir => {
  const original = await Bun.file(join(dir, "region.html")).text();
  await writeFile(join(dir, "region.pdf"), "%PDF-old-action");
  let palette = "apple-dark";
  let exports = 0;
  const inputs: string[] = [];
  const download = createReportDownloader({
    artifactsDir: dir, pdfUnavailableReason: () => null,
    transformHtml: async html => `<html><head><style>${palette}</style></head><body>${html}</body></html>`,
    exportPdf: async (html, pdf) => {
      exports++;
      const input = await Bun.file(html).text();
      expect(input).toContain("apple-dark");
      expect(input).toContain('<base href="file:');
      inputs.push(html);
      await writeFile(pdf, "%PDF-new-apple");
    },
  });
  const view = await download("region.html", "view");
  expect(view.headers.get("content-disposition")).toStartWith("inline");
  expect(view.headers.get("content-security-policy")).toContain("script-src 'none'");
  const rendered = await view.text();
  expect(await (await download("region.html", "html")).text()).toBe(rendered);
  const pdfs = await Promise.all([download("region.html", "pdf"), download("region.html", "pdf")]);
  expect(exports).toBe(1);
  expect(await pdfs[0].text()).toBe("%PDF-new-apple");
  expect(await (await download("region.html", "pdf")).text()).toBe("%PDF-new-apple");
  expect(exports).toBe(1);
  palette = "apple-dark-revised";
  expect((await download("region.html", "pdf")).status).toBe(200);
  expect(exports).toBe(2);
  expect(await Bun.file(join(dir, "region.html")).text()).toBe(original);
  expect(await Bun.file(join(dir, "region.pdf")).text()).toBe("%PDF-old-action");
  for (const input of inputs) expect(await Bun.file(input).exists()).toBe(false);
  expect((await download("../region.html", "view")).status).toBe(400);
}));

test("a failed themed print cleans temporary files and permits HTML and a PDF retry", () => withReports(async dir => {
  let calls = 0;
  const paths: string[] = [];
  const download = createReportDownloader({
    artifactsDir: dir, pdfUnavailableReason: () => null,
    transformHtml: async html => `<html><head></head><body>${html}</body></html>`,
    exportPdf: async (input, output) => {
      paths.push(input);
      if (++calls === 1) throw new Error("Example print failure");
      await writeFile(output, "%PDF-retry");
    },
  });
  expect((await download("region.html", "pdf")).status).toBe(500);
  expect((await download("region.html", "html")).status).toBe(200);
  expect((await download("region.html", "pdf")).status).toBe(200);
  expect(calls).toBe(2);
  for (const path of paths) expect(await Bun.file(path).exists()).toBe(false);
  await symlink("/etc/hosts", join(dir, "outside.html"));
  expect((await download("outside.html", "view")).status).toBe(404);
}));
