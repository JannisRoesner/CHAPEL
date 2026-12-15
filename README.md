# CHAPEL

**Church Hymn Audio Playlist Engine for Liturgy**

CHAPEL ist eine moderne Web-App zur Verwaltung und touch-gesteuerten Wiedergabe von Gottesdienst-Playlists. Liturgieelemente sind fix, Lieder frei austauschbar. Mehrere Nutzer können parallel arbeiten; die Audiobibliothek und Gottesdienst-Übersicht aktualisieren sich dabei automatisch.

## Funktionen

- MP3-Bibliothek mit Upload, Metadaten, Kategorien (= Elementtypen) und Auto-Deduplication (SHA-256)
- Nicht-destruktive Tempo-Varianten (50–150 %, tonhöhenerhaltend) – als eigene Einträge in der Bibliothek, in Gottesdiensten auswählbar. Der Server rechnet jede Variante im Hintergrund mit [Rubber Band](https://breakfastquay.com/rubberband/) (R3-Engine „finer“) in hoher Qualität als eigene Datei vor; bis dahin wird das Original live gestreckt
- Automatische Lautstärke-Angleichung: Der Server gleicht jede Aufnahme im Hintergrund einmalig auf dieselbe
  Lautheit an (EBU R128, −16 LUFS, True Peak −1,5 dBTP; ffmpeg `loudnorm`, zwei Durchgänge, linear). Die
  hochgeladene Datei bleibt unverändert erhalten; bis zur Angleichung wird sie unverändert abgespielt
- Gottesdienst-Typen als Vorlagen, Reihenfolge per Drag & Drop (Touch, Maus, Tastatur); Export/Import als JSON in den Einstellungen
- Elementtypen (Lied, Liturgie, Ein-/Ausgang, Abendmahl-Musik, eigene) in den Einstellungen verwaltbar: fest in der Vorlage oder pro Gottesdienst wählbar
- Konkrete Gottesdienste aus Vorlagen erstellen und Lied-Slots befüllen; Vorlagen und Gottesdienste umbenennen und duplizieren
- Lieder direkt im Auswahl-Dialog hochladen
- Wiedergabe-Fortschritt bleibt beim Neuladen erhalten und wird nur zurückgesetzt, wenn der Ablauf des Gottesdienstes geändert wurde
- Touch-minimale Wiedergabe: Play → Stopp nach Titel → nächster Titel per Knopf
- Automatische Listen-Aktualisierung via WebSocket (Bibliothek, Gottesdienst-Übersicht)
- Installierbar als PWA (Wiedergabe im Browser benötigt eine Verbindung zum Server)
- [Paket-API](#offline-pakete-api-für-native-wiedergabe-clients) für native Offline-Clients (iOS/Android)
- Benutzerverwaltung (Admin: Anlegen und Rollen zuweisen)
- [Sicherung](#sicherung-und-umzug) als ZIP (Bereiche wählbar, inkl. aller Audiodateien) und Wiederherstellung, z. B. für einen Serverumzug
- Hell/Dunkel-Modus, Font Awesome Icons
- Docker-Deployment (eine Gemeinde pro Installation)

Detail-Ansichten (Gottesdienst-Editor, Vorlagen-Editor) laden Änderungen anderer Nutzer nicht live nach.

## Tech-Stack

Nuxt 4 · Nuxt UI · PostgreSQL · Drizzle ORM · nuxt-auth-utils · Pinia · @vite-pwa/nuxt

## Schnellstart (Entwicklung)

### Voraussetzungen

- Node.js 22+
- PostgreSQL 16 (oder Docker nur für die DB)
- Optional: `ffmpeg`/`ffprobe` und `rubberband` (≥ 3.0) im `PATH` (oder `FFMPEG_PATH`, `FFPROBE_PATH`,
  `RUBBERBAND_PATH`) zum Aufbereiten der Aufnahmen (Lautheit angleichen, Tempo-Varianten strecken).
  Ohne sie werden Originale unverändert abgespielt und Varianten live gestreckt.
  Im Docker-Image sind beide enthalten.

### 1. Abhängigkeiten

```bash
npm install
npm run icons
```

### 2. Umgebung

Kopieren Sie `.env.example` nach `.env` und passen Sie die Werte an.

### 3. Datenbank

PostgreSQL muss erreichbar sein (lokal installiert oder per Docker):

```bash
docker run -d --name chapel-db \
  -e POSTGRES_USER=chapel \
  -e POSTGRES_PASSWORD=chapel \
  -e POSTGRES_DB=chapel \
  -p 5432:5432 \
  postgres:16

npm run db:migrate
```

`DATABASE_URL` in `.env` muss zum laufenden PostgreSQL passen (siehe `.env.example`).

### 4. Entwicklungsserver

```bash
npm run dev
```

App: http://localhost:3001

Standard-Login (nach Seed): Werte aus `ADMIN_EMAIL` und `ADMIN_PASSWORD` in `.env` (Default in `.env.example`: `admin@example.com` / `changeme`)

## Produktion (Docker)

Ein Container enthält App und PostgreSQL — ideal für Unraid o. Ä.

```bash
cp .env.example .env
# NUXT_SESSION_PASSWORD, POSTGRES_PASSWORD und ADMIN_* anpassen

docker compose up --build -d
```

App: http://localhost:2500

Migrationen und DB-Initialisierung laufen beim Container-Start automatisch.

### Unraid / manuelles Deployment

| Host-Pfad | Container-Pfad | Zweck |
|---|---|---|
| `/mnt/user/appdata/chapel/postgres` | `/var/lib/postgresql/data` | PostgreSQL-Daten |
| `/mnt/user/appdata/chapel/audio` | `/data/audio` | MP3-Bibliothek |
| `/mnt/user/appdata/chapel/branding` | `/data/branding` | Eigenes Logo |

Wichtige Umgebungsvariablen:

| Variable | Pflicht | Beschreibung |
|---|---|---|
| `NUXT_SESSION_PASSWORD` | ja | Session-Geheimnis (mind. 32 Zeichen) |
| `POSTGRES_PASSWORD` | empfohlen | DB-Passwort (Default: `chapel`) |
| `ADMIN_EMAIL` | beim Erststart | Erster Admin (nur wenn DB leer) |
| `ADMIN_PASSWORD` | beim Erststart | Admin-Passwort (nur wenn DB leer) |

Port **2500** nach außen mappen. `DATABASE_URL` muss nicht gesetzt werden — wird intern aus `POSTGRES_*` gebaut.

### Sicherung und Umzug

Unter **Einstellungen → Administration → Sicherung** lädt ein Admin eine Sicherung als ZIP herunter und wählt
dabei aus, was hinein soll (`GET /api/backup?parts=…`, ohne `parts` = alles):

| Bereich (`parts`) | Inhalt |
|---|---|
| `library` | Bibliothek mit allen Audiodateien – Originale, lautstärke-angeglichene Fassungen, Tempo-Varianten |
| `templates` | Vorlagen mit ihren Schritten |
| `services` | Gottesdienste mit Ablauf und Liedauswahl |
| `users` | Benutzerkonten inkl. Passwort-Hashes (bcrypt) |
| `branding` | Logo, Copyright-Hinweis, Impressum, Datenschutz |

Elementtypen sind immer enthalten. Das ZIP enthält `backup.json` (Tabellen mit ihren IDs), `audio/*` und
`branding/*`.

**Wiederherstellen** (`POST /api/backup/restore`, ZIP als Request-Body mit `Content-Type: application/zip`)
ersetzt genau die Bereiche, die in der Sicherung enthalten sind; alle anderen bleiben unverändert. Elementtypen
werden ergänzt bzw. aktualisiert. Verweise zwischen ersetzten und behaltenen Bereichen werden neu zugeordnet:
Aufnahmen über ihren Dateihash, Vorlagen über ihren Namen (nicht gefunden → leer). Enthält die Sicherung
Benutzerkonten, gelten danach deren Zugangsdaten (neu anmelden). Die Datei wird vorher vollständig entpackt und
geprüft (Prüfsummen, Format, bei Benutzerkonten mindestens ein Admin). Schlägt das fehl, bleibt alles unverändert.

Umzug: auf dem neuen Server CHAPEL normal starten, mit dem Erst-Admin anmelden, eine vollständige Sicherung
wiederherstellen. Steht ein Reverse-Proxy davor, muss dessen Upload-Limit groß genug für die Sicherung sein
(z. B. nginx `client_max_body_size`).

## Projektstruktur

```
app/           # Vue-Frontend (Seiten, Komponenten, Stores)
server/        # Nitro API, WebSocket, Drizzle-Schema
shared/        # Gemeinsame TypeScript-Typen
scripts/       # Migration, Icon-Generierung
```

## Wichtige Routen

| Route | Beschreibung |
|---|---|
| `/` | Landing-Page (öffentlich; eingeloggte Nutzer → `/playback`) |
| `/login` | Anmeldung |
| `/library` | MP3-Bibliothek |
| `/service-types` | Gottesdienst-Vorlagen |
| `/services` | Konkrete Gottesdienste |
| `/playback` | Touch-Wiedergabe |
| `/settings` | Theme, Passwort, Branding & Benutzerverwaltung (Admin) |

## Offline-Pakete (API für native Wiedergabe-Clients)

Die Web-App selbst spielt nur online ab. Für die Offline-Wiedergabe ist eine separate
iOS-/Android-App vorgesehen, die fertige Gottesdienste als **Paket** (ZIP-Container) vom
Server lädt und danach **ohne Login und ohne Internet** abspielt. Der Server stellt dafür
die folgenden Endpunkte bereit.

### Authentifizierung

Alle Paket-Endpunkte erfordern einen angemeldeten Benutzer (Rolle egal).

1. `POST /api/auth/login` mit JSON `{ "email": "...", "password": "..." }`
2. Die Antwort setzt das Session-Cookie `nuxt-session` (HttpOnly, gültig 90 Tage).
   Der Client speichert es im Cookie-Store (`HTTPCookieStorage` / OkHttp `CookieJar`)
   und sendet es bei allen weiteren Anfragen mit.
3. Muss der Benutzer sein Passwort ändern (`mustChangePassword: true` in
   `GET /api/auth/me`), antworten die Endpunkte mit `403`. Der Client verweist dann auf
   die Web-App.
4. `401` → Session abgelaufen, erneut anmelden. Bereits heruntergeladene Pakete bleiben
   davon unberührt abspielbar.

Die Basis-URL des Servers (z. B. `https://chapel.gemeinde.de`) gibt der Benutzer in der App ein.
Alle URLs in den Antworten sind relativ zu dieser Basis-URL.

### Endpunkte

| Methode & Pfad | Beschreibung |
|---|---|
| `GET /api/packages` | Liste aller Gottesdienste mit aktueller Paket-`version` und Größe |
| `GET /api/packages/:serviceId` | Manifest (JSON). Header `ETag` = `"<version>"`, `If-None-Match` → `304` |
| `GET /api/packages/:serviceId/download` | Kompletter Container (`application/zip`) mit `Content-Length` |
| `GET /api/tracks/:trackId/stream` | Einzelne Audiodatei (Alternative zum ZIP, siehe `audio.url`) |

`GET /api/packages` – Beispielantwort:

```json
[
  {
    "serviceId": 12,
    "name": "1. Advent",
    "serviceDate": "2026-11-29T00:00:00.000Z",
    "version": "ea8c8f53b9835a2dbbc0e3568d7aa6f6",
    "updatedAt": "2026-11-15T16:58:57.120Z",
    "stepCount": 6,
    "totalAudioBytes": 18342011,
    "manifestUrl": "/api/packages/12",
    "downloadUrl": "/api/packages/12/download"
  }
]
```

### Container-Format (`formatVersion: 1`)

Unkomprimiertes ZIP (Methode STORE, kein ZIP64, max. 4 GB), lesbar mit
`java.util.zip.ZipInputStream` bzw. ZIPFoundation/SSZipArchive:

```
manifest.json
audio/<sha256>.<ext>      # jede Audiodatei genau einmal, auch wenn mehrfach verwendet
```

`manifest.json`:

```json
{
  "formatVersion": 1,
  "version": "ea8c8f53b9835a2dbbc0e3568d7aa6f6",
  "generatedAt": "2026-11-15T17:00:00.000Z",
  "service": {
    "id": 12,
    "name": "1. Advent",
    "serviceDate": "2026-11-29T00:00:00.000Z",
    "notes": null,
    "updatedAt": "2026-11-15T16:58:57.120Z"
  },
  "steps": [
    {
      "position": 0,
      "kind": "liturgy",
      "label": "Kyrie",
      "title": "Kyrie eleison",
      "composer": null,
      "durationMs": 61000,
      "playbackRate": 1,
      "tempo": 1,
      "verses": null,
      "allowFade": false,
      "allowLoop": false,
      "audio": {
        "file": "audio/4990c2a0…f9f.mp3",
        "sha256": "4990c2a0…f9f",
        "mimeType": "audio/mpeg",
        "sizeBytes": 980044,
        "url": "/api/tracks/5/stream"
      }
    },
    {
      "position": 1,
      "kind": "songSlot",
      "label": "Eingangslied",
      "title": null,
      "composer": null,
      "durationMs": null,
      "playbackRate": 1,
      "tempo": null,
      "verses": null,
      "allowFade": true,
      "allowLoop": true,
      "audio": null
    }
  ],
  "totalAudioBytes": 980044
}
```

Feldbedeutung:

- `steps` sind nach `position` sortiert und bilden den Ablauf. `kind` ist der Schlüssel eines Elementtyps, z. B. `liturgy` (fest), `songSlot` (Lied), `voluntary`, `communion` oder eigene Typen (`t-…`); die Liste liefert `GET /api/element-types` (`fixed`, `label`, `color`, `icon`). Unbekannte Schlüssel wie ein Lied behandeln.
- `audio: null` → leerer Schritt (z. B. kein Lied gewählt). Der Player zeigt ihn an, überspringt ihn aber beim Abspielen.
- `playbackRate` → **Tempo-Faktor, beim Abspielen von `audio` anzuwenden, Tonhöhe erhalten**
  (iOS: `AVAudioPlayer.enableRate = true; rate = …` bzw. `AVPlayerItem.audioTimePitchAlgorithm = .timeDomain`;
  Android/Media3: `player.setPlaybackParameters(PlaybackParameters(rate, 1f))`). Bei `1` unverändert abspielen.
- `tempo` → **nur zur Anzeige**: Tempo relativ zur Originalaufnahme (`0.8` = „80 %“), `1` bei Originalen,
  `null` bei leeren Schritten. Nie zusätzlich anwenden.
- **Aufbereitete Dateien:** Der Server bereitet jede Aufnahme einmalig auf – Lautheit angleichen
  (EBU R128, −16 LUFS, True Peak −1,5 dBTP), bei Tempo-Varianten vorher tonhöhenerhaltend mit Rubber Band (R3)
  strecken – und speichert sie als eigene MP3 (LAME VBR V0). Jeder Schritt kommt deshalb in einer von zwei Formen:
  - *aufbereitet* (Normalfall): `audio` zeigt auf die aufbereitete Datei (eigene `file`/`sha256`/`sizeBytes`,
    `url` = `/api/tracks/<Track-ID>/stream`), `playbackRate` ist `1`.
  - *Rückfall* (Track gerade hochgeladen/angelegt/geändert, Aufbereitung läuft, ist fehlgeschlagen oder
    `ffmpeg`/`rubberband` fehlen): `audio` ist die hochgeladene Datei (bei Varianten die des Originals),
    `playbackRate` das Tempo der Variante (bei Originalen `1`).

  Clients brauchen keine Fallunterscheidung: `audio` mit `playbackRate` abspielen, `tempo` anzeigen.
  Eine Lautstärke-Anpassung im Client ist nicht nötig. Sobald eine Aufbereitung fertig ist, ändert sich
  `version` – Clients laden dann das neue Paket.
- `durationMs` gilt für die Wiedergabe von `audio` mit `playbackRate` (bei aufbereiteten Dateien deren
  tatsächliche Dauer).
- `verses` → Anzahl der aufgenommenen Strophen (oder `null`), nur zur Anzeige.
- `allowFade` → Knopf **„Ausblenden“** anbieten: Lautstärke über ca. 8 s linear auf 0 senken, dann das Stück wie regulär beenden (nächster Schritt wird ausgewählt, nicht gestartet).
- `allowLoop` → Knopf **„Wiederholen“** anbieten: Stück läuft in Schleife, bis der Knopf wieder ausgeschaltet oder „Ausblenden“ gedrückt wird (Ausblenden beendet die Schleife).
- `audio.sha256` ist der Hash der ausgelieferten Datei (bei aufbereiteten Dateien nicht der der hochgeladenen)
  und erlaubt Integritätsprüfung und Deduplizierung über Pakete hinweg (gleicher Hash = gleiche Datei).
- `version` ist ein Inhalts-Hash: Er ändert sich genau dann, wenn sich Name, Datum, Notizen oder der abspielbare
  Ablauf (Schritte, Tracks, Tempo) ändern.

TypeScript-Definitionen: `PackageSummaryDto`, `PackageManifestDto`, `PackageStepDto` in
`shared/types/chapel.ts`; Implementierung in `server/utils/servicePackage.ts`.

### Empfohlener Client-Ablauf

1. Anmelden, `GET /api/packages` anzeigen; lokal gespeicherte Pakete mit `version` vergleichen
   → Status „aktuell“, „Update verfügbar“ oder „nicht geladen“.
2. Download: `GET /api/packages/:id/download` in eine temporäre Datei (Fortschritt über `Content-Length`),
   entpacken, `formatVersion` prüfen (unbekannte Version → abbrechen und App-Update empfehlen),
   SHA-256 der Audiodateien prüfen, dann atomar das alte Paket ersetzen.
   Alternativ: Manifest laden und nur fehlende Dateien über `audio.url` nachladen (Abgleich via `sha256`).
3. Wiedergabe komplett lokal aus dem Paketverzeichnis – keine Netzwerkzugriffe, keine Authentifizierung.
   Bedienkonzept analog Web: Play → Stopp nach jedem Titel → „Nächster“ per Knopf.
4. Wiedergabe-Fortschritt pro Paket speichern und beim Wechsel der `version` zurücksetzen
   (gleiches Verhalten wie die Web-App).

## Skripte

| Befehl | Beschreibung |
|---|---|
| `npm run dev` | Entwicklungsserver |
| `npm run build` | Produktions-Build |
| `npm run db:generate` | Drizzle-Migration erzeugen |
| `npm run db:migrate` | Migrationen ausführen |
| `npm run db:push` | Schema direkt pushen (Dev) |
| `npm run icons` | PWA-Icons generieren |

## Lizenz

[GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE) — Copyright © Jannis Rösner

Das Docker-Image enthält als externe Programme [FFmpeg](https://ffmpeg.org/) (LGPL/GPL) und
[Rubber Band](https://breakfastquay.com/rubberband/) (GPL-2.0-or-later) zum Aufbereiten der
Aufnahmen (Lautheit, Tempo). CHAPEL ruft sie nur als eigenständige Prozesse auf.
