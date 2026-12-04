/**
 * Schnittstellen zu Infrastruktur, die erst in Phase 5 (Neon) konkret wird.
 * job.ts hängt nur von diesen Interfaces ab; Tests und lokale Läufe nutzen die In-Memory-Varianten.
 */

export type RunStatus = "pending" | "publishing" | "published" | "failed" | "rejected";

/** Beitragsart: Weekend-Vorschau (Sa), Resultate (So), ausführliches Karussell (So, derzeit deaktiviert). */
export type PostKind = "preview" | "results" | "detailed";

export const POST_KIND_LABEL: Record<PostKind, string> = {
  preview: "Weekend-Vorschau (Story)",
  results: "Resultate",
  detailed: "Resultate (ausführlich)",
};

/** Ein vorbereitetes Karussell, das auf Freigabe wartet bzw. veröffentlicht wurde. */
export interface Run {
  id: string;
  kind: PostKind;
  /** ISO-Datum des Samstags, z. B. „2026-11-07“ */
  weekend: string;
  gameIds: number[];
  imageUrls: string[];
  caption: string;
  warnings: string[];
  dropped: string[];
  status: RunStatus;
  /** Geheimer Token für den „Veröffentlichen“-Link */
  approvalToken: string;
  createdAt: string;
  publishedAt?: string;
  mediaId?: string;
  error?: string;
  /** Resultate: verwendeter Sponsor (Zählerstand), Zähler rückt erst nach dem Veröffentlichen weiter */
  sponsorIndex?: number;
}

export interface InstagramToken {
  accessToken: string;
  /** ISO-Zeitpunkt */
  expiresAt: string;
}

export interface Store {
  /** Welche der Spiele wurden schon gepostet? */
  postedGameIds(ids: number[]): Promise<Set<number>>;
  markPosted(gameIds: number[], runId: string, mediaId: string): Promise<void>;
  /** Letzter Run einer Beitragsart für ein Wochenende (ohne abgelehnte/fehlgeschlagene), für die Idempotenz. */
  activeRunForWeekend(weekend: string, kind: PostKind): Promise<Run | undefined>;
  saveRun(run: Run): Promise<void>;
  getRun(id: string): Promise<Run | undefined>;
  /**
   * Status nur ändern, wenn der aktuelle Status `from` ist (verhindert Doppel-Publish bei zwei Klicks).
   * Gibt false zurück, wenn der Run nicht (mehr) im Status `from` ist.
   */
  transitionRun(id: string, from: RunStatus, patch: Partial<Run> & { status: RunStatus }): Promise<boolean>;
  /** Einfache Zähler, z. B. „sponsor“ für die Rotation (Default 0). */
  getCounter(name: string): Promise<number>;
  setCounter(name: string, value: number): Promise<void>;
  getInstagramToken(): Promise<InstagramToken | undefined>;
  saveInstagramToken(token: InstagramToken): Promise<void>;
  /** Login-Link für /admin: nur der Hash des Tokens wird gespeichert */
  saveLoginToken(token: LoginToken): Promise<void>;
  /** Token einlösen (einmalig, solange nicht abgelaufen) → E-Mail-Adresse, sonst undefined */
  consumeLoginToken(tokenHash: string, now: string): Promise<string | undefined>;
  /** Anzahl Login-Links einer Adresse seit `since` (gegen Mail-Fluten) */
  countLoginTokens(email: string, since: string): Promise<number>;
}

export interface LoginToken {
  tokenHash: string;
  email: string;
  /** ISO-Zeitpunkte */
  createdAt: string;
  expiresAt: string;
}

export interface ImageStorage {
  /** Legt ein Bild ab und gibt eine öffentlich erreichbare URL zurück (Instagram lädt von dort). */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<string>;
}

export interface Notifier {
  /** Vorschau mit Bildern, Warnungen und „Veröffentlichen“-Link (Freigabeschritt). */
  preview(run: Run, approveUrl: string): Promise<void>;
  /** Erfolgsmeldung nach dem Veröffentlichen. */
  published(run: Run): Promise<void>;
  /** Fehler, die einen Menschen brauchen (API geändert, Publish fehlgeschlagen, Token abgelaufen). */
  error(message: string, details?: unknown): Promise<void>;
}

// ---------------------------------------------------------------------------
// In-Memory-Varianten
// ---------------------------------------------------------------------------

export class MemoryStore implements Store {
  readonly runs = new Map<string, Run>();
  readonly posted = new Map<number, { runId: string; mediaId: string }>();
  token: InstagramToken | undefined;
  readonly counters = new Map<string, number>();

  async postedGameIds(ids: number[]) {
    return new Set(ids.filter((id) => this.posted.has(id)));
  }
  async markPosted(gameIds: number[], runId: string, mediaId: string) {
    for (const id of gameIds) this.posted.set(id, { runId, mediaId });
  }
  async activeRunForWeekend(weekend: string, kind: PostKind) {
    return [...this.runs.values()]
      .filter((r) => r.weekend === weekend && r.kind === kind && r.status !== "rejected" && r.status !== "failed")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  }
  async saveRun(run: Run) {
    this.runs.set(run.id, structuredClone(run));
  }
  async getRun(id: string) {
    const r = this.runs.get(id);
    return r ? structuredClone(r) : undefined;
  }
  async transitionRun(id: string, from: RunStatus, patch: Partial<Run> & { status: RunStatus }) {
    const r = this.runs.get(id);
    if (!r || r.status !== from) return false;
    this.runs.set(id, { ...r, ...patch });
    return true;
  }
  async getCounter(name: string) {
    return this.counters.get(name) ?? 0;
  }
  async setCounter(name: string, value: number) {
    this.counters.set(name, value);
  }
  async getInstagramToken() {
    return this.token;
  }
  async saveInstagramToken(token: InstagramToken) {
    this.token = token;
  }
  readonly loginTokens = new Map<string, LoginToken & { usedAt?: string }>();
  async saveLoginToken(token: LoginToken) {
    this.loginTokens.set(token.tokenHash, { ...token });
  }
  async consumeLoginToken(tokenHash: string, now: string) {
    const t = this.loginTokens.get(tokenHash);
    if (!t || t.usedAt || t.expiresAt <= now) return undefined;
    t.usedAt = now;
    return t.email;
  }
  async countLoginTokens(email: string, since: string) {
    return [...this.loginTokens.values()].filter((t) => t.email === email && t.createdAt >= since).length;
  }
}

export class MemoryImageStorage implements ImageStorage {
  readonly files = new Map<string, { bytes: Uint8Array; contentType: string }>();
  constructor(private readonly baseUrl = "https://example.invalid/images/") {}
  async put(key: string, bytes: Uint8Array, contentType: string) {
    this.files.set(key, { bytes, contentType });
    return new URL(key, this.baseUrl).toString();
  }
}

/** Schreibt Benachrichtigungen auf die Konsole (lokale Läufe) und merkt sie sich (Tests). */
export class ConsoleNotifier implements Notifier {
  readonly sent: { type: "preview" | "published" | "error"; text: string }[] = [];
  constructor(private readonly log: (s: string) => void = console.log) {}
  async preview(run: Run, approveUrl: string) {
    const text = [
      `Vorschau ${POST_KIND_LABEL[run.kind]} ${run.weekend}: ${run.imageUrls.length} Bilder`,
      ...run.imageUrls.map((u) => `  ${u}`),
      ...run.warnings.map((w) => `  Warnung: ${w}`),
      ...run.dropped.map((d) => `  Weggelassen: ${d}`),
      "",
      run.caption,
      "",
      `Veröffentlichen: ${approveUrl}`,
    ].join("\n");
    this.sent.push({ type: "preview", text });
    this.log(text);
  }
  async published(run: Run) {
    const text = `Veröffentlicht: Wochenende ${run.weekend}, Media ${run.mediaId}`;
    this.sent.push({ type: "published", text });
    this.log(text);
  }
  async error(message: string, details?: unknown) {
    const text = details === undefined ? message : `${message}\n${details instanceof Error ? details.stack : JSON.stringify(details)}`;
    this.sent.push({ type: "error", text });
    this.log(text);
  }
}
