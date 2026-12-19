# Norsk Entreprenørkart (`norsk-entreprenor-kart`)

An interactive, open-source map of Norwegian construction and trades contractors (*entreprenører*, NACE 41–43) designed to make finding vetted local providers across Norway fast and effortless.

## Highlights

- **Interactive Map**: MapLibre GL JS with **OpenFreeMap (`liberty`)** open-source OSM vector tiles and Web Worker clustering (`supercluster`).
- **Simple Filtering**: Unified city/address/company search (with "Near me" GPS), 9 trade category chips, and a **Sentral godkjenning** filter toggle.
- **Instant Company Insights**: Slide-out drawer with live Brønnøysundregistrene details, DiBK *Sentral godkjenning* approvals (`tiltaksklasse` 1–3 & work areas), browser-saved shortlist (`localStorage`), URL state sharing, and one-click links to Proff.no, Google Maps reviews, Brønnøysundregistrene, and DiBK.
- **Bilingual UI**: Norwegian (Bokmål) default with an instant **NO / EN** toggle.
- **Zero-Server Architecture**: 100% TypeScript monorepo (`apps/web`, `packages/etl`, `packages/shared`) built weekly via GitHub Actions and hosted for free on GitHub Pages.

## Open Data Sources & Attribution

- **Map tiles**: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors · [OpenFreeMap](https://openfreemap.org) · © [OpenMapTiles](https://openmaptiles.org/)
- **Company & branch registry**: [Brønnøysundregistrene — Enhetsregisteret](https://data.brreg.no) ([NLOD 2.0](https://data.norge.no/nlod/no/2.0))
- **Central approval (*Sentral godkjenning*)**: [Direktoratet for byggkvalitet (DiBK)](https://sgregister.dibk.no) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
- **Addresses, postal centroids & place names**: [Kartverket / Geonorge](https://www.geonorge.no) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))

## Data Freshness & Privacy

All contractor entries—including sole proprietorships (*Enkeltpersonforetak*)—mirror the public statutory register at [Brønnøysundregistrene (Enhetsregisteret)](https://www.brreg.no) and are refreshed weekly via GitHub Actions. No user accounts or server-side tracking are used; shortlisted items and language preference stay strictly in your browser's `localStorage`.

- Bankruptcy estates (`KBO`) are excluded from the map.
- To protect private home addresses, sole proprietorships (`ENK`) are placed only at their 4-digit postal code centroid (`postnummer`) and street lines are hidden in the company drawer.
- Any updates, address changes, or removals registered at [brreg.no](https://www.brreg.no) propagate automatically on the next weekly sync. Sole proprietors who wish to opt out (GDPR Art. 21) can request removal by opening a GitHub issue on this repository; their `org.nr` will be added to [`packages/etl/opt-out.json`](./packages/etl/opt-out.json) and permanently excluded on the next sync.

## Implementation Plan

See [`PLAN.md`](./PLAN.md) for the full architecture, locked TypeScript data contracts, ETL pipeline specification, frontend design, and `/swarm` parallel execution guide.
