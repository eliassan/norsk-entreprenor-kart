import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VIEWPORT } from '../types/contracts.ts';
import { parseUrlState, serializeUrlState, useUrlState } from './useUrlState.ts';

describe('parseUrlState', () => {
  it('falls back to defaults for empty or invalid parameters', () => {
    expect(parseUrlState('')).toEqual({
      ...DEFAULT_VIEWPORT,
      categories: [],
      sgOnly: false,
      minTk: null,
      size: 'all',
      mvaOnly: false,
      org: null,
    });

    expect(
      parseUrlState('?lat=999&lng=abc&z=99&cat=99,foo&sg=0&tk=9&size=bad&org=12345')
    ).toEqual({
      ...DEFAULT_VIEWPORT,
      categories: [],
      sgOnly: false,
      minTk: null,
      size: 'all',
      mvaOnly: false,
      org: null,
    });
  });

  it('requires both lat and lng to be valid together', () => {
    expect(parseUrlState('?lat=59.91&z=11')).toEqual({
      ...DEFAULT_VIEWPORT,
      z: 11,
      categories: [],
      sgOnly: false,
      minTk: null,
      size: 'all',
      mvaOnly: false,
      org: null,
    });
  });

  it('parses valid coordinates, categories (numeric or key), sg/tk/size/mva flags, and 9-digit orgnr', () => {
    expect(
      parseUrlState(
        '?lat=59.91387&lng=10.75225&z=12&cat=5,0,5,electrical&tk=2&size=medium&mva=1&org=913757463'
      )
    ).toEqual({
      lat: 59.91387,
      lng: 10.75225,
      z: 12,
      categories: [0, 3, 5],
      sgOnly: true,
      minTk: 2,
      size: 'medium',
      mvaOnly: true,
      org: '913757463',
    });
  });
});

describe('serializeUrlState', () => {
  it('omits default viewport and empty filters', () => {
    expect(
      serializeUrlState({
        ...DEFAULT_VIEWPORT,
        categories: [],
        sgOnly: false,
        minTk: null,
        size: 'all',
        mvaOnly: false,
        org: null,
      })
    ).toBe('');
  });

  it('serializes non-default state cleanly', () => {
    expect(
      serializeUrlState({
        lat: 60.3912634,
        lng: 5.3220544,
        z: 11.5,
        categories: [4, 1],
        sgOnly: true,
        minTk: 3,
        size: 'large',
        mvaOnly: true,
        org: '917103801',
      })
    ).toBe('?lat=60.39126&lng=5.32205&z=11.5&cat=1%2C4&sg=1&tk=3&size=large&mva=1&org=917103801');
  });
});

describe('useUrlState', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('initializes from window.location.search', () => {
    window.history.replaceState(
      null,
      '',
      '/?lat=63.4305&lng=10.3951&z=10&cat=0,2&sg=1&org=938333572'
    );

    const { result } = renderHook(() => useUrlState());

    expect(result.current.urlState).toEqual({
      lat: 63.4305,
      lng: 10.3951,
      z: 10,
      categories: [0, 2],
      sgOnly: true,
      minTk: null,
      size: 'all',
      mvaOnly: false,
      org: '938333572',
    });
  });

  it('uses replaceState for viewport and filter updates and pushState for org changes', () => {
    const replaceSpy = vi.spyOn(window.history, 'replaceState');
    const pushSpy = vi.spyOn(window.history, 'pushState');

    const { result } = renderHook(() => useUrlState());

    act(() => {
      result.current.setViewport({ lat: 59.91387, lng: 10.75225, z: 12 });
    });
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(pushSpy).not.toHaveBeenCalled();
    expect(window.location.search).toContain('lat=59.91387');

    act(() => {
      result.current.setCategories([3, 0]);
      result.current.setMinTk(2);
      result.current.setSize('small');
      result.current.setMvaOnly(true);
    });
    expect(replaceSpy).toHaveBeenCalledTimes(5);
    expect(pushSpy).not.toHaveBeenCalled();
    expect(window.location.search).toContain('cat=0%2C3');
    expect(window.location.search).toContain('sg=1');
    expect(window.location.search).toContain('tk=2');
    expect(window.location.search).toContain('size=small');
    expect(window.location.search).toContain('mva=1');

    act(() => {
      result.current.resetFilters();
    });
    expect(result.current.urlState.categories).toEqual([]);
    expect(result.current.urlState.sgOnly).toBe(false);
    expect(result.current.urlState.minTk).toBeNull();
    expect(result.current.urlState.size).toBe('all');
    expect(result.current.urlState.mvaOnly).toBe(false);

    act(() => {
      result.current.setSelectedOrg('913757463');
    });
    expect(pushSpy).toHaveBeenCalledTimes(1);
    expect(window.location.search).toContain('org=913757463');

    // No-op when setting identical org
    act(() => {
      result.current.setSelectedOrg('913757463');
    });
    expect(pushSpy).toHaveBeenCalledTimes(1);
  });

  it('syncs state on popstate without pushing extra history entries', () => {
    const pushSpy = vi.spyOn(window.history, 'pushState');
    const { result } = renderHook(() => useUrlState());

    act(() => {
      result.current.setSelectedOrg('913757463');
    });
    expect(result.current.urlState.org).toBe('913757463');
    expect(pushSpy).toHaveBeenCalledTimes(1);

    // Simulate browser Back restoring URL without org
    window.history.replaceState(null, '', '/?lat=60&lng=10&z=9');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(result.current.urlState).toEqual({
      lat: 60,
      lng: 10,
      z: 9,
      categories: [],
      sgOnly: false,
      minTk: null,
      size: 'all',
      mvaOnly: false,
      org: null,
    });
    expect(pushSpy).toHaveBeenCalledTimes(1);
  });
});
