import type { SgSummary } from '@norsk-entreprenor-kart/shared';

export const DIBK_ENTERPRISES_URL = 'https://sgregister.dibk.no/api/enterprises';
export const DIBK_ACCEPT_HEADER = 'application/vnd.sgpub.v2';

const DEFAULT_MAX_REQUESTS_PER_WINDOW = 300;
const DEFAULT_WINDOW_MS = 5 * 60 * 1000;
const DEFAULT_MIN_DELAY_MS = 100;
const DEFAULT_BASE_BACKOFF_MS = 1000;
const DEFAULT_MAX_RETRIES = 5;
const MAX_SG_AREAS = 6;

const ACTIVE_STATUS_VALUES = new Set([
  'gyldig',
  'aktiv',
  'godkjent',
  'valid',
  'active',
  'gyldig godkjenning',
]);

const INACTIVE_STATUS_VALUES = new Set([
  'utgått',
  'utgatt',
  'utløpt',
  'utlopt',
  'trukket',
  'tilbakekalt',
  'opphørt',
  'opphort',
  'ugyldig',
  'inaktiv',
  'avslått',
  'avslatt',
  'expired',
  'revoked',
  'inactive',
  'withdrawn',
  'cancelled',
]);

export interface DibkFetchOptions {
  url?: string;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  maxRequestsPerWindow?: number;
  windowMs?: number;
  minDelayMs?: number;
  baseBackoffMs?: number;
  maxRetries?: number;
  logger?: (msg: string) => void;
}

interface RawCodeOrLabel {
  kode?: string;
  code?: string;
  navn?: string;
  name?: string;
  beskrivelse?: string;
  description?: string;
  status?: string;
  approved?: boolean | null;
  approval_period_to?: string | null;
}

export interface RawDibkApprovalArea {
  funksjon?: string | RawCodeOrLabel | null;
  function?: string | RawCodeOrLabel | null;
  function_xml?: string | null;
  fagomraade?: string | RawCodeOrLabel | null;
  fagområde?: string | RawCodeOrLabel | null;
  omraade?: string | RawCodeOrLabel | null;
  område?: string | RawCodeOrLabel | null;
  arbeidsomraade?: string | RawCodeOrLabel | null;
  arbeidsområde?: string | RawCodeOrLabel | null;
  subjectArea?: string | RawCodeOrLabel | null;
  subject_area?: string | RawCodeOrLabel | null;
  beskrivelse?: string | null;
  navn?: string | null;
  name?: string | null;
  tiltaksklasse?: number | string | RawCodeOrLabel | null;
  klasse?: number | string | RawCodeOrLabel | null;
  class?: number | string | RawCodeOrLabel | null;
  grade?: number | string | RawCodeOrLabel | null;
  godkjenningsstatus?: string | RawCodeOrLabel | boolean | null;
  status?: string | RawCodeOrLabel | boolean | null;
  gyldigTil?: string | null;
  validTo?: string | null;
  utlopsdato?: string | null;
}

export interface RawDibkEnterprise {
  organisasjonsnummer?: string | number | null;
  organizational_number?: string | number | null;
  orgnr?: string | number | null;
  enterpriseNumber?: string | number | null;
  godkjenningsstatus?: string | RawCodeOrLabel | boolean | null;
  approvalStatus?: string | RawCodeOrLabel | boolean | null;
  status?: string | RawCodeOrLabel | boolean | null;
  erGodkjent?: boolean | null;
  valid?: boolean | null;
  gyldigTil?: string | null;
  validTo?: string | null;
  utlopsdato?: string | null;
  tiltaksklasse?: number | string | null;
  maxTiltaksklasse?: number | string | null;
  valid_approval_areas?: RawDibkApprovalArea[] | null;
  godkjenningsomraader?: RawDibkApprovalArea[] | null;
  godkjenningsområder?: RawDibkApprovalArea[] | null;
  approvalAreas?: RawDibkApprovalArea[] | null;
  godkjenninger?: RawDibkApprovalArea[] | null;
  areas?: RawDibkApprovalArea[] | null;
}

interface RawHalResponse {
  _embedded?: Record<string, unknown>;
  _links?: {
    next?: { href?: string } | string;
  };
  next?: string | null;
  enterprises?: RawDibkEnterprise[];
  items?: RawDibkEnterprise[];
  data?: RawDibkEnterprise[];
  content?: RawDibkEnterprise[];
  page?: {
    number?: number;
    size?: number;
    totalPages?: number;
    totalElements?: number;
  };
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractText(val: unknown): string | null {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return String(val);
  }
  if (val && typeof val === 'object') {
    const obj = val as RawCodeOrLabel;
    return (
      extractText(obj.beskrivelse) ??
      extractText(obj.description) ??
      extractText(obj.navn) ??
      extractText(obj.name) ??
      extractText(obj.kode) ??
      extractText(obj.code) ??
      extractText(obj.status)
    );
  }
  return null;
}

function extractCode(val: unknown): string | null {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (val && typeof val === 'object') {
    const obj = val as RawCodeOrLabel;
    return extractText(obj.kode) ?? extractText(obj.code) ?? extractText(obj.navn) ?? extractText(obj.beskrivelse);
  }
  return null;
}

function isFutureOrToday(dateStr: string | null | undefined, nowMs: number): boolean {
  if (!dateStr) return true;
  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) return true;
  // Allow approvals whose expiry date is today or later (end of UTC day)
  return parsed + 86_400_000 >= nowMs;
}

function evaluateStatusField(rawStatus: unknown): 'active' | 'inactive' | 'unknown' {
  if (rawStatus === true) return 'active';
  if (rawStatus === false) return 'inactive';
  if (rawStatus == null) return 'unknown';

  const candidates: string[] = [];
  if (typeof rawStatus === 'string') {
    candidates.push(rawStatus);
  } else if (typeof rawStatus === 'object') {
    const obj = rawStatus as RawCodeOrLabel;
    if (typeof obj.approved === 'boolean') {
      return obj.approved ? 'active' : 'inactive';
    }
    for (const v of [obj.kode, obj.code, obj.status, obj.navn, obj.beskrivelse, obj.description]) {
      if (typeof v === 'string' && v.trim()) {
        candidates.push(v);
      }
    }
  }

  for (const candidate of candidates) {
    const norm = candidate.trim().toLowerCase();
    if (INACTIVE_STATUS_VALUES.has(norm)) return 'inactive';
    if (ACTIVE_STATUS_VALUES.has(norm)) return 'active';
  }

  return candidates.length > 0 ? 'inactive' : 'unknown';
}

export function isDibkApprovalActive(
  enterprise: RawDibkEnterprise,
  nowMs: number = Date.now()
): boolean {
  const statusObj =
    enterprise.status && typeof enterprise.status === 'object'
      ? (enterprise.status as RawCodeOrLabel)
      : null;
  const expiryDate =
    enterprise.gyldigTil ??
    enterprise.validTo ??
    enterprise.utlopsdato ??
    statusObj?.approval_period_to;

  if (!isFutureOrToday(expiryDate, nowMs)) {
    return false;
  }

  if (enterprise.godkjenningsstatus !== undefined && enterprise.godkjenningsstatus !== null) {
    return evaluateStatusField(enterprise.godkjenningsstatus) === 'active';
  }

  if (enterprise.approvalStatus !== undefined && enterprise.approvalStatus !== null) {
    return evaluateStatusField(enterprise.approvalStatus) === 'active';
  }

  if (enterprise.status !== undefined && enterprise.status !== null) {
    return evaluateStatusField(enterprise.status) === 'active';
  }

  if (typeof enterprise.erGodkjent === 'boolean') {
    return enterprise.erGodkjent;
  }

  if (typeof enterprise.valid === 'boolean') {
    return enterprise.valid;
  }

  return false;
}

function normalizeFunctionCode(raw: unknown): string {
  const code = extractCode(raw);
  if (!code) return '';
  const upper = code.trim().toUpperCase();
  if (upper === 'UTF' || upper.startsWith('UTFØR') || upper.startsWith('UTFOR')) return 'UTF';
  if (upper === 'PRO' || upper.startsWith('PROSJEKT')) return 'PRO';
  if (upper === 'KTR' || upper.startsWith('KONTROLL')) return 'KTR';
  if (upper === 'SØK' || upper === 'SOK' || upper.startsWith('SØK')) return 'SØK';
  return upper;
}

function parseTiltaksklasse(raw: unknown): (1 | 2 | 3) | null {
  const text = extractText(raw);
  if (!text) return null;
  const match = text.match(/[123]/);
  if (!match) return null;
  const num = Number(match[0]);
  if (num === 1 || num === 2 || num === 3) return num;
  return null;
}

function extractEnterpriseOrgnr(enterprise: RawDibkEnterprise): string | null {
  const raw =
    enterprise.organisasjonsnummer ??
    enterprise.organizational_number ??
    enterprise.orgnr ??
    enterprise.enterpriseNumber;
  if (raw == null) return null;
  const digits = String(raw).replace(/\s+/g, '');
  return /^\d{9}$/.test(digits) ? digits : null;
}

function getRawAreas(enterprise: RawDibkEnterprise): RawDibkApprovalArea[] {
  const list =
    enterprise.valid_approval_areas ??
    enterprise.godkjenningsomraader ??
    enterprise.godkjenningsområder ??
    enterprise.approvalAreas ??
    enterprise.godkjenninger ??
    enterprise.areas;
  return Array.isArray(list) ? list : [];
}

/**
 * Extracts a compact SgSummary from a DiBK enterprise if its approval status is active/valid.
 * Returns null if the enterprise has no valid active approval or lacks a valid 9-digit orgnr.
 */
export function extractSgSummary(
  enterprise: RawDibkEnterprise,
  nowMs: number = Date.now()
): { orgnr: string; summary: SgSummary } | null {
  const orgnr = extractEnterpriseOrgnr(enterprise);
  if (!orgnr || !isDibkApprovalActive(enterprise, nowMs)) {
    return null;
  }

  const rawAreas = getRawAreas(enterprise);
  let maxClass: 1 | 2 | 3 =
    parseTiltaksklasse(enterprise.maxTiltaksklasse ?? enterprise.tiltaksklasse) ?? 1;

  interface ParsedArea {
    label: string;
    tk: 1 | 2 | 3;
  }
  const parsedAreas: ParsedArea[] = [];
  const seenLabels = new Set<string>();

  for (const area of rawAreas) {
    if (!area || typeof area !== 'object') continue;

    const areaStatus = area.godkjenningsstatus ?? area.status;
    if (areaStatus !== undefined && areaStatus !== null) {
      if (evaluateStatusField(areaStatus) === 'inactive') continue;
    }
    if (!isFutureOrToday(area.gyldigTil ?? area.validTo ?? area.utlopsdato, nowMs)) {
      continue;
    }

    const fnCode = normalizeFunctionCode(area.function_xml ?? area.function ?? area.funksjon);
    const subject =
      extractText(area.subject_area) ??
      extractText(area.fagomraade) ??
      extractText(area.fagområde) ??
      extractText(area.omraade) ??
      extractText(area.område) ??
      extractText(area.arbeidsomraade) ??
      extractText(area.arbeidsområde) ??
      extractText(area.subjectArea) ??
      extractText(area.beskrivelse) ??
      extractText(area.navn) ??
      extractText(area.name);

    const tk =
      parseTiltaksklasse(area.grade ?? area.tiltaksklasse ?? area.klasse ?? area.class) ?? 1;
    if (tk > maxClass) {
      maxClass = tk;
    }

    if (!subject) continue;
    const prefix = fnCode ? `${fnCode}: ` : '';
    const label = `${prefix}${subject} (tk ${tk})`;
    if (!seenLabels.has(label)) {
      seenLabels.add(label);
      parsedAreas.push({ label, tk });
    }
  }

  // Sort highest tiltaksklasse first so the most significant approvals appear in top 6
  parsedAreas.sort((a, b) => b.tk - a.tk || a.label.localeCompare(b.label, 'nb'));

  return {
    orgnr,
    summary: {
      maxClass,
      areas: parsedAreas.slice(0, MAX_SG_AREAS).map((a) => a.label),
    },
  };
}

function extractPageItems(payload: unknown): RawDibkEnterprise[] {
  if (Array.isArray(payload)) {
    return payload as RawDibkEnterprise[];
  }
  if (!payload || typeof payload !== 'object') {
    return [];
  }
  const obj = payload as RawHalResponse;

  if (obj._embedded && typeof obj._embedded === 'object') {
    if (Array.isArray(obj._embedded.enterprises)) {
      return obj._embedded.enterprises as RawDibkEnterprise[];
    }
    for (const val of Object.values(obj._embedded)) {
      if (Array.isArray(val)) {
        return val as RawDibkEnterprise[];
      }
    }
  }

  for (const key of ['enterprises', 'items', 'data', 'content'] as const) {
    if (Array.isArray(obj[key])) {
      return obj[key] as RawDibkEnterprise[];
    }
  }

  return [];
}

function resolveNextPageUrl(payload: unknown, currentUrl: string): string | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return null;
  }
  const obj = payload as RawHalResponse;

  const linkNext = obj._links?.next;
  if (typeof linkNext === 'string' && linkNext.trim()) {
    return new URL(linkNext, currentUrl).toString();
  }
  if (linkNext && typeof linkNext === 'object' && typeof linkNext.href === 'string' && linkNext.href.trim()) {
    return new URL(linkNext.href, currentUrl).toString();
  }
  if (typeof obj.next === 'string' && obj.next.trim()) {
    return new URL(obj.next, currentUrl).toString();
  }

  if (
    obj.page &&
    typeof obj.page.number === 'number' &&
    typeof obj.page.totalPages === 'number' &&
    obj.page.number + 1 < obj.page.totalPages
  ) {
    const nextUrl = new URL(currentUrl);
    nextUrl.searchParams.set('page', String(obj.page.number + 1));
    if (typeof obj.page.size === 'number') {
      nextUrl.searchParams.set('size', String(obj.page.size));
    }
    return nextUrl.toString();
  }

  return null;
}

function parseRetryAfterMs(headerValue: string | null, nowMs: number): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - nowMs);
  }
  return null;
}

class SlidingWindowRateLimiter {
  private readonly timestamps: number[] = [];

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly minDelayMs: number,
    private readonly now: () => number,
    private readonly sleep: (ms: number) => Promise<void>
  ) {}

  async waitTurn(): Promise<void> {
    while (true) {
      const current = this.now();
      while (this.timestamps.length > 0 && current - this.timestamps[0] >= this.windowMs) {
        this.timestamps.shift();
      }

      if (this.timestamps.length >= this.maxRequests) {
        const waitMs = Math.max(1, this.windowMs - (current - this.timestamps[0]));
        await this.sleep(waitMs);
        continue;
      }

      if (this.timestamps.length > 0 && this.minDelayMs > 0) {
        const elapsed = current - this.timestamps[this.timestamps.length - 1];
        if (elapsed < this.minDelayMs) {
          await this.sleep(this.minDelayMs - elapsed);
          continue;
        }
      }

      this.timestamps.push(this.now());
      return;
    }
  }
}

async function fetchJsonWithRetry(
  url: string,
  rateLimiter: SlidingWindowRateLimiter,
  options: Required<
    Pick<
      DibkFetchOptions,
      'fetchImpl' | 'sleep' | 'now' | 'baseBackoffMs' | 'maxRetries' | 'logger'
    >
  >
): Promise<unknown> {
  let attempt = 0;
  while (true) {
    await rateLimiter.waitTurn();
    let response: Response;
    try {
      response = await options.fetchImpl(url, {
        headers: {
          Accept: DIBK_ACCEPT_HEADER,
        },
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      if (attempt >= options.maxRetries) {
        throw err;
      }
      const delayMs = options.baseBackoffMs * 2 ** attempt;
      options.logger(`[dibk] Network error on ${url}, retrying in ${delayMs}ms (attempt ${attempt + 1})`);
      await options.sleep(delayMs);
      attempt++;
      continue;
    }

    if (response.ok) {
      return await response.json();
    }

    const isRetryable = response.status === 429 || (response.status >= 500 && response.status < 600);
    if (!isRetryable || attempt >= options.maxRetries) {
      throw new Error(`DiBK API error ${response.status} ${response.statusText} for ${url}`);
    }

    const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'), options.now());
    const expBackoffMs = options.baseBackoffMs * 2 ** attempt;
    const waitMs = retryAfterMs !== null ? Math.max(retryAfterMs, expBackoffMs) : expBackoffMs;
    options.logger(
      `[dibk] HTTP ${response.status} on ${url}, backing off ${waitMs}ms (attempt ${attempt + 1}/${options.maxRetries})`
    );
    await options.sleep(waitMs);
    attempt++;
  }
}

/**
 * Fetches all active Sentral godkjenning enterprises from DiBK v2 API.
 * Respects HAL/page pagination, rate limits (<= 300 req / 5 min), and 429/5xx backoff.
 */
export async function fetchDibkApprovals(
  options: DibkFetchOptions = {}
): Promise<Map<string, SgSummary>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const maxRequestsPerWindow = options.maxRequestsPerWindow ?? DEFAULT_MAX_REQUESTS_PER_WINDOW;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const minDelayMs = options.minDelayMs ?? DEFAULT_MIN_DELAY_MS;
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const logger = options.logger ?? console.log;

  const rateLimiter = new SlidingWindowRateLimiter(
    maxRequestsPerWindow,
    windowMs,
    minDelayMs,
    now,
    sleep
  );

  const approvals = new Map<string, SgSummary>();
  const visitedUrls = new Set<string>();
  let nextUrl: string | null = options.url ?? DIBK_ENTERPRISES_URL;
  let pageCount = 0;
  let totalRaw = 0;

  while (nextUrl && !visitedUrls.has(nextUrl)) {
    visitedUrls.add(nextUrl);
    pageCount++;

    const payload = await fetchJsonWithRetry(nextUrl, rateLimiter, {
      fetchImpl,
      sleep,
      now,
      baseBackoffMs,
      maxRetries,
      logger,
    });

    const items = extractPageItems(payload);
    totalRaw += items.length;
    const currentNow = now();

    for (const item of items) {
      const extracted = extractSgSummary(item, currentNow);
      if (extracted) {
        approvals.set(extracted.orgnr, extracted.summary);
      }
    }

    const candidateNext = resolveNextPageUrl(payload, nextUrl);
    nextUrl = candidateNext && items.length > 0 ? candidateNext : null;
  }

  logger(
    `[dibk] Fetched ${pageCount} page(s), ${totalRaw} enterprises -> ${approvals.size} active approvals`
  );

  return approvals;
}
