import type { BrregDetail } from '../types/contracts.ts';

const BRREG_BASE_URL = 'https://data.brreg.no/enhetsregisteret/api';
const DEFAULT_TIMEOUT_MS = 8000;

const brregCache = new Map<string, BrregDetail>();

export function clearBrregCache(): void {
  brregCache.clear();
}

export function normalizeWebsiteUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Reject explicit non-HTTP(S) schemes like javascript:, data:, mailto:, etc.
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

interface CombinedSignal {
  signal: AbortSignal;
  cleanup: () => void;
  didTimeout: () => boolean;
}

function createTimedSignal(externalSignal?: AbortSignal, timeoutMs = DEFAULT_TIMEOUT_MS): CombinedSignal {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('Request timed out'));
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
    didTimeout: () => timedOut,
  };
}

function mapRawToBrregDetail(
  raw: Record<string, unknown>,
  fallbackOrgnr: string
): BrregDetail {
  return {
    orgnr: typeof raw.organisasjonsnummer === 'string' ? raw.organisasjonsnummer : fallbackOrgnr,
    navn: typeof raw.navn === 'string' ? raw.navn : '',
    organisasjonsform: raw.organisasjonsform as BrregDetail['organisasjonsform'],
    hjemmeside: typeof raw.hjemmeside === 'string' ? raw.hjemmeside : undefined,
    antallAnsatte: typeof raw.antallAnsatte === 'number' ? raw.antallAnsatte : undefined,
    registrertIMvaregisteret:
      typeof raw.registrertIMvaregisteret === 'boolean'
        ? raw.registrertIMvaregisteret
        : undefined,
    stiftelsesdato: typeof raw.stiftelsesdato === 'string' ? raw.stiftelsesdato : undefined,
    registreringsdatoEnhetsregisteret:
      typeof raw.registreringsdatoEnhetsregisteret === 'string'
        ? raw.registreringsdatoEnhetsregisteret
        : undefined,
    forretningsadresse: raw.forretningsadresse as BrregDetail['forretningsadresse'],
    beliggenhetsadresse: raw.beliggenhetsadresse as BrregDetail['beliggenhetsadresse'],
    postadresse: raw.postadresse as BrregDetail['postadresse'],
    naeringskode1: raw.naeringskode1 as BrregDetail['naeringskode1'],
    naeringskode2: raw.naeringskode2 as BrregDetail['naeringskode2'],
    overordnetEnhet: typeof raw.overordnetEnhet === 'string' ? raw.overordnetEnhet : undefined,
    fetchedLive: true,
  };
}

async function fetchJson(url: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return (await response.json()) as Record<string, unknown>;
}

export async function fetchBrregDetail(
  orgnr: string,
  isBranch: boolean,
  signal?: AbortSignal
): Promise<BrregDetail> {
  const cleanOrgnr = orgnr.trim();
  const cacheKey = `${isBranch ? 'u' : 'e'}:${cleanOrgnr}`;
  const cached = brregCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (signal?.aborted) {
    return { orgnr: cleanOrgnr, navn: '', fetchedLive: false, error: 'Aborted' };
  }

  const timed = createTimedSignal(signal);
  try {
    const endpoint = isBranch
      ? `${BRREG_BASE_URL}/underenheter/${encodeURIComponent(cleanOrgnr)}`
      : `${BRREG_BASE_URL}/enheter/${encodeURIComponent(cleanOrgnr)}`;

    const raw = await fetchJson(endpoint, timed.signal);
    const detail = mapRawToBrregDetail(raw, cleanOrgnr);

    // Branches often omit parent website, org form, founding date, or MVA flag.
    if (
      isBranch &&
      detail.overordnetEnhet &&
      (!detail.hjemmeside ||
        !detail.organisasjonsform ||
        !detail.stiftelsesdato ||
        detail.registrertIMvaregisteret === undefined)
    ) {
      try {
        const parentRaw = await fetchJson(
          `${BRREG_BASE_URL}/enheter/${encodeURIComponent(detail.overordnetEnhet)}`,
          timed.signal
        );
        const parent = mapRawToBrregDetail(parentRaw, detail.overordnetEnhet);
        detail.hjemmeside ??= parent.hjemmeside;
        detail.organisasjonsform ??= parent.organisasjonsform;
        detail.stiftelsesdato ??= parent.stiftelsesdato;
        if (detail.registrertIMvaregisteret === undefined) {
          detail.registrertIMvaregisteret = parent.registrertIMvaregisteret;
        }
      } catch {
        // Parent lookup is best-effort; keep branch live data if parent fails.
      }
    }

    brregCache.set(cacheKey, detail);
    return detail;
  } catch (err) {
    const errorMessage = timed.didTimeout()
      ? 'Timeout'
      : err instanceof Error
        ? err.message
        : 'Unknown error';
    return {
      orgnr: cleanOrgnr,
      navn: '',
      fetchedLive: false,
      error: errorMessage,
    };
  } finally {
    timed.cleanup();
  }
}
