import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import LanguageToggle from './LanguageToggle';

describe('LanguageToggle', () => {
  it('is a labelled group that exposes the selected language', () => {
    render(<LanguageToggle currentLang="en" onChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Language / Idioma' })).toBeInTheDocument();
    // The accessible name keeps the visible text (WCAG 2.5.3) and adds the full language name.
    expect(screen.getByRole('button', { name: /^ES\W+Español$/ })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: /^EN\W+English$/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('reports the chosen language', () => {
    const onChange = vi.fn();
    render(<LanguageToggle currentLang="en" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /^ES/ }));
    expect(onChange).toHaveBeenCalledWith('es');
  });
});
