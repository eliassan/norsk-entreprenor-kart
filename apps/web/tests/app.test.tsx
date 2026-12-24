import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import {
  FLAG_MVA,
  FLAG_SENTRAL_GODKJENNING,
  getSgSummary,
  hasFlag,
  unpackContractor,
  type ContractorsDataset,
  type MetaManifest,
} from '@norsk-entreprenor-kart/shared';
import type {
  CompanyDrawerProps,
  FilterDrawerProps,
  LocalSearchHit,
  MapViewProps,
  SearchFilterBarProps,
  ShortlistDrawerProps,
  WorkerRequest,
  WorkerResponse,
} from '../src/types/contracts.ts';
import { formatAttribution } from '../src/i18n/index.ts';
import App from '../src/App.tsx';

const mockDatasetPath = resolve(__dirname, '../public/data/mock-contractors.json');
const mockDataset = JSON.parse(readFileSync(mockDatasetPath, 'utf-8')) as ContractorsDataset;

// Mock MapView (MapLibre GL JS requires WebGL unavailable in jsdom)
vi.mock('../src/components/MapView.tsx', () => ({
  MapView: (props: MapViewProps) => {
    const firstContractor = unpackContractor(mockDataset, 0);
    return (
      <div
        data-testid="map-view"
        data-ready={String(props.datasetReady)}
        data-categories={props.categories.join(',')}
        data-sg-only={String(props.sgOnly)}
        data-selected-org={props.selectedOrgnr ?? ''}
        data-lang={props.lang}
      >
        <button
          type="button"
          data-testid="mock-select-first"
          onClick={() => props.onSelectContractor(firstContractor)}
        >
          Select First
        </button>
      </div>
    );
  },
}));

// Lightweight test harness for sibling-owned UI components so tests work with Stage 0 stubs and Stage 2 components
vi.mock('../src/components/SearchFilterBar.tsx', () => ({
  SearchFilterBar: (props: SearchFilterBarProps) => (
    <div
      data-testid="search-filter-bar"
      data-total-count={props.totalCount}
      data-filtered-count={props.filteredCount}
      data-categories={props.categories.join(',')}
      data-sg-only={String(props.sgOnly)}
    >
      <span data-testid="count-readout">
        {props.filteredCount}/{props.totalCount}
      </span>
      <button type="button" onClick={() => props.onToggleCategory(0)}>
        Toggle Cat 0
      </button>
      <button type="button" onClick={props.onClearCategories}>
        Clear Categories
      </button>
      <button type="button" onClick={props.onToggleSgOnly}>
        Toggle SG
      </button>
      {props.onToggleFilterDrawer && (
        <button
          type="button"
          data-testid="toggle-filter-drawer"
          aria-expanded={Boolean(props.filterOpen)}
          data-active-count={props.activeFilterCount ?? 0}
          onClick={props.onToggleFilterDrawer}
        >
          Filter ({props.activeFilterCount ?? 0})
        </button>
      )}
      <button
        type="button"
        onClick={async () => {
          const hits = await props.onLocalSearch('Nord');
          if (hits[0]) {
            props.onSelectLocalHit(hits[0]);
          }
        }}
      >
        Run Local Search
      </button>
      {props.topRightSlot}
    </div>
  ),
}));

vi.mock('../src/components/FilterDrawer.tsx', () => ({
  FilterDrawer: (props: FilterDrawerProps) =>
    props.open ? (
      <aside data-testid="filter-drawer" data-filtered-count={props.filteredCount}>
        <button type="button" onClick={() => props.onChangeMinTk(2)}>
          Min Tk 2
        </button>
        <button type="button" onClick={() => props.onChangeSize('medium')}>
          Size Medium
        </button>
        <button type="button" onClick={props.onToggleMvaOnly}>
          Toggle MVA
        </button>
        <button type="button" onClick={props.onResetAll}>
          Reset All Filters
        </button>
        <button type="button" onClick={props.onClose}>
          Close Filter
        </button>
      </aside>
    ) : null,
}));

vi.mock('../src/components/CompanyDrawer.tsx', () => ({
  CompanyDrawer: (props: CompanyDrawerProps) =>
    props.contractor ? (
      <aside data-testid="company-drawer" data-orgnr={props.contractor.orgnr}>
        <span>{props.contractor.name}</span>
        <button
          type="button"
          onClick={() => props.onToggleShortlist(props.contractor!.orgnr)}
        >
          {props.isShortlisted ? 'Remove Shortlist' : 'Add Shortlist'}
        </button>
        <button type="button" onClick={props.onClose}>
          Close Company
        </button>
      </aside>
    ) : null,
}));

vi.mock('../src/components/ShortlistDrawer.tsx', () => ({
  ShortlistDrawer: (props: ShortlistDrawerProps) =>
    props.open ? (
      <aside data-testid="shortlist-drawer" data-count={props.contractors.length}>
        <button type="button" onClick={props.onClose}>
          Close Shortlist
        </button>
      </aside>
    ) : null,
}));

class MockWorker {
  static instances: MockWorker[] = [];
  postedMessages: WorkerRequest[] = [];
  private listeners = new Set<(event: MessageEvent<WorkerResponse>) => void>();
  private dataset: ContractorsDataset | null = null;
  private terminated = false;

  constructor(_url: string | URL, _options?: WorkerOptions) {
    MockWorker.instances.push(this);
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    if (type === 'message' && typeof listener === 'function') {
      this.listeners.add(listener as (event: MessageEvent<WorkerResponse>) => void);
    }
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    if (type === 'message' && typeof listener === 'function') {
      this.listeners.delete(listener as (event: MessageEvent<WorkerResponse>) => void);
    }
  }

  postMessage(msg: WorkerRequest) {
    this.postedMessages.push(msg);

    if (msg.type === 'INIT') {
      this.dataset = msg.dataset;
      this.emit({
        type: 'READY',
        totalCount: msg.dataset.count,
        filteredCount: msg.dataset.count,
      });
    } else if (msg.type === 'SET_FILTER' && this.dataset) {
      let count = 0;
      const requireSg = msg.sgOnly || (msg.minTk !== null && msg.minTk !== undefined);
      for (let i = 0; i < this.dataset.count; i += 1) {
        const flags = this.dataset.flags[i];
        const emp = this.dataset.emp[i] ?? 0;
        const catOk =
          !msg.categories ||
          msg.categories.length === 0 ||
          msg.categories.includes(this.dataset.cat[i]);
        const sgOk = !requireSg || hasFlag(flags, FLAG_SENTRAL_GODKJENNING);
        const tk = hasFlag(flags, FLAG_SENTRAL_GODKJENNING)
          ? (getSgSummary(this.dataset, i)?.maxClass ?? 0)
          : 0;
        const tkOk = !msg.minTk || tk >= msg.minTk;
        const mvaOk = !msg.mvaOnly || hasFlag(flags, FLAG_MVA);
        const sizeOk =
          !msg.size ||
          msg.size === 'all' ||
          (msg.size === 'solo' && emp <= 1) ||
          (msg.size === 'small' && emp >= 2 && emp <= 9) ||
          (msg.size === 'medium' && emp >= 10 && emp <= 49) ||
          (msg.size === 'large' && emp >= 50);
        if (catOk && sgOk && tkOk && mvaOk && sizeOk) count += 1;
      }
      this.emit({ type: 'FILTERED', filteredCount: count });
    } else if (msg.type === 'SEARCH' && this.dataset) {
      const q = msg.query.trim().toLowerCase();
      const hits: LocalSearchHit[] = [];
      for (let i = 0; i < this.dataset.count && hits.length < (msg.limit ?? 8); i += 1) {
        const name = this.dataset.name[i];
        const orgnr = this.dataset.orgnr[i];
        if (name.toLowerCase().includes(q) || orgnr.includes(q)) {
          const rec = unpackContractor(this.dataset, i);
          hits.push({
            index: rec.index,
            orgnr: rec.orgnr,
            name: rec.name,
            poststed: rec.poststed,
            cat: rec.cat,
            lat: rec.lat,
            lon: rec.lon,
            isApproved: rec.isApproved,
          });
        }
      }
      this.emit({ type: 'SEARCH_RESULTS', requestId: msg.requestId, hits });
    }
  }

  terminate() {
    this.terminated = true;
    this.listeners.clear();
  }

  private emit(data: WorkerResponse) {
    queueMicrotask(() => {
      if (this.terminated) return;
      const event = { data } as MessageEvent<WorkerResponse>;
      for (const listener of this.listeners) {
        listener(event);
      }
    });
  }
}

describe('App', () => {
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  beforeEach(() => {
    MockWorker.instances = [];
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.stubGlobal('Worker', MockWorker);
  });

  afterEach(() => {
    if (originalClipboardDescriptor) {
      Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
    } else {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('falls back to mock-contractors.json on 404 meta.json and loads 50 contractors', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('data/meta.json')) {
        return new Response(null, { status: 404 });
      }
      if (url.endsWith('data/mock-contractors.json')) {
        return new Response(JSON.stringify(mockDataset), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toHaveAttribute('data-ready', 'true');
    });

    expect(mockDataset.count).toBe(50);
    expect(screen.getByTestId('count-readout')).toHaveTextContent('50/50');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/data\/meta\.json$/);
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/data\/mock-contractors\.json$/);
  });

  it('loads production dataFile from meta.json when available', async () => {
    const manifest: MetaManifest = {
      generatedAt: '2026-12-10T03:00:00.000Z',
      dataFile: 'contractors.deadbeef.json',
      totalCount: 50,
      approvedCount: 25,
      exactGeocodeRatio: 0.92,
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('data/meta.json')) {
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      if (url.endsWith('data/contractors.deadbeef.json')) {
        return new Response(JSON.stringify(mockDataset), { status: 200 });
      }
      return new Response(null, { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toHaveAttribute('data-ready', 'true');
    });

    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent(formatAttribution('no', manifest.generatedAt));
  });

  it('toggles NO/EN language and renders exact DiBK attribution string', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('data/mock-contractors.json')) {
          return new Response(JSON.stringify(mockDataset), { status: 200 });
        }
        return new Response(null, { status: 404 });
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toHaveAttribute('data-ready', 'true');
    });

    const footer = screen.getByRole('contentinfo');
    expect(document.documentElement.lang).toBe('nb');
    expect(document.title).toBe(
      'Norsk Entreprenørkart – Finn bygg-, anleggs- og håndverksbedrifter med Sentral godkjenning'
    );
    expect(footer).toHaveTextContent(formatAttribution('no', mockDataset.generatedAt));
    expect(footer).toHaveTextContent(
      '© OpenStreetMap-bidragsytere · OpenFreeMap · © OpenMapTiles · Data: Brønnøysundregistrene (NLOD 2.0), Kartverket (CC BY 4.0), Datakilde: DiBK (hentet '
    );
    expect(footer.querySelector('a[href="https://www.openstreetmap.org/copyright"]')).toBeInTheDocument();
    expect(footer.querySelector('a[href="https://openfreemap.org"]')).toBeInTheDocument();
    expect(footer.querySelector('a[href="https://openmaptiles.org/"]')).toBeInTheDocument();
    expect(footer.querySelector('a[href="https://data.norge.no/nlod/no/2.0"]')).toBeInTheDocument();
    expect(footer.querySelector('a[href="https://creativecommons.org/licenses/by/4.0/"]')).toBeInTheDocument();
    const privacyLinkSelector =
      'a[href="https://github.com/eliassan/norsk-entreprenor-kart#data-freshness--privacy"]';
    expect(footer.querySelector(privacyLinkSelector)).toHaveTextContent('Personvern');

    await user.click(screen.getByRole('button', { name: 'EN' }));

    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe(
      'Norwegian Contractor Map – Find Construction & Trades Contractors in Norway'
    );
    expect(footer).toHaveTextContent(formatAttribution('en', mockDataset.generatedAt));
    expect(footer).toHaveTextContent(
      '© OpenStreetMap contributors · OpenFreeMap · © OpenMapTiles · Data: Brønnøysundregistrene (NLOD 2.0), Kartverket (CC BY 4.0), Source: DiBK (fetched 2026-12-13, CC BY 4.0)'
    );
    expect(footer.querySelector('a[href="https://data.norge.no/nlod/en/2.0"]')).toBeInTheDocument();
    expect(footer.querySelector(privacyLinkSelector)).toHaveTextContent('Privacy');
    expect(screen.getByRole('button', { name: /Shortlist/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'NO' }));
    expect(document.documentElement.lang).toBe('nb');
    expect(document.title).toBe(
      'Norsk Entreprenørkart – Finn bygg-, anleggs- og håndverksbedrifter med Sentral godkjenning'
    );
    expect(footer).toHaveTextContent(formatAttribution('no', mockDataset.generatedAt));

    // Verify mobile collapsible attribution pill toggles popover with clickable links
    const infoBtn = screen.getByRole('button', { name: /© OSM · Info/i });
    expect(infoBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(infoBtn);
    expect(infoBtn).toHaveAttribute('aria-expanded', 'true');
    const popover = document.getElementById('mobile-attribution-popover');
    expect(popover).toBeInTheDocument();
    expect(popover?.querySelector(privacyLinkSelector)).toHaveTextContent('Personvern');
    await user.click(screen.getByRole('button', { name: 'Lukk' }));
    expect(document.getElementById('mobile-attribution-popover')).not.toBeInTheDocument();
  });

  it('toggles shortlist drawer and syncs shortlist badge count', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('data/mock-contractors.json')) {
          return new Response(JSON.stringify(mockDataset), { status: 200 });
        }
        return new Response(null, { status: 404 });
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toHaveAttribute('data-ready', 'true');
    });

    const shortlistButton = screen.getByRole('button', { name: /Lagret/i });
    expect(shortlistButton).toHaveAttribute('aria-expanded', 'false');
    expect(shortlistButton).toHaveTextContent('0');
    expect(screen.queryByTestId('shortlist-drawer')).not.toBeInTheDocument();

    await user.click(shortlistButton);
    expect(shortlistButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('shortlist-drawer')).toHaveAttribute('data-count', '0');

    await user.click(screen.getByRole('button', { name: 'Close Shortlist' }));
    expect(shortlistButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('shortlist-drawer')).not.toBeInTheDocument();

    // Select a contractor from MapView and shortlist it in CompanyDrawer
    await user.click(screen.getByTestId('mock-select-first'));
    expect(screen.getByTestId('company-drawer')).toHaveAttribute(
      'data-orgnr',
      mockDataset.orgnr[0]
    );
    await user.click(screen.getByRole('button', { name: 'Add Shortlist' }));
    expect(shortlistButton).toHaveTextContent('1');
  });

  it('handles category and Sentral godkjenning filter state cleanly', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('data/mock-contractors.json')) {
          return new Response(JSON.stringify(mockDataset), { status: 200 });
        }
        return new Response(null, { status: 404 });
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toHaveAttribute('data-ready', 'true');
    });

    const expectedCat0Count = mockDataset.cat.filter((c) => c === 0).length;
    const expectedCat0SgCount = mockDataset.cat.filter(
      (c, idx) => c === 0 && hasFlag(mockDataset.flags[idx], FLAG_SENTRAL_GODKJENNING)
    ).length;

    await user.click(screen.getByRole('button', { name: 'Toggle Cat 0' }));

    await waitFor(() => {
      expect(screen.getByTestId('count-readout')).toHaveTextContent(`${expectedCat0Count}/50`);
    });
    expect(screen.getByTestId('map-view')).toHaveAttribute('data-categories', '0');

    await user.click(screen.getByRole('button', { name: 'Toggle SG' }));

    await waitFor(() => {
      expect(screen.getByTestId('count-readout')).toHaveTextContent(
        `${expectedCat0SgCount}/50`
      );
    });
    expect(screen.getByTestId('map-view')).toHaveAttribute('data-sg-only', 'true');

    await user.click(screen.getByRole('button', { name: 'Clear Categories' }));
    await user.click(screen.getByRole('button', { name: 'Toggle SG' }));

    await waitFor(() => {
      expect(screen.getByTestId('count-readout')).toHaveTextContent('50/50');
    });
    expect(screen.getByTestId('map-view')).toHaveAttribute('data-categories', '');
    expect(screen.getByTestId('map-view')).toHaveAttribute('data-sg-only', 'false');

    // Open FilterDrawer and apply extended filters (minTk, size, mva) + reset
    const filterBtn = screen.getByTestId('toggle-filter-drawer');
    await user.click(filterBtn);
    expect(screen.getByTestId('filter-drawer')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Min Tk 2' }));
    await user.click(screen.getByRole('button', { name: 'Size Medium' }));
    await user.click(screen.getByRole('button', { name: 'Toggle MVA' }));

    await waitFor(() => {
      expect(filterBtn).toHaveAttribute('data-active-count', '3');
    });
    expect(window.location.search).toContain('tk=2');
    expect(window.location.search).toContain('size=medium');
    expect(window.location.search).toContain('mva=1');

    await user.click(screen.getByRole('button', { name: 'Reset All Filters' }));
    await waitFor(() => {
      expect(screen.getByTestId('count-readout')).toHaveTextContent('50/50');
    });
    expect(filterBtn).toHaveAttribute('data-active-count', '0');

    await user.click(screen.getByRole('button', { name: 'Close Filter' }));
    expect(screen.queryByTestId('filter-drawer')).not.toBeInTheDocument();
  });

  it('bridges local worker search requests and handles dataset fetch errors with retry', async () => {
    const user = userEvent.setup();
    let shouldFail = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (shouldFail) {
          return new Response(null, { status: 500 });
        }
        if (String(input).endsWith('data/mock-contractors.json')) {
          return new Response(JSON.stringify(mockDataset), { status: 200 });
        }
        return new Response(null, { status: 404 });
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/HTTP 500/);

    shouldFail = false;
    await user.click(screen.getByRole('button', { name: /Prøv igjen/i }));

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toHaveAttribute('data-ready', 'true');
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Run Local Search' }));
    await waitFor(() => {
      expect(screen.getByTestId('company-drawer')).toBeInTheDocument();
    });
  });

  it('updates document.title dynamically, links to directory/guides, and copies share link', async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).endsWith('data/mock-contractors.json')) {
          return new Response(JSON.stringify(mockDataset), { status: 200 });
        }
        return new Response(null, { status: 404 });
      })
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('map-view')).toHaveAttribute('data-ready', 'true');
    });

    expect(document.title).toBe(
      'Norsk Entreprenørkart – Finn bygg-, anleggs- og håndverksbedrifter med Sentral godkjenning'
    );

    const footer = screen.getByRole('contentinfo');
    expect(footer.querySelector('a[href="/fag/"]')).toHaveTextContent('Fag & steder');
    expect(footer.querySelector('a[href="/guider/sentral-godkjenning/"]')).toHaveTextContent(
      'Guider'
    );

    await user.click(screen.getByRole('button', { name: 'Toggle Cat 0' }));
    await waitFor(() => {
      expect(document.title).toBe('Bygg & Totalentreprenør – Norsk Entreprenørkart');
    });

    await user.click(screen.getByTestId('mock-select-first'));
    await waitFor(() => {
      expect(document.title).toContain(mockDataset.name[0]);
      expect(document.title).toContain('Norsk Entreprenørkart');
    });

    const shareButton = screen.getByRole('button', { name: 'Kopier lenke til kartvisningen' });
    await user.click(shareButton);
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(window.location.href);
    });
    expect(screen.getByRole('button', { name: 'Kopiert!' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'EN' }));
    await waitFor(() => {
      expect(document.title).toContain('Norwegian Contractor Map');
    });
    expect(footer.querySelector('a[href="/fag/"]')).toHaveTextContent('Directory');
    expect(footer.querySelector('a[href="/guider/sentral-godkjenning/"]')).toHaveTextContent(
      'Guides'
    );
  });
});
