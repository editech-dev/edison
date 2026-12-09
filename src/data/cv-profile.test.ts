import { describe, it, expect } from 'vitest';
import cvProfile from './cv-profile.json';

const { categories_es, categories_en } = cvProfile.skills;

const allSkills = (categories: { items: string[] }[]) =>
  categories.flatMap((category) => category.items).join(' | ');

describe('cv-profile skills', () => {
  it('lists cybersecurity as its own fourth category in both languages', () => {
    expect(categories_es[3].name).toBe('Ciberseguridad');
    expect(categories_en[3].name).toBe('Cybersecurity');
  });

  it('covers pentesting, vulnerability assessment, DevSecOps and physical/network security', () => {
    const [pentest, devsecops, physical] = categories_es[3].items;
    expect(pentest).toMatch(/Pentesting, hacking ético y análisis de vulnerabilidades/);
    expect(devsecops).toMatch(/^DevSecOps y desarrollo seguro/);
    expect(physical).toMatch(/^Seguridad física y redes/);

    const [pentestEn, devsecopsEn, physicalEn] = categories_en[3].items;
    expect(pentestEn).toMatch(/ethical hacking & vulnerability assessment/);
    expect(devsecopsEn).toMatch(/^DevSecOps & secure development/);
    expect(physicalEn).toMatch(/^Physical & network security/);
  });

  it('keeps Spanish and English categories aligned', () => {
    expect(categories_es).toHaveLength(categories_en.length);
    categories_es.forEach((category, index) => {
      expect(category.items).toHaveLength(categories_en[index].items.length);
    });
  });

  it('does not lose any security or networking tool', () => {
    const tools = [
      'Kali Linux', 'Nmap', 'Metasploit', 'Wireshark', 'Nessus', 'OpenVAS', 'AppSec', 'DevSecOps',
      'Milestone', 'Genetec', 'Securos', 'Avigilon', 'C•CURE 9000', 'BioStar',
      'Cisco', 'HP', 'Ubiquiti', 'Redline', 'Alvarion',
    ];
    for (const skills of [allSkills(categories_es), allSkills(categories_en)]) {
      for (const tool of tools) expect(skills).toContain(tool);
    }
  });

  it('never presents Edison with the Spanish title «ingeniero» nor names excluded institutions', () => {
    const profileText = JSON.stringify(cvProfile).toLowerCase();
    expect(profileText).not.toContain('ingeniero');
    expect(profileText).not.toContain('pascual');
  });
});
