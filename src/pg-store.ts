import { neon } from "@neondatabase/serverless";
import type { InstagramToken, LoginToken, PostKind, Run, RunStatus, Store } from "./ports.js";

/**
 * Store in Neon Postgres (HTTP-Treiber, eine Abfrage pro Request – passt zur Function).
 * Das Schema wird beim ersten Zugriff angelegt (CREATE … IF NOT EXISTS), kein Migrationstool nötig.
 */
const SCHEMA = [
  `create table if not exists runs (
     id text primary key,
     weekend text not null,
     game_ids integer[] not null,
     image_urls text[] not null,
     caption text not null,
     warnings text[] not null default '{}',
     dropped text[] not null default '{}',
     status text not null check (status in ('pending', 'publishing', 'published', 'failed', 'rejected')),
     approval_token text not null,
     created_at timestamptz not null,
     published_at timestamptz,
     media_id text,
     error text
   )`,
  `create index if not exists runs_weekend_idx on runs (weekend)`,
  // seit 28.11.2026: Beitragsart und Sponsor (bestehende Runs waren ausführliche Karussells)
  `alter table runs add column if not exists kind text not null default 'detailed'`,
  `alter table runs add column if not exists sponsor_index integer`,
  `create table if not exists counters (name text primary key, value integer not null)`,
  `create table if not exists posted_games (
     game_id integer primary key,
     run_id text not null references runs (id),
     media_id text not null,
     posted_at timestamptz not null default now()
   )`,
  `create table if not exists instagram_token (
     id integer primary key default 1 check (id = 1),
     access_token text not null,
     expires_at timestamptz not null,
     updated_at timestamptz not null default now()
   )`,
  // seit 04.12.2026: Login-Links für /admin (nur Hash gespeichert, einmal einlösbar)
  `create table if not exists login_tokens (
     token_hash text primary key,
     email text not null,
     created_at timestamptz not null,
     expires_at timestamptz not null,
     used_at timestamptz
   )`,
];

type Row = Record<string, unknown>;
const iso = (v: unknown): string | undefined =>
  v === null || v === undefined ? undefined : v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString();

function toRun(r: Row): Run {
  const run: Run = {
    id: String(r["id"]),
    kind: r["kind"] as Run["kind"],
    weekend: String(r["weekend"]),
    gameIds: (r["game_ids"] as number[]).map(Number),
    imageUrls: r["image_urls"] as string[],
    caption: String(r["caption"]),
    warnings: r["warnings"] as string[],
    dropped: r["dropped"] as string[],
    status: r["status"] as RunStatus,
    approvalToken: String(r["approval_token"]),
    createdAt: iso(r["created_at"])!,
  };
  const publishedAt = iso(r["published_at"]);
  if (publishedAt) run.publishedAt = publishedAt;
  if (r["media_id"]) run.mediaId = String(r["media_id"]);
  if (r["error"]) run.error = String(r["error"]);
  if (r["sponsor_index"] !== null && r["sponsor_index"] !== undefined) run.sponsorIndex = Number(r["sponsor_index"]);
  return run;
}

export class PgStore implements Store {
  private readonly sql;
  private schema: Promise<void> | undefined;

  constructor(databaseUrl: string) {
    this.sql = neon(databaseUrl);
  }

  private async q(text: string, params: unknown[] = []): Promise<Row[]> {
    this.schema ??= (async () => {
      for (const stmt of SCHEMA) await this.sql.query(stmt);
    })();
    await this.schema;
    return (await this.sql.query(text, params)) as Row[];
  }

  async postedGameIds(ids: number[]) {
    if (ids.length === 0) return new Set<number>();
    const rows = await this.q(`select game_id from posted_games where game_id = any($1::int[])`, [ids]);
    return new Set(rows.map((r) => Number(r["game_id"])));
  }

  async markPosted(gameIds: number[], runId: string, mediaId: string) {
    if (gameIds.length === 0) return;
    await this.q(
      `insert into posted_games (game_id, run_id, media_id)
       select unnest($1::int[]), $2, $3
       on conflict (game_id) do nothing`,
      [gameIds, runId, mediaId],
    );
  }

  async activeRunForWeekend(weekend: string, kind: PostKind) {
    const rows = await this.q(
      `select * from runs where weekend = $1 and kind = $2 and status not in ('rejected', 'failed') order by created_at desc limit 1`,
      [weekend, kind],
    );
    return rows[0] ? toRun(rows[0]) : undefined;
  }

  async saveRun(run: Run) {
    await this.q(
      `insert into runs (id, weekend, game_ids, image_urls, caption, warnings, dropped, status, approval_token,
                         created_at, published_at, media_id, error, kind, sponsor_index)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       on conflict (id) do update set
         kind = excluded.kind, sponsor_index = excluded.sponsor_index,
         weekend = excluded.weekend, game_ids = excluded.game_ids, image_urls = excluded.image_urls,
         caption = excluded.caption, warnings = excluded.warnings, dropped = excluded.dropped,
         status = excluded.status, approval_token = excluded.approval_token, created_at = excluded.created_at,
         published_at = excluded.published_at, media_id = excluded.media_id, error = excluded.error`,
      [
        run.id, run.weekend, run.gameIds, run.imageUrls, run.caption, run.warnings, run.dropped, run.status,
        run.approvalToken, run.createdAt, run.publishedAt ?? null, run.mediaId ?? null, run.error ?? null,
        run.kind, run.sponsorIndex ?? null,
      ],
    );
  }

  async getRun(id: string) {
    const rows = await this.q(`select * from runs where id = $1`, [id]);
    return rows[0] ? toRun(rows[0]) : undefined;
  }

  /** Atomar: ändert nur, wenn der Status noch `from` ist (Doppelklick-Schutz). */
  async transitionRun(id: string, from: RunStatus, patch: Partial<Run> & { status: RunStatus }) {
    const rows = await this.q(
      `update runs set
         status = $3,
         published_at = coalesce($4, published_at),
         media_id = coalesce($5, media_id),
         error = coalesce($6, error)
       where id = $1 and status = $2
       returning id`,
      [id, from, patch.status, patch.publishedAt ?? null, patch.mediaId ?? null, patch.error ?? null],
    );
    return rows.length === 1;
  }

  async getCounter(name: string) {
    const rows = await this.q(`select value from counters where name = $1`, [name]);
    return rows[0] ? Number(rows[0]["value"]) : 0;
  }

  async setCounter(name: string, value: number) {
    await this.q(
      `insert into counters (name, value) values ($1, $2) on conflict (name) do update set value = excluded.value`,
      [name, value],
    );
  }

  async getInstagramToken() {
    const rows = await this.q(`select access_token, expires_at from instagram_token where id = 1`);
    const r = rows[0];
    return r ? { accessToken: String(r["access_token"]), expiresAt: iso(r["expires_at"])! } : undefined;
  }

  async saveInstagramToken(token: InstagramToken) {
    await this.q(
      `insert into instagram_token (id, access_token, expires_at, updated_at) values (1, $1, $2, now())
       on conflict (id) do update set access_token = excluded.access_token, expires_at = excluded.expires_at, updated_at = now()`,
      [token.accessToken, token.expiresAt],
    );
  }

  async saveLoginToken(t: LoginToken) {
    // Alte Tokens bei der Gelegenheit aufräumen
    await this.q(`delete from login_tokens where expires_at < now() - interval '7 days'`);
    await this.q(`insert into login_tokens (token_hash, email, created_at, expires_at) values ($1, $2, $3, $4)`, [
      t.tokenHash, t.email, t.createdAt, t.expiresAt,
    ]);
  }

  async consumeLoginToken(tokenHash: string, now: string) {
    const rows = await this.q(
      `update login_tokens set used_at = $2 where token_hash = $1 and used_at is null and expires_at > $2 returning email`,
      [tokenHash, now],
    );
    return rows[0] ? String(rows[0]["email"]) : undefined;
  }

  async countLoginTokens(email: string, since: string) {
    const rows = await this.q(`select count(*)::int as n from login_tokens where email = $1 and created_at >= $2`, [email, since]);
    return Number(rows[0]?.["n"] ?? 0);
  }
}
