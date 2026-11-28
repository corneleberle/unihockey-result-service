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
console.log(`Token gehört: ${me.status === 200 ? `${me.body["name"]} (${me.body["id"]})` : redact(me.body)}`);
console.log(`API-Version laut Antwort: ${me.apiVersion ?? "?"} (angefragt ${version})`);

if (!id) {
  // Hilfe: verknüpfte Instagram-Konten über die Facebook-Seiten suchen
  const pages = await get("/me/accounts", "name,instagram_business_account{id,username}");
  console.log(`INSTAGRAM_USER_ID fehlt. Gefundene Seiten/Konten: ${redact(pages.body)}`);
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
