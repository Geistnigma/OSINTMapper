/**
 * Le rapport PDF, généré pour de vrai et relu dans ses octets.
 *
 * L'export a échoué à chaque appel sur une expression régulière invalide, sans
 * qu'aucun test ne l'exécute : le premier cas ci-dessous suffit à l'attraper.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('html2canvas', () => ({ default: vi.fn() }));

const { exporterPdf } = await import('./exportPdf.js');
const { configParDefaut } = await import('./rapport.js');
const { themes } = await import('./theme.jsx');

const entities = Array.from({ length: 80 }, (_, i) => ({
  id: `e${i}`, type: i % 2 ? 'email' : 'person', subtype: i % 2 ? 'email_gmail' : 'person_male',
  label: `ENT${i}`, metadata: { status: i ? 'unverified' : 'confirmed' },
}));
const links = [{ id: 'l', from: 'e0', to: 'e2', type: 'related', confidence: 50 }];
const timeline = [{ timestamp: '2026-01-01T00:00:00Z', action: 'Creation', user: 'x' }];

async function generer(config, titre = 'Mon rapport') {
  const blob = await exporterPdf({ entities, links, timeline, caseInfo: { title: 'Cas' }, theme: themes.dark, titre, config });
  const texte = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsText(blob, 'latin1'); });
  return { texte, pages: (texte.match(/\/Type \/Page\b(?!s)/g) || []).length, liens: (texte.match(/\/Subtype \/Link/g) || []).length };
}
const seulement = (...ids) => {
  const c = configParDefaut();
  for (const k of Object.keys(c.sections)) c.sections[k] = ids.includes(k);
  return c;
};

describe('exporterPdf', () => {
  it('sans configuration, produit le rapport complet', async () => {
    const { texte, pages, liens } = await generer(null);
    expect(texte.startsWith('%PDF-')).toBe(true);
    expect(texte).toContain('rapports.sommaire');
    expect(liens).toBe(5);                 // garde, résumé, fiches, liens, timeline
    expect(pages).toBeLessThan(20);        // 80 fiches courtes, enchaînées et non une par page
  });

  it('ne génère que les sections cochées', async () => {
    const { pages, liens } = await generer(seulement('linksTable'));
    expect(pages).toBe(1);                 // sommaire et tableau à la suite, sans page vierge
    expect(liens).toBe(1);
  });

  it('applique les filtres et imprime les notes', async () => {
    const c = seulement('entitySheets');
    c.filters.statuses = ['confirmed'];
    c.analystNotes = 'Conclusion – l’hypothèse 🔎 tient…';
    const { texte, pages } = await generer(c);
    expect(pages).toBe(1);                 // sommaire, notes et une fiche tiennent ensemble
    expect(texte).toContain('ENT0');
    expect(texte).not.toContain('ENT2');
    expect(texte).toContain('tient');
  });

  it('incorpore la photo dans la fiche, et signale celle qui manque', async () => {
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const avec = (url) => [{ ...entities[0], metadata: { photo: url } }];
    const photos = new Map([['/api/uploads/a.png', { data: png, w: 1, h: 1 }]]);
    const lire = async (url) => {
      const blob = await exporterPdf({ entities: avec(url), theme: themes.dark, config: seulement('entitySheets'), photos });
      return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsText(blob, 'latin1'); });
    };
    const presente = await lire('/api/uploads/a.png');
    expect(presente).toContain('/Subtype /Image');
    expect(presente).not.toContain('photoIndisponible');
    expect(await lire('/api/uploads/perdue.png')).toContain('photoIndisponible');
  });

  it('en compact, omet les fiches sans détail - sauf si la synthèse est décochée', async () => {
    const riche = { ...entities[0], notes: 'Note importante' };
    const compter = async (config) => {
      const blob = await exporterPdf({ entities: [riche, ...entities.slice(1)], links, theme: themes.dark, config });
      const texte = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsText(blob, 'latin1'); });
      expect(texte).toContain('Note importante');
      return (texte.match(/\(ENT3\)/g) || []).length;
    };
    expect(await compter({ ...seulement('summary', 'entitySheets'), layout: 'compact' })).toBe(1);   // synthèse seule
    expect(await compter({ ...seulement('summary', 'entitySheets'), layout: 'detailed' })).toBe(2);
    expect(await compter({ ...seulement('entitySheets'), layout: 'compact' })).toBe(1);              // sa fiche
  });

  it('ne perd aucun mot d\'un texte long, y compris autour de la photo', async () => {
    const mots = Array.from({ length: 900 }, (_, i) => `mot${i}`);
    const jpg = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const blob = await exporterPdf({
      entities: [{ ...entities[0], notes: mots.join(' '), metadata: { photo: 'p' } }], theme: themes.dark,
      config: seulement('entitySheets'), photos: new Map([['p', { data: jpg, w: 300, h: 400 }]]),
    });
    const texte = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsText(blob, 'latin1'); });
    const imprimes = [...texte.matchAll(/\(([^)]*)\) Tj/g)].flatMap(m => m[1].split(' ')).filter(m => /^mot\d+$/.test(m));
    expect(imprimes).toEqual(mots);
  });

  it('le sommaire renvoie aux vraies pages, débordements compris', async () => {
    const { texte, pages } = await generer(seulement('summary', 'linksTable'));
    const page = (cle) => Number(texte.match(new RegExp(`${cle}\\) Tj[\\s\\S]*?\\((\\d+)\\) Tj`))[1]);
    // Le résumé suit le sommaire en page 1 puis déborde ; les liens ferment le rapport.
    expect(pages).toBeGreaterThan(1);
    expect(page('section.resume')).toBe(1);
    expect(page('section.tableauLiens')).toBe(pages);
  });

  it('ne laisse jamais le bandeau des fiches seul en bas de page', async () => {
    // La longueur du tableau de synthèse fait balayer toutes les hauteurs de départ.
    for (let n = 1; n <= 60; n += 1) {
      const liste = entities.slice(0, n).map((e, i) => (i ? e : { ...e, notes: `PREMIERE ${'mot '.repeat(300)}` }));
      const blob = await exporterPdf({ entities: liste, theme: themes.dark, config: { ...seulement('summary', 'entitySheets'), layout: 'compact' } });
      const texte = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsText(blob, 'latin1'); });
      const flux = texte.split('endstream').find((f) => f.includes('SECTION.FICHESENTITES'));
      expect(flux, `${n} entités`).toContain('PREMIERE');
    }
  });
});
