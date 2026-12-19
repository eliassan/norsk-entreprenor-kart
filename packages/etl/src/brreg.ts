import { Duplex, PassThrough, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { streamArray } from 'stream-json/streamers/stream-array.js';
import {
  FLAG_IS_BRANCH,
  FLAG_IS_ENK,
  FLAG_MVA,
  FLAG_SENTRAL_GODKJENNING,
  mapNaceToCategory,
  type CategoryId,
  type SgSummary,
} from '@norsk-entreprenor-kart/shared';

export const BRREG_UNDERENHETER_URL =
  'https://data.brreg.no/enhetsregisteret/api/underenheter/lastned';
export const BRREG_ENHETER_URL =
  'https://data.brreg.no/enhetsregisteret/api/enheter/lastned';

export interface BrregAddress {
  adresse?: string[] | null;
  postnummer?: string | null;
  poststed?: string | null;
  kommunenummer?: string | null;
  kommune?: string | null;
  landkode?: string | null;
}

export interface BrregNaeringskode {
  kode?: string | null;
  beskrivelse?: string | null;
}

export interface RawBrregUnderenhet {
  organisasjonsnummer?: string | null;
  navn?: string | null;
  overordnetEnhet?: string | null;
  naeringskode1?: BrregNaeringskode | null;
  naeringskode2?: BrregNaeringskode | null;
  nedleggelsesdato?: string | null;
  slettedato?: string | null;
  konkurs?: boolean | null;
  underAvvikling?: boolean | null;
  underTvangsavvikling?: boolean | null;
  registrertIMvaregisteret?: boolean | null;
  antallAnsatte?: number | null;
  beliggenhetsadresse?: BrregAddress | null;
  postadresse?: BrregAddress | null;
}

export interface RawBrregEnhet {
  organisasjonsnummer?: string | null;
  navn?: string | null;
  naeringskode1?: BrregNaeringskode | null;
  naeringskode2?: BrregNaeringskode | null;
  organisasjonsform?: { kode?: string | null; beskrivelse?: string | null } | string | null;
  hjemmeside?: string | null;
  slettedato?: string | null;
  konkurs?: boolean | null;
  underAvvikling?: boolean | null;
  underTvangsavvikling?: boolean | null;
  registrertIMvaregisteret?: boolean | null;
  antallAnsatte?: number | null;
  forretningsadresse?: BrregAddress | null;
  postadresse?: BrregAddress | null;
}

export interface SlimUnderenhet {
  orgnr: string;
  overordnetEnhet: string | null;
  name: string;
  cat: CategoryId;
  mva: boolean;
  emp: number;
  address: BrregAddress | null;
}

export interface SlimEnhet {
  orgnr: string;
  name: string;
  cat: CategoryId | null;
  mva: boolean;
  emp: number;
  orgForm: string | null;
  hjemmeside: string | null;
  address: BrregAddress | null;
}

export interface BrregCandidate {
  orgnr: string;
  parentOrgnr: string | null;
  name: string;
  cat: CategoryId;
  flags: number;
  emp: number;
  orgForm: string | null;
  hjemmeside: string | null;
  address: BrregAddress | null;
}

export interface UnderenheterPassResult {
  branches: SlimUnderenhet[];
  neededParentOrgnrs: Set<string>;
  totalStreamed: number;
}

export interface EnheterPassResult {
  enheter: Map<string, SlimEnhet>;
  inactiveParentOrgnrs: Set<string>;
  totalStreamed: number;
}

export interface BrregPipelineStats {
  underenheterStreamed: number;
  underenheterKept: number;
  enheterStreamed: number;
  enheterKept: number;
  emittedCandidates: number;
  filteredOutQuality: number;
}

export interface BrregFetchOptions {
  underenheterUrl?: string;
  enheterUrl?: string;
  optOutOrgnrs?: ReadonlySet<string>;
  fetchImpl?: typeof fetch;
  logger?: (msg: string) => void;
}

function normalizeOrgnr(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/\s+/g, '');
  return /^\d{9}$/.test(digits) ? digits : null;
}

function isUnitActive(unit: {
  nedleggelsesdato?: string | null;
  slettedato?: string | null;
  konkurs?: boolean | null;
  underAvvikling?: boolean | null;
  underTvangsavvikling?: boolean | null;
}): boolean {
  if (unit.nedleggelsesdato) return false;
  if (unit.slettedato) return false;
  if (unit.konkurs) return false;
  if (unit.underAvvikling) return false;
  if (unit.underTvangsavvikling) return false;
  return true;
}

function normalizeOrgForm(raw: RawBrregEnhet['organisasjonsform']): string | null {
  if (!raw) return null;
  if (typeof raw === 'string') return raw.trim() || null;
  return raw.kode?.trim() || null;
}

/**
 * Transparently gunzips a stream if it begins with the gzip magic header (0x1f 0x8b),
 * or passes raw UTF-8 JSON bytes straight through when already uncompressed.
 */
export function createAutoGunzip(): Duplex {
  let decided = false;
  let head = Buffer.alloc(0);
  let targetStream: PassThrough | ReturnType<typeof createGunzip> | null = null;
  let inputEnded = false;

  const duplex = new Duplex({
    write(chunk: Buffer | string, encoding, callback) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
      if (!decided) {
        head = Buffer.concat([head, buf]);
        if (head.length < 2) {
          callback();
          return;
        }
        decided = true;
        const isGzip = head[0] === 0x1f && head[1] === 0x8b;
        targetStream = isGzip ? createGunzip() : new PassThrough();
        wireTarget(targetStream);
        targetStream.write(head, callback);
        head = Buffer.alloc(0);
        return;
      }
      targetStream!.write(buf, callback);
    },
    final(callback) {
      inputEnded = true;
      if (!decided) {
        decided = true;
        targetStream = new PassThrough();
        wireTarget(targetStream);
        if (head.length > 0) {
          targetStream.write(head);
          head = Buffer.alloc(0);
        }
      }
      targetStream!.end(callback);
    },
    read() {
      // Data is pushed from targetStream 'data' listener
    },
  });

  function wireTarget(stream: PassThrough | ReturnType<typeof createGunzip>): void {
    stream.on('data', (data) => {
      if (!duplex.push(data)) {
        stream.pause();
      }
    });
    stream.on('end', () => {
      duplex.push(null);
    });
    stream.on('error', (err) => {
      duplex.destroy(err);
    });
    duplex.on('drain', () => {
      stream.resume();
    });
    if (inputEnded && stream.writableEnded === false) {
      stream.end();
    }
  }

  // Handle backpressure when downstream calls read()
  duplex._read = () => {
    targetStream?.resume();
  };

  return duplex;
}

async function streamJsonArray<T>(
  source: Readable,
  onItem: (item: T) => void
): Promise<void> {
  const arrayStream = streamArray.withParserAsStream();

  await pipeline(
    source,
    createAutoGunzip(),
    arrayStream,
    async function consumeArray(items: AsyncIterable<{ key: number; value: T }>) {
      for await (const chunk of items) {
        if (chunk && chunk.value !== undefined && chunk.value !== null) {
          onItem(chunk.value);
        }
      }
    }
  );
}

/**
 * Pass 1: Stream Brreg underenheter (gzipped or plain JSON array).
 * Keeps active NACE 41-43 branches and collects their parent orgnrs.
 */
export async function streamUnderenheter(
  source: Readable
): Promise<UnderenheterPassResult> {
  const branches: SlimUnderenhet[] = [];
  const neededParentOrgnrs = new Set<string>();
  let totalStreamed = 0;

  await streamJsonArray<RawBrregUnderenhet>(source, (raw) => {
    totalStreamed++;
    if (!isUnitActive(raw)) return;

    const orgnr = normalizeOrgnr(raw.organisasjonsnummer);
    if (!orgnr) return;

    const cat = mapNaceToCategory(raw.naeringskode1?.kode, raw.naeringskode2?.kode);
    if (cat === null) return;

    const parentOrgnr = normalizeOrgnr(raw.overordnetEnhet);
    if (parentOrgnr) {
      neededParentOrgnrs.add(parentOrgnr);
    }

    branches.push({
      orgnr,
      overordnetEnhet: parentOrgnr,
      name: (raw.navn ?? '').trim() || orgnr,
      cat,
      mva: Boolean(raw.registrertIMvaregisteret),
      emp: Math.max(0, Math.round(Number(raw.antallAnsatte ?? 0) || 0)),
      address: raw.beliggenhetsadresse ?? raw.postadresse ?? null,
    });
  });

  return { branches, neededParentOrgnrs, totalStreamed };
}

/**
 * Pass 2: Stream Brreg enheter (gzipped or plain JSON array).
 * Keeps active entities matching NACE 41-43 OR present in neededParentOrgnrs.
 */
export async function streamEnheter(
  source: Readable,
  neededParentOrgnrs: ReadonlySet<string>
): Promise<EnheterPassResult> {
  const enheter = new Map<string, SlimEnhet>();
  const inactiveParentOrgnrs = new Set<string>();
  let totalStreamed = 0;

  await streamJsonArray<RawBrregEnhet>(source, (raw) => {
    totalStreamed++;
    const orgnr = normalizeOrgnr(raw.organisasjonsnummer);
    if (!orgnr) return;

    const orgForm = normalizeOrgForm(raw.organisasjonsform);
    const isNeededParent = neededParentOrgnrs.has(orgnr);
    if (!isUnitActive(raw) || orgForm === 'KBO') {
      if (isNeededParent) {
        inactiveParentOrgnrs.add(orgnr);
      }
      return;
    }

    const cat = mapNaceToCategory(raw.naeringskode1?.kode, raw.naeringskode2?.kode);
    if (cat === null && !isNeededParent) {
      return;
    }

    enheter.set(orgnr, {
      orgnr,
      name: (raw.navn ?? '').trim() || orgnr,
      cat,
      mva: Boolean(raw.registrertIMvaregisteret),
      emp: Math.max(0, Math.round(Number(raw.antallAnsatte ?? 0) || 0)),
      orgForm,
      hjemmeside: raw.hjemmeside?.trim() || null,
      address: raw.forretningsadresse ?? raw.postadresse ?? null,
    });
  });

  return { enheter, inactiveParentOrgnrs, totalStreamed };
}

/**
 * Merges Pass 1 (underenheter) and Pass 2 (enheter) with DiBK Sentral godkjenning data.
 * Deduplicates parents that have >= 1 kept underenheter, inherits parent attributes,
 * and enforces the active quality filter: (mva || emp >= 1 || hasSentralGodkjenning).
 */
export function mergeAndFilterBrregUnits(
  pass1: UnderenheterPassResult,
  pass2: EnheterPassResult,
  sgApprovals: ReadonlyMap<string, SgSummary>,
  optOutOrgnrs?: ReadonlySet<string>
): { candidates: BrregCandidate[]; stats: BrregPipelineStats } {
  const candidates: BrregCandidate[] = [];
  const parentsWithBranches = new Set<string>();
  let filteredOutQuality = 0;

  for (const branch of pass1.branches) {
    if (
      optOutOrgnrs?.has(branch.orgnr) ||
      (branch.overordnetEnhet && optOutOrgnrs?.has(branch.overordnetEnhet))
    ) {
      filteredOutQuality++;
      continue;
    }

    if (branch.overordnetEnhet) {
      if (pass2.inactiveParentOrgnrs.has(branch.overordnetEnhet)) {
        filteredOutQuality++;
        continue;
      }
      parentsWithBranches.add(branch.overordnetEnhet);
    }

    const parent = branch.overordnetEnhet
      ? pass2.enheter.get(branch.overordnetEnhet)
      : undefined;

    const mva = branch.mva || Boolean(parent?.mva);
    const hasSg =
      sgApprovals.has(branch.orgnr) ||
      Boolean(branch.overordnetEnhet && sgApprovals.has(branch.overordnetEnhet));

    if (!mva && branch.emp < 1 && !hasSg) {
      filteredOutQuality++;
      continue;
    }

    let flags = FLAG_IS_BRANCH;
    if (mva) flags |= FLAG_MVA;
    if (hasSg) flags |= FLAG_SENTRAL_GODKJENNING;
    if (parent?.orgForm === 'ENK') flags |= FLAG_IS_ENK;

    candidates.push({
      orgnr: branch.orgnr,
      parentOrgnr: branch.overordnetEnhet,
      name: branch.name,
      cat: branch.cat,
      flags,
      emp: branch.emp,
      orgForm: parent?.orgForm ?? null,
      hjemmeside: parent?.hjemmeside ?? null,
      address: branch.address,
    });
  }

  for (const enhet of pass2.enheter.values()) {
    // Only emit enhet directly when it has NO kept underenheter and is NACE 41-43
    if (parentsWithBranches.has(enhet.orgnr)) {
      continue;
    }
    if (enhet.cat === null) {
      continue;
    }
    if (optOutOrgnrs?.has(enhet.orgnr)) {
      filteredOutQuality++;
      continue;
    }

    const hasSg = sgApprovals.has(enhet.orgnr);
    if (!enhet.mva && enhet.emp < 1 && !hasSg) {
      filteredOutQuality++;
      continue;
    }

    let flags = 0;
    if (enhet.mva) flags |= FLAG_MVA;
    if (hasSg) flags |= FLAG_SENTRAL_GODKJENNING;
    if (enhet.orgForm === 'ENK') flags |= FLAG_IS_ENK;

    candidates.push({
      orgnr: enhet.orgnr,
      parentOrgnr: null,
      name: enhet.name,
      cat: enhet.cat,
      flags,
      emp: enhet.emp,
      orgForm: enhet.orgForm,
      hjemmeside: enhet.hjemmeside,
      address: enhet.address,
    });
  }

  return {
    candidates,
    stats: {
      underenheterStreamed: pass1.totalStreamed,
      underenheterKept: pass1.branches.length,
      enheterStreamed: pass2.totalStreamed,
      enheterKept: pass2.enheter.size,
      emittedCandidates: candidates.length,
      filteredOutQuality,
    },
  };
}

/**
 * Pure stream-based entry point for testing or custom stream sources.
 */
export async function processBrregStreams(
  underenheterStream: Readable,
  enheterStream: Readable,
  sgApprovals: ReadonlyMap<string, SgSummary>,
  optOutOrgnrs?: ReadonlySet<string>
): Promise<{ candidates: BrregCandidate[]; stats: BrregPipelineStats }> {
  const pass1 = await streamUnderenheter(underenheterStream);
  const pass2 = await streamEnheter(enheterStream, pass1.neededParentOrgnrs);
  return mergeAndFilterBrregUnits(pass1, pass2, sgApprovals, optOutOrgnrs);
}

async function fetchResponseStream(
  url: string,
  fetchImpl: typeof fetch,
  headerTimeoutMs = 60_000,
  idleTimeoutMs = 90_000
): Promise<Readable> {
  const controller = new AbortController();
  const headerTimer = setTimeout(() => {
    controller.abort(new DOMException('Response headers timed out', 'TimeoutError'));
  }, headerTimeoutMs);
  headerTimer.unref?.();

  let response: Response;
  try {
    response = await fetchImpl(url, { signal: controller.signal });
  } finally {
    clearTimeout(headerTimer);
  }

  if (!response.ok || !response.body) {
    throw new Error(`Brreg download failed: ${response.status} ${response.statusText} (${url})`);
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
          }, idleTimeoutMs);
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

  return Readable.from(readWithIdleTimeout());
}

/**
 * Runs the full two-pass Brreg bulk download and streaming merge against data.brreg.no.
 */
export async function fetchAndMergeBrreg(
  sgApprovals: ReadonlyMap<string, SgSummary>,
  options: BrregFetchOptions = {}
): Promise<{ candidates: BrregCandidate[]; stats: BrregPipelineStats }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const logger = options.logger ?? console.log;
  const underUrl = options.underenheterUrl ?? BRREG_UNDERENHETER_URL;
  const enheterUrl = options.enheterUrl ?? BRREG_ENHETER_URL;

  logger(`[brreg] Pass 1: Streaming underenheter from ${underUrl}...`);
  const underStream = await fetchResponseStream(underUrl, fetchImpl);
  const pass1 = await streamUnderenheter(underStream);
  logger(
    `[brreg] Pass 1 complete: ${pass1.branches.length}/${pass1.totalStreamed} active NACE 41-43 branches, ${pass1.neededParentOrgnrs.size} needed parents`
  );

  logger(`[brreg] Pass 2: Streaming enheter from ${enheterUrl}...`);
  const enheterStream = await fetchResponseStream(enheterUrl, fetchImpl);
  const pass2 = await streamEnheter(enheterStream, pass1.neededParentOrgnrs);
  logger(
    `[brreg] Pass 2 complete: ${pass2.enheter.size}/${pass2.totalStreamed} kept entities`
  );

  const result = mergeAndFilterBrregUnits(pass1, pass2, sgApprovals, options.optOutOrgnrs);
  logger(
    `[brreg] Merged & filtered: ${result.stats.emittedCandidates} candidates (${result.stats.filteredOutQuality} filtered by quality/status)`
  );

  return result;
}
