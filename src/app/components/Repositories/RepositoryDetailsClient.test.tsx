import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import RepositoryDetailsClient from './RepositoryDetailsClient';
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
});
