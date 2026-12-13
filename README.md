# Norsk Entreprenørkart (`norsk-entreprenor-kart`)

An interactive, open-source map of Norwegian construction and trades contractors (*entreprenører*, NACE 41–43) designed to make finding vetted local providers across Norway fast and effortless.

## Highlights

- **Interactive Map**: MapLibre GL JS with **OpenFreeMap (`liberty`)** open-source OSM vector tiles and Web Worker clustering (`supercluster`).
- **Simple Filtering**: Unified city/address/company search (with "Near me" GPS), 9 trade category chips, and a **Sentral godkjenning** filter toggle.
- **Instant Company Insights**: Slide-out drawer with live Brønnøysundregistrene details, DiBK *Sentral godkjenning* approvals (`tiltaksklasse` 1–3 & work areas), browser-saved shortlist (`localStorage`), URL state sharing, and one-click links to Proff.no, Google Maps reviews, Brønnøysundregistrene, and DiBK.
- **Bilingual UI**: Norwegian (Bokmål) default with an instant **NO / EN** toggle.
- **Zero-Server Architecture**: 100% TypeScript monorepo (`apps/web`, `packages/etl`, `packages/shared`) built weekly via GitHub Actions and hosted for free on GitHub Pages.

## Open Data Sources & Attribution

- **Map tiles**: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors · [OpenFreeMap](https://openfreemap.org)
- **Company & branch registry**: [Brønnøysundregistrene — Enhetsregisteret](https://data.brreg.no) ([NLOD 2.0](https://data.norge.no/nlod/no/2.0))
- **Central approval (*Sentral godkjenning*)**: [Direktoratet for byggkvalitet (DiBK)](https://sgregister.dibk.no) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
- **Addresses & place names**: [Kartverket / Geonorge](https://www.geonorge.no) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/))
- **Postal code centroid fallback**: [Erik Bolstad — Norske postnummer med koordinatar](https://www.erikbolstad.no/postnummer-koordinatar/) ([CC BY](https://creativecommons.org/licenses/by/4.0/))

## Implementation Plan

See [`PLAN.md`](./PLAN.md) for the full architecture, locked TypeScript data contracts, ETL pipeline specification, frontend design, and `/swarm` parallel execution guide.
