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

      // Inject an XSS-like contractor name and a kommune lookup to test escaping + primary grouping
      const mutated: ContractorsDataset = {
        ...baseDataset,
        name: baseDataset.name.map((n, i) =>
          i === 0 ? `<script>alert("x")</script> & Co 'AS'` : n
        ),
        kommuner: baseDataset.poststeder.map((p) => (p === 'NESTTUN' ? 'BERGEN' : p)),
        kommuneIdx: baseDataset.poststedIdx,
      };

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

      const sitemap = await readFile(res.sitemapPath, 'utf8');
      expect(sitemap).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
      expect(sitemap).toContain(`<loc>${SITE_ORIGIN}/</loc>`);
      expect(sitemap).toContain(`<lastmod>2026-12-20</lastmod>`);

      const locMatches = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
      expect(locMatches.length).toBe(res.sitemapUrlCount);

      // Verify every sitemap route maps to a real HTML file with canonical + valid JSON-LD + no raw <script> injection
      for (const loc of locMatches) {
        expect(loc.startsWith(`${SITE_ORIGIN}/`)).toBe(true);
        const rel = loc.slice(SITE_ORIGIN.length).replace(/^\/+|\/+$/g, '');
        if (!rel) continue; // homepage is built by Vite
        const htmlPath = path.join(tmpDist, rel, 'index.html');
        const html = await readFile(htmlPath, 'utf8');
        expect(html).toContain(`<link rel="canonical" href="${loc}" />`);
        expect(html).not.toContain('<script>alert("x")</script>');

        const jsonLdBlocks = Array.from(
          html.matchAll(/<script type="application\/ld\+json">([^<]+)<\/script>/g)
        );
        expect(jsonLdBlocks.length).toBeGreaterThan(0);
        for (const block of jsonLdBlocks) {
          expect(() => JSON.parse(block[1])).not.toThrow();
        }
      }

      // Check all 9 trade pages exist
      for (const seo of Object.values(CATEGORY_SEO)) {
        const html = await readFile(path.join(tmpDist, 'fag', seo.slug, 'index.html'), 'utf8');
        expect(html).toContain(`https://entreprenorkart.no/fag/${seo.slug}/`);
      }

      // Verify both evergreen guides exist
      const sgGuide = await readFile(
        path.join(tmpDist, 'guider', 'sentral-godkjenning', 'index.html'),
        'utf8'
      );
      expect(sgGuide).toContain('FAQPage');
      expect(sgGuide).toContain('/?sg=1');

      const checkGuide = await readFile(
        path.join(tmpDist, 'guider', 'sjekk-entreprenor', 'index.html'),
        'utf8'
      );
      expect(checkGuide).toContain('Brønnøysundregistrene');
      expect(checkGuide).toContain('/?sg=1&amp;mva=1');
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
