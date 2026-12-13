import type { CategoryId } from './types.ts';

export type CategoryKey =
  | 'building'
  | 'civil'
  | 'excavation'
  | 'electrical'
  | 'plumbing'
  | 'carpentry'
  | 'painting'
  | 'roofing'
  | 'masonry';

export interface CategoryMeta {
  id: CategoryId;
  key: CategoryKey;
  label: {
    no: string;
    en: string;
  };
  color: string;
}

export const CATEGORIES: readonly CategoryMeta[] = [
  {
    id: 0,
    key: 'building',
    label: { no: 'Bygg & Totalentreprenør', en: 'General & Building' },
    color: '#2563eb',
  },
  {
    id: 1,
    key: 'civil',
    label: { no: 'Anlegg & Vei', en: 'Civil & Infrastructure' },
    color: '#7c3aed',
  },
  {
    id: 2,
    key: 'excavation',
    label: { no: 'Graving & Grunnarbeid', en: 'Excavation & Groundworks' },
    color: '#b45309',
  },
  {
    id: 3,
    key: 'electrical',
    label: { no: 'Elektro', en: 'Electrical' },
    color: '#eab308',
  },
  {
    id: 4,
    key: 'plumbing',
    label: { no: 'VVS, Rør & Ventilasjon', en: 'Plumbing & HVAC' },
    color: '#0891b2',
  },
  {
    id: 5,
    key: 'carpentry',
    label: { no: 'Tømrer & Snekker', en: 'Carpentry & Joinery' },
    color: '#059669',
  },
  {
    id: 6,
    key: 'painting',
    label: { no: 'Maling, Gulv & Overflate', en: 'Painting & Flooring' },
    color: '#db2777',
  },
  {
    id: 7,
    key: 'roofing',
    label: { no: 'Tak & Blikkenslager', en: 'Roofing & Sheet Metal' },
    color: '#dc2626',
  },
  {
    id: 8,
    key: 'masonry',
    label: { no: 'Mur, Betong & Spesial', en: 'Masonry, Concrete & Other' },
    color: '#475569',
  },
] as const;

export const CATEGORY_BY_ID: Record<CategoryId, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
) as Record<CategoryId, CategoryMeta>;

export const CATEGORY_BY_KEY: Record<CategoryKey, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c])
) as Record<CategoryKey, CategoryMeta>;

function normalizeNace(code?: string | null): string | null {
  if (!code) return null;
  const trimmed = code.trim();
  if (!trimmed) return null;
  // Normalize both "43.210" and "43210" into digit-only prefix "43210"
  const digits = trimmed.replace(/\./g, '');
  if (!/^\d{2,5}$/.test(digits)) {
    return null;
  }
  return digits;
}

function mapSingleNace(code?: string | null): CategoryId | null {
  const digits = normalizeNace(code);
  if (!digits) return null;

  if (digits.startsWith('41')) return 0;
  if (digits.startsWith('42')) return 1;
  if (!digits.startsWith('43')) return null;

  if (digits.startsWith('431')) return 2;
  if (digits.startsWith('4321')) return 3;
  if (digits.startsWith('4322')) return 4;
  if (digits.startsWith('4332')) return 5;
  if (digits.startsWith('4333') || digits.startsWith('4334')) return 6;
  if (digits.startsWith('4391')) return 7;
  return 8;
}

/** Returns true if the NACE code belongs to construction & trades (NACE 41-43). */
export function isConstructionNace(code?: string | null): boolean {
  return mapSingleNace(code) !== null;
}

/** Maps primary or secondary NACE code (41-43) to one of the 9 trade categories. */
export function mapNaceToCategory(
  naeringskode1?: string | null,
  naeringskode2?: string | null
): CategoryId | null {
  return mapSingleNace(naeringskode1) ?? mapSingleNace(naeringskode2);
}
