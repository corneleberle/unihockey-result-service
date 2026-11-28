/**
 * Baut eine Function mit dem eigenen Bundler in ein leeres Verzeichnis (ohne node_modules, wie in Neon)
 * und ruft sie einmal auf. npm run check-bundle -- functions/spike.ts
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { bundleFunction } from "./bundle-function.js";

const source = process.argv[2] ?? "functions/spike.ts";
const files = await bundleFunction({ source });
const dir = mkdtempSync(join(tmpdir(), "neon-fn-"));
let total = 0;
for (const [path, bytes] of Object.entries(files)) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), bytes);
  total += bytes.length;
}
console.log(`${Object.keys(files).length} Dateien, ${(total / 1024 / 1024).toFixed(1)} MB → ${dir}`);
const mod = (await import(pathToFileURL(join(dir, "index.mjs")).href)) as { default: { fetch: (r: Request) => Promise<Response> } };
const res = await mod.default.fetch(new Request("http://localhost/"));
console.log(res.status, await res.text());
