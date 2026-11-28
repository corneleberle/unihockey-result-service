import { defineConfig } from "@neon/config/v1";
import { bundleFunction } from "./scripts/bundle-function.ts";

/**
 * Neon-Konfiguration (Projekt „Unihockey Resultat Service“, Region aws-eu-central-1).
 * Anwenden mit `npx neon deploy`.
 */
export default defineConfig({
  buckets: {
    // Slides für Instagram: Instagram lädt die Bilder über eine öffentliche URL
    slides: { access: "public_read" },
  },
  functions: {
    // Runtime-Test, wird nach Phase-5-Spike wieder entfernt
    spike: { name: "Runtime-Test", source: "./functions/spike.ts", bundler: bundleFunction },
  },
});
