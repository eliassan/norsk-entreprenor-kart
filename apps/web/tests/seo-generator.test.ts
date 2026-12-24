import { cp, mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CATEGORY_SEO,
  SITE_ORIGIN,
  type ContractorsDataset,
} from '@norsk-entreprenor-kart/shared';
import { generateSeoSite } from '../scripts/generate-seo-pages.ts';

const mockDatasetPath = resolve(__dirname, '../public/data/mock-contractors.json');

describe('generateSeoSite', () => {
  it('generates hubs, 9 trade pages, place pages, combo pages, guides, and matching sitemap.xml', async () => {
    const tmpDist = await mkdtemp(path.join(os.tmpdir(), 'nek-seo-'));
    try {
      const dataDir = path.join(tmpDist, 'data');
      await mkdir(dataDir, { recursive: true });

      const baseDataset = JSON.parse(
        await readFile(mockDatasetPath, 'utf8')
      ) as ContractorsDataset;

      // Inject an XSS-like contractor name, a kommune lookup, and an empty-kommune NESTTUN record
      // to test escaping, primary grouping, and fallback normalization.
      const mutated: ContractorsDataset = {
        ...baseDataset,
        name: baseDataset.name.map((n, i) =>
          i === 0 ? `<script>alert("x")</script> & Co 'AS'` : n
        ),
        kommuner: baseDataset.poststeder.map((p) => (p === 'NESTTUN' ? '' : p)),
        kommuneIdx: baseDataset.poststedIdx,
      };
      const nesttunIdx = baseDataset.poststeder.indexOf('NESTTUN');
      if (nesttunIdx === -1) {
        mutated.poststeder = [...baseDataset.poststeder, 'NESTTUN'];
        mutated.poststedIdx = baseDataset.poststedIdx.map((idx, i) =>
          i === baseDataset.count - 1 ? mutated.poststeder.length - 1 : idx
        );
        mutated.kommuner = [...(mutated.kommuner ?? []), ''];
        mutated.kommuneIdx = (mutated.kommuneIdx ?? []).map((idx, i) =>
          i === baseDataset.count - 1 ? (mutated.kommuner?.length ?? 1) - 1 : idx
        );
        mutated.name[baseDataset.count - 1] = 'Nesttun Fallback Test AS';
      }

      await writeFile(path.join(dataDir, 'contractors.abc12345.json'), JSON.stringify(mutated), 'utf8');
      await writeFile(
        path.join(dataDir, 'meta.json'),
        JSON.stringify({
          generatedAt: '2026-12-20T03:00:00.000Z',
          dataFile: 'contractors.abc12345.json',
          totalCount: mutated.count,
          approvedCount: 25,
          exactGeocodeRatio: 0.9,
        }),
        'utf8'
      );

      const res = await generateSeoSite({
        distDir: tmpDist,
        minPlaceCount: 3,
        maxPlaces: 20,
        maxComboCities: 10,
        minComboCount: 2,
      });

      expect(res.tradePageCount).toBe(9);
      expect(res.guidePageCount).toBe(2);
      expect(res.placePageCount).toBeGreaterThan(0);
      expect(res.sitemapUrlCount).toBe(res.pageCount + 1);

      const seoCss = await readFile(path.join(tmpDist, 'seo.css'), 'utf8');
      expect(seoCss).toContain('.site-header');

      const sitemap = await readFile(res.sitemapPath, 'utf8');
      expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      expect(sitemap).toContain(`<loc>${SITE_ORIGIN}/</loc>`);
      expect(sitemap).toContain(`<loc>${SITE_ORIGIN}/guider/</loc>`);
      expect(sitemap).toContain(`<lastmod>2026-12-20</lastmod>`);

      const locMatches = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
      expect(locMatches.length).toBe(res.sitemapUrlCount);

      // Verify every sitemap route maps to a real HTML file with canonical + valid JSON-LD + /seo.css + no raw <script> injection
      for (const loc of locMatches) {
        expect(loc.startsWith(`${SITE_ORIGIN}/`)).toBe(true);
        const rel = loc.slice(SITE_ORIGIN.length).replace(/^\/+|\/+$/g, '');
        if (!rel) continue; // homepage is built by Vite
        const htmlPath = path.join(tmpDist, rel, 'index.html');
        const html = await readFile(htmlPath, 'utf8');
        expect(html).toContain(`<link rel="canonical" href="${loc}" />`);
        expect(html).toContain('<link rel="stylesheet" href="/seo.css" />');
        expect(html).not.toContain('<style>');
        expect(html).not.toContain('<script>alert("x")</script>');

        const jsonLdBlocks = Array.from(
          html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)
        );
        expect(jsonLdBlocks.length).toBeGreaterThan(0);
        for (const block of jsonLdBlocks) {
          const parsed = JSON.parse(block[1]) as {
            '@type'?: string;
            numberOfItems?: number;
            itemListElement?: unknown[];
          };
          if (parsed['@type'] === 'ItemList') {
            expect(parsed.numberOfItems).toBe(parsed.itemListElement?.length);
          }
        }
      }

      // Check empty kommune + NESTTUN fell back to /sted/bergen/
      const bergenHtml = await readFile(path.join(tmpDist, 'sted', 'bergen', 'index.html'), 'utf8');
      expect(bergenHtml).toContain('Nesttun');

      // Check all 9 trade pages exist
      for (const seo of Object.values(CATEGORY_SEO)) {
        const html = await readFile(path.join(tmpDist, 'fag', seo.slug, 'index.html'), 'utf8');
        expect(html).toContain(`https://entreprenorkart.no/fag/${seo.slug}/`);
      }

      // Verify guides hub and both evergreen guides exist with /guider/ breadcrumbs
      const guidesHub = await readFile(path.join(tmpDist, 'guider', 'index.html'), 'utf8');
      expect(guidesHub).toContain('/guider/sentral-godkjenning/');
      expect(guidesHub).toContain('/guider/sjekk-entreprenor/');

      const sgGuide = await readFile(
        path.join(tmpDist, 'guider', 'sentral-godkjenning', 'index.html'),
        'utf8'
      );
      expect(sgGuide).toContain('FAQPage');
      expect(sgGuide).toContain('/?sg=1');
      expect(sgGuide).toContain(`${SITE_ORIGIN}/guider/`);
      expect(sgGuide).toContain('href="/guider/"');

      const checkGuide = await readFile(
        path.join(tmpDist, 'guider', 'sjekk-entreprenor', 'index.html'),
        'utf8'
      );
      expect(checkGuide).toContain('Brønnøysundregistrene');
      expect(checkGuide).toContain('/?sg=1&amp;mva=1');
      expect(checkGuide).toContain(`${SITE_ORIGIN}/guider/`);
      expect(checkGuide).toContain('href="/guider/"');
    } finally {
      await rm(tmpDist, { recursive: true, force: true });
    }
  });

  it('falls back to mock-contractors.json without kommuner and generates valid map deep links', async () => {
    const tmpDist = await mkdtemp(path.join(os.tmpdir(), 'nek-seo-fallback-'));
    try {
      const dataDir = path.join(tmpDist, 'data');
      await mkdir(dataDir, { recursive: true });
      await cp(mockDatasetPath, path.join(dataDir, 'mock-contractors.json'));

      const res = await generateSeoSite({
        distDir: tmpDist,
        minPlaceCount: 3,
        maxPlaces: 10,
        maxComboCities: 5,
        minComboCount: 2,
      });

      expect(res.placePageCount).toBeGreaterThan(0);
      const stederHtml = await readFile(path.join(tmpDist, 'steder', 'index.html'), 'utf8');
      expect(stederHtml).toContain('/sted/');

      const fagHtml = await readFile(path.join(tmpDist, 'fag', 'elektro', 'index.html'), 'utf8');
      expect(fagHtml).toMatch(/href="\/\?(?:lat=[^"]*&amp;)?cat=3/);
    } finally {
      await rm(tmpDist, { recursive: true, force: true });
    }
  });
});
