import type { WorkerRequest, WorkerResponse } from '../types/contracts.ts';

self.onmessage = (_event: MessageEvent<WorkerRequest>) => {
  const response: WorkerResponse = { type: 'READY', totalCount: 0, filteredCount: 0 };
  self.postMessage(response);
};
