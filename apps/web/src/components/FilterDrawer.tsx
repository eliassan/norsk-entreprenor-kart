import { useEffect, useId, useRef, useState } from 'react';
import { Award, Check, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { CATEGORIES } from '@norsk-entreprenor-kart/shared';
import type {
  CompanySizeFilter,
  FilterDrawerProps,
  MinTiltaksklasse,
} from '../types/contracts.ts';
import { getMessages } from '../i18n/index.ts';
import { useHorizontalSwipeClose } from '../hooks/useHorizontalSwipeClose.ts';
import { CategoryBadge } from './CategoryIcon.tsx';

const SIZE_OPTIONS: readonly CompanySizeFilter[] = [
  'all',
  'solo',
  'small',
  'medium',
  'large',
];

const TK_OPTIONS: readonly MinTiltaksklasse[] = [null, 1, 2, 3];

export function FilterDrawer({
  open,
  lang,
  categories,
  sgOnly,
  minTk,
  size,
  mvaOnly,
  filteredCount,
  totalCount,
  categoryCounts,
  onToggleCategory,
  onClearCategories,
  onToggleSgOnly,
  onChangeMinTk,
  onChangeSize,
  onToggleMvaOnly,
  onResetAll,
  onClose,
}: FilterDrawerProps) {
  const t = getMessages(lang);
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const { panelRef, panelStyle, backdropStyle, handlers: swipeHandlers } =
    useHorizontalSwipeClose({
      open,
      direction: 'left',
      mobileOnly: true,
      onClose,
    });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const hasActiveFilters =
    categories.length > 0 || sgOnly || minTk !== null || size !== 'all' || mvaOnly;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex justify-start sm:z-20">
      {/* Mobile-only backdrop so desktop remains non-blocking over the map */}
      <div
        className="pointer-events-auto fixed inset-0 bg-slate-900/30 backdrop-blur-[1px] sm:hidden"
        style={backdropStyle}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        ref={panelRef}
        id="filter-drawer"
        role="dialog"
        aria-modal={isMobile ? true : undefined}
        aria-labelledby={titleId}
        style={panelStyle}
        {...swipeHandlers}
        className="pointer-events-auto relative z-10 flex h-[100svh] w-full max-w-[320px] touch-pan-y flex-col border-r border-slate-200 bg-white/95 shadow-2xl shadow-slate-900/20 backdrop-blur-md overscroll-contain sm:fixed sm:top-[76px] sm:bottom-14 sm:left-4 sm:h-auto sm:w-[328px] sm:max-w-[328px] sm:touch-auto sm:rounded-2xl sm:border"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label={t.filters.closeLabel}
              title={t.filters.closeLabel}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-blue-600 transition-colors hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
            </button>
            <h2 id={titleId} className="text-sm font-semibold text-slate-900">
              {t.filters.title}
            </h2>
            <span
              aria-live="polite"
              className="truncate rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
            >
              {totalCount > 0 ? t.search.countShowing(filteredCount, totalCount) : t.search.countLoading}
            </span>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={t.filters.closeLabel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable filter sections */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
          {/* 1. Trade categories */}
          <section aria-labelledby={`${titleId}-cats`}>
            <div className="mb-2 flex items-center justify-between">
              <h3
                id={`${titleId}-cats`}
                className="text-xs font-semibold tracking-wide text-slate-500 uppercase"
              >
                {t.filters.categoriesHeading}
              </h3>
              {categories.length > 0 && (
                <button
                  type="button"
                  onClick={onClearCategories}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  {t.filters.clearCategories}
                </button>
              )}
            </div>

            <div className="space-y-1">
              {CATEGORIES.map((cat) => {
                const active = categories.includes(cat.id);
                const catCount = categoryCounts?.[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onToggleCategory(cat.id)}
                    className={`flex min-h-9 w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200/80 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <CategoryBadge cat={cat.id} size="sm" />
                      <span className="truncate">{cat.label[lang]}</span>
                    </span>

                    <span className="flex shrink-0 items-center gap-1.5">
                      {typeof catCount === 'number' && (
                        <span
                          className={`text-[11px] tabular-nums ${
                            active ? 'text-slate-300' : 'text-slate-400'
                          }`}
                        >
                          {catCount.toLocaleString(lang === 'no' ? 'nb-NO' : 'en-US')}
                        </span>
                      )}
                      {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Sentral godkjenning + Minimum tiltaksklasse */}
          <section
            aria-labelledby={`${titleId}-sg`}
            className="border-t border-slate-100 pt-4"
          >
            <h3
              id={`${titleId}-sg`}
              className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase"
            >
              {t.filters.approvalHeading}
            </h3>

            <button
              type="button"
              role="switch"
              aria-checked={sgOnly}
              onClick={onToggleSgOnly}
              className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                sgOnly
                  ? 'border-amber-500 bg-amber-50 text-amber-950'
                  : 'border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Award
                  className={`h-4 w-4 shrink-0 ${sgOnly ? 'text-amber-600' : 'text-amber-500'}`}
                  aria-hidden="true"
                />
                <span className="truncate">{t.filters.sgOnlyLabel}</span>
              </span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full transition-colors ${
                  sgOnly ? 'bg-amber-500' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    sgOnly ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>

            <p className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-500">
              <CategoryBadge cat={0} size="xs" isApproved />
              <span>{t.filters.goldRingHint}</span>
            </p>

            <div className="mt-3">
              <div className="mb-1.5 text-[11px] font-medium text-slate-600">
                {t.filters.minTkLabel}
              </div>
              <div
                role="group"
                aria-label={t.filters.minTkLabel}
                className="grid grid-cols-4 gap-1"
              >
                {TK_OPTIONS.map((tk) => {
                  const active = minTk === tk;
                  const label = tk === null ? t.filters.tkAny : t.filters.tkOption(tk);
                  return (
                    <button
                      key={tk === null ? 'any' : String(tk)}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeMinTk(tk)}
                      className={`min-h-8 rounded-lg border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                        active
                          ? 'border-amber-500 bg-amber-500 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 3. Company size */}
          <section
            aria-labelledby={`${titleId}-size`}
            className="border-t border-slate-100 pt-4"
          >
            <h3
              id={`${titleId}-size`}
              className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase"
            >
              {t.filters.sizeHeading}
            </h3>
            <div
              role="group"
              aria-label={t.filters.sizeHeading}
              className="flex flex-wrap gap-1.5"
            >
              {SIZE_OPTIONS.map((opt) => {
                const active = size === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeSize(opt)}
                    className={`min-h-8 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {t.filters.sizes[opt]}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 4. MVA registration */}
          <section
            aria-labelledby={`${titleId}-mva`}
            className="border-t border-slate-100 pt-4"
          >
            <h3
              id={`${titleId}-mva`}
              className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase"
            >
              {t.filters.mvaHeading}
            </h3>
            <button
              type="button"
              role="switch"
              aria-checked={mvaOnly}
              onClick={onToggleMvaOnly}
              className={`flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                mvaOnly
                  ? 'border-blue-600 bg-blue-50 text-blue-950'
                  : 'border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="truncate">{t.filters.mvaOnlyLabel}</span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full transition-colors ${
                  mvaOnly ? 'bg-blue-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    mvaOnly ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>
          </section>

          {/* 5. Map symbols legend */}
          <section
            aria-labelledby={`${titleId}-legend`}
            className="border-t border-slate-100 pt-4"
          >
            <h3
              id={`${titleId}-legend`}
              className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase"
            >
              {t.filters.legendHeading}
            </h3>
            <ul className="space-y-2 text-[11px] text-slate-600">
              <li className="flex items-center gap-2.5">
                <svg
                  width="20"
                  height="24"
                  viewBox="0 0 64 76"
                  className="shrink-0"
                  aria-hidden="true"
                >
                  <path
                    d="M32 70 C32 70 8 46.5 8 28 A24 24 0 1 1 56 28 C56 46.5 32 70 32 70 Z"
                    fill="#ffffff"
                    stroke="#cbd5e1"
                    strokeWidth="3"
                  />
                  <circle cx="32" cy="28" r="19" fill="#2563eb" />
                </svg>
                <span>{t.filters.legendExact}</span>
              </li>
              <li className="flex items-center gap-2.5">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 64 64"
                  className="shrink-0"
                  aria-hidden="true"
                >
                  <circle cx="32" cy="32" r="28" fill="#2563eb" fillOpacity="0.16" />
                  <circle
                    cx="32"
                    cy="32"
                    r="25"
                    fill="none"
                    stroke="#334155"
                    strokeOpacity="0.78"
                    strokeWidth="4"
                    strokeDasharray="8 5"
                    strokeLinecap="round"
                  />
                  <circle cx="32" cy="32" r="18" fill="#ffffff" />
                  <circle cx="32" cy="32" r="15" fill="#2563eb" />
                </svg>
                <span>{t.filters.legendApprox}</span>
              </li>
              <li className="flex items-center gap-2.5">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 64 64"
                  className="shrink-0"
                  aria-hidden="true"
                >
                  <circle
                    cx="32"
                    cy="32"
                    r="27"
                    fill="#475569"
                    fillOpacity="0.14"
                    stroke="#475569"
                    strokeOpacity="0.82"
                    strokeWidth="4"
                    strokeDasharray="8 5"
                    strokeLinecap="round"
                  />
                  <circle
                    cx="32"
                    cy="32"
                    r="19"
                    fill="#475569"
                    stroke="#ffffff"
                    strokeWidth="3"
                  />
                  <text
                    x="32"
                    y="39"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="24"
                    fontWeight="700"
                    fontFamily="sans-serif"
                  >
                    5
                  </text>
                </svg>
                <span>{t.filters.legendPostalHub}</span>
              </li>
            </ul>
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 border-t border-slate-100 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onResetAll}
            disabled={!hasActiveFilters}
            className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.filters.resetAll}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 flex-1 items-center justify-center rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600 sm:hidden"
          >
            {t.filters.showResults(filteredCount)}
          </button>
        </div>
      </aside>
    </div>
  );
}
