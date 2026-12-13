import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CATEGORY_BY_ID,
  CATEGORY_BY_KEY,
  type CategoryId,
  type CategoryKey,
} from '@norsk-entreprenor-kart/shared';
import {
  DEFAULT_VIEWPORT,
  type CompanySizeFilter,
  type MapViewport,
  type MinTiltaksklasse,
  type UrlState,
} from '../types/contracts.ts';

const VALID_SIZE_FILTERS = new Set<CompanySizeFilter>([
  'all',
  'solo',
  'small',
  'medium',
  'large',
]);

const MIN_LAT = -85;
const MAX_LAT = 85;
const MIN_LNG = -180;
const MAX_LNG = 180;
const MIN_ZOOM = 1;
const MAX_ZOOM = 22;

function parseFiniteNumber(raw: string | null): number | null {
  if (raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

function roundViewport(vp: MapViewport): MapViewport {
  return {
    lat: Number(vp.lat.toFixed(5)),
    lng: Number(vp.lng.toFixed(5)),
    z: Number(vp.z.toFixed(2)),
  };
}

function isDefaultViewport(vp: MapViewport): boolean {
  return (
    Math.abs(vp.lat - DEFAULT_VIEWPORT.lat) < 1e-5 &&
    Math.abs(vp.lng - DEFAULT_VIEWPORT.lng) < 1e-5 &&
    Math.abs(vp.z - DEFAULT_VIEWPORT.z) < 0.01
  );
}

function normalizeCategories(categories: readonly CategoryId[]): CategoryId[] {
  const valid = new Set<CategoryId>();
  for (const cat of categories) {
    if (cat in CATEGORY_BY_ID) {
      valid.add(cat);
    }
  }
  return Array.from(valid).sort((a, b) => a - b);
}

function categoriesEqual(a: readonly CategoryId[], b: readonly CategoryId[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function normalizeOrg(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^\d{9}$/.test(trimmed) ? trimmed : null;
}

export function parseUrlState(search: string): UrlState {
  const params = new URLSearchParams(search);

  const rawLat = parseFiniteNumber(params.get('lat'));
  const rawLng = parseFiniteNumber(params.get('lng'));
  const hasValidCoords =
    rawLat !== null &&
    rawLng !== null &&
    rawLat >= MIN_LAT &&
    rawLat <= MAX_LAT &&
    rawLng >= MIN_LNG &&
    rawLng <= MAX_LNG;

  const rawZoom = parseFiniteNumber(params.get('z'));
  const hasValidZoom =
    rawZoom !== null && rawZoom >= MIN_ZOOM && rawZoom <= MAX_ZOOM;

  const lat = hasValidCoords ? rawLat : DEFAULT_VIEWPORT.lat;
  const lng = hasValidCoords ? rawLng : DEFAULT_VIEWPORT.lng;
  const z = hasValidZoom ? rawZoom : DEFAULT_VIEWPORT.z;

  const catRaw = params.get('cat');
  const parsedCats: CategoryId[] = [];
  if (catRaw) {
    for (const token of catRaw.split(',')) {
      const trimmed = token.trim();
      if (!trimmed) continue;
      if (/^\d+$/.test(trimmed)) {
        const num = Number(trimmed) as CategoryId;
        if (num in CATEGORY_BY_ID) {
          parsedCats.push(num);
        }
      } else if (trimmed in CATEGORY_BY_KEY) {
        parsedCats.push(CATEGORY_BY_KEY[trimmed as CategoryKey].id);
      }
    }
  }

  const rawTk = params.get('tk');
  const minTk: MinTiltaksklasse =
    rawTk === '1' || rawTk === '2' || rawTk === '3'
      ? (Number(rawTk) as 1 | 2 | 3)
      : null;

  const sgRaw = params.get('sg');
  const sgOnly = sgRaw === '1' || sgRaw === 'true' || minTk !== null;

  const rawSize = params.get('size');
  const size: CompanySizeFilter =
    rawSize && VALID_SIZE_FILTERS.has(rawSize as CompanySizeFilter)
      ? (rawSize as CompanySizeFilter)
      : 'all';

  const rawMva = params.get('mva');
  const mvaOnly = rawMva === '1' || rawMva === 'true';

  const org = normalizeOrg(params.get('org'));

  return {
    lat,
    lng,
    z,
    categories: normalizeCategories(parsedCats),
    sgOnly,
    minTk,
    size,
    mvaOnly,
    org,
  };
}

export function serializeUrlState(state: UrlState): string {
  const params = new URLSearchParams();
  const vp = roundViewport(state);

  if (!isDefaultViewport(vp)) {
    params.set('lat', String(vp.lat));
    params.set('lng', String(vp.lng));
    params.set('z', String(vp.z));
  }

  const cats = normalizeCategories(state.categories);
  if (cats.length > 0) {
    params.set('cat', cats.join(','));
  }

  if (state.sgOnly || state.minTk !== null) {
    params.set('sg', '1');
  }

  if (state.minTk !== null) {
    params.set('tk', String(state.minTk));
  }

  if (state.size !== 'all') {
    params.set('size', state.size);
  }

  if (state.mvaOnly) {
    params.set('mva', '1');
  }

  if (state.org) {
    params.set('org', state.org);
  }

  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

function buildTargetUrl(state: UrlState): string {
  const search = serializeUrlState(state);
  return `${window.location.pathname}${search}${window.location.hash}`;
}

export function useUrlState() {
  const [urlState, setUrlState] = useState<UrlState>(() =>
    typeof window !== 'undefined'
      ? parseUrlState(window.location.search)
      : {
          ...DEFAULT_VIEWPORT,
          categories: [],
          sgOnly: false,
          minTk: null,
          size: 'all',
          mvaOnly: false,
          org: null,
        }
  );

  const stateRef = useRef<UrlState>(urlState);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = () => {
      const next = parseUrlState(window.location.search);
      stateRef.current = next;
      setUrlState(next);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const setViewport = useCallback((vp: MapViewport) => {
    if (
      !Number.isFinite(vp.lat) ||
      !Number.isFinite(vp.lng) ||
      !Number.isFinite(vp.z)
    ) {
      return;
    }

    const rounded = roundViewport(vp);
    const prev = stateRef.current;
    if (
      rounded.lat === prev.lat &&
      rounded.lng === prev.lng &&
      rounded.z === prev.z
    ) {
      return;
    }

    const next: UrlState = { ...prev, ...rounded };
    stateRef.current = next;
    setUrlState(next);

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', buildTargetUrl(next));
    }
  }, []);

  const setCategories = useCallback((categories: CategoryId[]) => {
    const normalized = normalizeCategories(categories);
    const prev = stateRef.current;
    if (categoriesEqual(normalized, prev.categories)) {
      return;
    }

    const next: UrlState = { ...prev, categories: normalized };
    stateRef.current = next;
    setUrlState(next);

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', buildTargetUrl(next));
    }
  }, []);

  const setSgOnly = useCallback((sgOnly: boolean) => {
    const prev = stateRef.current;
    const nextMinTk = sgOnly ? prev.minTk : null;
    if (sgOnly === prev.sgOnly && nextMinTk === prev.minTk) {
      return;
    }

    const next: UrlState = { ...prev, sgOnly, minTk: nextMinTk };
    stateRef.current = next;
    setUrlState(next);

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', buildTargetUrl(next));
    }
  }, []);

  const setMinTk = useCallback((minTk: MinTiltaksklasse) => {
    const prev = stateRef.current;
    const nextSgOnly = minTk !== null ? true : prev.sgOnly;
    if (minTk === prev.minTk && nextSgOnly === prev.sgOnly) {
      return;
    }

    const next: UrlState = { ...prev, minTk, sgOnly: nextSgOnly };
    stateRef.current = next;
    setUrlState(next);

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', buildTargetUrl(next));
    }
  }, []);

  const setSize = useCallback((size: CompanySizeFilter) => {
    const prev = stateRef.current;
    if (size === prev.size) {
      return;
    }

    const next: UrlState = { ...prev, size };
    stateRef.current = next;
    setUrlState(next);

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', buildTargetUrl(next));
    }
  }, []);

  const setMvaOnly = useCallback((mvaOnly: boolean) => {
    const prev = stateRef.current;
    if (mvaOnly === prev.mvaOnly) {
      return;
    }

    const next: UrlState = { ...prev, mvaOnly };
    stateRef.current = next;
    setUrlState(next);

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', buildTargetUrl(next));
    }
  }, []);

  const resetFilters = useCallback(() => {
    const prev = stateRef.current;
    if (
      prev.categories.length === 0 &&
      !prev.sgOnly &&
      prev.minTk === null &&
      prev.size === 'all' &&
      !prev.mvaOnly
    ) {
      return;
    }

    const next: UrlState = {
      ...prev,
      categories: [],
      sgOnly: false,
      minTk: null,
      size: 'all',
      mvaOnly: false,
    };
    stateRef.current = next;
    setUrlState(next);

    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', buildTargetUrl(next));
    }
  }, []);

  const setSelectedOrg = useCallback((org: string | null) => {
    const normalized = normalizeOrg(org);
    const prev = stateRef.current;
    if (normalized === prev.org) {
      return;
    }

    const next: UrlState = { ...prev, org: normalized };
    stateRef.current = next;
    setUrlState(next);

    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', buildTargetUrl(next));
    }
  }, []);

  return {
    urlState,
    setViewport,
    setCategories,
    setSgOnly,
    setMinTk,
    setSize,
    setMvaOnly,
    resetFilters,
    setSelectedOrg,
  };
}
