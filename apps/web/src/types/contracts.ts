import type { ReactNode } from 'react';
import type { CategoryId, ContractorRecord, ContractorsDataset } from '@norsk-entreprenor-kart/shared';

export type Language = 'no' | 'en';
export type CompanySizeFilter = 'all' | 'solo' | 'small' | 'medium' | 'large';
export type MinTiltaksklasse = null | 1 | 2 | 3;
export type CategoryCounts = Record<CategoryId, number>;
export type ClusterSource = 'overview' | 'exact' | 'approx';
export type ClusterKind = 'exact' | 'approx' | 'mixed';

export interface MapViewport {
  lat: number;
  lng: number;
  z: number;
}

export interface UrlState {
  lat: number;
  lng: number;
  z: number;
  categories: CategoryId[];
  sgOnly: boolean;
  minTk: MinTiltaksklasse;
  size: CompanySizeFilter;
  mvaOnly: boolean;
  org: string | null;
}

export const DEFAULT_VIEWPORT: MapViewport = {
  lat: 63.5,
  lng: 10.75,
  z: 4.5,
};

export interface LocalSearchHit {
  index: number;
  orgnr: string;
  name: string;
  poststed: string;
  cat: CategoryId;
  lat: number;
  lon: number;
  isApproved: boolean;
}

export interface PlaceSearchResult {
  id: string;
  kind: 'place' | 'address';
  label: string;
  subtitle: string;
  lat: number;
  lon: number;
  zoom: number;
}

export interface BrregAddress {
  adresse?: string[];
  postnummer?: string;
  poststed?: string;
  kommune?: string;
  land?: string;
}

export interface BrregDetail {
  orgnr: string;
  navn: string;
  organisasjonsform?: { kode: string; beskrivelse: string };
  hjemmeside?: string;
  antallAnsatte?: number;
  registrertIMvaregisteret?: boolean;
  stiftelsesdato?: string;
  registreringsdatoEnhetsregisteret?: string;
  forretningsadresse?: BrregAddress;
  beliggenhetsadresse?: BrregAddress;
  postadresse?: BrregAddress;
  naeringskode1?: { kode: string; beskrivelse: string };
  naeringskode2?: { kode: string; beskrivelse: string };
  overordnetEnhet?: string;
  fetchedLive: boolean;
  error?: string;
}

export type WorkerRequest =
  | { type: 'INIT'; dataset: ContractorsDataset }
  | {
      type: 'SET_FILTER';
      categories: CategoryId[] | null;
      sgOnly: boolean;
      minTk?: MinTiltaksklasse;
      size?: CompanySizeFilter;
      mvaOnly?: boolean;
    }
  | {
      type: 'GET_CLUSTERS';
      requestId: number;
      bbox: [number, number, number, number];
      zoom: number;
    }
  | {
      type: 'GET_EXPANSION_ZOOM';
      requestId: number;
      clusterId: number;
      clusterSource?: ClusterSource;
    }
  | {
      type: 'GET_LEAVES';
      requestId: number;
      clusterId: number;
      limit?: number;
      clusterSource?: ClusterSource;
    }
  | { type: 'SEARCH'; requestId: number; query: string; limit?: number };

export interface ClusterFeatureProperties {
  cluster: true;
  cluster_id: number;
  point_count: number;
  point_count_abbreviated: string | number;
  clusterSource?: ClusterSource;
  clusterKind?: ClusterKind;
  isSameSpot?: boolean;
  approxCount?: number;
  enkCount?: number;
  poststed?: string;
}

export interface PointFeatureProperties {
  cluster: false;
  index: number;
  orgnr: string;
  name: string;
  cat: CategoryId;
  emp: number;
  isApproved: boolean;
  sgMaxClass: 0 | 1 | 2 | 3;
  labelPriority: number;
  isApproxCoords: boolean;
  isEnk: boolean;
  poststed: string;
}

export interface MapClusterFeature {
  type: 'Feature';
  id?: string | number;
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
  properties: ClusterFeatureProperties | PointFeatureProperties;
}

export type WorkerResponse =
  | {
      type: 'READY';
      totalCount: number;
      filteredCount: number;
      categoryCounts?: CategoryCounts;
    }
  | { type: 'FILTERED'; filteredCount: number; categoryCounts?: CategoryCounts }
  | { type: 'CLUSTERS'; requestId: number; features: MapClusterFeature[] }
  | { type: 'EXPANSION_ZOOM'; requestId: number; clusterId: number; zoom: number }
  | { type: 'LEAVES'; requestId: number; clusterId: number; leaves: ContractorRecord[] }
  | { type: 'SEARCH_RESULTS'; requestId: number; hits: LocalSearchHit[] };

export interface MapViewProps {
  worker: Worker | null;
  datasetReady: boolean;
  viewport: MapViewport;
  flyToTarget: { lat: number; lng: number; zoom: number; seq: number } | null;
  categories: CategoryId[];
  sgOnly: boolean;
  selectedOrgnr: string | null;
  lang: Language;
  onViewportChange: (vp: MapViewport) => void;
  onSelectContractor: (contractor: ContractorRecord) => void;
  onFilteredCountChange?: (count: number) => void;
}

export interface OverlapPopoverProps {
  contractors: ContractorRecord[];
  position: { x: number; y: number };
  lang: Language;
  totalCount?: number;
  onSelect: (contractor: ContractorRecord) => void;
  onClose: () => void;
}

export interface SearchFilterBarProps {
  lang: Language;
  categories: CategoryId[];
  sgOnly: boolean;
  filteredCount: number;
  totalCount: number;
  onToggleCategory: (cat: CategoryId) => void;
  onClearCategories: () => void;
  onToggleSgOnly: () => void;
  onLocalSearch: (query: string) => Promise<LocalSearchHit[]>;
  onSelectPlace: (place: PlaceSearchResult) => void;
  onSelectLocalHit: (hit: LocalSearchHit) => void;
  onLocateMe: (coords: { lat: number; lng: number }) => void;
  topRightSlot?: ReactNode;
  filterOpen?: boolean;
  activeFilterCount?: number;
  onToggleFilterDrawer?: () => void;
  minTk?: MinTiltaksklasse;
  size?: CompanySizeFilter;
  mvaOnly?: boolean;
  onChangeMinTk?: (tk: MinTiltaksklasse) => void;
  onChangeSize?: (size: CompanySizeFilter) => void;
  onToggleMvaOnly?: () => void;
  onResetAllFilters?: () => void;
}

export interface FilterDrawerProps {
  open: boolean;
  lang: Language;
  categories: CategoryId[];
  sgOnly: boolean;
  minTk: MinTiltaksklasse;
  size: CompanySizeFilter;
  mvaOnly: boolean;
  filteredCount: number;
  totalCount: number;
  categoryCounts: CategoryCounts | null;
  onToggleCategory: (cat: CategoryId) => void;
  onClearCategories: () => void;
  onToggleSgOnly: () => void;
  onChangeMinTk: (tk: MinTiltaksklasse) => void;
  onChangeSize: (size: CompanySizeFilter) => void;
  onToggleMvaOnly: () => void;
  onResetAll: () => void;
  onClose: () => void;
}

export interface CompanyDrawerProps {
  contractor: ContractorRecord | null;
  lang: Language;
  isShortlisted: boolean;
  onToggleShortlist: (orgnr: string) => void;
  onClose: () => void;
}

export interface ShortlistDrawerProps {
  open: boolean;
  lang: Language;
  contractors: ContractorRecord[];
  onSelect: (contractor: ContractorRecord) => void;
  onRemove: (orgnr: string) => void;
  onClearAll: () => void;
  onClose: () => void;
}
