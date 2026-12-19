import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FLAG_MVA,
  FLAG_SENTRAL_GODKJENNING,
  getSgSummary,
  hasFlag,
  type ContractorsDataset,
} from '@norsk-entreprenor-kart/shared';
import mockDataset from '../../public/data/mock-contractors.json';

const postedMessages: unknown[] = [];

vi.stubGlobal('postMessage', (msg: unknown) => {
  postedMessages.push(msg);
});

await import('./supercluster.worker.ts');

function send(data: unknown) {
  postedMessages.length = 0;
  self.onmessage?.({ data } as MessageEvent);
  return postedMessages[postedMessages.length - 1] as Record<string, unknown>;
}

describe('supercluster.worker', () => {
  const dataset = mockDataset as ContractorsDataset;

  beforeEach(() => {
    postedMessages.length = 0;
  });

  it('initializes, filters by category and sgOnly, and searches locally', () => {
    const ready = send({ type: 'INIT', dataset });
    expect(ready).toMatchObject({
      type: 'READY',
      totalCount: dataset.count,
      filteredCount: dataset.count,
    });
    expect(ready.categoryCounts).toBeDefined();

    const filtered = send({
      type: 'SET_FILTER',
      categories: [0],
      sgOnly: true,
    });
    expect(filtered.type).toBe('FILTERED');
    expect(typeof filtered.filteredCount).toBe('number');
    expect((filtered.filteredCount as number) > 0).toBe(true);
    expect((filtered.filteredCount as number) < dataset.count).toBe(true);
    const countsAfterSg = filtered.categoryCounts as Record<number, number>;
    expect(countsAfterSg[0]).toBe(filtered.filteredCount);

    const minTkFiltered = send({
      type: 'SET_FILTER',
      categories: null,
      sgOnly: true,
      minTk: 3,
      size: 'large',
      mvaOnly: true,
    });
    let expectedMinTkLargeMva = 0;
    for (let i = 0; i < dataset.count; i++) {
      const f = dataset.flags[i];
      if (
        hasFlag(f, FLAG_SENTRAL_GODKJENNING) &&
        hasFlag(f, FLAG_MVA) &&
        (getSgSummary(dataset, i)?.maxClass ?? 0) >= 3 &&
        dataset.emp[i] >= 50
      ) {
        expectedMinTkLargeMva++;
      }
    }
    expect(minTkFiltered.type).toBe('FILTERED');
    expect(expectedMinTkLargeMva).toBeGreaterThan(0);
    expect(minTkFiltered.filteredCount).toBe(expectedMinTkLargeMva);
    expect((minTkFiltered.filteredCount as number) < dataset.count).toBe(true);

    // Reset filter and test clusters + leaves for overlapping mock pins
    send({ type: 'SET_FILTER', categories: null, sgOnly: false });

    const clusters = send({
      type: 'GET_CLUSTERS',
      requestId: 1,
      bbox: [4.0, 57.5, 31.5, 71.5],
      zoom: 5,
    });
    expect(clusters.type).toBe('CLUSTERS');
    const features = clusters.features as Array<{
      properties: { cluster?: boolean; cluster_id?: number };
    }>;
    expect(features.length).toBeGreaterThan(0);

    const firstCluster = features.find((f) => f.properties.cluster);
    expect(firstCluster).toBeDefined();
    const clusterId = firstCluster!.properties.cluster_id!;

    const exp = send({ type: 'GET_EXPANSION_ZOOM', requestId: 2, clusterId });
    expect(exp.type).toBe('EXPANSION_ZOOM');
    expect(typeof exp.zoom).toBe('number');

    const leaves = send({ type: 'GET_LEAVES', requestId: 3, clusterId, limit: 10 });
    expect(leaves.type).toBe('LEAVES');
    expect((leaves.leaves as unknown[]).length).toBeGreaterThan(1);

    const searchRes = send({
      type: 'SEARCH',
      requestId: 4,
      query: dataset.orgnr[0],
      limit: 8,
    });
    expect(searchRes.type).toBe('SEARCH_RESULTS');
    const hits = searchRes.hits as Array<{ orgnr: string }>;
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].orgnr).toBe(dataset.orgnr[0]);

    // Verify unclustered point features at high zoom carry enriched label/hover metadata
    const zoomedOut = send({
      type: 'GET_CLUSTERS',
      requestId: 5,
      bbox: [5.2, 60.2, 5.5, 60.5],
      zoom: 17,
    });
    const zoomedFeatures = zoomedOut.features as Array<{
      properties: {
        cluster?: boolean;
        name?: string;
        emp?: number;
        sgMaxClass?: number;
        labelPriority?: number;
      };
    }>;
    const singlePoint = zoomedFeatures.find((f) => !f.properties.cluster);
    expect(singlePoint).toBeDefined();
    expect(typeof singlePoint!.properties.name).toBe('string');
    expect(singlePoint!.properties.name!.length).toBeGreaterThan(0);
    expect(typeof singlePoint!.properties.emp).toBe('number');
    expect([0, 1, 2, 3]).toContain(singlePoint!.properties.sgMaxClass);
    expect(typeof singlePoint!.properties.labelPriority).toBe('number');
  });
});
