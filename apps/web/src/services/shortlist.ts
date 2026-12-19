export const SHORTLIST_STORAGE_KEY = 'norsk-entreprenor-kart:shortlist';

function normalizeOrgnrList(input: unknown): string[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of input) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function loadShortlist(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [];
    }
    const raw = window.localStorage.getItem(SHORTLIST_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    return normalizeOrgnrList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveShortlist(orgnrs: string[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    const normalized = normalizeOrgnrList(orgnrs);
    window.localStorage.setItem(SHORTLIST_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors (private mode / quota exceeded)
  }
}
