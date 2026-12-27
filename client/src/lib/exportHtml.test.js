/** Le rapport HTML, ouvert pour de vrai dans un document isolé. */
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { construireDonnees, assemblerHtml } from './exportHtml.js';
import { configParDefaut } from './rapport.js';
import { themes } from './theme.jsx';

const PIEGE = '</script><script>window.pirate=1</script><img src=x onerror="window.pirate=1">';
const base = () => ({
  titre: `Titre ${PIEGE}`, description: 'DescriptionCas', theme: themes.dark, tr: (k) => k, config: configParDefaut(),
  entities: [
    { id: 'cuid-a', type: 'person', subtype: 'person_male', label: `Alpha ${PIEGE}`, x: 0, y: 0, author: 'AuteurA', description: 'DescA', notes: 'NoteSecrete',
      metadata: { status: 'confirmed', photo: '/api/uploads/a.jpg', address: 'AdresseSecrete', lat: 0 }, comments: [{ author: 'Bob', text: 'CommentaireSecret' }] },
    { id: 'cuid-b', type: 'email', subtype: 'email_gmail', label: 'Beta', x: 400, y: 0, metadata: {} },
    { id: 'cuid-c', type: 'email', subtype: 'email_gmail', label: 'Gamma', x: 800, y: 0, metadata: { status: 'denied' } },
  ],
  links: [{ id: 'l1', from: 'cuid-a', to: 'cuid-b', type: 'related', label: 'LienSecret', confidence: 80 }, { id: 'l2', from: 'cuid-a', to: 'postit_p' }, { id: 'l3', from: 'cuid-b', to: 'disparue' }],
  postits: [{ id: 'p', x: 0, y: 300, w: 150, h: 100, text: 'PostitSecret', color: '#ff0' }],
  stickers: [{ id: 's', x: 0, y: 500, emoji: '⭐' }],
  timeline: [{ timestamp: '2026-01-01T00:00:00Z', user: 'Bob', action: 'JournalSecret' }],
  photos: new Map([['/api/uploads/a.jpg', { data: 'data:image/jpeg;base64,GRANDE', vignette: 'data:image/jpeg;base64,PETITE', w: 1, h: 1 }]]),
});
const produire = (o) => assemblerHtml(construireDonnees({ ...base(), ...o }), (k) => k);
const ouvrir = (html) => {
  const erreurs = [];
  const dom = new JSDOM(html, { runScripts: 'dangerously', beforeParse: (w) => w.addEventListener('error', e => erreurs.push(e.message)) });
  expect(erreurs).toEqual([]);
  return dom.window;
};

describe('rapport HTML', () => {
  it('affiche le graphe et ouvre une fiche, sans exécuter le contenu de l\'enquête', () => {
    const w = ouvrir(produire());
    const d = w.document;
    expect(d.querySelectorAll('.noeud')).toHaveLength(5);
    expect(d.querySelectorAll('.lien')).toHaveLength(2);          // l3 n'a pas d'extrémité
    d.querySelector('#panneau .ligne').click();
    const fiche = d.getElementById('panneau').textContent;
    for (const t of ['Alpha', 'NoteSecrete', 'AdresseSecrete', 'CommentaireSecret', 'Beta']) expect(fiche).toContain(t);
    expect(d.querySelector('.photo').getAttribute('src')).toContain('GRANDE');
    expect(w.pirate).toBeUndefined();
    expect(d.querySelectorAll('script')).toHaveLength(2);
    expect(d.title).toContain(PIEGE);
  });

  it('ne dépend d\'aucune ressource du serveur', () => {
    const html = produire();
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('/api/uploads');
    expect(html).not.toContain('cuid-');
  });

  it('n\'écrit pas ce qui est décoché ou filtré', () => {
    const config = configParDefaut();
    config.sections.entitySheets = false;
    config.sections.timeline = false;
    config.filters.statuses = ['confirmed', 'unverified'];
    const html = produire({ config });
    for (const t of ['NoteSecrete', 'AdresseSecrete', 'CommentaireSecret', 'AuteurA', 'JournalSecret', 'Gamma', 'GRANDE']) expect(html).not.toContain(t);
    expect(html).toContain('Beta');
  });

  it('masqué, ne laisse aucun texte de l\'enquête dans la source', () => {
    const html = produire({ masquer: true, titre: 'Rapport' });
    for (const t of ['Alpha', 'Beta', 'DescA', 'DescriptionCas', 'AuteurA', 'Secret', 'GRANDE', 'PETITE']) expect(html).not.toContain(t);
    ouvrir(html);
  });

  it('la recherche filtre la liste', () => {
    const d = ouvrir(produire()).document;
    const champ = d.getElementById('recherche');
    champ.value = 'beta';
    champ.dispatchEvent(new d.defaultView.Event('input'));
    expect(d.querySelectorAll('#panneau .ligne')).toHaveLength(1);
  });
});
