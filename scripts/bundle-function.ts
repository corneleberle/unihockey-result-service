import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

/**
 * Eigener Bundler für Neon Functions (neon.ts → `bundler`).
 * Neons Standard bündelt nur den Code in eine Datei. Wir brauchen zur Laufzeit zusätzlich Dateien:
 * - assets/ (Schriften, Logos, Texturen) → im Archiv unter assets/
 * - WASM von resvg und mozjpeg → im Archiv unter wasm/
 * src/assets.ts und src/render.ts suchen diese Dateien neben dem Bundle (index.mjs).
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(import.meta.url);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

export async function bundleFunction(fn: { source: string }): Promise<Record<string, Uint8Array>> {
  const result = await build({
    entryPoints: [fn.source],
    absWorkingDir: root,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    jsx: "automatic",
    write: false,
    outfile: "index.mjs",
    // CommonJS-Abhängigkeiten im ESM-Bundle brauchen require/__dirname
    banner: {
      js: [
        'import { createRequire as __neonCreateRequire } from "node:module";',
        'import { fileURLToPath as __neonFileURLToPath } from "node:url";',
        "const require = __neonCreateRequire(import.meta.url);",
        "const __filename = __neonFileURLToPath(import.meta.url);",
        'const __dirname = __neonFileURLToPath(new URL(".", import.meta.url));',
      ].join("\n"),
    },
    logLevel: "warning",
  });
  const files: Record<string, Uint8Array> = {};
  for (const out of result.outputFiles) files[relative(root, out.path)] = out.contents;

  for (const file of walk(join(root, "assets"))) {
    if (file.endsWith(".txt") || file.endsWith(".DS_Store")) continue;
    files[relative(root, file)] = readFileSync(file);
  }
  files["wasm/resvg.wasm"] = readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm"));
  files["wasm/mozjpeg_enc.wasm"] = readFileSync(require.resolve("@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm"));
  return files;
}
