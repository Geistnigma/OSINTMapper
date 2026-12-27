import React, { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';

/**
 * Aperçu d'un PDF en plein écran, avant de décider de le télécharger.
 *
 * Le rendu est celui du lecteur intégré au navigateur (zoom, recherche,
 * sommaire cliquable) : aucune bibliothèque à embarquer. La CSP l'autorise par
 * `frame-src blob:` (server/index.js).
 *
 * `<dialog>` fournit le piège à focus et la fermeture par Échap.
 */
export default function ApercuPdf({ blob, titre, theme: t, message, occupe, onTelecharger, onFermer }) {
  const tr = useT();
  const ref = useRef(null);
  const [url, setUrl] = useState(null);

  useEffect(() => { if (!ref.current.open) ref.current.showModal(); }, []);
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  const bouton = (principal) => ({ padding: '8px 14px', borderRadius: 8, fontSize: 13, fontWeight: 600, fontFamily: 'inherit', cursor: occupe && principal ? 'wait' : 'pointer', border: `1px solid ${principal ? t.accent : t.border}`, background: principal ? t.accent : 'none', color: principal ? '#fff' : t.text });

  return (
    <dialog ref={ref} aria-label={tr('rapports.apercu')} onClose={onFermer}
      style={{ width: '100vw', height: '100dvh', maxWidth: 'none', maxHeight: 'none', margin: 0, padding: 0, border: 0, background: t.bg, color: t.text }}>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 16px', background: t.surface, borderBottom: `1px solid ${t.border}` }}>
          <div style={{ flex: '1 1 220px', minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, overflowWrap: 'anywhere' }}>{titre}</div>
            {message && <div role="status" style={{ marginTop: 2, fontSize: 12, color: t[message.ton] }}>{message.texte}</div>}
          </div>
          <button onClick={onTelecharger} disabled={occupe} style={bouton(true)}>{tr('rapports.telecharger')}</button>
          <button onClick={() => ref.current.close()} style={bouton(false)}>{tr('commun.fermer')}</button>
        </div>
        {navigator.pdfViewerEnabled === false
          ? <p style={{ padding: 40, textAlign: 'center', fontSize: 14, color: t.textSecondary }}>{tr('rapports.apercuIndisponible')}</p>
          : url && <iframe src={url} title={tr('rapports.apercu')} style={{ flex: 1, width: '100%', border: 0 }} />}
      </div>
    </dialog>
  );
}
