import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CATEGORIES,
  CATEGORY_BY_ID,
  CATEGORY_SEO,
  SITE_NAME_NO,
  SITE_ORIGIN,
  formatNorwegianPlaceName,
  slugifyNorwegian,
  unpackContractor,
  type CategoryId,
  type ContractorRecord,
  type ContractorsDataset,
  type MetaManifest,
} from '@norsk-entreprenor-kart/shared';

const DEFAULT_DIST_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../dist'
);

export interface GenerateSeoOptions {
  distDir?: string;
  siteOrigin?: string;
  minPlaceCount?: number;
  maxPlaces?: number;
  maxComboCities?: number;
  minComboCount?: number;
}

export interface GenerateSeoResult {
  pageCount: number;
  sitemapUrlCount: number;
  tradePageCount: number;
  placePageCount: number;
  comboPageCount: number;
  guidePageCount: number;
  totalContractors: number;
  approvedContractors: number;
  sitemapPath: string;
}

interface AggStats {
  total: number;
  approved: number;
  mva: number;
  tk1: number;
  tk2: number;
  tk3: number;
  solo: number;
  small: number;
  medium: number;
  large: number;
}

interface PlaceAggregate {
  key: string;
  slug: string;
  name: string;
  stats: AggStats;
  lats: number[];
  lons: number[];
  lat: number;
  lon: number;
  records: ContractorRecord[];
  byCategory: Map<CategoryId, { stats: AggStats; records: ContractorRecord[] }>;
}

interface TradeAggregate {
  cat: CategoryId;
  stats: AggStats;
  topApproved: ContractorRecord[];
  placeCounts: Map<string, { place: PlaceAggregate; total: number; approved: number }>;
}

interface SitemapEntry {
  loc: string;
  lastmod: string;
  changefreq: 'weekly' | 'monthly';
  priority: string;
}

interface BreadcrumbItem {
  name: string;
  url: string;
}

/**
 * Fallback mapping for older datasets that do not include `kommuner` / `kommuneIdx`.
 * Groups well-known Norwegian city boroughs and poststeder under their parent municipality.
 */
const POSTSTED_TO_CITY_FALLBACK: Record<string, string> = {
  // Bergen
  NESTTUN: 'BERGEN',
  FYLLINGSDALEN: 'BERGEN',
  ÅSANE: 'BERGEN',
  LAKSEVÅG: 'BERGEN',
  RÅDAL: 'BERGEN',
  KOKSTAD: 'BERGEN',
  SANDSLI: 'BERGEN',
  NYBORG: 'BERGEN',
  ULSET: 'BERGEN',
  GODVIK: 'BERGEN',
  LODDEFJORD: 'BERGEN',
  PARADIS: 'BERGEN',
  MINDE: 'BERGEN',
  FLAKTVEIT: 'BERGEN',
  BLOMSTERDALEN: 'BERGEN',
  FANAHAMMEREN: 'BERGEN',
  'YTRE ARNA': 'BERGEN',
  'INDRE ARNA': 'BERGEN',
  ESPELAND: 'BERGEN',
  TERTNES: 'BERGEN',
  MORVIK: 'BERGEN',
  SOLHEIMSVIKEN: 'BERGEN',
  KRONSTAD: 'BERGEN',
  LANDÅS: 'BERGEN',
  SANDVIKEN: 'BERGEN',
  SØREIDGREND: 'BERGEN',
  BØNES: 'BERGEN',
  HYLKJE: 'BERGEN',
  'EIDSVÅG I ÅSANE': 'BERGEN',
  MJØLKERÅEN: 'BERGEN',
  OLSVIK: 'BERGEN',
  HJELLESTAD: 'BERGEN',
  // Trondheim
  HEIMDAL: 'TRONDHEIM',
  RANHEIM: 'TRONDHEIM',
  TILLER: 'TRONDHEIM',
  SAUPSTAD: 'TRONDHEIM',
  JAKOBSLI: 'TRONDHEIM',
  BYNESET: 'TRONDHEIM',
  KLÆBU: 'TRONDHEIM',
  CHARLOTTENLUND: 'TRONDHEIM',
  FLATÅSEN: 'TRONDHEIM',
  SPONGDAL: 'TRONDHEIM',
  SJETNEMARKA: 'TRONDHEIM',
  LEINSTRAND: 'TRONDHEIM',
  // Kristiansand
  'KRISTIANSAND S': 'KRISTIANSAND',
  SØGNE: 'KRISTIANSAND',
  SONGDALEN: 'KRISTIANSAND',
  NODELAND: 'KRISTIANSAND',
  FLEKKERØY: 'KRISTIANSAND',
  TVEIT: 'KRISTIANSAND',
  BRENNÅSEN: 'KRISTIANSAND',
  HAMRESANDEN: 'KRISTIANSAND',
  // Stavanger
  HUNDVÅG: 'STAVANGER',
  HAFRSFJORD: 'STAVANGER',
  MADLA: 'STAVANGER',
  RENNESØY: 'STAVANGER',
  // Drammen
  MJØNDALEN: 'DRAMMEN',
  KROKSTADELVA: 'DRAMMEN',
  SOLBERGELVA: 'DRAMMEN',
  SVELVIK: 'DRAMMEN',
  // Tromsø
  KVALØYSLETTA: 'TROMSØ',
  TROMSDALEN: 'TROMSØ',
  KROKELVDALEN: 'TROMSØ',
  // Fredrikstad
  GRESSVIK: 'FREDRIKSTAD',
  SELLEBAKK: 'FREDRIKSTAD',
  ROLVSØY: 'FREDRIKSTAD',
  TORP: 'FREDRIKSTAD',
  KRÅKERØY: 'FREDRIKSTAD',
  'GAMLE FREDRIKSTAD': 'FREDRIKSTAD',
  // Sandnes
  HOMMERSÅK: 'SANDNES',
  // Asker
  SLEMMESTAD: 'ASKER',
  RØYKEN: 'ASKER',
  HEGGEDAL: 'ASKER',
  NESBRU: 'ASKER',
  BILLINGSTAD: 'ASKER',
  VOLLEN: 'ASKER',
  VETTRE: 'ASKER',
  SÆTRE: 'ASKER',
  BORGEN: 'ASKER',
  // Bærum
  SANDVIKA: 'BÆRUM',
  BEKKESTUA: 'BÆRUM',
  LYSAKER: 'BÆRUM',
  FORNEBU: 'BÆRUM',
  STABEKK: 'BÆRUM',
  HØVIK: 'BÆRUM',
  JAR: 'BÆRUM',
  EIKSMARKA: 'BÆRUM',
  RYKKINN: 'BÆRUM',
  'BÆRUMS VERK': 'BÆRUM',
  LOMMEDALEN: 'BÆRUM',
  RUD: 'BÆRUM',
  KOLSÅS: 'BÆRUM',
  SNARØYA: 'BÆRUM',
  // Lillestrøm
  SKEDSMOKORSET: 'LILLESTRØM',
  STRØMMEN: 'LILLESTRØM',
  FET: 'LILLESTRØM',
  SØRUMSAND: 'LILLESTRØM',
  FROGNER: 'LILLESTRØM',
  KJELLER: 'LILLESTRØM',
  FETSUND: 'LILLESTRØM',
  SKJETTEN: 'LILLESTRØM',
  SØRUM: 'LILLESTRØM',
  BLAKER: 'LILLESTRØM',
  GAN: 'LILLESTRØM',
  LEIRSUND: 'LILLESTRØM',
  // Lørenskog
  FJELLHAMAR: 'LØRENSKOG',
  // Nordre Follo
  SKI: 'NORDRE FOLLO',
  KOLBOTN: 'NORDRE FOLLO',
  OPPEGÅRD: 'NORDRE FOLLO',
  LANGHUS: 'NORDRE FOLLO',
  SOFIEMYR: 'NORDRE FOLLO',
  TÅRNÅSEN: 'NORDRE FOLLO',
  // Sarpsborg
  BORGENHAUGEN: 'SARPSBORG',
  GRÅLUM: 'SARPSBORG',
  SKJEBERG: 'SARPSBORG',
  GREÅKER: 'SARPSBORG',
  HAFSLUNDSØY: 'SARPSBORG',
  YVEN: 'SARPSBORG',
  VARTEIG: 'SARPSBORG',
  // Tønsberg
  SEM: 'TØNSBERG',
  TOLVSRØD: 'TØNSBERG',
  REVETAL: 'TØNSBERG',
  BARKÅKER: 'TØNSBERG',
  VÅLE: 'TØNSBERG',
  VEAR: 'TØNSBERG',
  UNDRUMSDAL: 'TØNSBERG',
  // Sandefjord
  STOKKE: 'SANDEFJORD',
  ANDEBU: 'SANDEFJORD',
  KODAL: 'SANDEFJORD',
  // Ålesund
  SKODJE: 'ÅLESUND',
  ELLINGSØY: 'ÅLESUND',
  ØRSKOG: 'ÅLESUND',
  // Bodø
  TVERLANDET: 'BODØ',
  SALTSTRAUMEN: 'BODØ',
  KJERRINGØY: 'BODØ',
  SKJERSTAD: 'BODØ',
  MISVÆR: 'BODØ',
  // Moss
  RYGGE: 'MOSS',
  DILLING: 'MOSS',
  LARKOLLEN: 'MOSS',
  // Larvik
  KVELDE: 'LARVIK',
  STAVERN: 'LARVIK',
  SVARSTAD: 'LARVIK',
  HELGEROA: 'LARVIK',
  NEVLUNGHAVN: 'LARVIK',
  // Arendal
  SALTRØD: 'ARENDAL',
  BJORBEKK: 'ARENDAL',
  RYKENE: 'ARENDAL',
  NEDENES: 'ARENDAL',
  EYDEHAVN: 'ARENDAL',
  HIS: 'ARENDAL',
  KOLBJØRNSVIK: 'ARENDAL',
  // Indre Østfold
  ASKIM: 'INDRE ØSTFOLD',
  SPYDEBERG: 'INDRE ØSTFOLD',
  MYSEN: 'INDRE ØSTFOLD',
  TRØGSTAD: 'INDRE ØSTFOLD',
  HOBØL: 'INDRE ØSTFOLD',
  TOMTER: 'INDRE ØSTFOLD',
  BÅSTAD: 'INDRE ØSTFOLD',
  SLITU: 'INDRE ØSTFOLD',
  KNAPSTAD: 'INDRE ØSTFOLD',
  // Ullensaker
  JESSHEIM: 'ULLENSAKER',
  KLØFTA: 'ULLENSAKER',
  ALGARHEIM: 'ULLENSAKER',
  MOGREINA: 'ULLENSAKER',
  GARDERMOEN: 'ULLENSAKER',
  // Karmøy
  KOPERVIK: 'KARMØY',
  ÅKREHAMN: 'KARMØY',
  AVALDSNES: 'KARMØY',
  SKUDENESHAVN: 'KARMØY',
  TORVASTAD: 'KARMØY',
  VORMEDAL: 'KARMØY',
  // Ringsaker
  BRUMUNDDAL: 'RINGSAKER',
  MOELV: 'RINGSAKER',
  FURNES: 'RINGSAKER',
  'NES PÅ HEDMARKEN': 'RINGSAKER',
  // Hamar
  RIDABU: 'HAMAR',
};

function createEmptyStats(): AggStats {
  return {
    total: 0,
    approved: 0,
    mva: 0,
    tk1: 0,
    tk2: 0,
    tk3: 0,
    solo: 0,
    small: 0,
    medium: 0,
    large: 0,
  };
}

function recordStats(stats: AggStats, rec: ContractorRecord): void {
  stats.total += 1;
  if (rec.isApproved) stats.approved += 1;
  if (rec.isMva) stats.mva += 1;
  const maxClass = rec.isApproved ? (rec.sgSummary?.maxClass ?? 0) : 0;
  if (maxClass === 1) stats.tk1 += 1;
  else if (maxClass === 2) stats.tk2 += 1;
  else if (maxClass === 3) stats.tk3 += 1;

  if (rec.emp <= 1) stats.solo += 1;
  else if (rec.emp <= 9) stats.small += 1;
  else if (rec.emp <= 49) stats.medium += 1;
  else stats.large += 1;
}

function compareContractors(a: ContractorRecord, b: ContractorRecord): number {
  if (a.isApproved !== b.isApproved) return a.isApproved ? -1 : 1;
  const tkA = a.isApproved ? (a.sgSummary?.maxClass ?? 0) : 0;
  const tkB = b.isApproved ? (b.sgSummary?.maxClass ?? 0) : 0;
  if (tkA !== tkB) return tkB - tkA;
  if (a.emp !== b.emp) return b.emp - a.emp;
  return a.name.localeCompare(b.name, 'nb-NO');
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function normalizeFallbackPlaceKey(rawPoststed: string): string {
  const upper = rawPoststed.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!upper) return '';
  const mapped = POSTSTED_TO_CITY_FALLBACK[upper];
  if (mapped) return mapped;
  return upper.replace(/\s+[SNØV]$/, '');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function fmtNum(n: number): string {
  return n.toLocaleString('nb-NO');
}

function extractLastmod(isoDate: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(isoDate.trim());
  if (match) return match[1];
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
}

function formatDateNb(isoDate: string): string {
  const lastmod = extractLastmod(isoDate);
  const [y, m, d] = lastmod.split('-');
  return `${d}.${m}.${y}`;
}

function formatCoord(n: number): string {
  return n.toFixed(4);
}

function mapUrl(params: {
  lat?: number;
  lng?: number;
  z?: number;
  cat?: CategoryId;
  sg?: boolean;
  tk?: 1 | 2 | 3;
  mva?: boolean;
  org?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.lat !== undefined && params.lng !== undefined) {
    sp.set('lat', formatCoord(params.lat));
    sp.set('lng', formatCoord(params.lng));
    sp.set('z', String(params.z ?? 11));
  }
  if (params.cat !== undefined) sp.set('cat', String(params.cat));
  if (params.sg) sp.set('sg', '1');
  if (params.tk) sp.set('tk', String(params.tk));
  if (params.mva) sp.set('mva', '1');
  if (params.org) sp.set('org', params.org);
  const qs = sp.toString();
  return qs ? `/?${qs}` : '/';
}

const SHARED_STYLES = `
  :root {
    --bg: #f8fafc;
    --surface: #ffffff;
    --ink: #0f172a;
    --muted: #475569;
    --border: #e2e8f0;
    --accent: #2563eb;
    --accent-hover: #1d4ed8;
    --gold: #d97706;
    --gold-bg: #fffbeb;
    --gold-border: #fde68a;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.6;
  }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .site-header {
    background: #0f172a;
    color: #f8fafc;
    border-bottom: 1px solid rgba(148, 163, 184, 0.2);
  }
  .header-inner {
    max-width: 1080px;
    margin: 0 auto;
    padding: 14px 20px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    color: #fff;
    font-weight: 700;
    font-size: 1rem;
    text-decoration: none;
  }
  .brand:hover { text-decoration: none; opacity: 0.92; }
  .top-nav {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
    font-size: 0.9rem;
  }
  .top-nav a { color: #cbd5e1; font-weight: 500; }
  .top-nav a:hover { color: #fff; text-decoration: none; }
  .top-nav a.nav-cta {
    background: #f59e0b;
    color: #0f172a;
    font-weight: 700;
    padding: 7px 14px;
    border-radius: 8px;
  }
  .top-nav a.nav-cta:hover { background: #fbbf24; }
  .container {
    max-width: 1080px;
    margin: 0 auto;
    padding: 28px 20px 56px;
  }
  .breadcrumbs {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 0.85rem;
    color: var(--muted);
    margin-bottom: 18px;
  }
  .hero {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 28px;
    margin-bottom: 24px;
  }
  .hero h1 {
    margin: 0 0 10px;
    font-size: clamp(1.6rem, 3.2vw, 2.25rem);
    line-height: 1.2;
    letter-spacing: -0.02em;
  }
  .hero p {
    margin: 0;
    color: var(--muted);
    max-width: 760px;
    font-size: 1.02rem;
  }
  .cta-row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 20px;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 10px 16px;
    border-radius: 10px;
    font-size: 0.92rem;
    font-weight: 600;
    text-decoration: none;
    border: 1px solid transparent;
  }
  .btn:hover { text-decoration: none; }
  .btn-primary {
    background: var(--accent);
    color: #fff;
  }
  .btn-primary:hover { background: var(--accent-hover); }
  .btn-gold {
    background: var(--gold-bg);
    color: #92400e;
    border-color: var(--gold-border);
  }
  .btn-gold:hover { background: #fef3c7; }
  .btn-secondary {
    background: #f1f5f9;
    color: var(--ink);
    border-color: var(--border);
  }
  .btn-secondary:hover { background: #e2e8f0; }
  .stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
    margin-bottom: 28px;
  }
  .stat-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 16px;
  }
  .stat-label {
    font-size: 0.8rem;
    color: var(--muted);
    font-weight: 500;
  }
  .stat-value {
    font-size: 1.55rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    margin-top: 4px;
    color: var(--ink);
  }
  .stat-sub {
    font-size: 0.78rem;
    color: var(--muted);
    margin-top: 2px;
  }
  section.block {
    margin-bottom: 32px;
  }
  section.block h2 {
    margin: 0 0 14px;
    font-size: 1.35rem;
    letter-spacing: -0.01em;
  }
  section.block h3 {
    margin: 20px 0 8px;
    font-size: 1.08rem;
  }
  .card-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 12px;
  }
  .card {
    display: block;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 16px;
    color: var(--ink);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .card:hover {
    text-decoration: none;
    border-color: #94a3b8;
    box-shadow: 0 4px 12px rgba(15, 23, 42, 0.06);
  }
  .card-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;
    font-size: 1rem;
    margin-bottom: 4px;
  }
  .cat-dot {
    width: 11px;
    height: 11px;
    border-radius: 999px;
    flex-shrink: 0;
    display: inline-block;
  }
  .card-meta {
    font-size: 0.84rem;
    color: var(--muted);
  }
  .card-desc {
    font-size: 0.86rem;
    color: var(--muted);
    margin-top: 8px;
  }
  .table-wrap {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
    min-width: 600px;
  }
  th, td {
    text-align: left;
    padding: 11px 14px;
    border-bottom: 1px solid var(--border);
    vertical-align: middle;
  }
  th {
    background: #f8fafc;
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    font-weight: 700;
  }
  tr:last-child td { border-bottom: none; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.84rem; }
  .badge-sg {
    display: inline-block;
    background: var(--gold-bg);
    color: #92400e;
    border: 1px solid var(--gold-border);
    font-size: 0.76rem;
    font-weight: 700;
    padding: 2px 8px;
    border-radius: 999px;
    white-space: nowrap;
  }
  .chip-list {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 6px 12px;
    font-size: 0.86rem;
    color: var(--ink);
  }
  .chip:hover { text-decoration: none; border-color: #94a3b8; }
  .chip-count {
    font-size: 0.76rem;
    color: var(--muted);
    font-weight: 600;
  }
  .article-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 28px;
  }
  .article-card p, .article-card li { color: #334155; }
  .article-card ul, .article-card ol { padding-left: 20px; }
  .article-card li { margin-bottom: 6px; }
  .faq-item {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 16px 18px;
    margin-bottom: 10px;
  }
  .faq-item h3 { margin: 0 0 6px; font-size: 1rem; }
  .faq-item p { margin: 0; font-size: 0.94rem; color: var(--muted); }
  .site-footer {
    border-top: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    font-size: 0.82rem;
    padding: 24px 20px;
  }
  .footer-inner {
    max-width: 1080px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .footer-links {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
  }
  .note {
    font-size: 0.84rem;
    color: var(--muted);
    margin-top: 10px;
  }
`;

const BRAND_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="28" height="28" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#1e293b"/><path d="M32 10c-10.5 0-19 8-19 18 0 12.6 14.5 23.6 17.8 25.9.7.5 1.7.5 2.4 0C36.5 51.6 51 40.6 51 28c0-10-8.5-18-19-18z" fill="#f59e0b"/><path d="M29.4 18.8c0-.7.6-1.3 1.3-1.3h2.6c.7 0 1.3.6 1.3 1.3v1.6c4.2 1.1 7.3 4.8 7.5 9.3l.9.6c.6.4 1 1 1 1.8 0 .9-.6 1.7-1.4 2l-2.3.9c-.4.2-.8.3-1.3.3H25c-.5 0-.9-.1-1.3-.3l-2.3-.9c-.8-.3-1.4-1.1-1.4-2 0-.8.4-1.4 1-1.8l.9-.6c.2-4.5 3.3-8.2 7.5-9.3v-1.6z" fill="#ffffff"/></svg>`;

function renderLayout(opts: {
  siteOrigin: string;
  routePath: string;
  title: string;
  description: string;
  generatedAt: string;
  breadcrumbs: BreadcrumbItem[];
  jsonLd: unknown[];
  bodyHtml: string;
}): string {
  const canonicalUrl = `${opts.siteOrigin}${opts.routePath}`;
  const ogImageUrl = `${opts.siteOrigin}/og-image.png`;
  const formattedDate = formatDateNb(opts.generatedAt);

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: opts.breadcrumbs.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };

  const jsonLdScripts = [breadcrumbSchema, ...opts.jsonLd]
    .map((schema) => `<script type="application/ld+json">${safeJsonLd(schema)}</script>`)
    .join('\n    ');

  const breadcrumbNav =
    opts.breadcrumbs.length > 1
      ? `<nav class="breadcrumbs" aria-label="Brødsmulesti">${opts.breadcrumbs
          .map((item, idx) => {
            const isLast = idx === opts.breadcrumbs.length - 1;
            const relPath = item.url.startsWith(opts.siteOrigin)
              ? item.url.slice(opts.siteOrigin.length) || '/'
              : item.url;
            return isLast
              ? `<span aria-current="page">${escapeHtml(item.name)}</span>`
              : `<a href="${escapeHtml(relPath)}">${escapeHtml(item.name)}</a><span aria-hidden="true">/</span>`;
          })
          .join('')}</nav>`
      : '';

  return `<!doctype html>
<html lang="nb">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0f172a" />
    <title>${escapeHtml(opts.title)}</title>
    <meta name="description" content="${escapeHtml(opts.description)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="nb_NO" />
    <meta property="og:site_name" content="${escapeHtml(SITE_NAME_NO)}" />
    <meta property="og:title" content="${escapeHtml(opts.title)}" />
    <meta property="og:description" content="${escapeHtml(opts.description)}" />
    <meta property="og:url" content="${escapeHtml(canonicalUrl)}" />
    <meta property="og:image" content="${escapeHtml(ogImageUrl)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(opts.title)}" />
    <meta name="twitter:description" content="${escapeHtml(opts.description)}" />
    <meta name="twitter:image" content="${escapeHtml(ogImageUrl)}" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="stylesheet" href="/seo.css" />
    ${jsonLdScripts}
  </head>
  <body>
    <header class="site-header">
      <div class="header-inner">
        <a class="brand" href="/">
          ${BRAND_SVG}
          <span>${escapeHtml(SITE_NAME_NO)}</span>
        </a>
        <nav class="top-nav" aria-label="Hovedmeny">
          <a href="/fag/">Fagkategorier</a>
          <a href="/steder/">Steder</a>
          <a href="/guider/sentral-godkjenning/">Sentral godkjenning</a>
          <a href="/guider/sjekk-entreprenor/">Sjekkliste</a>
          <a class="nav-cta" href="/">Åpne kartet</a>
        </nav>
      </div>
    </header>
    <main class="container">
      ${breadcrumbNav}
      ${opts.bodyHtml}
    </main>
    <footer class="site-footer">
      <div class="footer-inner">
        <div class="footer-links">
          <a href="/">Interaktivt kart</a>
          <a href="/fag/">Fagkategorier</a>
          <a href="/steder/">Steder</a>
          <a href="/guider/sentral-godkjenning/">Guide: Sentral godkjenning</a>
          <a href="/guider/sjekk-entreprenor/">Guide: Sjekk entreprenør</a>
          <a href="https://github.com/eliassan/norsk-entreprenor-kart#data-freshness--privacy" target="_blank" rel="noopener noreferrer">Personvern &amp; utmelding</a>
        </div>
        <div>
          Data: <a href="https://data.brreg.no" target="_blank" rel="noopener noreferrer">Brønnøysundregistrene</a> (<a href="https://data.norge.no/nlod/no/2.0" target="_blank" rel="noopener noreferrer">NLOD 2.0</a>),
          <a href="https://www.geonorge.no" target="_blank" rel="noopener noreferrer">Kartverket / Geonorge</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>),
          Datakilde: <a href="https://sgregister.dibk.no" target="_blank" rel="noopener noreferrer">DiBK</a> (hentet ${escapeHtml(formattedDate)}, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>).
          Gateadresser for enkeltpersonforetak vises aldri.
        </div>
      </div>
    </footer>
  </body>
</html>
`;
}

function renderStatsGrid(stats: AggStats): string {
  const sgPct = stats.total > 0 ? Math.round((stats.approved / stats.total) * 100) : 0;
  const mvaPct = stats.total > 0 ? Math.round((stats.mva / stats.total) * 100) : 0;
  return `<div class="stats-grid">
    <div class="stat-card">
      <div class="stat-label">Registrerte bedrifter</div>
      <div class="stat-value">${fmtNum(stats.total)}</div>
      <div class="stat-sub">Aktive i Brreg (NACE 41–43)</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Sentral godkjenning</div>
      <div class="stat-value">${fmtNum(stats.approved)}</div>
      <div class="stat-sub">${sgPct}% med gyldig DiBK-godkjenning</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">MVA-registrerte</div>
      <div class="stat-value">${fmtNum(stats.mva)}</div>
      <div class="stat-sub">${mvaPct}% av utvalget</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Tiltaksklasse 1 / 2 / 3</div>
      <div class="stat-value">${fmtNum(stats.tk1)} / ${fmtNum(stats.tk2)} / ${fmtNum(stats.tk3)}</div>
      <div class="stat-sub">Høyeste godkjente klasse</div>
    </div>
  </div>`;
}

function renderCompanyTable(records: readonly ContractorRecord[], showCategory: boolean): string {
  if (records.length === 0) {
    return '<p class="note">Ingen registrerte bedrifter å vise i dette utvalget.</p>';
  }
  const rows = records
    .map((rec) => {
      const cat = CATEGORY_BY_ID[rec.cat];
      const place = formatNorwegianPlaceName(rec.poststed);
      const empText = rec.emp > 0 ? `${fmtNum(rec.emp)}` : '0 / solo';
      const sgCell = rec.isApproved
        ? `<span class="badge-sg">SG${rec.sgSummary?.maxClass ? ` · tk ${rec.sgSummary.maxClass}` : ''}</span>`
        : '—';
      const href = mapUrl({ lat: rec.lat, lng: rec.lon, z: 14, org: rec.orgnr });
      return `<tr>
        <td><strong>${escapeHtml(rec.name)}</strong></td>
        ${showCategory ? `<td>${escapeHtml(cat.label.no)}</td>` : ''}
        <td class="mono">${escapeHtml(rec.orgnr)}</td>
        <td>${escapeHtml(place || '—')}</td>
        <td>${escapeHtml(empText)}</td>
        <td>${sgCell}</td>
        <td><a href="${escapeHtml(href)}">Vis på kart</a></td>
      </tr>`;
    })
    .join('\n');

  return `<div class="table-wrap">
    <table>
      <thead>
        <tr>
          <th>Bedrift</th>
          ${showCategory ? '<th>Fag</th>' : ''}
          <th>Org.nr</th>
          <th>Sted</th>
          <th>Ansatte</th>
          <th>Godkjenning</th>
          <th>Kart</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
      </tbody>
    </table>
  </div>`;
}

function renderSizeSummary(stats: AggStats): string {
  return `<p class="note">
    Fordeling etter størrelse: <strong>${fmtNum(stats.solo)}</strong> solo (0–1 ans.),
    <strong>${fmtNum(stats.small)}</strong> små (2–9 ans.),
    <strong>${fmtNum(stats.medium)}</strong> mellomstore (10–49 ans.),
    <strong>${fmtNum(stats.large)}</strong> store (50+ ans.).
  </p>`;
}

async function writeRouteHtml(distDir: string, routePath: string, html: string): Promise<void> {
  const clean = routePath.replace(/^\/+|\/+$/g, '');
  const targetDir = clean ? path.join(distDir, clean) : distDir;
  await mkdir(targetDir, { recursive: true });
  await writeFile(path.join(targetDir, 'index.html'), html, 'utf8');
}

async function loadDatasetFromDist(distDir: string): Promise<{
  dataset: ContractorsDataset;
  generatedAt: string;
}> {
  const dataDir = path.join(distDir, 'data');
  let meta: MetaManifest | null = null;
  try {
    const rawMeta = await readFile(path.join(dataDir, 'meta.json'), 'utf8');
    const parsed = JSON.parse(rawMeta) as Partial<MetaManifest>;
    if (parsed && typeof parsed.dataFile === 'string' && parsed.dataFile.length > 0) {
      meta = parsed as MetaManifest;
    }
  } catch {
    meta = null;
  }

  const dataFile = meta?.dataFile ?? 'mock-contractors.json';
  const rawDataset = await readFile(path.join(dataDir, dataFile), 'utf8');
  const dataset = JSON.parse(rawDataset) as ContractorsDataset;
  return {
    dataset,
    generatedAt: meta?.generatedAt ?? dataset.generatedAt ?? new Date().toISOString(),
  };
}

export async function generateSeoSite(options: GenerateSeoOptions = {}): Promise<GenerateSeoResult> {
  const distDir = options.distDir ?? DEFAULT_DIST_DIR;
  const siteOrigin = (options.siteOrigin ?? SITE_ORIGIN).replace(/\/+$/, '');
  const minPlaceCount = options.minPlaceCount ?? 30;
  const maxPlaces = options.maxPlaces ?? 150;
  const maxComboCities = options.maxComboCities ?? 40;
  const minComboCount = options.minComboCount ?? 5;

  const { dataset, generatedAt } = await loadDatasetFromDist(distDir);
  await mkdir(distDir, { recursive: true });
  await writeFile(path.join(distDir, 'seo.css'), `${SHARED_STYLES.trim()}\n`, 'utf8');
  const lastmod = extractLastmod(generatedAt);
  const hasKommuner =
    Array.isArray(dataset.kommuner) &&
    Array.isArray(dataset.kommuneIdx) &&
    dataset.kommuneIdx.length === dataset.count;

  const globalStats = createEmptyStats();
  const tradeMap = new Map<CategoryId, TradeAggregate>();
  for (const cat of CATEGORIES) {
    tradeMap.set(cat.id, {
      cat: cat.id,
      stats: createEmptyStats(),
      topApproved: [],
      placeCounts: new Map(),
    });
  }

  const placeMap = new Map<string, PlaceAggregate>();
  const slugToKey = new Map<string, string>();

  for (let i = 0; i < dataset.count; i += 1) {
    const rec = unpackContractor(dataset, i);
    recordStats(globalStats, rec);

    const trade = tradeMap.get(rec.cat)!;
    recordStats(trade.stats, rec);
    if (rec.isApproved) {
      trade.topApproved.push(rec);
    }

    const rawPlaceKey = hasKommuner
      ? (rec.kommune?.trim().toUpperCase() || normalizeFallbackPlaceKey(rec.poststed))
      : normalizeFallbackPlaceKey(rec.poststed);
    if (!rawPlaceKey) continue;

    const slug = slugifyNorwegian(rawPlaceKey);
    if (!slug) continue;

    // Avoid slug collisions between distinct raw strings by merging under the canonical slug
    const canonicalKey = slugToKey.get(slug) ?? rawPlaceKey;
    if (!slugToKey.has(slug)) {
      slugToKey.set(slug, canonicalKey);
    }

    let place = placeMap.get(canonicalKey);
    if (!place) {
      place = {
        key: canonicalKey,
        slug,
        name: formatNorwegianPlaceName(canonicalKey),
        stats: createEmptyStats(),
        lats: [],
        lons: [],
        lat: rec.lat,
        lon: rec.lon,
        records: [],
        byCategory: new Map(),
      };
      placeMap.set(canonicalKey, place);
    }

    recordStats(place.stats, rec);
    place.lats.push(rec.lat);
    place.lons.push(rec.lon);
    place.records.push(rec);

    let catBucket = place.byCategory.get(rec.cat);
    if (!catBucket) {
      catBucket = { stats: createEmptyStats(), records: [] };
      place.byCategory.set(rec.cat, catBucket);
    }
    recordStats(catBucket.stats, rec);
    catBucket.records.push(rec);

    let tradePlace = trade.placeCounts.get(canonicalKey);
    if (!tradePlace) {
      tradePlace = { place, total: 0, approved: 0 };
      trade.placeCounts.set(canonicalKey, tradePlace);
    }
    tradePlace.total += 1;
    if (rec.isApproved) tradePlace.approved += 1;
  }

  for (const place of placeMap.values()) {
    place.lat = computeMedian(place.lats);
    place.lon = computeMedian(place.lons);
    place.records.sort(compareContractors);
    for (const bucket of place.byCategory.values()) {
      bucket.records.sort(compareContractors);
    }
  }

  for (const trade of tradeMap.values()) {
    trade.topApproved.sort(compareContractors);
  }

  const allPlacesSorted = Array.from(placeMap.values()).sort(
    (a, b) => b.stats.total - a.stats.total || a.name.localeCompare(b.name, 'nb-NO')
  );
  const selectedPlaces = allPlacesSorted
    .filter((p) => p.stats.total >= minPlaceCount)
    .slice(0, maxPlaces);
  const comboCities = selectedPlaces.slice(0, maxComboCities);
  const comboCitySlugs = new Set(comboCities.map((p) => p.slug));

  const generatedComboRoutes = new Set<string>();
  for (const place of comboCities) {
    for (const cat of CATEGORIES) {
      const bucket = place.byCategory.get(cat.id);
      if (bucket && bucket.stats.total >= minComboCount) {
        generatedComboRoutes.add(`/sted/${place.slug}/${CATEGORY_SEO[cat.id].slug}/`);
      }
    }
  }

  const sitemapEntries: SitemapEntry[] = [
    {
      loc: `${siteOrigin}/`,
      lastmod,
      changefreq: 'weekly',
      priority: '1.0',
    },
  ];

  const writeAndRegister = async (
    routePath: string,
    html: string,
    priority: string,
    changefreq: 'weekly' | 'monthly' = 'weekly'
  ) => {
    await writeRouteHtml(distDir, routePath, html);
    sitemapEntries.push({
      loc: `${siteOrigin}${routePath}`,
      lastmod,
      changefreq,
      priority,
    });
  };

  // 1. /fag/ hub
  {
    const routePath = '/fag/';
    const tradeCards = CATEGORIES.map((cat) => {
      const seo = CATEGORY_SEO[cat.id];
      const agg = tradeMap.get(cat.id)!;
      return `<a class="card" href="/fag/${seo.slug}/">
        <div class="card-title">
          <span class="cat-dot" style="background:${cat.color}"></span>
          <span>${escapeHtml(cat.label.no)}</span>
        </div>
        <div class="card-meta">${fmtNum(agg.stats.total)} bedrifter · ${fmtNum(agg.stats.approved)} med Sentral godkjenning</div>
        <div class="card-desc">${escapeHtml(seo.description)}</div>
      </a>`;
    }).join('\n');

    const topPlaceLinks = selectedPlaces
      .slice(0, 24)
      .map(
        (p) =>
          `<li><a class="chip" href="/sted/${p.slug}/">${escapeHtml(p.name)} <span class="chip-count">${fmtNum(p.stats.total)}</span></a></li>`
      )
      .join('\n');

    const html = renderLayout({
      siteOrigin,
      routePath,
      title: `Fagkategorier – ${SITE_NAME_NO}`,
      description: `Bla gjennom ${fmtNum(globalStats.total)} norske bygg-, anleggs- og håndverksbedrifter fordelt på 9 fagkategorier, med oversikt over Sentral godkjenning.`,
      generatedAt,
      breadcrumbs: [
        { name: 'Kart', url: `${siteOrigin}/` },
        { name: 'Fagkategorier', url: `${siteOrigin}${routePath}` },
      ],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: 'Fagkategorier i Norsk Entreprenørkart',
          url: `${siteOrigin}${routePath}`,
          inLanguage: 'nb-NO',
        },
      ],
      bodyHtml: `
        <div class="hero">
          <h1>Fagkategorier for bygg og anlegg</h1>
          <p>Utforsk ${fmtNum(globalStats.total)} aktive norske entreprenører og håndverksbedrifter (NACE 41–43) fordelt på 9 hovedfag. ${fmtNum(globalStats.approved)} bedrifter har gyldig Sentral godkjenning fra DiBK.</p>
          <div class="cta-row">
            <a class="btn btn-primary" href="/">Åpne det interaktive kartet</a>
            <a class="btn btn-gold" href="/?sg=1">Kun med Sentral godkjenning</a>
            <a class="btn btn-secondary" href="/steder/">Bla etter sted</a>
          </div>
        </div>
        <section class="block">
          <h2>Velg fagområde</h2>
          <div class="card-grid">${tradeCards}</div>
        </section>
        ${
          selectedPlaces.length > 0
            ? `<section class="block">
                <h2>Populære byer og kommuner</h2>
                <ul class="chip-list">${topPlaceLinks}</ul>
                <p class="note"><a href="/steder/">Se alle ${fmtNum(selectedPlaces.length)} stedsoversikter →</a></p>
              </section>`
            : ''
        }
        <section class="block">
          <h2>Nyttige guider</h2>
          <div class="card-grid">
            <a class="card" href="/guider/sentral-godkjenning/">
              <div class="card-title">Hva er Sentral godkjenning?</div>
              <div class="card-desc">Forstå tiltaksklasse 1, 2 og 3, godkjenningsområder og hvordan du sjekker DiBK-status.</div>
            </a>
            <a class="card" href="/guider/sjekk-entreprenor/">
              <div class="card-title">Sjekk entreprenør før kontrakt</div>
              <div class="card-desc">6 konkrete steg for å kontrollere håndverkeren i offentlige registre før du signerer.</div>
            </a>
          </div>
        </section>
      `,
    });
    await writeAndRegister(routePath, html, '0.9');
  }

  // 2. /fag/<trade-slug>/ (9 pages)
  let tradePageCount = 0;
  for (const cat of CATEGORIES) {
    const seo = CATEGORY_SEO[cat.id];
    const agg = tradeMap.get(cat.id)!;
    const routePath = `/fag/${seo.slug}/`;
    const topPlacesForTrade = Array.from(agg.placeCounts.values())
      .sort((a, b) => b.total - a.total || a.place.name.localeCompare(b.place.name, 'nb-NO'))
      .slice(0, 30);

    const placeChips = topPlacesForTrade
      .map((entry) => {
        const comboRoute = `/sted/${entry.place.slug}/${seo.slug}/`;
        const href =
          comboCitySlugs.has(entry.place.slug) && generatedComboRoutes.has(comboRoute)
            ? comboRoute
            : mapUrl({ lat: entry.place.lat, lng: entry.place.lon, z: 11, cat: cat.id });
        return `<li><a class="chip" href="${escapeHtml(href)}">${escapeHtml(entry.place.name)} <span class="chip-count">${fmtNum(entry.total)}</span></a></li>`;
      })
      .join('\n');

    const otherTrades = CATEGORIES.filter((c) => c.id !== cat.id)
      .map(
        (c) =>
          `<li><a class="chip" href="/fag/${CATEGORY_SEO[c.id].slug}/">${escapeHtml(c.label.no)}</a></li>`
      )
      .join('\n');

    const featured = agg.topApproved.slice(0, 25);

    const html = renderLayout({
      siteOrigin,
      routePath,
      title: `${cat.label.no} – ${fmtNum(agg.stats.total)} bedrifter i Norge | ${SITE_NAME_NO}`,
      description: `${seo.description} Se ${fmtNum(agg.stats.total)} registrerte ${seo.shortPlural}, hvorav ${fmtNum(agg.stats.approved)} med Sentral godkjenning.`,
      generatedAt,
      breadcrumbs: [
        { name: 'Kart', url: `${siteOrigin}/` },
        { name: 'Fagkategorier', url: `${siteOrigin}/fag/` },
        { name: cat.label.no, url: `${siteOrigin}${routePath}` },
      ],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `${cat.label.no} i Norge`,
          description: seo.description,
          url: `${siteOrigin}${routePath}`,
          inLanguage: 'nb-NO',
        },
      ],
      bodyHtml: `
        <div class="hero">
          <h1>${escapeHtml(cat.label.no)} i Norge</h1>
          <p>${escapeHtml(seo.description)} Omfatter typisk ${escapeHtml(seo.searchTerms)} (${escapeHtml(seo.naceSummary)}).</p>
          <div class="cta-row">
            <a class="btn btn-primary" href="${escapeHtml(mapUrl({ cat: cat.id }))}">Vis alle ${fmtNum(agg.stats.total)} i kartet</a>
            <a class="btn btn-gold" href="${escapeHtml(mapUrl({ cat: cat.id, sg: true }))}">Kun med Sentral godkjenning (${fmtNum(agg.stats.approved)})</a>
          </div>
        </div>
        ${renderStatsGrid(agg.stats)}
        ${renderSizeSummary(agg.stats)}
        <section class="block">
          <h2>Finn ${escapeHtml(seo.shortPlural)} lokalt</h2>
          <ul class="chip-list">${placeChips}</ul>
        </section>
        <section class="block">
          <h2>Utvalgte bedrifter med Sentral godkjenning</h2>
          ${renderCompanyTable(featured, false)}
          <p class="note">Viser inntil 25 godkjente bedrifter sortert etter tiltaksklasse og antall ansatte. Bruk det interaktive kartet for å se hele listen og filtrere lokalt.</p>
        </section>
        <section class="block">
          <h2>Ofte stilte spørsmål</h2>
          <div class="faq-item">
            <h3>Hvor mange ${escapeHtml(seo.shortPlural)} har Sentral godkjenning?</h3>
            <p>Per ${escapeHtml(formatDateNb(generatedAt))} er ${fmtNum(agg.stats.approved)} av ${fmtNum(agg.stats.total)} registrerte bedrifter i kategorien ${escapeHtml(cat.label.no)} oppført med gyldig Sentral godkjenning i DiBK-registeret.</p>
          </div>
          <div class="faq-item">
            <h3>Hvordan velger jeg riktig tiltaksklasse?</h3>
            <p>Tiltaksklasse 1–3 beskriver kompleksiteten og konsekvensen av feil i byggeprosjektet. Les vår <a href="/guider/sentral-godkjenning/">guide til Sentral godkjenning</a> for en enkel forklaring.</p>
          </div>
        </section>
        <section class="block">
          <h2>Andre fagkategorier</h2>
          <ul class="chip-list">${otherTrades}</ul>
        </section>
      `,
    });
    await writeAndRegister(routePath, html, '0.9');
    tradePageCount += 1;
  }

  // 3. /steder/ hub
  {
    const routePath = '/steder/';
    const highlightCards = selectedPlaces
      .slice(0, 18)
      .map(
        (p) => `<a class="card" href="/sted/${p.slug}/">
          <div class="card-title">${escapeHtml(p.name)}</div>
          <div class="card-meta">${fmtNum(p.stats.total)} bedrifter · ${fmtNum(p.stats.approved)} godkjente</div>
        </a>`
      )
      .join('\n');

    const alphaPlaces = [...selectedPlaces].sort((a, b) => a.name.localeCompare(b.name, 'nb-NO'));
    const alphaChips = alphaPlaces
      .map(
        (p) =>
          `<li><a class="chip" href="/sted/${p.slug}/">${escapeHtml(p.name)} <span class="chip-count">${fmtNum(p.stats.total)}</span></a></li>`
      )
      .join('\n');

    const html = renderLayout({
      siteOrigin,
      routePath,
      title: `Entreprenører etter sted og kommune – ${SITE_NAME_NO}`,
      description: `Oversikt over lokale bygg-, anleggs- og håndverksbedrifter i ${fmtNum(selectedPlaces.length)} norske byer og kommuner.`,
      generatedAt,
      breadcrumbs: [
        { name: 'Kart', url: `${siteOrigin}/` },
        { name: 'Steder', url: `${siteOrigin}${routePath}` },
      ],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: 'Entreprenører etter sted og kommune i Norge',
          url: `${siteOrigin}${routePath}`,
          inLanguage: 'nb-NO',
        },
      ],
      bodyHtml: `
        <div class="hero">
          <h1>Entreprenører etter sted og kommune</h1>
          <p>Velg en by eller kommune for å se antall lokale håndverksbedrifter, Sentral godkjenning, fordeling per fag og direkte lenke inn i kartet.</p>
          <div class="cta-row">
            <a class="btn btn-primary" href="/">Søk i hele Norge på kart</a>
            <a class="btn btn-secondary" href="/fag/">Bla etter fagkategori</a>
          </div>
        </div>
        <section class="block">
          <h2>Største områder</h2>
          <div class="card-grid">${highlightCards}</div>
        </section>
        <section class="block">
          <h2>Alle ${fmtNum(alphaPlaces.length)} stedsoversikter (A–Å)</h2>
          <ul class="chip-list">${alphaChips}</ul>
        </section>
      `,
    });
    await writeAndRegister(routePath, html, '0.9');
  }

  // 4. /sted/<place-slug>/ pages
  let placePageCount = 0;
  for (const place of selectedPlaces) {
    const routePath = `/sted/${place.slug}/`;
    const tradeCards = CATEGORIES.map((cat) => {
      const seo = CATEGORY_SEO[cat.id];
      const bucket = place.byCategory.get(cat.id);
      const count = bucket?.stats.total ?? 0;
      if (count === 0) return '';
      const approved = bucket?.stats.approved ?? 0;
      const comboRoute = `/sted/${place.slug}/${seo.slug}/`;
      const href = generatedComboRoutes.has(comboRoute)
        ? comboRoute
        : mapUrl({ lat: place.lat, lng: place.lon, z: 11, cat: cat.id });
      return `<a class="card" href="${escapeHtml(href)}">
        <div class="card-title">
          <span class="cat-dot" style="background:${cat.color}"></span>
          <span>${escapeHtml(cat.label.no)}</span>
        </div>
        <div class="card-meta">${fmtNum(count)} bedrifter · ${fmtNum(approved)} godkjente</div>
      </a>`;
    })
      .filter(Boolean)
      .join('\n');

    const featured = place.records.slice(0, 25);

    const html = renderLayout({
      siteOrigin,
      routePath,
      title: `Entreprenører og håndverkere i ${place.name} (${fmtNum(place.stats.total)}) – ${SITE_NAME_NO}`,
      description: `Finn ${fmtNum(place.stats.total)} registrerte bygg-, anleggs- og håndverksbedrifter i ${place.name}, hvorav ${fmtNum(place.stats.approved)} har Sentral godkjenning. Utforsk kart og filtrer per fag.`,
      generatedAt,
      breadcrumbs: [
        { name: 'Kart', url: `${siteOrigin}/` },
        { name: 'Steder', url: `${siteOrigin}/steder/` },
        { name: place.name, url: `${siteOrigin}${routePath}` },
      ],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: `Entreprenører og håndverkere i ${place.name}`,
          url: `${siteOrigin}${routePath}`,
          inLanguage: 'nb-NO',
        },
      ],
      bodyHtml: `
        <div class="hero">
          <h1>Entreprenører og håndverkere i ${escapeHtml(place.name)}</h1>
          <p>Oversikt over ${fmtNum(place.stats.total)} aktive bygg-, anleggs- og håndverksbedrifter i ${escapeHtml(place.name)}. ${fmtNum(place.stats.approved)} har gyldig Sentral godkjenning fra DiBK.</p>
          <div class="cta-row">
            <a class="btn btn-primary" href="${escapeHtml(mapUrl({ lat: place.lat, lng: place.lon, z: 11 }))}">Åpne ${escapeHtml(place.name)} i kartet</a>
            <a class="btn btn-gold" href="${escapeHtml(mapUrl({ lat: place.lat, lng: place.lon, z: 11, sg: true }))}">Kun med Sentral godkjenning (${fmtNum(place.stats.approved)})</a>
          </div>
        </div>
        ${renderStatsGrid(place.stats)}
        ${renderSizeSummary(place.stats)}
        <section class="block">
          <h2>Bedrifter etter fag i ${escapeHtml(place.name)}</h2>
          <div class="card-grid">${tradeCards}</div>
        </section>
        <section class="block">
          <h2>Utvalgte bedrifter i ${escapeHtml(place.name)}</h2>
          ${renderCompanyTable(featured, true)}
          <p class="note">Viser inntil 25 bedrifter sortert etter Sentral godkjenning, tiltaksklasse og ansatte. Private gateadresser for enkeltpersonforetak vises ikke.</p>
        </section>
      `,
    });
    await writeAndRegister(routePath, html, '0.8');
    placePageCount += 1;
  }

  // 5. /sted/<place-slug>/<trade-slug>/ combo pages
  let comboPageCount = 0;
  for (const place of comboCities) {
    for (const cat of CATEGORIES) {
      const seo = CATEGORY_SEO[cat.id];
      const bucket = place.byCategory.get(cat.id);
      if (!bucket || bucket.stats.total < minComboCount) continue;

      const routePath = `/sted/${place.slug}/${seo.slug}/`;
      const featured = bucket.records.slice(0, 30);

      const siblingTrades = CATEGORIES.filter((other) => {
        if (other.id === cat.id) return false;
        return generatedComboRoutes.has(`/sted/${place.slug}/${CATEGORY_SEO[other.id].slug}/`);
      })
        .map(
          (other) =>
            `<li><a class="chip" href="/sted/${place.slug}/${CATEGORY_SEO[other.id].slug}/">${escapeHtml(other.label.no)} i ${escapeHtml(place.name)}</a></li>`
        )
        .join('\n');

      const schemaItems = featured.slice(0, 20);
      const itemList = {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: `${cat.label.no} i ${place.name}`,
        numberOfItems: schemaItems.length,
        itemListElement: schemaItems.map((rec, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: rec.name,
          url: `${siteOrigin}${mapUrl({ lat: rec.lat, lng: rec.lon, z: 14, org: rec.orgnr })}`,
        })),
      };

      const html = renderLayout({
        siteOrigin,
        routePath,
        title: `${cat.label.no} i ${place.name} (${fmtNum(bucket.stats.total)}) – ${SITE_NAME_NO}`,
        description: `Finn ${fmtNum(bucket.stats.total)} ${seo.shortPlural} i ${place.name}, hvorav ${fmtNum(bucket.stats.approved)} med Sentral godkjenning. Sammenlign bedrifter og åpne direkte i kartet.`,
        generatedAt,
        breadcrumbs: [
          { name: 'Kart', url: `${siteOrigin}/` },
          { name: 'Steder', url: `${siteOrigin}/steder/` },
          { name: place.name, url: `${siteOrigin}/sted/${place.slug}/` },
          { name: cat.label.no, url: `${siteOrigin}${routePath}` },
        ],
        jsonLd: [itemList],
        bodyHtml: `
          <div class="hero">
            <h1>${escapeHtml(cat.label.no)} i ${escapeHtml(place.name)}</h1>
            <p>${fmtNum(bucket.stats.total)} registrerte ${escapeHtml(seo.shortPlural)} i ${escapeHtml(place.name)} (${fmtNum(bucket.stats.approved)} med Sentral godkjenning). Søker du etter ${escapeHtml(seo.searchTerms)}? Bruk kartet for full oversikt og live Brreg-detaljer.</p>
            <div class="cta-row">
              <a class="btn btn-primary" href="${escapeHtml(mapUrl({ lat: place.lat, lng: place.lon, z: 11, cat: cat.id }))}">Vis i kartet</a>
              <a class="btn btn-gold" href="${escapeHtml(mapUrl({ lat: place.lat, lng: place.lon, z: 11, cat: cat.id, sg: true }))}">Kun Sentral godkjenning (${fmtNum(bucket.stats.approved)})</a>
              <a class="btn btn-secondary" href="/fag/${seo.slug}/">Hele Norge</a>
            </div>
          </div>
          ${renderStatsGrid(bucket.stats)}
          ${renderSizeSummary(bucket.stats)}
          <section class="block">
            <h2>Bedrifter i ${escapeHtml(place.name)}</h2>
            ${renderCompanyTable(featured, false)}
            <p class="note">Viser inntil 30 bedrifter sortert etter Sentral godkjenning, tiltaksklasse og ansatte. Private gateadresser for enkeltpersonforetak vises aldri.</p>
          </section>
          ${
            siblingTrades
              ? `<section class="block">
                  <h2>Flere fag i ${escapeHtml(place.name)}</h2>
                  <ul class="chip-list">${siblingTrades}</ul>
                </section>`
              : ''
          }
        `,
      });
      await writeAndRegister(routePath, html, '0.7');
      comboPageCount += 1;
    }
  }

  // 6. Evergreen guides hub & guides
  {
    const routePath = '/guider/';
    const html = renderLayout({
      siteOrigin,
      routePath,
      title: `Guider for valg av entreprenør – ${SITE_NAME_NO}`,
      description:
        'Praktiske guider om Sentral godkjenning, tiltaksklasse 1–3 og hvordan du sjekker entreprenør eller håndverker før du skriver kontrakt.',
      generatedAt,
      breadcrumbs: [
        { name: 'Kart', url: `${siteOrigin}/` },
        { name: 'Guider', url: `${siteOrigin}${routePath}` },
      ],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: 'Guider i Norsk Entreprenørkart',
          url: `${siteOrigin}${routePath}`,
          inLanguage: 'nb-NO',
        },
      ],
      bodyHtml: `
        <div class="hero">
          <h1>Guider for deg som skal velge entreprenør</h1>
          <p>Enkle, faktabaserte veiledninger som hjelper deg å forstå offentlige godkjenninger og kontrollere håndverkere i Brønnøysundregistrene og DiBK før du inngår kontrakt.</p>
          <div class="cta-row">
            <a class="btn btn-primary" href="/">Åpne det interaktive kartet</a>
            <a class="btn btn-gold" href="/?sg=1">Kun med Sentral godkjenning</a>
          </div>
        </div>
        <section class="block">
          <h2>Alle guider</h2>
          <div class="card-grid">
            <a class="card" href="/guider/sentral-godkjenning/">
              <div class="card-title">Hva er Sentral godkjenning og tiltaksklasse 1–3?</div>
              <div class="card-desc">Forstå tiltaksklasse 1, 2 og 3, funksjonene SØK, PRO, UTF og KONTROLL, og hvordan du sjekker DiBK-status.</div>
            </a>
            <a class="card" href="/guider/sjekk-entreprenor/">
              <div class="card-title">Slik sjekker du en entreprenør før kontrakt</div>
              <div class="card-desc">6 konkrete steg for å kontrollere bedriftens status, MVA-registrering, godkjenning og historikk.</div>
            </a>
          </div>
        </section>
      `,
    });
    await writeAndRegister(routePath, html, '0.9', 'monthly');
  }

  let guidePageCount = 0;

  // Guide 1: Sentral godkjenning & tiltaksklasse 1-3
  {
    const routePath = '/guider/sentral-godkjenning/';
    const faqEntries = [
      {
        q: 'Er Sentral godkjenning lovpålagt?',
        a: 'Nei, Sentral godkjenning er en frivillig kvalitetsordning administrert av Direktoratet for byggkvalitet (DiBK). Det gjør det imidlertid enklere å dokumentere seriøsitet og kvalifikasjoner i byggesaker.',
      },
      {
        q: 'Hva er forskjellen på tiltaksklasse 1, 2 og 3?',
        a: 'Tiltaksklasse 1 gjelder mindre og enkle tiltak som garasje, terrasse eller enebolig. Tiltaksklasse 2 gjelder middels komplekse bygg som flermannsboliger og mindre næringsbygg. Tiltaksklasse 3 gjelder store eller svært komplekse prosjekter med høy konsekvens ved feil.',
      },
      {
        q: 'Hvor ofte oppdateres godkjenningsstatus i Norsk Entreprenørkart?',
        a: `Registeret synkroniseres ukentlig direkte mot DiBK sitt åpne API. Per ${formatDateNb(generatedAt)} har ${fmtNum(globalStats.approved)} bedrifter i kartet gyldig Sentral godkjenning.`,
      },
    ];

    const html = renderLayout({
      siteOrigin,
      routePath,
      title: `Hva er Sentral godkjenning og tiltaksklasse 1–3? – ${SITE_NAME_NO}`,
      description: `Enkel guide til Sentral godkjenning fra DiBK, tiltaksklasse 1, 2 og 3, og funksjonene PRO, UTF, KONTROLL og SØK. Finn ${fmtNum(globalStats.approved)} godkjente bedrifter på kartet.`,
      generatedAt,
      breadcrumbs: [
        { name: 'Kart', url: `${siteOrigin}/` },
        { name: 'Guider', url: `${siteOrigin}/guider/` },
        { name: 'Sentral godkjenning', url: `${siteOrigin}${routePath}` },
      ],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: 'Hva er Sentral godkjenning og tiltaksklasse 1, 2 og 3?',
          dateModified: lastmod,
          inLanguage: 'nb-NO',
          mainEntityOfPage: `${siteOrigin}${routePath}`,
        },
        {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqEntries.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        },
      ],
      bodyHtml: `
        <div class="hero">
          <h1>Hva er Sentral godkjenning og tiltaksklasse 1, 2 og 3?</h1>
          <p>Sentral godkjenning er en offentlig kvalitetsordning fra Direktoratet for byggkvalitet (DiBK) som viser at et foretak har dokumentert kompetanse, rutiner og ordnede forhold. I Norsk Entreprenørkart finner du ${fmtNum(globalStats.approved)} godkjente bedrifter markert med gullring.</p>
          <div class="cta-row">
            <a class="btn btn-gold" href="/?sg=1">Vis alle godkjente i kartet</a>
            <a class="btn btn-secondary" href="/?sg=1&amp;tk=2">Tiltaksklasse 2+</a>
            <a class="btn btn-secondary" href="/?sg=1&amp;tk=3">Tiltaksklasse 3</a>
          </div>
        </div>
        <article class="article-card">
          <h2>Tiltaksklasse 1, 2 og 3 forklart enkelt</h2>
          <ul>
            <li><strong>Tiltaksklasse 1</strong> (${fmtNum(globalStats.tk1)} bedrifter som høyeste klasse): Tiltak med liten kompleksitet og liten konsekvens ved feil – for eksempel enebolig, tilbygg, garasje og enklere grunnarbeid.</li>
            <li><strong>Tiltaksklasse 2</strong> (${fmtNum(globalStats.tk2)} bedrifter): Middels komplekse prosjekter, som flermannsboliger, rekkehus og mindre næringsbygg.</li>
            <li><strong>Tiltaksklasse 3</strong> (${fmtNum(globalStats.tk3)} bedrifter): Store eller teknisk krevende bygg og anlegg der feil kan få store konsekvenser for helse, miljø og sikkerhet.</li>
          </ul>
          <h2>Hva betyr SØK, PRO, UTF og KONTROLL?</h2>
          <ul>
            <li><strong>SØK</strong> – Ansvarlig søker: håndterer byggesøknad og dialog med kommunen.</li>
            <li><strong>PRO</strong> – Ansvarlig prosjekterende: utarbeider tegninger, beregninger og tekniske løsninger.</li>
            <li><strong>UTF</strong> – Ansvarlig utførende: selve byggearbeidet på plassen.</li>
            <li><strong>KONTROLL</strong> – Uavhengig kontrollør: etterprøver at krav i TEK17 er oppfylt.</li>
          </ul>
          <p class="note">Tips: En bedrift kan være godkjent for én funksjon (f.eks. UTF) uten å være godkjent for andre. Klikk på bedriften i kartet for å se lagrede godkjenningsområder og lenke videre til DiBK.</p>
        </article>
        <section class="block" style="margin-top:28px;">
          <h2>Ofte stilte spørsmål</h2>
          ${faqEntries
            .map(
              (item) =>
                `<div class="faq-item"><h3>${escapeHtml(item.q)}</h3><p>${escapeHtml(item.a)}</p></div>`
            )
            .join('\n')}
        </section>
      `,
    });
    await writeAndRegister(routePath, html, '0.9', 'monthly');
    guidePageCount += 1;
  }

  // Guide 2: Slik sjekker du en entreprenør
  {
    const routePath = '/guider/sjekk-entreprenor/';
    const faqEntries = [
      {
        q: 'Bør jeg alltid sjekke om bedriften er MVA-registrert?',
        a: 'Alle næringsdrivende med omsetning over 50 000 kr i løpet av 12 måneder skal normalt være registrert i Merverdiavgiftsregisteret. Å sjekke MVA-status er et enkelt første kontrollpunkt mot useriøse aktører.',
      },
      {
        q: 'Hvilken lov gjelder når jeg hyrer håndverker privat?',
        a: 'Ved oppussing, reparasjon og mindre arbeider gjelder håndverkertjenesteloven. Ved oppføring av ny bolig eller fritidsbolig gjelder bustadoppføringslova. Bruk alltid skriftlig kontrakt.',
      },
    ];

    const html = renderLayout({
      siteOrigin,
      routePath,
      title: `Slik sjekker du en entreprenør før du skriver kontrakt – ${SITE_NAME_NO}`,
      description: 'Praktisk sjekkliste i 6 steg for deg som skal velge entreprenør eller håndverker i Norge. Kontroller Brreg, MVA-status, Sentral godkjenning og kontrakt.',
      generatedAt,
      breadcrumbs: [
        { name: 'Kart', url: `${siteOrigin}/` },
        { name: 'Guider', url: `${siteOrigin}/guider/` },
        { name: 'Sjekk entreprenør', url: `${siteOrigin}${routePath}` },
      ],
      jsonLd: [
        {
          '@context': 'https://schema.org',
          '@type': 'Article',
          headline: 'Slik sjekker du en entreprenør eller håndverker før du skriver kontrakt',
          dateModified: lastmod,
          inLanguage: 'nb-NO',
          mainEntityOfPage: `${siteOrigin}${routePath}`,
        },
        {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqEntries.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
          })),
        },
      ],
      bodyHtml: `
        <div class="hero">
          <h1>Slik sjekker du en entreprenør før du skriver kontrakt</h1>
          <p>En grundig sjekk tar bare noen minutter og kan spare deg for både forsinkelser, konflikter og uforutsette kostnader. Bruk disse seks stegene før du takker ja til et tilbud.</p>
          <div class="cta-row">
            <a class="btn btn-primary" href="/?sg=1&amp;mva=1">Finn godkjente &amp; MVA-registrerte</a>
            <a class="btn btn-secondary" href="/fag/">Bla etter fagkategori</a>
          </div>
        </div>
        <article class="article-card">
          <ol>
            <li><strong>Sjekk Brønnøysundregistrene og status:</strong> Kontroller at firmaet er aktivt, riktig registrert under relevant næringskode (NACE 41–43) og ikke er under avvikling eller konkurs. I Norsk Entreprenørkart henter firmakortet live opplysninger fra Brreg.</li>
            <li><strong>Kontroller MVA-registrering:</strong> Omsetter bedriften for over 50 000 kr i året, skal den være registrert i MVA-registeret. Du kan filtrere direkte på MVA-registrerte bedrifter i filterpanelet.</li>
            <li><strong>Vurder Sentral godkjenning (DiBK):</strong> For søknadspliktige tiltak bør du se etter gyldig <a href="/guider/sentral-godkjenning/">Sentral godkjenning</a> i riktig fagområde og tiltaksklasse.</li>
            <li><strong>Se på historikk og bedriftsstørrelse:</strong> Sjekk stiftelsesår, antall ansatte og offentlige regnskapstall via Proff.no før du inngår større avtaler.</li>
            <li><strong>Sammenlign flere lokale aktører:</strong> Lagre aktuelle firmaer i huskelisten på kartet og innhent skriftlige, sammenlignbare tilbud fra minst 2–3 bedrifter.</li>
            <li><strong>Bruk skriftlig kontrakt og unngå kontantbetaling:</strong> Bruk standardkontrakter (f.eks. fra Forbrukerrådet eller Byggblankett). Avtal fremdrift, pris, endringsrutiner og betalingsplan etter utført arbeid.</li>
          </ol>
        </article>
        <section class="block" style="margin-top:28px;">
          <h2>Ofte stilte spørsmål</h2>
          ${faqEntries
            .map(
              (item) =>
                `<div class="faq-item"><h3>${escapeHtml(item.q)}</h3><p>${escapeHtml(item.a)}</p></div>`
            )
            .join('\n')}
        </section>
      `,
    });
    await writeAndRegister(routePath, html, '0.9', 'monthly');
    guidePageCount += 1;
  }

  // 7. sitemap.xml
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries
  .map(
    (entry) => `  <url>
    <loc>${escapeHtml(entry.loc)}</loc>
    <lastmod>${escapeHtml(entry.lastmod)}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>
`;
  const sitemapPath = path.join(distDir, 'sitemap.xml');
  await writeFile(sitemapPath, sitemapXml, 'utf8');

  const pageCount = sitemapEntries.length - 1; // excluding homepage /
  return {
    pageCount,
    sitemapUrlCount: sitemapEntries.length,
    tradePageCount,
    placePageCount,
    comboPageCount,
    guidePageCount,
    totalContractors: globalStats.total,
    approvedContractors: globalStats.approved,
    sitemapPath,
  };
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  generateSeoSite()
    .then((res) => {
      console.log(
        `[seo] Generated ${res.pageCount} static pages (trades=${res.tradePageCount}, places=${res.placePageCount}, combos=${res.comboPageCount}, guides=${res.guidePageCount}, hubs=3) and ${res.sitemapUrlCount} sitemap URLs`
      );
    })
    .catch((err) => {
      console.error('[seo] Failed to generate SEO pages:', err);
      process.exitCode = 1;
    });
}
