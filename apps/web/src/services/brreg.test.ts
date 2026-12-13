import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearBrregCache, fetchBrregDetail, normalizeWebsiteUrl } from './brreg.ts';

describe('normalizeWebsiteUrl', () => {
  it('normalizes bare domains and preserves valid http/https URLs', () => {
    expect(normalizeWebsiteUrl(undefined)).toBeNull();
    expect(normalizeWebsiteUrl('   ')).toBeNull();
    expect(normalizeWebsiteUrl('entreprenor.no')).toBe('https://entreprenor.no/');
    expect(normalizeWebsiteUrl('https://www.bygg.no/om-oss')).toBe('https://www.bygg.no/om-oss');
    expect(normalizeWebsiteUrl('http://firma.no')).toBe('http://firma.no/');
  });

  it('rejects unsafe or malformed URLs', () => {
    expect(normalizeWebsiteUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeWebsiteUrl('data:text/html,<script>')).toBeNull();
    expect(normalizeWebsiteUrl('localhost')).toBeNull();
  });
});

describe('fetchBrregDetail', () => {
  beforeEach(() => {
    clearBrregCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fetches enheter and memoizes successful responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          organisasjonsnummer: '912345678',
          navn: 'Norsk Bygg AS',
          hjemmeside: 'norskbygg.no',
          antallAnsatte: 25,
          registrertIMvaregisteret: true,
          stiftelsesdato: '2015-04-12',
          organisasjonsform: { kode: 'AS', beskrivelse: 'Aksjeselskap' },
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const first = await fetchBrregDetail('912345678', false);
    expect(first.fetchedLive).toBe(true);
    expect(first.navn).toBe('Norsk Bygg AS');
    expect(first.antallAnsatte).toBe(25);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://data.brreg.no/enhetsregisteret/api/enheter/912345678'
    );

    const second = await fetchBrregDetail('912345678', false);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fetches underenheter and enriches missing parent fields', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            organisasjonsnummer: '999111222',
            navn: 'Norsk Bygg Avd Bergen',
            overordnetEnhet: '912345678',
            antallAnsatte: 8,
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            organisasjonsnummer: '912345678',
            navn: 'Norsk Bygg Holding AS',
            hjemmeside: 'https://norskbygg.no',
            organisasjonsform: { kode: 'AS', beskrivelse: 'Aksjeselskap' },
            stiftelsesdato: '2010-01-15',
            registrertIMvaregisteret: true,
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const detail = await fetchBrregDetail('999111222', true);
    expect(detail.fetchedLive).toBe(true);
    expect(detail.navn).toBe('Norsk Bygg Avd Bergen');
    expect(detail.hjemmeside).toBe('https://norskbygg.no');
    expect(detail.organisasjonsform?.kode).toBe('AS');
    expect(detail.stiftelsesdato).toBe('2010-01-15');
    expect(detail.registrertIMvaregisteret).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://data.brreg.no/enhetsregisteret/api/underenheter/999111222'
    );
    expect(fetchMock.mock.calls[1][0]).toBe(
      'https://data.brreg.no/enhetsregisteret/api/enheter/912345678'
    );
  });

  it('handles HTTP errors, network failures, and aborts without caching failures', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Not Found', { status: 404 }))
      .mockRejectedValueOnce(new Error('Network offline'));
    vi.stubGlobal('fetch', fetchMock);

    const notFound = await fetchBrregDetail('111222333', false);
    expect(notFound.fetchedLive).toBe(false);
    expect(notFound.error).toBe('HTTP 404');

    const offline = await fetchBrregDetail('111222333', false);
    expect(offline.fetchedLive).toBe(false);
    expect(offline.error).toBe('Network offline');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const controller = new AbortController();
    controller.abort();
    const aborted = await fetchBrregDetail('444555666', false, controller.signal);
    expect(aborted.fetchedLive).toBe(false);
    expect(aborted.error).toBe('Aborted');
  });
});
