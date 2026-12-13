import type { BrregDetail } from '../types/contracts.ts';

export function normalizeWebsiteUrl(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export async function fetchBrregDetail(
  orgnr: string,
  _isBranch: boolean,
  _signal?: AbortSignal
): Promise<BrregDetail> {
  return { orgnr, navn: '', fetchedLive: false };
}
