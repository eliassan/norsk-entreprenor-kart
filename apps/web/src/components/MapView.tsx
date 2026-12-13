import { useCallback, useEffect, useRef, useState } from 'react';
import maplibregl, {
  type ExpressionSpecification,
  type FilterSpecification,
  type GeoJSONSource,
  type MapGeoJSONFeature,
  type MapMouseEvent,
} from 'maplibre-gl';
import { CATEGORIES, type ContractorRecord } from '@norsk-entreprenor-kart/shared';
import type { MapViewProps, MapViewport, WorkerResponse } from '../types/contracts.ts';
import { OverlapPopover } from './OverlapPopover.tsx';

const OPENFREEMAP_LIBERTY_STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const SOURCE_ID = 'contractors';
const CLUSTERS_LAYER_ID = 'clusters';
const CLUSTER_COUNT_LAYER_ID = 'cluster-count';
const UNCLUSTERED_LAYER_ID = 'unclustered-point';
const SELECTED_RING_LAYER_ID = 'selected-point-ring';

const EMPTY_FEATURE_COLLECTION: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

const CATEGORY_COLOR_EXPRESSION: ExpressionSpecification = [
  'match',
  ['get', 'cat'],
  CATEGORIES[0].id,
  CATEGORIES[0].color,
  ...CATEGORIES.slice(1).flatMap((c) => [c.id, c.color]),
  '#475569',
];

type InternalWorkerResponse =
  | WorkerResponse
  | { type: 'CONTRACTORS'; requestId: number; contractors: ContractorRecord[] };

interface OverlapState {
  contractors: ContractorRecord[];
  position: { x: number; y: number };
}

function buildSelectedFilter(selectedOrgnr: string | null): FilterSpecification {
  return [
    'all',
    ['!', ['has', 'point_count']],
    ['==', ['get', 'orgnr'], selectedOrgnr ?? ''],
  ];
}

function buildSelectedRadius(selectedOrgnr: string | null): ExpressionSpecification {
  return ['case', ['==', ['get', 'orgnr'], selectedOrgnr ?? ''], 9, 6.5];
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
      }
    >()
  );
  const pendingLeavesRef = useRef(
    new Map<number, { point: { x: number; y: number } }>()
  );
  const pendingContractorsRef = useRef(
    new Map<number, { point: { x: number; y: number } }>()
  );

  const [overlapState, setOverlapState] = useState<OverlapState | null>(null);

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

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');

    const handleLoad = () => {
      mapLoadedRef.current = true;
      const beforeId = findPlaceLabelBeforeId(map);

      if (!map.getSource(SOURCE_ID)) {
        map.addSource(SOURCE_ID, {
          type: 'geojson',
          data: EMPTY_FEATURE_COLLECTION,
        });
      }

      if (!map.getLayer(CLUSTERS_LAYER_ID)) {
        map.addLayer(
          {
            id: CLUSTERS_LAYER_ID,
            type: 'circle',
            source: SOURCE_ID,
            filter: ['has', 'point_count'],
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
                13,
                10,
                16,
                100,
                20,
                1000,
                25,
              ],
              'circle-opacity': 0.68,
              'circle-stroke-width': 2,
              'circle-stroke-color': '#ffffff',
              'circle-stroke-opacity': 0.9,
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
            filter: ['has', 'point_count'],
            layout: {
              'text-field': ['get', 'point_count_abbreviated'],
              'text-font': ['Noto Sans Bold'],
              'text-size': 11,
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
              'circle-radius': 13,
              'circle-color': 'rgba(37, 99, 235, 0.2)',
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#0f172a',
            },
          },
          beforeId
        );
      }

      if (!map.getLayer(UNCLUSTERED_LAYER_ID)) {
        map.addLayer(
          {
            id: UNCLUSTERED_LAYER_ID,
            type: 'circle',
            source: SOURCE_ID,
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-color': CATEGORY_COLOR_EXPRESSION,
              'circle-radius': buildSelectedRadius(selectedOrgnrRef.current),
              'circle-opacity': 0.9,
              'circle-stroke-width': [
                'case',
                ['boolean', ['get', 'isApproved'], false],
                2.5,
                1.5,
              ],
              'circle-stroke-color': [
                'case',
                ['boolean', ['get', 'isApproved'], false],
                '#f59e0b',
                '#ffffff',
              ],
            },
          },
          beforeId
        );
      }

      requestClusters();
    };

    const handleMoveStart = () => {
      setOverlapState(null);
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

    const handleClick = (event: MapMouseEvent) => {
      const currentWorker = workerRef.current;
      if (!currentWorker) return;

      const clusterHits = map.getLayer(CLUSTERS_LAYER_ID)
        ? map.queryRenderedFeatures(event.point, { layers: [CLUSTERS_LAYER_ID] })
        : [];

      if (clusterHits.length > 0) {
        setOverlapState(null);
        const feature = clusterHits[0] as MapGeoJSONFeature;
        const clusterId = Number(feature.properties?.cluster_id);
        if (!Number.isFinite(clusterId)) return;

        const geom = feature.geometry as GeoJSON.Point;
        const coords: [number, number] = [
          geom.coordinates[0],
          geom.coordinates[1],
        ];
        const requestId = nextRequestId();
        pendingExpansionRef.current.set(requestId, {
          coords,
          point: { x: event.point.x, y: event.point.y },
          currentZoom: map.getZoom(),
        });
        currentWorker.postMessage({
          type: 'GET_EXPANSION_ZOOM',
          requestId,
          clusterId,
        });
        return;
      }

      const pointHits = map.getLayer(UNCLUSTERED_LAYER_ID)
        ? map.queryRenderedFeatures(
            [
              [event.point.x - 6, event.point.y - 6],
              [event.point.x + 6, event.point.y + 6],
            ],
            { layers: [UNCLUSTERED_LAYER_ID] }
          )
        : [];

      if (pointHits.length > 0) {
        const seenOrgnr = new Set<string>();
        const indices: number[] = [];

        for (const hit of pointHits) {
          const orgnr = String(hit.properties?.orgnr ?? '');
          const idx = Number(hit.properties?.index);
          if (!orgnr || !Number.isInteger(idx) || seenOrgnr.has(orgnr)) {
            continue;
          }
          seenOrgnr.add(orgnr);
          indices.push(idx);
        }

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
    map.on('mouseenter', UNCLUSTERED_LAYER_ID, setPointer);
    map.on('mouseleave', UNCLUSTERED_LAYER_ID, clearPointer);

    return () => {
      map.off('load', handleLoad);
      map.off('movestart', handleMoveStart);
      map.off('moveend', handleMoveEnd);
      map.off('click', handleClick);
      map.off('mouseenter', CLUSTERS_LAYER_ID, setPointer);
      map.off('mouseleave', CLUSTERS_LAYER_ID, clearPointer);
      map.off('mouseenter', UNCLUSTERED_LAYER_ID, setPointer);
      map.off('mouseleave', UNCLUSTERED_LAYER_ID, clearPointer);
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
          requestClusters();
          break;
        }

        case 'FILTERED': {
          onFilteredCountChangeRef.current?.(msg.filteredCount);
          setOverlapState(null);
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

          if (pending.currentZoom >= 17 || msg.zoom >= 18) {
            const leavesReqId = nextRequestId();
            pendingLeavesRef.current.set(leavesReqId, { point: pending.point });
            worker.postMessage({
              type: 'GET_LEAVES',
              requestId: leavesReqId,
              clusterId: msg.clusterId,
              limit: 50,
            });
          } else {
            map.easeTo({
              center: pending.coords,
              zoom: Math.min(msg.zoom, 18),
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
    if (map.getLayer(UNCLUSTERED_LAYER_ID)) {
      map.setPaintProperty(
        UNCLUSTERED_LAYER_ID,
        'circle-radius',
        buildSelectedRadius(selectedOrgnr)
      );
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
    map.flyTo({
      center: [flyToTarget.lng, flyToTarget.lat],
      zoom: flyToTarget.zoom,
      essential: true,
    });
  }, [flyToTarget?.seq]);

  const mapAriaLabel =
    lang === 'en' ? 'Interactive contractor map' : 'Interaktivt entreprenørkart';

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        role="region"
        aria-label={mapAriaLabel}
        className="h-full w-full [&_.maplibregl-ctrl-bottom-right]:mb-8"
      />
      {overlapState && (
        <OverlapPopover
          contractors={overlapState.contractors}
          position={overlapState.position}
          lang={lang}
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
