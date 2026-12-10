// Report downloads run in Tabby's host process, never in a chat agent.
// Requests select an existing report and a format; they cannot supply code or paths.
import { lstat, realpath, stat, mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

type DownloadOptions = {
  artifactsDir: string;
  exportPdf: (htmlFile: string, pdfFile: string) => Promise<void>;
  pdfUnavailableReason: () => string | null;
  transformHtml?: (html: string) => Promise<string>;
};

function error(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export function createReportDownloader(options: DownloadOptions) {
  const exporting = new Map<string, Promise<void>>();
  const themedExports = new Map<string, Promise<Uint8Array>>();
  const pdfCache = new Map<string, Uint8Array>();
  return async (htmlName: string, format: string, title?: string): Promise<Response> => {
    if (format !== "html" && format !== "pdf" && format !== "view") return error("Choose HTML or PDF.", 400);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.html?$/i.test(htmlName)) {
      return error("Choose an HTML report in artifacts/.", 400);
    }
    const htmlFile = join(options.artifactsDir, htmlName);
    try {
      // Also reject symlinks that lead outside the artifacts directory.
      if (dirname(await realpath(htmlFile)) !== await realpath(options.artifactsDir)
        || !(await stat(htmlFile)).isFile()) return error("Report not found.", 404);
    } catch {
      return error("Report not found.", 404);
    }
    const downloadName = title ? `${title}.${format === "view" ? "html" : format}`
      : format === "pdf" ? htmlName.replace(/\.html?$/i, ".pdf") : htmlName;
    const headers = {
      "content-type": format === "pdf" ? "application/pdf" : "text/html; charset=utf-8",
      "content-disposition": `${format === "view" ? "inline" : "attachment"}; filename="${downloadName.replace(/["\\\r\n]/g, "_")}"`,
      "cache-control": "no-store",
      ...(format === "view" ? { "content-security-policy": "sandbox allow-popups allow-popups-to-escape-sandbox; script-src 'none'; object-src 'none'" } : {}),
    };
    if (options.transformHtml) {
      let html: string;
      try { html = await options.transformHtml(await Bun.file(htmlFile).text()); }
      catch { return error("The report theme could not be applied.", 500); }
      if (format !== "pdf") return new Response(html, { headers });
      const unavailable = options.pdfUnavailableReason();
      if (unavailable) return error(`${unavailable} You can still download HTML.`, 503);
      // Cache the exact themed bytes, never an older Action PDF beside the source.
      const key = createHash("sha256").update(htmlFile).update("\0").update(html).digest("hex");
      try {
        let bytes = pdfCache.get(key);
        if (!bytes) {
          let job = themedExports.get(key);
          if (!job) {
            job = (async () => {
              const dir = await mkdtemp(join(tmpdir(), "tabby-themed-report-"));
              try {
                // Keep relative images/links anchored to the original artifact
                // during native printing, despite the isolated temporary input.
                const base = pathToFileURL(dirname(htmlFile) + "/").href.replaceAll('"', "%22");
                const printable = await new HTMLRewriter().on("head", { element(el) {
                  el.prepend(`<base href="${base}">`, { html: true });
                } }).transform(new Response(html)).text();
                const input = join(dir, "report.html");
                const output = join(dir, "report.pdf");
                await writeFile(input, printable);
                await options.exportPdf(input, output);
                const result = new Uint8Array(await readFile(output));
                if (new TextDecoder().decode(result.slice(0, 5)) !== "%PDF-") throw new Error("Invalid PDF output.");
                // Bound the in-process cache. Larger PDFs remain downloadable.
                if (result.length <= 8 * 1024 * 1024) {
                  if (pdfCache.size >= 4) pdfCache.delete(pdfCache.keys().next().value!);
                  pdfCache.set(key, result);
                }
                return result;
              } finally { await rm(dir, { recursive: true, force: true }); }
            })().finally(() => themedExports.delete(key));
            themedExports.set(key, job);
          }
          bytes = await job;
        }
        return new Response(new Uint8Array(bytes).buffer, { headers });
      } catch (err) {
        return error(`PDF download failed. You can still download HTML. ${err instanceof Error ? err.message : String(err)}`, 500);
      }
    }
    if (format === "view") return new Response(Bun.file(htmlFile), { headers });
    const name = format === "html" ? htmlName : htmlName.replace(/\.html?$/i, ".pdf");
    const file = join(options.artifactsDir, name);
    if (format === "pdf") {
      const unavailable = options.pdfUnavailableReason();
      if (unavailable) return error(`${unavailable} You can still download HTML.`, 503);
      try {
        // Never follow an existing PDF symlink when printing.
        const destination = await lstat(file).catch((err: NodeJS.ErrnoException) => {
          if (err.code === "ENOENT") return null;
          throw err;
        });
        if (destination?.isSymbolicLink()) {
          return error("Invalid PDF destination.", 400);
        }
        const stale = !(await Bun.file(file).exists()) || (await stat(file)).mtimeMs < (await stat(htmlFile)).mtimeMs;
        let job = exporting.get(name);
        if (!job && stale) {
          job = options.exportPdf(htmlFile, file).finally(() => exporting.delete(name));
          exporting.set(name, job);
        }
        if (job) await job;
        if (!(await Bun.file(file).exists())) throw new Error("PDF export produced no file.");
      } catch (err) {
        return error(`PDF download failed. You can still download HTML. ${err instanceof Error ? err.message : String(err)}`, 500);
      }
    }
    return new Response(Bun.file(file), {
      headers,
    });
  };
}
