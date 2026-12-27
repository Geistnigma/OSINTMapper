import React, { forwardRef } from 'react';
import { useConstantes } from '../lib/constantesTraduites.js';
import { LINK_STRENGTHS, STATUS_DOT, getEdge, getStrengthFromConfidence } from '../lib/constants.jsx';
import { ENT_W, ENT_H } from '../lib/layout.js';

const MARGE = 40;
const LARGEUR_MIN = 800;
const COTE_MAX = 4000;

const couper = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

/**
 * Rendu statique du graphe ENTIER, hors écran, destiné à la capture.
 *
 * Le canvas interactif vit dans le monolithe et n'existe pas sur la page
 * Rapports. Celui-ci cadre de lui-même tout le graphe : l'ancien export
 * photographiait ce qui était visible à l'écran, au zoom du moment.
 *
 * Il ne reprend ni la sélection, ni les curseurs. Les photos viennent de
 * `photos` (lib/photos.js), déjà converties en `data:` : une image externe
 * n'est pas chargée dans un SVG sérialisé. À défaut, l'icône de catégorie.
 */
const GrapheCapture = forwardRef(function GrapheCapture(
  { entities, links, stickers = [], postits = [], theme: t, photos = new Map(), masquerLibelles = false }, ref,
) {
  const { CATEGORIES, ALL_ITEMS, LINK_TYPES } = useConstantes();

  const boites = [
    ...entities.map(e => [e.x, e.y, ENT_W, ENT_H]),
    ...postits.map(p => [p.x, p.y, p.w, p.h]),
    ...stickers.map(s => [s.x, s.y, 40, 44]),
  ];
  if (!boites.length) return null;

  // `reduce` et non `Math.min(...liste)` : l'étalement échoue sur les gros graphes.
  const [x1, y1, x2, y2] = boites.reduce(
    ([a, b, c, d], [x, y, w, h]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x + w), Math.max(d, y + h)],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  const w = x2 - x1 + 2 * MARGE, h = y2 - y1 + 2 * MARGE;
  const echelle = Math.min(Math.max(1, LARGEUR_MIN / w), COTE_MAX / Math.max(w, h));
  const largeur = Math.round(w * echelle), hauteur = Math.round(h * echelle);

  const noeuds = new Map([
    ...entities.map(e => [e.id, { x: e.x + ENT_W / 2, y: e.y + ENT_H / 2, hw: ENT_W / 2, hh: ENT_H / 2 }]),
    ...postits.map(p => [`postit_${p.id}`, { x: p.x + p.w / 2, y: p.y + p.h / 2, hw: p.w / 2, hh: p.h / 2 }]),
  ]);

  return (
    <div ref={ref} aria-hidden="true" style={{ position: 'fixed', left: -20000, top: 0, width: largeur, height: hauteur, background: t.canvasBg }}>
      <svg xmlns="http://www.w3.org/2000/svg" width={largeur} height={hauteur}
        viewBox={`${x1 - MARGE} ${y1 - MARGE} ${w} ${h}`}
        fontFamily="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" style={{ display: 'block' }}>
        <defs>
          {LINK_STRENGTHS.flatMap(s => [['fin', 'auto'], ['debut', 'auto-start-reverse']].map(([cote, orient]) => (
            <marker key={cote + s.id} id={`cap-${cote}-${s.id}`} markerWidth="11" markerHeight="9" refX="9.5" refY="4.5" orient={orient}>
              <path d="M 1.5 1 L 9 4.5 L 1.5 8" fill="none" stroke={t[s.tone]} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          )))}
        </defs>

        {links.map(lk => {
          const de = noeuds.get(lk.from), vers = noeuds.get(lk.to);
          if (!de || !vers) return null;
          const a = getEdge(de, vers, de.hw, de.hh), b = getEdge(vers, de, vers.hw, vers.hh);
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          const type = LINK_TYPES.find(l => l.id === lk.type) || LINK_TYPES[0];
          const force = getStrengthFromConfidence(lk.confidence || 0);
          const couleur = t[force.tone];
          return (
            <g key={lk.id}>
              <path d={`M ${a.x} ${a.y} L ${b.x} ${b.y}`} fill="none" stroke={couleur} strokeWidth={2.2}
                strokeDasharray={force.dash} strokeLinecap="round" markerEnd={`url(#cap-fin-${force.id})`}
                markerStart={lk.bidirectional ? `url(#cap-debut-${force.id})` : undefined} />
              <rect x={mx - 44} y={my - 10} width={88} height={20} rx={6} fill={t.surface} stroke={t.border} strokeWidth={0.5} />
              <text x={mx - 8} y={my + 3.5} textAnchor="middle" fontSize={8.5} fill={t.textSecondary}>
                {type.icon} {masquerLibelles ? type.label : couper(lk.label || type.label, 12)}
              </text>
              <text x={mx + 34} y={my + 3} textAnchor="middle" fontSize={7} fill={couleur} fontWeight={700}>{lk.confidence || 0}</text>
            </g>
          );
        })}

        {entities.map(ent => {
          const info = ALL_ITEMS[ent.subtype] || {};
          const couleur = ent.color || info.color || t.accent;
          const statut = STATUS_DOT[ent.metadata?.status] || STATUS_DOT.unverified;
          const icone = CATEGORIES.find(c => c.id === ent.type)?.icon || '';
          // Un visage identifie autant qu'un nom : masqué avec les libellés.
          const photo = masquerLibelles ? null : photos.get(ent.metadata?.photo);
          const { reliability, credibility } = ent.metadata || {};
          return (
            <g key={ent.id}>
              <rect x={ent.x} y={ent.y} width={ENT_W} height={ENT_H} rx={12} fill={t.itemBg} stroke={t.itemBorder} />
              <rect x={ent.x} y={ent.y + 10} width={5} height={ENT_H - 20} rx={2} fill={couleur} />
              <rect x={ent.x + 14} y={ent.y + 10} width={24} height={24} rx={7} fill={`${couleur}18`} stroke={`${couleur}30`} strokeWidth={0.8} />
              {photo ? (
                <>
                  <clipPath id={`cap-ph-${ent.id}`}><rect x={ent.x + 14} y={ent.y + 10} width={24} height={24} rx={7} /></clipPath>
                  <image href={photo.vignette} x={ent.x + 14} y={ent.y + 10} width={24} height={24} clipPath={`url(#cap-ph-${ent.id})`} />
                </>
              ) : (
                <text x={ent.x + 26} y={ent.y + 27} textAnchor="middle" fontSize={13}>{icone}</text>
              )}
              <text x={ent.x + 46} y={ent.y + 26} fontSize={12.5} fontWeight={700} fill={t.text}>
                {masquerLibelles ? '••••••' : couper(ent.label || '', 21)}
              </text>
              <circle cx={ent.x + ENT_W - 16} cy={ent.y + 22} r={5} fill={`${t[statut.tone]}25`} stroke={`${t[statut.tone]}50`} strokeWidth={0.8} />
              <text x={ent.x + ENT_W - 16} y={ent.y + 25} textAnchor="middle" fontSize={7} fill={t[statut.tone]} fontWeight={800}>{statut.icon}</text>
              <text x={ent.x + 14} y={ent.y + 50} fontSize={10} fill={t.textSecondary}>
                {masquerLibelles ? info.desc : couper(ent.description || info.desc || '', 36)}
              </text>
              <text x={ent.x + 14} y={ent.y + 74} fontSize={9} fill={t.textSecondary}>{info.label || ''}</text>
              {(reliability || credibility) && (
                <text x={ent.x + ENT_W - 14} y={ent.y + 74} textAnchor="end" fontSize={9} fontWeight={800} fill={t.warning}>
                  {`${reliability || '?'}${credibility || '?'}`}
                </text>
              )}
            </g>
          );
        })}

        {postits.map(p => (
          <g key={p.id}>
            <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={3} fill={p.color} />
            <text x={p.x + 8} y={p.y + 22} fontSize={11} fill="#1a1a1a">
              {(masquerLibelles ? '••••••' : p.text || '').split('\n').slice(0, 5).map((ligne, i) => (
                <tspan key={i} x={p.x + 8} y={p.y + 22 + i * 14}>{ligne.slice(0, 20)}</tspan>
              ))}
            </text>
          </g>
        ))}

        {stickers.map(s => (
          <text key={s.id} x={s.x + 20} y={s.y + 28} fontSize={32} textAnchor="middle" dominantBaseline="middle">{s.emoji}</text>
        ))}
      </svg>
    </div>
  );
});

export default GrapheCapture;
