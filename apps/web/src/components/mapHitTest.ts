import type { ClusterSource } from '../types/contracts.ts';

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface PointHitCandidate {
  orgnr: string;
  index: number;
  coords: [number, number];
  isApproxCoords: boolean;
}

export type ClusterExpansionDecision =
  | { action: 'zoom'; targetZoom: number }
  | { action: 'leaves' };

const DEFAULT_STACK_RADIUS_PX = 6;
const EXACT_PIN_HEAD_OFFSET_Y = 16;

function squaredDistance(a: ScreenPoint, b: ScreenPoint): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/**
 * Selects only the clicked pin and any pins genuinely stacked at the same
 * projected coordinate (within `stackRadiusPx`), ignoring neighboring buildings
 * whose larger sprites happened to intersect the click box.
 */
export function pickPointHits(
  hits: readonly PointHitCandidate[],
  clickPoint: ScreenPoint,
  project: (coords: [number, number]) => ScreenPoint,
  stackRadiusPx = DEFAULT_STACK_RADIUS_PX
): number[] {
  const seen = new Set<string>();
  const projectedCandidates: Array<{
    candidate: PointHitCandidate;
    anchor: ScreenPoint;
    clickDistSq: number;
  }> = [];

  for (const candidate of hits) {
    if (!candidate.orgnr || !Number.isInteger(candidate.index) || seen.has(candidate.orgnr)) {
      continue;
    }
    seen.add(candidate.orgnr);
    const anchor = project(candidate.coords);
    // Exact teardrop pins are bottom-anchored; their visual head sits above the anchor point.
    const visualCenter: ScreenPoint = candidate.isApproxCoords
      ? anchor
      : { x: anchor.x, y: anchor.y - EXACT_PIN_HEAD_OFFSET_Y };
    projectedCandidates.push({
      candidate,
      anchor,
      clickDistSq: squaredDistance(visualCenter, clickPoint),
    });
  }

  if (projectedCandidates.length === 0) {
    return [];
  }

  projectedCandidates.sort((a, b) => a.clickDistSq - b.clickDistSq);
  const closest = projectedCandidates[0];
  const radiusSq = stackRadiusPx * stackRadiusPx;

  return projectedCandidates
    .filter((entry) => squaredDistance(entry.anchor, closest.anchor) <= radiusSq)
    .map((entry) => entry.candidate.index);
}

/**
 * Counts distinct contractors genuinely stacked within `stackRadiusPx` of
 * `targetCoords` (excluding `targetOrgnr`).
 */
export function countStackedNeighbors(
  hits: readonly PointHitCandidate[],
  targetOrgnr: string,
  targetCoords: [number, number],
  project: (coords: [number, number]) => ScreenPoint,
  stackRadiusPx = DEFAULT_STACK_RADIUS_PX
): number {
  const targetAnchor = project(targetCoords);
  const radiusSq = stackRadiusPx * stackRadiusPx;
  const stacked = new Set<string>();

  for (const candidate of hits) {
    if (!candidate.orgnr || candidate.orgnr === targetOrgnr || stacked.has(candidate.orgnr)) {
      continue;
    }
    const anchor = project(candidate.coords);
    if (squaredDistance(anchor, targetAnchor) <= radiusSq) {
      stacked.add(candidate.orgnr);
    }
  }

  return stacked.size;
}

/**
 * Decides whether clicking a cluster should zoom in further or open the list popover.
 */
export function resolveClusterExpansion(
  clusterSource: ClusterSource,
  currentZoom: number,
  expansionZoom: number
): ClusterExpansionDecision {
  if (clusterSource === 'overview') {
    return {
      action: 'zoom',
      targetZoom: Math.min(Math.max(expansionZoom, currentZoom + 1), 11.2),
    };
  }

  if (clusterSource === 'exact') {
    if (currentZoom >= 15) {
      return { action: 'leaves' };
    }
    // EXACT_MAX_ZOOM is 14; zooming to 15.5 ensures Math.floor(zoom) === 15 unclusters nearby buildings.
    const targetZoom =
      expansionZoom >= 15 ? 15.5 : Math.min(Math.max(expansionZoom, currentZoom + 1), 15.5);
    return { action: 'zoom', targetZoom };
  }

  // 'approx' postal-area hubs stay clustered up to z20 so we stop zooming at z17 and open the list.
  if (currentZoom >= 17 || expansionZoom >= 18) {
    return { action: 'leaves' };
  }
  return {
    action: 'zoom',
    targetZoom: Math.min(Math.max(expansionZoom, currentZoom + 1), 17),
  };
}
