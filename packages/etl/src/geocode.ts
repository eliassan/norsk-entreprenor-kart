import { createWriteStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import proj4 from 'proj4';
import yauzl from 'yauzl';
import { FLAG_APPROX_COORDS, type CategoryId } from '@norsk-entreprenor-kart/shared';
import type { BrregAddress, BrregCandidate } from './brreg.ts';

export const GEONORGE_ATOM_FEED_URL =
  'https://nedlasting.geonorge.no/geonorge/ATOM-feeds/MatrikkelenAdresse_AtomFeedCSV.xml';

export const EPSG_25833_PROJ4 =
  '+proj=utm +zone=33 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs';

export const NORWAY_BBOX = {
  minLat: 57.5,
  maxLat: 71.5,
  minLon: 4.0,
  maxLon: 31.5,
} as const;

export type SupportedCrs = 'EPSG:4326' | 'EPSG:25833';
export type GeocodeMatchType = 'exact' | 'street' | 'postnummer' | 'dropped';

export interface GeoCoords {
  lat: number;
  lon: number;
}

export interface GeoIndex {
  exact: Map<string, GeoCoords>;
  streets: Map<string, GeoCoords>;
  postalCentroids: Map<string, GeoCoords>;
  stats: {
    rowsProcessed: number;
    validRows: number;
    invalidCoordsDropped: number;
    exactKeysCount: number;
    streetKeysCount: number;
    postalCentroidsCount: number;
  };
}

export interface GeocodedContractor {
  orgnr: string;
  parentOrgnr: string | null;
  name: string;
  lat: number;
  lon: number;
  cat: CategoryId;
  flags: number;
  emp: number;
  poststed: string;
  kommune?: string;
  matchType: Exclude<GeocodeMatchType, 'dropped'>;
}

export interface GeocodeResult {
  contractors: GeocodedContractor[];
  droppedCount: number;
  exactCount: number;
  streetCount: number;
  postalCount: number;
}

export interface ParsedStreetAddress {
  postnummer: string | null;
  poststed: string;
  street: string | null;
  husnummer: string | null;
  bokstav: string;
}

export interface BuildGeoIndexOptions {
  crs?: SupportedCrs | 'auto';
  neededStreetKeys?: ReadonlySet<string>;
  logger?: (msg: string) => void;
}

export interface GeonorgeFetchOptions {
  atomFeedUrl?: string;
  cacheDir?: string;
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
  logger?: (msg: string) => void;
}

const DEFAULT_CACHE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../.cache'
);

export function isWithinNorwayBbox(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= NORWAY_BBOX.minLat &&
    lat <= NORWAY_BBOX.maxLat &&
    lon >= NORWAY_BBOX.minLon &&
    lon <= NORWAY_BBOX.maxLon
  );
}

export function convertToWgs84(
  xOrLon: number,
  yOrLat: number,
  crs: SupportedCrs | 'auto' = 'auto'
): GeoCoords | null {
  if (!Number.isFinite(xOrLon) || !Number.isFinite(yOrLat)) {
    return null;
  }

  let lat: number;
  let lon: number;

  const shouldTransform =
    crs === 'EPSG:25833' ||
    (crs === 'auto' && (Math.abs(yOrLat) > 90 || Math.abs(xOrLon) > 180));

  if (shouldTransform) {
    const [transformedLon, transformedLat] = proj4(EPSG_25833_PROJ4, 'EPSG:4326', [
      xOrLon,
      yOrLat,
    ]);
    lon = transformedLon;
    lat = transformedLat;
  } else {
    lon = xOrLon;
    lat = yOrLat;
  }

  if (!isWithinNorwayBbox(lat, lon)) {
    return null;
  }

  return { lat, lon };
}

/**
 * Normalizes a Norwegian street name for geocoding lookup:
 * - NFC UTF-8 (preserving æ/ø/å), lowercase
 * - strips apartment unit codes (H0101, U0102, K0101, L0101)
 * - normalizes veien/vegen -> veien and gate/gata -> gate
 * - collapses whitespace and strips punctuation commas
 */
export function normalizeNorwegianStreet(raw: string): string {
  let s = raw.normalize('NFC').toLocaleLowerCase('nb-NO');
  // Strip apartment codes such as H0101, U0102, K0201, L0101
  s = s.replace(/\b[hukl]\d{4}\b/gi, ' ');
  s = s.replace(/[,;]+/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  // Normalize Norwegian street suffixes (both standalone words and compound suffixes)
  s = s.replace(/vegen(?=$|\s)/g, 'veien');
  s = s.replace(/gata(?=$|\s)/g, 'gate');
  s = s.replace(/\bgt\.?(?=$|\s)/g, 'gate');
  s = s.replace(/\bvn\.?(?=$|\s)/g, 'veien');
  return s.replace(/\s+/g, ' ').trim();
}

export function normalizePostnummer(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\s+/g, '');
  if (!/^\d{3,4}$/.test(digits)) return null;
  return digits.padStart(4, '0');
}

function isNonStreetLine(line: string): boolean {
  const lower = line.trim().toLowerCase();
  if (!lower) return true;
  if (/^(c\/o|co\b|att[:\s]|postboks\b|pb\.?\b|boks\b)/i.test(lower)) return true;
  return false;
}

/**
 * Parses a Brreg address object into normalized lookup components.
 */
export function parseBrregAddress(address: BrregAddress | null | undefined): ParsedStreetAddress {
  if (!address) {
    return { postnummer: null, poststed: '', street: null, husnummer: null, bokstav: '' };
  }

  const postnummer = normalizePostnummer(address.postnummer);
  const poststed = (address.poststed ?? '').trim().toUpperCase();
  const lines = Array.isArray(address.adresse) ? address.adresse : [];

  for (const rawLine of lines) {
    if (typeof rawLine !== 'string' || isNonStreetLine(rawLine)) continue;

    // Strip apartment codes and trailing floor/unit notes before parsing house number
    const cleaned = rawLine
      .normalize('NFC')
      .replace(/\b[hukl]\d{4}\b/gi, ' ')
      .replace(/[,;]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned || isNonStreetLine(cleaned)) continue;

    const match = cleaned.match(/^(.+?)\s+(\d+)(?:\s*[-/]\s*\d+)?\s*([a-zæøå])?$/i);
    if (match) {
      const street = normalizeNorwegianStreet(match[1]);
      const husnummer = String(Number(match[2]));
      const bokstav = (match[3] ?? '').toLowerCase();
      if (street) {
        return { postnummer, poststed, street, husnummer, bokstav };
      }
    }
  }

  // Fallback: street-only line without house number (allows street midpoint lookup)
  for (const rawLine of lines) {
    if (typeof rawLine !== 'string' || isNonStreetLine(rawLine)) continue;
    const street = normalizeNorwegianStreet(rawLine);
    if (street) {
      return { postnummer, poststed, street, husnummer: null, bokstav: '' };
    }
  }

  return { postnummer, poststed, street: null, husnummer: null, bokstav: '' };
}

export function buildExactKey(
  postnummer: string,
  street: string,
  husnummer: string,
  bokstav: string
): string {
  return `${postnummer}|${street}|${husnummer}|${bokstav}`;
}

export function buildStreetKey(postnummer: string, street: string): string {
  return `${postnummer}|${street}`;
}

/**
 * Collects all normalized `postnummer|street` keys needed by a batch of Brreg candidates
 * so the CSV stream indexer only stores exact/street entries for relevant streets.
 */
export function collectNeededStreetKeys(candidates: readonly BrregCandidate[]): Set<string> {
  const keys = new Set<string>();
  for (const candidate of candidates) {
    // Sole proprietorships (ENK) only geocode to postnummer centroid to avoid pinning private homes.
    if (candidate.orgForm === 'ENK') continue;
    const parsed = parseBrregAddress(candidate.address);
    if (parsed.postnummer && parsed.street) {
      keys.add(buildStreetKey(parsed.postnummer, parsed.street));
    }
  }
  return keys;
}

function getXmlAttr(tag: string, attrName: string): string | null {
  const regex = new RegExp(`${attrName}\\s*=\\s*["']([^"']+)["']`, 'i');
  const match = tag.match(regex);
  return match ? match[1] : null;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

export function isAllowedGeonorgeZipUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'https:' &&
    (parsed.hostname === 'geonorge.no' || parsed.hostname.endsWith('.geonorge.no'))
  );
}

/**
 * Parses Geonorge's MatrikkelenAdresse Atom feed XML and selects the national
 * ("Hele landet" / "0000") CSV ZIP enclosure URL, preferring EPSG:4326 over EPSG:25833.
 */
export function parseAtomFeedForNationalCsvZip(xml: string): {
  url: string;
  crs: SupportedCrs;
} {
  const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  const candidates: Array<{ url: string; crs: SupportedCrs; score: number }> = [];

  let entryMatch: RegExpExecArray | null;
  while ((entryMatch = entryRegex.exec(xml)) !== null) {
    const block = entryMatch[1];
    const titleMatch = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? decodeXmlEntities(titleMatch[1]).trim() : '';

    const linkTags = block.match(/<link\b[^>]*>/gi) ?? [];
    for (const tag of linkTags) {
      const hrefRaw = getXmlAttr(tag, 'href');
      if (!hrefRaw) continue;
      const href = decodeXmlEntities(hrefRaw).trim();
      const rel = (getXmlAttr(tag, 'rel') ?? '').toLowerCase();
      const type = (getXmlAttr(tag, 'type') ?? '').toLowerCase();

      const lowerHref = href.toLowerCase();
      const lowerTitle = title.toLowerCase();
      const lowerAll = `${lowerTitle} ${lowerHref} ${block.toLowerCase()}`;

      const isZip = lowerHref.endsWith('.zip') || type.includes('zip');
      const isEnclosure = rel === 'enclosure' || isZip;
      const isCsv =
        lowerHref.includes('csv') ||
        lowerTitle.includes('csv') ||
        (!lowerHref.includes('gml') && !lowerHref.includes('fgdb') && !lowerHref.includes('sosi'));

      if (!isEnclosure || !isZip || !isCsv) continue;
      if (!isAllowedGeonorgeZipUrl(href)) continue;

      const isNational =
        lowerAll.includes('hele landet') ||
        lowerAll.includes('_0000_') ||
        lowerAll.includes('0000_norge') ||
        lowerAll.includes('norge_');

      if (!isNational) continue;

      const is4326 = lowerAll.includes('4326') || lowerAll.includes('wgs84');
      const isGeographic = is4326 || lowerAll.includes('4258');
      const crs: SupportedCrs = isGeographic ? 'EPSG:4326' : 'EPSG:25833';
      let score = 0;
      if (rel === 'enclosure') score += 10;
      if (lowerAll.includes('hele landet') || lowerAll.includes('_0000_')) score += 10;
      if (is4326) score += 5;

      candidates.push({ url: href, crs, score });
    }
  }

  if (candidates.length === 0) {
    throw new Error('Could not locate national CSV ZIP enclosure in Geonorge Atom feed');
  }

  candidates.sort((a, b) => b.score - a.score);
  return { url: candidates[0].url, crs: candidates[0].crs };
}

function splitCsvLine(line: string, delimiter: string): string[] {
  if (!line.includes('"')) {
    return line.split(delimiter);
  }
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

interface CsvColumnMap {
  delimiter: string;
  postnummer: number;
  street: number;
  husnummer: number;
  bokstav: number;
  northOrLat: number;
  eastOrLon: number;
  headerIndicates4326: boolean;
  headerIndicates25833: boolean;
}

function detectCsvColumns(headerLine: string): CsvColumnMap {
  const cleanHeader = headerLine.replace(/^\uFEFF/, '');
  const semiCount = (cleanHeader.match(/;/g) ?? []).length;
  const commaCount = (cleanHeader.match(/,/g) ?? []).length;
  const delimiter = semiCount >= commaCount && semiCount > 0 ? ';' : ',';

  const headers = splitCsvLine(cleanHeader, delimiter).map((h) =>
    h.trim().replace(/^"|"$/g, '').toLowerCase()
  );

  const findIndex = (names: string[]): number => {
    for (const name of names) {
      const idx = headers.indexOf(name);
      if (idx !== -1) return idx;
    }
    return headers.findIndex((h) => names.some((n) => h.includes(n)));
  };

  const postnummer = findIndex(['postnummer', 'postnr', 'postalcode']);
  const street = findIndex(['adressenavn', 'gatenavn', 'veinavn', 'street']);
  const husnummer = findIndex(['nummer', 'husnummer', 'housenumber']);
  const bokstav = findIndex(['bokstav', 'husbokstav', 'letter']);
  const northOrLat = findIndex([
    'nord',
    'lat',
    'latitude',
    'breddegrad',
    'y',
  ]);
  const eastOrLon = findIndex([
    'øst',
    'ost',
    'lon',
    'lng',
    'longitude',
    'lengdegrad',
    'x',
  ]);

  if (postnummer === -1 || street === -1 || northOrLat === -1 || eastOrLon === -1) {
    throw new Error(`Unexpected Matrikkelen CSV header: ${headers.join(', ')}`);
  }

  const headerJoined = headers.join(' ');
  const headerIndicates4326 =
    headerJoined.includes('4326') ||
    headerJoined.includes('lat') ||
    headerJoined.includes('breddegrad');
  const headerIndicates25833 =
    headerJoined.includes('25833') ||
    headers[northOrLat] === 'nord' ||
    headers[eastOrLon] === 'øst' ||
    headers[eastOrLon] === 'ost';

  return {
    delimiter,
    postnummer,
    street,
    husnummer,
    bokstav,
    northOrLat,
    eastOrLon,
    headerIndicates4326,
    headerIndicates25833,
  };
}

interface CoordAccumulator {
  latSum: number;
  lonSum: number;
  count: number;
}

function addAccumulatedCoord(
  map: Map<string, CoordAccumulator>,
  key: string,
  lat: number,
  lon: number
): void {
  const existing = map.get(key);
  if (existing) {
    existing.latSum += lat;
    existing.lonSum += lon;
    existing.count += 1;
  } else {
    map.set(key, { latSum: lat, lonSum: lon, count: 1 });
  }
}

function finalizeCentroids(
  accum: Map<string, CoordAccumulator>
): Map<string, GeoCoords> {
  const out = new Map<string, GeoCoords>();
  for (const [key, { latSum, lonSum, count }] of accum) {
    out.set(key, {
      lat: latSum / count,
      lon: lonSum / count,
    });
  }
  return out;
}

/**
 * Streams a Kartverket MatrikkelenAdresse CSV stream and builds the exact,
 * street-midpoint, and postal-code centroid lookup tables.
 */
export async function buildGeoIndexFromCsvStream(
  csvStream: NodeJS.ReadableStream,
  options: BuildGeoIndexOptions = {}
): Promise<GeoIndex> {
  const exact = new Map<string, GeoCoords>();
  const streetSums = new Map<string, CoordAccumulator>();
  const postalSums = new Map<string, CoordAccumulator>();
  const neededStreetKeys = options.neededStreetKeys;

  let colMap: CsvColumnMap | null = null;
  let resolvedCrs: SupportedCrs | 'auto' = options.crs ?? 'auto';
  let rowsProcessed = 0;
  let validRows = 0;
  let invalidCoordsDropped = 0;

  const rl = readline.createInterface({
    input: csvStream,
    crlfDelay: Infinity,
  });

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;

    if (!colMap) {
      colMap = detectCsvColumns(line);
      if (resolvedCrs === 'auto') {
        if (colMap.headerIndicates4326 && !colMap.headerIndicates25833) {
          resolvedCrs = 'EPSG:4326';
        } else if (colMap.headerIndicates25833 && !colMap.headerIndicates4326) {
          resolvedCrs = 'EPSG:25833';
        }
      }
      continue;
    }

    rowsProcessed++;
    const cols = splitCsvLine(line, colMap.delimiter);
    const postnummer = normalizePostnummer(cols[colMap.postnummer]);
    if (!postnummer) continue;

    const rawY = cols[colMap.northOrLat]?.trim().replace(',', '.');
    const rawX = cols[colMap.eastOrLon]?.trim().replace(',', '.');
    if (!rawY || !rawX) {
      invalidCoordsDropped++;
      continue;
    }

    const yVal = Number(rawY);
    const xVal = Number(rawX);
    const coords = convertToWgs84(xVal, yVal, resolvedCrs);
    if (!coords) {
      invalidCoordsDropped++;
      continue;
    }

    validRows++;
    // Always accumulate all valid Norwegian addresses into Kartverket postal centroids
    addAccumulatedCoord(postalSums, postnummer, coords.lat, coords.lon);

    const rawStreet = cols[colMap.street]?.trim();
    if (!rawStreet) continue;
    const street = normalizeNorwegianStreet(rawStreet);
    if (!street) continue;

    const streetKey = buildStreetKey(postnummer, street);
    if (neededStreetKeys && !neededStreetKeys.has(streetKey)) {
      continue;
    }

    addAccumulatedCoord(streetSums, streetKey, coords.lat, coords.lon);

    const rawNum = colMap.husnummer >= 0 ? cols[colMap.husnummer]?.trim() : '';
    const husnummer = rawNum && /^\d+$/.test(rawNum) ? String(Number(rawNum)) : null;
    if (husnummer) {
      const bokstav =
        colMap.bokstav >= 0 ? (cols[colMap.bokstav]?.trim().toLowerCase() ?? '') : '';
      const exactKey = buildExactKey(postnummer, street, husnummer, bokstav);
      if (!exact.has(exactKey)) {
        exact.set(exactKey, coords);
      }
    }
  }

  const streets = finalizeCentroids(streetSums);
  const postalCentroids = finalizeCentroids(postalSums);

  return {
    exact,
    streets,
    postalCentroids,
    stats: {
      rowsProcessed,
      validRows,
      invalidCoordsDropped,
      exactKeysCount: exact.size,
      streetKeysCount: streets.size,
      postalCentroidsCount: postalCentroids.size,
    },
  };
}

/**
 * Streams CSV entry/entries directly from a local ZIP file using yauzl + readline.
 */
export async function buildGeoIndexFromZip(
  zipPath: string,
  options: BuildGeoIndexOptions = {}
): Promise<GeoIndex> {
  return new Promise<GeoIndex>((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        reject(openErr ?? new Error(`Failed to open ZIP: ${zipPath}`));
        return;
      }

      let settled = false;
      let mergedIndex: GeoIndex | null = null;

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        try {
          zipfile.close();
        } catch {
          // ignore close error
        }
        reject(err);
      };

      zipfile.on('error', fail);

      zipfile.on('entry', (entry) => {
        const lowerName = entry.fileName.toLowerCase();
        if (lowerName.endsWith('/') || (!lowerName.endsWith('.csv') && !lowerName.endsWith('.txt'))) {
          zipfile.readEntry();
          return;
        }

        zipfile.openReadStream(entry, async (streamErr, readStream) => {
          if (streamErr || !readStream) {
            fail(streamErr ?? new Error(`Failed to open entry stream: ${entry.fileName}`));
            return;
          }

          try {
            const idx = await buildGeoIndexFromCsvStream(readStream, options);
            if (!mergedIndex) {
              mergedIndex = idx;
            } else {
              for (const [k, v] of idx.exact) mergedIndex.exact.set(k, v);
              for (const [k, v] of idx.streets) mergedIndex.streets.set(k, v);
              for (const [k, v] of idx.postalCentroids) mergedIndex.postalCentroids.set(k, v);
              mergedIndex.stats.rowsProcessed += idx.stats.rowsProcessed;
              mergedIndex.stats.validRows += idx.stats.validRows;
              mergedIndex.stats.invalidCoordsDropped += idx.stats.invalidCoordsDropped;
              mergedIndex.stats.exactKeysCount = mergedIndex.exact.size;
              mergedIndex.stats.streetKeysCount = mergedIndex.streets.size;
              mergedIndex.stats.postalCentroidsCount = mergedIndex.postalCentroids.size;
            }
            zipfile.readEntry();
          } catch (err) {
            fail(err);
          }
        });
      });

      zipfile.on('end', () => {
        if (settled) return;
        settled = true;
        if (!mergedIndex) {
          reject(new Error(`No CSV entries found inside ${zipPath}`));
          return;
        }
        resolve(mergedIndex);
      });

      zipfile.readEntry();
    });
  });
}

/**
 * Resolves a single Brreg address against a GeoIndex using the 3-tier cascade:
 * 1. Exact: postnummer|street|husnummer|bokstav
 * 2. Street midpoint: postnummer|street (FLAG_APPROX_COORDS)
 * 3. Postal centroid: postnummer (FLAG_APPROX_COORDS)
 */
export function lookupAddressInGeoIndex(
  address: BrregAddress | null | undefined,
  geoIndex: GeoIndex,
  options: { postalCentroidOnly?: boolean } = {}
): { coords: GeoCoords; matchType: Exclude<GeocodeMatchType, 'dropped'>; poststed: string } | null {
  if (address?.landkode && address.landkode.trim().toUpperCase() !== 'NO') {
    return null;
  }

  const parsed = parseBrregAddress(address);
  if (!parsed.postnummer) {
    return null;
  }

  if (!options.postalCentroidOnly) {
    if (parsed.street && parsed.husnummer) {
      const exactKey = buildExactKey(
        parsed.postnummer,
        parsed.street,
        parsed.husnummer,
        parsed.bokstav
      );
      const exactCoords = geoIndex.exact.get(exactKey);
      if (exactCoords) {
        return { coords: exactCoords, matchType: 'exact', poststed: parsed.poststed };
      }
    }

    if (parsed.street) {
      const streetKey = buildStreetKey(parsed.postnummer, parsed.street);
      const streetCoords = geoIndex.streets.get(streetKey);
      if (streetCoords) {
        return { coords: streetCoords, matchType: 'street', poststed: parsed.poststed };
      }
    }
  }

  const postalCoords = geoIndex.postalCentroids.get(parsed.postnummer);
  if (postalCoords) {
    return { coords: postalCoords, matchType: 'postnummer', poststed: parsed.poststed };
  }

  return null;
}

const HOMONYMOUS_KOMMUNE_BY_NR: Record<string, Record<string, string>> = {
  HERØY: {
    '1515': 'HERØY (MØRE OG ROMSDAL)',
    '1818': 'HERØY (NORDLAND)',
  },
  VÅLER: {
    '3114': 'VÅLER (ØSTFOLD)',
    '3018': 'VÅLER (ØSTFOLD)',
    '0137': 'VÅLER (ØSTFOLD)',
    '3419': 'VÅLER (INNLANDET)',
    '0426': 'VÅLER (INNLANDET)',
  },
};

/**
 * Normalizes a Brreg municipality name to uppercase and disambiguates
 * Norway's active homonymous municipalities using `kommunenummer`.
 */
export function normalizeBrregKommune(
  kommune?: string | null,
  kommunenummer?: string | null
): string {
  const upper = kommune?.trim().toUpperCase().replace(/\s+/g, ' ') ?? '';
  if (!upper) return '';
  const byNr = HOMONYMOUS_KOMMUNE_BY_NR[upper];
  if (byNr && kommunenummer) {
    const nr = kommunenummer.trim();
    const disambiguated = byNr[nr];
    if (disambiguated) return disambiguated;
  }
  return upper;
}

/**
 * Geocodes all Brreg candidates using the provided GeoIndex.
 */
export function geocodeCandidates(
  candidates: readonly BrregCandidate[],
  geoIndex: GeoIndex
): GeocodeResult {
  const contractors: GeocodedContractor[] = [];
  let droppedCount = 0;
  let exactCount = 0;
  let streetCount = 0;
  let postalCount = 0;

  for (const candidate of candidates) {
    const match = lookupAddressInGeoIndex(candidate.address, geoIndex, {
      postalCentroidOnly: candidate.orgForm === 'ENK',
    });
    if (!match || !isWithinNorwayBbox(match.coords.lat, match.coords.lon)) {
      droppedCount++;
      continue;
    }

    let flags = candidate.flags;
    if (match.matchType === 'exact') {
      exactCount++;
    } else {
      flags |= FLAG_APPROX_COORDS;
      if (match.matchType === 'street') streetCount++;
      else postalCount++;
    }

    contractors.push({
      orgnr: candidate.orgnr,
      parentOrgnr: candidate.parentOrgnr,
      name: candidate.name,
      lat: match.coords.lat,
      lon: match.coords.lon,
      cat: candidate.cat,
      flags,
      emp: candidate.emp,
      poststed: match.poststed,
      kommune: normalizeBrregKommune(
        candidate.address?.kommune,
        candidate.address?.kommunenummer
      ),
      matchType: match.matchType,
    });
  }

  return {
    contractors,
    droppedCount,
    exactCount,
    streetCount,
    postalCount,
  };
}

async function ensureCachedZip(
  zipUrl: string,
  cacheDir: string,
  forceRefresh: boolean,
  fetchImpl: typeof fetch,
  logger: (msg: string) => void
): Promise<string> {
  if (!isAllowedGeonorgeZipUrl(zipUrl)) {
    throw new Error(`Refusing to download Geonorge ZIP from untrusted URL: ${zipUrl}`);
  }
  await mkdir(cacheDir, { recursive: true });
  const parsedUrl = new URL(zipUrl);
  const baseName = path.basename(parsedUrl.pathname) || 'matrikkelen_adresse_csv.zip';
  const cachePath = path.join(cacheDir, baseName);

  if (!forceRefresh) {
    try {
      const info = await stat(cachePath);
      if (info.isFile() && info.size > 0) {
        logger(`[geocode] Using cached Geonorge ZIP: ${cachePath}`);
        return cachePath;
      }
    } catch {
      // Cache miss, proceed to download
    }
  }

  logger(`[geocode] Downloading Geonorge Matrikkelen CSV ZIP from ${zipUrl}...`);
  const controller = new AbortController();
  const headerTimer = setTimeout(() => {
    controller.abort(new DOMException('Response headers timed out', 'TimeoutError'));
  }, 60_000);
  headerTimer.unref?.();

  let response: Response;
  try {
    response = await fetchImpl(zipUrl, { signal: controller.signal });
  } finally {
    clearTimeout(headerTimer);
  }
  if (!response.ok || !response.body) {
    throw new Error(`Geonorge ZIP download failed: ${response.status} ${response.statusText}`);
  }

  const reader = (
    response.body as import('node:stream/web').ReadableStream<Uint8Array>
  ).getReader();

  async function* readWithIdleTimeout(): AsyncGenerator<Uint8Array> {
    try {
      while (true) {
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        const timeoutPromise = new Promise<never>((_, reject) => {
          idleTimer = setTimeout(() => {
            const err = new DOMException('Stream chunk timed out', 'TimeoutError');
            controller.abort(err);
            reject(err);
          }, 90_000);
          idleTimer.unref?.();
        });

        const result = await Promise.race([reader.read(), timeoutPromise]).finally(() => {
          if (idleTimer !== undefined) clearTimeout(idleTimer);
        });

        if (result.done) break;
        yield result.value;
      }
    } finally {
      reader.releaseLock();
    }
  }

  const tmpPath = `${cachePath}.tmp-${process.pid}`;
  await pipeline(Readable.from(readWithIdleTimeout()), createWriteStream(tmpPath));
  await rename(tmpPath, cachePath);
  logger(`[geocode] Cached Geonorge ZIP at ${cachePath}`);

  return cachePath;
}

/**
 * End-to-end Geonorge Atom discovery, ZIP caching, CSV streaming, and candidate geocoding.
 */
export async function geocodeFromGeonorge(
  candidates: readonly BrregCandidate[],
  options: GeonorgeFetchOptions = {}
): Promise<GeocodeResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const logger = options.logger ?? console.log;
  const atomFeedUrl = options.atomFeedUrl ?? GEONORGE_ATOM_FEED_URL;
  const cacheDir = options.cacheDir ?? DEFAULT_CACHE_DIR;

  logger(`[geocode] Fetching Atom feed ${atomFeedUrl}...`);
  const feedRes = await fetchImpl(atomFeedUrl, { signal: AbortSignal.timeout(60_000) });
  if (!feedRes.ok) {
    throw new Error(`Geonorge Atom feed failed: ${feedRes.status} ${feedRes.statusText}`);
  }
  const xml = await feedRes.text();
  const { url: zipUrl, crs } = parseAtomFeedForNationalCsvZip(xml);
  logger(`[geocode] Selected national CSV ZIP (${crs}): ${zipUrl}`);

  const zipPath = await ensureCachedZip(
    zipUrl,
    cacheDir,
    Boolean(options.forceRefresh),
    fetchImpl,
    logger
  );

  const neededStreetKeys = collectNeededStreetKeys(candidates);
  logger(`[geocode] Indexing Matrikkelen CSV for ${neededStreetKeys.size} needed street keys...`);

  const geoIndex = await buildGeoIndexFromZip(zipPath, {
    crs,
    neededStreetKeys,
    logger,
  });

  logger(
    `[geocode] Index built: ${geoIndex.stats.validRows} valid CSV rows (${geoIndex.stats.invalidCoordsDropped} invalid dropped), ${geoIndex.stats.postalCentroidsCount} postal centroids`
  );

  const result = geocodeCandidates(candidates, geoIndex);
  logger(
    `[geocode] Geocoded ${result.contractors.length} contractors (exact=${result.exactCount}, street=${result.streetCount}, postal=${result.postalCount}, dropped=${result.droppedCount})`
  );

  return result;
}
