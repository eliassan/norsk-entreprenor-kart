import type { Language } from '../types/contracts.ts';

export function getInitialLanguage(): Language {
  return 'no';
}

export function saveLanguage(_lang: Language): void {
  // Stub
}

export function formatAttribution(lang: Language, generatedAt: string): string {
  const datePart = generatedAt.slice(0, 10);
  if (lang === 'en') {
    return `© OpenStreetMap contributors · OpenFreeMap · Data: Brønnøysundregistrene (NLOD), Kartverket (CC BY 4.0), Source: DiBK (fetched ${datePart})`;
  }
  return `© OpenStreetMap-bidragsytere · OpenFreeMap · Data: Brønnøysundregistrene (NLOD), Kartverket (CC BY 4.0), Datakilde: DiBK (hentet ${datePart})`;
}
