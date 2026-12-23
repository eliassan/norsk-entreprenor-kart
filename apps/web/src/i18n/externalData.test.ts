import { describe, expect, it } from 'vitest';
import {
  translateNaceDescription,
  translateOrgForm,
  translatePlaceObjectType,
} from './externalData.ts';

describe('externalData i18n helpers', () => {
  describe('translateOrgForm', () => {
    it('returns null when orgForm is missing or empty', () => {
      expect(translateOrgForm('en', null)).toBeNull();
      expect(translateOrgForm('en', undefined)).toBeNull();
      expect(translateOrgForm('en', {})).toBeNull();
      expect(translateOrgForm('no', { kode: '  ', beskrivelse: '' })).toBeNull();
    });

    it('preserves Norwegian code and description in "no" mode', () => {
      expect(
        translateOrgForm('no', {
          kode: 'BEDR',
          beskrivelse: 'Underenhet til næringsdrivende og offentlig forvaltning',
        })
      ).toBe('BEDR · Underenhet til næringsdrivende og offentlig forvaltning');
      expect(translateOrgForm('no', { kode: 'AS' })).toBe('AS');
    });

    it('translates known legal form codes in "en" mode', () => {
      expect(
        translateOrgForm('en', {
          kode: 'BEDR',
          beskrivelse: 'Underenhet til næringsdrivende og offentlig forvaltning',
        })
      ).toBe('BEDR · Sub-entity');
      expect(translateOrgForm('en', { kode: 'as', beskrivelse: 'Aksjeselskap' })).toBe(
        'as · Private limited company'
      );
      expect(translateOrgForm('en', { kode: 'ENK', beskrivelse: 'Enkeltpersonforetak' })).toBe(
        'ENK · Sole proprietorship'
      );
      expect(translateOrgForm('en', { kode: 'NUF' })).toBe(
        'NUF · Norwegian-registered foreign business'
      );
    });

    it('falls back to original description for unknown codes', () => {
      expect(translateOrgForm('en', { kode: 'ZZZ', beskrivelse: 'Ukjent form' })).toBe(
        'ZZZ · Ukjent form'
      );
      expect(translateOrgForm('en', { kode: 'ZZZ' })).toBe('ZZZ');
    });
  });

  describe('translateNaceDescription', () => {
    it('returns Norwegian description unchanged in "no" mode', () => {
      expect(translateNaceDescription('no', '43.221', 'Rørleggerarbeid')).toBe('Rørleggerarbeid');
    });

    it('translates dotted and undotted SN2007 and SN2025 construction codes in "en" mode', () => {
      expect(translateNaceDescription('en', '41.200', 'Oppføring av bygninger')).toBe(
        'Construction of residential and non-residential buildings'
      );
      expect(translateNaceDescription('en', '41.000', 'Oppføring av bygninger')).toBe(
        'Construction of residential and non-residential buildings'
      );
      expect(translateNaceDescription('en', '43221', 'Rørleggerarbeid')).toBe(
        'Plumbing installation'
      );
      expect(translateNaceDescription('en', '43.341', 'Malerarbeid')).toBe('Painting');
      expect(translateNaceDescription('en', '43.230', 'Installasjon av isoleringsmateriale')).toBe(
        'Installation of insulation'
      );
      expect(translateNaceDescription('en', '43.410', 'Taktekking')).toBe('Roofing activities');
    });

    it('disambiguates 43.910 between SN2007 roofing and SN2025 masonry', () => {
      expect(translateNaceDescription('en', '43.910', 'Takarbeid')).toBe('Roofing activities');
      expect(translateNaceDescription('en', '43.910', 'Murarbeid')).toBe('Masonry and bricklaying');
      expect(translateNaceDescription('en', '43.910', '')).toBe('Masonry and bricklaying');
    });

    it('falls back to original description for unknown codes', () => {
      expect(translateNaceDescription('en', '99.999', 'Ukjent næring')).toBe('Ukjent næring');
      expect(translateNaceDescription('en', null, 'Ukjent næring')).toBe('Ukjent næring');
    });
  });

  describe('translatePlaceObjectType', () => {
    it('returns raw value in "no" mode and handles empty values', () => {
      expect(translatePlaceObjectType('no', 'By')).toBe('By');
      expect(translatePlaceObjectType('en', null)).toBe('');
      expect(translatePlaceObjectType('en', '  ')).toBe('');
    });

    it('translates known Kartverket place types case-insensitively in "en" mode', () => {
      expect(translatePlaceObjectType('en', 'By')).toBe('City');
      expect(translatePlaceObjectType('en', 'kommune')).toBe('Municipality');
      expect(translatePlaceObjectType('en', 'BYGDELAG (BYGD)')).toBe('Village');
      expect(translatePlaceObjectType('en', 'Fylke')).toBe('County');
      expect(translatePlaceObjectType('en', 'Annen kulturdetalj')).toBe('Landmark');
    });

    it('falls back to raw Norwegian value for unknown types', () => {
      expect(translatePlaceObjectType('en', 'Sjelden terrengtype')).toBe('Sjelden terrengtype');
    });
  });
});
