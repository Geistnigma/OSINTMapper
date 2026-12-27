import { describe, it, expect, vi } from 'vitest';

vi.mock('@prisma/client', () => ({ PrismaClient: class {} }));
const { normaliserConfig, contenuConforme, reportDir, reportFileName } = await import('./reports.js');

describe('rapports', () => {
  it('vérifie le contenu sur les octets, pas sur le format annoncé', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    expect(contenuConforme(Buffer.from('%PDF-1.3'), 'PDF')).toBe(true);
    expect(contenuConforme(png, 'PNG')).toBe(true);
    expect(contenuConforme(png, 'PDF')).toBe(false);
    expect(contenuConforme(Buffer.from('<html>'), 'PDF')).toBe(false);
    expect(contenuConforme(Buffer.from('<!DOCTYPE html>\n<html>'), 'HTML')).toBe(true);
    expect(contenuConforme(png, 'HTML')).toBe(false);
  });

  it('refuse un identifiant qui sortirait du répertoire', () => {
    expect(() => reportDir('../cases')).toThrow();
    expect(() => reportFileName('../../x', 'PDF')).toThrow();
  });

  it('ne conserve de la configuration que les champs connus et bornés', () => {
    const c = normaliserConfig({ sections: { cover: false, intrus: true }, filters: { categories: ['person', 4, '<b>'] }, analystNotes: 'x'.repeat(30000), autre: 1 });
    expect(c.sections.cover).toBe(false);
    expect(c.sections).not.toHaveProperty('intrus');
    expect(c.filters).toEqual({ categories: ['person'], statuses: [] });
    expect(c.analystNotes).toHaveLength(20000);
    expect(c).not.toHaveProperty('autre');
    expect(normaliserConfig(null).sections.timeline).toBe(true);
  });
});
