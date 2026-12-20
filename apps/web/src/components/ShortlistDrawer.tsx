import { useEffect, useId, useRef } from 'react';
import { Award, Star, Trash2, X } from 'lucide-react';
import type { ShortlistDrawerProps } from '../types/contracts.ts';
import { getMessages } from '../i18n/index.ts';
import { useHorizontalSwipeClose } from '../hooks/useHorizontalSwipeClose.ts';
import { CategoryBadge } from './CategoryIcon.tsx';

export function ShortlistDrawer({
  open,
  lang,
  contractors,
  onSelect,
  onRemove,
  onClearAll,
  onClose,
}: ShortlistDrawerProps) {
  const t = getMessages(lang);
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const { panelRef, panelStyle, backdropStyle, handlers: swipeHandlers } =
    useHorizontalSwipeClose({
      open,
      direction: 'right',
      mobileOnly: true,
      onClose,
    });

  useEffect(() => {
    if (!open) return;

    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
        style={backdropStyle}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer panel */}
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={panelStyle}
        {...swipeHandlers}
        className="relative z-10 flex h-[100svh] w-full max-w-sm touch-pan-y flex-col border-l border-slate-200 bg-white shadow-2xl shadow-slate-900/20 overscroll-contain sm:h-full sm:touch-auto"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Star className="h-5 w-5 fill-amber-400 text-amber-500" aria-hidden="true" />
            <h2 id={titleId} className="text-base font-semibold text-slate-900">
              {t.shortlist.title}
            </h2>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
              {t.shortlist.countBadge(contractors.length)}
            </span>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label={t.shortlist.close}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {contractors.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center px-4 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                <Star className="h-6 w-6" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold text-slate-800">{t.shortlist.emptyTitle}</h3>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
                {t.shortlist.emptyBody}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {contractors.map((contractor) => {
                return (
                  <li
                    key={contractor.orgnr}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-2.5 transition-colors hover:border-slate-300 hover:bg-slate-50/70"
                  >
                    <button
                      type="button"
                      onClick={() => onSelect(contractor)}
                      aria-label={t.shortlist.selectItem(contractor.name)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-blue-600"
                    >
                      <span className="mt-0.5 shrink-0">
                        <CategoryBadge cat={contractor.cat} size="sm" isApproved={contractor.isApproved} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-slate-900">
                          {contractor.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          {contractor.poststed && <span>{contractor.poststed}</span>}
                          <span className="font-mono">{contractor.orgnr}</span>
                          {contractor.isApproved && (
                            <span className="inline-flex items-center gap-0.5 font-medium text-amber-700">
                              <Award className="h-3 w-3" aria-hidden="true" />
                              <span>{t.shortlist.approved}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemove(contractor.orgnr)}
                      aria-label={t.shortlist.removeItem(contractor.name)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-blue-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {contractors.length > 0 && (
          <div className="border-t border-slate-100 px-5 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onClearAll}
              className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.shortlist.clearAll}</span>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
