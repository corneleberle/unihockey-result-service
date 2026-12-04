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
      // Eigene Domain (Entscheid 04.12.2026): CNAME resultatservice → Ziel aus `neon functions domains list`.
      // Die Neon-Adresse (*.neon.tech) bleibt daneben erreichbar.
      customDomains: ["resultatservice.flying-penguins.ch"],
      env: {
        RESEND_API_KEY: secret(process.env.RESEND_API_KEY),
        MAIL_FROM: secret(process.env.MAIL_FROM),
        MAIL_TO: secret(process.env.MAIL_TO),
        ADMIN_TOKEN: secret(process.env.ADMIN_TOKEN),
        INSTAGRAM_USER_ID: optional(process.env.INSTAGRAM_USER_ID),
        INSTAGRAM_ACCESS_TOKEN: optional(process.env.INSTAGRAM_ACCESS_TOKEN),
        INSTAGRAM_API_VERSION: optional(process.env.INSTAGRAM_API_VERSION),
        REQUIRE_APPROVAL: optional(process.env.REQUIRE_APPROVAL),
        // Öffentliche Adresse für Links in Mails, z. B. https://resultatservice.flying-penguins.ch (Default: Neon-Adresse)
        BASE_URL: optional(process.env.BASE_URL),
        // Sponsoren-Verwaltung /admin: berechtigte Adressen (Default MAIL_TO), Session-Schlüssel (Default aus ADMIN_TOKEN)
        ADMIN_EMAILS: optional(process.env.ADMIN_EMAILS),
        SESSION_SECRET: optional(process.env.SESSION_SECRET),
      },
    },
  },
  triggers: {
    // Cron nur in UTC: je zwei Stunden, eine davon trifft die Zürcher Zeit (Sommer-/Winterzeit), scheduledPost wählt sie aus
    // Samstag 06:00/07:00 UTC → 08:00 Zürich: Weekend-Vorschau
    saturday: { type: "schedule", function: "job", cron: "0 6,7 * * 6" },
    // Sonntag 18:00/19:00 UTC → 20:00 Zürich: Resultate
    sunday: { type: "schedule", function: "job", cron: "0 18,19 * * 0" },
  },
});
