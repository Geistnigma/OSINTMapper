/*
 * Visionneuse du rapport HTML.
 *
 * Ce fichier n'est PAS un module de l'application : il est lu comme du texte
 * (`?raw`, voir exportHtml.js) et recopié tel quel dans le rapport, où il
 * s'exécute seul. Donc aucun import, et aucune balise de script dans le texte.
 *
 * Les données viennent d'une enquête : elles ne sont affichées que par
 * `textContent` ou `setAttribute`, jamais comme du HTML.
 */
(() => {
  const D = JSON.parse(document.getElementById('donnees').textContent);
  const T = D.textes;
  const $ = (id) => document.getElementById(id);
  const svg = $('graphe'), panneau = $('panneau'), recherche = $('recherche');
  const NS = 'http://www.w3.org/2000/svg';

  const el = (nom, attrs, ...enfants) => {
    const e = document.createElement(nom);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'onclick') e.addEventListener('click', v); else e.setAttribute(k, v);
    }
    e.append(...enfants.filter(x => x != null && x !== ''));
    return e;
  };
  const s = (nom, attrs, texte) => {
    const e = document.createElementNS(NS, nom);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (texte != null) e.textContent = texte;
    return e;
  };
  const couper = (t, n) => (t.length > n ? `${t.slice(0, n)}…` : t);
  const couleur = (jeton) => D.theme[jeton];

  // ── Graphe ────────────────────────────────────────────────────────────────
  const scene = s('g', {});
  const defs = s('defs', {});
  svg.append(defs, scene);
  D.forces.forEach((f, i) => [['fin', 'auto'], ['debut', 'auto-start-reverse']].forEach(([cote, orient]) => {
    const m = s('marker', { id: `${cote}${i}`, markerWidth: 11, markerHeight: 9, refX: 9.5, refY: 4.5, orient });
    m.append(s('path', { d: 'M 1.5 1 L 9 4.5 L 1.5 8', fill: 'none', stroke: couleur(f.ton), 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    defs.append(m);
  }));

  // Point de sortie d'un lien sur le bord du rectangle, comme dans l'application.
  const bord = (a, b) => {
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2;
    const dx = b.x + b.w / 2 - ax, dy = b.y + b.h / 2 - ay;
    if (!dx && !dy) return [ax, ay];
    const f = Math.min(a.w / 2 / Math.abs(dx || 1e-9), a.h / 2 / Math.abs(dy || 1e-9));
    return [ax + dx * f, ay + dy * f];
  };
  const placerLien = (l) => {
    const a = D.noeuds[l.de], b = D.noeuds[l.vers];
    const [x1, y1] = bord(a, b), [x2, y2] = bord(b, a);
    const d = `M ${x1} ${y1} L ${x2} ${y2}`;
    l.zone.setAttribute('d', d);
    l.trait.setAttribute('d', d);
    l.etiquette.setAttribute('transform', `translate(${(x1 + x2) / 2} ${(y1 + y2) / 2})`);
  };
  const placerNoeud = (n) => {
    n.g.setAttribute('transform', `translate(${n.x} ${n.y})`);
    n.liens.forEach(placerLien);
  };

  D.liens.forEach((l) => {
    const f = D.forces[l.force], c = couleur(f.ton);
    l.g = s('g', { class: 'lien' });
    l.zone = s('path', { stroke: 'transparent', 'stroke-width': 16, fill: 'none' });
    l.trait = s('path', { class: 'trait', stroke: c, 'stroke-width': 2.2, 'stroke-dasharray': f.tirets || 'none', fill: 'none', 'stroke-linecap': 'round', 'marker-end': `url(#fin${l.force})` });
    if (l.double) l.trait.setAttribute('marker-start', `url(#debut${l.force})`);
    l.etiquette = s('g', {});
    l.etiquette.append(
      s('rect', { x: -44, y: -10, width: 88, height: 20, rx: 6, fill: couleur('surface'), stroke: couleur('border') }),
      s('text', { x: -8, y: 3.5, 'text-anchor': 'middle', 'font-size': 8.5, fill: couleur('textSecondary') }, `${l.icone} ${couper(l.libelle || l.type, 12)}`),
      s('text', { x: 34, y: 3, 'text-anchor': 'middle', 'font-size': 7, 'font-weight': 700, fill: c }, l.confiance),
    );
    l.g.append(l.zone, l.trait, l.etiquette);
    l.g.objet = { lien: l };
    scene.append(l.g);
  });

  const dessinerFiche = (n) => {
    const g = n.g, statut = couleur(n.statut.ton);
    g.append(
      s('rect', { class: 'cadre', width: n.w, height: n.h, rx: 12, fill: couleur('itemBg'), stroke: couleur('itemBorder') }),
      s('rect', { y: 10, width: 5, height: n.h - 20, rx: 2, fill: n.couleur }),
      s('rect', { x: 14, y: 10, width: 24, height: 24, rx: 7, fill: n.couleur, 'fill-opacity': 0.12 }),
    );
    const photo = D.photos[n.photo];
    if (photo) g.append(s('image', { href: photo.vignette, x: 14, y: 10, width: 24, height: 24 }));
    else g.append(s('text', { x: 26, y: 27, 'text-anchor': 'middle', 'font-size': 13 }, n.icone));
    g.append(
      s('text', { x: 46, y: 26, 'font-size': 12.5, 'font-weight': 700, fill: couleur('text') }, couper(n.label, 21)),
      s('circle', { cx: n.w - 16, cy: 22, r: 6, fill: statut, 'fill-opacity': 0.2 }),
      s('text', { x: n.w - 16, y: 25, 'text-anchor': 'middle', 'font-size': 8, 'font-weight': 800, fill: statut }, n.statut.icone),
      s('text', { x: 14, y: 50, 'font-size': 10, fill: couleur('textSecondary') }, couper(n.description || n.aide, 36)),
      s('text', { x: 14, y: 74, 'font-size': 9, fill: couleur('textSecondary') }, n.type),
    );
    if (n.cotation) g.append(s('text', { x: n.w - 14, y: 74, 'text-anchor': 'end', 'font-size': 9, 'font-weight': 800, fill: couleur('warning') }, n.cotation));
  };
  const dessinerPostit = (n) => {
    n.g.append(s('rect', { class: 'cadre', width: n.w, height: n.h, rx: 3, fill: n.couleur }));
    n.texte.split('\n').slice(0, 5).forEach((t, i) => n.g.append(s('text', { x: 8, y: 22 + i * 14, 'font-size': 11, fill: '#1a1a1a' }, t.slice(0, 20))));
  };
  const dessinerSticker = (n) => n.g.append(s('text', { x: 20, y: 28, 'font-size': 32, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, n.emoji));
  const dessin = { entite: dessinerFiche, postit: dessinerPostit, sticker: dessinerSticker };

  D.noeuds.forEach((n, i) => {
    n.liens = D.liens.filter(l => l.de === i || l.vers === i);
    n.depart = [n.x, n.y];
    n.g = s('g', { class: 'noeud' });
    n.g.objet = { noeud: n };
    dessin[n.genre](n);
    scene.append(n.g);
    placerNoeud(n);
  });

  // ── Vue : déplacement, zoom ───────────────────────────────────────────────
  let vue = { x: 0, y: 0, z: 1 };
  const appliquerVue = () => scene.setAttribute('transform', `translate(${vue.x} ${vue.y}) scale(${vue.z})`);
  const zoomer = (f, x, y) => {
    const r = svg.getBoundingClientRect();
    const px = x == null ? r.width / 2 : x - r.left, py = y == null ? r.height / 2 : y - r.top;
    const z = Math.min(4, Math.max(0.03, vue.z * f));
    vue = { x: px - (px - vue.x) * z / vue.z, y: py - (py - vue.y) * z / vue.z, z };
    appliquerVue();
  };
  const ajuster = () => {
    if (!D.noeuds.length) return;
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    D.noeuds.forEach((n) => { x1 = Math.min(x1, n.x); y1 = Math.min(y1, n.y); x2 = Math.max(x2, n.x + n.w); y2 = Math.max(y2, n.y + n.h); });
    const r = svg.getBoundingClientRect();
    const z = Math.min(1.5, Math.max(0.03, Math.min(r.width / (x2 - x1 + 60), r.height / (y2 - y1 + 60))));
    vue = { x: r.width / 2 - (x1 + x2) / 2 * z, y: r.height / 2 - (y1 + y2) / 2 * z, z };
    appliquerVue();
  };
  const centrer = (n) => {
    const r = svg.getBoundingClientRect(), z = Math.max(vue.z, 0.7);
    vue = { x: r.width / 2 - (n.x + n.w / 2) * z, y: r.height / 2 - (n.y + n.h / 2) * z, z };
    appliquerVue();
  };

  // Un geste est un clic tant qu'il n'a pas dépassé 5 px ; deux doigts zooment.
  const doigts = new Map();
  let geste = null;
  const ecart = () => { const [a, b] = [...doigts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  svg.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    svg.setPointerCapture(e.pointerId);
    if (doigts.size > 1) { geste = { pince: ecart() }; return; }
    const cible = e.target.closest('.noeud,.lien')?.objet || null;
    geste = { cible, x: e.clientX, y: e.clientY, ox: cible?.noeud ? cible.noeud.x : vue.x, oy: cible?.noeud ? cible.noeud.y : vue.y };
  });
  svg.addEventListener('pointermove', (e) => {
    if (!geste || !doigts.has(e.pointerId)) return;
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (geste.pince) {
      if (doigts.size < 2) return;
      const [a, b] = [...doigts.values()], d = ecart();
      zoomer(d / geste.pince, (a.x + b.x) / 2, (a.y + b.y) / 2);
      geste.pince = d;
      return;
    }
    const dx = e.clientX - geste.x, dy = e.clientY - geste.y;
    if (!geste.bouge && Math.hypot(dx, dy) < 5) return;
    if (!geste.bouge && geste.cible?.noeud) scene.append(geste.cible.noeud.g);   // au premier plan
    geste.bouge = true;
    svg.classList.add('pris');
    const n = geste.cible?.noeud;
    if (n) { n.x = geste.ox + dx / vue.z; n.y = geste.oy + dy / vue.z; placerNoeud(n); }
    else { vue.x = geste.ox + dx; vue.y = geste.oy + dy; appliquerVue(); }
  });
  const finir = (e) => {
    if (!doigts.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && geste && !geste.pince && !geste.bouge) ouvrir(geste.cible);
    if (!doigts.size || !geste?.pince) { geste = null; svg.classList.remove('pris'); }
  };
  svg.addEventListener('pointerup', finir);
  svg.addEventListener('pointercancel', finir);
  svg.addEventListener('wheel', (e) => { e.preventDefault(); zoomer(Math.exp(-Math.max(-100, Math.min(100, e.deltaY)) * 0.002), e.clientX, e.clientY); }, { passive: false });

  // ── Panneau ───────────────────────────────────────────────────────────────
  const point = (c) => { const p = el('span', { class: 'point' }); p.style.background = c; return p; };
  const titre = (t) => el('h3', {}, t);
  const texte = (t) => el('div', { class: 'texte' }, t);
  const nom = (n) => n.label || n.texte?.split('\n')[0] || T.postit;
  const ligneNoeud = (n, detail) => el('button', { class: 'ligne', onclick: () => { ouvrir({ noeud: n }); centrer(n); } }, point(n.couleur), el('span', {}, nom(n)), el('span', { class: 'sec' }, detail));

  const accueil = () => {
    const q = recherche.value.trim().toLowerCase();
    const entites = D.noeuds.filter(n => n.genre === 'entite' && (!q || n.index.includes(q)));
    const out = [];
    if (!q) {
      if (D.description) out.push(titre(T.description), texte(D.description));
      if (D.notes) out.push(titre(T.notesAnalyste), texte(D.notes));
    }
    out.push(titre(`${T.entites} (${entites.length})`), ...entites.map(n => ligneNoeud(n, n.type)));
    if (!q && D.timeline.length) {
      out.push(titre(`${T.timeline} (${D.timeline.length})`), ...D.timeline.map(ev => el('div', { class: 'bloc' }, el('div', { class: 'sec' }, ev.entete), texte(ev.texte))));
    }
    return out;
  };
  const ficheNoeud = (n) => {
    if (n.genre === 'postit') return [texte(n.texte)];
    const photo = D.photos[n.photo];
    const out = [el('h2', {}, n.label), el('div', { class: 'sec' }, n.genreLong), el('div', { class: 'sec' }, n.entete)];
    if (photo?.data) out.push(el('img', { class: 'photo', src: photo.data, alt: n.label }));
    if (n.photoPerdue) out.push(el('div', { class: 'sec' }, T.photoIndisponible));
    if (n.description) out.push(titre(T.description), texte(n.description));
    if (n.notes) out.push(titre(T.notes), texte(n.notes));
    if (n.meta.length) out.push(titre(T.details), el('dl', {}, ...n.meta.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])));
    if (n.commentaires.length) out.push(titre(`${T.commentaires} (${n.commentaires.length})`), ...n.commentaires.map(c => el('div', { class: 'bloc' }, el('div', { class: 'sec' }, c.entete), texte(c.texte))));
    if (n.liens.length) {
      out.push(titre(`${T.liens} (${n.liens.length})`), ...n.liens.map((l) => {
        const sortant = D.noeuds[l.de] === n, autre = D.noeuds[sortant ? l.vers : l.de];
        const sens = l.double ? '↔' : sortant ? '→' : '←';
        return el('button', { class: 'ligne', onclick: () => ouvrir({ lien: l }) }, point(couleur(D.forces[l.force].ton)), el('span', {}, `${sens} ${l.type} : ${nom(autre)}`), el('span', { class: 'sec' }, `${l.confiance} %`));
      }));
    }
    return out;
  };
  const ficheLien = (l) => [
    el('h2', {}, `${l.icone} ${l.type}`),
    l.libelle ? texte(l.libelle) : '',
    el('div', { class: 'sec' }, `${T.confiance} : ${l.confiance} %`),
    titre(T.de), ligneNoeud(D.noeuds[l.de], D.noeuds[l.de].type),
    titre(T.vers), ligneNoeud(D.noeuds[l.vers], D.noeuds[l.vers].type),
  ];

  let choix = null;
  function ouvrir(cible) {
    choix = cible?.noeud?.genre === 'sticker' ? null : cible;
    scene.querySelectorAll('.actif').forEach(x => x.classList.remove('actif'));
    if (choix?.noeud) { choix.noeud.g.classList.add('actif'); choix.noeud.liens.forEach(l => l.g.classList.add('actif')); }
    if (choix?.lien) choix.lien.g.classList.add('actif');
    const contenu = choix?.noeud ? ficheNoeud(choix.noeud) : choix?.lien ? ficheLien(choix.lien) : accueil();
    panneau.replaceChildren(...(choix ? [el('button', { onclick: () => ouvrir(null) }, T.retour), el('p', {})] : []), ...contenu.filter(Boolean));
    panneau.scrollTop = 0;
  }

  recherche.addEventListener('input', () => {
    const q = recherche.value.trim().toLowerCase();
    D.noeuds.forEach(n => n.g.classList.toggle('efface', Boolean(q) && !n.index.includes(q)));
    D.liens.forEach(l => l.g.classList.toggle('efface', Boolean(q)));
    ouvrir(null);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ouvrir(null); });
  $('plus').addEventListener('click', () => zoomer(1.3));
  $('moins').addEventListener('click', () => zoomer(1 / 1.3));
  $('ajuster').addEventListener('click', ajuster);
  $('reinitialiser').addEventListener('click', () => { D.noeuds.forEach((n) => { [n.x, n.y] = n.depart; placerNoeud(n); }); ajuster(); });

  ouvrir(null);
  ajuster();
})();
