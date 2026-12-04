# Resultatservice – UHC Flying Penguins Niederwil

Privates Projekt (kein Bezug zu ineexa). Jeden Sonntagabend werden die Wochenend-Resultate des
UHC Flying Penguins Niederwil von Swiss Unihockey abgerufen, als Instagram-Karussell gerendert
und auf dem Vereinskonto veröffentlicht.

## Aktueller Modus: einfach (Entscheid 28.11.2026)

`POST_MODE = "simple"` in `src/config.ts`. Die ausführlichen Slides (Final Score, Tore, Tabelle, Junioren, 1:1)
sind **deaktiviert, nicht gelöscht** (`"detailed"` schaltet sie wieder ein, Code und Tests bleiben gepflegt).

| Zeit (Europe/Zurich) | Beitrag | Inhalt |
|---|---|---|
| Samstag 08:00 | **Weekend-Vorschau als Story** (9:16, ohne Caption, 24 h sichtbar) | alle Spiele Sa+So (ohne abgesagte): Team · Halle, Ort / VS bzw. @ / Tag + Zeit · Gegner; Vereinslogo oben links, **alle Sponsoren** im Band unten |
| Sonntag 20:00 | **Resultate** | alle Spiele mit Schlussresultat: Team · Resultat aus Penguins-Sicht · Gegner; Vereinslogo oben links, **ein** Sponsor (Rotation) unten |

- **Vorschau = Story** (Entscheid 28.11.2026): nur Story, kein Feed-Beitrag; 1080×1920, Inhalt in der sicheren Zone
  (oben/unten je 250 px frei für Instagram-Bedienelemente; Ausnahme: Vereinslogo ganz oben und Sponsorenband ganz unten,
  bewusst am Rand, auch wenn Instagram sie teilweise überdeckt – Entscheid 04.12.2026). Titel, Datum und Spiele bilden
  einen Block, der zwischen Logo und Sponsorenband vertikal eingemittet ist und dabei in der sicheren Zone bleibt
  (bei vielen Spielen werden die Zeilen enger); `publishStory` (`media_type=STORIES`), keine Caption.
  Bleibt bei Samstag 08:00, auch wenn die Story vor den Sonntagsspielen abläuft (bewusst so entschieden).
- Resultate: Feed-Beitrag **4:5 (1080×1350)**. **Je eine Slide** für Vorschau und Resultate (Entscheid 28.11.2026). Ab 7 Spielen
  kompaktes Layout (einzeiliger Titel, kleinere Fusszeile, Ort/Zeit/VS zweizeilig). Getestet bis 11 Spiele
  (Saison-Maximum 26./27.9.); erst ab 13 Spielen entsteht als Notlösung eine zweite Slide.
- Gestaltung in Penguins-CI (Rot, Textur, Anthrazit, Bebas Neue), **ohne** rot-weisse Diagonalstreifen links
  (Entscheid 04.12.2026, `Frame stripes={false}`; die Detailed-Slides behalten sie). Vereinslogo bündig am oberen
  Bildrand, ohne weisse Kachel, als vorab verkleinerte Kopie `assets/logos/penguins-small.png` (132×100,
  `npm run scale-logo -- <quelle> <ziel> <b> <h>`; resvg verkleinert grosse Bilder treppig); Sponsorenband volle Breite ganz unten. Aufbau „eine Zeile pro Spiel“,
  aber bewusst **ohne Rundungen**: Zeilen als Parallelogramme mit schrägen Kanten, weisses Mittelstück
  (nicht wie das Design von UHCevi Gossau, das als Inspiration diente).
- **Sponsoren** werden über die **Admin-Oberfläche `/admin`** gepflegt (Entscheid 04.12.2026), gespeichert in Postgres
  (`sponsors` mit Logo als `bytea`, `sponsor_entries` = Listenzugehörigkeit mit Reihenfolge und aktiv/inaktiv).
  Code: `src/admin.ts`, `src/sponsor-repo.ts` (Schnittstelle + In-Memory), `src/pg-sponsors.ts`, `src/logo.ts`.
  - **Zwei Listen**, ein Sponsor kann in beiden stehen: `main` = Haupt-, Textil- und Vereinssponsoren → gemeinsam im Band
    der **Weekend-Vorschau**, **höchstens 4 aktiv** (mehr passt nicht ins Band; ein fünfter wird inaktiv aufgenommen und
    lässt sich erst aktivieren, wenn ein anderer deaktiviert ist). `team` = Teamsponsoren → **Resultat-Slide**, pro
    veröffentlichtem Beitrag der nächste aktive (Rotation), unbegrenzt. Teamsponsoren sind vorerst keinem Team zugeordnet.
  - Rotation: Zähler `sponsor` in `counters` modulo Anzahl aktiver Teamsponsoren, rückt erst nach dem Publish weiter.
    Kein aktiver Teamsponsor → Resultat-Slide ohne Sponsorband + Warnung in der Freigabe; keine aktiven `main` → Story ohne Band.
  - Upload: PNG/JPEG bis 5 MB, Rand (weiss/transparent) wird automatisch weggeschnitten (`prepareLogo`, resvg-wasm),
    Schwelle unter „Erweitert“. Sonderfälle (z. B. Fobus-Visitenkarte im Hochformat) vorher von Hand zuschneiden.
  - **Startdaten**: `SPONSORS`, `PREVIEW_SPONSORS`, `RESULTS_SPONSOR_ROTATION` in `src/config.ts` + `assets/sponsors/`
    werden übernommen, wenn die Tabelle `sponsors` leer ist (einmalig), und dienen lokalen Vorschauen/Tests.
    `npm run import-logo` erzeugt Startdaten-Logos mit derselben Aufbereitung.
  - **Login per Mail-Link** (Entscheid 04.12.2026): Adresse aus `ADMIN_EMAILS` (sonst `MAIL_TO`) → Link per Resend,
    15 min gültig, einmal einlösbar (nur Hash in `login_tokens`), max. 5 Links pro Stunde und Adresse. Der Link zeigt nur
    einen Button, angemeldet wird per POST (Mail-Scanner). Session: signiertes Cookie (HttpOnly, Secure, SameSite=Lax,
    Pfad `/admin`, 30 Tage), Schlüssel `SESSION_SECRET` oder aus `ADMIN_TOKEN` abgeleitet; POSTs mit fremdem `Origin` → 403.
    Neon Auth (Better Auth) bewusst nicht verwendet: für 1–3 Admins zu viel Aufbau.
  - Lokal: `npm run local` → http://localhost:8787/admin (Login-Link auf der Konsole, Daten nur im Speicher).
- Resultat-Zeile: eigene Zahl rechtsbündig, „VS“ in fester Spalte, Gegnerzahl linksbündig → „VS“ exakt untereinander.
- Freigabe per Mail für **beide** Beiträge. Idempotenz pro Wochenende **und Beitragsart** (`runs.kind`).
  Nur Resultate markieren Spiele als gepostet; die Vorschau „verbraucht“ keine Spiele.
- Code: `src/weekend-posts.ts` (Daten, View-Modelle, Captions), `src/templates/WeekendPosts.tsx`, `src/sponsors.ts`.
  Vorschau lokal: `npm run preview -- --simple [yyyy-MM-dd]`.

## Ziel und Ablauf (ursprünglich, Modus „detailed“)

1. Sonntagabend (Europe/Zurich) startet der Job.
2. Alle Spiele des Clubs der aktuellen Saison laden und auf das vergangene Wochenende (Sa/So) filtern,
   nur Spiele mit Schlussresultat.
3. Pro Spiel: Resultat, Teams, Liga, Datum, Halle, Logos, Torschützen (falls vorhanden) und Tabelle der Gruppe laden.
4. Slides rendern (JPEG), in Object Storage ablegen, öffentliche URLs erzeugen.
5. Instagram-Karussell erstellen und veröffentlichen.
6. Gepostete Spiel-IDs in Postgres speichern (Idempotenz). Keine Spiele am Wochenende → sauber beenden, nichts posten.

## Tech-Stack

| Schicht | Wahl |
|---|---|
| Sprache/Runtime | TypeScript auf Node.js (von Neon Functions vorgegeben) |
| Hosting | Neon: Functions + Schedule-Trigger + Postgres + Object Storage |
| Handler | Hono |
| DB-Zugriff | `@neondatabase/serverless`, optional Drizzle ORM |
| Validierung | Zod (API-Antworten von Swiss Unihockey) |
| Datum/Zeitzone | Luxon oder `date-fns-tz`, immer Europe/Zurich |
| Rendering | Satori (JSX → SVG) → `@resvg/resvg-wasm` (→ PNG) → `@jsquash/jpeg` (→ JPEG) |
| Instagram | Direkte `fetch`-Calls auf `graph.instagram.com` (kein SDK) |
| Tests | Vitest mit JSON-Fixtures |

Bewusst **nicht** verwenden: Playwright/Headless-Chromium und `sharp` (native Binaries, unsicher in der Neon-Runtime).

## Geplante Struktur

```
src/
  config.ts           # Club-ID, Teams mit Kategorie (herren/junioren) und Reihenfolge
  dates.ts            # Datum parsen (inkl. „heute“/„gestern“), Saison bestimmen
  swissunihockey.ts   # API-Abruf + Mapping auf eigene Typen (Zod)
  weekend.ts          # Wochenend-Filter in Europe/Zurich, Publikationsstunde
  slides.ts           # View-Modelle der Slides (Penguins-Sicht, Kurznamen, Datum)
  carousel.ts         # Reihenfolge + 10-Bilder-Limit mit Weglass-Priorität
  collect.ts          # Daten eines Wochenendes laden → geplantes Karussell
  assets.ts           # Statische Assets als Data-URI
  templates/          # JSX-Slides für Satori (FinalScore, Goals, Table, Juniors)
  render.ts           # Satori → resvg → JPEG
  caption.ts          # Bildunterschrift aus den Slides (Resultate pro Team, Hashtags)
  ports.ts            # Interfaces Store/ImageStorage/Notifier + In-Memory-Varianten (Postgres etc. in Phase 5)
  instagram.ts        # Container, Karussell, Publish, Token-Refresh
  job.ts              # Orchestrierung, Idempotenz, Freigabe (runScheduled, publishRun, rejectRun)
  app.ts              # Hono: Freigabe-Seite (GET) und Veröffentlichen/Verwerfen (POST)
assets/               # Schriften, generierte Texturen, Vereinslogo, Sponsorenlogos (optimierte Kopien)
docs/logo, docs/sponsor # Originaldateien der Logos
fixtures/             # Echte API-Antworten als JSON für Tests und Preview
docs/reference/       # Referenzbild des bestehenden Instagram-Posts
out/                  # Lokale Preview-Renderings (in .gitignore)
neon.ts               # Neon-Konfiguration inkl. Schedule-Trigger
```

Scripts: `npm test`, `npm run typecheck`, `npm run weekend [-- yyyy-MM-dd]` (Spiele eines Wochenendes live aus der API).
`npm run preview` (Beispiel-Slides aus Fixtures nach `out/`), `npm run preview -- --live [yyyy-MM-dd]`
(ganzes Karussell eines Wochenendes aus der Live-API), Option `--png` zum schnellen Iterieren.
`npm run textures` erzeugt die Grunge-Texturen neu (deterministisch, fester Seed).
`npm run local [-- yyyy-MM-dd]`: ganzer Job lokal mit Freigabe-Seite auf http://localhost:8787, Instagram nur simuliert (Dry-Run).

Hinweis: npm 10.9 bricht bei `npm i vitest` mit „Cannot read properties of null (reading 'edgesOut')“ ab →
Pakete mit `npx npm@11 i …` installieren.

## Datenquelle: Swiss Unihockey API

Stand Phase 1 (28.11.2026), live geprüft:

- **Host: `https://wc.swissunihockey.ch`** – ohne Key, Pfade **ohne** `/api/`-Präfix, nur freigegebene Endpunkte
  (sonst `403 {"error":"Endpoint nicht erlaubt"}`). Gedacht für Website-Plugins; Swiss Unihockey kann die Freigabeliste
  jederzeit ändern → Fehler klar loggen und Job abbrechen, nie mit halben Daten posten.
- `api-v2.swissunihockey.ch` verlangt inzwischen Auth (`401 Authorization::AuthRequired`). Offizieller Weg laut
  `https://office.swissunihockey.ch/api/legacy/doc`: Partner-`api_key` + `secret` → `auth_token`.
  Entscheid (28.11.2026): **Kein Partner-Key vorhanden, wir arbeiten nur mit `wc`.** Code nicht auf `api-v2` auslegen.
- **Club-ID 35311** („UHC F.P. Niederwil“, Titel „Flying Penguins“), **Saison 2026** = 2026/27.
- Teams 2026/27 (`team_id`): Herren KF 1. Liga 429450, Herren KF 4. Liga II 2127, Junioren A 427742, B 428826,
  C 427635, D 432151, E 430461, Juniorinnen B 432389. Alle Teams spielen Kleinfeld (KF).

Endpunkte (`wc`):

| Endpunkt | Inhalt | Status |
|---|---|---|
| `/clubs`, `/seasons` | Dropdowns | ✅ |
| `/teams?mode=by_club&club_id=35311&season=2026` | Teams des Clubs | ✅ |
| `/games?mode=club&club_id=35311&season=2026&page=N` | Spielliste, 10 pro Seite; ohne `page` kommt die „aktuelle“ Seite, alle Seiten über `slider.next` laden | ✅ |
| `/games?mode=team&team_id=…&season=…` | Spiele eines Teams | ✅ |
| `/games/:id` | Detail: Logos, Teamnamen + `team_id`, Resultat inkl. Drittel, Datum, Zeit, Halle, SR | ✅ |
| `/games/:id/summary` | Matchtelegramm inkl. **Torschützen als Fliesstext** | ✅ |
| `/rankings?season=2026&team_id=…` | Tabelle der Gruppe des Teams (Liga/Gruppe nicht nötig) | ✅ |
| `/game_events/:id`, `/calendars` | – | ❌ 403 |

Eigenheiten (beim Mapping mit Zod beachten):
- Antworten sind „table“-/„dropdown“-Objekte: `data.headers` + `data.regions[].rows[].cells[].text` (Array von Strings).
  `/games/:id` hat `headers[].key` (`home_logo`, `home_name`, `away_logo`, `away_name`, `result`, `date`, `time`, `location`, …).
- Spiel-ID in der Liste: `row.link.ids[0]`. Spalten: Datum/Zeit, Ort (Halle, Ort), Liga/Gruppe, Heim, Gast, Resultat.
- **Datum ist teils relativ** („heute“, vermutlich auch „gestern“/„morgen“) oder „Abgesagt“ → für das Datum immer
  `/games/:id` verwenden (dort absolut `dd.MM.yyyy`).
- Resultat: `["6:7"]`, mit Verlängerung `["10:9", "n.V."]`, offen `[""]`, abgesagt `["-:-"]`.
  Detail: `["6:7", "(1:3, 5:4, 0:0)"]` – bei KF erscheinen drei Abschnitte, auch wenn der dritte 0:0 ist.
- Summary-Tore: `"Tore: 20. G. Peterer (N. Signer) 1:3. 25. …"` → Minute, Schütze, optional Assist in Klammern, Zwischenstand.
  Unbekannte Schützen als `???`. Zweiter Textteil kann `"Strafen: …"` sein. Bei Junioren D oft leer (nur Resultat).
- Auch `/games/:id` liefert relative Daten („heute“), nicht nur die Liste → `parseApiDate` mit dem Abrufzeitpunkt.
  Laufende Spiele: Liste `[""]`, Detail `["0:0*", …]` (Stern) → nicht final.
- Anzahl Tore in der Summary = Summe des Resultats, wenn die Liste vollständig ist (taugt als Plausibilitätsprüfung).
- Tabelle: Spalten Rg., Logo, Team, Sp, SoW, S, U, N, T, TD, PQ, P. `row.highlight` ist immer `false` →
  Penguins-Zeile über `row.data.team.id` erkennen.
- Logos: PNG auf `swissunihockeysa.blob.core.windows.net/clublogos/…` (nicht mehr Cloudinary), ohne Auth abrufbar.
- Teamnamen: „UHC F.P. Niederwil“ bzw. „UHC F.P. Niederwil II“; Penguins-Seite über `team_id` bestimmen, nicht über den Namen.
- Mehrere Teams desselben Clubs spielen am gleichen Tag (Junioren-Turniere mit 2–3 Spielen pro Team) →
  das Limit von 10 Bildern pro Karussell wird schnell erreicht.

Fixtures (`fixtures/`): Teams, alle Spielseiten der Saison, Referenzspiel 1104022 (Bürglen–Niederwil 6:7, Detail + Summary),
1096189 (Cup, n.V.), 1106012 (4. Liga, Tore mit `???`), 1119181 (Junioren D, ohne Tore), Tabellen 429450 und 432151.

## Design

Referenz: `docs/reference/` (bestehender Post „FINAL SCORE“, Herren 1. Liga, 7–6 gegen Bürglen).

Bildsprache:
- Roter Hintergrund mit Grunge-Textur, weisse „distressed“ Condensed-Schrift
- Rot-weisse Diagonalstreifen am linken Rand
- Dunkler Balken (anthrazit) unten mit Liga-Bezeichnung
- Sponsoren-Band (Raiffeisenbank Regio Uzwil, Hilpertshauser) als statisches Asset
- Keine Fotos; an deren Stelle Daten (Logos, Spielinfos)

Farben (aus Referenz abgeschätzt, mit Vereins-CI abgleichen): Rot ca. `#C8392B`, Anthrazit ca. `#2B2523`, Weiss `#FFFFFF`.

Schrift: freie Alternative wie Bebas Neue oder Anton; Used-Look über PNG-Textur-Overlay
(Satori kann keine Filter/Blend-Modes). Falls der Verein die Originalschrift lizenziert hat, diese einbinden.

Umsetzung (Phase 3, 28.11.2026):
- **Format 1:1, 1080×1080** (Entscheid). JPEG Qualität 90, ca. 150–260 KB pro Slide, Rendering < 1 s.
- Schriften (OFL, in `assets/fonts/`): **Bebas Neue** für Titel/Zahlen, **Barlow Condensed** (500/600) für Namen und Kleintext.
- Used-Look: Sprenkel-Texturen in Hintergrundfarbe (`distress-red.png`, `distress-dark.png`) liegen über der weissen Schrift;
  `background-red.png` für die fleckigen Bereiche oben, `brush.png` als Unterstreichung. Alles generiert (`npm run textures`).
- Überschriften deutsch („TORE“, „TABELLE“, „JUNIOREN“), nur „FINAL SCORE“ wie in der Referenz englisch.
- Linke Spalte der Final-Score-Slide: Logos auf weissen Kacheln (dunkle Logos bleiben sichtbar), Sponsorenband leicht schräg,
  darunter Datum, Zeit, Halle, Ort. Gegnerlogos von der API, eigenes Logo aus `assets/logos/penguins.png`.
- Teamnamen immer vollständig wie von der API („UHC F.P. Niederwil“, „UHC Löwen Bürglen“), keine Kurznamen (Entscheid).
  Lange Namen werden auf zwei Zeilen umgebrochen bzw. verkleinert (`fitLines` in `components.tsx`, Bebas ≈ 0.36–0.38 em).
- Kleinfeld: leerer dritter Abschnitt („0:0“) wird bei den Drittelresultaten weggelassen, wenn der Rest das Resultat ergibt.
- Unbekannte Torschützen („???“) erscheinen als „–“. Keine Torschützen → keine Tore-Slide.
- Unvollständige Torliste (letzter Zwischenstand ≠ Resultat, z. B. Spiel 1104025: 16 von 18 Toren erfasst) →
  Tore-Slide weglassen + Warnung für die Freigabe (Entscheid). Drittelresultate, die nicht zum Resultat passen, ebenfalls weglassen.
  Penaltyschiessen: fehlendes Siegtor wird toleriert.
- Junioren-Slide (Entscheid 28.11.2026): eine Section pro Team mit dem Team als Titel (z. B. „JUNIOREN E“, dunkles Label),
  darunter die Spiele so, wie sie stattgefunden haben: „Heim VS Gast“ mit vollen Namen und Resultat Heim:Gast.
  Resultat-Kachel aus Penguins-Sicht: weiss = Sieg, dunkel = Niederlage, Rahmen = Unentschieden. Sponsorenband unten.
  Platzbudget 9 Einheiten pro Slide (Spiel = 1, Titel = 0.6); Sections werden nicht getrennt, solange sie auf eine
  Slide passen, sonst folgt eine weitere Junioren-Slide (Titel wird wiederholt).
- Tabelle zeigt den Stand beim Abruf (im Sonntagsjob = Stand nach dem Wochenende).

### Karussell-Struktur

1. **Final Score** (pro Spiel): rechts „FINAL SCORE“, Resultat, Teamnamen, Liga im dunklen Balken;
   links beide Teamlogos mit „VS“, Datum, Halle, Ort, Sponsoren-Band; optional Drittelresultate und „n.V.“/„n.P.“.
2. **Tore** (pro Spiel, nur wenn Events vorhanden): Minute, Zwischenstand, Torschütze, Assist;
   Penguins-Tore weiss, Gegentore abgeschwächt.
3. **Tabelle** (pro Gruppe): Rang, Team, Spiele, Punkte; Penguins-Zeile hervorgehoben.

4. **Junioren-Resultate** (gesammelt, 1–2 Slides): pro Team eine Section, darin die Spiele „Heim VS Gast“ mit Resultat;
   keine Torschützen, keine Tabellen. Passen die Spiele nicht auf eine Slide, auf zwei aufteilen.

Entscheid (28.11.2026): **Alle Teams werden gepostet, aber abgestuft.**
- **Herren** (KF 1. Liga, KF 4. Liga): volle Darstellung, also Final Score (+ Tore) pro Spiel und Tabelle pro Gruppe.
- **Junioren/Juniorinnen**: nur auf den gesammelten Junioren-Slides. Damit erscheinen nie Namen minderjähriger Spieler.
- Reihenfolge im Karussell (Entscheid 28.11.2026): pro Herrenteam die Spiele und **direkt danach die Tabelle dieses Teams**
  (Herren 1. Liga, dann Herren 4. Liga), Junioren-Slides am Schluss.
- Maximal 10 Bilder pro Karussell. Wird es mehr, in dieser Reihenfolge weglassen, bis es passt:
  Tore-Slides 4. Liga → Tabelle 4. Liga → Tore-Slides 1. Liga → Tabelle 1. Liga.
  Final-Score-Slides der Herren und die Junioren-Slides fallen nie weg.
- Die frühere Übersichtsslide „WEEKEND RESULTS“ entfällt; die Junioren-Slides übernehmen diese Rolle.

## Instagram

**Stand 28.11.2026: Login über Facebook/Business-Portfolio („Unified Login“) statt „Instagram API with Instagram Login“.**
- Host `graph.facebook.com/<version>/<IG_ID>/media` bzw. `/media_publish` (`FACEBOOK_GRAPH_BASE` in `src/instagram.ts`);
  Ablauf Container → Karussell → Status → Publish unverändert. `graph.instagram.com` funktioniert mit diesem Token nicht.
- Token: System-User-Token mit Ablauf „nie“ → `INSTAGRAM_ACCESS_TOKEN` nur in `.env`/Neon-Secrets, **kein Refresh**
  (`staticInstagramToken` im Job). Bei Verdacht im Business-Dashboard widerrufen. Der Postgres-Token-Weg mit
  Erneuerung bleibt im Code für die Instagram-Login-Variante.
- `INSTAGRAM_USER_ID` = Instagram-Business-Konto-ID (IG_ID). Prüfen ohne zu posten: `npm run instagram-check`.
- **Bestätigt 28.11.2026 (Lesetest mit Test-Konto-Token):** Token beginnt mit `EAA…` (Facebook-Token),
  `graph.facebook.com` antwortet, `graph.instagram.com` lehnt es ab („Cannot parse access token“). Meta meldet
  API-Version **v27.0** (Default in `instagram.ts`). Dem Token fehlt `business_management` → Konten lassen sich
  nicht auflisten, die numerische IG_ID muss von Hand gesetzt werden (nicht der Benutzername).
- **Erster echter Post 28.11.2026** auf `@uhcflyingpenguins_test` (Resultate 14./15.11., Media 18150509722579895):
  ganzer Ablauf Neon → Vorschau-Mail → Klick → Instagram → Erfolgsmail funktioniert. Danach Sponsor-Zähler auf 0
  zurückgesetzt und alte Test-Runs verworfen.
- 28.11.2026 ausserdem erfolgreich über Neon: Resultat-Beitrag 07./08.11. (Feed, Media 17929288734202413) und
  Weekend-Vorschau 14./15.11. als **Story** (Media 18105496163374184). Sponsor-Zähler danach wieder auf 0.
- **Live seit 04.12.2026: Neon-Secrets zeigen auf das Vereinskonto `@uhcflyingpenguins`** (Token und IG_ID in `.env`,
  geprüft mit `npm run instagram-check`). Ein Klick auf „Veröffentlichen“ postet dort. Freigabe per Mail bleibt Pflicht.
  Beim Wechsel: Test-Run der Vorschau 05./06.12. verworfen, Sponsor-Zähler auf 0 (Rotation beginnt mit Raiffeisen).
  Erster echter Lauf: Sa 05.12. 08:00 Vorschau, So 06.12. 20:00 Resultate.
  **Keine Test-Runs mehr über `/admin/run` für laufende Wochenenden** (blockiert den Trigger und postet live).
- Test-Konto: `@uhcflyingpenguins_test` (für Tests `.env` vorübergehend auf dessen Token/IG_ID umstellen und deployen).

Ursprünglicher Plan (zur Einordnung):

- Professionelles Konto (Business/Creator), „Instagram API with Instagram Login“
  mit `instagram_business_basic` und `instagram_business_content_publish`.
- Ablauf: pro Bild Container mit `is_carousel_item=true` → Container mit `media_type=CAROUSEL` und `children`
  → `/media_publish`. Status über `?fields=status_code` prüfen.
- Bilder: JPEG, einheitliches Seitenverhältnis (Karussell wird nach dem ersten Bild zugeschnitten).
- Bilder müssen beim Publizieren über eine öffentliche URL erreichbar sein.
- (Nur Instagram-Login-Variante:) Long-lived Token läuft nach 60 Tagen ab → in Postgres speichern, bei Bedarf erneuern.
- Instagram kennt keine Entwürfe: Fehler gehen direkt live.

Umsetzung (Schritt 1 von Phase 4/5, 28.11.2026):
- `runScheduled`: läuft nur zur Publikationsstunde (ausser `force`), max. ein aktiver Run pro Wochenende
  (abgelehnte/fehlgeschlagene zählen nicht), bereits gepostete Spiele werden übersprungen. API-Fehler → nichts posten, Fehlermeldung.
- Freigabe: Link führt auf eine **Seite** mit Bildern, Caption, Warnungen; veröffentlicht wird erst per **POST-Button**
  (Mail-/Slack-Link-Vorschauen und Virenscanner rufen GET-Links automatisch auf). Token im Link, timing-safe verglichen.
- `publishRun`: atomarer Statuswechsel pending → publishing (Doppelklick postet nur einmal); nach erfolgreichem Publish
  zuerst Run als published speichern, dann Spiele markieren. Instagram-Fehler → Run `failed` + Meldung, Wochenende wieder frei.
- Token: aus dem Store, Erneuerung wenn < 14 Tage gültig; abgelaufen/fehlend → Abbruch mit Meldung.
- 1 Bild → normaler Bild-Post, 2–10 → Karussell. API-Version `v23.0` in `instagram.ts`, vor dem ersten echten Test prüfen.
- **Freigabe-Vorschau per Mail** (Entscheid 28.11.2026), Versand über **Resend** (HTTP-API, `src/mail.ts`):
  Vorschau (Vorschaubilder, Warnungen, Caption, Button zur Freigabe-Seite), Erfolgs- und Fehlermails.
  Idempotency-Key pro Run gegen Doppelversand. Vorschau-Mail scheitert → Run `failed` (neuer Lauf möglich);
  Erfolgs-/Fehlermails scheitern → nur loggen, Ergebnis bleibt. Konfiguration: `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_TO` (`.env.example`).
- Caption: „Resultate vom Wochenende …“, pro Team ✅/❌/➖ + Resultat aus Penguins-Sicht + Gegner, Hashtags (`caption.ts`).

## Zeitsteuerung

- Neon Schedule-Trigger, Cron nur in UTC.
- Sommerzeit-Workaround: Sonntagabend stündlich triggern und im Code prüfen, ob es in Europe/Zurich 20 Uhr ist
  (oder bewusst eine Stunde Abweichung akzeptieren).

## Neon (Stand 28.11.2026)

- Projekt „Unihockey Resultat Service“ (`square-bonus-08057251`), Region **aws-eu-central-1 (Frankfurt)**, Postgres 18,
  Branch `production`. Verzeichnis per `neon link --project-id square-bonus-08057251` verknüpft (`.neon`, lokal, nicht im Repo). Free-Plan reicht.
- Functions, Object Storage und Trigger gibt es nur in aws-us-east-2, aws-us-east-1, aws-eu-central-1, aws-ap-southeast-1.
- CLI: npm-Paket `neon` (Dev-Dependency, `npx neon …`), Konfiguration `neon.ts` mit `@neon/config/v1`.
  `npx neon config plan` (Trockenlauf), `npx neon deploy --no-env-pull`.
- **Function `job`** (`functions/job.ts`): https://br-royal-leaf-bh1g53ec-job.compute.c-10.eu-central-1.aws.neon.tech/
  - **Eigene Domain** (Entscheid 04.12.2026): `resultatservice.flying-penguins.ch`, in `neon.ts` unter `customDomains`
    registriert. DNS bei Hostpoint: `CNAME resultatservice → fn-custom-domains.eu-central-1.aws.neon.tech`
    (Zertifikat stellt Neon via Let's Encrypt aus). Status: `npx neon functions domains list`.
    Die Neon-Adresse bleibt erreichbar; `/admin` nimmt Formulare von beiden an (`extraOrigins`).
    Links in Mails zeigen auf `BASE_URL` (in `.env`), sonst auf die Neon-Adresse. **Live seit 04.12.2026**: CNAME bei Hostpoint
    gesetzt, Zertifikat aktiv, `BASE_URL=https://resultatservice.flying-penguins.ch` deployed.
    Achtung: Nach `neon deploy` ist die neue Version teils erst nach ca. 1 Minute aktiv.
  - `POST /` Schedule-Trigger (nur mit Header `x-neon-trigger-invocation-id`), Freigabe-Seiten aus `src/app.ts`,
    `POST /admin/run?date=yyyy-MM-dd` (Bearer `ADMIN_TOKEN`) löst den Job für ein Wochenende aus, `GET /health`,
    `GET /admin` Sponsoren-Verwaltung, `GET /` leitet auf `/admin` weiter.
  - Store: `PgStore` (`src/pg-store.ts`, Tabellen `runs`, `posted_games`, `instagram_token`, Schema wird beim ersten
    Zugriff angelegt). Bilder: `S3ImageStorage` (`src/s3-storage.ts`) im Bucket `slides`.
  - Env aus `.env` beim Deploy (`npx neon deploy --env .env --no-env-pull`): `RESEND_API_KEY`, `MAIL_FROM`, `MAIL_TO`,
    `ADMIN_TOKEN`, optional `INSTAGRAM_USER_ID`, `REQUIRE_APPROVAL` (Freigabe bleibt an, ausser explizit `false`),
    `ADMIN_EMAILS` (Sponsoren-Verwaltung, Default `MAIL_TO`), `SESSION_SECRET` (Default aus `ADMIN_TOKEN`).
    Neon setzt selbst `DATABASE_URL`, `AWS_*`, `NEON_BRANCH_ID`, `NEON_FUNCTION_HOST_SUFFIX` (→ eigene URL).
  - Trigger `saturday`: `0 6,7 * * 6` und `sunday`: `0 18,19 * * 0` (UTC); `scheduledPost` wählt die Stunde, die
    Sa 08:00 bzw. So 20:00 in Zürich ist. Aktiv seit 28.11.2026.
  - Admin: `POST /admin/run?kind=preview|results|detailed&date=yyyy-MM-dd` (Vorschau: Wochenende ab date,
    Resultate: Wochenende vor/an date). Achtung: ein Test-Run für das laufende Wochenende blockiert den echten Trigger
    (Idempotenz) → zum Testen vergangene Wochenenden nehmen oder den Run verwerfen.
  - End-to-End-Test 28.11.2026 für 07./08.11.: 5 Bilder im Bucket, Run in Postgres, Vorschau-Mail verschickt,
    zweiter Lauf → `already-handled`.
- **Runtime-Test bestanden** (Function `spike`, danach gelöscht): Node 24, Satori + resvg-wasm + jsquash laufen, JPEG identisch zu lokal.
  Rendern pro Slide ca. 8–9 s (lokal 0.8 s) → ein Karussell mit 6 Slides ≈ 1 min, Limit 15 min.
- Bundling: eigener Bundler `scripts/bundle-function.ts` (esbuild + `assets/` + WASM unter `wasm/`), weil Neons Standard
  nur Code bündelt. `src/assets.ts`/`src/render.ts` finden Dateien neben dem Bundle oder lokal. Prüfen ohne Deploy:
  `npm run check-bundle -- functions/<name>.ts` (läuft in leerem Verzeichnis ohne node_modules).
- Bucket `slides` mit `access: "public_read"`: anonymer GET liefert das Bild → direkt als `image_url` für Instagram nutzbar.
  URL-Schema: `https://<branch-id>.storage.c-10.eu-central-1.aws.neon.tech/slides/<key>` (= `AWS_ENDPOINT_URL_S3`/slides/key).
  Upload per S3 PUT mit `aws4fetch` (SigV4), Credentials kommen als `AWS_*`-Env in die Function.
- Schedule-Trigger: Cron nur UTC, ruft POST auf den Function-Pfad, ohne Authentifizierung, Zustellung kann sich
  wiederholen (bis 72 h) → Handler idempotent (ist er: ein Run pro Wochenende).

## Regeln und Entscheidungen

- **Freigabeschritt in der Anfangsphase:** Vorschau per Mail/Slack mit „Veröffentlichen“-Link,
  erst danach posten. Vollautomatik erst, wenn es einige Wochen sauber lief.
- **Junioren:** Keine Namen von Spielern (siehe Karussell-Struktur, Junioren nur gesammelt mit Resultaten).
- **Idempotenz:** Kein Spiel darf doppelt gepostet werden (Spiel-IDs in Postgres).
- **Secrets** (Instagram-Token, App-Secret, Neon-Credentials) nur in `.env` bzw. Neon-Secrets, nie im Repo oder in dieser Datei.
- Logo und Sponsorenlogos als statische Assets im Repo, nicht über die API.
- Neue Entscheidungen hier nachtragen.

## Vorgehen in Phasen

1. **API erkunden:** Club-ID und Saison ermitteln, Teams auflisten, an einem vergangenen Herren-1.-Liga-Spiel
   prüfen, ob Torschützen kommen. Antworten als Fixtures unter `fixtures/` speichern.
2. **Datenmodell + Wochenend-Logik:** Mapping mit Zod, Filter in Europe/Zurich, Vitest-Tests auf Fixtures.
3. **Templates:** `npm run preview` rendert alle Slides nach `out/`; iterativ am Referenzbild ausrichten.
4. **Instagram:** Integration zuerst mit privatem Test-Konto, nicht mit dem Vereinskonto. ✅ Testpost 28.11.2026
5. **Neon:** Function, Schedule-Trigger, Postgres-Tabelle, Object Storage, Secrets. Testlauf mit minütlichem Cron,
   danach auf Sonntagabend umstellen.

Jede Phase mit Plan beginnen, nach jeder Phase committen.

## Manuelle Aufgaben (nicht durch Claude Code)

- Meta-App einrichten, Business-Portfolio mit System-User, Instagram-Konto verbinden, System-User-Token erzeugen
  (erledigt 28.11.2026 für das Test-Konto; für das Vereinskonto später wiederholen, Adminrechte nötig)
- Neon-Konto und Projekt in einer Region mit Functions-Support
- Resend-Konto, Absender-Domain verifizieren (DNS-Einträge), API-Key in `.env` bzw. Neon-Secrets
- Assets beschaffen: Vereinslogo, Sponsorenlogos, Schrift, Grunge-Textur, Vereinsfarben (CI)

## Offene Punkte

- Endgültige Schrift (aktuell Bebas Neue) und exakte Vereinsfarben
- Absender-Domain für Resend (z. B. Vereinsdomain) und Empfänger der Vorschau-Mail

