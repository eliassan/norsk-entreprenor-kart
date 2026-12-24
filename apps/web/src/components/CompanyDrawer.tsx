import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import {
  Award,
  Building2,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  MapPin,
  Share2,
  Star,
  Users,
  X,
} from 'lucide-react';
import { CATEGORY_BY_ID } from '@norsk-entreprenor-kart/shared';
import type { BrregAddress, BrregDetail, CompanyDrawerProps } from '../types/contracts.ts';
import { translateNaceDescription, translateOrgForm } from '../i18n/externalData.ts';
import { getMessages } from '../i18n/index.ts';
import { fetchBrregDetail, normalizeWebsiteUrl } from '../services/brreg.ts';
import { copyTextToClipboard } from '../services/clipboard.ts';
import { CategoryBadge } from './CategoryIcon.tsx';

function formatAddress(addr?: BrregAddress, hideStreet = false): string | null {
  if (!addr) return null;
  const postal = [addr.postnummer, addr.poststed].filter(Boolean).join(' ').trim();
  if (hideStreet) {
    return postal || null;
  }
  const lines = (addr.adresse ?? []).map((l) => l.trim()).filter(Boolean);
  const parts = [...lines, postal].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
}

function isDesktopViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(min-width: 640px)').matches)
  );
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
}

const DISMISS_ANIMATION_MS = 180;

interface DragState {
  active: boolean;
  fromHandle: boolean;
  pointerId: number | null;
  startX: number;
  startY: number;
  startTime: number;
  lastY: number;
  lastTime: number;
  locked: boolean;
}

const INITIAL_DRAG_STATE: DragState = {
  active: false,
  fromHandle: false,
  pointerId: null,
  startX: 0,
  startY: 0,
  startTime: 0,
  lastY: 0,
  lastTime: 0,
  locked: false,
};

export function CompanyDrawer({
  contractor,
  lang,
  isShortlisted,
  onToggleShortlist,
  onClose,
}: CompanyDrawerProps) {
  const t = getMessages(lang);
  const headingId = useId();
  const [brreg, setBrreg] = useState<BrregDetail | null>(null);
  const [loadingLive, setLoadingLive] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDismissing, setIsDismissing] = useState(false);

  const sheetRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState>({ ...INITIAL_DRAG_STATE });
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const shareCopiedTimerRef = useRef<number | null>(null);

  const clearCopiedTimers = useCallback(() => {
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
    if (shareCopiedTimerRef.current !== null) {
      window.clearTimeout(shareCopiedTimerRef.current);
      shareCopiedTimerRef.current = null;
    }
  }, []);

  const clearDismissTimer = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  const resetDrag = useCallback(() => {
    dragRef.current = { ...INITIAL_DRAG_STATE };
    setIsDragging(false);
    setDragY(0);
  }, []);

  const triggerAnimatedClose = useCallback(() => {
    clearDismissTimer();
    if (prefersReducedMotion()) {
      dragRef.current = { ...INITIAL_DRAG_STATE };
      setIsDragging(false);
      setIsDismissing(false);
      setDragY(0);
      onClose();
      return;
    }
    dragRef.current = { ...INITIAL_DRAG_STATE };
    setIsDragging(false);
    setIsDismissing(true);
    dismissTimerRef.current = setTimeout(() => {
      dismissTimerRef.current = null;
      setIsDismissing(false);
      setDragY(0);
      onClose();
    }, DISMISS_ANIMATION_MS);
  }, [clearDismissTimer, onClose]);

  const finishDrag = useCallback(() => {
    const state = dragRef.current;
    if (!state.active) return;

    const currentDragY = Math.max(0, state.lastY - state.startY);
    const elapsedMs = Math.max(1, state.lastTime - state.startTime);
    const velocity = currentDragY / elapsedMs;
    const sheetHeight = sheetRef.current?.getBoundingClientRect().height || 400;
    const distanceThreshold = Math.min(110, sheetHeight * 0.28);

    const shouldDismiss =
      state.locked && (currentDragY >= distanceThreshold || (currentDragY >= 36 && velocity >= 0.55));

    if (shouldDismiss) {
      triggerAnimatedClose();
    } else {
      resetDrag();
    }
  }, [resetDrag, triggerAnimatedClose]);

  useEffect(() => {
    clearDismissTimer();
    dragRef.current = { ...INITIAL_DRAG_STATE };
    setDragY(0);
    setIsDragging(false);
    setIsDismissing(false);
  }, [contractor?.orgnr, clearDismissTimer]);

  useEffect(() => clearDismissTimer, [clearDismissTimer]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (isDesktopViewport() || isDismissing) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;

    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea')) {
      return;
    }

    const now = performance.now();
    dragRef.current = {
      active: true,
      fromHandle: true,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTime: now,
      lastY: event.clientY,
      lastTime: now,
      locked: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (!state.active || !state.fromHandle || state.pointerId !== event.pointerId) return;

    const dy = event.clientY - state.startY;
    const dx = event.clientX - state.startX;

    if (!state.locked) {
      if (dy > 4 && dy >= Math.abs(dx)) {
        state.locked = true;
        setIsDragging(true);
        try {
          event.currentTarget.setPointerCapture?.(event.pointerId);
        } catch {
          // Ignore unsupported pointer capture (e.g. synthetic events in tests)
        }
      } else if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        resetDrag();
        return;
      } else {
        return;
      }
    }

    state.lastY = event.clientY;
    state.lastTime = performance.now();
    setDragY(Math.max(0, dy));
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (!state.active || !state.fromHandle || state.pointerId !== event.pointerId) return;
    state.lastY = event.clientY;
    state.lastTime = performance.now();
    finishDrag();
  };

  const handlePointerCancel = (event: ReactPointerEvent<HTMLElement>) => {
    const state = dragRef.current;
    if (!state.active || !state.fromHandle || state.pointerId !== event.pointerId) return;
    resetDrag();
  };

  const handleBodyTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    if (isDesktopViewport() || isDismissing) return;
    const body = bodyRef.current;
    if (!body || body.scrollTop > 0) return;

    const touch = event.touches[0];
    if (!touch) return;
    const now = performance.now();
    dragRef.current = {
      active: true,
      fromHandle: false,
      pointerId: null,
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: now,
      lastY: touch.clientY,
      lastTime: now,
      locked: false,
    };
  };

  const handleBodyTouchMove = (event: ReactTouchEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state.active || state.fromHandle) return;
    const touch = event.touches[0];
    if (!touch) return;

    const dy = touch.clientY - state.startY;
    const dx = touch.clientX - state.startX;

    if (!state.locked) {
      if (dy < -4 || (bodyRef.current && bodyRef.current.scrollTop > 0)) {
        // User is scrolling down through the sheet content; let native scroll handle it.
        resetDrag();
        return;
      }
      if (dy > 8 && dy > Math.abs(dx)) {
        state.locked = true;
        setIsDragging(true);
      } else {
        return;
      }
    }

    if (event.cancelable) {
      event.preventDefault();
    }
    state.lastY = touch.clientY;
    state.lastTime = performance.now();
    setDragY(Math.max(0, dy));
  };

  const handleBodyTouchEnd = () => {
    const state = dragRef.current;
    if (!state.active || state.fromHandle) return;
    finishDrag();
  };

  const handleBodyTouchCancel = () => {
    const state = dragRef.current;
    if (!state.active || state.fromHandle) return;
    resetDrag();
  };

  useEffect(() => {
    clearCopiedTimers();
    setCopied(false);
    setShareCopied(false);
    if (!contractor) {
      setBrreg(null);
      setLoadingLive(false);
      return;
    }

    const controller = new AbortController();
    setBrreg(null);
    setLoadingLive(true);

    fetchBrregDetail(contractor.orgnr, contractor.isBranch, controller.signal)
      .then((detail) => {
        if (!controller.signal.aborted) {
          setBrreg(detail);
          setLoadingLive(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadingLive(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [contractor?.orgnr, contractor?.isBranch]);

  useEffect(() => {
    if (!contractor) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [contractor, onClose]);

  useEffect(() => {
    return () => {
      clearCopiedTimers();
    };
  }, [clearCopiedTimers]);

  if (!contractor) {
    return null;
  }

  const catMeta = CATEGORY_BY_ID[contractor.cat];
  const displayName = (brreg?.navn && brreg.navn.trim()) || contractor.name;
  const isEnk = contractor.isEnk || brreg?.organisasjonsform?.kode?.toUpperCase() === 'ENK';
  const liveAddress = contractor.isBranch
    ? formatAddress(brreg?.beliggenhetsadresse, isEnk) ??
      formatAddress(brreg?.forretningsadresse, isEnk) ??
      formatAddress(brreg?.postadresse, isEnk)
    : formatAddress(brreg?.forretningsadresse, isEnk) ??
      formatAddress(brreg?.beliggenhetsadresse, isEnk) ??
      formatAddress(brreg?.postadresse, isEnk);
  const addressDisplay = liveAddress ?? (contractor.poststed || '—');

  const employeeCount = brreg?.antallAnsatte ?? contractor.emp;
  const mvaRegistered = contractor.isBranch
    ? Boolean(brreg?.registrertIMvaregisteret) || contractor.isMva
    : (brreg?.registrertIMvaregisteret ?? contractor.isMva);
  const orgFormText = translateOrgForm(lang, brreg?.organisasjonsform);
  const foundedYear = brreg?.stiftelsesdato ? brreg.stiftelsesdato.slice(0, 4) : null;
  const websiteUrl = normalizeWebsiteUrl(brreg?.hjemmeside);

  const brregOrgnr = contractor.parentOrgnr ?? contractor.orgnr;
  const sgOrgnr = contractor.isBranch && contractor.parentOrgnr
    ? contractor.parentOrgnr
    : contractor.orgnr;

  const proffUrl = `https://www.proff.no/bransjes%C3%B8k?q=${encodeURIComponent(contractor.orgnr)}`;
  const brregUrl = `https://virksomhet.brreg.no/${lang === 'en' ? 'en' : 'nb'}/oppslag/enheter/${encodeURIComponent(brregOrgnr)}`;
  const dibkUrl = `https://sgregister.dibk.no/enterprises/${encodeURIComponent(sgOrgnr)}`;

  const handleCopyOrgnr = async () => {
    const ok = await copyTextToClipboard(contractor.orgnr);
    if (ok) {
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copiedTimerRef.current = null;
      }, 2000);
    } else {
      setCopied(false);
    }
  };

  const handleShareCompany = async () => {
    if (typeof window === 'undefined') return;
    const shareUrl = new URL(window.location.pathname || '/', window.location.origin);
    shareUrl.searchParams.set('lat', contractor.lat.toFixed(5));
    shareUrl.searchParams.set('lng', contractor.lon.toFixed(5));
    shareUrl.searchParams.set('z', '14');
    shareUrl.searchParams.set('org', contractor.orgnr);
    const ok = await copyTextToClipboard(shareUrl.toString());
    if (ok) {
      setShareCopied(true);
      if (shareCopiedTimerRef.current !== null) {
        window.clearTimeout(shareCopiedTimerRef.current);
      }
      shareCopiedTimerRef.current = window.setTimeout(() => {
        setShareCopied(false);
        shareCopiedTimerRef.current = null;
      }, 2000);
    }
  };

  const mobileSheetActive = !isDesktopViewport() && (isDragging || dragY > 0 || isDismissing);
  const sheetHeightForScrim = sheetRef.current?.getBoundingClientRect().height || 400;
  const sheetStyle: CSSProperties | undefined = mobileSheetActive
    ? {
        transform: isDismissing ? 'translate3d(0, 100%, 0)' : `translate3d(0, ${dragY}px, 0)`,
        transition: isDragging
          ? 'none'
          : isDismissing
            ? `transform ${DISMISS_ANIMATION_MS}ms ease-out`
            : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform',
      }
    : undefined;
  const scrimStyle: CSSProperties | undefined = mobileSheetActive
    ? {
        opacity: isDismissing
          ? 0
          : Math.max(0, 1 - dragY / Math.max(sheetHeightForScrim, 240)),
        transition: isDragging ? 'none' : `opacity ${DISMISS_ANIMATION_MS}ms ease-out`,
      }
    : undefined;

  return (
    <>
      {/* Mobile-only subtle scrim so tapping outside bottom sheet closes it */}
      <div
        className="fixed inset-0 z-40 bg-slate-900/25 sm:hidden"
        style={scrimStyle}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        ref={sheetRef}
        role="dialog"
        aria-labelledby={headingId}
        style={sheetStyle}
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[82svh] flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl shadow-slate-900/20 overscroll-contain sm:inset-x-auto sm:top-0 sm:right-0 sm:bottom-0 sm:z-40 sm:max-h-none sm:w-[410px] sm:rounded-t-none sm:rounded-l-2xl sm:border-t-0 sm:border-l"
      >
        {/* Mobile bottom-sheet drag handle indicator */}
        <div
          data-testid="company-drawer-drag-handle"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          className="flex cursor-grab touch-none select-none justify-center pt-2.5 pb-2 active:cursor-grabbing sm:hidden"
          aria-hidden="true"
        >
          <span className="h-1.5 w-11 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          className="flex touch-pan-x items-start justify-between gap-3 border-b border-slate-100 px-5 pt-2.5 pb-4 sm:touch-auto sm:pt-5"
        >
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {catMeta && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
                  <CategoryBadge cat={contractor.cat} size="xs" />
                  <span>{catMeta.label[lang]}</span>
                </span>
              )}
              {contractor.isBranch && (
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {t.drawer.branchLabel}
                </span>
              )}
            </div>

            <h2
              id={headingId}
              className="text-lg leading-snug font-semibold text-slate-900 break-words"
            >
              {displayName}
            </h2>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handleShareCompany}
              aria-label={shareCopied ? t.drawer.copied : t.drawer.shareCompany}
              title={shareCopied ? t.drawer.copied : t.drawer.shareCompany}
              className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                shareCopied
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-600 hover:bg-emerald-100'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              {shareCopied ? (
                <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              ) : (
                <Share2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <span className="sr-only" role="status" aria-live="polite">
              {shareCopied || copied ? t.drawer.copied : ''}
            </span>

            <button
              type="button"
              onClick={() => onToggleShortlist(contractor.orgnr)}
              aria-pressed={isShortlisted}
              aria-label={isShortlisted ? t.drawer.removeFromShortlist : t.drawer.addToShortlist}
              title={isShortlisted ? t.drawer.removeFromShortlist : t.drawer.addToShortlist}
              className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                isShortlisted
                  ? 'border-amber-300 bg-amber-50 text-amber-600 hover:bg-amber-100'
                  : 'border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-amber-500'
              }`}
            >
              <Star
                className={`h-4 w-4 ${isShortlisted ? 'fill-amber-400 text-amber-500' : ''}`}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={t.drawer.close}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div
          ref={bodyRef}
          onTouchStart={handleBodyTouchStart}
          onTouchMove={handleBodyTouchMove}
          onTouchEnd={handleBodyTouchEnd}
          onTouchCancel={handleBodyTouchCancel}
          className="flex-1 space-y-5 overflow-y-auto overscroll-y-contain px-5 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        >
          {/* Sentral godkjenning card */}
          {contractor.isApproved && (
            <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-950">
                  <Award className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  <span>{t.drawer.sentralGodkjenning}</span>
                </span>
                {contractor.sgSummary && (
                  <span className="rounded-full bg-amber-200/80 px-2.5 py-0.5 text-xs font-semibold text-amber-950">
                    {t.drawer.tiltaksklasse(contractor.sgSummary.maxClass)}
                  </span>
                )}
              </div>

              {contractor.isBranch && contractor.parentOrgnr && (
                <p className="mt-1 text-xs text-amber-800">
                  {t.drawer.inheritedFromParent(contractor.parentOrgnr)}
                </p>
              )}

              {contractor.sgSummary && contractor.sgSummary.areas.length > 0 && (
                <div className="mt-2.5">
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <span className="text-[11px] font-semibold tracking-wider text-amber-900/80 uppercase">
                      {t.drawer.approvalAreas}
                    </span>
                    {t.drawer.approvalAreasNote && (
                      <span className="text-[10px] font-normal text-amber-800/75">
                        {t.drawer.approvalAreasNote}
                      </span>
                    )}
                  </div>
                  <ul className="space-y-1 text-xs text-amber-950">
                    {contractor.sgSummary.areas.map((area) => (
                      <li key={area} className="flex items-start gap-1.5">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-600" aria-hidden="true" />
                        <span>{area}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Live hydration status */}
          {loadingLive && (
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" aria-hidden="true" />
              <span>{t.drawer.liveLoading}</span>
            </div>
          )}

          {!loadingLive && brreg && !brreg.fetchedLive && (
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
              <Info className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{t.drawer.liveUnavailable}</span>
            </div>
          )}

          {/* Key company facts */}
          <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white">
            {/* Address */}
            <div className="px-3.5 py-2.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>{t.drawer.address}</span>
              </dt>
              <dd className="mt-1 text-sm text-slate-900">
                <div>{addressDisplay}</div>
                {contractor.isApproxCoords && (
                  <div
                    className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600"
                    title={t.drawer.approxCoordsHint}
                  >
                    <Info className="h-3 w-3 shrink-0 text-slate-500" aria-hidden="true" />
                    <span>{t.drawer.approxCoordsBadge}</span>
                  </div>
                )}
              </dd>
            </div>

            {/* Org.nr with copy */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <div>
                <dt className="text-xs font-medium text-slate-500">{t.drawer.orgnr}</dt>
                <dd className="mt-0.5 font-mono text-sm font-medium text-slate-900">
                  {contractor.orgnr}
                </dd>
                {contractor.parentOrgnr && (
                  <dd className="mt-0.5 text-xs text-slate-500">
                    {t.drawer.parentOrgnr}: {contractor.parentOrgnr}
                  </dd>
                )}
              </div>
              <button
                type="button"
                onClick={handleCopyOrgnr}
                aria-label={copied ? t.drawer.copied : t.drawer.copyOrgnr}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span className="text-emerald-700">{t.drawer.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                    <span>{t.drawer.copyOrgnr}</span>
                  </>
                )}
              </button>
            </div>

            {/* Employees */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>{t.drawer.employees}</span>
              </dt>
              <dd className="text-sm font-medium text-slate-900">
                {employeeCount > 0 ? t.drawer.employeesCount(employeeCount) : t.drawer.employeesSolo}
              </dd>
            </div>

            {/* Org form (when available from live Brreg) */}
            {orgFormText && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <Building2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>{t.drawer.orgForm}</span>
                </dt>
                <dd className="text-right text-sm text-slate-900">{orgFormText}</dd>
              </div>
            )}

            {/* MVA Status */}
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
              <dt className="text-xs font-medium text-slate-500">{t.drawer.mvaStatus}</dt>
              <dd className="text-sm text-slate-900">
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                    mvaRegistered
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {mvaRegistered ? t.drawer.mvaRegistered : t.drawer.mvaNotRegistered}
                </span>
              </dd>
            </div>

            {/* Founding year */}
            {foundedYear && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <dt className="text-xs font-medium text-slate-500">{t.drawer.foundedYear}</dt>
                <dd className="text-sm font-medium text-slate-900">{foundedYear}</dd>
              </div>
            )}

            {/* NACE code from live Brreg */}
            {brreg?.naeringskode1?.kode && (() => {
              const naceDesc = translateNaceDescription(
                lang,
                brreg.naeringskode1.kode,
                brreg.naeringskode1.beskrivelse
              );
              return (
                <div className="px-3.5 py-2.5">
                  <dt className="text-xs font-medium text-slate-500">{t.drawer.naceLabel}</dt>
                  <dd className="mt-0.5 text-xs text-slate-800">
                    <span className="font-mono font-medium">{brreg.naeringskode1.kode}</span>
                    {naceDesc ? ` — ${naceDesc}` : ''}
                  </dd>
                </div>
              );
            })()}
          </dl>

          {/* 1-click External Links */}
          <section>
            <h3 className="mb-2 text-xs font-semibold tracking-wider text-slate-500 uppercase">
              {t.drawer.linksHeading}
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {websiteUrl && (
                <a
                  href={websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs font-medium text-blue-900 transition-colors hover:bg-blue-100/80 focus-visible:outline-2 focus-visible:outline-blue-600 sm:col-span-2"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
                    <span className="truncate">{t.drawer.website}</span>
                  </span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
                </a>
              )}

              <a
                href={proffUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <span>{t.drawer.proff}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              </a>

              <a
                href={brregUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <span>{t.drawer.brreg}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              </a>

              {contractor.isApproved && (
                <a
                  href={dibkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100/80 focus-visible:outline-2 focus-visible:outline-blue-600 sm:col-span-2"
                >
                  <span>{t.drawer.dibk}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                </a>
              )}
            </div>
          </section>
        </div>
      </aside>
    </>
  );
}
