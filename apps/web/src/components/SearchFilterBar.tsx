import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  LocateFixed,
  Loader2,
  MapPin,
  Navigation,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CATEGORY_BY_ID } from '@norsk-entreprenor-kart/shared';
import type {
  LocalSearchHit,
  PlaceSearchResult,
  SearchFilterBarProps,
} from '../types/contracts.ts';
import { getMessages } from '../i18n/index.ts';
import { searchGeonorge } from '../services/geonorge.ts';
import { CategoryBadge } from './CategoryIcon.tsx';

type DropdownItem =
  | { type: 'contractor'; id: string; hit: LocalSearchHit }
  | { type: 'place'; id: string; place: PlaceSearchResult };

const SEARCH_DEBOUNCE_MS = 200;

export function SearchFilterBar({
  lang,
  categories,
  sgOnly,
  filteredCount,
  totalCount,
  onToggleCategory,
  onToggleSgOnly,
  onLocalSearch,
  onSelectPlace,
  onSelectLocalHit,
  onLocateMe,
  topRightSlot,
  filterOpen = false,
  activeFilterCount = 0,
  onToggleFilterDrawer,
  minTk = null,
  size = 'all',
  mvaOnly = false,
  onChangeSize,
  onToggleMvaOnly,
  onResetAllFilters,
}: SearchFilterBarProps) {
  const t = getMessages(lang);
  const inputId = useId();
  const listboxId = useId();
  const contractorsGroupId = useId();
  const placesGroupId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState('');
  const [localHits, setLocalHits] = useState<LocalSearchHit[]>([]);
  const [placeHits, setPlaceHits] = useState<PlaceSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const searchSeqRef = useRef(0);

  const flatItems = useMemo<DropdownItem[]>(() => {
    const items: DropdownItem[] = [];
    for (const hit of localHits) {
      items.push({ type: 'contractor', id: `${listboxId}-c-${hit.orgnr}`, hit });
    }
    for (const place of placeHits) {
      items.push({ type: 'place', id: `${listboxId}-p-${place.id}`, place });
    }
    return items;
  }, [localHits, placeHits, listboxId]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      searchSeqRef.current += 1;
      setLocalHits([]);
      setPlaceHits([]);
      setIsSearching(false);
      setHasSearched(false);
      setActiveIndex(-1);
      return;
    }

    const seq = ++searchSeqRef.current;
    const controller = new AbortController();
    setIsSearching(true);

    const timer = setTimeout(async () => {
      try {
        const [localRes, geoRes] = await Promise.allSettled([
          onLocalSearch(trimmed),
          searchGeonorge(trimmed, controller.signal, lang),
        ]);

        if (seq !== searchSeqRef.current || controller.signal.aborted) {
          return;
        }

        const nextLocal = localRes.status === 'fulfilled' ? localRes.value : [];
        const nextGeo = geoRes.status === 'fulfilled' ? geoRes.value : [];
        setLocalHits(nextLocal);
        setPlaceHits(nextGeo);
        setHasSearched(true);
        setActiveIndex(nextLocal.length + nextGeo.length > 0 ? 0 : -1);
      } finally {
        if (seq === searchSeqRef.current && !controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, onLocalSearch, lang]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const selectDropdownItem = (item: DropdownItem) => {
    inputRef.current?.blur();
    if (
      document.activeElement instanceof HTMLElement &&
      rootRef.current?.contains(document.activeElement)
    ) {
      document.activeElement.blur();
    }
    if (item.type === 'contractor') {
      setQuery(item.hit.name);
      setIsOpen(false);
      setActiveIndex(-1);
      onSelectLocalHit(item.hit);
    } else {
      setQuery(item.place.label);
      setIsOpen(false);
      setActiveIndex(-1);
      onSelectPlace(item.place);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      if (isOpen) {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      if (flatItems.length === 0) return;
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(0);
        return;
      }
      setActiveIndex((prev) => (prev + 1) % flatItems.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      if (flatItems.length === 0) return;
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(flatItems.length - 1);
        return;
      }
      setActiveIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1));
      return;
    }

    if (event.key === 'Enter' && isOpen && activeIndex >= 0 && activeIndex < flatItems.length) {
      event.preventDefault();
      selectDropdownItem(flatItems[activeIndex]);
    }
  };

  const handleLocateMe = () => {
    setGeoError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError(t.search.nearMeUnavailable);
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onLocateMe({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(t.search.nearMeDenied);
        } else {
          setGeoError(t.search.nearMeError);
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60_000 }
    );
  };

  const showDropdown = isOpen && query.trim().length >= 2;
  const activeDescendantId =
    showDropdown && activeIndex >= 0 && activeIndex < flatItems.length
      ? flatItems[activeIndex].id
      : undefined;

  return (
    <div
      ref={rootRef}
      className="pointer-events-none flex w-full flex-col items-center gap-2"
    >
      {/* Unified Top-Center Floating Dock */}
      <div className="pointer-events-auto relative z-20 flex w-full flex-wrap items-center justify-between gap-1.5 rounded-2xl border border-slate-200/90 bg-white/95 p-1.5 shadow-xl shadow-slate-900/15 backdrop-blur-md sm:w-fit sm:max-w-full sm:flex-nowrap sm:justify-center sm:gap-1.5 sm:p-1.5">
        {onToggleFilterDrawer && (
          <>
            <button
              type="button"
              onClick={onToggleFilterDrawer}
              aria-expanded={filterOpen}
              aria-controls="filter-drawer"
              aria-label={filterOpen ? t.filters.closeLabel : t.filters.openLabel}
              title={t.filters.buttonLabel}
              className={`order-2 flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 sm:order-1 ${
                filterOpen || activeFilterCount > 0
                  ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                  : 'border-transparent bg-slate-100/80 text-slate-700 hover:bg-slate-200/70 hover:text-slate-900'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.filters.buttonLabel}</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex min-w-4.5 items-center justify-center rounded-full bg-amber-400 px-1 py-0.5 text-[10px] font-bold leading-none text-slate-950">
                  {activeFilterCount}
                </span>
              )}
            </button>
            <span className="hidden h-5 w-px shrink-0 bg-slate-200/90 sm:order-2 sm:block" aria-hidden="true" />
          </>
        )}

        <div className="order-1 relative flex w-full min-w-0 items-center gap-1.5 sm:order-3 sm:w-auto">
          <div className="relative flex min-w-0 flex-1 items-center rounded-xl border border-slate-200/80 bg-slate-50/90 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-500/20 sm:w-[240px] sm:flex-none md:w-[310px] lg:w-[380px]">
            <Search
              className="pointer-events-none ml-2.5 h-4 w-4 shrink-0 text-slate-400 sm:ml-3"
              aria-hidden="true"
            />
            <label htmlFor={inputId} className="sr-only">
              {t.search.inputLabel}
            </label>
            <input
              ref={inputRef}
              id={inputId}
              type="text"
              role="combobox"
              aria-expanded={showDropdown}
              aria-controls={listboxId}
              aria-autocomplete="list"
              aria-activedescendant={activeDescendantId}
              aria-haspopup="listbox"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setIsOpen(true);
              }}
              onFocus={() => {
                if (query.trim().length >= 2) {
                  setIsOpen(true);
                }
              }}
              onKeyDown={handleKeyDown}
              placeholder={t.search.placeholder}
              className="min-h-10 min-w-0 w-full bg-transparent px-2 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none sm:px-2.5 sm:text-sm"
            />
            {isSearching && (
              <Loader2
                className="mr-1.5 h-4 w-4 shrink-0 animate-spin text-slate-400 sm:mr-2"
                aria-hidden="true"
              />
            )}
            {query.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setLocalHits([]);
                  setPlaceHits([]);
                  setIsOpen(false);
                  setActiveIndex(-1);
                  inputRef.current?.focus();
                }}
                aria-label={t.search.clearSearch}
                className="mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600 sm:mr-1.5"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleLocateMe}
            disabled={locating}
            aria-label={locating ? t.search.nearMeLoading : t.search.nearMe}
            title={t.search.nearMe}
            className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-transparent bg-slate-100/80 px-2.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60 lg:px-3"
          >
            {locating ? (
              <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
            ) : (
              <LocateFixed className="h-4 w-4 text-blue-600" aria-hidden="true" />
            )}
            <span className="hidden lg:inline">{t.search.nearMe}</span>
          </button>

          {/* Grouped autocomplete dropdown anchored directly beneath the search bar */}
          {showDropdown && (
            <div
              id={listboxId}
              role="listbox"
              aria-label={t.search.inputLabel}
              className="pointer-events-auto absolute top-full right-0 left-0 z-30 mt-2.5 max-h-[min(20rem,50dvh)] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl shadow-slate-900/15 sm:w-[min(440px,calc(100vw-32px))]"
            >
            {isSearching && flatItems.length === 0 && (
              <div className="px-3.5 py-2.5 text-xs text-slate-500">{t.search.searching}</div>
            )}

            {!isSearching && hasSearched && flatItems.length === 0 && (
              <div className="px-3.5 py-2.5 text-xs text-slate-500">{t.search.noResults}</div>
            )}

            {localHits.length > 0 && (
              <div role="group" aria-labelledby={contractorsGroupId}>
                <div
                  id={contractorsGroupId}
                  className="px-3 py-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase"
                >
                  {t.search.contractorsGroup}
                </div>
                {localHits.map((hit, idx) => {
                  const itemId = `${listboxId}-c-${hit.orgnr}`;
                  const isSelected = idx === activeIndex;
                  return (
                    <div
                      key={itemId}
                      id={itemId}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        selectDropdownItem({ type: 'contractor', id: itemId, hit })
                      }
                      className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors ${
                        isSelected ? 'bg-blue-50 text-blue-950' : 'text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CategoryBadge cat={hit.cat} size="sm" isApproved={hit.isApproved} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{hit.name}</div>
                          <div className="truncate text-xs text-slate-500">
                            {hit.poststed ? `${hit.poststed} · ` : ''}
                            {hit.orgnr}
                          </div>
                        </div>
                      </div>
                      {hit.isApproved && (
                        <span
                          title={t.drawer.sentralGodkjenning}
                          className="shrink-0 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                        >
                          {t.search.approvedTag}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {placeHits.length > 0 && (
              <div
                role="group"
                aria-labelledby={placesGroupId}
                className={localHits.length > 0 ? 'mt-1 border-t border-slate-100 pt-1' : ''}
              >
                <div
                  id={placesGroupId}
                  className="px-3 py-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase"
                >
                  {t.search.placesGroup}
                </div>
                {placeHits.map((place, idx) => {
                  const flatIdx = localHits.length + idx;
                  const itemId = `${listboxId}-p-${place.id}`;
                  const isSelected = flatIdx === activeIndex;
                  return (
                    <div
                      key={itemId}
                      id={itemId}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(flatIdx)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        selectDropdownItem({ type: 'place', id: itemId, place })
                      }
                      className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors ${
                        isSelected ? 'bg-blue-50 text-blue-950' : 'text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {place.kind === 'address' ? (
                          <Navigation
                            className="h-4 w-4 shrink-0 text-slate-400"
                            aria-hidden="true"
                          />
                        ) : (
                          <MapPin
                            className="h-4 w-4 shrink-0 text-slate-400"
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium">{place.label}</div>
                          {place.subtitle && (
                            <div className="truncate text-xs text-slate-500">{place.subtitle}</div>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-400">
                        {place.kind === 'address' ? t.search.addressLabel : t.search.placeLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            </div>
          )}
        </div>

        {topRightSlot && (
          <>
            <span className="hidden h-5 w-px shrink-0 bg-slate-200/90 sm:order-4 sm:block" aria-hidden="true" />
            <div className="order-3 flex shrink-0 items-center gap-1.5 sm:order-5 sm:gap-1.5">
              {topRightSlot}
            </div>
          </>
        )}
      </div>

      {geoError && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto mx-auto flex w-full max-w-[440px] items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50/95 px-3 py-1.5 text-xs text-red-800 shadow-sm backdrop-blur-sm"
        >
          <span>{geoError}</span>
          <button
            type="button"
            onClick={() => setGeoError(null)}
            aria-label={t.search.clearSearch}
            className="rounded p-0.5 text-red-600 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Active filter pills + live filtered count below the top dock */}
      {(categories.length > 0 || sgOnly || minTk !== null || size !== 'all' || mvaOnly) && (
        <div
          aria-live="polite"
          className="pointer-events-auto flex w-full max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:w-fit sm:max-w-[min(100%,860px)] sm:flex-wrap sm:justify-center sm:overflow-visible sm:pb-0"
        >
          {categories.map((catId) => {
            const cat = CATEGORY_BY_ID[catId];
            if (!cat) return null;
            const label = cat.label[lang];
            return (
              <button
                key={catId}
                type="button"
                onClick={() => onToggleCategory(catId)}
                aria-label={t.filters.removeFilter(label)}
                className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full border border-slate-900 bg-slate-900 px-2.5 py-0.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <CategoryBadge cat={catId} size="xs" />
                <span>{label}</span>
                <X className="h-3 w-3 opacity-80" aria-hidden="true" />
              </button>
            );
          })}

          {(sgOnly || minTk !== null) && (
            <button
              type="button"
              onClick={onToggleSgOnly}
              aria-label={t.filters.removeFilter(t.search.sgToggleShort)}
              className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full border border-amber-500 bg-amber-500 px-2.5 py-0.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-amber-600 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <span>
                {t.search.sgToggleShort}
                {minTk !== null ? ` (${t.filters.tkOption(minTk)})` : ''}
              </span>
              <X className="h-3 w-3 opacity-90" aria-hidden="true" />
            </button>
          )}

          {size !== 'all' && onChangeSize && (
            <button
              type="button"
              onClick={() => onChangeSize('all')}
              aria-label={t.filters.removeFilter(t.filters.sizes[size])}
              className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full border border-slate-900 bg-slate-900 px-2.5 py-0.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <span>{t.filters.sizes[size]}</span>
              <X className="h-3 w-3 opacity-80" aria-hidden="true" />
            </button>
          )}

          {mvaOnly && onToggleMvaOnly && (
            <button
              type="button"
              onClick={onToggleMvaOnly}
              aria-label={t.filters.removeFilter(t.filters.mvaPill)}
              className="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-full border border-blue-600 bg-blue-600 px-2.5 py-0.5 text-xs font-medium text-white shadow-sm transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <span>{t.filters.mvaPill}</span>
              <X className="h-3 w-3 opacity-85" aria-hidden="true" />
            </button>
          )}

          <span className="shrink-0 rounded-full border border-slate-200/80 bg-white/95 px-2.5 py-0.5 text-xs font-medium text-slate-600 shadow-sm backdrop-blur-md">
            {totalCount > 0 ? t.search.countShowing(filteredCount, totalCount) : t.search.countLoading}
          </span>

          {onResetAllFilters && (
            <button
              type="button"
              onClick={onResetAllFilters}
              className="inline-flex min-h-7 shrink-0 items-center rounded-full border border-slate-200/90 bg-white/95 px-2.5 py-0.5 text-xs font-medium text-slate-700 shadow-sm backdrop-blur-md transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              {t.filters.resetAll}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
