/**
 * Rapport HTML : le graphe interactif dans UN fichier, consultable hors ligne.
 *
 * Le fichier porte une copie des données et sa propre visionneuse
 * (`visionneuse.js`, recopiée telle quelle). Il n'émet aucune requête : sa CSP
 * interdit tout le réseau, ouvrir le rapport ne signale donc rien à personne.
 *
 * Règle : ce qui n'est pas affiché n'est pas ÉCRIT. Quiconque reçoit le fichier
 * peut en lire la source, masquer à l'affichage ne protégerait rien.
 */
import { getLocale } from '../i18n';
import { LINK_STRENGTHS, STATUS_DOT, getStrengthFromConfidence } from './constants.jsx';
import { traduireConstantes } from './constantesTraduites.js';
import { telechargerBlob } from './exportPng.js';
import { ENT_W, ENT_H } from './layout.js';
import { filtrerGraphe } from './rapport.js';
import code from './visionneuse.js?raw';
import style from './visionneuse.css?raw';

const MASQUE = '••••••';
const JETONS = ['bg', 'surface', 'surfaceAlt', 'border', 'text', 'textSecondary', 'textMuted', 'accent', 'success', 'warning', 'danger', 'canvasBg', 'itemBg', 'itemBorder'];

/** Métadonnées affichées, avec leur libellé ; une clé inconnue garde son nom. */
const CHAMPS = {
  date: 'panneau.champ.date', time: 'panneau.champ.heure', address: 'panneau.champ.adresse',
  lat: 'panneau.champ.latitude', lng: 'panneau.champ.longitude', tags: 'panneau.champ.tags',
  aliases: 'panneau.champ.alias', reliability: 'panneau.champ.otanSource', credibility: 'panneau.champ.otanInfo',
};

const chaine = (v) => (v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const nombre = (v, defaut = 0) => (Number.isFinite(Number(v)) ? Number(v) : defaut);

/**
 * Les données du rapport, réduites à ce que la visionneuse montre.
 *
 * Les identifiants internes n'y figurent pas : les liens désignent leurs
 * extrémités par leur rang dans `noeuds`.
 */
export function construireDonnees({
  entities = [], links = [], stickers = [], postits = [], timeline = [],
  description = '', titre = '', config, photos = new Map(), masquer = false, theme, tr,
}) {
  const { CATEGORIES, ALL_ITEMS, LINK_TYPES } = traduireConstantes(tr);
  const graphe = filtrerGraphe(entities, links, config.filters);
  const fiches = config.sections.entitySheets && !masquer;
  const fmt = (d) => (d ? new Date(d).toLocaleString(getLocale(), { dateStyle: 'short', timeStyle: 'short' }) : '');
  const joindre = (...parts) => parts.filter(Boolean).join(' · ');

  const listePhotos = [], rangPhoto = new Map();
  const placerPhoto = (url) => {
    const p = photos.get(url);
    if (!p || masquer) return -1;
    if (!rangPhoto.has(url)) {
      rangPhoto.set(url, listePhotos.length);
      listePhotos.push({ vignette: p.vignette, ...(fiches && { data: p.data }) });
    }
    return rangPhoto.get(url);
  };

  const rang = new Map();
  const noeuds = [];
  const ajouter = (id, n) => { if (id) rang.set(id, noeuds.length); noeuds.push(n); };

  for (const e of graphe.entities) {
    const info = ALL_ITEMS[e.subtype] || {};
    const cat = CATEGORIES.find(c => c.id === e.type);
    const m = e.metadata || {};
    const statut = STATUS_DOT[m.status] ? m.status : 'unverified';
    const photo = placerPhoto(m.photo);
    const type = info.label || chaine(e.subtype);
    const n = {
      genre: 'entite', x: nombre(e.x), y: nombre(e.y), w: ENT_W, h: ENT_H,
      label: masquer ? MASQUE : chaine(e.label), type, genreLong: joindre(cat?.label || e.type, type),
      icone: cat?.icon || '', couleur: e.color || info.color || theme.accent, photo,
      statut: { icone: STATUS_DOT[statut].icon, ton: STATUS_DOT[statut].tone },
      entete: joindre(tr(`statut.${statut}`), fiches && e.author, fiches && fmt(e.createdAt)),
      cotation: m.reliability || m.credibility ? `${m.reliability || '?'}${m.credibility || '?'}` : '',
      // La carte du graphe la montre, comme la capture : elle ne dépend pas des fiches.
      description: masquer ? '' : chaine(e.description), aide: info.desc || '',
      notes: fiches ? chaine(e.notes) : '',
      photoPerdue: Boolean(fiches && m.photo && photo < 0),
      meta: !fiches ? [] : Object.entries(m)
        .filter(([k, v]) => v != null && v !== '' && !['status', 'photo'].includes(k) && !(Array.isArray(v) && !v.length))
        .map(([k, v]) => [CHAMPS[k] ? tr(CHAMPS[k]) : k, Array.isArray(v) ? v.map(chaine).join(', ') : chaine(v)]),
      commentaires: !fiches ? [] : (e.comments || []).map(c => ({ entete: joindre(c.author, fmt(c.date)), texte: chaine(c.text) })),
    };
    n.index = [n.label, n.type, n.genreLong, n.description, n.notes, ...n.meta.map(([, v]) => v), ...n.commentaires.map(c => c.texte)].join('\n').toLowerCase();
    ajouter(e.id, n);
  }
  for (const p of postits) {
    const texte = masquer ? MASQUE : chaine(p.text);
    ajouter(`postit_${p.id}`, { genre: 'postit', x: nombre(p.x), y: nombre(p.y), w: nombre(p.w, 160), h: nombre(p.h, 100), couleur: p.color || '#fde68a', type: 'Post-it', texte, index: texte.toLowerCase() });
  }
  for (const s of stickers) {
    ajouter(null, { genre: 'sticker', x: nombre(s.x), y: nombre(s.y), w: 40, h: 44, emoji: chaine(s.emoji), index: '' });
  }

  const liens = graphe.links.filter(l => rang.has(l.from) && rang.has(l.to)).map(l => {
    const type = LINK_TYPES.find(x => x.id === l.type) || LINK_TYPES[0];
    const confiance = nombre(l.confidence);
    return {
      de: rang.get(l.from), vers: rang.get(l.to), type: type.label, icone: type.icon,
      libelle: masquer ? '' : chaine(l.label), confiance, double: Boolean(l.bidirectional),
      force: LINK_STRENGTHS.indexOf(getStrengthFromConfidence(confiance)),
    };
  });

  return {
    titre,
    sousTitre: joindre(fmt(new Date()), tr('rapports.html.compte', { e: graphe.entities.length, l: liens.length })),
    description: masquer ? '' : chaine(description),
    notes: chaine(config.analystNotes).trim(),
    // Le journal cite les entités par leur nom : il ne survit pas au masquage.
    timeline: config.sections.timeline && !masquer
      ? timeline.map(ev => ({ entete: joindre(fmt(ev.timestamp), ev.user), texte: chaine(ev.action) })) : [],
    noeuds, liens, photos: listePhotos,
    forces: LINK_STRENGTHS.map(f => ({ ton: f.tone, tirets: f.dash })),
    theme: Object.fromEntries(JETONS.map(j => [j, theme[j]])),
    textes: {
      description: tr('pdf.description'), notes: tr('pdf.notes'), notesAnalyste: tr('rapports.notesAnalyste'),
      commentaires: tr('pdf.commentaires'), timeline: tr('rapports.section.timeline'),
      photoIndisponible: tr('rapports.photoIndisponible'), details: tr('rapports.html.details'),
      entites: tr('rapports.html.entites'), liens: tr('rapports.html.liens'), confiance: tr('rapports.html.confiance'),
      de: tr('rapports.html.de'), vers: tr('rapports.html.vers'), retour: tr('rapports.html.retour'), postit: 'Post-it',
    },
  };
}

const echapper = (s) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** Assemble le fichier. Le JSON est neutralisé : un `</script>` dans une note n'en sort pas. */
export function assemblerHtml(donnees, tr) {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map(o => o.toString(16).padStart(2, '0')).join('');
  const json = JSON.stringify(donnees).replace(/</g, '\\u003c');
  const couleurs = JETONS.map(j => `--${j}:${donnees.theme[j]}`).join(';');
  const bouton = (id, texte, aide) => `<button id="${id}"${aide ? ` aria-label="${echapper(aide)}" title="${echapper(aide)}"` : ''}>${echapper(texte)}</button>`;
  return `<!DOCTYPE html>
<html lang="${echapper(getLocale())}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${echapper(donnees.titre)}</title>
<style nonce="${nonce}">:root{color-scheme:dark;${couleurs}}
${style}</style>
</head>
<body>
<header>
<div><h1>${echapper(donnees.titre)}</h1><div class="sec">${echapper(donnees.sousTitre)}</div></div>
<input id="recherche" type="search" placeholder="${echapper(tr('graphe.rechercher'))}" aria-label="${echapper(tr('graphe.rechercher'))}">
${bouton('moins', '−', tr('rapports.html.dezoomer'))}
${bouton('plus', '+', tr('rapports.html.zoomer'))}
${bouton('ajuster', tr('rapports.html.ajuster'))}
${bouton('reinitialiser', tr('rapports.html.reinitialiser'))}
</header>
<noscript>${echapper(tr('rapports.html.sansScript'))}</noscript>
<main><svg id="graphe"></svg><aside id="panneau"></aside></main>
<script nonce="${nonce}" id="donnees" type="application/json">${json}</script>
<script nonce="${nonce}">${code}</script>
</body>
</html>
`;
}

/** Produit le rapport HTML : télécharge le fichier et rend le blob pour l'archivage. */
export function exporterHtml(options) {
  const blob = new Blob([assemblerHtml(construireDonnees(options), options.tr)], { type: 'text/html;charset=utf-8' });
  telechargerBlob(blob, options.titre, 'html');
  return blob;
}
