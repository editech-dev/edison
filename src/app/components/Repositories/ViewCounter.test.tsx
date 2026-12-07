import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ViewCounter, { generateVisitorId } from './ViewCounter';

describe('ViewCounter Component', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    // Clear cookies
    document.cookie = 'uniqueId=; max-age=0; path=/;';
  });

  it('renders initial views count formatted correctly', () => {
    render(<ViewCounter slug="test-repo" initialViews={1500} />);
    expect(screen.getByText('1.5K')).toBeInTheDocument();
  });

  it('calls fetch to track view when trackView is true', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ views: 1501 }),
    });
    vi.stubGlobal('fetch', mockFetch);

    render(<ViewCounter slug="test-repo" initialViews={1500} trackView={true} />);

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/views/test-repo',
        expect.objectContaining({ method: 'POST' })
      );
      expect(screen.getByText('1.5K')).toBeInTheDocument(); // Displays original or updated
    });
  });

  it('sends a new UUID v4 as uniqueId when the visitor has no cookie', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ views: 1501 }),
    });
    vi.stubGlobal('fetch', mockFetch);

    render(<ViewCounter slug="test-repo" initialViews={1500} trackView={true} />);

    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const { uniqueId } = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(uniqueId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('builds a UUID v4 with getRandomValues when randomUUID is unavailable (non-secure context)', () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      const ids = new Set(Array.from({ length: 50 }, () => generateVisitorId()));
      expect(ids.size).toBe(50);
      for (const id of ids) {
        expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      }
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
    }
  });

  it('reuses the uniqueId stored in the cookie', async () => {
    document.cookie = 'uniqueId=existing-visitor-id; path=/';
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ views: 1501 }),
    });
    vi.stubGlobal('fetch', mockFetch);

    render(<ViewCounter slug="test-repo" initialViews={1500} trackView={true} />);

    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    expect(JSON.parse(mockFetch.mock.calls[0][1].body)).toEqual({ uniqueId: 'existing-visitor-id' });
  });

  it('displays a dash when view tracking fails', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new Error('Network error'));
    vi.stubGlobal('fetch', mockFetch);

    render(<ViewCounter slug="test-repo" initialViews={1500} trackView={true} />);

    await waitFor(() => {
      expect(screen.getByText('-')).toBeInTheDocument();
    });
  });

  it('announces the error as text, in the page language', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    render(<ViewCounter slug="test-repo" initialViews={1500} trackView={true} language="es" />);

    expect(await screen.findByRole('status')).toHaveTextContent('No se pudo actualizar el contador de vistas.');
  });

  it('formats the count for the page language', () => {
    const es = render(<ViewCounter slug="test-repo" initialViews={1500} language="es" />);
    expect(es.container.textContent).toContain(`${Intl.NumberFormat('es-CO', { notation: 'compact' }).format(1500)} vistas`);
    es.unmount();
    const en = render(<ViewCounter slug="test-repo" initialViews={1500} language="en" />);
    expect(en.container.textContent).toContain('1.5K views');
  });
});
