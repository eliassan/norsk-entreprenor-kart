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
});
