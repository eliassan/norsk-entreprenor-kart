import type { Language } from '../types/contracts.ts';

const ORG_FORM_EN: Readonly<Record<string, string>> = {
  BEDR: 'Sub-entity',
  AAFY: 'Sub-entity (non-commercial)',
  AS: 'Private limited company',
  ASA: 'Public limited company',
  ENK: 'Sole proprietorship',
  ANS: 'General partnership (joint liability)',
  DA: 'General partnership (shared liability)',
  NUF: 'Norwegian-registered foreign business',
  SA: 'Cooperative',
  KS: 'Limited partnership',
  FLI: 'Association',
  STI: 'Foundation',
  ORGL: 'Organisational unit',
  BA: 'Limited liability company',
  BBL: 'Housing building association',
  BRL: 'Housing cooperative',
  ESEK: 'Condominium association',
  IKS: 'Inter-municipal company',
  KF: 'Municipal enterprise',
  FKF: 'County municipal enterprise',
  SF: 'State enterprise',
  STAT: 'State entity',
  KOMM: 'Municipality',
  FYLK: 'County municipality',
  SE: 'European company (SE)',
  SAM: 'Joint ownership',
  PRE: 'Shipping partnership',
  KBO: 'Bankruptcy estate',
  UTLA: 'Foreign entity',
  ANNA: 'Other legal form',
};

const NACE_EN: Readonly<Record<string, string>> = {
  '41.000': 'Construction of residential and non-residential buildings',
  '41.101': 'Housing cooperative development',
  '41.109': 'Development of building projects',
  '41.200': 'Construction of residential and non-residential buildings',
  '42.110': 'Construction of roads and motorways',
  '42.120': 'Construction of railways and underground railways',
  '42.130': 'Construction of bridges and tunnels',
  '42.210': 'Construction of utility projects for fluids',
  '42.220': 'Construction of utility projects for electricity and telecommunications',
  '42.910': 'Construction of water projects',
  '42.990': 'Construction of other civil engineering projects n.e.c.',
  '43.110': 'Demolition',
  '43.120': 'Site preparation',
  '43.130': 'Test drilling and boring',
  '43.210': 'Electrical installation',
  '43.220': 'Plumbing, heat and air-conditioning installation',
  '43.221': 'Plumbing installation',
  '43.222': 'Refrigeration and heat pump installation',
  '43.223': 'Ventilation installation',
  '43.230': 'Installation of insulation',
  '43.240': 'Other construction installation',
  '43.290': 'Other construction installation',
  '43.310': 'Plastering',
  '43.320': 'Joinery installation',
  '43.330': 'Floor and wall covering',
  '43.340': 'Painting and glazing',
  '43.341': 'Painting',
  '43.342': 'Glazing',
  '43.350': 'Other building completion and finishing',
  '43.390': 'Other building completion and finishing',
  '43.410': 'Roofing activities',
  '43.420': 'Other specialised construction activities for buildings',
  '43.500': 'Specialised construction activities for civil engineering',
  '43.600': 'Intermediation services for specialised construction activities',
  '43.911': 'Roofing activities',
  '43.919': 'Other roofing activities',
  '43.990': 'Other specialised construction activities n.e.c.',
};

const PLACE_OBJECT_TYPE_EN: Readonly<Record<string, string>> = {
  // Administrative & settlement
  fylke: 'County',
  kommune: 'Municipality',
  by: 'City',
  tettsted: 'Town',
  tettbebyggelse: 'Urban area',
  bydel: 'City district',
  'bygdelag (bygd)': 'Village',
  bygd: 'Village',
  grend: 'Hamlet',
  tettstedsdel: 'Neighbourhood',
  bebyggelse: 'Settlement',
  boligfelt: 'Residential area',
  industriområde: 'Industrial area',
  næringsområde: 'Business park',
  hyttefelt: 'Cabin area',
  gard: 'Farm',
  gård: 'Farm',
  bruk: 'Farmstead',
  'bruk (gardsbruk)': 'Farmstead',
  enkelthus: 'Building',
  hus: 'Building',
  adresse: 'Address',
  sted: 'Place',

  // Infrastructure & transport
  stasjon: 'Station',
  jernbanestasjon: 'Train station',
  holdeplass: 'Stop',
  veg: 'Road',
  vei: 'Road',
  gate: 'Street',
  plass: 'Square',
  bru: 'Bridge',
  tunnel: 'Tunnel',
  havn: 'Harbour',
  havneområde: 'Harbour area',
  kai: 'Quay',
  flyplass: 'Airport',
  lufthavn: 'Airport',
  ferjekai: 'Ferry terminal',
  skole: 'School',
  kirke: 'Church',
  sykehus: 'Hospital',
  idrettsanlegg: 'Sports facility',
  park: 'Park',

  // Terrain & nature
  fjell: 'Mountain',
  fjelltopp: 'Peak',
  topp: 'Peak',
  hei: 'Upland',
  ås: 'Ridge',
  haug: 'Hill',
  kolle: 'Hilltop',
  dal: 'Valley',
  fjord: 'Fjord',
  elv: 'River',
  bekk: 'Stream',
  innsjø: 'Lake',
  vatn: 'Lake',
  tjern: 'Pond',
  øy: 'Island',
  'øy i sjø': 'Island',
  'øy i ferskvann': 'Island',
  holme: 'Islet',
  'holme i sjø': 'Islet',
  skjær: 'Skerry',
  nes: 'Headland',
  'nes i sjø': 'Headland',
  odde: 'Point',
  vik: 'Cove',
  bukt: 'Bay',
  strand: 'Beach',
  skog: 'Forest',
  myr: 'Bog',
  utmark: 'Outfield',
  område: 'Area',
  landskap: 'Landscape',
  'annen kulturdetalj': 'Landmark',
  'annen terrengdetalj': 'Terrain feature',
};

function normalizeNaceCode(code?: string | null): string | null {
  if (!code) return null;
  const trimmed = code.trim();
  if (!trimmed) return null;
  if (/^\d{2}\.\d{3}$/.test(trimmed)) return trimmed;
  const digits = trimmed.replace(/\./g, '');
  if (/^\d{5}$/.test(digits)) {
    return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  }
  return trimmed;
}

/**
 * Formats a Brønnøysundregistrene organization form code and description.
 * In English mode, translates known legal form codes and falls back to the raw description.
 */
export function translateOrgForm(
  lang: Language,
  orgForm?: { kode?: string; beskrivelse?: string } | null
): string | null {
  if (!orgForm) return null;
  const kode = orgForm.kode?.trim() ?? '';
  const beskrivelse = orgForm.beskrivelse?.trim() ?? '';
  if (!kode && !beskrivelse) return null;

  if (lang === 'en' && kode) {
    const mapped = ORG_FORM_EN[kode.toUpperCase()];
    if (mapped) {
      return `${kode} · ${mapped}`;
    }
  }

  if (kode && beskrivelse) {
    return `${kode} · ${beskrivelse}`;
  }
  return kode || beskrivelse;
}

/**
 * Translates a Brønnøysundregistrene NACE code description (Section F 41-43, SN2007 & SN2025).
 * Falls back to the original Norwegian description for any unmapped code.
 */
export function translateNaceDescription(
  lang: Language,
  code?: string | null,
  norwegianDesc?: string | null
): string {
  const fallback = (norwegianDesc ?? '').trim();
  if (lang !== 'en') return fallback;

  const normalized = normalizeNaceCode(code);
  if (!normalized) return fallback;

  if (normalized === '43.910') {
    return fallback.toLowerCase().includes('tak')
      ? 'Roofing activities'
      : 'Masonry and bricklaying';
  }

  return NACE_EN[normalized] ?? fallback;
}

/**
 * Translates common Kartverket/Geonorge `navneobjekttype` place types into English.
 * Falls back to the original Norwegian value when unmapped.
 */
export function translatePlaceObjectType(
  lang: Language,
  objectType?: string | null
): string {
  const trimmed = (objectType ?? '').trim();
  if (!trimmed || lang !== 'en') return trimmed;
  return PLACE_OBJECT_TYPE_EN[trimmed.toLowerCase()] ?? trimmed;
}
