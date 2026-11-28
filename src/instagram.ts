import { z } from "zod";

/**
 * Instagram-Veröffentlichung über die Graph API, direkte fetch-Calls ohne SDK.
 * Host je nach Login-Variante: graph.facebook.com (System-User-Token, aktuell) oder graph.instagram.com.
 * Ablauf Karussell: pro Bild Container (is_carousel_item) → Karussell-Container (CAROUSEL, children)
 * → Status FINISHED abwarten → media_publish. Ein einzelnes Bild wird als normaler Bild-Post veröffentlicht.
 *
 * Achtung: Instagram kennt keine Entwürfe. Nach media_publish ist der Post live.
 */

/** Host für Tokens aus „Instagram API with Instagram Login“ (Instagram-User-Token, läuft nach 60 Tagen ab). */
export const INSTAGRAM_BASE = "https://graph.instagram.com";
/**
 * Host für Tokens über Facebook-/Business-Login (System-User-Token des Business-Portfolios, Ablauf „nie“).
 * Gleiche Endpunkte (/<IG_ID>/media, /media_publish, ?fields=status_code). Das ist der aktuell eingerichtete Weg.
 */
export const FACEBOOK_GRAPH_BASE = "https://graph.facebook.com";
/** API-Version. Vor dem ersten echten Test gegen die Meta-Doku prüfen und ggf. anheben. */
export const INSTAGRAM_API_VERSION = "v27.0";

export const CAROUSEL_MIN = 2;
export const CAROUSEL_MAX = 10;
export const CAPTION_MAX = 2200;

export type HttpFetch = (url: string, init?: RequestInit) => Promise<Response>;

export class InstagramError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "InstagramError";
  }
}

const IdSchema = z.object({ id: z.string() });
const StatusSchema = z.object({ status_code: z.enum(["EXPIRED", "ERROR", "FINISHED", "IN_PROGRESS", "PUBLISHED"]) });
const RefreshSchema = z.object({ access_token: z.string(), token_type: z.string().optional(), expires_in: z.number() });
const MeSchema = z.object({ user_id: z.string().optional(), id: z.string(), username: z.string().optional() });

export interface InstagramOptions {
  /** Instagram-User-ID des Professional-Kontos */
  userId: string;
  accessToken: string;
  fetch?: HttpFetch;
  base?: string;
  version?: string;
  /** Warten zwischen Statusabfragen (Tests: sofort) */
  sleep?: (ms: number) => Promise<void>;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
}

export class InstagramClient {
  private readonly fetch: HttpFetch;
  private readonly base: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly pollIntervalMs: number;
  private readonly pollTimeoutMs: number;

  constructor(private readonly opts: InstagramOptions) {
    this.fetch = opts.fetch ?? ((url, init) => fetch(url, init));
    this.base = `${opts.base ?? INSTAGRAM_BASE}/${opts.version ?? INSTAGRAM_API_VERSION}`;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.pollIntervalMs = opts.pollIntervalMs ?? 3000;
    this.pollTimeoutMs = opts.pollTimeoutMs ?? 120_000;
  }

  private async call<T>(method: "GET" | "POST", path: string, params: Record<string, string>, schema: z.ZodType<T>): Promise<T> {
    const body = new URLSearchParams({ ...params, access_token: this.opts.accessToken });
    const url = method === "GET" ? `${this.base}${path}?${body}` : `${this.base}${path}`;
    const res = await this.fetch(url, method === "GET" ? { method } : { method, body });
    const text = await res.text();
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    if (!res.ok) {
      const msg = (json as { error?: { message?: string } })?.error?.message ?? text;
      // Token nie in Fehlermeldungen übernehmen
      throw new InstagramError(`Instagram ${method} ${path}: ${res.status} ${msg}`, res.status, json);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new InstagramError(`Instagram ${method} ${path}: unerwartete Antwort`, res.status, json);
    return parsed.data;
  }

  async me() {
    return this.call("GET", "/me", { fields: "user_id,username" }, MeSchema);
  }

  async createImageContainer(imageUrl: string, carouselItem: boolean, caption?: string): Promise<string> {
    const params: Record<string, string> = { image_url: imageUrl };
    if (carouselItem) params["is_carousel_item"] = "true";
    if (caption) params["caption"] = caption;
    return (await this.call("POST", `/${this.opts.userId}/media`, params, IdSchema)).id;
  }

  async createCarouselContainer(children: string[], caption: string): Promise<string> {
    return (
      await this.call(
        "POST",
        `/${this.opts.userId}/media`,
        { media_type: "CAROUSEL", children: children.join(","), caption },
        IdSchema,
      )
    ).id;
  }

  /** Wartet, bis ein Container FINISHED ist. ERROR/EXPIRED oder Timeout → Fehler. */
  async waitUntilFinished(containerId: string): Promise<void> {
    const deadline = Date.now() + this.pollTimeoutMs;
    for (;;) {
      const { status_code } = await this.call("GET", `/${containerId}`, { fields: "status_code" }, StatusSchema);
      if (status_code === "FINISHED" || status_code === "PUBLISHED") return;
      if (status_code === "ERROR" || status_code === "EXPIRED") {
        throw new InstagramError(`Container ${containerId}: Status ${status_code}`);
      }
      if (Date.now() > deadline) throw new InstagramError(`Container ${containerId}: Timeout (Status ${status_code})`);
      await this.sleep(this.pollIntervalMs);
    }
  }

  async publish(containerId: string): Promise<string> {
    return (await this.call("POST", `/${this.opts.userId}/media_publish`, { creation_id: containerId }, IdSchema)).id;
  }

  /**
   * Veröffentlicht ein Bild als Story (9:16 empfohlen). Stories haben keine Caption und sind 24 h sichtbar.
   * Gibt die Media-ID zurück.
   */
  async publishStory(imageUrl: string): Promise<string> {
    const containerId = (
      await this.call("POST", `/${this.opts.userId}/media`, { image_url: imageUrl, media_type: "STORIES" }, IdSchema)
    ).id;
    await this.waitUntilFinished(containerId);
    return this.publish(containerId);
  }

  /**
   * Veröffentlicht 1–10 Bilder (JPEG, öffentliche URLs) mit Caption. Gibt die Media-ID des Posts zurück.
   * Bei 1 Bild normaler Bild-Post, sonst Karussell.
   */
  async publishImages(imageUrls: string[], caption: string): Promise<string> {
    if (imageUrls.length === 0) throw new InstagramError("Keine Bilder");
    if (imageUrls.length > CAROUSEL_MAX) throw new InstagramError(`Zu viele Bilder: ${imageUrls.length} (max. ${CAROUSEL_MAX})`);
    if (caption.length > CAPTION_MAX) throw new InstagramError(`Caption zu lang: ${caption.length} Zeichen`);

    let containerId: string;
    if (imageUrls.length < CAROUSEL_MIN) {
      containerId = await this.createImageContainer(imageUrls[0]!, false, caption);
    } else {
      const children: string[] = [];
      for (const url of imageUrls) children.push(await this.createImageContainer(url, true));
      for (const child of children) await this.waitUntilFinished(child);
      containerId = await this.createCarouselContainer(children, caption);
    }
    await this.waitUntilFinished(containerId);
    return this.publish(containerId);
  }
}

// ---------------------------------------------------------------------------
// Token
// ---------------------------------------------------------------------------

/** Erneuern, wenn das Token in weniger als so vielen Tagen abläuft (Long-lived Token: 60 Tage). */
export const REFRESH_WHEN_DAYS_LEFT = 14;

export function needsRefresh(expiresAt: string, now: Date): boolean {
  return new Date(expiresAt).getTime() - now.getTime() < REFRESH_WHEN_DAYS_LEFT * 86_400_000;
}

/**
 * Long-lived Token verlängern (gültig ab 24 h nach Ausstellung, solange nicht abgelaufen).
 * GET /refresh_access_token?grant_type=ig_refresh_token
 */
export async function refreshToken(
  accessToken: string,
  now: Date,
  httpFetch: HttpFetch = (url, init) => fetch(url, init),
  base = INSTAGRAM_BASE,
): Promise<{ accessToken: string; expiresAt: string }> {
  const qs = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: accessToken });
  const res = await httpFetch(`${base}/refresh_access_token?${qs}`, { method: "GET" });
  const json: unknown = await res.json().catch(() => undefined);
  if (!res.ok) throw new InstagramError(`Token-Refresh fehlgeschlagen: ${res.status}`, res.status, json);
  const parsed = RefreshSchema.parse(json);
  return { accessToken: parsed.access_token, expiresAt: new Date(now.getTime() + parsed.expires_in * 1000).toISOString() };
}
