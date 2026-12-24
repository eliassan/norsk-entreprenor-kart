import { CATEGORY_BY_ID } from './categories.ts';
import type { CategoryId } from './types.ts';

export const SITE_ORIGIN = 'https://entreprenorkart.no';
export const SITE_NAME_NO = 'Norsk Entreprenørkart';
export const SITE_NAME_EN = 'Norwegian Contractor Map';

const NORWEGIAN_LOWERCASE_WORDS = new Set(['i', 'og', 'på', 'ved', 'av', 'med', 'til', 'fra']);

export interface CategorySeoMeta {
  id: CategoryId;
  slug: string;
  shortPlural: string;
  searchTerms: string;
  naceSummary: string;
  description: string;
}

export const CATEGORY_SEO: Record<CategoryId, CategorySeoMeta> = {
  0: {
    id: 0,
    slug: 'bygg-og-totalentreprenor',
    shortPlural: 'bygg- og totalentreprenører',
    searchTerms: 'byggmester, totalentreprenør, nybygg, rehabilitering',
    naceSummary: 'NACE 41',
    description:
      'Finn entreprenører og byggmestre innen nybygg, rehabilitering og totalentrepriser. Filtrer på Sentral godkjenning, tiltaksklasse og bedriftsstørrelse.',
  },
  1: {
    id: 1,
    slug: 'anlegg-og-vei',
    shortPlural: 'anleggsentreprenører',
    searchTerms: 'vei, vann, avløp, bro, anleggsarbeid',
    naceSummary: 'NACE 42',
    description:
      'Oversikt over anleggsentreprenører for vei, vann og avløp, broer og større infrastrukturprosjekter over hele Norge.',
  },
  2: {
    id: 2,
    slug: 'graving-og-grunnarbeid',
    shortPlural: 'grave- og grunnarbeidsentreprenører',
    searchTerms: 'graving, sprengning, drenering, tomtearbeid, maskinentreprenør',
    naceSummary: 'NACE 43.1',
    description:
      'Finn lokale maskinentreprenører til graving, drenering, sprengning, riving og klargjøring av tomt med oppdaterte registerdata.',
  },
  3: {
    id: 3,
    slug: 'elektro',
    shortPlural: 'elektrikere og elektroentreprenører',
    searchTerms: 'elektriker, el-installasjon, sikringsskap, elbillader',
    naceSummary: 'NACE 43.21',
    description:
      'Søk blant registrerte elektrikere og elektroentreprenører for elektrisk installasjon, elbillader, sikringsskap og næringsbygg.',
  },
  4: {
    id: 4,
    slug: 'vvs-ror-og-ventilasjon',
    shortPlural: 'rørleggere og VVS-bedrifter',
    searchTerms: 'rørlegger, VVS, varmepumpe, ventilasjon, bad',
    naceSummary: 'NACE 43.22',
    description:
      'Finn rørleggere, ventilasjonsfirmaer og VVS-entreprenører for bad, varmeanlegg, varmepumpe og sanitærinstallasjoner.',
  },
  5: {
    id: 5,
    slug: 'tomrer-og-snekker',
    shortPlural: 'tømrere og snekkere',
    searchTerms: 'tømrer, snekker, tilbygg, terrasse, oppussing',
    naceSummary: 'NACE 43.32',
    description:
      'Utforsk tømrere og snekkerbedrifter i ditt nærområde til tilbygg, terrasse, vindusbytte og innvendig eller utvendig oppussing.',
  },
  6: {
    id: 6,
    slug: 'maling-gulv-og-overflate',
    shortPlural: 'malere og gulvleggere',
    searchTerms: 'maler, gulvlegger, flislegger, tapetsering',
    naceSummary: 'NACE 43.33 / 43.34',
    description:
      'Finn malerfirmaer, gulvleggere, flisleggere og overflatespesialister for innvendig og utvendig behandling av bolig og næring.',
  },
  7: {
    id: 7,
    slug: 'tak-og-blikkenslager',
    shortPlural: 'taktekkere og blikkenslagere',
    searchTerms: 'taktekker, blikkenslager, takbytte, takrenner',
    naceSummary: 'NACE 43.91',
    description:
      'Sammenlign taktekkere og blikkenslagere til takbytte, reparasjon, membran, takrenner og beslagarbeider i hele Norge.',
  },
  8: {
    id: 8,
    slug: 'mur-betong-og-spesial',
    shortPlural: 'murere og betongentreprenører',
    searchTerms: 'murer, betong, forskaling, stillas, spesialentrepriser',
    naceSummary: 'NACE 43 (øvrig)',
    description:
      'Finn murere, betongentreprenører, forskalingssnekkere og spesialiserte byggentreprenører registrert i Brønnøysundregistrene.',
  },
};

export const CATEGORY_SEO_BY_SLUG: Record<string, CategorySeoMeta> = Object.fromEntries(
  Object.values(CATEGORY_SEO).map((entry) => [entry.slug, entry])
) as Record<string, CategorySeoMeta>;

/** Converts a Norwegian place or category name into a clean ASCII URL slug. */
export function slugifyNorwegian(input: string): string {
  return input
    .trim()
    .toLocaleLowerCase('nb-NO')
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'o')
    .replace(/å/g, 'a')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function capitalizeWord(word: string): string {
  if (!word) return '';
  return word.replace(
    /^(\(?)(.)/,
    (_m, prefix: string, ch: string) => prefix + ch.toLocaleUpperCase('nb-NO')
  );
}

/** Formats uppercase Norwegian place names (e.g. "MO I RANA") into natural Title Case. */
export function formatNorwegianPlaceName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  const words = cleaned.toLocaleLowerCase('nb-NO').split(' ');
  return words
    .map((word, index) => {
      if (index > 0 && NORWEGIAN_LOWERCASE_WORDS.has(word)) {
        return word;
      }
      return word
        .split('-')
        .map((part) => capitalizeWord(part))
        .join('-');
    })
    .join(' ');
}

export interface BuildPageTitleOptions {
  lang: 'no' | 'en';
  contractorName?: string | null;
  contractorPoststed?: string | null;
  categoryIds?: readonly CategoryId[];
  sgOnly?: boolean;
}

/** Builds a descriptive document.title for the interactive map based on active state. */
export function buildPageTitle(opts: BuildPageTitleOptions): string {
  const { lang, contractorName, contractorPoststed, categoryIds, sgOnly } = opts;
  const siteName = lang === 'en' ? SITE_NAME_EN : SITE_NAME_NO;

  if (contractorName && contractorName.trim()) {
    const place = contractorPoststed ? formatNorwegianPlaceName(contractorPoststed) : '';
    return place
      ? `${contractorName.trim()} (${place}) – ${siteName}`
      : `${contractorName.trim()} – ${siteName}`;
  }

  if (categoryIds && categoryIds.length === 1) {
    const cat = CATEGORY_BY_ID[categoryIds[0]];
    if (cat) {
      const catLabel = cat.label[lang];
      const sgSuffix = sgOnly
        ? lang === 'en'
          ? ' (Sentral godkjenning)'
          : ' med Sentral godkjenning'
        : '';
      return `${catLabel}${sgSuffix} – ${siteName}`;
    }
  }

  if (sgOnly) {
    return lang === 'en'
      ? `Contractors with Sentral godkjenning – ${SITE_NAME_EN}`
      : `Entreprenører med Sentral godkjenning – ${SITE_NAME_NO}`;
  }

  return lang === 'en'
    ? 'Norwegian Contractor Map – Find Construction & Trades Contractors in Norway'
    : 'Norsk Entreprenørkart – Finn bygg-, anleggs- og håndverksbedrifter med Sentral godkjenning';
}
