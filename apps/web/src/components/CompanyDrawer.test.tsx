import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContractorRecord } from '@norsk-entreprenor-kart/shared';
import { fetchBrregDetail } from '../services/brreg.ts';
import { CompanyDrawer } from './CompanyDrawer.tsx';

vi.mock('../services/brreg.ts', () => ({
  fetchBrregDetail: vi.fn(),
  normalizeWebsiteUrl: () => null,
}));

const baseContractor: ContractorRecord = {
  index: 0,
  orgnr: '975022919',
  parentOrgnr: '912345678',
  name: 'Test Entreprenør Avd Anlegg',
  lat: 59.91,
  lon: 10.75,
  cat: 0,
  flags: 0,
  emp: 25,
  poststed: 'OSLO',
  sgSummary: null,
  isApproved: false,
  isApproxCoords: false,
  isMva: true,
  isBranch: true,
  isEnk: false,
};

describe('CompanyDrawer MVA status', () => {
  const originalMatchMedia = window.matchMedia;
  const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');

  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
    if (originalClipboardDescriptor) {
      Object.defineProperty(navigator, 'clipboard', originalClipboardDescriptor);
    } else {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
    window.history.replaceState(null, '', '/');
  });

  it('preserves parent-inherited MVA registration when a branch returns false from Brreg', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: baseContractor.orgnr,
      navn: baseContractor.name,
      registrertIMvaregisteret: false,
      antallAnsatte: 25,
      fetchedLive: true,
    });

    render(
      <CompanyDrawer
        contractor={{ ...baseContractor, isBranch: true, isMva: true }}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(fetchBrregDetail).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('Registrert')).toBeInTheDocument();
    expect(screen.queryByText('Ikke registrert')).not.toBeInTheDocument();
  });

  it('updates standalone entity MVA status when Brreg returns false', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: '912345678',
      navn: 'Standalone Entreprenør AS',
      registrertIMvaregisteret: false,
      antallAnsatte: 5,
      fetchedLive: true,
    });

    render(
      <CompanyDrawer
        contractor={{
          ...baseContractor,
          orgnr: '912345678',
          parentOrgnr: null,
          name: 'Standalone Entreprenør AS',
          isBranch: false,
          isMva: true,
        }}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Ikke registrert')).toBeInTheDocument();
    });
  });

  it('hides street address lines for ENK entities (via isEnk flag even for branches)', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: '975000002',
      navn: 'Ola Nordmann Snekker Avd',
      organisasjonsform: { kode: 'BEDR', beskrivelse: 'Underenhet' },
      beliggenhetsadresse: {
        adresse: ['Privatveien 42'],
        postnummer: '5700',
        poststed: 'VOSS',
      },
      fetchedLive: true,
    });

    render(
      <CompanyDrawer
        contractor={{
          ...baseContractor,
          orgnr: '975000002',
          name: 'Ola Nordmann Snekker Avd',
          poststed: 'VOSS',
          isBranch: true,
          isEnk: true,
        }}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('5700 VOSS')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Privatveien 42/)).not.toBeInTheDocument();
  });

  it('hides street address lines when live Brreg reports ENK orgForm', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: '912345679',
      navn: 'Kari Maler ENK',
      organisasjonsform: { kode: 'ENK', beskrivelse: 'Enkeltpersonforetak' },
      forretningsadresse: {
        adresse: ['Hjemmegata 7'],
        postnummer: '0155',
        poststed: 'OSLO',
      },
      fetchedLive: true,
    });

    render(
      <CompanyDrawer
        contractor={{
          ...baseContractor,
          orgnr: '912345679',
          parentOrgnr: null,
          name: 'Kari Maler ENK',
          isBranch: false,
          isEnk: false,
        }}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('0155 OSLO')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Hjemmegata 7/)).not.toBeInTheDocument();
  });

  it('keeps full street address for AS companies', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: '912345678',
      navn: 'Norsk Bygg AS',
      organisasjonsform: { kode: 'AS', beskrivelse: 'Aksjeselskap' },
      forretningsadresse: {
        adresse: ['Industriveien 10'],
        postnummer: '0155',
        poststed: 'OSLO',
      },
      fetchedLive: true,
    });

    render(
      <CompanyDrawer
        contractor={{
          ...baseContractor,
          orgnr: '912345678',
          parentOrgnr: null,
          name: 'Norsk Bygg AS',
          isBranch: false,
          isEnk: false,
        }}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Industriveien 10, 0155 OSLO')).toBeInTheDocument();
    });
  });

  const dispatchPointer = (
    target: HTMLElement,
    type: 'pointerdown' | 'pointermove' | 'pointerup',
    opts: { pointerId: number; clientX: number; clientY: number; pointerType?: string }
  ) => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: opts.clientX,
      clientY: opts.clientY,
      button: 0,
    });
    Object.defineProperty(event, 'pointerId', { value: opts.pointerId });
    Object.defineProperty(event, 'pointerType', { value: opts.pointerType ?? 'touch' });
    fireEvent(target, event);
  };

  it('closes on mobile when dragged down past threshold on the grab handle', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: baseContractor.orgnr,
      navn: baseContractor.name,
      fetchedLive: false,
    });
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const onClose = vi.fn();
    render(
      <CompanyDrawer
        contractor={baseContractor}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={onClose}
      />
    );
    await waitFor(() => expect(fetchBrregDetail).toHaveBeenCalledTimes(1));

    const handle = screen.getByTestId('company-drawer-drag-handle');
    dispatchPointer(handle, 'pointerdown', { pointerId: 1, clientX: 150, clientY: 100 });
    dispatchPointer(handle, 'pointermove', { pointerId: 1, clientX: 150, clientY: 260 });
    dispatchPointer(handle, 'pointerup', { pointerId: 1, clientX: 150, clientY: 260 });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on a short slow downward drag on mobile', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: baseContractor.orgnr,
      navn: baseContractor.name,
      fetchedLive: false,
    });
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn(() => ({
        matches: false,
        media: '',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const onClose = vi.fn();
    render(
      <CompanyDrawer
        contractor={baseContractor}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={onClose}
      />
    );
    await waitFor(() => expect(fetchBrregDetail).toHaveBeenCalledTimes(1));

    vi.useFakeTimers();
    const handle = screen.getByTestId('company-drawer-drag-handle');
    dispatchPointer(handle, 'pointerdown', { pointerId: 1, clientX: 150, clientY: 100 });
    vi.advanceTimersByTime(400);
    dispatchPointer(handle, 'pointermove', { pointerId: 1, clientX: 150, clientY: 130 });
    vi.advanceTimersByTime(400);
    dispatchPointer(handle, 'pointerup', { pointerId: 1, clientX: 150, clientY: 130 });
    vi.advanceTimersByTime(300);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('ignores drag-down gesture on desktop viewports', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: baseContractor.orgnr,
      navn: baseContractor.name,
      fetchedLive: false,
    });
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('min-width: 640px'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });

    const onClose = vi.fn();
    render(
      <CompanyDrawer
        contractor={baseContractor}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={onClose}
      />
    );
    await waitFor(() => expect(fetchBrregDetail).toHaveBeenCalledTimes(1));

    const handle = screen.getByTestId('company-drawer-drag-handle');
    dispatchPointer(handle, 'pointerdown', { pointerId: 1, clientX: 150, clientY: 100 });
    dispatchPointer(handle, 'pointermove', { pointerId: 1, clientX: 150, clientY: 280 });
    dispatchPointer(handle, 'pointerup', { pointerId: 1, clientX: 150, clientY: 280 });

    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders registry external links without a Google Maps link', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: baseContractor.orgnr,
      navn: baseContractor.name,
      fetchedLive: false,
    });

    render(
      <CompanyDrawer
        contractor={{ ...baseContractor, isApproved: true }}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => expect(fetchBrregDetail).toHaveBeenCalledTimes(1));

    expect(screen.getByRole('link', { name: 'Proff.no' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Brønnøysundregistrene' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'DiBK-registeret' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /google maps/i })).not.toBeInTheDocument();

    const hrefs = screen
      .getAllByRole('link')
      .map((el) => el.getAttribute('href') ?? '');
    expect(hrefs.some((href) => href.includes('google.com/maps'))).toBe(false);
  });

  it('copies a clean shareable company link centered on the contractor', async () => {
    window.history.replaceState(null, '', '/?lat=63.40000&lng=10.40000&z=8&cat=3&sg=1');
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: baseContractor.orgnr,
      navn: baseContractor.name,
      fetchedLive: false,
    });

    render(
      <CompanyDrawer
        contractor={baseContractor}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => expect(fetchBrregDetail).toHaveBeenCalledTimes(1));

    const shareButton = screen.getByRole('button', { name: 'Del firmalenke' });
    fireEvent.click(shareButton);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledTimes(1);
    });
    const copiedUrl = String(writeTextMock.mock.calls[0][0]);
    expect(copiedUrl).toContain(`org=${baseContractor.orgnr}`);
    expect(copiedUrl).toContain(`lat=${baseContractor.lat.toFixed(5)}`);
    expect(copiedUrl).toContain(`lng=${baseContractor.lon.toFixed(5)}`);
    expect(copiedUrl).toContain('z=14');
    expect(copiedUrl).not.toContain('cat=3');
    expect(copiedUrl).not.toContain('sg=1');
    expect(screen.getByRole('button', { name: 'Kopiert!' })).toBeInTheDocument();
  });

  it('translates Org. form, NACE description, and Brreg URL in EN while preserving DiBK areas in Norwegian', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: '975022919',
      navn: 'Nossum Rør AS',
      organisasjonsform: {
        kode: 'BEDR',
        beskrivelse: 'Underenhet til næringsdrivende og offentlig forvaltning',
      },
      naeringskode1: {
        kode: '43.221',
        beskrivelse: 'Rørleggerarbeid',
      },
      antallAnsatte: 12,
      registrertIMvaregisteret: true,
      fetchedLive: true,
    });

    const { rerender } = render(
      <CompanyDrawer
        contractor={{
          ...baseContractor,
          isApproved: true,
          sgSummary: {
            maxClass: 2,
            areas: ['UTF: Sanitærinstallasjoner (tk 2)'],
          },
        }}
        lang="en"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('BEDR · Sub-entity')).toBeInTheDocument();
    });

    expect(screen.getByText('— Plumbing installation')).toBeInTheDocument();
    expect(screen.getByText('Central approval')).toBeInTheDocument();
    expect(screen.getByText('Official Norwegian DiBK terms')).toBeInTheDocument();
    expect(screen.getByText('UTF: Sanitærinstallasjoner (tk 2)')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Brønnøysundregistrene' })
    ).toHaveAttribute('href', 'https://virksomhet.brreg.no/en/oppslag/enheter/912345678');

    rerender(
      <CompanyDrawer
        contractor={{
          ...baseContractor,
          isApproved: true,
          sgSummary: {
            maxClass: 2,
            areas: ['UTF: Sanitærinstallasjoner (tk 2)'],
          },
        }}
        lang="no"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    expect(screen.queryByText('Official Norwegian DiBK terms')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Brønnøysundregistrene' })
    ).toHaveAttribute('href', 'https://virksomhet.brreg.no/nb/oppslag/enheter/912345678');
  });

  it('translates AS Org. form and SN2025 41.000 NACE description in EN', async () => {
    vi.mocked(fetchBrregDetail).mockResolvedValue({
      orgnr: '912345678',
      navn: 'Norsk Bygg AS',
      organisasjonsform: {
        kode: 'AS',
        beskrivelse: 'Aksjeselskap',
      },
      naeringskode1: {
        kode: '41.000',
        beskrivelse: 'Oppføring av bygninger',
      },
      fetchedLive: true,
    });

    render(
      <CompanyDrawer
        contractor={{
          ...baseContractor,
          orgnr: '912345678',
          parentOrgnr: null,
          isBranch: false,
        }}
        lang="en"
        isShortlisted={false}
        onToggleShortlist={() => {}}
        onClose={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('AS · Private limited company')).toBeInTheDocument();
    });
    expect(
      screen.getByText('— Construction of residential and non-residential buildings')
    ).toBeInTheDocument();
  });
});
