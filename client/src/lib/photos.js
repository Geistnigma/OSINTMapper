/**
 * Photos d'entités, converties en `data:` pour être INCORPORÉES au rapport.
 *
 * Un SVG sérialisé ne charge aucune image externe, et un PDF ne peut pas
 * référencer une pièce jointe protégée par le cookie de session : il faut donc
 * les octets eux-mêmes. Elles sont redimensionnées et réencodées, une photo de
 * 10 Mo par fiche dépasserait vite le poids admis pour un rapport.
 */
const VIGNETTE = 96;
const DELAI_MS = 15000;

function chargerImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const minuteur = setTimeout(() => { img.src = ''; reject(new Error('délai dépassé')); }, DELAI_MS);
    img.onload = () => { clearTimeout(minuteur); resolve(img); };
    img.onerror = () => { clearTimeout(minuteur); reject(new Error('image illisible')); };
    // Sans cela, une image d'une autre origine rendrait le canvas illisible.
    img.crossOrigin = 'anonymous';
    img.src = url;
  });
}

function dessiner(img, w, h, sx, sy, sw, sh) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  // Le JPEG n'a pas de transparence : sans fond, elle sortirait en noir.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return c.toDataURL('image/jpeg', 0.85);
}

function convertir(img, coteMax) {
  const { naturalWidth: W, naturalHeight: H } = img;
  if (!W || !H) throw new Error('image sans dimensions');
  const f = Math.min(1, coteMax / Math.max(W, H));
  const w = Math.max(1, Math.round(W * f)), h = Math.max(1, Math.round(H * f));
  const cote = Math.min(W, H);   // vignette carrée, recadrée au centre
  return {
    data: dessiner(img, w, h, 0, 0, W, H), w, h,
    vignette: dessiner(img, VIGNETTE, VIGNETTE, (W - cote) / 2, (H - cote) / 2, cote, cote),
  };
}

/**
 * @returns {Promise<{photos: Map<string, {data, w, h, vignette}>, manquantes: number}>}
 *   photos indexées par URL ; `manquantes` compte celles qui n'ont pu être lues
 *   (fichier supprimé, ou site externe que la CSP interdit de contacter).
 */
export async function chargerPhotos(entities) {
  const urls = [...new Set(entities.map(e => e.metadata?.photo).filter(u => typeof u === 'string' && u.trim()))];
  const coteMax = urls.length > 100 ? 600 : 1000;
  const photos = new Map();
  const file = [...urls];
  const ouvrier = async () => {
    while (file.length) {
      const url = file.shift();
      try { photos.set(url, convertir(await chargerImage(url), coteMax)); }
      catch (e) { console.warn('Photo ignorée :', url, e.message); }
    }
  };
  await Promise.all(Array.from({ length: 4 }, ouvrier));
  return { photos, manquantes: urls.length - photos.size };
}
