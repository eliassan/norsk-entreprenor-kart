import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ContractorRecord } from '@norsk-entreprenor-kart/shared';
import { OverlapPopover } from './OverlapPopover.tsx';

function makeContractor(overrides: Partial<ContractorRecord>): ContractorRecord {
  return {
    index: 0,
    orgnr: '912345678',
    parentOrgnr: null,
    name: 'Test Entreprenør AS',
    lat: 59.91,
    lon: 10.75,
    cat: 0,
    flags: 0,
    emp: 10,
    poststed: 'OSLO',
    sgSummary: null,
    isApproved: false,
    isMva: true,
    isBranch: false,
    isApproxCoords: false,
    isEnk: false,
    ...overrides,
  };
}

describe('OverlapPopover', () => {
  it('shows exact-location heading when contractors have exact coordinates', () => {
    const contractors = [
      makeContractor({ orgnr: '900000001', name: 'Bygg A AS' }),
      makeContractor({ orgnr: '900000002', name: 'Bygg B AS' }),
    ];

    render(
      <OverlapPopover
        contractors={contractors}
        position={{ x: 200, y: 200 }}
        lang="no"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: '2 entreprenører på samme sted' })).toBeInTheDocument();
    expect(screen.queryByText(/postnummerområde/i)).not.toBeInTheDocument();
  });

  it('shows postal-area heading, subtitle, and ENK badge when all contractors are approximate in one poststed', () => {
    const contractors = [
      makeContractor({
        orgnr: '900000001',
        name: 'Ola Snekker ENK',
        isApproxCoords: true,
        isEnk: true,
        poststed: 'OSLO',
      }),
      makeContractor({
        orgnr: '900000002',
        name: 'Kari Maler AS',
        isApproxCoords: true,
        isEnk: false,
        poststed: 'OSLO',
      }),
    ];

    render(
      <OverlapPopover
        contractors={contractors}
        position={{ x: 200, y: 200 }}
        lang="no"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: '2 entreprenører i OSLO' })).toBeInTheDocument();
    expect(screen.getByText('Omtrentlig plassering (postnummerområde)')).toBeInTheDocument();
    expect(screen.getByText('ENK')).toBeInTheDocument();
  });

  it('shows a truncation footer when totalCount exceeds the loaded list length', () => {
    const contractors = [
      makeContractor({
        orgnr: '900000001',
        name: 'Nord Bygg ENK',
        isApproxCoords: true,
        isEnk: true,
        poststed: 'BERGEN',
      }),
      makeContractor({
        orgnr: '900000002',
        name: 'Vest Tak AS',
        isApproxCoords: true,
        poststed: 'BERGEN',
      }),
    ];

    render(
      <OverlapPopover
        contractors={contractors}
        position={{ x: 200, y: 200 }}
        lang="en"
        totalCount={125}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByRole('heading', { name: '125 contractors in BERGEN' })).toBeInTheDocument();
    expect(screen.getByText('Showing 2 of 125')).toBeInTheDocument();
  });

  it('localizes approved and sole proprietor badges in EN and NO', () => {
    const contractors = [
      makeContractor({
        orgnr: '900000001',
        name: 'Ola Snekker ENK',
        isEnk: true,
        isApproved: true,
        sgSummary: { maxClass: 2, areas: [] },
      }),
      makeContractor({
        orgnr: '900000002',
        name: 'Bygg B AS',
      }),
    ];

    const { rerender } = render(
      <OverlapPopover
        contractors={contractors}
        position={{ x: 200, y: 200 }}
        lang="en"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Central approval · Class 2')).toBeInTheDocument();
    expect(screen.getByText('Sole prop.')).toBeInTheDocument();

    rerender(
      <OverlapPopover
        contractors={contractors}
        position={{ x: 200, y: 200 }}
        lang="no"
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText('Sentral godkjenning · tk 2')).toBeInTheDocument();
    expect(screen.getByText('ENK')).toBeInTheDocument();
  });
});
