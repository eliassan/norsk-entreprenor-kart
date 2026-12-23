import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Award, MapPin, Users, X } from 'lucide-react';
import { CATEGORY_BY_ID } from '@norsk-entreprenor-kart/shared';
import type { OverlapPopoverProps } from '../types/contracts.ts';
import { getMessages } from '../i18n/index.ts';
import { CategoryBadge } from './CategoryIcon.tsx';

const VIEWPORT_MARGIN = 12;
const PIN_OFFSET = 14;
const FALLBACK_WIDTH = 304;
const FALLBACK_HEIGHT = 260;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function computePosition(
  anchor: { x: number; y: number },
  width: number,
  height: number
): { left: number; top: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;

  const left = clamp(
    anchor.x - width / 2,
    VIEWPORT_MARGIN,
    vw - width - VIEWPORT_MARGIN
  );

  const fitsBelow = anchor.y + PIN_OFFSET + height <= vh - VIEWPORT_MARGIN;
  const preferredTop = fitsBelow
    ? anchor.y + PIN_OFFSET
    : anchor.y - height - PIN_OFFSET;

  const top = clamp(
    preferredTop,
    VIEWPORT_MARGIN,
    vh - height - VIEWPORT_MARGIN
  );

  return { left, top };
}

export function OverlapPopover({
  contractors,
  position,
  lang,
  totalCount,
  onSelect,
  onClose,
}: OverlapPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const titleId = useId();

  const [coords, setCoords] = useState<{ left: number; top: number }>(() =>
    computePosition(position, FALLBACK_WIDTH, FALLBACK_HEIGHT)
  );

  useLayoutEffect(() => {
    const updatePosition = () => {
      const el = popoverRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setCoords(
        computePosition(
          position,
          rect.width || FALLBACK_WIDTH,
          rect.height || FALLBACK_HEIGHT
        )
      );
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [position, contractors.length]);

  useEffect(() => {
    popoverRef.current?.focus({ preventScroll: true });
  }, [contractors]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      const el = popoverRef.current;
      if (el && !el.contains(event.target as Node)) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [onClose]);

  if (contractors.length === 0) {
    return null;
  }

  const t = getMessages(lang);
  const displayCount = Math.max(contractors.length, totalCount ?? 0);
  const allApprox =
    contractors.length > 0 && contractors.every((c) => c.isApproxCoords);
  const uniquePoststeder = new Set(
    contractors.map((c) => c.poststed).filter(Boolean)
  );
  const sharedPoststed =
    uniquePoststeder.size === 1 ? [...uniquePoststeder][0] : null;

  const headingText = allApprox
    ? sharedPoststed
      ? lang === 'en'
        ? `${displayCount} contractors in ${sharedPoststed}`
        : `${displayCount} entreprenører i ${sharedPoststed}`
      : lang === 'en'
        ? `${displayCount} contractors in this area`
        : `${displayCount} entreprenører i området`
    : lang === 'en'
      ? `${displayCount} contractors at this location`
      : `${displayCount} entreprenører på samme sted`;

  const subtitleText = allApprox
    ? lang === 'en'
      ? 'Approximate location (postal area)'
      : 'Omtrentlig plassering (postnummerområde)'
    : null;

  const closeLabel = lang === 'en' ? 'Close list' : 'Lukk liste';

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
      className="fixed z-40 w-[min(320px,calc(100vw-24px))] overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-xl backdrop-blur-md focus:outline-none"
    >
      <div className="flex items-start justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-3 py-2">
        <div className="min-w-0">
          <h2 id={titleId} className="text-xs font-semibold text-slate-800">
            {headingText}
          </h2>
          {subtitleText && (
            <p className="mt-0.5 text-[11px] text-slate-500">{subtitleText}</p>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <ul className="max-h-[min(280px,calc(100vh-88px))] divide-y divide-slate-100 overflow-y-auto">
        {contractors.map((contractor) => {
          const category = CATEGORY_BY_ID[contractor.cat];
          const empText =
            lang === 'en'
              ? `${contractor.emp} emp.`
              : `${contractor.emp} ans.`;
          const sgText = t.map.approvedBadge(contractor.sgSummary?.maxClass ?? 0);

          return (
            <li key={contractor.orgnr}>
              <button
                type="button"
                onClick={() => {
                  onSelect(contractor);
                  onClose();
                }}
                className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:bg-blue-50/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600"
              >
                <span className="mt-0.5 shrink-0">
                  <CategoryBadge cat={contractor.cat} size="sm" isApproved={contractor.isApproved} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-slate-900">
                    {contractor.name}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-600">
                    {category.label[lang]}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500">
                    {contractor.poststed && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{contractor.poststed}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{empText}</span>
                    </span>
                    {contractor.isEnk ? (
                      <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {t.map.enkBadge}
                      </span>
                    ) : (
                      contractor.isApproxCoords &&
                      !allApprox && (
                        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                          {lang === 'en' ? 'Approx.' : 'Omtrentlig'}
                        </span>
                      )
                    )}
                    {contractor.isApproved && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
                        <Award className="h-3 w-3 shrink-0 text-amber-600" aria-hidden="true" />
                        <span>{sgText}</span>
                      </span>
                    )}
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      {displayCount > contractors.length && (
        <div className="border-t border-slate-200/80 bg-slate-50/90 px-3 py-1.5 text-center text-[11px] font-medium text-slate-500">
          {lang === 'en'
            ? `Showing ${contractors.length} of ${displayCount}`
            : `Viser ${contractors.length} av ${displayCount}`}
        </div>
      )}
    </div>
  );
}
