import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchDibkApprovals, type DibkFetchOptions } from './dibk.ts';
import { fetchAndMergeBrreg, type BrregFetchOptions } from './brreg.ts';
import { geocodeFromGeonorge, type GeonorgeFetchOptions } from './geocode.ts';
import { packAndWriteDataset, type PackDatasetOptions, type PackResult } from './pack.ts';

export interface RunEtlOptions {
  dibk?: DibkFetchOptions;
  brreg?: BrregFetchOptions;
  geocode?: GeonorgeFetchOptions;
  pack?: PackDatasetOptions;
  logger?: (msg: string) => void;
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

  const sgApprovals = await fetchDibkApprovals({
    logger,
    ...options.dibk,
  });

  const { candidates } = await fetchAndMergeBrreg(sgApprovals, {
    logger,
    ...options.brreg,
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
