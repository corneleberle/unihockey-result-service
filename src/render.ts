import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ReactNode } from "react";
import satori from "satori";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import encodeJpeg, { init as initJpeg } from "@jsquash/jpeg/encode.js";
import { assetBytes } from "./assets.js";
import { FONTS, SIZE } from "./templates/theme.js";

const require = createRequire(import.meta.url);
let ready: Promise<void> | undefined;

/** WASM-Datei: im Function-Archiv unter ./wasm/ (scripts/bundle-function.ts), lokal aus node_modules. */
function wasmPath(bundled: string, packagePath: string): string {
  const beside = new URL(`./wasm/${bundled}`, import.meta.url);
  return existsSync(beside) ? fileURLToPath(beside) : require.resolve(packagePath);
}

/** WASM-Module (resvg, mozjpeg) einmal initialisieren. */
export function initRenderer(): Promise<void> {
  ready ??= (async () => {
    await initWasm(readFileSync(wasmPath("resvg.wasm", "@resvg/resvg-wasm/index_bg.wasm")));
    const jpegWasm = await WebAssembly.compile(readFileSync(wasmPath("mozjpeg_enc.wasm", "@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm")));
    await initJpeg(jpegWasm);
  })();
  return ready;
}

function fonts() {
  return [
    { name: FONTS.display, data: assetBytes("fonts/BebasNeue-Regular.ttf"), weight: 400 as const, style: "normal" as const },
    { name: FONTS.text, data: assetBytes("fonts/BarlowCondensed-Medium.ttf"), weight: 500 as const, style: "normal" as const },
    { name: FONTS.text, data: assetBytes("fonts/BarlowCondensed-SemiBold.ttf"), weight: 600 as const, style: "normal" as const },
  ];
}

export interface RenderSize {
  width: number;
  height: number;
}
const SQUARE: RenderSize = { width: SIZE, height: SIZE };

export async function toSvg(element: ReactNode, size: RenderSize = SQUARE): Promise<string> {
  return satori(element, { width: size.width, height: size.height, fonts: fonts() });
}

export function svgToPng(svg: string): Uint8Array {
  return new Resvg(svg, { fitTo: { mode: "original" } }).render().asPng();
}

export async function renderPng(element: ReactNode, size: RenderSize = SQUARE): Promise<Uint8Array> {
  await initRenderer();
  return svgToPng(await toSvg(element, size));
}

/** Slide als JPEG (Instagram verlangt JPEG). */
export async function renderJpeg(element: ReactNode, size: RenderSize = SQUARE, quality = 90): Promise<Uint8Array> {
  await initRenderer();
  const img = new Resvg(await toSvg(element, size), { fitTo: { mode: "original" } }).render();
  const data = { data: new Uint8ClampedArray(img.pixels), width: img.width, height: img.height } as ImageData;
  return new Uint8Array(await encodeJpeg(data, { quality }));
}
