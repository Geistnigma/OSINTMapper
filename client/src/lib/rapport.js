/**
 * Configuration d'un rapport : sections, filtres, notes.
 *
 * Logique pure, partagée par la page Rapports et l'export PDF.
 */

/** Sections du rapport, dans l'ordre d'impression, avec leur clé de traduction. */
export const SECTIONS = [
  ['cover', 'rapports.section.couverture'],
  ['graphCapture', 'rapports.section.captureGraphe'],
  ['summary', 'rapports.section.resume'],
  ['entitySheets', 'rapports.section.fichesEntites'],
  ['linksTable', 'rapports.section.tableauLiens'],
  ['timeline', 'rapports.section.timeline'],
];

export const configParDefaut = () => ({
  sections: Object.fromEntries(SECTIONS.map(([id]) => [id, true])),
  layout: 'compact',   // 'compact' | 'detailed'
  filters: { categories: [], statuses: [] },
  analystNotes: '',
});

/**
 * Applique les filtres aux entités, puis aux liens correspondants.
 *
 * Une liste vide vaut « tous ». Un lien ne survit que si aucune de ses
 * extrémités n'a été écartée - on teste les entités RETIRÉES et non les
 * conservées, car un lien peut aussi partir d'un post-it (`postit_<id>`), que
 * les filtres ne concernent pas.
 */
export function filtrerGraphe(entities, links, filters) {
  const categories = filters?.categories || [];
  const statuses = filters?.statuses || [];
  if (!categories.length && !statuses.length) return { entities, links };

  const garde = (e) =>
    (!categories.length || categories.includes(e.type)) &&
    (!statuses.length || statuses.includes(e.metadata?.status || 'unverified'));

  const retirees = new Set(entities.filter(e => !garde(e)).map(e => e.id));
  return {
    entities: entities.filter(garde),
    links: links.filter(l => !retirees.has(l.from) && !retirees.has(l.to)),
  };
}
