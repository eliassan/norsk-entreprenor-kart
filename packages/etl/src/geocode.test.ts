import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import proj4 from 'proj4';
import { describe, expect, it } from 'vitest';
import { FLAG_APPROX_COORDS, FLAG_MVA } from '@norsk-entreprenor-kart/shared';
import type { BrregCandidate } from './brreg.ts';
import {
  EPSG_25833_PROJ4,
  buildGeoIndexFromCsvStream,
  buildGeoIndexFromZip,
  convertToWgs84,
  geocodeCandidates,
  normalizeBrregKommune,
  normalizeNorwegianStreet,
  parseAtomFeedForNationalCsvZip,
  parseBrregAddress,
} from './geocode.ts';

/** Minimal CRC-32 + uncompressed ZIP builder so yauzl can read synthetic ZIPs in tests. */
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
  localHeader.writeUInt16LE(0x0800, 6); // UTF-8
  localHeader.writeUInt16LE(0, 8); // store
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
  centralHeader.writeUInt32LE(0, 42); // local header offset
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

describe('Geonorge Atom feed & geocoding', () => {
  it('locates national CSV ZIP from Atom feed and prefers EPSG:4326 when available', () => {
    const xmlWith25833Only = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Oslo - MatrikkelenAdresse CSV</title>
          <link rel="enclosure" href="https://nedlasting.geonorge.no/0301_Oslo_25833_CSV.zip" />
        </entry>
        <entry>
          <title>Hele landet - MatrikkelenAdresse CSV (EPSG:25833)</title>
          <link rel="enclosure" href="https://nedlasting.geonorge.no/Basisdata_0000_Norge_25833_MatrikkelenAdresse_CSV.zip" />
        </entry>
      </feed>`;

    expect(parseAtomFeedForNationalCsvZip(xmlWith25833Only)).toEqual({
      url: 'https://nedlasting.geonorge.no/Basisdata_0000_Norge_25833_MatrikkelenAdresse_CSV.zip',
      crs: 'EPSG:25833',
    });

    const xmlWithBoth = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Hele landet - EPSG:25833 CSV</title>
          <link rel="enclosure" href="https://nedlasting.geonorge.no/0000_Norge_25833_CSV.zip" />
        </entry>
        <entry>
          <title>Hele landet - EPSG:4326 CSV</title>
          <link rel="enclosure" href="https://nedlasting.geonorge.no/0000_Norge_4326_CSV.zip" />
        </entry>
      </feed>`;

    expect(parseAtomFeedForNationalCsvZip(xmlWithBoth)).toEqual({
      url: 'https://nedlasting.geonorge.no/0000_Norge_4326_CSV.zip',
      crs: 'EPSG:4326',
    });

    const xmlWith4258 = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Hele landet - EPSG:4258 CSV</title>
          <link rel="enclosure" href="https://nedlasting.geonorge.no/0000_Norge_4258_CSV.zip" />
        </entry>
      </feed>`;

    expect(parseAtomFeedForNationalCsvZip(xmlWith4258)).toEqual({
      url: 'https://nedlasting.geonorge.no/0000_Norge_4258_CSV.zip',
      crs: 'EPSG:4326',
    });
  });

  it('rejects insecure HTTP and non-geonorge.no enclosure URLs in Atom feed', () => {
    const xmlWithMixedHosts = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Hele landet - EPSG:4326 CSV (http)</title>
          <link rel="enclosure" href="http://nedlasting.geonorge.no/0000_Norge_4326_CSV.zip" />
        </entry>
        <entry>
          <title>Hele landet - EPSG:4326 CSV (untrusted)</title>
          <link rel="enclosure" href="https://evil.example.com/0000_Norge_4326_CSV.zip" />
        </entry>
        <entry>
          <title>Hele landet - EPSG:4326 CSV (spoofed suffix)</title>
          <link rel="enclosure" href="https://fakegeonorge.no/0000_Norge_4326_CSV.zip" />
        </entry>
        <entry>
          <title>Hele landet - EPSG:25833 CSV (trusted)</title>
          <link rel="enclosure" href="https://nedlasting.geonorge.no/0000_Norge_25833_CSV.zip" />
        </entry>
      </feed>`;

    expect(parseAtomFeedForNationalCsvZip(xmlWithMixedHosts)).toEqual({
      url: 'https://nedlasting.geonorge.no/0000_Norge_25833_CSV.zip',
      crs: 'EPSG:25833',
    });

    const xmlOnlyUntrusted = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Hele landet - EPSG:4326 CSV</title>
          <link rel="enclosure" href="https://evil.example.com/0000_Norge_4326_CSV.zip" />
        </entry>
      </feed>`;

    expect(() => parseAtomFeedForNationalCsvZip(xmlOnlyUntrusted)).toThrow(
      /Could not locate national CSV ZIP enclosure/
    );
  });

  it('converts EPSG:25833 UTM33N coordinates to WGS84 and validates Norway bbox', () => {
    const [easting, northing] = proj4('EPSG:4326', EPSG_25833_PROJ4, [10.7522, 59.9139]);
    const wgs84 = convertToWgs84(easting, northing, 'EPSG:25833');
    expect(wgs84).not.toBeNull();
    expect(wgs84!.lat).toBeCloseTo(59.9139, 4);
    expect(wgs84!.lon).toBeCloseTo(10.7522, 4);

    // Out-of-bounds coordinates (e.g. Sweden/Atlantic/0,0) rejected
    expect(convertToWgs84(0, 0, 'EPSG:4326')).toBeNull();
    expect(convertToWgs84(35.0, 60.0, 'EPSG:4326')).toBeNull();
    expect(convertToWgs84(10.0, 54.0, 'EPSG:4326')).toBeNull();
  });

  it('normalizes Norwegian addresses (UTF-8, apartment codes, veien/vegen, gate/gata)', () => {
    expect(normalizeNorwegianStreet('Bygdøyvegen   H0101')).toBe('bygdøyveien');
    expect(normalizeNorwegianStreet('Bygdøyveien')).toBe('bygdøyveien');
    expect(normalizeNorwegianStreet('Søndre gata U0102')).toBe('søndre gate');
    expect(normalizeNorwegianStreet('Søndre gate')).toBe('søndre gate');

    const parsed = parseBrregAddress({
      adresse: ['c/o Regnskap', 'Bygdøyvegen 15 B, H0101'],
      postnummer: '0287',
      poststed: 'Oslo',
    });
    expect(parsed).toEqual({
      postnummer: '0287',
      poststed: 'OSLO',
      street: 'bygdøyveien',
      husnummer: '15',
      bokstav: 'b',
    });
  });

  it('streams CSV via yauzl + readline and applies exact -> street -> postnummer -> drop cascade', async () => {
    const [e1, n1] = proj4('EPSG:4326', EPSG_25833_PROJ4, [10.7522, 59.9139]);
    const [e2, n2] = proj4('EPSG:4326', EPSG_25833_PROJ4, [10.7542, 59.9149]);
    const [e3, n3] = proj4('EPSG:4326', EPSG_25833_PROJ4, [5.3221, 60.3913]);

    const csvContent = [
      '\uFEFFkommunenummer;adressenavn;nummer;bokstav;postnummer;poststed;Nord;Øst',
      `0301;Bygdøyveien;15;b;0287;OSLO;${n1.toFixed(2)};${e1.toFixed(2)}`,
      `0301;Bygdøyveien;20;;0287;OSLO;${n2.toFixed(2)};${e2.toFixed(2)}`,
      `4601;Søndre gate;4;;5003;BERGEN;${n3.toFixed(2)};${e3.toFixed(2)}`,
      // Invalid coords outside Norway should be ignored
      `0301;Ugyldig vei;1;;0287;OSLO;1000;1000`,
    ].join('\n');

    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'nek-geocode-'));
    try {
      const zipPath = path.join(tmpDir, 'test-matrikkel.zip');
      await writeFile(zipPath, createSingleFileZip('matrikkel.csv', csvContent));

      const geoIndex = await buildGeoIndexFromZip(zipPath, { crs: 'EPSG:25833' });
      expect(geoIndex.stats.validRows).toBe(3);
      expect(geoIndex.stats.invalidCoordsDropped).toBe(1);
      expect(geoIndex.postalCentroids.has('0287')).toBe(true);
      expect(geoIndex.postalCentroids.has('5003')).toBe(true);

      const candidates: BrregCandidate[] = [
        // 1. Exact match (with vegen -> veien + H0101 stripped)
        {
          orgnr: '900000001',
          parentOrgnr: null,
          name: 'Eksakt Bygg AS',
          cat: 0,
          flags: FLAG_MVA,
          emp: 5,
          orgForm: 'AS',
          hjemmeside: null,
          address: { adresse: ['Bygdøyvegen 15B H0101'], postnummer: '0287', poststed: 'OSLO' },
        },
        // 2. Street midpoint fallback (house #999 missing -> street average of #15b and #20)
        {
          orgnr: '900000002',
          parentOrgnr: null,
          name: 'Gate Midtpunkt AS',
          cat: 3,
          flags: FLAG_MVA,
          emp: 2,
          orgForm: 'AS',
          hjemmeside: null,
          address: { adresse: ['Bygdøyvegen 999'], postnummer: '0287', poststed: 'OSLO' },
        },
        // 3. Postal centroid fallback (Postboks address in Bergen 5003)
        {
          orgnr: '900000003',
          parentOrgnr: null,
          name: 'Postboks Maleri ENK',
          cat: 6,
          flags: FLAG_MVA,
          emp: 0,
          orgForm: 'ENK',
          hjemmeside: null,
          address: { adresse: ['Postboks 45'], postnummer: '5003', poststed: 'BERGEN' },
        },
        // 4. Dropped (unresolvable postnummer 9999)
        {
          orgnr: '900000004',
          parentOrgnr: null,
          name: 'Ukjent Postnr AS',
          cat: 1,
          flags: FLAG_MVA,
          emp: 1,
          orgForm: 'AS',
          hjemmeside: null,
          address: { adresse: ['Ingensteds 1'], postnummer: '9999', poststed: 'UKJENT' },
        },
      ];

      const res = geocodeCandidates(candidates, geoIndex);
      expect(res.exactCount).toBe(1);
      expect(res.streetCount).toBe(1);
      expect(res.postalCount).toBe(1);
      expect(res.droppedCount).toBe(1);
      expect(res.contractors).toHaveLength(3);

      const exact = res.contractors.find((c) => c.orgnr === '900000001')!;
      expect(exact.flags & FLAG_APPROX_COORDS).toBe(0);
      expect(exact.lat).toBeCloseTo(59.9139, 3);

      const street = res.contractors.find((c) => c.orgnr === '900000002')!;
      expect(street.flags & FLAG_APPROX_COORDS).toBe(FLAG_APPROX_COORDS);
      expect(street.lat).toBeCloseTo((59.9139 + 59.9149) / 2, 3);

      const postal = res.contractors.find((c) => c.orgnr === '900000003')!;
      expect(postal.flags & FLAG_APPROX_COORDS).toBe(FLAG_APPROX_COORDS);
      expect(postal.lat).toBeCloseTo(60.3913, 3);
      expect(postal.lon).toBeCloseTo(5.3221, 3);
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('auto-detects EPSG:4326 CSV columns from stream', async () => {
    const csv = [
      'postnummer,adressenavn,nummer,bokstav,lat,lon',
      '0155,Storgata,12,,59.9132,10.7495',
    ].join('\n');

    const idx = await buildGeoIndexFromCsvStream(Readable.from([csv]));
    expect(idx.exact.get('0155|storgate|12|')).toEqual({ lat: 59.9132, lon: 10.7495 });
  });

  it('forces postal-centroid geocoding for ENK candidates even when an exact street match exists', async () => {
    const csv = [
      'postnummer;adressenavn;nummer;bokstav;lat;lon',
      '0155;Storgata;10;;59.9130;10.7500',
      '0155;Storgata;20;;59.9150;10.7540',
    ].join('\n');

    const geoIndex = await buildGeoIndexFromCsvStream(Readable.from([csv]));
    const candidates: BrregCandidate[] = [
      {
        orgnr: '900000010',
        parentOrgnr: null,
        name: 'Eksakt Bygg AS',
        cat: 0,
        flags: FLAG_MVA,
        emp: 5,
        orgForm: 'AS',
        hjemmeside: null,
        address: { adresse: ['Storgata 10'], postnummer: '0155', poststed: 'OSLO' },
      },
      {
        orgnr: '900000011',
        parentOrgnr: null,
        name: 'Ola Nordmann ENK',
        cat: 5,
        flags: FLAG_MVA,
        emp: 0,
        orgForm: 'ENK',
        hjemmeside: null,
        address: { adresse: ['Storgata 10'], postnummer: '0155', poststed: 'OSLO' },
      },
    ];

    const res = geocodeCandidates(candidates, geoIndex);
    const asUnit = res.contractors.find((c) => c.orgnr === '900000010')!;
    const enkUnit = res.contractors.find((c) => c.orgnr === '900000011')!;

    expect(asUnit.matchType).toBe('exact');
    expect(asUnit.flags & FLAG_APPROX_COORDS).toBe(0);
    expect(asUnit.lat).toBeCloseTo(59.913, 4);

    expect(enkUnit.matchType).toBe('postnummer');
    expect(enkUnit.flags & FLAG_APPROX_COORDS).toBe(FLAG_APPROX_COORDS);
    expect(enkUnit.lat).toBeCloseTo(59.914, 4);
    expect(enkUnit.lon).toBeCloseTo(10.752, 4);
  });

  it('disambiguates homonymous Norwegian municipalities by kommunenummer', () => {
    expect(normalizeBrregKommune('Herøy', '1515')).toBe('HERØY (MØRE OG ROMSDAL)');
    expect(normalizeBrregKommune('HERØY', '1818')).toBe('HERØY (NORDLAND)');
    expect(normalizeBrregKommune('Våler', '3114')).toBe('VÅLER (ØSTFOLD)');
    expect(normalizeBrregKommune('Våler', '3419')).toBe('VÅLER (INNLANDET)');
    expect(normalizeBrregKommune('Oslo', '0301')).toBe('OSLO');
    expect(normalizeBrregKommune('  ', '0301')).toBe('');
  });
});
