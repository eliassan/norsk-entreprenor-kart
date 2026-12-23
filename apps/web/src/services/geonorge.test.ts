import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchGeonorge } from './geonorge.ts';

describe('searchGeonorge', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns empty array for short queries without hitting network', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    expect(await searchGeonorge('a')).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('queries stedsnavn and adresser in parallel and maps results', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/stedsnavn/v1/navn')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              navn: [
                {
                  stedsnummer: 101,
                  skrivemate: 'Bergen',
                  navneobjekttype: 'By',
                  kommuner: [{ kommunenavn: 'Bergen' }],
                  fylker: [{ fylkesnavn: 'Vestland' }],
                  representasjonspunkt: { lat: 60.3913, lon: 5.3221 },
                },
              ],
            }),
            { status: 200 }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            adresser: [
              {
                adressekode: '202',
                adressetekst: 'Bryggen 1',
                postnummer: '5003',
                poststed: 'BERGEN',
                kommunenavn: 'Bergen',
                representasjonspunkt: { lat: 60.3971, lon: 5.3245 },
              },
            ],
          }),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchGeonorge('Bergen');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      kind: 'place',
      label: 'Bergen',
      subtitle: 'By · Vestland',
      lat: 60.3913,
      lon: 5.3221,
      zoom: 11,
    });
    expect(results[1]).toMatchObject({
      kind: 'address',
      label: 'Bryggen 1',
      subtitle: '5003 BERGEN · Bergen',
      lat: 60.3971,
      lon: 5.3245,
      zoom: 16,
    });

    const enResults = await searchGeonorge('Bergen', undefined, 'en');
    expect(enResults[0]).toMatchObject({
      kind: 'place',
      label: 'Bergen',
      subtitle: 'City · Vestland',
      zoom: 11,
    });
  });

  it('returns available results if one endpoint fails', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('/stedsnavn/v1/navn')) {
        return Promise.resolve(new Response('Server Error', { status: 500 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            adresser: [
              {
                adressekode: '1',
                adressetekst: 'Storgata 1',
                postnummer: '0155',
                poststed: 'OSLO',
                kommunenavn: 'Oslo',
                representasjonspunkt: { lat: 59.9139, lon: 10.7522 },
              },
            ],
          }),
          { status: 200 }
        )
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const results = await searchGeonorge('Storgata');
    expect(results).toHaveLength(1);
    expect(results[0].kind).toBe('address');
  });
});
