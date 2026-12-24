import { describe, expect, it } from 'vitest';
import { CATEGORIES } from './categories.ts';
import {
  CATEGORY_SEO,
  CATEGORY_SEO_BY_SLUG,
  SITE_ORIGIN,
  buildPageTitle,
  formatNorwegianPlaceName,
  slugifyNorwegian,
} from './seo.ts';

describe('seo helpers', () => {
  it('uses the canonical https://entreprenorkart.no origin', () => {
    expect(SITE_ORIGIN).toBe('https://entreprenorkart.no');
  });

  it('slugifies Norwegian characters and punctuation cleanly', () => {
    expect(slugifyNorwegian('Tromsø')).toBe('tromso');
    expect(slugifyNorwegian('Ålesund')).toBe('alesund');
    expect(slugifyNorwegian('Bærum')).toBe('baerum');
    expect(slugifyNorwegian('Mo i Rana')).toBe('mo-i-rana');
    expect(slugifyNorwegian('VVS, Rør & Ventilasjon')).toBe('vvs-ror-ventilasjon');
    expect(slugifyNorwegian('  Midt-Telemark  ')).toBe('midt-telemark');
    expect(slugifyNorwegian('Herøy (Møre og Romsdal)')).toBe('heroy-more-og-romsdal');
  });

  it('formats uppercase Norwegian place names into natural Title Case', () => {
    expect(formatNorwegianPlaceName('OSLO')).toBe('Oslo');
    expect(formatNorwegianPlaceName('MO I RANA')).toBe('Mo i Rana');
    expect(formatNorwegianPlaceName('SANDE I VESTFOLD')).toBe('Sande i Vestfold');
    expect(formatNorwegianPlaceName('ÅLESUND')).toBe('Ålesund');
    expect(formatNorwegianPlaceName('TROMSØ')).toBe('Tromsø');
    expect(formatNorwegianPlaceName('MIDT-TELEMARK')).toBe('Midt-Telemark');
    expect(formatNorwegianPlaceName('HERØY (MØRE OG ROMSDAL)')).toBe('Herøy (Møre og Romsdal)');
    expect(formatNorwegianPlaceName('VÅLER (ØSTFOLD)')).toBe('Våler (Østfold)');
    expect(formatNorwegianPlaceName('   ')).toBe('');
  });

  it('defines SEO metadata with unique slugs for all 9 categories', () => {
    const slugs = new Set<string>();
    for (const cat of CATEGORIES) {
      const seo = CATEGORY_SEO[cat.id];
      expect(seo).toBeDefined();
      expect(seo.slug).toMatch(/^[a-z0-9-]+$/);
      expect(seo.shortPlural.length).toBeGreaterThan(3);
      expect(seo.searchTerms.length).toBeGreaterThan(3);
      expect(seo.naceSummary.length).toBeGreaterThan(3);
      expect(seo.description.length).toBeGreaterThan(20);
      expect(slugs.has(seo.slug)).toBe(false);
      slugs.add(seo.slug);
      expect(CATEGORY_SEO_BY_SLUG[seo.slug]).toBe(seo);
    }
    expect(slugs.size).toBe(CATEGORIES.length);
  });

  it('builds dynamic document titles in Norwegian and English', () => {
    expect(buildPageTitle({ lang: 'no' })).toBe(
      'Norsk Entreprenørkart – Finn bygg-, anleggs- og håndverksbedrifter med Sentral godkjenning'
    );
    expect(buildPageTitle({ lang: 'en' })).toBe(
      'Norwegian Contractor Map – Find Construction & Trades Contractors in Norway'
    );

    expect(buildPageTitle({ lang: 'no', categoryIds: [3] })).toBe(
      'Elektro – Norsk Entreprenørkart'
    );
    expect(buildPageTitle({ lang: 'no', categoryIds: [3], sgOnly: true })).toBe(
      'Elektro med Sentral godkjenning – Norsk Entreprenørkart'
    );
    expect(buildPageTitle({ lang: 'en', categoryIds: [3], sgOnly: true })).toBe(
      'Electrical (Sentral godkjenning) – Norwegian Contractor Map'
    );

    expect(buildPageTitle({ lang: 'no', sgOnly: true })).toBe(
      'Entreprenører med Sentral godkjenning – Norsk Entreprenørkart'
    );
    expect(buildPageTitle({ lang: 'en', sgOnly: true })).toBe(
      'Contractors with Sentral godkjenning – Norwegian Contractor Map'
    );

    expect(
      buildPageTitle({
        lang: 'no',
        contractorName: 'Fjord Bygg AS',
        contractorPoststed: 'BERGEN',
      })
    ).toBe('Fjord Bygg AS (Bergen) – Norsk Entreprenørkart');
    expect(
      buildPageTitle({
        lang: 'en',
        contractorName: 'Fjord Bygg AS',
      })
    ).toBe('Fjord Bygg AS – Norwegian Contractor Map');
  });
});
