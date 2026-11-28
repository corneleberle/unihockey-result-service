/**
 * Prüft die Instagram-Konfiguration aus .env, nur lesend (es wird nichts veröffentlicht):
 * Erreicht das Token das Instagram-Konto INSTAGRAM_USER_ID, welcher Benutzername, welche API-Version?
 * npm run instagram-check
 */
import { loadDotEnv } from "../src/env.js";
import { FACEBOOK_GRAPH_BASE, INSTAGRAM_API_VERSION } from "../src/instagram.js";

loadDotEnv();
const id = process.env["INSTAGRAM_USER_ID"];
const token = process.env["INSTAGRAM_ACCESS_TOKEN"];
const version = process.env["INSTAGRAM_API_VERSION"] || INSTAGRAM_API_VERSION;
const base = process.env["INSTAGRAM_GRAPH_BASE"] || FACEBOOK_GRAPH_BASE;
if (!token) throw new Error("INSTAGRAM_ACCESS_TOKEN fehlt in .env");

async function get(path: string, fields: string) {
  const qs = new URLSearchParams({ fields, access_token: token! });
  const res = await fetch(`${base}/${version}${path}?${qs}`);
  const body = (await res.json()) as Record<string, unknown>;
  return { status: res.status, apiVersion: res.headers.get("facebook-api-version"), body };
}

const redact = (v: unknown) => JSON.stringify(v).replaceAll(token, "***");

// Wem gehört das Token? (System-User bzw. Seite)
const me = await get("/me", "id,name");
console.log(`Token gehört: ${redact(me.body)} (HTTP ${me.status})`);
console.log(`API-Version laut Antwort: ${me.apiVersion ?? "?"} (angefragt ${version})`);

/** Instagram-Konten, die das Token sieht: über Facebook-Seiten und über das Business-Portfolio. */
async function findAccounts(): Promise<{ id: string; username?: string; via: string }[]> {
  const found: { id: string; username?: string; via: string }[] = [];
  const pages = await get("/me/accounts", "name,instagram_business_account{id,username}");
  for (const p of (pages.body["data"] as Record<string, any>[] | undefined) ?? []) {
    const ig = p["instagram_business_account"];
    if (ig) found.push({ id: ig.id, username: ig.username, via: `Seite ${p["name"]}` });
  }
  if (pages.status !== 200) console.log(`/me/accounts: ${redact(pages.body)}`);
  const businesses = await get("/me/businesses", "id,name");
  for (const b of (businesses.body["data"] as Record<string, any>[] | undefined) ?? []) {
    for (const edge of ["owned_instagram_accounts", "instagram_accounts"]) {
      const r = await get(`/${b["id"]}/${edge}`, "id,username");
      for (const ig of (r.body["data"] as Record<string, any>[] | undefined) ?? []) {
        if (!found.some((f) => f.id === ig.id)) found.push({ id: ig.id, username: ig.username, via: `Portfolio ${b["name"]} (${edge})` });
      }
    }
  }
  if (businesses.status !== 200) console.log(`/me/businesses: ${redact(businesses.body)}`);
  return found;
}

if (!id || !/^\d+$/.test(id)) {
  if (id) console.log(`INSTAGRAM_USER_ID ist „${id}“, erwartet wird die numerische Konto-ID.`);
  const accounts = await findAccounts();
  if (accounts.length === 0) console.log("Keine Instagram-Konten über dieses Token gefunden.");
  for (const a of accounts) console.log(`Gefunden: @${a.username ?? "?"} → INSTAGRAM_USER_ID=${a.id}  (über ${a.via})`);
} else {
  const ig = await get(`/${id}`, "id,username,name,followers_count,media_count");
  if (ig.status === 200) {
    console.log(`Instagram-Konto: @${ig.body["username"]} (${ig.body["name"] ?? ""}), ${ig.body["media_count"]} Beiträge, ${ig.body["followers_count"]} Follower`);
    const limit = await get(`/${id}/content_publishing_limit`, "quota_usage,config");
    console.log(`Publishing-Limit: ${limit.status === 200 ? redact(limit.body) : `nicht lesbar (${redact(limit.body)})`}`);
  } else {
    console.log(`Instagram-Konto ${id} nicht erreichbar: ${redact(ig.body)}`);
  }
}
