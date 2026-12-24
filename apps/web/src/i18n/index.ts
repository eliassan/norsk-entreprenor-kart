import type { CompanySizeFilter, Language } from '../types/contracts.ts';

export const LANG_STORAGE_KEY = 'norsk-entreprenor-kart:lang';

export interface Messages {
  appTitle: string;
  search: {
    placeholder: string;
    inputLabel: string;
    clearSearch: string;
    nearMe: string;
    nearMeLoading: string;
    nearMeUnavailable: string;
    nearMeDenied: string;
    nearMeError: string;
    contractorsGroup: string;
    placesGroup: string;
    noResults: string;
    searching: string;
    placeLabel: string;
    addressLabel: string;
    allCategories: string;
    sgToggleLabel: string;
    sgToggleShort: string;
    countShowing: (filtered: number, total: number) => string;
    countLoading: string;
    approvedTag: string;
    categoryFilterLabel: string;
  };
  drawer: {
    close: string;
    companyDetailsTitle: string;
    sentralGodkjenning: string;
    tiltaksklasse: (cls: 1 | 2 | 3) => string;
    approvalAreas: string;
    approvalAreasNote: string | null;
    inheritedFromParent: (parentOrgnr: string) => string;
    addToShortlist: string;
    removeFromShortlist: string;
    address: string;
    approxCoordsBadge: string;
    approxCoordsHint: string;
    employees: string;
    employeesSolo: string;
    employeesCount: (count: number) => string;
    orgForm: string;
    mvaStatus: string;
    mvaRegistered: string;
    mvaNotRegistered: string;
    foundedYear: string;
    orgnr: string;
    parentOrgnr: string;
    branchLabel: string;
    copyOrgnr: string;
    copied: string;
    liveLoading: string;
    liveUnavailable: string;
    linksHeading: string;
    website: string;
    proff: string;
    brreg: string;
    dibk: string;
    naceLabel: string;
    shareCompany: string;
  };
  share: {
    shareView: string;
    shareViewAria: string;
    linkCopied: string;
  };
  footer: {
    directory: string;
    guides: string;
  };
  shortlist: {
    title: string;
    close: string;
    emptyTitle: string;
    emptyBody: string;
    clearAll: string;
    removeItem: (name: string) => string;
    selectItem: (name: string) => string;
    countBadge: (count: number) => string;
    approved: string;
  };
  filters: {
    buttonLabel: string;
    openLabel: string;
    closeLabel: string;
    title: string;
    categoriesHeading: string;
    allCategories: string;
    clearCategories: string;
    approvalHeading: string;
    sgOnlyLabel: string;
    goldRingHint: string;
    minTkLabel: string;
    tkAny: string;
    tkOption: (cls: 1 | 2 | 3) => string;
    sizeHeading: string;
    sizes: Record<CompanySizeFilter, string>;
    mvaHeading: string;
    mvaOnlyLabel: string;
    mvaPill: string;
    resetAll: string;
    showResults: (count: number) => string;
    removeFilter: (label: string) => string;
    legendHeading: string;
    legendExact: string;
    legendApprox: string;
    legendPostalHub: string;
  };
  map: {
    approvedBadge: (maxClass: 0 | 1 | 2 | 3) => string;
    enkBadge: string;
  };
}

export const MESSAGES: Record<Language, Messages> = {
  no: {
    appTitle: 'Norsk Entreprenørkart',
    search: {
      placeholder: 'Søk firma, org.nr, sted eller adresse…',
      inputLabel: 'Søk etter entreprenør, sted eller adresse',
      clearSearch: 'Tøm søk',
      nearMe: 'Nær meg',
      nearMeLoading: 'Finner posisjon…',
      nearMeUnavailable: 'Posisjonstjeneste er ikke tilgjengelig i nettleseren.',
      nearMeDenied: 'Tilgang til posisjon ble avslått.',
      nearMeError: 'Kunne ikke hente din posisjon.',
      contractorsGroup: 'Entreprenører',
      placesGroup: 'Steder & adresser',
      noResults: 'Ingen treff',
      searching: 'Søker…',
      placeLabel: 'Sted',
      addressLabel: 'Adresse',
      allCategories: 'Alle',
      sgToggleLabel: 'Kun med Sentral godkjenning',
      sgToggleShort: 'Sentral godkjenning',
      countShowing: (filtered, total) =>
        `${filtered.toLocaleString('nb-NO')} av ${total.toLocaleString('nb-NO')}`,
      countLoading: 'Laster…',
      approvedTag: 'SG',
      categoryFilterLabel: 'Bransjekategorier',
    },
    drawer: {
      close: 'Lukk firmadetaljer',
      companyDetailsTitle: 'Firmadetaljer',
      sentralGodkjenning: 'Sentral godkjenning',
      tiltaksklasse: (cls) => `Tiltaksklasse ${cls}`,
      approvalAreas: 'Godkjenningsområder',
      approvalAreasNote: null,
      inheritedFromParent: (parentOrgnr) => `Via hovedenhet ${parentOrgnr}`,
      addToShortlist: 'Lagre i huskeliste',
      removeFromShortlist: 'Fjern fra huskeliste',
      address: 'Adresse',
      approxCoordsBadge: 'Omtrentlig plassering',
      approxCoordsHint: 'Plassert etter postnummer eller midtpunkt på vei.',
      employees: 'Ansatte',
      employeesSolo: '0 / enkeltperson',
      employeesCount: (count) => `${count.toLocaleString('nb-NO')} ansatte`,
      orgForm: 'Org.form',
      mvaStatus: 'MVA-registeret',
      mvaRegistered: 'Registrert',
      mvaNotRegistered: 'Ikke registrert',
      foundedYear: 'Stiftet',
      orgnr: 'Org.nr',
      parentOrgnr: 'Hovedenhet',
      branchLabel: 'Underenhet / avdeling',
      copyOrgnr: 'Kopier org.nr',
      copied: 'Kopiert!',
      liveLoading: 'Henter oppdaterte opplysninger fra Brønnøysundregistrene…',
      liveUnavailable: 'Viser lagrede data (live oppslag mot Brreg utilgjengelig).',
      linksHeading: 'Lenker & oppslag',
      website: 'Nettside',
      proff: 'Proff.no',
      brreg: 'Brønnøysundregistrene',
      dibk: 'DiBK-registeret',
      naceLabel: 'NACE-kode',
      shareCompany: 'Del firmalenke',
    },
    share: {
      shareView: 'Del',
      shareViewAria: 'Kopier lenke til kartvisningen',
      linkCopied: 'Kopiert!',
    },
    footer: {
      directory: 'Fag & steder',
      guides: 'Guider',
    },
    shortlist: {
      title: 'Huskeliste',
      close: 'Lukk huskeliste',
      emptyTitle: 'Ingen lagrede entreprenører',
      emptyBody: 'Trykk på stjernen i et firmakort for å lagre entreprenører lokalt i nettleseren.',
      clearAll: 'Tøm alle',
      removeItem: (name) => `Fjern ${name} fra huskelisten`,
      selectItem: (name) => `Vis ${name} på kartet`,
      countBadge: (count) => `${count} lagret`,
      approved: 'Sentral godkjenning',
    },
    filters: {
      buttonLabel: 'Filter',
      openLabel: 'Åpne filterpanel',
      closeLabel: 'Lukk filterpanel',
      title: 'Filtre',
      categoriesHeading: 'Bransjekategorier',
      allCategories: 'Alle',
      clearCategories: 'Nullstill',
      approvalHeading: 'Sentral godkjenning (DiBK)',
      sgOnlyLabel: 'Kun med Sentral godkjenning',
      goldRingHint: 'Vises med gullring på kartet',
      minTkLabel: 'Minimum tiltaksklasse',
      tkAny: 'Alle',
      tkOption: (cls) => `tk ${cls}+`,
      sizeHeading: 'Bedriftsstørrelse',
      sizes: {
        all: 'Alle',
        solo: 'Solo (0–1)',
        small: '2–9 ans.',
        medium: '10–49 ans.',
        large: '50+ ans.',
      },
      mvaHeading: 'MVA-registeret',
      mvaOnlyLabel: 'Kun MVA-registrerte',
      mvaPill: 'MVA-registrert',
      resetAll: 'Nullstill filtre',
      showResults: (count) => `Vis ${count.toLocaleString('nb-NO')} entreprenører`,
      removeFilter: (label) => `Fjern filter ${label}`,
      legendHeading: 'Kartsymboler',
      legendExact: 'Eksakt gateadresse',
      legendApprox: 'Postnummerområde (ENK / omtrentlig)',
      legendPostalHub: 'Flere i samme postnummerområde',
    },
    map: {
      approvedBadge: (cls) => (cls > 0 ? `Sentral godkjenning · tk ${cls}` : 'Sentral godkjenning'),
      enkBadge: 'ENK',
    },
  },
  en: {
    appTitle: 'Norwegian Contractor Map',
    search: {
      placeholder: 'Search company, org.no, city or address…',
      inputLabel: 'Search for contractor, place or address',
      clearSearch: 'Clear search',
      nearMe: 'Near me',
      nearMeLoading: 'Locating…',
      nearMeUnavailable: 'Geolocation is not available in this browser.',
      nearMeDenied: 'Location access was denied.',
      nearMeError: 'Could not determine your location.',
      contractorsGroup: 'Contractors',
      placesGroup: 'Places & addresses',
      noResults: 'No results',
      searching: 'Searching…',
      placeLabel: 'Place',
      addressLabel: 'Address',
      allCategories: 'All',
      sgToggleLabel: 'Central approval only',
      sgToggleShort: 'Central approval',
      countShowing: (filtered, total) =>
        `${filtered.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`,
      countLoading: 'Loading…',
      approvedTag: 'Approved',
      categoryFilterLabel: 'Trade categories',
    },
    drawer: {
      close: 'Close company details',
      companyDetailsTitle: 'Company details',
      sentralGodkjenning: 'Central approval',
      tiltaksklasse: (cls) => `Approval class ${cls}`,
      approvalAreas: 'Approval areas',
      approvalAreasNote: 'Official Norwegian DiBK terms',
      inheritedFromParent: (parentOrgnr) => `Via parent entity ${parentOrgnr}`,
      addToShortlist: 'Save to shortlist',
      removeFromShortlist: 'Remove from shortlist',
      address: 'Address',
      approxCoordsBadge: 'Approximate pin',
      approxCoordsHint: 'Placed at street midpoint or postal code centroid.',
      employees: 'Employees',
      employeesSolo: '0 / sole proprietor',
      employeesCount: (count) => `${count.toLocaleString('en-US')} employees`,
      orgForm: 'Org. form',
      mvaStatus: 'VAT (MVA)',
      mvaRegistered: 'Registered',
      mvaNotRegistered: 'Not registered',
      foundedYear: 'Founded',
      orgnr: 'Org. no',
      parentOrgnr: 'Parent entity',
      branchLabel: 'Local branch',
      copyOrgnr: 'Copy org. no',
      copied: 'Copied!',
      liveLoading: 'Fetching live details from Brønnøysundregistrene…',
      liveUnavailable: 'Showing cached data (live Brreg lookup unavailable).',
      linksHeading: 'External links',
      website: 'Website',
      proff: 'Proff.no',
      brreg: 'Brønnøysundregistrene',
      dibk: 'DiBK Registry',
      naceLabel: 'NACE code',
      shareCompany: 'Share company link',
    },
    share: {
      shareView: 'Share',
      shareViewAria: 'Copy link to current map view',
      linkCopied: 'Copied!',
    },
    footer: {
      directory: 'Directory',
      guides: 'Guides',
    },
    shortlist: {
      title: 'Shortlist',
      close: 'Close shortlist',
      emptyTitle: 'No saved contractors',
      emptyBody: 'Click the star on any company card to save contractors locally in your browser.',
      clearAll: 'Clear all',
      removeItem: (name) => `Remove ${name} from shortlist`,
      selectItem: (name) => `Show ${name} on map`,
      countBadge: (count) => `${count} saved`,
      approved: 'Central approval',
    },
    filters: {
      buttonLabel: 'Filters',
      openLabel: 'Open filters panel',
      closeLabel: 'Close filters panel',
      title: 'Filters',
      categoriesHeading: 'Trade categories',
      allCategories: 'All',
      clearCategories: 'Clear',
      approvalHeading: 'Central approval (DiBK)',
      sgOnlyLabel: 'Central approval only',
      goldRingHint: 'Shown with a gold ring on the map',
      minTkLabel: 'Minimum approval class',
      tkAny: 'Any',
      tkOption: (cls) => `Class ${cls}+`,
      sizeHeading: 'Company size',
      sizes: {
        all: 'All',
        solo: 'Solo (0–1)',
        small: '2–9 emp.',
        medium: '10–49 emp.',
        large: '50+ emp.',
      },
      mvaHeading: 'VAT registration',
      mvaOnlyLabel: 'VAT-registered only',
      mvaPill: 'VAT registered',
      resetAll: 'Reset filters',
      showResults: (count) => `Show ${count.toLocaleString('en-US')} contractors`,
      removeFilter: (label) => `Remove filter ${label}`,
      legendHeading: 'Map symbols',
      legendExact: 'Exact street address',
      legendApprox: 'Postal area (sole proprietor / approx.)',
      legendPostalHub: 'Multiple in same postal area',
    },
    map: {
      approvedBadge: (cls) => (cls > 0 ? `Central approval · Class ${cls}` : 'Central approval'),
      enkBadge: 'Sole prop.',
    },
  },
};

export function getMessages(lang: Language): Messages {
  return MESSAGES[lang] ?? MESSAGES.no;
}

export function getInitialLanguage(): Language {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return 'no';
    }
    const stored = window.localStorage.getItem(LANG_STORAGE_KEY);
    return stored === 'en' ? 'en' : 'no';
  } catch {
    return 'no';
  }
}

export function saveLanguage(lang: Language): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors (private browsing / quota exceeded)
  }
}

function extractIsoDateParts(generatedAt: string): { year: string; month: string; day: string } | null {
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(generatedAt.trim());
  if (isoMatch) {
    return { year: isoMatch[1], month: isoMatch[2], day: isoMatch[3] };
  }
  const parsed = new Date(generatedAt);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return {
    year: String(parsed.getUTCFullYear()),
    month: String(parsed.getUTCMonth() + 1).padStart(2, '0'),
    day: String(parsed.getUTCDate()).padStart(2, '0'),
  };
}

export function formatAttributionDate(lang: Language, generatedAt: string): string {
  const parts = extractIsoDateParts(generatedAt);
  if (lang === 'en') {
    return parts ? `${parts.year}-${parts.month}-${parts.day}` : generatedAt;
  }
  return parts ? `${parts.day}.${parts.month}.${parts.year}` : generatedAt;
}

export function formatAttribution(lang: Language, generatedAt: string): string {
  const formatted = formatAttributionDate(lang, generatedAt);
  if (lang === 'en') {
    return `© OpenStreetMap contributors · OpenFreeMap · © OpenMapTiles · Data: Brønnøysundregistrene (NLOD 2.0), Kartverket (CC BY 4.0), Source: DiBK (fetched ${formatted}, CC BY 4.0)`;
  }
  return `© OpenStreetMap-bidragsytere · OpenFreeMap · © OpenMapTiles · Data: Brønnøysundregistrene (NLOD 2.0), Kartverket (CC BY 4.0), Datakilde: DiBK (hentet ${formatted}, CC BY 4.0)`;
}
