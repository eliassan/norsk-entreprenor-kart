import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  beforeEach(() => {
    vi.resetAllMocks();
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
});
