import { defineConfig } from "@neon/config/v1";
import { bundleFunction } from "./scripts/bundle-function.ts";

/**
 * Neon-Konfiguration (Projekt „Unihockey Resultat Service“, Region aws-eu-central-1).
 * Anwenden mit `npx neon deploy --env .env --no-env-pull` (liest die Secrets aus .env).
 */
const secret = (value: string | undefined) => ({ value, required: "default-branch" as const });
const optional = (value: string | undefined) => ({ value, required: false as const, onUndefined: "skip" as const });

export default defineConfig({
  buckets: {
    // Slides für Instagram: Instagram lädt die Bilder über eine öffentliche URL
    slides: { access: "public_read" },
  },
  functions: {
    job: {
      name: "Resultatservice",
      source: "./functions/job.ts",
      bundler: bundleFunction,
      env: {
        RESEND_API_KEY: secret(process.env.RESEND_API_KEY),
        MAIL_FROM: secret(process.env.MAIL_FROM),
        MAIL_TO: secret(process.env.MAIL_TO),
        ADMIN_TOKEN: secret(process.env.ADMIN_TOKEN),
        INSTAGRAM_USER_ID: optional(process.env.INSTAGRAM_USER_ID),
        REQUIRE_APPROVAL: optional(process.env.REQUIRE_APPROVAL),
      },
    },
  },
  triggers: {
    // Sonntag 18:00 und 19:00 UTC: eine davon ist 20 Uhr Zürich (Sommer-/Winterzeit), isPublishHour wählt sie aus
    sunday: { type: "schedule", function: "job", cron: "0 18,19 * * 0" },
  },
});
