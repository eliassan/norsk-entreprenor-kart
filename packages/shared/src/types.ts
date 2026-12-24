export const DATASET_VERSION = 1 as const;

export const FLAG_SENTRAL_GODKJENNING = 1 << 0; // 1
export const FLAG_MVA                 = 1 << 1; // 2
export const FLAG_IS_BRANCH           = 1 << 2; // 4 (underenhet)
export const FLAG_APPROX_COORDS       = 1 << 3; // 8 (street-midpoint or postnummer centroid)
export const FLAG_IS_ENK              = 1 << 4; // 16 (Enkeltpersonforetak / sole proprietorship)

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
  kommuner?: string[];           // Optional deduplicated municipality lookup table
  kommuneIdx?: number[];         // Optional index into kommuner[]
  sgSummary: Record<string, SgSummary>; // Keyed by orgnr (or parentOrgnr if branch inherits)
}

export interface MetaManifest {
  generatedAt: string;
  dataFile: string;              // e.g. "contractors.a1b2c3d4.json"
  totalCount: number;
  approvedCount: number;
  exactGeocodeRatio: number;     // 0..1
}

export interface ContractorRecord {
  index: number;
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
  sgSummary: SgSummary | null;
  isApproved: boolean;
  isMva: boolean;
  isBranch: boolean;
  isApproxCoords: boolean;
  isEnk: boolean;
}

/** Checks whether a specific bitmask flag is set on a contractor flags field. */
export function hasFlag(flags: number, flag: number): boolean {
  return (flags & flag) !== 0;
}

/** Resolves Sentral godkjenning summary for a row, falling back to parentOrgnr for branches. */
export function getSgSummary(dataset: ContractorsDataset, index: number): SgSummary | null {
  const orgnr = dataset.orgnr[index];
  if (orgnr && dataset.sgSummary[orgnr]) {
    return dataset.sgSummary[orgnr];
  }
  const parentOrgnr = dataset.parentOrgnr[index];
  if (parentOrgnr && dataset.sgSummary[parentOrgnr]) {
    return dataset.sgSummary[parentOrgnr];
  }
  return null;
}

/** Unpacks a single columnar contractor row into an ergonomic object for UI consumption. */
export function unpackContractor(dataset: ContractorsDataset, index: number): ContractorRecord {
  const flags = dataset.flags[index] ?? 0;
  const poststedIdx = dataset.poststedIdx[index] ?? 0;
  const kIdx = dataset.kommuneIdx?.[index];
  const kommune =
    dataset.kommuner && dataset.kommuneIdx
      ? (kIdx !== undefined ? (dataset.kommuner[kIdx] ?? '') : '')
      : undefined;
  return {
    index,
    orgnr: dataset.orgnr[index],
    parentOrgnr: dataset.parentOrgnr[index] ?? null,
    name: dataset.name[index],
    lat: dataset.latE5[index] / 1e5,
    lon: dataset.lonE5[index] / 1e5,
    cat: dataset.cat[index],
    flags,
    emp: dataset.emp[index] ?? 0,
    poststed: dataset.poststeder[poststedIdx] ?? '',
    ...(kommune !== undefined ? { kommune } : {}),
    sgSummary: getSgSummary(dataset, index),
    isApproved: hasFlag(flags, FLAG_SENTRAL_GODKJENNING),
    isMva: hasFlag(flags, FLAG_MVA),
    isBranch: hasFlag(flags, FLAG_IS_BRANCH),
    isApproxCoords: hasFlag(flags, FLAG_APPROX_COORDS),
    isEnk: hasFlag(flags, FLAG_IS_ENK),
  };
}
