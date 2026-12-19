import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fetchDibkApprovals, type DibkFetchOptions } from './dibk.ts';
import { fetchAndMergeBrreg, type BrregFetchOptions } from './brreg.ts';
import { geocodeFromGeonorge, type GeonorgeFetchOptions } from './geocode.ts';
import { packAndWriteDataset, type PackDatasetOptions, type PackResult } from './pack.ts';

const DEFAULT_OPT_OUT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../opt-out.json'
);

export interface RunEtlOptions {
  dibk?: DibkFetchOptions;
  brreg?: BrregFetchOptions;
  geocode?: GeonorgeFetchOptions;
  pack?: PackDatasetOptions;
  optOutPath?: string;
  logger?: (msg: string) => void;
}

export async function loadOptOutOrgnrs(filePath: string = DEFAULT_OPT_OUT_PATH): Promise<Set<string>> {
  let rawText: string;
  try {
    rawText = await readFile(filePath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return new Set();
    }
    throw err;
  }
  const parsed: unknown = JSON.parse(rawText);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { orgnrs?: unknown }).orgnrs)
      ? (parsed as { orgnrs: unknown[] }).orgnrs
      : [];
  const result = new Set<string>();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const digits = item.replace(/\s+/g, '');
    if (/^\d{9}$/.test(digits)) {
      result.add(digits);
    }
  }
  return result;
}

/**
 * Orchestrates the full ETL pipeline:
 * 1. DiBK Sentral godkjenning API
 * 2. Brreg 2-pass streaming (underenheter -> enheter)
 * 3. Geonorge MatrikkelenAdresse CSV geocoding + postal centroids
 * 4. Columnar dataset packing & meta.json output
 */
export async function runEtl(options: RunEtlOptions = {}): Promise<PackResult> {
  const logger = options.logger ?? console.log;
  const startedAt = Date.now();
  logger('[etl] Starting Norsk Entreprenørkart ETL pipeline...');

  const optOutOrgnrs =
    options.brreg?.optOutOrgnrs ?? (await loadOptOutOrgnrs(options.optOutPath));
  if (optOutOrgnrs.size > 0) {
    logger(`[etl] Loaded ${optOutOrgnrs.size} opt-out org.nr(s)`);
  }

  const sgApprovals = await fetchDibkApprovals({
    logger,
    ...options.dibk,
  });

  const { candidates } = await fetchAndMergeBrreg(sgApprovals, {
    logger,
    ...options.brreg,
    optOutOrgnrs,
  });

  const geocoded = await geocodeFromGeonorge(candidates, {
    logger,
    ...options.geocode,
  });

  const result = await packAndWriteDataset(geocoded.contractors, sgApprovals, {
    droppedCount: geocoded.droppedCount,
    logger,
    ...options.pack,
  });

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  logger(`[etl] Pipeline finished in ${elapsedSec}s`);

  return result;
}

const isEntrypoint =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  runEtl().catch((err) => {
    console.error('[etl] Fatal error:', err);
    process.exitCode = 1;
  });
}
