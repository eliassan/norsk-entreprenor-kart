import { describe, expect, it } from 'vitest';
import {
  countStackedNeighbors,
  pickPointHits,
  resolveClusterExpansion,
  type PointHitCandidate,
  type ScreenPoint,
} from './mapHitTest.ts';

const identityProject = (coords: [number, number]): ScreenPoint => ({
  x: coords[0],
  y: coords[1],
});

function makeCandidate(
  orgnr: string,
  index: number,
  x: number,
  y: number,
  isApproxCoords = false
): PointHitCandidate {
  return { orgnr, index, coords: [x, y], isApproxCoords };
}

describe('mapHitTest', () => {
  describe('pickPointHits', () => {
    it('selects only the clicked pin when another pin is on a nearby building', () => {
      const hits = [
        makeCandidate('900000001', 1, 100, 100, false),
        makeCandidate('900000002', 2, 120, 100, false),
      ];

      // Clicking directly on the head of pin 1 (y = 100 - 16 = 84)
      expect(pickPointHits(hits, { x: 100, y: 84 }, identityProject)).toEqual([1]);
    });

    it('returns all pins when multiple pins are genuinely stacked within 6 px', () => {
      const hits = [
        makeCandidate('900000001', 1, 100, 100, false),
        makeCandidate('900000002', 2, 103, 104, false),
        makeCandidate('900000003', 3, 125, 100, false),
      ];

      expect(pickPointHits(hits, { x: 101, y: 85 }, identityProject)).toEqual([1, 2]);
    });

    it('prefers the bottom-anchored exact pin whose head was clicked over a nearby pin', () => {
      const hits = [
        makeCandidate('900000001', 1, 100, 100, true), // visual center at (100, 100)
        makeCandidate('900000002', 2, 100, 118, false), // bottom-anchored; visual center at (100, 102)
      ];

      // Click at (100, 103) is closer to the exact pin's head (102) than the approx circle center (100)
      expect(pickPointHits(hits, { x: 100, y: 103 }, identityProject)).toEqual([2]);
    });

    it('deduplicates repeated orgnrs', () => {
      const hits = [
        makeCandidate('900000001', 1, 100, 100, false),
        makeCandidate('900000001', 1, 100, 100, false),
      ];

      expect(pickPointHits(hits, { x: 100, y: 84 }, identityProject)).toEqual([1]);
    });
  });

  describe('countStackedNeighbors', () => {
    it('excludes neighboring buildings beyond 6 px and counts co-located pins', () => {
      const hits = [
        makeCandidate('900000001', 1, 100, 100, false),
        makeCandidate('900000002', 2, 102, 103, false), // ~3.6 px -> stacked
        makeCandidate('900000003', 3, 112, 100, false), // 12 px -> neighbor building
      ];

      expect(countStackedNeighbors(hits, '900000001', [100, 100], identityProject)).toBe(1);
    });
  });

  describe('resolveClusterExpansion', () => {
    it('zooms exact clusters with expansionZoom 15 to 15.5 instead of opening leaves early', () => {
      expect(resolveClusterExpansion('exact', 13, 15)).toEqual({
        action: 'zoom',
        targetZoom: 15.5,
      });
      expect(resolveClusterExpansion('exact', 14.2, 15)).toEqual({
        action: 'zoom',
        targetZoom: 15.5,
      });
      expect(resolveClusterExpansion('exact', 15, 15)).toEqual({
        action: 'leaves',
      });
    });

    it('caps overview cluster expansion zoom at 11.2', () => {
      expect(resolveClusterExpansion('overview', 8, 12)).toEqual({
        action: 'zoom',
        targetZoom: 11.2,
      });
      expect(resolveClusterExpansion('overview', 8, 8.2)).toEqual({
        action: 'zoom',
        targetZoom: 9,
      });
    });

    it('zooms approx hubs up to 17 and opens leaves at zoom >= 17 or expansionZoom >= 18', () => {
      expect(resolveClusterExpansion('approx', 12, 14)).toEqual({
        action: 'zoom',
        targetZoom: 14,
      });
      expect(resolveClusterExpansion('approx', 17, 17)).toEqual({
        action: 'leaves',
      });
      expect(resolveClusterExpansion('approx', 13, 18)).toEqual({
        action: 'leaves',
      });
    });
  });
});
