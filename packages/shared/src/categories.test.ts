import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  DATASET_VERSION,
  FLAG_APPROX_COORDS,
  FLAG_IS_BRANCH,
  FLAG_MVA,
  FLAG_SENTRAL_GODKJENNING,
  getSgSummary,
  isConstructionNace,
  mapNaceToCategory,
  unpackContractor,
  type ContractorsDataset,
} from './index.ts';

describe('NACE category mapping', () => {
  it('defines all 9 categories 0..8', () => {
    expect(CATEGORIES).toHaveLength(9);
    expect(CATEGORIES.map((c) => c.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('maps each NACE 41-43 bucket accurately', () => {
    expect(mapNaceToCategory('41.200')).toBe(0);
    expect(mapNaceToCategory('42.110')).toBe(1);
    expect(mapNaceToCategory('43.110')).toBe(2);
    expect(mapNaceToCategory('43.120')).toBe(2);
    expect(mapNaceToCategory('43.210')).toBe(3);
    expect(mapNaceToCategory('43.221')).toBe(4);
    expect(mapNaceToCategory('43.222')).toBe(4);
    expect(mapNaceToCategory('43.320')).toBe(5);
    expect(mapNaceToCategory('43.330')).toBe(6);
    expect(mapNaceToCategory('43.341')).toBe(6);
    expect(mapNaceToCategory('43.910')).toBe(7);
  });

  it('maps catch-all 43.* codes to category 8', () => {
    expect(mapNaceToCategory('43.290')).toBe(8);
    expect(mapNaceToCategory('43.310')).toBe(8);
    expect(mapNaceToCategory('43.390')).toBe(8);
    expect(mapNaceToCategory('43.990')).toBe(8);
  });

  it('handles undotted NACE codes and naeringskode2 fallback', () => {
    expect(mapNaceToCategory('43210')).toBe(3);
    expect(mapNaceToCategory('64.200', '43.320')).toBe(5);
    expect(mapNaceToCategory('41.100', '43.210')).toBe(0);
    expect(mapNaceToCategory('68.209', '70.100')).toBeNull();
    expect(mapNaceToCategory(null, undefined)).toBeNull();
    expect(isConstructionNace('43.990')).toBe(true);
    expect(isConstructionNace('64.200')).toBe(false);
  });
});

describe('unpackContractor and getSgSummary', () => {
  it('unpacks columnar rows and resolves branch SG summary via parentOrgnr', () => {
    const dataset: ContractorsDataset = {
      version: DATASET_VERSION,
      generatedAt: '2026-12-13T03:00:00.000Z',
      count: 2,
      poststeder: ['OSLO', 'BERGEN'],
      orgnr: ['999000111', '999000222'],
      parentOrgnr: [null, '888000222'],
      name: ['Hovedentreprenør AS', 'Avdeling Bergen'],
      latE5: [5991387, 6039126],
      lonE5: [1075225, 532205],
      cat: [0, 5],
      flags: [
        FLAG_SENTRAL_GODKJENNING | FLAG_MVA,
        FLAG_SENTRAL_GODKJENNING | FLAG_MVA | FLAG_IS_BRANCH | FLAG_APPROX_COORDS,
      ],
      emp: [42, 12],
      poststedIdx: [0, 1],
      sgSummary: {
        '999000111': { maxClass: 3, areas: ['UTF: Tømrerarbeid (tk 3)'] },
        '888000222': { maxClass: 2, areas: ['PRO: Konstruksjonssikkerhet (tk 2)'] },
      },
    };

    const first = unpackContractor(dataset, 0);
    expect(first.lat).toBeCloseTo(59.91387, 5);
    expect(first.lon).toBeCloseTo(10.75225, 5);
    expect(first.poststed).toBe('OSLO');
    expect(first.isApproved).toBe(true);
    expect(first.isBranch).toBe(false);
    expect(first.sgSummary?.maxClass).toBe(3);

    const branch = unpackContractor(dataset, 1);
    expect(branch.isBranch).toBe(true);
    expect(branch.isApproxCoords).toBe(true);
    expect(branch.parentOrgnr).toBe('888000222');
    expect(getSgSummary(dataset, 1)?.maxClass).toBe(2);
    expect(branch.sgSummary?.areas).toEqual(['PRO: Konstruksjonssikkerhet (tk 2)']);
  });
});
