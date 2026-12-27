import html2canvas from 'html2canvas';

/**
 * Photographie le graphe contenu dans `canvasEl`.
 *
 * Partagé par l'export PNG et le rapport PDF. Les images d'une autre origine
 * sont masquées dans le clone : avec `allowTaint`, une seule d'entre elles
 * rendrait le canvas illisible (`toDataURL` lèverait une SecurityError).
 */
export async function capturerGraphe(canvasEl, scale) {
  if (!canvasEl?.querySelector('svg')) throw new Error('Aucun graphe à capturer');
  return html2canvas(canvasEl, {
    backgroundColor: '#0d1117',
    scale,
    useCORS: true,
    allowTaint: true,
    logging: false,
    onclone: (clonedDoc) => {
      clonedDoc.querySelectorAll('img').forEach(img => {
        if (img.crossOrigin || !img.src.startsWith(location.origin)) img.style.visibility = 'hidden';
      });
    },
  });
}

/** Télécharge un blob sous un nom dérivé du titre et de la date. */
export function telechargerBlob(blob, titre, ext) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = `${titre.replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().slice(0, 10)}.${ext}`;
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exporte le graphe en PNG : télécharge le fichier et rend le blob pour l'archivage. */
export async function exporterPng(canvasEl, title = 'OSINTMapper') {
  const canvas = await capturerGraphe(canvasEl, 2);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  // Au-delà de la taille de canvas admise par le navigateur, `toBlob` rend null.
  if (!blob) throw new Error('PNG');

  telechargerBlob(blob, title, 'png');
  return blob;
}
