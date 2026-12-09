import { describe, it, expect } from 'vitest';
import { detectLanguageLocal } from './language';

describe('detectLanguageLocal', () => {
  it('recognises Spanish and English READMEs without AI', () => {
    expect(detectLanguageLocal('Laboratorio de pentesting con Kali en Docker para practicar la seguridad de las redes.')).toBe('es');
    expect(detectLanguageLocal('A Docker lab for practicing the security of networks with Kali.')).toBe('en');
  });

  it('defaults to English when there are no clues', () => {
    expect(detectLanguageLocal('')).toBe('en');
    expect(detectLanguageLocal('npm install && npm test')).toBe('en');
  });
});
