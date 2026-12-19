import { useEffect, useId, useState } from 'react';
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
  Star,
  Users,
  X,
} from 'lucide-react';
import { CATEGORY_BY_ID } from '@norsk-entreprenor-kart/shared';
import type { BrregAddress, BrregDetail, CompanyDrawerProps } from '../types/contracts.ts';
import { getMessages } from '../i18n/index.ts';
import { fetchBrregDetail, normalizeWebsiteUrl } from '../services/brreg.ts';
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

  useEffect(() => {
    setCopied(false);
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
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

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
  const orgFormText = brreg?.organisasjonsform
    ? `${brreg.organisasjonsform.kode}${
        brreg.organisasjonsform.beskrivelse ? ` · ${brreg.organisasjonsform.beskrivelse}` : ''
      }`
    : null;
  const foundedYear = brreg?.stiftelsesdato ? brreg.stiftelsesdato.slice(0, 4) : null;
  const websiteUrl = normalizeWebsiteUrl(brreg?.hjemmeside);

  const brregOrgnr = contractor.parentOrgnr ?? contractor.orgnr;
  const sgOrgnr = contractor.isBranch && contractor.parentOrgnr
    ? contractor.parentOrgnr
    : contractor.orgnr;

  const proffUrl = `https://www.proff.no/bransjes%C3%B8k?q=${encodeURIComponent(contractor.orgnr)}`;
  const brregUrl = `https://virksomhet.brreg.no/nb/oppslag/enheter/${encodeURIComponent(brregOrgnr)}`;
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${displayName} ${contractor.poststed}`.trim()
  )}`;
  const dibkUrl = `https://sgregister.dibk.no/enterprises/${encodeURIComponent(sgOrgnr)}`;

  const handleCopyOrgnr = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(contractor.orgnr);
      }
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      {/* Mobile-only subtle scrim so tapping outside bottom sheet closes it */}
      <div
        className="fixed inset-0 z-30 bg-slate-900/25 sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-labelledby={headingId}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[82svh] flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl shadow-slate-900/20 overscroll-contain sm:inset-x-auto sm:top-0 sm:right-0 sm:bottom-0 sm:max-h-none sm:w-[410px] sm:rounded-t-none sm:rounded-l-2xl sm:border-t-0 sm:border-l"
      >
        {/* Mobile bottom-sheet drag handle indicator */}
        <div className="flex justify-center pt-2 pb-1 sm:hidden" aria-hidden="true">
          <span className="h-1 w-10 rounded-full bg-slate-300" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 pt-3 pb-4 sm:pt-5">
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
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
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
                  <div className="mb-1 text-[11px] font-semibold tracking-wider text-amber-900/80 uppercase">
                    {t.drawer.approvalAreas}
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
            {brreg?.naeringskode1?.kode && (
              <div className="px-3.5 py-2.5">
                <dt className="text-xs font-medium text-slate-500">{t.drawer.naceLabel}</dt>
                <dd className="mt-0.5 text-xs text-slate-800">
                  <span className="font-mono font-medium">{brreg.naeringskode1.kode}</span>
                  {brreg.naeringskode1.beskrivelse ? ` — ${brreg.naeringskode1.beskrivelse}` : ''}
                </dd>
              </div>
            )}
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

              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <span>{t.drawer.googleMaps}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              </a>

              {contractor.isApproved && (
                <a
                  href={dibkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100/80 focus-visible:outline-2 focus-visible:outline-blue-600"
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
