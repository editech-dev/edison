import { describe, it, expect } from 'vitest';
import {
  sidebarExpertise,
  SIDEBAR_CATEGORIES,
  SIDEBAR_ITEMS,
} from './ProfessionalCvPdf';
import cvProfile from '@/data/cv-profile.json';

describe('sidebarExpertise', () => {
  it('keeps the first categories in order, each trimmed to its first items', () => {
    const categories = Array.from({ length: 6 }, (_, c) => ({
      name: `Category ${c}`,
      items: Array.from({ length: 5 }, (_, i) => `Item ${c}.${i}`),
    }));

    const result = sidebarExpertise(categories);

    expect(result).toHaveLength(SIDEBAR_CATEGORIES);
    expect(result.map((category) => category.name)).toEqual([
      'Category 0', 'Category 1', 'Category 2', 'Category 3',
    ]);
    result.forEach((category, c) => {
      expect(category.items).toEqual(categories[c].items.slice(0, SIDEBAR_ITEMS));
    });
  });

  it('does not invent items for short categories', () => {
    expect(sidebarExpertise([{ name: 'Only', items: ['One'] }])).toEqual([
      { name: 'Only', items: ['One'] },
    ]);
  });

  it('shows the cybersecurity block on the PDF sidebar in both languages', () => {
    for (const [categories, name] of [
      [cvProfile.skills.categories_es, 'Ciberseguridad'],
      [cvProfile.skills.categories_en, 'Cybersecurity'],
    ] as const) {
      const cyber = sidebarExpertise([...categories]).find((category) => category.name === name);
      expect(cyber?.items).toHaveLength(3);
    }
  });
});
