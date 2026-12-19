import { Readable } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  FLAG_IS_BRANCH,
  FLAG_IS_ENK,
  FLAG_MVA,
  FLAG_SENTRAL_GODKJENNING,
  type SgSummary,
} from '@norsk-entreprenor-kart/shared';
import {
  processBrregStreams,
  type RawBrregEnhet,
  type RawBrregUnderenhet,
} from './brreg.ts';

function toGzipChunkedStream(data: unknown, chunkSize = 17): Readable {
  const gz = gzipSync(Buffer.from(JSON.stringify(data), 'utf8'));
  const chunks: Buffer[] = [];
  for (let i = 0; i < gz.length; i += chunkSize) {
    chunks.push(gz.subarray(i, i + chunkSize));
  }
  return Readable.from(chunks);
}

describe('Brreg 2-pass streaming pipeline', () => {
  it('handles holding-company parent inheritance, branch deduplication, and active quality filters', async () => {
    const underenheter: RawBrregUnderenhet[] = [
      // 1. NACE 43.210 branch owned by NACE 64.200 holding company (emp=0, branch mva=false, inherits parent MVA + SG + orgForm + hjemmeside)
      {
        organisasjonsnummer: '971000001',
        navn: 'Holding Elektro Avd Oslo',
        overordnetEnhet: '881000001',
        naeringskode1: { kode: '43.210' },
        antallAnsatte: 0,
        registrertIMvaregisteret: false,
        beliggenhetsadresse: {
          adresse: ['Storgata 10'],
          postnummer: '0155',
          poststed: 'OSLO',
        },
      },
      // 2. NACE 41.200 parent has 2 kept branches -> ONLY the branches should be emitted
      {
        organisasjonsnummer: '971000002',
        navn: 'Nord Bygg Avd Bergen',
        overordnetEnhet: '881000002',
        naeringskode1: { kode: '41.200' },
        antallAnsatte: 12,
        beliggenhetsadresse: {
          adresse: ['Bryggen 4'],
          postnummer: '5003',
          poststed: 'BERGEN',
        },
      },
      {
        organisasjonsnummer: '971000003',
        navn: 'Nord Bygg Avd Voss',
        overordnetEnhet: '881000002',
        naeringskode2: { kode: '43.320' }, // matches via naeringskode2
        naeringskode1: { kode: '71.110' },
        antallAnsatte: 5,
        beliggenhetsadresse: {
          adresse: ['Vangsgata 22'],
          postnummer: '5700',
          poststed: 'VOSS',
        },
      },
      // 3. Closed branch -> excluded in Pass 1
      {
        organisasjonsnummer: '971000004',
        navn: 'Nedlagt Tømrer Avd',
        overordnetEnhet: '881000003',
        naeringskode1: { kode: '43.320' },
        nedleggelsesdato: '2025-06-01',
        antallAnsatte: 3,
      },
      // 4. Branch whose parent is bankrupt -> excluded
      {
        organisasjonsnummer: '971000005',
        navn: 'Konkurs Parent Branch',
        overordnetEnhet: '881000004',
        naeringskode1: { kode: '43.110' },
        antallAnsatte: 4,
      },
      // 5. Branch failing quality filter (no MVA, 0 employees, no SG) -> excluded
      {
        organisasjonsnummer: '971000006',
        navn: 'Tomt Skall Avd',
        overordnetEnhet: '881000005',
        naeringskode1: { kode: '43.990' },
        antallAnsatte: 0,
        registrertIMvaregisteret: false,
      },
    ];

    const enheter: RawBrregEnhet[] = [
      // Holding company (NACE 64.200) -> NOT emitted itself, but kept as parent for 971000001
      {
        organisasjonsnummer: '881000001',
        navn: 'Holding Kapital AS',
        naeringskode1: { kode: '64.200' },
        organisasjonsform: { kode: 'AS' },
        hjemmeside: 'https://holding-kapital.no',
        registrertIMvaregisteret: true,
        antallAnsatte: 2,
      },
      // Parent with 2 kept branches -> NOT emitted directly
      {
        organisasjonsnummer: '881000002',
        navn: 'Nord Bygg AS',
        naeringskode1: { kode: '41.200' },
        organisasjonsform: { kode: 'AS' },
        registrertIMvaregisteret: true,
        antallAnsatte: 17,
        forretningsadresse: {
          adresse: ['Hovedgata 1'],
          postnummer: '5003',
          poststed: 'BERGEN',
        },
      },
      // Standalone NACE 43.220 enhet whose only branch was closed -> emitted at postadresse fallback
      {
        organisasjonsnummer: '881000003',
        navn: 'Solo Rør ENK',
        naeringskode1: { kode: '43.221' },
        organisasjonsform: { kode: 'ENK' },
        registrertIMvaregisteret: true,
        antallAnsatte: 0,
        postadresse: {
          adresse: ['Postboks 99'],
          postnummer: '7001',
          poststed: 'TRONDHEIM',
        },
      },
      // Bankrupt parent -> excluded + invalidates its branch 971000005
      {
        organisasjonsnummer: '881000004',
        navn: 'Konkurs Entreprenør AS',
        naeringskode1: { kode: '43.110' },
        konkurs: true,
        registrertIMvaregisteret: true,
      },
      // Holding parent with no MVA and no SG
      {
        organisasjonsnummer: '881000005',
        navn: 'Tomt Skall Holding AS',
        naeringskode1: { kode: '70.100' },
        registrertIMvaregisteret: false,
      },
      // Standalone underAvvikling enhet -> excluded
      {
        organisasjonsnummer: '881000006',
        navn: 'Avvikling Tak AS',
        naeringskode1: { kode: '43.910' },
        underAvvikling: true,
        registrertIMvaregisteret: true,
      },
      // Standalone NACE 42.110 enhet qualifying ONLY via Sentral godkjenning (no MVA, 0 emp)
      {
        organisasjonsnummer: '881000007',
        navn: 'SG Godkjent Vei AS',
        naeringskode1: { kode: '42.110' },
        registrertIMvaregisteret: false,
        antallAnsatte: 0,
        forretningsadresse: {
          adresse: ['Veien 1'],
          postnummer: '4006',
          poststed: 'STAVANGER',
        },
      },
      // Unrelated NACE 47 retail enhet -> excluded
      {
        organisasjonsnummer: '881000008',
        navn: 'Butikk AS',
        naeringskode1: { kode: '47.110' },
        registrertIMvaregisteret: true,
        antallAnsatte: 10,
      },
    ];

    const sgApprovals = new Map<string, SgSummary>([
      ['881000001', { maxClass: 2, areas: ['UTF: Elektriske installasjoner (tk 2)'] }],
      ['881000007', { maxClass: 3, areas: ['UTF: Veg- og anleggskonstruksjoner (tk 3)'] }],
    ]);

    const { candidates, stats } = await processBrregStreams(
      toGzipChunkedStream(underenheter),
      toGzipChunkedStream(enheter),
      sgApprovals
    );

    const byOrgnr = new Map(candidates.map((c) => [c.orgnr, c]));

    // Holding company itself must NOT be emitted
    expect(byOrgnr.has('881000001')).toBe(false);
    // Its NACE 43.210 branch MUST be emitted with inherited MVA, SG, orgForm, hjemmeside
    const heldBranch = byOrgnr.get('971000001');
    expect(heldBranch).toBeDefined();
    expect(heldBranch!.parentOrgnr).toBe('881000001');
    expect(heldBranch!.cat).toBe(3); // 43.210 -> electrical
    expect(heldBranch!.orgForm).toBe('AS');
    expect(heldBranch!.hjemmeside).toBe('https://holding-kapital.no');
    expect(heldBranch!.flags).toBe(FLAG_IS_BRANCH | FLAG_MVA | FLAG_SENTRAL_GODKJENNING);

    // Parent 881000002 had 2 kept branches -> parent NOT emitted, both branches emitted
    expect(byOrgnr.has('881000002')).toBe(false);
    expect(byOrgnr.has('971000002')).toBe(true);
    expect(byOrgnr.get('971000003')?.cat).toBe(5); // naeringskode2 43.320 -> carpentry

    // Closed branch excluded, so standalone parent 881000003 IS emitted using postadresse fallback
    expect(byOrgnr.has('971000004')).toBe(false);
    const soloEnk = byOrgnr.get('881000003');
    expect(soloEnk).toBeDefined();
    expect(soloEnk!.parentOrgnr).toBeNull();
    expect(soloEnk!.cat).toBe(4); // 43.221 -> plumbing
    expect(soloEnk!.flags).toBe(FLAG_MVA | FLAG_IS_ENK);
    expect(soloEnk!.address?.poststed).toBe('TRONDHEIM');

    // Bankrupt parent & its branch excluded
    expect(byOrgnr.has('881000004')).toBe(false);
    expect(byOrgnr.has('971000005')).toBe(false);

    // Quality filter & underAvvikling exclusions
    expect(byOrgnr.has('971000006')).toBe(false);
    expect(byOrgnr.has('881000006')).toBe(false);
    expect(byOrgnr.has('881000008')).toBe(false);

    // SG-only qualification
    const sgOnly = byOrgnr.get('881000007');
    expect(sgOnly).toBeDefined();
    expect(sgOnly!.cat).toBe(1); // 42.110 -> civil
    expect(sgOnly!.flags).toBe(FLAG_SENTRAL_GODKJENNING);

    expect(candidates).toHaveLength(5);
    expect(stats.emittedCandidates).toBe(5);
  });

  it('also supports uncompressed plain JSON streams transparently', async () => {
    const underStream = Readable.from([JSON.stringify([])]);
    const enhetStream = Readable.from([
      JSON.stringify([
        {
          organisasjonsnummer: '912000001',
          navn: 'Direkte Bygg AS',
          naeringskode1: { kode: '41.200' },
          registrertIMvaregisteret: true,
          antallAnsatte: 3,
        },
      ]),
    ]);

    const { candidates } = await processBrregStreams(underStream, enhetStream, new Map());
    expect(candidates).toHaveLength(1);
    expect(candidates[0].orgnr).toBe('912000001');
  });

  it('excludes KBO bankruptcy estates (and their branches), tags ENK flags, and honors optOutOrgnrs', async () => {
    const underenheter: RawBrregUnderenhet[] = [
      {
        organisasjonsnummer: '975000001',
        navn: 'Konkursbo Avd Oslo',
        overordnetEnhet: '885000001',
        naeringskode1: { kode: '41.200' },
        registrertIMvaregisteret: true,
        antallAnsatte: 2,
      },
      {
        organisasjonsnummer: '975000002',
        navn: 'ENK Avd Bergen',
        overordnetEnhet: '885000002',
        naeringskode1: { kode: '43.320' },
        registrertIMvaregisteret: true,
        antallAnsatte: 1,
      },
      {
        organisasjonsnummer: '975000003',
        navn: 'Opted Out Branch',
        overordnetEnhet: '885000003',
        naeringskode1: { kode: '43.210' },
        registrertIMvaregisteret: true,
        antallAnsatte: 2,
      },
    ];

    const enheter: RawBrregEnhet[] = [
      {
        organisasjonsnummer: '885000001',
        navn: 'Konkursboet Bygg AS',
        naeringskode1: { kode: '41.200' },
        organisasjonsform: { kode: 'KBO' },
        registrertIMvaregisteret: true,
        antallAnsatte: 2,
      },
      {
        organisasjonsnummer: '885000002',
        navn: 'Ola Nordmann Snekker ENK',
        naeringskode1: { kode: '43.320' },
        organisasjonsform: { kode: 'ENK' },
        registrertIMvaregisteret: true,
        antallAnsatte: 1,
      },
      {
        organisasjonsnummer: '885000003',
        navn: 'Opted Out Parent AS',
        naeringskode1: { kode: '43.210' },
        organisasjonsform: { kode: 'AS' },
        registrertIMvaregisteret: true,
        antallAnsatte: 2,
      },
      {
        organisasjonsnummer: '885000004',
        navn: 'Standalone Konkursbo',
        naeringskode1: { kode: '41.200' },
        organisasjonsform: { kode: 'KBO' },
        registrertIMvaregisteret: true,
        antallAnsatte: 1,
      },
      {
        organisasjonsnummer: '885000005',
        navn: 'Opted Out Solo ENK',
        naeringskode1: { kode: '43.341' },
        organisasjonsform: { kode: 'ENK' },
        registrertIMvaregisteret: true,
        antallAnsatte: 0,
      },
      {
        organisasjonsnummer: '885000006',
        navn: 'Active Solo ENK',
        naeringskode1: { kode: '43.341' },
        organisasjonsform: { kode: 'ENK' },
        registrertIMvaregisteret: true,
        antallAnsatte: 0,
      },
    ];

    const optOut = new Set(['885000003', '885000005']);
    const { candidates } = await processBrregStreams(
      Readable.from([JSON.stringify(underenheter)]),
      Readable.from([JSON.stringify(enheter)]),
      new Map(),
      optOut
    );

    const byOrgnr = new Map(candidates.map((c) => [c.orgnr, c]));
    // KBO parent + branch + standalone KBO excluded
    expect(byOrgnr.has('885000001')).toBe(false);
    expect(byOrgnr.has('975000001')).toBe(false);
    expect(byOrgnr.has('885000004')).toBe(false);
    // Opt-out parent + branch + solo excluded
    expect(byOrgnr.has('885000003')).toBe(false);
    expect(byOrgnr.has('975000003')).toBe(false);
    expect(byOrgnr.has('885000005')).toBe(false);
    // ENK branch & solo kept with FLAG_IS_ENK
    expect(byOrgnr.get('975000002')?.flags).toBe(FLAG_IS_BRANCH | FLAG_MVA | FLAG_IS_ENK);
    expect(byOrgnr.get('885000006')?.flags).toBe(FLAG_MVA | FLAG_IS_ENK);
    expect(candidates).toHaveLength(2);
  });
});
