import { useCallback, useState } from 'react';
import { DEFAULT_VIEWPORT, type MapViewport, type UrlState } from '../types/contracts.ts';
import type { CategoryId } from '@norsk-entreprenor-kart/shared';

export function useUrlState() {
  const [urlState, setUrlState] = useState<UrlState>({
    ...DEFAULT_VIEWPORT,
    categories: [],
    sgOnly: false,
    org: null,
  });

  const setViewport = useCallback((vp: MapViewport) => {
    setUrlState((prev) => ({ ...prev, ...vp }));
  }, []);

  const setCategories = useCallback((categories: CategoryId[]) => {
    setUrlState((prev) => ({ ...prev, categories }));
  }, []);

  const setSgOnly = useCallback((sgOnly: boolean) => {
    setUrlState((prev) => ({ ...prev, sgOnly }));
  }, []);

  const setSelectedOrg = useCallback((org: string | null) => {
    setUrlState((prev) => ({ ...prev, org }));
  }, []);

  return {
    urlState,
    setViewport,
    setCategories,
    setSgOnly,
    setSelectedOrg,
  };
}
