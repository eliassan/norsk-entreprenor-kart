# Norsk Entreprenørkart — Architecture & Implementation Plan

> **Swarm-ready engineering specification.** All product decisions, open-data endpoints, TypeScript data contracts, module boundaries, and verification steps are locked below so parallel agents can implement cleanly without merge conflicts.

---

## 1. Product Scope & Agreed Decisions

| Area | Decision |
|---|---|
| **Domain** | Norwegian *entreprenører* — construction & trades contractors (**NACE 41–43**) |
| **Inclusion & Quality Filter** | Active `enheter` + local branches (`underenheter`) in NACE 41–43 (`!konkurs && !underAvvikling && !underTvangsavvikling`) that are **MVA-registered** OR have **≥ 1 employee** OR hold **Sentral godkjenning** |
| **Map Engine & Basemap** | **MapLibre GL JS** + **OpenFreeMap (`liberty`)** open-source OSM vector tiles (`https://tiles.openfreemap.org/styles/liberty`) |
| **UI & Features (Minimalist)** | 3 core controls: **Unified Search** (city/address/contractor + "Near me" GPS), **9 Trade Category chips**, **Sentral godkjenning toggle**; plus **Slide-out Company Drawer**, **Overlap Popover**, and **Browser-Saved Shortlist** (`localStorage`) |
| **URL State Sync** | `?lat=&lng=&z=&cat=&sg=&org=` for reload persistence, browser history navigation, and shareable links |
| **Language** | Bilingual **NO / EN** toggle — **Norwegian (Bokmål)** default |
| **Architecture & Hosting** | Zero-server static SPA + weekly GitHub Actions ETL + live Brreg API lookup on pin click — hosted on **GitHub Pages** (`base: '/norsk-entreprenor-kart/'`, \$0/mo) |
| **Tech Stack** | Single-language **TypeScript** monorepo (npm workspaces): **React + Vite + Tailwind CSS + MapLibre GL JS** (`apps/web`) & **Node/TypeScript** ETL (`packages/etl`) |

---

## 2. Verified Open Data Sources & Licenses

All datasets are free and require no API keys or paid subscriptions:

1. **Brønnøysundregistrene — Enhetsregisteret** ([NLOD 2.0](https://data.norge.no/nlod/no/2.0))
   - **Weekly bulk sync (ETL):**
     - `https://data.brreg.no/enhetsregisteret/api/underenheter/lastned` (gzipped JSON — local branches/sites)
     - `https://data.brreg.no/enhetsregisteret/api/enheter/lastned` (gzipped JSON — parent entities)
   - **Live browser lookup on pin click (CORS enabled, memoized in memory):**
     - `https://data.brreg.no/enhetsregisteret/api/enheter/{orgnr}`
     - `https://data.brreg.no/enhetsregisteret/api/underenheter/{orgnr}`
2. **DiBK — Sentral godkjenning** ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
   - **Weekly sync (ETL):** `GET https://sgregister.dibk.no/api/enterprises` with header `Accept: application/vnd.sgpub.v2`
   - Respect API limits (`300 req / 5 min` per IP; `/search` `60 req / min`). Filter strictly to currently valid/active approvals (`godkjenningsstatus`).
   - Provides approval areas, functions (`PRO`, `UTF`, `KTR`), and `tiltaksklasse` (`1`–`3`).
3. **Kartverket / Geonorge — Addresses, Postal Centroids & Place Names** ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
   - **Bulk geocoding & postal centroid fallback (ETL):** Resolve the national (`Hele landet`) Matrikkelen Adresse CSV ZIP from the official Atom feed:
     - `https://nedlasting.geonorge.no/geonorge/ATOM-feeds/MatrikkelenAdresse_AtomFeedCSV.xml`
     - Prefer `EPSG:4326` (WGS84) if available in the feed; otherwise convert `EPSG:25833` (ETRS89 / UTM zone 33N) → WGS84 (`EPSG:4326`) via `proj4` during ingest.
     - While streaming the national Matrikkelen CSV, accumulate running `(lat, lon)` sums per `postnummer` to compute accurate Norwegian postal-code centroids directly from Kartverket data (used as fallback for `Postboks` or unmatched street addresses, flagged with `FLAG_APPROX_COORDS`). No third-party postal dataset required.
   - **Live frontend search autocomplete:**
     - `https://ws.geonorge.no/stedsnavn/v1/navn` (cities, towns, *kommuner*)
     - `https://ws.geonorge.no/adresser/v1/sok` (street addresses)
4. **OpenFreeMap / OpenStreetMap** (ODbL / CC BY)
   - Style URL: `https://tiles.openfreemap.org/styles/liberty`

**Required Footer Attribution (using `meta.generatedAt` for DiBK sync date):**
- Norwegian: `© OpenStreetMap-bidragsytere · OpenFreeMap · Data: Brønnøysundregistrene (NLOD), Kartverket (CC BY 4.0), Datakilde: DiBK (hentet DD.MM.ÅÅÅÅ)`
- English: `© OpenStreetMap contributors · OpenFreeMap · Data: Brønnøysundregistrene (NLOD), Kartverket (CC BY 4.0), Source: DiBK (fetched YYYY-MM-DD)`

---

## 3. System Architecture

```mermaid
flowchart LR
  subgraph Weekly["Weekly GitHub Actions ETL (Node + TS)"]
    U["1. Brreg underenheter\n(stream gzip)"] --> F["Filter NACE 41-43\n& collect parent orgnrs"]
    E["2. Brreg enheter\n(stream gzip)"] --> F
    D["DiBK API v2\n(Sentral godkjenning)"] --> M["Join, Filter Active\n& Deduplicate"]
    F --> M
    G["Geonorge Matrikkelen CSV\n(streets + postnr centroids)"] --> GEO["Local Fast Geocoder\n(CRS -> WGS84)"]
    M --> GEO
    GEO --> OUT["contractors.<hash>.json\n+ meta.json (~1.2 MB Brotli)"]
  end

  OUT -->|"Built & deployed in CI\n(not committed to Git)"| CDN["GitHub Pages\n(Static SPA + Static Data)"]

  subgraph Browser["User Browser (React + Vite + MapLibre GL JS)"]
    CDN --> WORKER["Web Worker\n(Supercluster + Local Search)"]
    OFM["OpenFreeMap Vector Tiles\n(liberty)"] --> MAP["MapLibre GL JS"]
    WORKER --> MAP
    SEARCH["Geonorge Stedsnavn &\nAdresse API"] --> UI["SearchFilterBar"]
    LIVE["Brreg Live REST API\n(memoized on click)"] --> DRAWER["CompanyDrawer"]
  end
```

### Key Architectural Decisions
- **Columnar JSON + Web Worker `supercluster` (~1.0–1.5 MB Brotli):** Gives instant client-side dynamic cluster recalculation when toggling trade categories or *Sentral godkjenning*, enables instant offline-speed local company name/`orgnr` search, and avoids non-TS native dependencies (`tippecanoe`).
- **No weekly data commits to Git:** `apps/web/public/data/contractors.*.json` and `meta.json` are gitignored. GitHub Actions runs ETL → Vite build → GitHub Pages deploy cleanly every week without bloating repository history. Local development and CI unit/UI tests use a tracked deterministic fixture (`apps/web/public/data/mock-contractors.json`).

---

## 4. Locked Shared Contracts (`packages/shared`)

All workers MUST code against these exact types and constants in `packages/shared/src/`.

### 4.1 Trade Categories (`packages/shared/src/categories.ts`)

| ID | Key | Norwegian (`no`) | English (`en`) | Pin Color | NACE Prefix Match Rule |
|---|---|---|---|---|---|
| `0` | `building` | Bygg & Totalentreprenør | General & Building | `#2563eb` | `41.` |
| `1` | `civil` | Anlegg & Vei | Civil & Infrastructure | `#7c3aed` | `42.` |
| `2` | `excavation` | Graving & Grunnarbeid | Excavation & Groundworks | `#b45309` | `43.1` |
| `3` | `electrical` | Elektro | Electrical | `#eab308` | `43.21` |
| `4` | `plumbing` | VVS, Rør & Ventilasjon | Plumbing & HVAC | `#0891b2` | `43.22` |
| `5` | `carpentry` | Tømrer & Snekker | Carpentry & Joinery | `#059669` | `43.32` |
| `6` | `painting` | Maling, Gulv & Overflate | Painting & Flooring | `#db2777` | `43.33`, `43.34` |
| `7` | `roofing` | Tak & Blikkenslager | Roofing & Sheet Metal | `#dc2626` | `43.91` |
| `8` | `masonry` | Mur, Betong & Spesial | Masonry, Concrete & Other | `#475569` | Any other `43.` |

- Match `naeringskode1` first; if `naeringskode1` is outside `41`–`43`, check `naeringskode2`.
- Category `8` acts as the catch-all for remaining `43.*` codes (`43.29`, `43.31`, `43.39`, `43.99`, etc.).

### 4.2 Dataset Types & Bitmasks (`packages/shared/src/types.ts`)

```ts
export const DATASET_VERSION = 1 as const;

export const FLAG_SENTRAL_GODKJENNING = 1 << 0; // 1
export const FLAG_MVA                 = 1 << 1; // 2
export const FLAG_IS_BRANCH           = 1 << 2; // 4 (underenhet)
export const FLAG_APPROX_COORDS       = 1 << 3; // 8 (street-midpoint or postnummer centroid)

export type CategoryId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface SgSummary {
  maxClass: 1 | 2 | 3;
  /** Compact Norwegian approval area labels, e.g. ["UTF: Tømrerarbeid (tk 2)"] */
  areas: string[];
}

/**
 * Columnar payload so ~55k–65k contractors compress to ~1.0–1.5 MB Brotli.
 * All parallel arrays have length === count.
 */
export interface ContractorsDataset {
  version: typeof DATASET_VERSION;
  generatedAt: string;           // ISO timestamp
  count: number;
  poststeder: string[];          // Deduplicated uppercase/title-case poststed lookup table
  orgnr: string[];               // 9-digit orgnr of the plotted unit (underenhet or enhet)
  parentOrgnr: (string | null)[];// Parent enhet orgnr when FLAG_IS_BRANCH is set, else null
  name: string[];
  latE5: number[];               // Math.round(lat * 1e5)
  lonE5: number[];               // Math.round(lon * 1e5)
  cat: CategoryId[];
  flags: number[];               // Bitmask of FLAG_*
  emp: number[];                 // Employee count (0 when unknown/solo ENK)
  poststedIdx: number[];         // Index into poststeder[]
  sgSummary: Record<string, SgSummary>; // Keyed by orgnr (or parentOrgnr if branch inherits)
}

export interface MetaManifest {
  generatedAt: string;
  dataFile: string;              // e.g. "contractors.a1b2c3d4.json"
  totalCount: number;
  approvedCount: number;
  exactGeocodeRatio: number;     // 0..1
}
```

### 4.3 Tracked Mock Fixture (`apps/web/public/data/mock-contractors.json`)
- Used when `meta.json` is absent (local dev before running full ETL, and CI UI/Playwright tests).
- Must contain **~50 realistic contractors** covering:
  - Oslo, Bergen, Trondheim, Stavanger, Tromsø, and at least one rural *kommune* (e.g., Voss or Gol).
  - All 9 trade categories (`0`–`8`).
  - Both `AS` (`emp > 0`, MVA) and solo `ENK` (`emp = 0`, MVA).
  - `underenhet` branches (`FLAG_IS_BRANCH`, `parentOrgnr` set).
  - Both *Sentral godkjenning* holders (with `sgSummary` entries) and non-approved firms.
  - At least **3 contractors sharing identical `latE5`/`lonE5`** (business park / same postal centroid with `FLAG_APPROX_COORDS`) to verify the overlap popover.

---

## 5. ETL Pipeline Specification (`packages/etl`)

### 5.1 Two-Pass Streaming Ingest (Fixes Holding-Company Parent Loss)
Because `enheter` and `underenheter` uncompressed JSON exceed 1 GB, stream-parse both with `zlib.createGunzip()` + `stream-json` (`Pick` / `StreamArray`):
1. **Pass 1 — Stream `underenheter/lastned` FIRST:**
   - Keep active branches (`!nedleggelsesdato` / not bankrupt) where `naeringskode1` or `naeringskode2` starts with `41`, `42`, or `43`.
   - Record every kept branch and add its `overordnetEnhet` to `neededParentOrgnrs: Set<string>`.
2. **Pass 2 — Stream `enheter/lastned`:**
   - Keep an entity if it matches NACE `41`–`43` **OR** its `organisasjonsnummer` is in `neededParentOrgnrs` (so branches owned by a NACE 64/70 holding company still inherit parent `hjemmeside`, `organisasjonsform`, MVA, and DiBK approval!).
3. **Deduplicate & Merge:**
   - If a parent `enhet` has ≥ 1 kept `underenheter`, emit **only the `underenheter`** (plotted at `beliggenhetsadresse`, with `FLAG_IS_BRANCH`, inheriting parent `mva`, `hjemmeside`, `organisasjonsform`, and DiBK approval via `overordnetEnhet`).
   - Otherwise, emit the `enhet` itself at `forretningsadresse` (falling back to `postadresse` only if `forretningsadresse` is absent).

### 5.2 DiBK *Sentral godkjenning* Sync (`packages/etl/src/dibk.ts`)
- Fetch `https://sgregister.dibk.no/api/enterprises` with `Accept: application/vnd.sgpub.v2` (and polite retry/backoff on `429`, respecting `300 req / 5 min`).
- Keep only enterprises with active/valid approval status.
- Extract `maxClass` (`1 | 2 | 3`) and concise area strings (up to ~6 entries) into `SgSummary`.

### 5.3 Active Quality Filter
Keep an emitted unit only if:
```ts
!konkurs && !underAvvikling && !underTvangsavvikling &&
(registrertIMvaregisteret || antallAnsatte >= 1 || hasSentralGodkjenning)
```

### 5.4 Local Geocoding (`packages/etl/src/geocode.ts`)
1. Fetch `https://nedlasting.geonorge.no/geonorge/ATOM-feeds/MatrikkelenAdresse_AtomFeedCSV.xml`, locate the national (`Hele landet`) CSV ZIP enclosure link, download and stream-parse it (caching in `packages/etl/.cache/` during local runs).
2. Inspect CRS column/header: if coordinates are UTM (`EPSG:25833`), convert to WGS84 (`EPSG:4326`) with `proj4`. Validate all coordinates fall within Norway's bounding box (`lat: 57.5–71.5`, `lon: 4.0–31.5`).
3. Normalize Norwegian addresses (UTF-8 `æ/ø/å`, lowercase, collapse whitespace, strip apartment codes like `H0101`/`U0102`, normalize `veien`/`vegen`, `gate`/`gata`), and simultaneously accumulate `(latSum, lonSum, count)` per `postnummer` to derive Kartverket-based postal-code centroids.
4. Lookup cascade:
   - **Exact:** `postnummer|street|husnummer|bokstav` → `FLAG_APPROX_COORDS` unset.
   - **Street midpoint:** `postnummer|street` → `FLAG_APPROX_COORDS` set.
   - **Postal centroid:** computed `postnummer` centroid from Matrikkelen Adresse CSV → `FLAG_APPROX_COORDS` set.
   - Drop rows with unresolvable coordinates and log exact drop count.

### 5.5 Output & QA Logging (`packages/etl/src/pack.ts`)
- Write `apps/web/public/data/contractors.<sha256-8>.json` and `apps/web/public/data/meta.json`.
- Log: `totalCount`, `approvedCount`, `exactGeocodeRatio`, `droppedCount`, raw JSON size, and gzip/brotli estimate.

---

## 6. Frontend Specification (`apps/web`)

### 6.1 Data Loading & Web Worker (`apps/web/src/workers/supercluster.worker.ts`)
- On startup, fetch `./data/meta.json` (falling back cleanly to `./data/mock-contractors.json` if `meta.json` returns 404 in dev/test).
- Send dataset to `supercluster.worker.ts`, which maintains:
  - Active filter state (`categories: CategoryId[] | null`, `sgOnly: boolean`).
  - Filtered `Supercluster` index (`radius: 50`, `maxZoom: 17`).
  - Instant local company name / `orgnr` search (returns top 8 matches).
  - Cluster expansion zoom (`getClusterExpansionZoom`) and leaf inspection (`getClusterLeaves`) when at `maxZoom` for stacked coordinates.

### 6.2 Map & Stacked Pins (`MapView.tsx` + `OverlapPopover.tsx`)
- MapLibre GL JS initialized with `https://tiles.openfreemap.org/styles/liberty`, initial bounds centered on Norway (`[10.75, 63.5]`, `zoom: 4.5` unless overridden by URL params).
- **Clusters:** Styled circles showing live dynamic counts for the current filter. Clicking zooms to `getClusterExpansionZoom`; if already at `maxZoom` (or leaves share identical coordinates), open `OverlapPopover` listing all contractors at that spot.
- **Individual Pins:** Colored by category (`CATEGORIES[cat].color`), with a crisp **gold outer ring (`#f59e0b`)** when `FLAG_SENTRAL_GODKJENNING` is set.

### 6.3 Minimalist Controls (`SearchFilterBar.tsx` + Top-Right Pills)
- **Top-left floating bar:**
  1. **Unified Search Input:** Queries Geonorge Stedsnavn (`ws.geonorge.no/stedsnavn/v1/navn`) + Geonorge Adresse (`ws.geonorge.no/adresser/v1/sok`) **in parallel with** local contractor name/`orgnr` matches from the worker, grouped cleanly in a dropdown. Includes a **"Near me" (`Nær meg`)** geolocation button.
  2. **Trade Category Chips:** Horizontal scrollable row (`Alle` + 9 color-coded trade buckets).
  3. **Sentral godkjenning Toggle:** Single pill switch + live filtered contractor count readout.
- **Top-right floating pills:**
  - **NO / EN** language switch (persisted in `localStorage`).
  - **Shortlist** button with saved count badge (opens `ShortlistDrawer`).

### 6.4 Slide-Out Company Detail Drawer (`CompanyDrawer.tsx`)
- Opens as a right side drawer on desktop and bottom sheet on mobile (`< 640px`).
- Renders cached columnar fields immediately, then fetches live details from `data.brreg.no/enhetsregisteret/api/enheter/{orgnr}` (and `/underenheter/{orgnr}` if `FLAG_IS_BRANCH`), memoized in a `Map<string, BrregDetail>` cache so re-opening is instant and resilient to offline/rate-limit errors.
- Displays:
  - Company name, trade category badge, *Sentral godkjenning* badge + `SgSummary` (`maxClass` & work areas), Star/Shortlist button.
  - Street address (with small info badge if `FLAG_APPROX_COORDS`), employee count, org form (`AS`, `ENK`, etc.), MVA status, founding year, copyable `Org.nr`.
  - **1-click external links:**
    - Company website (from live Brreg `hjemmeside`, normalized with `https://`)
    - **Proff.no**: `https://www.proff.no/bransjes%C3%B8k?q={orgnr}`
    - **Brønnøysundregistrene**: `https://virksomhet.brreg.no/nb/oppslag/enheter/{orgnr}`
    - **Google Maps / Reviews**: `https://www.google.com/maps/search/?api=1&query={encodeURIComponent(name + ' ' + poststed)}`
    - **DiBK Registry** (if approved): `https://sgregister.dibk.no/enterprises/{sgOrgnr}`

### 6.5 URL State Sync & Footer Attribution (`hooks/useUrlState.ts`)
- Syncs `lat`, `lng`, `z`, `cat`, `sg`, `org` with `window.location.search`.
- Uses `history.replaceState` on map pan/zoom/filter changes and `history.pushState` when selecting/closing a contractor so browser Back closes the drawer naturally.
- Footer attribution bar dynamically formats the DiBK sync date from `meta.generatedAt` (e.g., `Datakilde: DiBK (hentet DD.MM.ÅÅÅÅ)` / `Source: DiBK (fetched YYYY-MM-DD)`) alongside OpenStreetMap/OpenFreeMap, Brønnøysundregistrene (NLOD), and Kartverket (CC BY 4.0) credits.

---

## 7. GitHub Actions & Zero-Bloat Deployment

File: `.github/workflows/sync-data.yml`
- **Triggers:**
  - `schedule`: `cron: '0 3 * * 1'` (weekly Monday 03:00 UTC)
  - `workflow_dispatch` (manual trigger)
  - `push` to `main`
- **Job steps:**
  1. `actions/checkout@v4`
  2. `actions/setup-node@v4` (Node 22, npm cache)
  3. `npm ci`
  4. Cache `packages/etl/.cache/` keyed by month/week if helpful, then run `npm run etl`
  5. Run `npm run build` (Vite configured with `base: '/norsk-entreprenor-kart/'` when building for GitHub Pages)
  6. `actions/upload-pages-artifact@v3` (`apps/web/dist`) → `actions/deploy-pages@v4`
- **Never commit generated data back to `main`.**

---

## 8. Swarm Execution Plan (How to Run `/swarm`)

When starting implementation in a new `/swarm` session (note: `modern-web-guidance` skill and `Context7` MCP are installed for frontend accessibility/CSS and up-to-date MapLibre/Vite/React docs):

### Stage 0 — Coordinator Foundation (Sequential, ~5 min)
Coordinator scaffolds the shared workspace before spawning workers:
- Root `package.json` (npm workspaces: `packages/*`, `apps/*`), `tsconfig.base.json`, root scripts (`typecheck`, `test`, `build`, `etl`).
- `packages/shared/` implementing `categories.ts`, `types.ts`, and unit tests for NACE mapping.
- `apps/web/public/data/mock-contractors.json` matching Section 4.3.

### Stage 1 — Parallel Workers (`workspace: "share"`)
Spawn 4 workers with disjoint file ownership:

1. **`etl`** — Owns `packages/etl/**`
   - Implement `brreg.ts` (2-pass streaming `underenheter` → `enheter`), `dibk.ts`, `geocode.ts` (Geonorge Atom CSV + `proj4` + computed `postnummer` centroids), `pack.ts`, `index.ts`.
   - Unit tests with mocked gzip JSON & CSV streams verifying holding-company parent inheritance, active filter, CRS conversion, and columnar output.
2. **`map-ui`** — Owns `apps/web/src/workers/**`, `apps/web/src/components/MapView.tsx`, `apps/web/src/components/OverlapPopover.tsx`, `apps/web/src/hooks/useUrlState.ts`
   - Implement Web Worker `supercluster` + MapLibre GL JS `liberty` view, dynamic category colors, SG gold rings, overlap popover at `maxZoom`, and URL sync.
3. **`controls-drawer`** — Owns `apps/web/src/i18n/**`, `apps/web/src/services/**`, `apps/web/src/components/SearchFilterBar.tsx`, `apps/web/src/components/CompanyDrawer.tsx`, `apps/web/src/components/ShortlistDrawer.tsx`
   - Implement NO/EN dictionary, Geonorge Stedsnavn/Adresse search + local worker search merge, memoized live Brreg service, `localStorage` shortlist, and responsive drawers.
4. **`devops-qa`** — Owns `.github/workflows/sync-data.yml`, `apps/web/vite.config.ts`, `apps/web/src/App.tsx`, and test setup
   - Wire `MapView`, `SearchFilterBar`, `CompanyDrawer`, `ShortlistDrawer`, attribution footer, Vite GitHub Pages config, and Playwright/Vitest smoke tests against `mock-contractors.json`.

### Stage 2 — Coordinator Integration & Verification
1. Merge worker changes cleanly into the workspace.
2. Run `npm run typecheck`, `npm test`, and `npm run build`.
3. Run `npm run etl` (verified against real Brreg, DiBK, and Geonorge endpoints) and confirm `exactGeocodeRatio > 0.85` and output size.
4. Visually verify the running app in the browser (desktop + 360px mobile viewport): map clusters, category filter, SG toggle, Geonorge search, overlap popover, company drawer live Brreg load, and NO/EN toggle.

---

## 9. Pitfalls & Verification Checklist

- [ ] **No OOM on Brreg dumps:** `underenheter` + `enheter` must be stream-decompressed and stream-parsed (`stream-json`), never buffered with `JSON.parse`.
- [ ] **Holding-company parents preserved:** `underenheter` streamed before `enheter` so `neededParentOrgnrs` keeps non-construction parent entities.
- [ ] **CRS sanity check:** Verify Geonorge CSV coordinates are transformed to WGS84 (`lat` ~57.5–71.5, `lon` ~4.0–31.5) — caught early by bounding-box assertion.
- [ ] **Stacked pins accessible:** Clicking multiple firms at the same address/centroid opens `OverlapPopover` cleanly.
- [ ] **DiBK resilience & attribution:** ETL handles `429` backoff; frontend renders baked `sgSummary` cleanly without requiring live DiBK CORS calls, and footer renders `Datakilde: DiBK (hentet DD.MM.ÅÅÅÅ)` from `meta.generatedAt`.
- [ ] **GitHub Pages relative paths:** `vite.config.ts` sets `base: '/norsk-entreprenor-kart/'` and fetches `./data/meta.json` using `import.meta.env.BASE_URL`.
