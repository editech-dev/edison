import React from 'react';
import { render } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.mock('./particles.module.css', () => ({ default: { 'shell-code-rain-background': 'bg' } }));

import Particles from './particles';

const setReducedMotion = (reduce: boolean) =>
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: reduce && query.includes('reduce'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));

describe('Particles background', () => {
  let raf: ReturnType<typeof vi.fn>;
  let caf: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    raf = vi.fn(() => 42);
    caf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('does not start the animation loop when the visitor prefers reduced motion', () => {
    setReducedMotion(true);
    render(<Particles />);
    expect(raf).not.toHaveBeenCalled();
  });

  it('animates otherwise and cancels the loop when unmounted', () => {
    setReducedMotion(false);
    const { unmount } = render(<Particles />);
    expect(raf).toHaveBeenCalled();
    unmount();
    expect(caf).toHaveBeenCalledWith(42);
  });
});
