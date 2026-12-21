import Supercluster from 'supercluster';
import {
  FLAG_APPROX_COORDS,
  FLAG_IS_ENK,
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
  ClusterKind,
  ClusterSource,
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

const SPLIT_ZOOM = 11;
const OVERVIEW_CLUSTER_RADIUS = 42;
const OVERVIEW_MAX_ZOOM = 10;
const EXACT_CLUSTER_RADIUS = 36;
const EXACT_MAX_ZOOM = 14;
const APPROX_CLUSTER_RADIUS = 36;
const APPROX_MAX_ZOOM = 20;
const DEFAULT_LEAVES_LIMIT = 100;
const DEFAULT_SEARCH_LIMIT = 8;
const SAME_SPOT_EPSILON = 5e-5;

const SOURCE_ID_OFFSETS: Record<ClusterSource, number> = {
  exact: 100_000_000,
  approx: 200_000_000,
  overview: 300_000_000,
};

interface WorkerPointProps extends PointFeatureProperties {
  lat: number;
  lon: number;
}

interface ClusterAccumProps {
  approxCount: number;
  enkCount: number;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
  poststed: string;
  mixedPoststed: boolean;
}

let dataset: ContractorsDataset | null = null;
let nameLower: string[] = [];
let activeCategories: Set<CategoryId> | null = null;
let activeSgOnly = false;
let activeMinTk: MinTiltaksklasse = null;
let activeSize: CompanySizeFilter = 'all';
let activeMvaOnly = false;
let overviewIndex: Supercluster<WorkerPointProps, ClusterAccumProps> | null = null;
let exactIndex: Supercluster<WorkerPointProps, ClusterAccumProps> | null = null;
let approxIndex: Supercluster<WorkerPointProps, ClusterAccumProps> | null = null;

function mapPointToCluster(props: WorkerPointProps): ClusterAccumProps {
  return {
    approxCount: props.isApproxCoords ? 1 : 0,
    enkCount: props.isEnk ? 1 : 0,
    minLat: props.lat,
    maxLat: props.lat,
    minLon: props.lon,
    maxLon: props.lon,
    poststed: props.poststed,
    mixedPoststed: false,
  };
}

function reduceClusterProps(acc: ClusterAccumProps, props: ClusterAccumProps): void {
  acc.approxCount += props.approxCount;
  acc.enkCount += props.enkCount;
  if (props.minLat < acc.minLat) acc.minLat = props.minLat;
  if (props.maxLat > acc.maxLat) acc.maxLat = props.maxLat;
  if (props.minLon < acc.minLon) acc.minLon = props.minLon;
  if (props.maxLon > acc.maxLon) acc.maxLon = props.maxLon;

  if (acc.mixedPoststed || props.mixedPoststed) {
    acc.mixedPoststed = true;
    acc.poststed = '';
  } else if (acc.poststed && props.poststed && acc.poststed !== props.poststed) {
    acc.mixedPoststed = true;
    acc.poststed = '';
  } else if (!acc.poststed && props.poststed) {
    acc.poststed = props.poststed;
  }
}

function createClusterIndex(
  radius: number,
  maxZoom: number,
  features: Array<Supercluster.PointFeature<WorkerPointProps>>
): Supercluster<WorkerPointProps, ClusterAccumProps> {
  const index = new Supercluster<WorkerPointProps, ClusterAccumProps>({
    radius,
    maxZoom,
    map: mapPointToCluster,
    reduce: reduceClusterProps,
  });
  index.load(features);
  return index;
}

function getIndexForSource(
  source: ClusterSource = 'overview'
): Supercluster<WorkerPointProps, ClusterAccumProps> | null {
  if (source === 'exact') return exactIndex;
  if (source === 'approx') return approxIndex;
  return overviewIndex;
}

function getFallbackExpansionZoom(source: ClusterSource = 'overview'): number {
  if (source === 'exact') return EXACT_MAX_ZOOM + 1;
  if (source === 'approx') return APPROX_MAX_ZOOM + 1;
  return OVERVIEW_MAX_ZOOM + 1;
}

function formatClusterResults(
  raw: Array<
    | Supercluster.ClusterFeature<ClusterAccumProps>
    | Supercluster.PointFeature<WorkerPointProps>
  >,
  source: ClusterSource
): MapClusterFeature[] {
  const idOffset = SOURCE_ID_OFFSETS[source];
  const out: MapClusterFeature[] = [];

  for (const feature of raw) {
    const props = feature.properties;
    if ('cluster' in props && props.cluster) {
      const p = props as Supercluster.ClusterProperties & ClusterAccumProps;
      const isSameSpot =
        Math.abs(p.maxLat - p.minLat) < SAME_SPOT_EPSILON &&
        Math.abs(p.maxLon - p.minLon) < SAME_SPOT_EPSILON;
      const clusterKind: ClusterKind =
        source === 'approx' || p.approxCount === p.point_count
          ? 'approx'
          : source === 'exact' || p.approxCount === 0
            ? 'exact'
            : 'mixed';

      out.push({
        type: 'Feature',
        id: Number(feature.id ?? p.cluster_id) + idOffset,
        geometry: {
          type: 'Point',
          coordinates: [
            feature.geometry.coordinates[0],
            feature.geometry.coordinates[1],
          ],
        },
        properties: {
          cluster: true,
          cluster_id: p.cluster_id,
          point_count: p.point_count,
          point_count_abbreviated: p.point_count_abbreviated,
          clusterSource: source,
          clusterKind,
          isSameSpot,
          approxCount: p.approxCount,
          enkCount: p.enkCount,
          poststed: p.mixedPoststed ? '' : p.poststed,
        },
      });
    } else {
      const p = props as WorkerPointProps;
      out.push({
        type: 'Feature',
        id: feature.id,
        geometry: {
          type: 'Point',
          coordinates: [
            feature.geometry.coordinates[0],
            feature.geometry.coordinates[1],
          ],
        },
        properties: {
          cluster: false,
          index: p.index,
          orgnr: p.orgnr,
          name: p.name,
          cat: p.cat,
          emp: p.emp,
          isApproved: p.isApproved,
          sgMaxClass: p.sgMaxClass,
          labelPriority: p.labelPriority,
          isApproxCoords: p.isApproxCoords,
          isEnk: p.isEnk,
          poststed: p.poststed,
        },
      });
    }
  }

  return out;
}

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
    overviewIndex = null;
    exactIndex = null;
    approxIndex = null;
    return { filteredCount: 0, categoryCounts };
  }

  const allFeatures: Array<Supercluster.PointFeature<WorkerPointProps>> = [];
  const exactFeatures: Array<Supercluster.PointFeature<WorkerPointProps>> = [];
  const approxFeatures: Array<Supercluster.PointFeature<WorkerPointProps>> = [];
  const { count, latE5, lonE5, orgnr, name, cat, flags, emp, poststeder, poststedIdx } = dataset;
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

    const isApproxCoords = hasFlag(rowFlags, FLAG_APPROX_COORDS);
    const isEnk = hasFlag(rowFlags, FLAG_IS_ENK);
    const poststed = poststeder[poststedIdx[i] ?? 0] ?? '';
    const lat = latE5[i] / 1e5;
    const lon = lonE5[i] / 1e5;

    const labelPriority = -(
      (isApproved ? 100_000 : 0) + Math.min(rowEmp, 99_999)
    );

    const feature: Supercluster.PointFeature<WorkerPointProps> = {
      type: 'Feature',
      id: i,
      geometry: {
        type: 'Point',
        coordinates: [lon, lat],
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
        isApproxCoords,
        isEnk,
        poststed,
        lat,
        lon,
      },
    };

    allFeatures.push(feature);
    if (isApproxCoords) {
      approxFeatures.push(feature);
    } else {
      exactFeatures.push(feature);
    }
  }

  overviewIndex = createClusterIndex(OVERVIEW_CLUSTER_RADIUS, OVERVIEW_MAX_ZOOM, allFeatures);
  exactIndex = createClusterIndex(EXACT_CLUSTER_RADIUS, EXACT_MAX_ZOOM, exactFeatures);
  approxIndex = createClusterIndex(APPROX_CLUSTER_RADIUS, APPROX_MAX_ZOOM, approxFeatures);
  return { filteredCount: allFeatures.length, categoryCounts };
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
      const z = Math.floor(msg.zoom);
      if (z < SPLIT_ZOOM) {
        if (!overviewIndex) {
          post({ type: 'CLUSTERS', requestId: msg.requestId, features: [] });
          break;
        }
        const raw = overviewIndex.getClusters(msg.bbox, z);
        post({
          type: 'CLUSTERS',
          requestId: msg.requestId,
          features: formatClusterResults(raw, 'overview'),
        });
        break;
      }

      const approxRaw = approxIndex ? approxIndex.getClusters(msg.bbox, z) : [];
      const exactRaw = exactIndex ? exactIndex.getClusters(msg.bbox, z) : [];
      post({
        type: 'CLUSTERS',
        requestId: msg.requestId,
        features: [
          ...formatClusterResults(approxRaw, 'approx'),
          ...formatClusterResults(exactRaw, 'exact'),
        ],
      });
      break;
    }

    case 'GET_EXPANSION_ZOOM': {
      const source: ClusterSource = msg.clusterSource ?? 'overview';
      const targetIndex = getIndexForSource(source);
      let zoom = getFallbackExpansionZoom(source);
      if (targetIndex) {
        try {
          zoom = targetIndex.getClusterExpansionZoom(msg.clusterId);
        } catch {
          zoom = getFallbackExpansionZoom(source);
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
      const source: ClusterSource = msg.clusterSource ?? 'overview';
      const targetIndex = getIndexForSource(source);
      if (!targetIndex || !dataset) {
        post({ type: 'LEAVES', requestId: msg.requestId, clusterId: msg.clusterId, leaves: [] });
        break;
      }
      let leaves: ContractorRecord[] = [];
      try {
        const rawLeaves = targetIndex.getLeaves(
          msg.clusterId,
          msg.limit ?? DEFAULT_LEAVES_LIMIT,
          0
        );
        leaves = rawLeaves
          .map((leaf) => unpackContractor(dataset!, leaf.properties.index))
          .sort((a, b) => {
            if (a.isApproved !== b.isApproved) return a.isApproved ? -1 : 1;
            if (b.emp !== a.emp) return b.emp - a.emp;
            return a.name.localeCompare(b.name, 'nb');
          });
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
