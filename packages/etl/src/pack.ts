import { createHash } from 'node:crypto';
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import {
  DATASET_VERSION,
  FLAG_APPROX_COORDS,
  FLAG_SENTRAL_GODKJENNING,
  type CategoryId,
  type ContractorsDataset,
  type MetaManifest,
  type SgSummary,
} from '@norsk-entreprenor-kart/shared';
import type { GeocodedContractor } from './geocode.ts';

const DEFAULT_OUTPUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../apps/web/public/data'
);

export interface PackDatasetOptions {
  generatedAt?: string;
  droppedCount?: number;
  outDir?: string;
  logger?: (msg: string) => void;
}

export interface PackResult {
  dataset: ContractorsDataset;
  meta: MetaManifest;
  dataFilePath: string;
  metaFilePath: string;
  rawBytes: number;
  gzipBytes: number;
  brotliBytes: number;
  droppedCount: number;
}

/**
 * Builds the columnar ContractorsDataset and MetaManifest in memory without writing to disk.
 */
export function buildContractorsDataset(
  contractors: readonly GeocodedContractor[],
  sgApprovals: ReadonlyMap<string, SgSummary>,
  generatedAt: string = new Date().toISOString()
): { dataset: ContractorsDataset; metaStats: { approvedCount: number; exactGeocodeRatio: number } } {
  const sorted = [...contractors].sort((a, b) => a.orgnr.localeCompare(b.orgnr));

  const poststeder: string[] = [];
  const poststedMap = new Map<string, number>();
  const kommuner: string[] = [];
  const kommuneMap = new Map<string, number>();

  const orgnr: string[] = [];
  const parentOrgnr: (string | null)[] = [];
  const name: string[] = [];
  const latE5: number[] = [];
  const lonE5: number[] = [];
  const cat: CategoryId[] = [];
  const flags: number[] = [];
  const emp: number[] = [];
  const poststedIdx: number[] = [];
  const kommuneIdx: number[] = [];
  const sgSummary: Record<string, SgSummary> = {};

  let approvedCount = 0;
  let exactCount = 0;

  for (const row of sorted) {
    const cleanPoststed = row.poststed.trim().toUpperCase();
    let pIdx = poststedMap.get(cleanPoststed);
    if (pIdx === undefined) {
      pIdx = poststeder.length;
      poststedMap.set(cleanPoststed, pIdx);
      poststeder.push(cleanPoststed);
    }

    const cleanKommune = (row.kommune?.trim() || cleanPoststed).toUpperCase();
    let kIdx = kommuneMap.get(cleanKommune);
    if (kIdx === undefined) {
      kIdx = kommuner.length;
      kommuneMap.set(cleanKommune, kIdx);
      kommuner.push(cleanKommune);
    }

    orgnr.push(row.orgnr);
    parentOrgnr.push(row.parentOrgnr);
    name.push(row.name);
    latE5.push(Math.round(row.lat * 1e5));
    lonE5.push(Math.round(row.lon * 1e5));
    cat.push(row.cat);
    flags.push(row.flags);
    emp.push(Math.max(0, Math.round(row.emp)));
    poststedIdx.push(pIdx);
    kommuneIdx.push(kIdx);

    if ((row.flags & FLAG_SENTRAL_GODKJENNING) !== 0) {
      approvedCount++;
    }
    if ((row.flags & FLAG_APPROX_COORDS) === 0) {
      exactCount++;
    }

    const ownSg = sgApprovals.get(row.orgnr);
    if (ownSg && !sgSummary[row.orgnr]) {
      sgSummary[row.orgnr] = ownSg;
    }
    if (row.parentOrgnr) {
      const parentSg = sgApprovals.get(row.parentOrgnr);
      if (parentSg && !sgSummary[row.parentOrgnr]) {
        sgSummary[row.parentOrgnr] = parentSg;
      }
    }
  }

  const count = sorted.length;
  const exactGeocodeRatio = count > 0 ? Math.round((exactCount / count) * 10000) / 10000 : 0;

  const dataset: ContractorsDataset = {
    version: DATASET_VERSION,
    generatedAt,
    count,
    poststeder,
    orgnr,
    parentOrgnr,
    name,
    latE5,
    lonE5,
    cat,
    flags,
    emp,
    poststedIdx,
    kommuner,
    kommuneIdx,
    sgSummary,
  };

  return {
    dataset,
    metaStats: {
      approvedCount,
      exactGeocodeRatio,
    },
  };
}

/**
 * Serializes ContractorsDataset, removes stale contractors.*.json files,
 * writes contractors.<sha256-8>.json and meta.json, and logs QA + size metrics.
 */
export async function packAndWriteDataset(
  contractors: readonly GeocodedContractor[],
  sgApprovals: ReadonlyMap<string, SgSummary>,
  options: PackDatasetOptions = {}
): Promise<PackResult> {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const droppedCount = options.droppedCount ?? 0;
  const outDir = options.outDir ?? DEFAULT_OUTPUT_DIR;
  const logger = options.logger ?? console.log;

  const { dataset, metaStats } = buildContractorsDataset(contractors, sgApprovals, generatedAt);

  const jsonString = JSON.stringify(dataset);
  const rawBuffer = Buffer.from(jsonString, 'utf8');
  const sha8 = createHash('sha256').update(rawBuffer).digest('hex').slice(0, 8);
  const dataFile = `contractors.${sha8}.json`;

  const meta: MetaManifest = {
    generatedAt,
    dataFile,
    totalCount: dataset.count,
    approvedCount: metaStats.approvedCount,
    exactGeocodeRatio: metaStats.exactGeocodeRatio,
  };

  await mkdir(outDir, { recursive: true });

  // Remove stale contractors.<hash>.json files while preserving mock-contractors.json
  const existingFiles = await readdir(outDir);
  for (const file of existingFiles) {
    if (/^contractors\.[^.]+\.json$/i.test(file) && file !== dataFile) {
      await unlink(path.join(outDir, file));
    }
  }

  const dataFilePath = path.join(outDir, dataFile);
  const metaFilePath = path.join(outDir, 'meta.json');

  await writeFile(dataFilePath, rawBuffer);
  await writeFile(metaFilePath, JSON.stringify(meta, null, 2) + '\n', 'utf8');

  const gzipBuffer = gzipSync(rawBuffer, { level: 9 });
  const brotliBuffer = brotliCompressSync(rawBuffer, {
    params: {
      [zlibConstants.BROTLI_PARAM_QUALITY]: 6,
    },
  });

  const rawBytes = rawBuffer.byteLength;
  const gzipBytes = gzipBuffer.byteLength;
  const brotliBytes = brotliBuffer.byteLength;

  logger(
    `[pack] Wrote ${dataFile} & meta.json | totalCount=${meta.totalCount} | approvedCount=${meta.approvedCount} | exactGeocodeRatio=${meta.exactGeocodeRatio} | droppedCount=${droppedCount} | rawBytes=${rawBytes} | gzipBytes=${gzipBytes} | brotliBytes=${brotliBytes}`
  );

  return {
    dataset,
    meta,
    dataFilePath,
    metaFilePath,
    rawBytes,
    gzipBytes,
    brotliBytes,
    droppedCount,
  };
}
