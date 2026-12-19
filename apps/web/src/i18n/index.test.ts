// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatAttribution,
  formatAttributionDate,
  getInitialLanguage,
  getMessages,
  LANG_STORAGE_KEY,
  saveLanguage,
} from './index.ts';

function ensureStorage(): Storage {
  if (typeof window.localStorage !== 'undefined' && window.localStorage !== null) {
    return window.localStorage;
  }
  const store = new Map<string, string>();
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(window, 'localStorage', {
    value: mockStorage,
    configurable: true,
    writable: true,
  });
  return mockStorage;
}

describe('i18n', () => {
  let storage: Storage;

  beforeEach(() => {
    vi.restoreAllMocks();
    storage = ensureStorage();
    storage.clear();
  });

  it('defaults to Norwegian Bokmål and persists language selection', () => {
    expect(getInitialLanguage()).toBe('no');

    saveLanguage('en');
    expect(storage.getItem(LANG_STORAGE_KEY)).toBe('en');
    expect(getInitialLanguage()).toBe('en');

    saveLanguage('no');
    expect(getInitialLanguage()).toBe('no');
  });

  it('falls back to "no" on unknown stored value or storage errors', () => {
    storage.setItem(LANG_STORAGE_KEY, 'sv');
    expect(getInitialLanguage()).toBe('no');

    const spyTarget =
      typeof Storage !== 'undefined' && storage instanceof Storage ? Storage.prototype : storage;
    vi.spyOn(spyTarget, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(getInitialLanguage()).toBe('no');

    vi.spyOn(spyTarget, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => saveLanguage('en')).not.toThrow();
  });

  it('formats exact attribution strings for Norwegian and English', () => {
    const iso = '2026-12-13T03:00:00.000Z';
    expect(formatAttributionDate('no', iso)).toBe('13.12.2026');
    expect(formatAttributionDate('en', iso)).toBe('2026-12-13');
    expect(formatAttribution('no', iso)).toBe(
      '© OpenStreetMap-bidragsytere · OpenFreeMap · © OpenMapTiles · Data: Brønnøysundregistrene (NLOD 2.0), Kartverket (CC BY 4.0), Datakilde: DiBK (hentet 13.12.2026, CC BY 4.0)'
    );
    expect(formatAttribution('en', iso)).toBe(
      '© OpenStreetMap contributors · OpenFreeMap · © OpenMapTiles · Data: Brønnøysundregistrene (NLOD 2.0), Kartverket (CC BY 4.0), Source: DiBK (fetched 2026-12-13, CC BY 4.0)'
    );
  });

  it('provides localized dictionaries for both languages', () => {
    expect(getMessages('no').search.nearMe).toBe('Nær meg');
    expect(getMessages('en').search.nearMe).toBe('Near me');
  });
});
