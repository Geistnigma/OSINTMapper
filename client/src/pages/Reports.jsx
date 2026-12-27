import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import useAuthStore from '../stores/authStore';
import { useT } from '../i18n';
import { api, apiDownload, apiFichier, apiUpload } from '../lib/api';
import { themes, resolveTheme, pluginPalettes } from '../lib/theme';
import { useConstantes } from '../lib/constantesTraduites.js';
import { STATUS_ORDER, fmtDate } from '../lib/constants.jsx';
import { SECTIONS, configParDefaut, filtrerGraphe } from '../lib/rapport.js';
import { exporterPdf } from '../lib/exportPdf.js';
import { exporterPng, telechargerBlob } from '../lib/exportPng.js';
import { exporterHtml } from '../lib/exportHtml.js';
import { chargerPhotos } from '../lib/photos.js';
import GrapheCapture from '../components/GrapheCapture.jsx';
import ApercuPdf from '../components/ApercuPdf.jsx';
import { initPluginEngine } from '../plugins/registry.js';

const pluginEngine = initPluginEngine();

/**
 * Charge l'enquête telle que SAUVEGARDÉE.
 *
 * Deux routes : `/api/cases/:id` sait lire une enquête chiffrée déverrouillée,
 * mais seule `/api/yjs-state` porte la chronologie et le rôle de l'appelant.
 */
async function chargerEnquete(caseId) {
  const [enquete, etat] = await Promise.all([
    api(`/api/cases/${caseId}`),
    api(`/api/yjs-state/${caseId}`),
  ]);
  return { ...enquete, timeline: etat.timeline || [], role: etat.role };
}

/** Le serveur refuse les rapports aux lecteurs ; un ADMIN de plateforme passe toujours. */
const lectureSeule = (enquete, user) => enquete.role === 'VIEWER' && user?.role !== 'ADMIN';

export default function Reports() {
  const tr = useT();
  const { id: caseId } = useParams();
  const navigate = useNavigate();
  const { state: origine } = useLocation();
  const { user } = useAuthStore();
  // Lu dans localStorage et non dans uiStore : c'est là que le graphe, d'où l'on
  // vient, écrit le thème choisi.
  const [theme] = useState(() => localStorage.getItem('om_theme') || 'dark');
  const t = resolveTheme(theme, pluginPalettes(pluginEngine));
  const { CATEGORIES } = useConstantes();

  const [enquete, setEnquete] = useState(null);
  const [erreur, setErreur] = useState('');
  const [rapports, setRapports] = useState([]);
  const [photos, setPhotos] = useState(() => new Map());
  const [titre, setTitre] = useState('');
  const [config, setConfig] = useState(configParDefaut);
  const [masquerLibelles, setMasquerLibelles] = useState(Boolean(origine?.anonymiser));
  const [enCours, setEnCours] = useState(null);   // null | 'PDF' | 'PNG' | 'HTML'
  const [message, setMessage] = useState(null);   // { ton, texte }
  // PDF affiché : { blob, nom, config, chiffree, archive }. `archive` : déjà dans l'historique.
  const [apercu, setApercu] = useState(null);
  const captureRef = useRef(null);

  const chargerRapports = useCallback(
    async () => setRapports(await api(`/api/cases/${caseId}/reports`)),
    [caseId],
  );

  useEffect(() => {
    let vivant = true;
    chargerEnquete(caseId)
      .then(async (d) => {
        if (!vivant) return;
        setEnquete(d);
        setTitre(d.title);
        if (!lectureSeule(d, user)) await chargerRapports();
      })
      .catch(e => { if (vivant) setErreur(e.message); });
    return () => { vivant = false; };
  }, [caseId, chargerRapports, user?.role]);

  const graphe = useMemo(
    () => filtrerGraphe(enquete?.entities || [], enquete?.links || [], config.filters),
    [enquete, config.filters],
  );
  const categoriesPresentes = useMemo(() => {
    const types = new Set((enquete?.entities || []).map(e => e.type));
    return CATEGORIES.filter(c => types.has(c.id));
  }, [enquete, CATEGORIES]);

  const retour = origine?.retour || `/room/${caseId}`;
  const peutSupprimer = enquete?.role === 'OWNER' || user?.role === 'ADMIN';

  const basculerFiltre = (nom, id) => setConfig(c => {
    const liste = c.filters[nom];
    return { ...c, filters: { ...c.filters, [nom]: liste.includes(id) ? liste.filter(x => x !== id) : [...liste, id] } };
  });

  /** Dépose dans l'historique un fichier que l'utilisateur possède déjà. */
  const archiver = async (format, nom, configUtilisee, blob) => {
    const { id } = await api(`/api/cases/${caseId}/reports`, {
      method: 'POST', body: JSON.stringify({ title: nom, config: configUtilisee, format }),
    });
    await apiUpload(`/api/cases/${caseId}/reports/${id}/upload`, blob, `rapport.${format.toLowerCase()}`);
    await chargerRapports();
  };

  const generer = async (format) => {
    setEnCours(format);
    setMessage(null);
    let blob, d, manquantes = 0;
    const nom = titre.trim() || enquete.title;
    try {
      // Relu à chaque génération : un collègue a pu modifier le graphe depuis
      // l'ouverture de la page. `flushSync` met à jour le rendu à capturer
      // avant qu'on ne le photographie.
      d = await chargerEnquete(caseId);
      if (d.needsUnlock) { setEnquete(d); setEnCours(null); return; }
      let chargees = new Map();
      const dansCapture = (format !== 'PDF' || config.sections.graphCapture) && !masquerLibelles;
      const dansFiches = format === 'PDF' && config.sections.entitySheets;
      if (dansCapture || dansFiches) {
        const retenues = filtrerGraphe(d.entities, d.links, config.filters).entities;
        ({ photos: chargees, manquantes } = await chargerPhotos(retenues));
      }
      flushSync(() => { setEnquete(d); setPhotos(chargees); });
      blob = format === 'PNG'
        ? await exporterPng(captureRef.current, nom)
        : format === 'HTML' ? exporterHtml({
          entities: d.entities, links: d.links, stickers: d.stickers, postits: d.postits, timeline: d.timeline,
          description: d.description, titre: nom, config, photos: chargees, masquer: masquerLibelles, theme: themes.dark, tr,
        })
        : await exporterPdf({
          entities: d.entities, links: d.links, stickers: d.stickers, timeline: d.timeline,
          caseInfo: { title: d.title, description: d.description },
          canvasEl: captureRef.current, theme: themes.dark, tr, titre: nom, config, photos: chargees,
        });
    } catch (e) {
      console.error('Rapport:', e);
      setMessage({ ton: 'danger', texte: `${tr('rapports.erreur')} (${e.message})` });
      setEnCours(null);
      return;
    }

    // Une photo absente ne doit pas passer inaperçue : le rapport est incomplet.
    const reussite = (texte) => setMessage(manquantes
      ? { ton: 'warning', texte: `${texte} ${tr('rapports.photosManquantes', { n: manquantes })}` }
      : { ton: 'success', texte });

    // Le PDF est d'abord montré. Il n'entre dans l'historique qu'au
    // téléchargement : chaque essai de réglage y laisserait sinon un brouillon.
    if (format === 'PDF') {
      setApercu({ blob, nom, config, chiffree: d.encrypted, archive: false });
      reussite(d.encrypted ? tr('rapports.apercuPretLocal') : tr('rapports.apercuPret'));
      setEnCours(null);
      return;
    }

    // Le fichier est déjà chez l'utilisateur : un échec d'archivage est signalé
    // comme tel, sans laisser croire que le rapport est perdu.
    try {
      if (d.encrypted) {
        reussite(tr('rapports.succesLocal'));
      } else {
        await archiver(format, nom, config, blob);
        reussite(tr('rapports.succes'));
      }
    } catch (e) {
      setMessage({ ton: 'warning', texte: tr('rapports.erreurArchivage', { message: e.message }) });
    } finally {
      setEnCours(null);
    }
  };

  const agir = async (action) => {
    setMessage(null);
    try { await action(); } catch (e) { setMessage({ ton: 'danger', texte: e.message }); }
  };
  const telecharger = (r) => agir(() => apiDownload(`/api/cases/${caseId}/reports/${r.id}/download`, `rapport.${r.format.toLowerCase()}`));
  const previsualiser = (r) => agir(async () => {
    const res = await apiFichier(`/api/cases/${caseId}/reports/${r.id}/download`);
    setApercu({ blob: await res.blob(), nom: r.title, archive: true });
  });
  const telechargerApercu = async () => {
    const { blob, nom, config: configUtilisee, chiffree, archive } = apercu;
    telechargerBlob(blob, nom, 'pdf');
    if (archive) return setMessage(null);
    if (chiffree) return setMessage({ ton: 'success', texte: tr('rapports.succesLocal') });
    setEnCours('PDF');
    try {
      await archiver('PDF', nom, configUtilisee, blob);
      setApercu(a => a && { ...a, archive: true });
      setMessage({ ton: 'success', texte: tr('rapports.telechargeArchive') });
    } catch (e) {
      setMessage({ ton: 'warning', texte: tr('rapports.erreurArchivage', { message: e.message }) });
    } finally {
      setEnCours(null);
    }
  };
  const fermerApercu = () => { setApercu(null); setMessage(null); };
  const supprimer = (r) => {
    if (!confirm(tr('rapports.confirmerSuppression'))) return;
    agir(async () => {
      await api(`/api/cases/${caseId}/reports/${r.id}`, { method: 'DELETE' });
      await chargerRapports();
    });
  };

  const police = "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";
  const carte = { background: t.surface, border: `1px solid ${t.border}`, borderRadius: 12, padding: 20 };
  const intitule = { fontSize: 12, fontWeight: 700, color: t.textSecondary, margin: '18px 0 8px' };
  const champ = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', background: t.surfaceAlt, border: `1px solid ${t.border}`, borderRadius: 8, color: t.text, fontSize: 13, fontFamily: 'inherit', outline: 'none' };
  const petitBouton = (couleur) => ({ padding: '6px 10px', background: 'none', border: `1px solid ${t.border}`, borderRadius: 8, color: couleur, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' });
  const grandBouton = (principal, inactif) => ({ width: '100%', padding: '12px 16px', marginTop: 10, borderRadius: 8, fontSize: 13, fontWeight: 600, fontFamily: 'inherit', border: `1px solid ${principal && !inactif ? t.accent : t.border}`, background: principal && !inactif ? t.accent : t.surfaceAlt, color: inactif ? t.textMuted : principal ? '#fff' : t.text, cursor: inactif ? 'not-allowed' : 'pointer' });
  const pastille = (actif) => ({ padding: '4px 10px', borderRadius: 14, fontSize: 12, fontFamily: 'inherit', cursor: 'pointer', border: `1px solid ${actif ? t.accent : t.border}`, background: actif ? `${t.accent}20` : 'none', color: actif ? t.accent : t.textSecondary });
  const taille = (o) => (o >= 1024 * 1024 ? `${(o / (1024 * 1024)).toFixed(1)} ${tr('commun.mo')}` : `${Math.max(1, Math.round(o / 1024))} ${tr('commun.ko')}`);

  const entete = (
    <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', padding: '14px 24px', background: t.surface, borderBottom: `1px solid ${t.border}` }}>
      <button onClick={() => navigate(retour)} style={petitBouton(t.text)}>{tr('rapports.retourGraphe')}</button>
      <h1 style={{ fontSize: 16, fontWeight: 700, margin: 0, overflowWrap: 'anywhere' }}>{tr('rapports.titre')}{enquete ? ` - ${enquete.title}` : ''}</h1>
    </header>
  );
  const page = { minHeight: '100vh', background: t.bg, color: t.text, fontFamily: police };

  const blocage = erreur || (enquete && lectureSeule(enquete, user) ? tr('erreurs.forbidden_case') : '');
  if (blocage || !enquete || enquete.needsUnlock) {
    return (
      <div style={page}>
        {entete}
        <div style={{ textAlign: 'center', padding: 60, fontSize: 14, color: blocage ? t.danger : t.textSecondary }}>
          {blocage || (enquete ? tr('rapports.verrouillee') : tr('commun.chargement'))}
          {/* Seule la route solo sait demander le mot de passe. */}
          {!blocage && enquete?.needsUnlock && (
            <div style={{ marginTop: 16 }}>
              <button onClick={() => navigate(`/case/${caseId}`)} style={petitBouton(t.accent)}>{tr('graph.deverrouiller')}</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const grapheVide = !graphe.entities.length && !enquete.stickers.length && !enquete.postits.length;
  const rienARapporter = !config.analystNotes.trim() && !Object.values(config.sections).some(Boolean);
  const filtre = (cle, nom, options) => (
    <>
      <div style={{ fontSize: 12, color: t.textSecondary, margin: '8px 0 6px' }}>{cle}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <button aria-pressed={!config.filters[nom].length} style={pastille(!config.filters[nom].length)}
          onClick={() => setConfig(c => ({ ...c, filters: { ...c.filters, [nom]: [] } }))}>{tr('rapports.filtres.tous')}</button>
        {options.map(([id, libelle]) => (
          <button key={id} aria-pressed={config.filters[nom].includes(id)} style={pastille(config.filters[nom].includes(id))}
            onClick={() => basculerFiltre(nom, id)}>{libelle}</button>
        ))}
      </div>
    </>
  );

  return (
    <div style={page}>
      {entete}
      <GrapheCapture ref={captureRef} entities={graphe.entities} links={graphe.links}
        stickers={enquete.stickers} postits={enquete.postits} theme={themes.dark} photos={photos} masquerLibelles={masquerLibelles} />

      {apercu && (
        <ApercuPdf blob={apercu.blob} titre={apercu.nom} theme={t} message={message}
          occupe={Boolean(enCours)} onTelecharger={telechargerApercu} onFermer={fermerApercu} />
      )}

      <main style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 20, padding: 24, maxWidth: 1200, margin: '0 auto' }}>
        <section style={{ ...carte, flex: '1 1 340px', minWidth: 0 }}>
          <h2 style={{ fontSize: 14, fontWeight: 700, margin: 0 }}>{tr('rapports.configurateur')}</h2>

          <label htmlFor="rapport-titre" style={{ ...intitule, display: 'block' }}>{tr('rapports.titreRapport')}</label>
          <input id="rapport-titre" value={titre} maxLength={200} onChange={e => setTitre(e.target.value)} style={champ} />

          <div style={intitule}>{tr('rapports.sections')}</div>
          {SECTIONS.map(([id, cle]) => (
            <label key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" checked={config.sections[id]} style={{ accentColor: t.accent }}
                onChange={e => { const v = e.target.checked; setConfig(c => ({ ...c, sections: { ...c.sections, [id]: v } })); }} />
              {tr(cle)}
            </label>
          ))}

          <div style={intitule}>{tr('rapports.presentation')}</div>
          <div style={{ display: 'flex', gap: 6 }}>
            {[['compact', tr('rapports.presentation.compact')], ['detailed', tr('rapports.presentation.detaille')]].map(([id, libelle]) => (
              <button key={id} aria-pressed={config.layout === id} style={pastille(config.layout === id)}
                onClick={() => setConfig(c => ({ ...c, layout: id }))}>{libelle}</button>
            ))}
          </div>
          <div style={{ fontSize: 12, color: t.textSecondary, marginTop: 6, lineHeight: 1.5 }}>
            {config.layout === 'compact' ? tr('rapports.presentation.compact.aide') : tr('rapports.presentation.detaille.aide')}
          </div>

          <div style={intitule}>{tr('rapports.filtres')}</div>
          {filtre(tr('rapports.filtres.categories'), 'categories', categoriesPresentes.map(c => [c.id, `${c.icon} ${c.label}`]))}
          {filtre(tr('rapports.filtres.statuts'), 'statuses', STATUS_ORDER.map(id => [id, tr('statut.' + id)]))}
          <div style={{ fontSize: 12, color: t.textSecondary, marginTop: 10 }}>
            {tr('rapports.filtres.compte', { e: graphe.entities.length, l: graphe.links.length })}
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, fontSize: 13, cursor: 'pointer' }}>
            <input type="checkbox" checked={masquerLibelles} style={{ accentColor: t.accent }} onChange={e => setMasquerLibelles(e.target.checked)} />
            {tr('rapports.masquerLibelles')}
          </label>

          <label htmlFor="rapport-notes" style={{ ...intitule, display: 'block' }}>{tr('rapports.notesAnalyste')}</label>
          <textarea id="rapport-notes" value={config.analystNotes} rows={6} maxLength={20000}
            placeholder={tr('rapports.notesAnalyste.placeholder')} style={{ ...champ, resize: 'vertical', lineHeight: 1.5 }}
            onChange={e => { const v = e.target.value; setConfig(c => ({ ...c, analystNotes: v })); }} />

          <button disabled={Boolean(enCours) || rienARapporter} onClick={() => generer('PDF')} style={grandBouton(true, Boolean(enCours) || rienARapporter)}>
            {enCours === 'PDF' ? tr('rapports.generation') : tr('rapports.genererPdf')}
          </button>
          <button disabled={Boolean(enCours) || grapheVide} onClick={() => generer('HTML')} aria-describedby="rapport-html-aide" style={grandBouton(false, Boolean(enCours) || grapheVide)}>
            {enCours === 'HTML' ? tr('rapports.generation') : tr('rapports.genererHtml')}
          </button>
          <div id="rapport-html-aide" style={{ fontSize: 12, color: t.textSecondary, marginTop: 6, lineHeight: 1.5 }}>
            {masquerLibelles ? tr('rapports.html.aideMasque') : tr('rapports.html.aide')}
          </div>
          <button disabled={Boolean(enCours) || grapheVide} onClick={() => generer('PNG')} style={grandBouton(false, Boolean(enCours) || grapheVide)}>
            {enCours === 'PNG' ? tr('rapports.generation') : tr('rapports.exportPng')}
          </button>
          {message && !apercu && <div role="status" style={{ marginTop: 12, fontSize: 13, color: t[message.ton] }}>{message.texte}</div>}
        </section>

        <section style={{ ...carte, flex: '1 1 400px', minWidth: 0 }}>
          <h2 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 12px' }}>{tr('rapports.historique')}</h2>
          {enquete.encrypted && <p style={{ fontSize: 13, color: t.textSecondary }}>{tr('rapports.chiffree')}</p>}
          {!enquete.encrypted && !rapports.length && <p style={{ fontSize: 13, color: t.textSecondary }}>{tr('rapports.aucun')}</p>}
          {rapports.map(r => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '12px 0', borderTop: `1px solid ${t.border}` }}>
              <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere' }}>{r.title}</div>
                <div style={{ fontSize: 12, color: t.textSecondary, marginTop: 3 }}>
                  {[r.format, taille(r.fileSize), fmtDate(r.createdAt), r.createdByName].filter(Boolean).join(' · ')}
                </div>
              </div>
              {r.format === 'PDF' && <button onClick={() => previsualiser(r)} style={petitBouton(t.text)}>{tr('rapports.apercu')}</button>}
              <button onClick={() => telecharger(r)} style={petitBouton(t.accent)}>{tr('rapports.telecharger')}</button>
              {peutSupprimer && <button onClick={() => supprimer(r)} style={petitBouton(t.danger)}>{tr('rapports.supprimer')}</button>}
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
