import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Bookmark, Check, Info, RefreshCw, Share2, X } from 'lucide-react';
import {
  buildPageTitle,
  unpackContractor,
  type CategoryId,
  type ContractorRecord,
  type ContractorsDataset,
  type MetaManifest,
} from '@norsk-entreprenor-kart/shared';
import { CompanyDrawer } from './components/CompanyDrawer.tsx';
import { FilterDrawer } from './components/FilterDrawer.tsx';
import { MapView } from './components/MapView.tsx';
import { SearchFilterBar } from './components/SearchFilterBar.tsx';
import { ShortlistDrawer } from './components/ShortlistDrawer.tsx';
import { useUrlState } from './hooks/useUrlState.ts';
import { formatAttributionDate, getInitialLanguage, getMessages, saveLanguage } from './i18n/index.ts';
import { loadShortlist, saveShortlist } from './services/shortlist.ts';
import type {
  CategoryCounts,
  Language,
  LocalSearchHit,
  MapViewport,
  PlaceSearchResult,
  WorkerRequest,
  WorkerResponse,
} from './types/contracts.ts';

interface PendingSearch {
  resolve: (hits: LocalSearchHit[]) => void;
  timeoutId: number;
}

async function fetchDatasetWithFallback(signal: AbortSignal): Promise<{
  dataset: ContractorsDataset;
  generatedAt: string;
}> {
  const baseUrl = import.meta.env.BASE_URL ?? '/';
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;

  let meta: MetaManifest | null = null;
  try {
    const metaResponse = await fetch(`${normalizedBase}data/meta.json`, { signal });
    if (metaResponse.ok) {
      const parsed = (await metaResponse.json()) as Partial<MetaManifest>;
      if (parsed && typeof parsed.dataFile === 'string' && parsed.dataFile.length > 0) {
        meta = parsed as MetaManifest;
      }
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    // Fall back to deterministic mock fixture when meta.json is absent in dev/test
  }

  const dataUrl = meta
    ? `${normalizedBase}data/${meta.dataFile}`
    : `${normalizedBase}data/mock-contractors.json`;

  const dataResponse = await fetch(dataUrl, { signal });
  if (!dataResponse.ok) {
    throw new Error(`HTTP ${dataResponse.status}`);
  }

  const dataset = (await dataResponse.json()) as ContractorsDataset;
  return {
    dataset,
    generatedAt: meta?.generatedAt ?? dataset.generatedAt ?? '',
  };
}

export default function App() {
  const {
    urlState,
    setViewport,
    setCategories,
    setSgOnly,
    setMinTk,
    setSize,
    setMvaOnly,
    resetFilters,
    setSelectedOrg,
  } = useUrlState();

  const [lang, setLang] = useState<Language>(() => getInitialLanguage());
  const t = useMemo(() => getMessages(lang), [lang]);
  const [linkCopied, setLinkCopied] = useState<boolean>(false);
  const linkCopiedTimerRef = useRef<number | null>(null);
  const [dataset, setDataset] = useState<ContractorsDataset | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadSeq, setReloadSeq] = useState<number>(0);
  const [attributionOpen, setAttributionOpen] = useState<boolean>(false);
  const footerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!attributionOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (footerRef.current && !footerRef.current.contains(event.target as Node)) {
        setAttributionOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAttributionOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [attributionOpen]);

  const [worker, setWorker] = useState<Worker | null>(null);
  const [datasetReady, setDatasetReady] = useState<boolean>(false);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [filteredCount, setFilteredCount] = useState<number>(0);
  const [categoryCounts, setCategoryCounts] = useState<CategoryCounts | null>(null);

  const [shortlistOrgnrs, setShortlistOrgnrs] = useState<string[]>(() => loadShortlist());
  const [shortlistOpen, setShortlistOpen] = useState<boolean>(false);
  const [filterOpen, setFilterOpen] = useState<boolean>(false);
  const [flyToTarget, setFlyToTarget] = useState<{
    lat: number;
    lng: number;
    zoom: number;
    seq: number;
  } | null>(null);

  const flyToSeqRef = useRef<number>(1);
  const searchRequestIdRef = useRef<number>(1);
  const pendingSearchesRef = useRef<Map<number, PendingSearch>>(new Map());
  const hasAppliedFilterRef = useRef<boolean>(false);

  useEffect(() => {
    document.documentElement.lang = lang === 'no' ? 'nb' : 'en';
  }, [lang]);

  useEffect(() => {
    return () => {
      if (linkCopiedTimerRef.current !== null) {
        window.clearTimeout(linkCopiedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);

    fetchDatasetWithFallback(controller.signal)
      .then(({ dataset: loadedDataset, generatedAt: loadedAt }) => {
        if (controller.signal.aborted) return;
        setDataset(loadedDataset);
        setGeneratedAt(loadedAt);
        setTotalCount(loadedDataset.count);
        setFilteredCount(loadedDataset.count);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        setLoadError(message);
        setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [reloadSeq]);

  useEffect(() => {
    const workerInstance = new Worker(
      new URL('./workers/supercluster.worker.ts', import.meta.url),
      { type: 'module' }
    );

    const handleMessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'READY') {
        setTotalCount(msg.totalCount);
        setFilteredCount(msg.filteredCount);
        if (msg.categoryCounts) {
          setCategoryCounts(msg.categoryCounts);
        }
        setDatasetReady(true);
      } else if (msg.type === 'FILTERED') {
        setFilteredCount(msg.filteredCount);
        if (msg.categoryCounts) {
          setCategoryCounts(msg.categoryCounts);
        }
      } else if (msg.type === 'SEARCH_RESULTS') {
        const pending = pendingSearchesRef.current.get(msg.requestId);
        if (pending) {
          pendingSearchesRef.current.delete(msg.requestId);
          window.clearTimeout(pending.timeoutId);
          pending.resolve(msg.hits);
        }
      }
    };

    workerInstance.addEventListener('message', handleMessage);
    setWorker(workerInstance);

    return () => {
      workerInstance.removeEventListener('message', handleMessage);
      for (const pending of pendingSearchesRef.current.values()) {
        window.clearTimeout(pending.timeoutId);
        pending.resolve([]);
      }
      pendingSearchesRef.current.clear();
      workerInstance.terminate();
      setWorker(null);
      setDatasetReady(false);
    };
  }, []);

  useEffect(() => {
    if (!worker || !dataset) return;
    setDatasetReady(false);
    hasAppliedFilterRef.current = false;
    const message: WorkerRequest = { type: 'INIT', dataset };
    worker.postMessage(message);
  }, [worker, dataset]);

  useEffect(() => {
    if (!worker || !datasetReady) return;
    const hasFilter =
      urlState.categories.length > 0 ||
      urlState.sgOnly ||
      urlState.minTk !== null ||
      urlState.size !== 'all' ||
      urlState.mvaOnly;
    if (!hasFilter && !hasAppliedFilterRef.current) {
      return;
    }
    hasAppliedFilterRef.current = true;
    const message: WorkerRequest = {
      type: 'SET_FILTER',
      categories: urlState.categories.length > 0 ? urlState.categories : null,
      sgOnly: urlState.sgOnly,
      minTk: urlState.minTk,
      size: urlState.size,
      mvaOnly: urlState.mvaOnly,
    };
    worker.postMessage(message);
  }, [
    worker,
    datasetReady,
    urlState.categories,
    urlState.sgOnly,
    urlState.minTk,
    urlState.size,
    urlState.mvaOnly,
  ]);

  const orgnrToIndex = useMemo(() => {
    const map = new Map<string, number>();
    if (!dataset) return map;
    for (let i = 0; i < dataset.count; i += 1) {
      const orgnr = dataset.orgnr[i];
      if (orgnr) {
        map.set(orgnr, i);
      }
    }
    return map;
  }, [dataset]);

  const getContractorByOrgnr = useCallback(
    (orgnr: string): ContractorRecord | null => {
      if (!dataset) return null;
      const idx = orgnrToIndex.get(orgnr);
      if (idx === undefined) return null;
      return unpackContractor(dataset, idx);
    },
    [dataset, orgnrToIndex]
  );

  const selectedContractor = useMemo(
    () => (urlState.org ? getContractorByOrgnr(urlState.org) : null),
    [urlState.org, getContractorByOrgnr]
  );

  useEffect(() => {
    document.title = buildPageTitle({
      lang,
      contractorName: selectedContractor?.name,
      contractorPoststed: selectedContractor?.poststed,
      categoryIds: urlState.categories,
      sgOnly: urlState.sgOnly,
    });
  }, [
    lang,
    selectedContractor?.name,
    selectedContractor?.poststed,
    urlState.categories,
    urlState.sgOnly,
  ]);

  const handleShareView = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const url = window.location.href;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setLinkCopied(true);
      if (linkCopiedTimerRef.current !== null) {
        window.clearTimeout(linkCopiedTimerRef.current);
      }
      linkCopiedTimerRef.current = window.setTimeout(() => {
        setLinkCopied(false);
        linkCopiedTimerRef.current = null;
      }, 2000);
    }
  }, []);

  const shortlistSet = useMemo(() => new Set(shortlistOrgnrs), [shortlistOrgnrs]);

  const shortlistContractors = useMemo(
    () =>
      shortlistOrgnrs
        .map((orgnr) => getContractorByOrgnr(orgnr))
        .filter((contractor): contractor is ContractorRecord => contractor !== null),
    [shortlistOrgnrs, getContractorByOrgnr]
  );

  const viewport: MapViewport = useMemo(
    () => ({ lat: urlState.lat, lng: urlState.lng, z: urlState.z }),
    [urlState.lat, urlState.lng, urlState.z]
  );

  const handleLanguageChange = useCallback((nextLang: Language) => {
    setLang(nextLang);
    saveLanguage(nextLang);
  }, []);

  const handleToggleCategory = useCallback(
    (cat: CategoryId) => {
      const exists = urlState.categories.includes(cat);
      const next = exists
        ? urlState.categories.filter((c) => c !== cat)
        : [...urlState.categories, cat];
      setCategories(next);
    },
    [urlState.categories, setCategories]
  );

  const handleClearCategories = useCallback(() => {
    setCategories([]);
  }, [setCategories]);

  const handleToggleSgOnly = useCallback(() => {
    setSgOnly(!urlState.sgOnly);
  }, [urlState.sgOnly, setSgOnly]);

  const handleToggleMvaOnly = useCallback(() => {
    setMvaOnly(!urlState.mvaOnly);
  }, [urlState.mvaOnly, setMvaOnly]);

  const handleToggleFilterDrawer = useCallback(() => {
    setFilterOpen((prev) => {
      const next = !prev;
      if (
        next &&
        typeof window !== 'undefined' &&
        window.matchMedia?.('(max-width: 639px)').matches
      ) {
        setShortlistOpen(false);
        setSelectedOrg(null);
      }
      return next;
    });
  }, [setSelectedOrg]);

  const activeFilterCount = useMemo(
    () =>
      urlState.categories.length +
      (urlState.sgOnly || urlState.minTk !== null ? 1 : 0) +
      (urlState.size !== 'all' ? 1 : 0) +
      (urlState.mvaOnly ? 1 : 0),
    [urlState.categories.length, urlState.sgOnly, urlState.minTk, urlState.size, urlState.mvaOnly]
  );

  const handleLocalSearch = useCallback(
    (query: string): Promise<LocalSearchHit[]> => {
      if (!worker || !datasetReady || !query.trim()) {
        return Promise.resolve([]);
      }
      const requestId = searchRequestIdRef.current++;
      return new Promise<LocalSearchHit[]>((resolve) => {
        const timeoutId = window.setTimeout(() => {
          if (pendingSearchesRef.current.delete(requestId)) {
            resolve([]);
          }
        }, 5000);

        pendingSearchesRef.current.set(requestId, { resolve, timeoutId });

        const message: WorkerRequest = {
          type: 'SEARCH',
          requestId,
          query,
          limit: 8,
        };
        worker.postMessage(message);
      });
    },
    [worker, datasetReady]
  );

  const triggerFlyTo = useCallback((lat: number, lng: number, zoom: number) => {
    setFlyToTarget({
      lat,
      lng,
      zoom,
      seq: flyToSeqRef.current++,
    });
  }, []);

  const handleSelectPlace = useCallback(
    (place: PlaceSearchResult) => {
      triggerFlyTo(place.lat, place.lon, place.zoom);
    },
    [triggerFlyTo]
  );

  const handleSelectLocalHit = useCallback(
    (hit: LocalSearchHit) => {
      triggerFlyTo(hit.lat, hit.lon, 14);
      setSelectedOrg(hit.orgnr);
    },
    [triggerFlyTo, setSelectedOrg]
  );

  const handleLocateMe = useCallback(
    (coords: { lat: number; lng: number }) => {
      triggerFlyTo(coords.lat, coords.lng, 13);
    },
    [triggerFlyTo]
  );

  const handleSelectContractor = useCallback(
    (contractor: ContractorRecord) => {
      setSelectedOrg(contractor.orgnr);
    },
    [setSelectedOrg]
  );

  const handleToggleShortlist = useCallback((orgnr: string) => {
    setShortlistOrgnrs((prev) => {
      const next = prev.includes(orgnr)
        ? prev.filter((item) => item !== orgnr)
        : [...prev, orgnr];
      saveShortlist(next);
      return next;
    });
  }, []);

  const handleRemoveShortlist = useCallback((orgnr: string) => {
    setShortlistOrgnrs((prev) => {
      const next = prev.filter((item) => item !== orgnr);
      saveShortlist(next);
      return next;
    });
  }, []);

  const handleClearShortlist = useCallback(() => {
    setShortlistOrgnrs([]);
    saveShortlist([]);
  }, []);

  const handleSelectShortlistContractor = useCallback(
    (contractor: ContractorRecord) => {
      triggerFlyTo(contractor.lat, contractor.lon, 14);
      setSelectedOrg(contractor.orgnr);
      setShortlistOpen(false);
    },
    [triggerFlyTo, setSelectedOrg]
  );

  const attributionDate = useMemo(
    () => (generatedAt ? formatAttributionDate(lang, generatedAt) : ''),
    [lang, generatedAt]
  );
  const nlodUrl =
    lang === 'en' ? 'https://data.norge.no/nlod/en/2.0' : 'https://data.norge.no/nlod/no/2.0';
  const footerLinkClass = 'underline-offset-2 hover:underline focus-visible:underline';

  const renderAttributionLinks = () => (
    <>
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noopener noreferrer"
        className={footerLinkClass}
      >
        {lang === 'en' ? '© OpenStreetMap contributors' : '© OpenStreetMap-bidragsytere'}
      </a>
      {' · '}
      <a
        href="https://openfreemap.org"
        target="_blank"
        rel="noopener noreferrer"
        className={footerLinkClass}
      >
        OpenFreeMap
      </a>
      {' · '}
      <a
        href="https://openmaptiles.org/"
        target="_blank"
        rel="noopener noreferrer"
        className={footerLinkClass}
      >
        © OpenMapTiles
      </a>
      {attributionDate && (
        <>
          {' · Data: '}
          <a
            href="https://data.brreg.no"
            target="_blank"
            rel="noopener noreferrer"
            className={footerLinkClass}
          >
            Brønnøysundregistrene
          </a>
          {' ('}
          <a
            href={nlodUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={footerLinkClass}
          >
            NLOD 2.0
          </a>
          {'), '}
          <a
            href="https://www.geonorge.no"
            target="_blank"
            rel="noopener noreferrer"
            className={footerLinkClass}
          >
            Kartverket
          </a>
          {' ('}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noopener noreferrer"
            className={footerLinkClass}
          >
            CC BY 4.0
          </a>
          {'), '}
          <a
            href="https://sgregister.dibk.no"
            target="_blank"
            rel="noopener noreferrer"
            className={footerLinkClass}
          >
            {lang === 'en' ? 'Source: DiBK' : 'Datakilde: DiBK'}
          </a>
          {lang === 'en'
            ? ` (fetched ${attributionDate}, `
            : ` (hentet ${attributionDate}, `}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noopener noreferrer"
            className={footerLinkClass}
          >
            CC BY 4.0
          </a>
          {')'}
        </>
      )}
      {' · '}
      <a
        href="https://github.com/eliassan/norsk-entreprenor-kart#data-freshness--privacy"
        target="_blank"
        rel="noopener noreferrer"
        className={footerLinkClass}
      >
        {lang === 'en' ? 'Privacy' : 'Personvern'}
      </a>
      {' · '}
      <a href="/fag/" className={footerLinkClass}>
        {t.footer.directory}
      </a>
      {' · '}
      <a href="/guider/sentral-godkjenning/" className={footerLinkClass}>
        {t.footer.guides}
      </a>
    </>
  );

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-slate-100 text-slate-900">
      <main className="relative h-full w-full">
        <h1 className="sr-only">
          {lang === 'no' ? 'Norsk Entreprenørkart' : 'Norwegian Contractor Map'}
        </h1>

        <MapView
          worker={worker}
          datasetReady={datasetReady}
          viewport={viewport}
          flyToTarget={flyToTarget}
          categories={urlState.categories}
          sgOnly={urlState.sgOnly}
          selectedOrgnr={urlState.org}
          lang={lang}
          onViewportChange={setViewport}
          onSelectContractor={handleSelectContractor}
          onFilteredCountChange={setFilteredCount}
        />

        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col justify-between p-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:p-4">
          {/* Top-center unified dock */}
          <div className="pointer-events-none min-w-0 w-full">
            <SearchFilterBar
              lang={lang}
              categories={urlState.categories}
              sgOnly={urlState.sgOnly}
              filteredCount={filteredCount}
              totalCount={totalCount}
              onToggleCategory={handleToggleCategory}
              onClearCategories={handleClearCategories}
              onToggleSgOnly={handleToggleSgOnly}
              onLocalSearch={handleLocalSearch}
              onSelectPlace={handleSelectPlace}
              onSelectLocalHit={handleSelectLocalHit}
              onLocateMe={handleLocateMe}
              filterOpen={filterOpen}
              activeFilterCount={activeFilterCount}
              onToggleFilterDrawer={handleToggleFilterDrawer}
              minTk={urlState.minTk}
              size={urlState.size}
              mvaOnly={urlState.mvaOnly}
              onChangeMinTk={setMinTk}
              onChangeSize={setSize}
              onToggleMvaOnly={handleToggleMvaOnly}
              onResetAllFilters={resetFilters}
              topRightSlot={
                <>
                  <button
                    type="button"
                    onClick={handleShareView}
                    aria-label={linkCopied ? t.share.linkCopied : t.share.shareViewAria}
                    title={linkCopied ? t.share.linkCopied : t.share.shareViewAria}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:px-3 ${
                      linkCopied
                        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                        : 'bg-slate-100/80 text-slate-800 hover:bg-slate-200/70'
                    }`}
                  >
                    {linkCopied ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Share2 className="h-3.5 w-3.5 shrink-0 text-slate-600" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">
                      {linkCopied ? t.share.linkCopied : t.share.shareView}
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-expanded={shortlistOpen}
                    onClick={() =>
                      setShortlistOpen((prev) => {
                        const next = !prev;
                        if (
                          next &&
                          typeof window !== 'undefined' &&
                          window.matchMedia?.('(max-width: 639px)').matches
                        ) {
                          setFilterOpen(false);
                        }
                        return next;
                      })
                    }
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-slate-100/80 px-2.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:px-3"
                  >
                    <Bookmark className="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                    <span>{lang === 'no' ? 'Lagret' : 'Shortlist'}</span>
                    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-slate-900 px-1.5 py-0.5 text-[11px] font-bold text-white">
                      {shortlistOrgnrs.length}
                    </span>
                  </button>

                  <div
                    role="group"
                    aria-label={lang === 'no' ? 'Språk' : 'Language'}
                    className="inline-flex items-center rounded-xl bg-slate-100/80 p-0.5"
                  >
                    <button
                      type="button"
                      aria-pressed={lang === 'no'}
                      onClick={() => handleLanguageChange('no')}
                      className={`min-h-8 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:px-2.5 ${
                        lang === 'no'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-200/70'
                      }`}
                    >
                      NO
                    </button>
                    <button
                      type="button"
                      aria-pressed={lang === 'en'}
                      onClick={() => handleLanguageChange('en')}
                      className={`min-h-8 rounded-lg px-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:px-2.5 ${
                        lang === 'en'
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:bg-slate-200/70'
                      }`}
                    >
                      EN
                    </button>
                  </div>
                </>
              }
            />
          </div>

          {/* Bottom status banners + attribution */}
          <div className="flex flex-col items-center gap-2">
            {loading && (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-1.5 text-xs font-medium text-slate-700 shadow-md ring-1 ring-slate-900/10 backdrop-blur-sm"
              >
                <span
                  className="h-2.5 w-2.5 animate-pulse rounded-full bg-blue-600"
                  aria-hidden="true"
                />
                <span>
                  {lang === 'no'
                    ? 'Laster entreprenørregister…'
                    : 'Loading contractor registry…'}
                </span>
              </div>
            )}

            {loadError && (
              <div
                role="alert"
                className="pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl bg-red-50/95 px-4 py-2.5 text-xs text-red-900 shadow-lg ring-1 ring-red-600/20 backdrop-blur-sm"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span className="flex-1">
                  {lang === 'no'
                    ? `Kunne ikke laste entreprenørdata (${loadError}).`
                    : `Failed to load contractor data (${loadError}).`}
                </span>
                <button
                  type="button"
                  onClick={() => setReloadSeq((seq) => seq + 1)}
                  className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>{lang === 'no' ? 'Prøv igjen' : 'Retry'}</span>
                </button>
              </div>
            )}

            <footer ref={footerRef} className="flex w-full justify-start sm:justify-center">
              <p className="pointer-events-auto hidden max-w-full rounded-xl bg-white/90 px-3 py-1 text-center text-[11px] leading-snug text-slate-700 shadow-sm ring-1 ring-slate-900/10 backdrop-blur-sm sm:block">
                {renderAttributionLinks()}
              </p>

              <div className="pointer-events-auto relative sm:hidden">
                <button
                  type="button"
                  aria-expanded={attributionOpen}
                  aria-controls="mobile-attribution-popover"
                  onClick={() => setAttributionOpen((prev) => !prev)}
                  className="inline-flex min-h-8 items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-slate-700 shadow-sm ring-1 ring-slate-900/10 backdrop-blur-sm transition-colors hover:bg-white focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  <Info className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span>© OSM · Info</span>
                </button>

                {attributionOpen && (
                  <div
                    id="mobile-attribution-popover"
                    role="region"
                    aria-label={
                      lang === 'en' ? 'Data sources and attribution' : 'Datakilder og lisens'
                    }
                    className="absolute bottom-full left-0 mb-2 w-[min(calc(100vw-20px),360px)] rounded-xl border border-slate-200 bg-white/95 p-3 text-[11px] leading-relaxed text-slate-700 shadow-xl ring-1 ring-slate-900/5 backdrop-blur-md"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {lang === 'en' ? 'Data sources & license' : 'Datakilder og lisens'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttributionOpen(false)}
                        aria-label={lang === 'en' ? 'Close' : 'Lukk'}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <p>{renderAttributionLinks()}</p>
                  </div>
                )}
              </div>
            </footer>
          </div>
        </div>
      </main>

      <FilterDrawer
        open={filterOpen}
        lang={lang}
        categories={urlState.categories}
        sgOnly={urlState.sgOnly}
        minTk={urlState.minTk}
        size={urlState.size}
        mvaOnly={urlState.mvaOnly}
        filteredCount={filteredCount}
        totalCount={totalCount}
        categoryCounts={categoryCounts}
        onToggleCategory={handleToggleCategory}
        onClearCategories={handleClearCategories}
        onToggleSgOnly={handleToggleSgOnly}
        onChangeMinTk={setMinTk}
        onChangeSize={setSize}
        onToggleMvaOnly={handleToggleMvaOnly}
        onResetAll={resetFilters}
        onClose={() => setFilterOpen(false)}
      />

      <CompanyDrawer
        contractor={selectedContractor}
        lang={lang}
        isShortlisted={selectedContractor ? shortlistSet.has(selectedContractor.orgnr) : false}
        onToggleShortlist={handleToggleShortlist}
        onClose={() => setSelectedOrg(null)}
      />

      <ShortlistDrawer
        open={shortlistOpen}
        lang={lang}
        contractors={shortlistContractors}
        onSelect={handleSelectShortlistContractor}
        onRemove={handleRemoveShortlist}
        onClearAll={handleClearShortlist}
        onClose={() => setShortlistOpen(false)}
      />
    </div>
  );
}
