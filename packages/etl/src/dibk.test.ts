import { describe, expect, it } from 'vitest';
import {
  DIBK_ACCEPT_HEADER,
  DIBK_ENTERPRISES_URL,
  extractSgSummary,
  fetchDibkApprovals,
  type RawDibkEnterprise,
} from './dibk.ts';

describe('DiBK Sentral godkjenning client', () => {
  it('filters strictly to active approvals and extracts up to 6 sorted areas + maxClass', () => {
    const active: RawDibkEnterprise = {
      organisasjonsnummer: '912345678',
      godkjenningsstatus: 'GYLDIG',
      godkjenningsomraader: [
        { funksjon: 'UTF', fagomraade: 'Tømrerarbeid', tiltaksklasse: 2 },
        { funksjon: 'PRO', fagomraade: 'Konstruksjonssikkerhet', tiltaksklasse: 3 },
        { funksjon: 'UTF', fagomraade: 'Betongarbeid', tiltaksklasse: 1 },
        { funksjon: 'KTR', fagomraade: 'Bygningsfysikk', tiltaksklasse: 2 },
        { funksjon: 'UTF', fagomraade: 'Grunnarbeid', tiltaksklasse: 2 },
        { funksjon: 'PRO', fagomraade: 'Brannkonsept', tiltaksklasse: 1 },
        { funksjon: 'UTF', fagomraade: 'Taktekking', tiltaksklasse: 1 },
        { funksjon: 'UTF', fagomraade: 'Utgått område', tiltaksklasse: 3, status: 'UTGÅTT' },
      ],
    };

    const res = extractSgSummary(active);
    expect(res).not.toBeNull();
    expect(res!.orgnr).toBe('912345678');
    expect(res!.summary.maxClass).toBe(3);
    expect(res!.summary.areas).toHaveLength(6);
    expect(res!.summary.areas[0]).toBe('PRO: Konstruksjonssikkerhet (tk 3)');
    expect(res!.summary.areas.some((a) => a.includes('Utgått område'))).toBe(false);

    const expired: RawDibkEnterprise = {
      organisasjonsnummer: '999888777',
      godkjenningsstatus: 'UTGÅTT',
      godkjenningsomraader: [{ funksjon: 'UTF', fagomraade: 'Murarbeid', tiltaksklasse: 2 }],
    };
    expect(extractSgSummary(expired)).toBeNull();

    const expiredDate: RawDibkEnterprise = {
      organisasjonsnummer: '999888776',
      godkjenningsstatus: 'GYLDIG',
      gyldigTil: '2020-01-01',
      godkjenningsomraader: [{ funksjon: 'UTF', fagomraade: 'Murarbeid', tiltaksklasse: 2 }],
    };
    expect(extractSgSummary(expiredDate, Date.parse('2026-12-13T00:00:00Z'))).toBeNull();
  });

  it('paginates HAL _links.next and retries HTTP 429 / 503 with backoff', async () => {
    const requests: Array<{ url: string; accept: string | null }> = [];
    const sleeps: number[] = [];
    let clock = 1000;
    let page1Attempts = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      requests.push({ url, accept: headers.get('accept') });

      if (url === DIBK_ENTERPRISES_URL) {
        page1Attempts++;
        if (page1Attempts === 1) {
          return new Response('Too Many Requests', {
            status: 429,
            headers: { 'Retry-After': '2' },
          });
        }
        return new Response(
          JSON.stringify({
            _embedded: {
              enterprises: [
                {
                  organisasjonsnummer: '911111111',
                  godkjenningsstatus: { kode: 'GYLDIG' },
                  godkjenningsomraader: [
                    { funksjon: { kode: 'UTF' }, fagomraade: 'Tømrerarbeid', tiltaksklasse: 2 },
                  ],
                },
                {
                  organisasjonsnummer: '922222222',
                  godkjenningsstatus: 'TRUKKET',
                  godkjenningsomraader: [
                    { funksjon: 'UTF', fagomraade: 'Murarbeid', tiltaksklasse: 1 },
                  ],
                },
              ],
            },
            _links: {
              next: { href: '/api/enterprises?page=1' },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url === 'https://sgregister.dibk.no/api/enterprises?page=1') {
        return new Response(
          JSON.stringify({
            _embedded: {
              enterprises: [
                {
                  organisasjonsnummer: '933333333',
                  godkjenningsstatus: 'AKTIV',
                  godkjenningsomraader: [
                    { funksjon: 'PRO', fagomraade: 'VVS-teknikk', tiltaksklasse: '3' },
                  ],
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response('Not Found', { status: 404 });
    };

    const approvals = await fetchDibkApprovals({
      fetchImpl: fakeFetch,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      now: () => clock,
      minDelayMs: 0,
      baseBackoffMs: 100,
      logger: () => {},
    });

    expect(requests.length).toBe(3);
    expect(requests.every((r) => r.accept === DIBK_ACCEPT_HEADER)).toBe(true);
    expect(sleeps).toContain(2000);
    expect(approvals.size).toBe(2);
    expect(approvals.get('911111111')).toEqual({
      maxClass: 2,
      areas: ['UTF: Tømrerarbeid (tk 2)'],
    });
    expect(approvals.has('922222222')).toBe(false);
    expect(approvals.get('933333333')).toEqual({
      maxClass: 3,
      areas: ['PRO: VVS-teknikk (tk 3)'],
    });
  });

  it('enforces sliding-window rate limit across pages', async () => {
    let clock = 0;
    const sleeps: number[] = [];

    const fakeFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      const pageNum = Number(new URL(url).searchParams.get('page') ?? '0');
      const next = pageNum < 2 ? `?page=${pageNum + 1}` : null;
      return new Response(
        JSON.stringify({
          enterprises: [
            {
              organisasjonsnummer: `90000000${pageNum}`,
              godkjenningsstatus: 'GYLDIG',
              godkjenningsomraader: [
                { funksjon: 'UTF', fagomraade: 'Grunnarbeid', tiltaksklasse: 1 },
              ],
            },
          ],
          ...(next ? { _links: { next: { href: next } } } : {}),
        }),
        { status: 200 }
      );
    };

    const approvals = await fetchDibkApprovals({
      fetchImpl: fakeFetch,
      maxRequestsPerWindow: 2,
      windowMs: 5000,
      minDelayMs: 0,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
      logger: () => {},
    });

    expect(approvals.size).toBe(3);
    expect(sleeps).toEqual([5000]);
  });

  it('parses live DiBK v2 snake_case payload (organizational_number, status.approved, valid_approval_areas)', () => {
    const liveSample: RawDibkEnterprise = {
      organizational_number: '811600792',
      status: {
        approved: true,
        approval_period_to: '2028-11-11',
      },
      valid_approval_areas: [
        {
          function: 'Utførende',
          subject_area: 'Installasjon av brannalarmanlegg',
          function_xml: 'UTF',
          grade: '3',
        },
        {
          function: 'Prosjekterende',
          subject_area: 'Brannalarmanlegg',
          function_xml: 'PRO',
          grade: '2',
        },
        {
          function: 'Ansvarlig søker',
          subject_area: '(for alle typer tiltak)',
          function_xml: 'SOK',
          grade: '1',
        },
      ],
    };

    const res = extractSgSummary(liveSample, Date.parse('2026-12-13T00:00:00Z'));
    expect(res).not.toBeNull();
    expect(res!.orgnr).toBe('811600792');
    expect(res!.summary.maxClass).toBe(3);
    expect(res!.summary.areas).toEqual([
      'UTF: Installasjon av brannalarmanlegg (tk 3)',
      'PRO: Brannalarmanlegg (tk 2)',
      'SØK: (for alle typer tiltak) (tk 1)',
    ]);

    const expiredLive: RawDibkEnterprise = {
      ...liveSample,
      organizational_number: '811600793',
      status: { approved: true, approval_period_to: '2024-01-01' },
    };
    expect(extractSgSummary(expiredLive, Date.parse('2026-12-13T00:00:00Z'))).toBeNull();

    const unapprovedLive: RawDibkEnterprise = {
      ...liveSample,
      organizational_number: '811600794',
      status: { approved: false, approval_period_to: '2028-11-11' },
    };
    expect(extractSgSummary(unapprovedLive, Date.parse('2026-12-13T00:00:00Z'))).toBeNull();
  });
});
