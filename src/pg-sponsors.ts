import { neon } from "@neondatabase/serverless";
import { SPONSOR_LIST_MAX_ACTIVE, type SponsorList } from "./config.js";
import { newSponsorId, seedSponsors, type NewSponsor, type SponsorEntry, type SponsorRecord, type SponsorRepo } from "./sponsor-repo.js";

/**
 * Sponsoren in Neon Postgres. Logos als bytea (wenige, kleine PNGs), übertragen als Base64.
 * Leere Tabelle → Startdaten aus config.ts/assets werden übernommen (einmalig).
 * Jede Änderung ist eine einzelne SQL-Anweisung, damit die Regeln (Höchstzahl aktiver Sponsoren) atomar gelten.
 */
const SCHEMA = [
  `create table if not exists sponsors (
     id text primary key,
     name text not null,
     logo bytea not null,
     width integer not null,
     height integer not null,
     updated_at timestamptz not null default now()
   )`,
  `create table if not exists sponsor_entries (
     list text not null check (list in ('main', 'team')),
     sponsor_id text not null references sponsors (id) on delete cascade,
     position integer not null,
     active boolean not null default true,
     primary key (list, sponsor_id)
   )`,
];

type Row = Record<string, unknown>;

const toRecord = (r: Row): SponsorRecord => ({
  id: String(r["id"]),
  name: String(r["name"]),
  logoPng: new Uint8Array(Buffer.from(String(r["logo"]), "base64")),
  width: Number(r["width"]),
  height: Number(r["height"]),
  updatedAt: (r["updated_at"] instanceof Date ? r["updated_at"] : new Date(String(r["updated_at"]))).toISOString(),
});

const toEntry = (r: Row): SponsorEntry => ({
  list: r["list"] as SponsorList,
  sponsorId: String(r["sponsor_id"]),
  position: Number(r["position"]),
  active: Boolean(r["active"]),
});

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

export class PgSponsorRepo implements SponsorRepo {
  private readonly sql;
  private ready: Promise<void> | undefined;

  constructor(databaseUrl: string) {
    this.sql = neon(databaseUrl);
  }

  private async q(text: string, params: unknown[] = []): Promise<Row[]> {
    this.ready ??= this.init().catch((e) => {
      this.ready = undefined;
      throw e;
    });
    await this.ready;
    return (await this.sql.query(text, params)) as Row[];
  }

  private async init() {
    for (const stmt of SCHEMA) await this.sql.query(stmt);
    const [row] = (await this.sql.query(`select count(*)::int as n from sponsors`)) as Row[];
    if (Number(row?.["n"]) > 0) return;
    const seed = seedSponsors();
    await this.sql.transaction([
      ...seed.sponsors.map((s) =>
        this.sql.query(
          `insert into sponsors (id, name, logo, width, height) values ($1, $2, decode($3, 'base64'), $4, $5) on conflict (id) do nothing`,
          [s.id, s.name, b64(s.logoPng), s.width, s.height],
        ),
      ),
      ...seed.entries.map((e) =>
        this.sql.query(
          `insert into sponsor_entries (list, sponsor_id, position, active) values ($1, $2, $3, $4) on conflict do nothing`,
          [e.list, e.sponsorId, e.position, e.active],
        ),
      ),
    ]);
  }

  async all() {
    const rows = await this.q(`select id, name, encode(logo, 'base64') as logo, width, height, updated_at from sponsors`);
    return rows.map(toRecord).sort((a, b) => a.name.localeCompare(b.name, "de"));
  }

  async get(id: string) {
    const rows = await this.q(`select id, name, encode(logo, 'base64') as logo, width, height, updated_at from sponsors where id = $1`, [id]);
    return rows[0] ? toRecord(rows[0]) : undefined;
  }

  async entries(list: SponsorList) {
    const rows = await this.q(`select * from sponsor_entries where list = $1 order by position, sponsor_id`, [list]);
    return rows.map(toEntry);
  }

  async create(s: NewSponsor) {
    const id = newSponsorId();
    await this.q(`insert into sponsors (id, name, logo, width, height) values ($1, $2, decode($3, 'base64'), $4, $5)`, [
      id, s.name, b64(s.logoPng), s.width, s.height,
    ]);
    return id;
  }

  async update(id: string, patch: Partial<NewSponsor>) {
    const rows = await this.q(
      `update sponsors set
         name = coalesce($2, name),
         logo = coalesce(decode($3, 'base64'), logo),
         width = coalesce($4, width),
         height = coalesce($5, height),
         updated_at = now()
       where id = $1 returning id`,
      [id, patch.name ?? null, patch.logoPng ? b64(patch.logoPng) : null, patch.width ?? null, patch.height ?? null],
    );
    return rows.length === 1;
  }

  async delete(id: string) {
    return (await this.q(`delete from sponsors where id = $1 returning id`, [id])).length === 1;
  }

  async addToList(id: string, list: SponsorList) {
    const rows = await this.q(
      `insert into sponsor_entries (list, sponsor_id, position, active)
       select $1, $2, coalesce(max(position), 0) + 1, ($3::int is null or count(*) filter (where active) < $3::int)
       from sponsor_entries where list = $1
       on conflict do nothing
       returning *`,
      [list, id, SPONSOR_LIST_MAX_ACTIVE[list] ?? null],
    );
    return rows[0] ? toEntry(rows[0]) : undefined;
  }

  async removeFromList(id: string, list: SponsorList) {
    return (await this.q(`delete from sponsor_entries where list = $1 and sponsor_id = $2 returning sponsor_id`, [list, id])).length === 1;
  }

  async setActive(id: string, list: SponsorList, active: boolean) {
    const rows = await this.q(
      `update sponsor_entries set active = $3
       where list = $1 and sponsor_id = $2
         and (not $3 or active or $4::int is null
              or (select count(*) from sponsor_entries where list = $1 and active) < $4::int)
       returning sponsor_id`,
      [list, id, active, SPONSOR_LIST_MAX_ACTIVE[list] ?? null],
    );
    return rows.length === 1;
  }

  async move(id: string, list: SponsorList, direction: -1 | 1) {
    // Positionen mit dem Nachbarn tauschen (eine Anweisung)
    const [cmp, order] = direction < 0 ? ["<", "desc"] : [">", "asc"];
    const rows = await this.q(
      `with cur as (select position from sponsor_entries where list = $1 and sponsor_id = $2),
            nb as (select sponsor_id, position from sponsor_entries
                   where list = $1 and position ${cmp} (select position from cur)
                   order by position ${order} limit 1)
       update sponsor_entries e
         set position = case when e.sponsor_id = $2 then (select position from nb) else (select position from cur) end
       where e.list = $1 and e.sponsor_id in ($2, (select sponsor_id from nb)) and exists (select 1 from nb)
       returning e.sponsor_id`,
      [list, id],
    );
    return rows.length === 2;
  }
}
