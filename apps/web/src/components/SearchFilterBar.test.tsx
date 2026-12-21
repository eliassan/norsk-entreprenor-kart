import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalSearchHit, PlaceSearchResult, SearchFilterBarProps } from '../types/contracts.ts';
import { searchGeonorge } from '../services/geonorge.ts';
import { SearchFilterBar } from './SearchFilterBar.tsx';

vi.mock('../services/geonorge.ts', () => ({
  searchGeonorge: vi.fn(),
}));

const contractorHit: LocalSearchHit = {
  index: 0,
  orgnr: '912345678',
  name: 'Nord Bygg AS',
  poststed: 'OSLO',
  cat: 0,
  lat: 59.91,
  lon: 10.75,
  isApproved: true,
};

const placeHit: PlaceSearchResult = {
  id: 'place-1',
  kind: 'place',
  label: 'Oslo',
  subtitle: 'Oslo kommune',
  lat: 59.9139,
  lon: 10.7522,
  zoom: 12,
};

function renderSearchBar(overrides: Partial<SearchFilterBarProps> = {}) {
  const props: SearchFilterBarProps = {
    lang: 'no',
    categories: [],
    sgOnly: false,
    filteredCount: 10,
    totalCount: 10,
    onToggleCategory: vi.fn(),
    onClearCategories: vi.fn(),
    onToggleSgOnly: vi.fn(),
    onLocalSearch: vi.fn().mockResolvedValue([contractorHit]),
    onSelectPlace: vi.fn(),
    onSelectLocalHit: vi.fn(),
    onLocateMe: vi.fn(),
    ...overrides,
  };

  const utils = render(<SearchFilterBar {...props} />);
  return { ...utils, props };
}

describe('SearchFilterBar selection focus handling', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(searchGeonorge).mockResolvedValue([]);
  });

  it('blurs the search input and closes the dropdown when clicking a contractor option', async () => {
    const user = userEvent.setup();
    const { props } = renderSearchBar();

    const input = screen.getByRole('combobox');
    await user.type(input, 'Nord');
    expect(input).toHaveFocus();

    const option = await screen.findByRole('option', { name: /Nord Bygg AS/i });
    await user.click(option);

    expect(props.onSelectLocalHit).toHaveBeenCalledTimes(1);
    expect(props.onSelectLocalHit).toHaveBeenCalledWith(contractorHit);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(input).not.toHaveFocus();
    });
  });

  it('blurs the search input and closes the dropdown when selecting a contractor with Enter', async () => {
    const user = userEvent.setup();
    const { props } = renderSearchBar();

    const input = screen.getByRole('combobox');
    await user.type(input, 'Nord');
    expect(input).toHaveFocus();

    await screen.findByRole('option', { name: /Nord Bygg AS/i });
    await user.keyboard('{Enter}');

    expect(props.onSelectLocalHit).toHaveBeenCalledTimes(1);
    expect(props.onSelectLocalHit).toHaveBeenCalledWith(contractorHit);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(input).not.toHaveFocus();
    });
  });

  it('blurs the search input and closes the dropdown when clicking a place option', async () => {
    const user = userEvent.setup();
    vi.mocked(searchGeonorge).mockResolvedValue([placeHit]);
    const { props } = renderSearchBar({
      onLocalSearch: vi.fn().mockResolvedValue([]),
    });

    const input = screen.getByRole('combobox');
    await user.type(input, 'Oslo');
    expect(input).toHaveFocus();

    const option = await screen.findByRole('option', { name: /Oslo/i });
    await user.click(option);

    expect(props.onSelectPlace).toHaveBeenCalledTimes(1);
    expect(props.onSelectPlace).toHaveBeenCalledWith(placeHit);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(input).not.toHaveFocus();
    });
  });
});
