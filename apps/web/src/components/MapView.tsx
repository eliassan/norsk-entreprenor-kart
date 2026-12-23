import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl, {
  type ExpressionSpecification,
  type FilterSpecification,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type MapMouseEvent,
} from 'maplibre-gl';
import {
  CATEGORY_BY_ID,
  type CategoryId,
  type ContractorRecord,
} from '@norsk-entreprenor-kart/shared';
import type {
  ClusterSource,
  MapViewProps,
  MapViewport,
  WorkerResponse,
} from '../types/contracts.ts';
import { getMessages } from '../i18n/index.ts';
import { CategoryBadge, registerCategoryPinSprites } from './CategoryIcon.tsx';
import {
  countStackedNeighbors,
  pickPointHits,
  resolveClusterExpansion,
  type PointHitCandidate,
} from './mapHitTest.ts';
import { OverlapPopover } from './OverlapPopover.tsx';

const OPENFREEMAP_LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const SOURCE_ID = 'contractors';
const CLUSTERS_LAYER_ID = 'clusters';
const CLUSTER_COUNT_LAYER_ID = 'cluster-count';
const APPROX_CLUSTERS_LAYER_ID = 'approx-clusters';
const UNCLUSTERED_APPROX_LAYER_ID = 'unclustered-approx-point';
const UNCLUSTERED_LAYER_ID = 'unclustered-point';
const UNCLUSTERED_LABEL_LAYER_ID = 'unclustered-point-label';
const SELECTED_RING_LAYER_ID = 'selected-point-ring';

const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

type InternalWorkerResponse =
  | WorkerResponse
  | { type: 'CONTRACTORS'; requestId: number; contractors: ContractorRecord[] };

interface OverlapState {
  contractors: ContractorRecord[];
  position: { x: number; y: number };
  totalCount?: number;
}

interface HoverState {
  orgnr: string;
  name: string;
  cat: CategoryId;
  emp: number;
  isApproved: boolean;
  sgMaxClass: 0 | 1 | 2 | 3;
  isApproxCoords: boolean;
  isEnk: boolean;
  poststed: string;
  extraCount: number;
  x: number;
  y: number;
}

function buildSelectedFilter(selectedOrgnr: string | null): FilterSpecification {
  return [
    'all',
    ['!', ['has', 'point_count']],
    ['==', ['get', 'orgnr'], selectedOrgnr ?? ''],
  ];
}

function buildSelectedIconSize(selectedOrgnr: string | null): ExpressionSpecification {
  const target = selectedOrgnr ?? '';
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    8,
    ['case', ['==', ['get', 'orgnr'], target], 1.1, 0.84],
    11,
    ['case', ['==', ['get', 'orgnr'], target], 1.18, 0.94],
    14,
    ['case', ['==', ['get', 'orgnr'], target], 1.3, 1.08],
    17,
    ['case', ['==', ['get', 'orgnr'], target], 1.42, 1.2],
  ];
}

function parseClusterSource(raw: unknown): ClusterSource {
  if (raw === 'exact' || raw === 'approx' || raw === 'overview') {
    return raw;
  }
  return 'overview';
}

function extractPointCandidates(features: readonly MapGeoJSONFeature[]): PointHitCandidate[] {
  const candidates: PointHitCandidate[] = [];
  for (const hit of features) {
    if (hit.geometry?.type !== 'Point') continue;
    const props = hit.properties;
    if (!props) continue;
    const orgnr = String(props.orgnr ?? '');
    const index = Number(props.index);
    if (!orgnr || !Number.isInteger(index)) continue;
    const coords = hit.geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    candidates.push({
      orgnr,
      index,
      coords: [coords[0], coords[1]],
      isApproxCoords: props.isApproxCoords === true || props.isApproxCoords === 'true',
    });
  }
  return candidates;
}

function findPlaceLabelBeforeId(map: maplibregl.Map): string | undefined {
  const layers = map.getStyle()?.layers;
  if (!layers) return undefined;

  const placeSymbol = layers.find(
    (layer) =>
      layer.type === 'symbol' &&
      'source-layer' in layer &&
      layer['source-layer'] === 'place'
  );
  if (placeSymbol) return placeSymbol.id;

  const labelFallback = layers.find(
    (layer) =>
      layer.type === 'symbol' &&
      (layer.id.startsWith('label_') ||
        Boolean(layer.layout && 'text-field' in layer.layout))
  );
  return labelFallback?.id;
}

function roundViewport(vp: MapViewport): MapViewport {
  return {
    lat: Number(vp.lat.toFixed(5)),
    lng: Number(vp.lng.toFixed(5)),
    z: Number(vp.z.toFixed(2)),
  };
}

function viewportsMatch(a: MapViewport, b: MapViewport): boolean {
  return (
    Math.abs(a.lat - b.lat) < 1e-4 &&
    Math.abs(a.lng - b.lng) < 1e-4 &&
    Math.abs(a.z - b.z) < 0.02
  );
}

export function MapView({
  worker,
  datasetReady,
  viewport,
  flyToTarget,
  selectedOrgnr,
  lang,
  onViewportChange,
  onSelectContractor,
  onFilteredCountChange,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapLoadedRef = useRef(false);

  const workerRef = useRef(worker);
  workerRef.current = worker;

  const datasetReadyRef = useRef(datasetReady);
  datasetReadyRef.current = datasetReady;

  const selectedOrgnrRef = useRef(selectedOrgnr);
  selectedOrgnrRef.current = selectedOrgnr;

  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;

  const onSelectContractorRef = useRef(onSelectContractor);
  onSelectContractorRef.current = onSelectContractor;

  const onFilteredCountChangeRef = useRef(onFilteredCountChange);
  onFilteredCountChangeRef.current = onFilteredCountChange;

  const lastEmittedViewportRef = useRef<MapViewport>(roundViewport(viewport));

  const nextRequestIdRef = useRef(1_000_000);
  const latestClusterReqRef = useRef(0);
  const pendingExpansionRef = useRef(
    new Map<
      number,
      {
        coords: [number, number];
        point: { x: number; y: number };
        currentZoom: number;
        clusterSource: ClusterSource;
        totalCount?: number;
      }
    >()
  );
  const pendingLeavesRef = useRef(
    new Map<number, { point: { x: number; y: number }; totalCount?: number }>()
  );
  const pendingContractorsRef = useRef(
    new Map<number, { point: { x: number; y: number } }>()
  );

  const [overlapState, setOverlapState] = useState<OverlapState | null>(null);
  const overlapOpenRef = useRef(false);
  overlapOpenRef.current = overlapState !== null;

  const [hoverState, setHoverState] = useState<HoverState | null>(null);

  const nextRequestId = useCallback(() => {
    nextRequestIdRef.current += 1;
    return nextRequestIdRef.current;
  }, []);

  const requestClusters = useCallback(() => {
    const map = mapRef.current;
    const currentWorker = workerRef.current;
    if (!map || !mapLoadedRef.current || !currentWorker || !datasetReadyRef.current) {
      return;
    }

    const bounds = map.getBounds();
    const west = bounds.getWest();
    const south = bounds.getSouth();
    const east = bounds.getEast();
    const north = bounds.getNorth();
    const lngPad = (east - west) * 0.05;
    const latPad = (north - south) * 0.05;

    const bbox: [number, number, number, number] = [
      Math.max(-180, west - lngPad),
      Math.max(-85, south - latPad),
      Math.min(180, east + lngPad),
      Math.min(85, north + latPad),
    ];

    const requestId = nextRequestId();
    latestClusterReqRef.current = requestId;

    currentWorker.postMessage({
      type: 'GET_CLUSTERS',
      requestId,
      bbox,
      zoom: map.getZoom(),
    });
  }, [nextRequestId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = new maplibregl.Map({
      container,
      style: OPENFREEMAP_LIBERTY_STYLE,
      center: [viewport.lng, viewport.lat],
      zoom: viewport.z,
      attributionControl: false,
    });

    mapRef.current = map;
    mapLoadedRef.current = false;
    let unmounted = false;

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');

    const handleLoad = async () => {
      try {
        await registerCategoryPinSprites(map);
      } catch {
        // Ignore sprite registration failure if unmounted mid-load
      }
      if (unmounted) return;

      mapLoadedRef.current = true;
      const beforeId = findPlaceLabelBeforeId(map);

      if (!map.getSource(SOURCE_ID)) {
        map.addSource(SOURCE_ID, {
          type: 'geojson',
          data: EMPTY_FEATURE_COLLECTION,
        });
      }

      if (!map.getLayer(APPROX_CLUSTERS_LAYER_ID)) {
        map.addLayer(
          {
            id: APPROX_CLUSTERS_LAYER_ID,
            type: 'symbol',
            source: SOURCE_ID,
            filter: [
              'all',
              ['has', 'point_count'],
              ['==', ['get', 'clusterKind'], 'approx'],
            ],
            layout: {
              'icon-image': 'approx-hub',
              'icon-size': [
                'step',
                ['get', 'point_count'],
                1.0,
                10,
                1.18,
                100,
                1.34,
                1000,
                1.52,
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'text-field': ['get', 'point_count_abbreviated'],
              'text-font': ['Noto Sans Bold'],
              'text-size': 12,
              'text-allow-overlap': true,
              'text-ignore-placement': true,
            },
            paint: {
              'text-color': '#ffffff',
              'text-halo-color': 'rgba(15, 23, 42, 0.45)',
              'text-halo-width': 1,
            },
          },
          beforeId
        );
      }

      if (!map.getLayer(CLUSTERS_LAYER_ID)) {
        map.addLayer(
          {
            id: CLUSTERS_LAYER_ID,
            type: 'circle',
            source: SOURCE_ID,
            filter: [
              'all',
              ['has', 'point_count'],
              ['!=', ['get', 'clusterKind'], 'approx'],
            ],
            paint: {
              'circle-color': [
                'step',
                ['get', 'point_count'],
                '#3b82f6',
                25,
                '#2563eb',
                100,
                '#1d4ed8',
                500,
                '#1e3a8a',
              ],
              'circle-radius': [
                'step',
                ['get', 'point_count'],
                15,
                10,
                19,
                100,
                23,
                1000,
                28,
              ],
              'circle-opacity': 0.82,
              'circle-stroke-width': 2.2,
              'circle-stroke-color': '#ffffff',
              'circle-stroke-opacity': 0.95,
            },
          },
          beforeId
        );
      }

      if (!map.getLayer(CLUSTER_COUNT_LAYER_ID)) {
        map.addLayer(
          {
            id: CLUSTER_COUNT_LAYER_ID,
            type: 'symbol',
            source: SOURCE_ID,
            filter: [
              'all',
              ['has', 'point_count'],
              ['!=', ['get', 'clusterKind'], 'approx'],
            ],
            layout: {
              'text-field': ['get', 'point_count_abbreviated'],
              'text-font': ['Noto Sans Bold'],
              'text-size': 12,
              'text-allow-overlap': true,
            },
            paint: {
              'text-color': '#ffffff',
              'text-halo-color': 'rgba(15, 23, 42, 0.55)',
              'text-halo-width': 1,
            },
          },
          beforeId
        );
      }

      if (!map.getLayer(SELECTED_RING_LAYER_ID)) {
        map.addLayer(
          {
            id: SELECTED_RING_LAYER_ID,
            type: 'circle',
            source: SOURCE_ID,
            filter: buildSelectedFilter(selectedOrgnrRef.current),
            paint: {
              'circle-radius': [
                'case',
                ['boolean', ['get', 'isApproxCoords'], false],
                22,
                11,
              ],
              'circle-color': 'rgba(37, 99, 235, 0.22)',
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#0f172a',
            },
          },
          beforeId
        );
      }

      if (!map.getLayer(UNCLUSTERED_APPROX_LAYER_ID)) {
        map.addLayer(
          {
            id: UNCLUSTERED_APPROX_LAYER_ID,
            type: 'symbol',
            source: SOURCE_ID,
            filter: [
              'all',
              ['!', ['has', 'point_count']],
              ['boolean', ['get', 'isApproxCoords'], false],
            ],
            layout: {
              'icon-image': [
                'concat',
                [
                  'case',
                  ['boolean', ['get', 'isApproved'], false],
                  'pin-approx-sg-',
                  'pin-approx-',
                ],
                ['to-string', ['get', 'cat']],
              ],
              'icon-anchor': 'center',
              'icon-size': buildSelectedIconSize(selectedOrgnrRef.current),
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'symbol-sort-key': ['get', 'labelPriority'],
            },
          },
          beforeId
        );
      }

      if (!map.getLayer(UNCLUSTERED_LAYER_ID)) {
        map.addLayer(
          {
            id: UNCLUSTERED_LAYER_ID,
            type: 'symbol',
            source: SOURCE_ID,
            filter: [
              'all',
              ['!', ['has', 'point_count']],
              ['!', ['boolean', ['get', 'isApproxCoords'], false]],
            ],
            layout: {
              'icon-image': [
                'concat',
                ['case', ['boolean', ['get', 'isApproved'], false], 'pin-sg-', 'pin-'],
                ['to-string', ['get', 'cat']],
              ],
              'icon-anchor': 'bottom',
              'icon-size': buildSelectedIconSize(selectedOrgnrRef.current),
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'symbol-sort-key': ['get', 'labelPriority'],
            },
          },
          beforeId
        );
      }

      if (!map.getLayer(UNCLUSTERED_LABEL_LAYER_ID)) {
        map.addLayer(
          {
            id: UNCLUSTERED_LABEL_LAYER_ID,
            type: 'symbol',
            source: SOURCE_ID,
            minzoom: 12,
            filter: ['!', ['has', 'point_count']],
            layout: {
              'text-field': ['get', 'name'],
              'text-font': ['Noto Sans Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10.5, 16, 12],
              'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
              'text-radial-offset': 1.45,
              'text-max-width': 11,
              'text-allow-overlap': false,
              'text-ignore-placement': false,
              'symbol-sort-key': ['get', 'labelPriority'],
            },
            paint: {
              'text-color': '#1e293b',
              'text-halo-color': 'rgba(255, 255, 255, 0.92)',
              'text-halo-width': 1.5,
              'text-halo-blur': 0.5,
            },
          },
          beforeId
        );
      }

      requestClusters();
    };

    const handleMoveStart = () => {
      setOverlapState(null);
      setHoverState(null);
    };

    const handleMoveEnd = () => {
      const center = map.getCenter();
      const nextVp = roundViewport({
        lat: center.lat,
        lng: center.lng,
        z: map.getZoom(),
      });
      if (!viewportsMatch(nextVp, lastEmittedViewportRef.current)) {
        lastEmittedViewportRef.current = nextVp;
        onViewportChangeRef.current(nextVp);
      }
      requestClusters();
    };

    const setPointer = () => {
      map.getCanvas().style.cursor = 'pointer';
    };

    const clearPointer = () => {
      map.getCanvas().style.cursor = '';
    };

    const handlePointHover = (
      event: MapMouseEvent & { features?: MapGeoJSONFeature[] }
    ) => {
      setPointer();
      const origEvent = event.originalEvent as PointerEvent | undefined;
      if (origEvent?.pointerType === 'touch') {
        return;
      }
      if (overlapOpenRef.current) {
        setHoverState(null);
        return;
      }

      const feature = event.features?.[0];
      const props = feature?.properties;
      if (!props) return;

      const orgnr = String(props.orgnr ?? '');
      const name = String(props.name ?? '');
      if (!orgnr || !name) return;

      const rawCat = Number(props.cat);
      const cat = (rawCat in CATEGORY_BY_ID ? rawCat : 0) as CategoryId;
      const emp = Math.max(0, Number(props.emp ?? 0) || 0);
      const isApproved = props.isApproved === true || props.isApproved === 'true';
      const isApproxCoords = props.isApproxCoords === true || props.isApproxCoords === 'true';
      const isEnk = props.isEnk === true || props.isEnk === 'true';
      const poststed = String(props.poststed ?? '');
      const rawSg = Number(props.sgMaxClass ?? 0);
      const sgMaxClass = (
        rawSg === 1 || rawSg === 2 || rawSg === 3 ? rawSg : 0
      ) as 0 | 1 | 2 | 3;

      const pointLayers = [UNCLUSTERED_LAYER_ID, UNCLUSTERED_APPROX_LAYER_ID].filter((id) =>
        Boolean(map.getLayer(id))
      );
      const nearbyPoints =
        pointLayers.length > 0
          ? map.queryRenderedFeatures(
              [
                [event.point.x - 10, event.point.y - 10],
                [event.point.x + 10, event.point.y + 10],
              ],
              { layers: pointLayers }
            )
          : [];
      const extraCount =
        feature?.geometry?.type === 'Point' &&
        Array.isArray(feature.geometry.coordinates) &&
        feature.geometry.coordinates.length >= 2
          ? countStackedNeighbors(
              extractPointCandidates(nearbyPoints),
              orgnr,
              [feature.geometry.coordinates[0], feature.geometry.coordinates[1]],
              (coords) => map.project(coords)
            )
          : 0;

      setHoverState({
        orgnr,
        name,
        cat,
        emp,
        isApproved,
        sgMaxClass,
        isApproxCoords,
        isEnk,
        poststed,
        extraCount,
        x: event.point.x,
        y: event.point.y,
      });
    };

    const handlePointLeave = () => {
      clearPointer();
      setHoverState(null);
    };

    const handleClick = (event: MapMouseEvent) => {
      const currentWorker = workerRef.current;
      if (!currentWorker) return;
      setHoverState(null);

      const clusterLayers = [CLUSTERS_LAYER_ID, APPROX_CLUSTERS_LAYER_ID].filter((id) =>
        Boolean(map.getLayer(id))
      );
      const clusterHits =
        clusterLayers.length > 0
          ? map.queryRenderedFeatures(event.point, { layers: clusterLayers })
          : [];

      if (clusterHits.length > 0) {
        setOverlapState(null);
        const feature = clusterHits[0] as MapGeoJSONFeature;
        const clusterId = Number(feature.properties?.cluster_id);
        if (!Number.isFinite(clusterId)) return;

        const clusterSource = parseClusterSource(feature.properties?.clusterSource);
        const isSameSpot =
          feature.properties?.isSameSpot === true ||
          feature.properties?.isSameSpot === 'true';
        const rawPointCount = Number(feature.properties?.point_count);
        const totalCount = Number.isFinite(rawPointCount) ? rawPointCount : undefined;

        const requestId = nextRequestId();
        if (isSameSpot) {
          pendingLeavesRef.current.set(requestId, {
            point: { x: event.point.x, y: event.point.y },
            totalCount,
          });
          currentWorker.postMessage({
            type: 'GET_LEAVES',
            requestId,
            clusterId,
            clusterSource,
            limit: 100,
          });
          return;
        }

        const geom = feature.geometry as GeoJSON.Point;
        const coords: [number, number] = [
          geom.coordinates[0],
          geom.coordinates[1],
        ];
        pendingExpansionRef.current.set(requestId, {
          coords,
          point: { x: event.point.x, y: event.point.y },
          currentZoom: map.getZoom(),
          clusterSource,
          totalCount,
        });
        currentWorker.postMessage({
          type: 'GET_EXPANSION_ZOOM',
          requestId,
          clusterId,
          clusterSource,
        });
        return;
      }

      const pointLayers = [UNCLUSTERED_LAYER_ID, UNCLUSTERED_APPROX_LAYER_ID].filter((id) =>
        Boolean(map.getLayer(id))
      );
      let pointHits =
        pointLayers.length > 0
          ? map.queryRenderedFeatures(event.point, { layers: pointLayers })
          : [];

      if (pointHits.length === 0 && pointLayers.length > 0) {
        const hitPad =
          typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
            ? 14
            : 6;
        pointHits = map.queryRenderedFeatures(
          [
            [event.point.x - hitPad, event.point.y - hitPad],
            [event.point.x + hitPad, event.point.y + hitPad],
          ],
          { layers: pointLayers }
        );
      }

      if (pointHits.length === 0 && map.getLayer(UNCLUSTERED_LABEL_LAYER_ID)) {
        pointHits = map.queryRenderedFeatures(event.point, {
          layers: [UNCLUSTERED_LABEL_LAYER_ID],
        });
      }

      if (pointHits.length > 0) {
        const indices = pickPointHits(
          extractPointCandidates(pointHits),
          event.point,
          (coords) => map.project(coords)
        );

        if (indices.length > 0) {
          const requestId = nextRequestId();
          pendingContractorsRef.current.set(requestId, {
            point: { x: event.point.x, y: event.point.y },
          });
          currentWorker.postMessage({
            type: 'GET_CONTRACTORS',
            requestId,
            indices,
          });
          return;
        }
      }

      setOverlapState(null);
    };

    map.on('load', handleLoad);
    map.on('movestart', handleMoveStart);
    map.on('moveend', handleMoveEnd);
    map.on('click', handleClick);
    map.on('mouseenter', CLUSTERS_LAYER_ID, setPointer);
    map.on('mouseleave', CLUSTERS_LAYER_ID, clearPointer);
    map.on('mouseenter', APPROX_CLUSTERS_LAYER_ID, setPointer);
    map.on('mouseleave', APPROX_CLUSTERS_LAYER_ID, clearPointer);
    map.on('mousemove', UNCLUSTERED_LAYER_ID, handlePointHover);
    map.on('mouseleave', UNCLUSTERED_LAYER_ID, handlePointLeave);
    map.on('mousemove', UNCLUSTERED_APPROX_LAYER_ID, handlePointHover);
    map.on('mouseleave', UNCLUSTERED_APPROX_LAYER_ID, handlePointLeave);
    map.on('mousemove', UNCLUSTERED_LABEL_LAYER_ID, handlePointHover);
    map.on('mouseleave', UNCLUSTERED_LABEL_LAYER_ID, handlePointLeave);

    return () => {
      unmounted = true;
      map.off('load', handleLoad);
      map.off('movestart', handleMoveStart);
      map.off('moveend', handleMoveEnd);
      map.off('click', handleClick);
      map.off('mouseenter', CLUSTERS_LAYER_ID, setPointer);
      map.off('mouseleave', CLUSTERS_LAYER_ID, clearPointer);
      map.off('mouseenter', APPROX_CLUSTERS_LAYER_ID, setPointer);
      map.off('mouseleave', APPROX_CLUSTERS_LAYER_ID, clearPointer);
      map.off('mousemove', UNCLUSTERED_LAYER_ID, handlePointHover);
      map.off('mouseleave', UNCLUSTERED_LAYER_ID, handlePointLeave);
      map.off('mousemove', UNCLUSTERED_APPROX_LAYER_ID, handlePointHover);
      map.off('mouseleave', UNCLUSTERED_APPROX_LAYER_ID, handlePointLeave);
      map.off('mousemove', UNCLUSTERED_LABEL_LAYER_ID, handlePointHover);
      map.off('mouseleave', UNCLUSTERED_LABEL_LAYER_ID, handlePointLeave);
      mapLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // MapLibre instance is initialized once and synchronized via effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!worker) return;

    const handleMessage = (event: MessageEvent<InternalWorkerResponse>) => {
      const msg = event.data;

      switch (msg.type) {
        case 'READY': {
          onFilteredCountChangeRef.current?.(msg.filteredCount);
          setOverlapState(null);
          setHoverState(null);
          requestClusters();
          break;
        }

        case 'FILTERED': {
          onFilteredCountChangeRef.current?.(msg.filteredCount);
          setOverlapState(null);
          setHoverState(null);
          requestClusters();
          break;
        }

        case 'CLUSTERS': {
          if (msg.requestId < latestClusterReqRef.current) return;
          const map = mapRef.current;
          if (!map || !mapLoadedRef.current) return;
          const source = map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
          if (source) {
            source.setData({
              type: 'FeatureCollection',
              features: msg.features,
            });
          }
          break;
        }

        case 'EXPANSION_ZOOM': {
          const pending = pendingExpansionRef.current.get(msg.requestId);
          if (!pending) return;
          pendingExpansionRef.current.delete(msg.requestId);

          const map = mapRef.current;
          if (!map) return;

          const decision = resolveClusterExpansion(
            pending.clusterSource,
            pending.currentZoom,
            msg.zoom
          );
          if (decision.action === 'leaves') {
            const leavesReqId = nextRequestId();
            pendingLeavesRef.current.set(leavesReqId, {
              point: pending.point,
              totalCount: pending.totalCount,
            });
            worker.postMessage({
              type: 'GET_LEAVES',
              requestId: leavesReqId,
              clusterId: msg.clusterId,
              clusterSource: pending.clusterSource,
              limit: 100,
            });
          } else {
            map.easeTo({
              center: pending.coords,
              zoom: decision.targetZoom,
              duration: 400,
            });
          }
          break;
        }

        case 'LEAVES': {
          const pending = pendingLeavesRef.current.get(msg.requestId);
          if (!pending) return;
          pendingLeavesRef.current.delete(msg.requestId);

          if (msg.leaves.length === 1) {
            setOverlapState(null);
            onSelectContractorRef.current(msg.leaves[0]);
          } else if (msg.leaves.length > 1) {
            setOverlapState({
              contractors: msg.leaves,
              position: pending.point,
              totalCount: pending.totalCount,
            });
          }
          break;
        }

        case 'CONTRACTORS': {
          const pending = pendingContractorsRef.current.get(msg.requestId);
          if (!pending) return;
          pendingContractorsRef.current.delete(msg.requestId);

          if (msg.contractors.length === 1) {
            setOverlapState(null);
            onSelectContractorRef.current(msg.contractors[0]);
          } else if (msg.contractors.length > 1) {
            setOverlapState({
              contractors: msg.contractors,
              position: pending.point,
            });
          }
          break;
        }
      }
    };

    worker.addEventListener('message', handleMessage);
    return () => {
      worker.removeEventListener('message', handleMessage);
    };
  }, [worker, nextRequestId, requestClusters]);

  useEffect(() => {
    if (datasetReady) {
      requestClusters();
    }
  }, [datasetReady, requestClusters]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current) return;

    if (map.getLayer(SELECTED_RING_LAYER_ID)) {
      map.setFilter(SELECTED_RING_LAYER_ID, buildSelectedFilter(selectedOrgnr));
    }
    const nextIconSize = buildSelectedIconSize(selectedOrgnr);
    if (map.getLayer(UNCLUSTERED_LAYER_ID)) {
      map.setLayoutProperty(UNCLUSTERED_LAYER_ID, 'icon-size', nextIconSize);
    }
    if (map.getLayer(UNCLUSTERED_APPROX_LAYER_ID)) {
      map.setLayoutProperty(UNCLUSTERED_APPROX_LAYER_ID, 'icon-size', nextIconSize);
    }
  }, [selectedOrgnr]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const targetVp = roundViewport(viewport);
    if (viewportsMatch(targetVp, lastEmittedViewportRef.current)) {
      return;
    }
    lastEmittedViewportRef.current = targetVp;
    map.jumpTo({
      center: [targetVp.lng, targetVp.lat],
      zoom: targetVp.z,
    });
  }, [viewport.lat, viewport.lng, viewport.z]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;

    setOverlapState(null);
    setHoverState(null);
    map.flyTo({
      center: [flyToTarget.lng, flyToTarget.lat],
      zoom: flyToTarget.zoom,
      essential: true,
    });
  }, [flyToTarget?.seq]);

  const t = getMessages(lang);
  const mapAriaLabel =
    lang === 'en' ? 'Interactive contractor map' : 'Interaktivt entreprenørkart';

  const hoverCategory = hoverState ? CATEGORY_BY_ID[hoverState.cat] : null;
  const containerWidth =
    containerRef.current?.clientWidth ??
    (typeof window !== 'undefined' ? window.innerWidth : 1024);
  const hoverLeft = hoverState
    ? Math.min(Math.max(hoverState.x, 148), Math.max(148, containerWidth - 148))
    : 0;
  const hoverFlipBelow = hoverState ? hoverState.y < 110 : false;

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        role="region"
        aria-label={mapAriaLabel}
        className="h-full w-full [&_.maplibregl-ctrl-bottom-right]:mb-8"
      />
      {hoverState && !overlapState && hoverCategory && (
        <div
          role="tooltip"
          style={{
            left: `${hoverLeft}px`,
            top: `${hoverFlipBelow ? hoverState.y + 16 : hoverState.y - 14}px`,
            transform: hoverFlipBelow
              ? 'translate(-50%, 0)'
              : 'translate(-50%, -100%)',
          }}
          className="pointer-events-none absolute z-20 w-max max-w-[270px] rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2 shadow-lg backdrop-blur-md"
        >
          <p className="truncate text-xs font-semibold text-slate-900">
            {hoverState.name}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <CategoryBadge cat={hoverState.cat} size="xs" />
              {hoverCategory.label[lang]}
            </span>
            {hoverState.emp > 0 && (
              <span>
                · {hoverState.emp} {lang === 'en' ? 'emp.' : 'ans.'}
              </span>
            )}
          </div>
          {(hoverState.isApproved || hoverState.isApproxCoords || hoverState.extraCount > 0) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {hoverState.isApproved && (
                <span className="inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-300/70">
                  {t.map.approvedBadge(hoverState.sgMaxClass)}
                </span>
              )}
              {hoverState.isApproxCoords && (
                <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 ring-1 ring-slate-300/70">
                  {lang === 'en' ? 'Approximate area' : 'Omtrentlig område'}
                  {hoverState.poststed ? ` · ${hoverState.poststed}` : ''}
                  {hoverState.isEnk ? ` · ${t.map.enkBadge}` : ''}
                </span>
              )}
              {hoverState.extraCount > 0 && (
                <span className="text-[10px] font-medium text-slate-500">
                  {lang === 'en'
                    ? `+${hoverState.extraCount} more here`
                    : `+${hoverState.extraCount} flere her`}
                </span>
              )}
            </div>
          )}
        </div>
      )}
      {overlapState && (
        <OverlapPopover
          contractors={overlapState.contractors}
          position={overlapState.position}
          lang={lang}
          totalCount={overlapState.totalCount}
          onSelect={(contractor) => {
            setOverlapState(null);
            onSelectContractor(contractor);
          }}
          onClose={() => setOverlapState(null)}
        />
      )}
    </div>
  );
}
