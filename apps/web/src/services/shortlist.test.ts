// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadShortlist, saveShortlist, SHORTLIST_STORAGE_KEY } from './shortlist.ts';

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

describe('shortlist storage service', () => {
  let storage: Storage;

  beforeEach(() => {
    vi.restoreAllMocks();
    storage = ensureStorage();
    storage.clear();
  });

  it('saves and loads deduplicated orgnrs', () => {
    expect(loadShortlist()).toEqual([]);

    saveShortlist(['912345678', ' 987654321 ', '912345678', '']);
    expect(loadShortlist()).toEqual(['912345678', '987654321']);
    expect(JSON.parse(storage.getItem(SHORTLIST_STORAGE_KEY) ?? '[]')).toEqual([
      '912345678',
      '987654321',
    ]);
  });

  it('recovers cleanly from corrupt JSON and storage exceptions', () => {
    storage.setItem(SHORTLIST_STORAGE_KEY, '{not-valid-json');
    expect(loadShortlist()).toEqual([]);

    storage.setItem(SHORTLIST_STORAGE_KEY, JSON.stringify([123, null, '999888777']));
    expect(loadShortlist()).toEqual(['999888777']);

    const spyTarget =
      typeof Storage !== 'undefined' && storage instanceof Storage ? Storage.prototype : storage;
    vi.spyOn(spyTarget, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(loadShortlist()).toEqual([]);

    vi.spyOn(spyTarget, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => saveShortlist(['912345678'])).not.toThrow();
  });
});
