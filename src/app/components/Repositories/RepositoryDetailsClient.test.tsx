import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import RepositoryDetailsClient, { readmeHref } from './RepositoryDetailsClient';
import type { BilingualRepository } from '@/app/utils/github';

const README = [
  '# Demo',
  '',
  'Intro paragraph.',
  '| Category | Components |',
  '| :--- | :--- |',
  '| Java | OpenJDK |',
  '',
  '~~old~~ text',
  '',
  '- [x] done',
  '- [ ] pending',
  '',
  '![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)',
].join('\n');

const repo: BilingualRepository = {
  id: 1,
  name: 'demo',
  html_url: 'https://github.com/owner/demo',
  description: 'Demo repository',
  language: 'TypeScript',
  stargazers_count: 0,
  updated_at: '',
  originalLanguage: 'en',
  es: { description: 'Repositorio demo', readme: README },
  en: { description: 'Demo repository', readme: README },
};

describe('RepositoryDetailsClient README', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ views: 1 }) }));
    localStorage.setItem('preferred-language', 'en');
  });

  it('renders GitHub-flavoured markdown: tables, strikethrough and task lists', () => {
    const { container } = render(<RepositoryDetailsClient repoDetails={repo} initialViews={0} />);

    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Category' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'OpenJDK' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Scrollable table' })).toBeInTheDocument();
    expect(container.querySelector('del')?.textContent).toBe('old');
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(2);
    expect(container.textContent).not.toContain('| :--- |');
  });

  it('never leaks the markdown `node` prop to the DOM, images included', () => {
    const { container } = render(<RepositoryDetailsClient repoDetails={repo} initialViews={0} />);

    expect(screen.getByRole('img', { name: 'License: MIT' })).toBeInTheDocument();
    expect(container.querySelectorAll('[node]')).toHaveLength(0);
  });

  // Excerpt of the vortex-one README: GitHub alerts and links relative to the repository.
  const VORTEX = [
    '[![License](https://img.shields.io/badge/License-Apache%202.0-orange)](NOTICE)',
    '',
    '> [!NOTE]',
    '> Tor runs embedded in the app.',
    '',
    '> [!WARNING]',
    '> Root is not required.',
    '',
    '> A normal quote.',
    '',
    '[Developer Guide](DEVELOPER.md) · [Docs](./docs/setup.md#install) · [Top](#demo) · [Site](https://editech.dev)',
    '',
    '![Shot](docs/images/tv/device1.png)',
  ].join('\n');
  const vortex = (extra: Partial<BilingualRepository> = {}): BilingualRepository => ({
    ...repo,
    name: 'vortex-one',
    en: { description: 'Vortex', readme: VORTEX },
    es: { description: 'Vortex', readme: VORTEX },
    ...extra,
  });

  it('shows GitHub alerts as titled notes without the literal marker', () => {
    const { container } = render(<RepositoryDetailsClient repoDetails={vortex()} initialViews={0} />);

    const notes = screen.getAllByRole('note');
    expect(notes).toHaveLength(2);
    expect(notes[0]).toHaveTextContent(/^Note\s*Tor runs embedded in the app\.$/);
    expect(notes[1]).toHaveTextContent(/^Warning/);
    expect(container.textContent).not.toMatch(/\[!(NOTE|WARNING)\]/);
    expect(container.querySelectorAll('blockquote')).toHaveLength(1); // the normal quote stays a quote
    expect(container.querySelectorAll('[data-alert]')).toHaveLength(0); // no tagged quote left unrendered
  });

  it('points relative README links to the file on GitHub, keeping anchors and absolute links', () => {
    render(<RepositoryDetailsClient repoDetails={vortex()} initialViews={0} />);

    const blob = 'https://github.com/editech-dev/vortex-one/blob/main';
    expect(screen.getByRole('link', { name: 'License' })).toHaveAttribute('href', `${blob}/NOTICE`);
    expect(screen.getByRole('link', { name: 'Developer Guide' })).toHaveAttribute('href', `${blob}/DEVELOPER.md`);
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', `${blob}/docs/setup.md#install`);
    expect(screen.getByRole('link', { name: 'Top' })).toHaveAttribute('href', '#demo');
    expect(screen.getByRole('link', { name: 'Site' })).toHaveAttribute('href', 'https://editech.dev');
  });

  it('uses the repository default branch for relative images and links', () => {
    render(<RepositoryDetailsClient repoDetails={vortex({ default_branch: 'master' })} initialViews={0} />);

    expect(screen.getByRole('link', { name: 'License' })).toHaveAttribute('href', 'https://github.com/editech-dev/vortex-one/blob/master/NOTICE');
    expect(screen.getByRole('img', { name: 'Shot' })).toHaveAttribute('src', 'https://raw.githubusercontent.com/editech-dev/vortex-one/master/docs/images/tv/device1.png');
  });

  it('readmeHref resolves root and parent paths and leaves other schemes alone', () => {
    expect(readmeHref('/LICENSE', 'o', 'r', 'main')).toBe('https://github.com/o/r/blob/main/LICENSE');
    expect(readmeHref('../README.md', 'o', 'r', 'main')).toBe('https://github.com/o/r/blob/main/README.md');
    expect(readmeHref('mailto:a@b.c', 'o', 'r', 'main')).toBe('mailto:a@b.c');
    expect(readmeHref(undefined, 'o', 'r', 'main')).toBeUndefined();
  });
});
