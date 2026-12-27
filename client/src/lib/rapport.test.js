import { describe, it, expect } from 'vitest';
import { filtrerGraphe } from './rapport.js';

const entities = [
  { id: 'a', type: 'person', metadata: { status: 'confirmed' } },
  { id: 'b', type: 'email', metadata: {} },
  { id: 'c', type: 'person' },
];
const links = [
  { id: 'ab', from: 'a', to: 'b' },
  { id: 'ac', from: 'a', to: 'c' },
  { id: 'pa', from: 'postit_x', to: 'a' },
];
const ids = (l) => l.map(x => x.id);

describe('filtrerGraphe', () => {
  it('ne retire rien sans filtre', () => {
    expect(filtrerGraphe(entities, links, null)).toEqual({ entities, links });
    expect(filtrerGraphe(entities, links, { categories: [], statuses: [] })).toEqual({ entities, links });
  });

  it('écarte les liens dont une extrémité est filtrée, pas ceux d\'un post-it', () => {
    const r = filtrerGraphe(entities, links, { categories: ['person'], statuses: [] });
    expect(ids(r.entities)).toEqual(['a', 'c']);
    expect(ids(r.links)).toEqual(['ac', 'pa']);
  });

  it('traite un statut absent comme « à vérifier », et combine les filtres', () => {
    expect(ids(filtrerGraphe(entities, links, { statuses: ['unverified'] }).entities)).toEqual(['b', 'c']);
    expect(ids(filtrerGraphe(entities, links, { categories: ['person'], statuses: ['unverified'] }).entities)).toEqual(['c']);
  });
});
