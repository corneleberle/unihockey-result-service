import { z } from "zod";

/**
 * Konfiguration aus Umgebungsvariablen (lokal: .env, in Neon: Secrets). Secrets nie ins Repo.
 */
const MailEnvSchema = z.object({
  RESEND_API_KEY: z.string().min(1),
  /** Absender, Domain bei Resend verifiziert, z. B. „Resultatservice <resultate@example.ch>“ */
  MAIL_FROM: z.string().min(3),
  /** Empfänger der Vorschau, kommagetrennt */
  MAIL_TO: z
    .string()
    .min(3)
    .transform((s) => s.split(",").map((x) => x.trim()).filter(Boolean))
    .pipe(z.array(z.email()).min(1)),
});

export type MailEnv = z.infer<typeof MailEnvSchema>;

/** Mail-Konfiguration, oder undefined wenn (noch) nicht gesetzt. Teilweise gesetzt → Fehler. */
export function mailEnv(env: Record<string, string | undefined> = process.env): MailEnv | undefined {
  const keys = ["RESEND_API_KEY", "MAIL_FROM", "MAIL_TO"] as const;
  if (keys.every((k) => !env[k])) return undefined;
  const parsed = MailEnvSchema.safeParse(env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Mail-Konfiguration unvollständig oder ungültig: ${missing}`);
  }
  return parsed.data;
}

/** .env laden, falls vorhanden (Node ≥ 21.7). */
export function loadDotEnv(path = ".env"): void {
  try {
    process.loadEnvFile(path);
  } catch {
    // keine .env: ok
  }
}
