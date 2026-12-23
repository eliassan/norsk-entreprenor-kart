import type { Language, PlaceSearchResult } from '../types/contracts.ts';
import { translatePlaceObjectType } from '../i18n/externalData.ts';

const STEDSNAVN_URL = 'https://ws.geonorge.no/stedsnavn/v1/navn';
const ADRESSER_URL = 'https://ws.geonorge.no/adresser/v1/sok';
const REQUEST_TIMEOUT_MS = 6000;

interface StedsnavnItem {
  stedsnummer?: number;
  skrivemate?: string;
  skrivemåte?: string;
  stedsnavn?: string;
  navneobjekttype?: string;
  representasjonspunkt?: {
    lat?: number;
    lon?: number;
    nord?: number;
    øst?: number;
    oest?: number;
  };
  kommuner?: Array<{ kommunenavn?: string }>;
  fylker?: Array<{ fylkesnavn?: string }>;
}

interface AdresseItem {
  adressekode?: string;
  adressetekst?: string;
  postnummer?: string;
  poststed?: string;
  kommunenavn?: string;
  representasjonspunkt?: {
    lat?: number;
    lon?: number;
  };
}

function isValidNorwayCoord(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= 55 &&
    lat <= 73 &&
    lon >= 2 &&
    lon <= 34
  );
}

function mapStedsnavn(items: StedsnavnItem[], lang: Language): PlaceSearchResult[] {
  const results: PlaceSearchResult[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const label = (item.skrivemate ?? item.skrivemåte ?? item.stedsnavn ?? '').trim();
    const pt = item.representasjonspunkt;
    const lat = pt?.lat ?? pt?.nord;
    const lon = pt?.lon ?? pt?.øst ?? pt?.oest;
    if (!label || !isValidNorwayCoord(lat, lon)) {
      continue;
    }

    const kommune = item.kommuner?.[0]?.kommunenavn;
    const fylke = item.fylker?.[0]?.fylkesnavn;
    const rawType = item.navneobjekttype;
    const type = translatePlaceObjectType(lang, rawType);
    const subtitleParts = [type, kommune && kommune !== label ? kommune : fylke].filter(
      (v): v is string => Boolean(v && v.trim())
    );

    const isBroad = rawType === 'Kommune' || rawType === 'By' || rawType === 'Tettsted';
    results.push({
      id: `place:${item.stedsnummer ?? i}:${lat}:${lon}`,
      kind: 'place',
      label,
      subtitle: subtitleParts.join(' · '),
      lat,
      lon: lon as number,
      zoom: isBroad ? 11 : 12,
    });
  }
  return results;
}

function mapAdresser(items: AdresseItem[]): PlaceSearchResult[] {
  const results: PlaceSearchResult[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const label = (item.adressetekst ?? '').trim();
    const pt = item.representasjonspunkt;
    if (!label || !pt || !isValidNorwayCoord(pt.lat, pt.lon)) {
      continue;
    }

    const postal = [item.postnummer, item.poststed].filter(Boolean).join(' ');
    const subtitle = [postal, item.kommunenavn && item.kommunenavn !== item.poststed ? item.kommunenavn : '']
      .filter(Boolean)
      .join(' · ');

    results.push({
      id: `addr:${item.adressekode ?? i}:${label}:${pt.lat}:${pt.lon}`,
      kind: 'address',
      label,
      subtitle,
      lat: pt.lat,
      lon: pt.lon as number,
      zoom: 16,
    });
  }
  return results;
}

export async function searchGeonorge(
  query: string,
  signal?: AbortSignal,
  lang: Language = 'no'
): Promise<PlaceSearchResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2 || signal?.aborted) {
    return [];
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(signal?.reason);
  if (signal) {
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(new Error('Timeout')), REQUEST_TIMEOUT_MS);

  try {
    const encoded = encodeURIComponent(trimmed);
    const stedsnavnUrl = `${STEDSNAVN_URL}?sok=${encoded}&fuzzy=true&treffPerSide=5`;
    const adresserUrl = `${ADRESSER_URL}?sok=${encoded}&treffPerSide=5`;

    const [placesRes, addressesRes] = await Promise.allSettled([
      fetch(stedsnavnUrl, { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<{ navn?: StedsnavnItem[]; stedsnavn?: StedsnavnItem[] }>;
      }),
      fetch(adresserUrl, { signal: controller.signal }).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<{ adresser?: AdresseItem[] }>;
      }),
    ]);

    if (signal?.aborted) {
      return [];
    }

    const places =
      placesRes.status === 'fulfilled'
        ? mapStedsnavn(placesRes.value.navn ?? placesRes.value.stedsnavn ?? [], lang)
        : [];
    const addresses =
      addressesRes.status === 'fulfilled'
        ? mapAdresser(addressesRes.value.adresser ?? [])
        : [];

    return [...places, ...addresses];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
