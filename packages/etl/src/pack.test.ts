import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  DATASET_VERSION,
  FLAG_APPROX_COORDS,
  FLAG_IS_BRANCH,
  FLAG_MVA,
  FLAG_SENTRAL_GODKJENNING,
  getSgSummary,
  unpackContractor,
  type MetaManifest,
  type SgSummary,
} from '@norsk-entreprenor-kart/shared';
import { BRREG_ENHETER_URL, BRREG_UNDERENHETER_URL } from './brreg.ts';
import { DIBK_ENTERPRISES_URL } from './dibk.ts';
import { GEONORGE_ATOM_FEED_URL, type GeocodedContractor } from './geocode.ts';
import { runEtl } from './index.ts';
import { packAndWriteDataset } from './pack.ts';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createSingleFileZip(filename: string, content: string): Buffer {
  const nameBuf = Buffer.from(filename, 'utf8');
  const dataBuf = Buffer.from(content, 'utf8');
  const crc = crc32(dataBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0x0800, 6);
  localHeader.writeUInt16LE(0, 8);
  localHeader.writeUInt32LE(crc, 14);
  localHeader.writeUInt32LE(dataBuf.length, 18);
  localHeader.writeUInt32LE(dataBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  nameBuf.copy(localHeader, 30);

  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(0x0800, 8);
  centralHeader.writeUInt16LE(0, 10);
  centralHeader.writeUInt32LE(crc, 16);
  centralHeader.writeUInt32LE(dataBuf.length, 20);
  centralHeader.writeUInt32LE(dataBuf.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const centralOffset = localHeader.length + dataBuf.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);

  return Buffer.concat([localHeader, dataBuf, centralHeader, eocd]);
}

describe('Columnar dataset packing & ETL orchestration', () => {
  it('packs columnar dataset, cleans stale contractors.*.json, preserves mock-contractors.json, and logs stats', async () => {
    const outDir = await mkdtemp(path.join(os.tmpdir(), 'nek-pack-'));
    try {
      await writeFile(path.join(outDir, 'contractors.deadbeef.json'), '{}', 'utf8');
      await writeFile(path.join(outDir, 'mock-contractors.json'), '{"keep":true}', 'utf8');

      const contractors: GeocodedContractor[] = [
        {
          orgnr: '971000002',
          parentOrgnr: '881000001',
          name: 'Avdeling Oslo',
          lat: 59.91387,
          lon: 10.75225,
          cat: 3,
          flags: FLAG_IS_BRANCH | FLAG_MVA | FLAG_SENTRAL_GODKJENNING,
          emp: 8,
          poststed: 'oslo',
          kommune: 'oslo',
          matchType: 'exact',
        },
        {
          orgnr: '911000001',
          parentOrgnr: null,
          name: 'Vestlandet Bygg AS',
          lat: 60.39126,
          lon: 5.32205,
          cat: 0,
          flags: FLAG_MVA | FLAG_APPROX_COORDS,
          emp: 15,
          poststed: 'BERGEN',
          matchType: 'postnummer',
        },
      ];

      const sgApprovals = new Map<string, SgSummary>([
        ['881000001', { maxClass: 2, areas: ['UTF: Elektriske anlegg (tk 2)'] }],
        ['999999999', { maxClass: 1, areas: ['UTF: Unused (tk 1)'] }],
      ]);

      const logs: string[] = [];
      const result = await packAndWriteDataset(contractors, sgApprovals, {
        generatedAt: '2026-12-13T03:00:00.000Z',
        droppedCount: 4,
        outDir,
        logger: (m) => logs.push(m),
      });

      expect(result.dataset.version).toBe(DATASET_VERSION);
      expect(result.dataset.count).toBe(2);
      expect(result.meta.totalCount).toBe(2);
      expect(result.meta.approvedCount).toBe(1);
      expect(result.meta.exactGeocodeRatio).toBe(0.5);
      expect(result.meta.dataFile).toMatch(/^contractors\.[a-f0-9]{8}\.json$/);
      expect(result.rawBytes).toBeGreaterThan(0);
      expect(result.gzipBytes).toBeGreaterThan(0);
      expect(result.brotliBytes).toBeGreaterThan(0);

      // Only referenced SG summary ('881000001') is kept
      expect(Object.keys(result.dataset.sgSummary)).toEqual(['881000001']);

      // Unpack via shared helper to verify contract compatibility
      const branchIdx = result.dataset.orgnr.indexOf('971000002');
      const unpacked = unpackContractor(result.dataset, branchIdx);
      expect(unpacked.poststed).toBe('OSLO');
      expect(unpacked.kommune).toBe('OSLO');
      expect(unpacked.isApproved).toBe(true);
      expect(unpacked.isBranch).toBe(true);
      expect(getSgSummary(result.dataset, branchIdx)?.maxClass).toBe(2);

      // Leaves kommune empty when omitted so static SEO fallback can normalize poststed
      const fallbackIdx = result.dataset.orgnr.indexOf('911000001');
      expect(unpackContractor(result.dataset, fallbackIdx).kommune).toBe('');
      expect(result.dataset.kommuner).toEqual(['', 'OSLO']);

      const files = await readdir(outDir);
      expect(files).toContain('mock-contractors.json');
      expect(files).toContain('meta.json');
      expect(files).toContain(result.meta.dataFile);
      expect(files).not.toContain('contractors.deadbeef.json');

      const writtenMeta = JSON.parse(
        await readFile(path.join(outDir, 'meta.json'), 'utf8')
      ) as MetaManifest;
      expect(writtenMeta).toEqual(result.meta);

      expect(logs.join('\n')).toContain('totalCount=2');
      expect(logs.join('\n')).toContain('approvedCount=1');
      expect(logs.join('\n')).toContain('exactGeocodeRatio=0.5');
      expect(logs.join('\n')).toContain('droppedCount=4');
      expect(logs.join('\n')).toContain('brotliBytes=');
    } finally {
      await rm(outDir, { recursive: true, force: true });
    }
  });

  it('orchestrates full DiBK -> Brreg 2-pass -> Geocode -> Pack flow cleanly', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'nek-etl-e2e-'));
    try {
      const cacheDir = path.join(tmpDir, 'cache');
      const outDir = path.join(tmpDir, 'out');
      const zipUrl = 'https://nedlasting.geonorge.no/data/0000_Norge_4326_CSV.zip';

      const csv = [
        'postnummer;adressenavn;nummer;bokstav;lat;lon',
        '0155;Storgata;10;;59.9135;10.7510',
      ].join('\n');
      const zipBuf = createSingleFileZip('matrikkel.csv', csv);

      const atomXml = `<?xml version="1.0" encoding="utf-8"?>
        <feed xmlns="http://www.w3.org/2005/Atom">
          <entry>
            <title>Hele landet - MatrikkelenAdresse CSV EPSG:4326</title>
            <link rel="enclosure" href="${zipUrl}" />
          </entry>
        </feed>`;

      const underenheterGz = gzipSync(
        Buffer.from(
          JSON.stringify([
            {
              organisasjonsnummer: '971000101',
              navn: 'Oslo Elektro Avd',
              overordnetEnhet: '881000101',
              naeringskode1: { kode: '43.210' },
              antallAnsatte: 4,
              beliggenhetsadresse: {
                adresse: ['Storgata 10'],
                postnummer: '0155',
                poststed: 'OSLO',
              },
            },
          ]),
          'utf8'
        )
      );

      const enheterGz = gzipSync(
        Buffer.from(
          JSON.stringify([
            {
              organisasjonsnummer: '881000101',
              navn: 'Holding Elektro AS',
              naeringskode1: { kode: '64.200' },
              registrertIMvaregisteret: true,
              organisasjonsform: { kode: 'AS' },
            },
          ]),
          'utf8'
        )
      );

      const fakeFetch: typeof fetch = async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url === DIBK_ENTERPRISES_URL) {
          return new Response(
            JSON.stringify({
              _embedded: {
                enterprises: [
                  {
                    organisasjonsnummer: '881000101',
                    godkjenningsstatus: 'GYLDIG',
                    godkjenningsomraader: [
                      { funksjon: 'UTF', fagomraade: 'Elektriske anlegg', tiltaksklasse: 2 },
                    ],
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }
        if (url === BRREG_UNDERENHETER_URL) {
          return new Response(new Uint8Array(underenheterGz), { status: 200 });
        }
        if (url === BRREG_ENHETER_URL) {
          return new Response(new Uint8Array(enheterGz), { status: 200 });
        }
        if (url === GEONORGE_ATOM_FEED_URL) {
          return new Response(atomXml, { status: 200 });
        }
        if (url === zipUrl) {
          return new Response(new Uint8Array(zipBuf), { status: 200 });
        }
        return new Response('Not Found', { status: 404 });
      };

      const res = await runEtl({
        dibk: { fetchImpl: fakeFetch, minDelayMs: 0 },
        brreg: { fetchImpl: fakeFetch },
        geocode: { fetchImpl: fakeFetch, cacheDir },
        pack: { outDir, generatedAt: '2026-12-13T03:00:00.000Z' },
        logger: () => {},
      });

      expect(res.meta.totalCount).toBe(1);
      expect(res.meta.approvedCount).toBe(1);
      expect(res.meta.exactGeocodeRatio).toBe(1);
      expect(res.dataset.orgnr).toEqual(['971000101']);
      expect(res.dataset.parentOrgnr).toEqual(['881000101']);
      expect(getSgSummary(res.dataset, 0)?.maxClass).toBe(2);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
