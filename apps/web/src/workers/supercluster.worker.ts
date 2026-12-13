import Supercluster from 'supercluster';
import {
  FLAG_MVA,
  FLAG_SENTRAL_GODKJENNING,
  getSgSummary,
  hasFlag,
  unpackContractor,
  type CategoryId,
  type ContractorRecord,
  type ContractorsDataset,
} from '@norsk-entreprenor-kart/shared';
import type {
  CategoryCounts,
  CompanySizeFilter,
  LocalSearchHit,
  MapClusterFeature,
  MinTiltaksklasse,
  PointFeatureProperties,
  WorkerRequest,
  WorkerResponse,
} from '../types/contracts.ts';

type InternalWorkerRequest =
  | WorkerRequest
  | { type: 'GET_CONTRACTORS'; requestId: number; indices: number[] };

type InternalWorkerResponse =
  | WorkerResponse
  | { type: 'CONTRACTORS'; requestId: number; contractors: ContractorRecord[] };

const CLUSTER_RADIUS = 50;
const CLUSTER_MAX_ZOOM = 17;
const DEFAULT_LEAVES_LIMIT = 50;
const DEFAULT_SEARCH_LIMIT = 8;

let dataset: ContractorsDataset | null = null;
let nameLower: string[] = [];
let activeCategories: Set<CategoryId> | null = null;
let activeSgOnly = false;
let activeMinTk: MinTiltaksklasse = null;
let activeSize: CompanySizeFilter = 'all';
let activeMvaOnly = false;
let clusterIndex: Supercluster<PointFeatureProperties, Record<string, never>> | null = null;

function createEmptyCategoryCounts(): CategoryCounts {
  return {
    0: 0,
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
    6: 0,
    7: 0,
    8: 0,
  };
}

function matchesSize(emp: number, size: CompanySizeFilter): boolean {
  switch (size) {
    case 'solo':
      return emp <= 1;
    case 'small':
      return emp >= 2 && emp <= 9;
    case 'medium':
      return emp >= 10 && emp <= 49;
    case 'large':
      return emp >= 50;
    default:
      return true;
  }
}

function buildClusterIndex(): { filteredCount: number; categoryCounts: CategoryCounts } {
  const categoryCounts = createEmptyCategoryCounts();
  if (!dataset) {
    clusterIndex = null;
    return { filteredCount: 0, categoryCounts };
  }

  const features: Array<Supercluster.PointFeature<PointFeatureProperties>> = [];
  const { count, latE5, lonE5, orgnr, name, cat, flags, emp } = dataset;
  const requireSg = activeSgOnly || activeMinTk !== null;

  for (let i = 0; i < count; i++) {
    const rowCat = cat[i];
    const rowFlags = flags[i] ?? 0;
    const isApproved = hasFlag(rowFlags, FLAG_SENTRAL_GODKJENNING);
    if (requireSg && !isApproved) {
      continue;
    }

    const sgMaxClass: 0 | 1 | 2 | 3 = isApproved
      ? (getSgSummary(dataset, i)?.maxClass ?? 0)
      : 0;
    if (activeMinTk !== null && sgMaxClass < activeMinTk) {
      continue;
    }

    if (activeMvaOnly && !hasFlag(rowFlags, FLAG_MVA)) {
      continue;
    }

    const rowEmp = emp[i] ?? 0;
    if (!matchesSize(rowEmp, activeSize)) {
      continue;
    }

    categoryCounts[rowCat] = (categoryCounts[rowCat] ?? 0) + 1;

    if (activeCategories && !activeCategories.has(rowCat)) {
      continue;
    }

    const labelPriority = -(
      (isApproved ? 100_000 : 0) + Math.min(rowEmp, 99_999)
    );

    features.push({
      type: 'Feature',
      id: i,
      geometry: {
        type: 'Point',
        coordinates: [lonE5[i] / 1e5, latE5[i] / 1e5],
      },
      properties: {
        cluster: false,
        index: i,
        orgnr: orgnr[i],
        name: name[i] ?? '',
        cat: rowCat,
        emp: rowEmp,
        isApproved,
        sgMaxClass,
        labelPriority,
      },
    });
  }

  const nextIndex = new Supercluster<PointFeatureProperties, Record<string, never>>({
    radius: CLUSTER_RADIUS,
    maxZoom: CLUSTER_MAX_ZOOM,
  });
  nextIndex.load(features);
  clusterIndex = nextIndex;
  return { filteredCount: features.length, categoryCounts };
}

function searchDataset(rawQuery: string, limit: number): LocalSearchHit[] {
  if (!dataset) return [];

  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  const qLower = trimmed.toLowerCase();
  const qDigits = trimmed.replace(/\s+/g, '');
  const isDigitQuery = /^\d+$/.test(qDigits);

  interface ScoredHit {
    score: number;
    emp: number;
    index: number;
  }

  const matches: ScoredHit[] = [];
  const { count, orgnr, name, latE5, lonE5, cat, flags, emp, poststeder, poststedIdx } = dataset;

  for (let i = 0; i < count; i++) {
    let score = 0;

    if (isDigitQuery) {
      const rowOrgnr = orgnr[i];
      if (rowOrgnr === qDigits) {
        score = 100;
      } else if (rowOrgnr.startsWith(qDigits)) {
        score = 80;
      }
    }

    if (score === 0) {
      const lower = nameLower[i];
      if (lower.startsWith(qLower)) {
        score = 70;
      } else {
        const pos = lower.indexOf(qLower);
        if (pos !== -1) {
          score = pos > 0 && lower[pos - 1] === ' ' ? 55 : 40;
        }
      }
    }

    if (score > 0) {
      const isApproved = hasFlag(flags[i] ?? 0, FLAG_SENTRAL_GODKJENNING);
      if (isApproved) score += 5;
      matches.push({ score, emp: emp[i] ?? 0, index: i });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.emp !== a.emp) return b.emp - a.emp;
    return name[a.index].localeCompare(name[b.index], 'nb');
  });

  const hits: LocalSearchHit[] = [];
  const capped = Math.min(limit, matches.length);
  for (let k = 0; k < capped; k++) {
    const i = matches[k].index;
    hits.push({
      index: i,
      orgnr: orgnr[i],
      name: name[i],
      poststed: poststeder[poststedIdx[i] ?? 0] ?? '',
      cat: cat[i],
      lat: latE5[i] / 1e5,
      lon: lonE5[i] / 1e5,
      isApproved: hasFlag(flags[i] ?? 0, FLAG_SENTRAL_GODKJENNING),
    });
  }

  return hits;
}

function post(msg: InternalWorkerResponse): void {
  self.postMessage(msg);
}

self.onmessage = (event: MessageEvent<InternalWorkerRequest>) => {
  const msg = event.data;

  switch (msg.type) {
    case 'INIT': {
      dataset = msg.dataset;
      nameLower = msg.dataset.name.map((n) => n.toLowerCase());
      activeCategories = null;
      activeSgOnly = false;
      activeMinTk = null;
      activeSize = 'all';
      activeMvaOnly = false;
      const { filteredCount, categoryCounts } = buildClusterIndex();
      post({
        type: 'READY',
        totalCount: dataset.count,
        filteredCount,
        categoryCounts,
      });
      break;
    }

    case 'SET_FILTER': {
      activeCategories =
        msg.categories && msg.categories.length > 0 ? new Set(msg.categories) : null;
      activeSgOnly = msg.sgOnly;
      activeMinTk = msg.minTk ?? null;
      activeSize = msg.size ?? 'all';
      activeMvaOnly = Boolean(msg.mvaOnly);
      const { filteredCount, categoryCounts } = buildClusterIndex();
      post({
        type: 'FILTERED',
        filteredCount,
        categoryCounts,
      });
      break;
    }

    case 'GET_CLUSTERS': {
      if (!clusterIndex) {
        post({ type: 'CLUSTERS', requestId: msg.requestId, features: [] });
        break;
      }
      const raw = clusterIndex.getClusters(msg.bbox, Math.floor(msg.zoom));
      post({
        type: 'CLUSTERS',
        requestId: msg.requestId,
        features: raw as MapClusterFeature[],
      });
      break;
    }

    case 'GET_EXPANSION_ZOOM': {
      let zoom = CLUSTER_MAX_ZOOM + 1;
      if (clusterIndex) {
        try {
          zoom = clusterIndex.getClusterExpansionZoom(msg.clusterId);
        } catch {
          zoom = CLUSTER_MAX_ZOOM + 1;
        }
      }
      post({
        type: 'EXPANSION_ZOOM',
        requestId: msg.requestId,
        clusterId: msg.clusterId,
        zoom,
      });
      break;
    }

    case 'GET_LEAVES': {
      if (!clusterIndex || !dataset) {
        post({ type: 'LEAVES', requestId: msg.requestId, clusterId: msg.clusterId, leaves: [] });
        break;
      }
      let leaves: ContractorRecord[] = [];
      try {
        const rawLeaves = clusterIndex.getLeaves(
          msg.clusterId,
          msg.limit ?? DEFAULT_LEAVES_LIMIT,
          0
        );
        leaves = rawLeaves.map((leaf) => unpackContractor(dataset!, leaf.properties.index));
      } catch {
        leaves = [];
      }
      post({
        type: 'LEAVES',
        requestId: msg.requestId,
        clusterId: msg.clusterId,
        leaves,
      });
      break;
    }

    case 'GET_CONTRACTORS': {
      if (!dataset) {
        post({ type: 'CONTRACTORS', requestId: msg.requestId, contractors: [] });
        break;
      }
      const contractors: ContractorRecord[] = [];
      for (const idx of msg.indices) {
        if (Number.isInteger(idx) && idx >= 0 && idx < dataset.count) {
          contractors.push(unpackContractor(dataset, idx));
        }
      }
      post({
        type: 'CONTRACTORS',
        requestId: msg.requestId,
        contractors,
      });
      break;
    }

    case 'SEARCH': {
      const hits = searchDataset(msg.query, msg.limit ?? DEFAULT_SEARCH_LIMIT);
      post({
        type: 'SEARCH_RESULTS',
        requestId: msg.requestId,
        hits,
      });
      break;
    }
  }
};
