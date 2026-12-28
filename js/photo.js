// Photo ou capture d'écran d'une liste -> lignes de texte -> articles proposés (méthode reprise de Budget Android).
// Dans l'APK : ML Kit de Google (dans le téléphone, rapide, sans Internet). Ailleurs, ou si ML Kit échoue : Tesseract.js.
// La photo ne quitte jamais le téléphone et n'est jamais gardée (fichier temporaire du cache effacé tout de suite).
import { normaliser } from './recherche.js';

export const MOTEURS = { mlkit: '⚡ ML Kit', secours: '🐢 Lecture de secours', ia: '✨ Lecture par l\'IA (Gemini Flash)' };
const URL_TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const TYPES_DIRECTS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const plugins = () => (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.Plugins) || null;
/** Vrai si la lecture rapide (ML Kit, APK 0.3.0 et plus) est disponible. */
export const lectureRapide = () => { const p = plugins(); return !!(p && p.TextRecognition && p.Filesystem); };

let chargement;
function chargerTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!chargement) {
    chargement = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = URL_TESSERACT;
      s.onload = () => resolve(window.Tesseract);
      s.onerror = () => { chargement = null; reject(new Error('telechargement')); };
      document.head.append(s);
    });
  }
  return chargement;
}

function enBase64(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Lignes ML Kit (blocs → lignes) dans l'ordre de lecture : de haut en bas, puis de gauche à droite sur une même rangée. */
export function lignesDeBlocs(blocs) {
  const lignes = [];
  for (const b of blocs || []) for (const l of b.lines || []) {
    const t = String(l.text || '').trim();
    if (!t) continue;
    const r = l.boundingBox || {};
    lignes.push({ t, haut: Number(r.top) || 0, bas: Number(r.bottom) || 0, gauche: Number(r.left) || 0 });
  }
  lignes.sort((a, b) => {
    const memeRangee = Math.min(a.bas, b.bas) - Math.max(a.haut, b.haut) > 0.5 * Math.min(a.bas - a.haut, b.bas - b.haut);
    return memeRangee ? a.gauche - b.gauche : a.haut - b.haut;
  });
  return lignes.map(l => l.t);
}

/** Lignes ML Kit avec leur position sur la photo : [{ t, g, d, h, b }] (gauche, droite, haut, bas), pour lire les colonnes. */
export function boitesDeBlocs(blocs) {
  const res = [];
  for (const b of blocs || []) for (const l of b.lines || []) {
    const t = String(l.text || '').trim();
    const r = l.boundingBox || {};
    if (t) res.push({ t, g: Number(r.left) || 0, d: Number(r.right) || 0, h: Number(r.top) || 0, b: Number(r.bottom) || 0 });
  }
  return res;
}

/** Mots ML Kit (éléments) avec leur position : [{ t, g, d, h, b }]. Les lignes de ML Kit collent parfois deux colonnes ; les mots, non. */
export function motsDeBlocs(blocs) {
  const res = [];
  for (const b of blocs || []) for (const l of b.lines || []) {
    const els = (l.elements || []).filter(e => String(e.text || '').trim() && e.boundingBox);
    const liste = els.length ? els : [l];
    for (const e of liste) {
      const t = String(e.text || '').trim(), r = e.boundingBox || {};
      if (t) res.push({ t, g: Number(r.left) || 0, d: Number(r.right) || 0, h: Number(r.top) || 0, b: Number(r.bottom) || 0 });
    }
  }
  return res;
}

/** Mots Tesseract avec leur position. */
export function motsTesseract(lignes) {
  const res = [];
  for (const l of lignes || []) for (const m of l.words || []) {
    const t = String(m.text || '').trim();
    if (t && m.bbox) res.push({ t, g: m.bbox.x0, d: m.bbox.x1, h: m.bbox.y0, b: m.bbox.y1 });
  }
  return res;
}

/**
 * Couleur du fond derrière chaque mot (image RGBA W × H ; mots en coordonnées X × Y) : les pixels les plus clairs de sa boîte
 * (le texte est foncé). Sert à ignorer le texte des encadrés colorés (case orange « Personnalisable »). Pur : testable.
 */
export function fondsDesMots(px, W, H, mots, X, Y) {
  const ex = W / X, ey = H / Y;
  for (const m of mots) {
    const x0 = Math.max(0, Math.floor(m.g * ex)), x1 = Math.min(W - 1, Math.ceil(m.d * ex));
    const y0 = Math.max(0, Math.floor(m.h * ey)), y1 = Math.min(H - 1, Math.ceil(m.b * ey));
    const p = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = (y * W + x) * 4; p.push([px[i], px[i + 1], px[i + 2]]); }
    if (p.length < 4) continue;
    p.sort((a, b) => (b[0] + b[1] + b[2]) - (a[0] + a[1] + a[2]));
    const clairs = p.slice(0, Math.max(2, Math.round(p.length * 0.3)));
    m.fond = [0, 1, 2].map(k => Math.round(clairs.reduce((s, c) => s + c[k], 0) / clairs.length));
  }
  return mots;
}

async function lireMlkit(fichier, progres) {
  const { TextRecognition: tr, Filesystem: fs } = plugins();
  progres('Lecture du texte…', 40);
  let ext = TYPES_DIRECTS[fichier.type], donnees;
  if (ext) donnees = enBase64(await fichier.arrayBuffer());
  else { // autre format (HEIC…) : le navigateur le refait en JPEG
    const b = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
    const c = document.createElement('canvas');
    c.width = b.width; c.height = b.height;
    c.getContext('2d').drawImage(b, 0, 0);
    b.close && b.close();
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.92));
    c.width = c.height = 0;
    donnees = enBase64(await blob.arrayBuffer()); ext = 'jpg';
  }
  const nom = `liste-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { uri } = await fs.writeFile({ path: nom, data: donnees, directory: 'CACHE' });
  try {
    const r = await tr.processImage({ path: uri, script: 'LATIN' });
    progres('Lecture du texte…', 90);
    return { lignes: lignesDeBlocs(r.blocks), boites: boitesDeBlocs(r.blocks), mots: motsDeBlocs(r.blocks) }; // positions : pixels de la photo (redressée)
  } finally { fs.deleteFile({ path: nom, directory: 'CACHE' }).catch(() => {}); }
}

/**
 * Prépare la photo pour Tesseract (comme Budget) : largeur ~1600 px, puis noir et blanc par zone (seuil local de Bradley),
 * ce qui enlève les ombres et le papier gris.
 */
async function preparerImage(fichier, largeur = 1600) {
  const bitmap = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  const echelle = Math.min(2, largeur / bitmap.width, 4000 / bitmap.height);
  const canvas = document.createElement('canvas');
  const w = canvas.width = Math.max(1, Math.round(bitmap.width * echelle));
  const ht = canvas.height = Math.max(1, Math.round(bitmap.height * echelle));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, w, ht);
  bitmap.close && bitmap.close();
  const img = ctx.getImageData(0, 0, w, ht);
  const p = img.data;
  const gris = new Uint8ClampedArray(w * ht);
  let somme = 0;
  for (let i = 0, j = 0; i < p.length; i += 4, j++) { gris[j] = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; somme += gris[j]; }
  // Capture d'écran en mode sombre (texte clair sur fond foncé) : on inverse d'abord.
  if (somme / gris.length < 110) for (let j = 0; j < gris.length; j++) gris[j] = 255 - gris[j];
  const W = w + 1;
  const integ = new Uint32Array(W * (ht + 1));
  for (let y = 1; y <= ht; y++) {
    let ligne = 0;
    for (let x = 1; x <= w; x++) {
      ligne += gris[(y - 1) * w + (x - 1)];
      integ[y * W + x] = integ[(y - 1) * W + x] + ligne;
    }
  }
  const demi = Math.max(8, Math.round(w / 32)), seuil = 0.15;
  for (let y = 0; y < ht; y++) {
    const y1 = Math.max(0, y - demi), y2 = Math.min(ht, y + demi + 1);
    for (let x = 0; x < w; x++) {
      const x1 = Math.max(0, x - demi), x2 = Math.min(w, x + demi + 1);
      const s = integ[y2 * W + x2] - integ[y1 * W + x2] - integ[y2 * W + x1] + integ[y1 * W + x1];
      const v = gris[y * w + x] * (x2 - x1) * (y2 - y1) < s * (1 - seuil) ? 0 : 255;
      const k = (y * w + x) * 4;
      p[k] = p[k + 1] = p[k + 2] = v;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

async function lireTesseract(fichier, progres, colonnes = false) {
  const r = await lireTesseractA(fichier, progres, colonnes, 1600);
  // Recto de fiche « 250 g | 500 g » (petits caractères) : relu en plus grand. Pas pour les étapes : elles se lisent mieux ainsi.
  if (colonnes && r.boites.filter(b => /\d\s*[a-zé.]*\s*[|¦]/i.test(b.t)).length >= 3) {
    try { return await lireTesseractA(fichier, (t, pct) => progres('Petits caractères : ' + t.toLowerCase(), pct), colonnes, 2600); } catch { return r; }
  }
  return r;
}

async function lireTesseractA(fichier, progres, colonnes, largeur) {
  progres('Préparation de l\'image…', 5);
  const canvas = await preparerImage(fichier, largeur);
  progres('Chargement du module de lecture…', 10);
  const Tesseract = await chargerTesseract();
  const worker = await Tesseract.createWorker(['fra', 'eng'], 1, {
    logger: m => {
      if (m.status === 'recognizing text') progres('Lecture du texte…', 30 + m.progress * 65);
      else if (m.status && m.status.includes('loading')) progres('Chargement du module de lecture…', 10 + (m.progress || 0) * 20);
    }
  });
  try {
    // Liste : une seule colonne (mode 4). Recette : page avec colonnes (mode 3), sinon deux colonnes sont collées en une ligne.
    await worker.setParameters({ tessedit_pageseg_mode: colonnes ? '3' : '4', preserve_interword_spaces: '1' });
    const { data } = await worker.recognize(canvas);
    const boites = colonnes ? boitesTesseract(data.lines) : [];
    const mots = colonnes ? motsTesseract(data.lines) : [];
    return { lignes: String(data.text || '').split('\n'), boites, mots, largeur: canvas.width, hauteur: canvas.height };
  } finally {
    canvas.width = canvas.height = 0;
    worker.terminate().catch(() => {});
  }
}

/**
 * Lignes Tesseract avec position. Tesseract colle souvent deux colonnes sur une même ligne (« 1. RÔTIR …     2. CUIRE … ») :
 * on coupe la ligne là où il y a un grand espace entre deux mots.
 */
export function boitesTesseract(lignes) {
  const res = [];
  for (const l of lignes || []) {
    const mots = (l.words || []).filter(m => String(m.text || '').trim() && m.bbox);
    if (!mots.length) { const t = String(l.text || '').trim(); if (t && l.bbox) res.push({ t, g: l.bbox.x0, d: l.bbox.x1, h: l.bbox.y0, b: l.bbox.y1 }); continue; }
    // Hauteur d'un mot (médiane) : la boîte de la ligne entière est trop haute quand la photo est de travers.
    const hs = mots.map(m => m.bbox.y1 - m.bbox.y0).sort((x, y) => x - y);
    const haut = hs[Math.floor(hs.length / 2)] || 10;
    let morceau = null;
    for (const m of mots) {
      if (morceau && m.bbox.x0 - morceau.d > Math.max(1.0 * haut, 20)) { res.push(morceau); morceau = null; }
      if (!morceau) morceau = { t: '', g: m.bbox.x0, d: m.bbox.x1, h: m.bbox.y0, b: m.bbox.y1 };
      morceau.t = (morceau.t ? morceau.t + ' ' : '') + String(m.text).trim();
      morceau.d = m.bbox.x1; morceau.h = Math.min(morceau.h, m.bbox.y0); morceau.b = Math.max(morceau.b, m.bbox.y1);
    }
    if (morceau) res.push(morceau);
  }
  return res;
}

/**
 * Lit le texte d'une image : { lignes, boites (lignes avec position), moteur } ('mlkit' | 'secours').
 * progres(texte, pourcentage) ; surMoteur(moteur) quand on sait lequel sert ; colonnes = page en colonnes (recette).
 */
export async function lireImage(fichier, progres = () => {}, surMoteur = () => {}, { colonnes = false } = {}) {
  let res = null;
  if (lectureRapide()) {
    surMoteur('mlkit');
    try { res = { ...(await lireMlkit(fichier, progres)), moteur: 'mlkit' }; }
    catch (e) { console.warn('ML Kit', e); }
  }
  if (!res) { surMoteur('secours'); res = { ...(await lireTesseract(fichier, progres, colonnes)), moteur: 'secours' }; }
  // Recette : bandes de couleur des titres d'étapes (0.10.0). Une erreur ici ne doit pas empêcher la lecture.
  if (colonnes) {
    try { res.bandes = await bandesDeLaPhoto(fichier, res, progres); }
    catch (e) { console.warn('bandes', e); res.bandes = []; }
  }
  Object.defineProperty(res, 'fichier', { value: fichier, enumerable: false }); // pour « 📤 » (photo réduite), jamais dans le JSON
  return res;
}

// ------------------------------------------------------------------ netteté (photo floue, 0.14.0)

/** Seuil : tes photos nettes donnent 368 et plus ; les mêmes, floutées de 1,5 px, 47 et moins. */
export const SEUIL_FLOU = 60;

/** Netteté d'une photo : variance du laplacien sur l'image en gris, 1000 px de large. Pur : testable. */
export function nettete(gris, W, H) {
  let s = 0, s2 = 0, n = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const l = 4 * gris[i] - gris[i - 1] - gris[i + 1] - gris[i - W] - gris[i + W];
    s += l; s2 += l * l; n++;
  }
  return n ? s2 / n - (s / n) ** 2 : 0;
}

/** -> netteté de la photo (nombre ; grand = net), ou null si on ne peut pas la mesurer. */
export async function mesurerNettete(fichier) {
  try {
    const bm = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
    const W = 1000, H = Math.max(3, Math.round(bm.height * W / bm.width));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bm, 0, 0, W, H);
    bm.close && bm.close();
    const px = ctx.getImageData(0, 0, W, H).data;
    const gris = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) gris[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    c.width = c.height = 0;
    return nettete(gris, W, H);
  } catch (e) { console.warn('netteté', e); return null; }
}

// ------------------------------------------------------------------ bandes de couleur (titres d'étapes, 0.10.0)

const ecart = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/**
 * Bandes de couleur unie sur une image RGBA (W × H) : bandeau vert de HelloFresh, bleu pâle de Goodfood…
 * Une bande = rectangle long et bas, d'une seule couleur (avec du texte dedans), d'une autre couleur que la page juste dessous.
 * -> [{ g, d, h, b, couleur }] en fractions de l'image (0 à 1). Pur : testable.
 */
export function trouverBandes(px, W, H) {
  const coul = (x, y) => { const i = (y * W + x) * 4; return [px[i], px[i + 1], px[i + 2]]; };
  const lignes = [];
  for (let y = 0; y < H; y++) {
    // Morceaux de même couleur sur la ligne, puis recollés par-dessus les lettres (même couleur, petit trou).
    const runs = [];
    let run = null;
    for (let x = 0; x < W; x++) {
      const c = coul(x, y);
      if (run && ecart(c, run.m) <= 20) { run.n++; run.x1 = x; for (let k = 0; k < 3; k++) run.m[k] += (c[k] - run.m[k]) / run.n; }
      else { if (run && run.n >= 2) runs.push(run); run = { x0: x, x1: x, n: 1, m: c.slice() }; }
    }
    if (run && run.n >= 2) runs.push(run);
    const segs = [];
    for (const r of runs) {
      const s = segs[segs.length - 1];
      if (s && r.x0 - s.x1 <= 0.03 * W && ecart(r.m, s.m) <= 18) { s.plein += r.n; s.x1 = r.x1; }
      else segs.push({ x0: r.x0, x1: r.x1, plein: r.n, m: r.m });
    }
    lignes.push(segs.filter(s => s.x1 - s.x0 >= 0.12 * W && s.plein >= 0.5 * (s.x1 - s.x0 + 1)));
  }
  // Rectangles : morceaux qui se suivent d'une ligne à l'autre (même couleur, mêmes bords).
  const rects = [];
  for (let y = 0; y < H; y++) for (const s of lignes[y]) {
    const r = rects.find(q => q.y1 >= y - 3 && q.y1 < y && ecart(q.m, s.m) <= 22 &&
      Math.min(q.x1, s.x1) - Math.max(q.x0, s.x0) >= 0.7 * Math.min(q.x1 - q.x0, s.x1 - s.x0));
    if (r) { r.y1 = y; r.x0 = Math.min(r.x0, s.x0); r.x1 = Math.max(r.x1, s.x1); r.lignes++; }
    else rects.push({ x0: s.x0, x1: s.x1, y0: y, y1: y, m: s.m, lignes: 1 });
  }
  // Candidats : longs, bas, bien colorés (pas la page, même jaunie par la lumière), pas collés au bord de la photo (la table).
  const chroma = m => Math.max(...m) - Math.min(...m);
  // Même teinte, même si l'éclairage change d'un bout à l'autre de la page (bande du bas plus sombre).
  const memeTeinte = (a, b) => {
    const sa = a[0] + a[1] + a[2] || 1, sb = b[0] + b[1] + b[2] || 1;
    return Math.max(...[0, 1, 2].map(k => Math.abs(a[k] / sa - b[k] / sb))) <= 0.06 && sa / sb > 0.55 && sa / sb < 1.8;
  };
  const cand = rects.filter(r => {
    const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1;
    return w >= 0.12 * W && h >= 4 && h <= 0.12 * W && w / h >= 3.5 && r.lignes >= 0.5 * h && chroma(r.m) >= 0.2 * Math.max(...r.m) && chroma(r.m) >= 14 && r.y0 > 0.005 * H && r.y1 < 0.995 * H;
  });
  // Les vraies bandes ont toutes la même couleur et à peu près la même hauteur : on garde le groupe le plus nombreux.
  const groupes = [];
  for (const r of cand) {
    const g = groupes.find(q => memeTeinte(q.m, r.m));
    if (g) { g.l.push(r); g.m = g.m.map((v, k) => v + (r.m[k] - v) / g.l.length); } else groupes.push({ m: r.m.slice(), l: [r] });
  }
  const note = g => {
    const hs = g.l.map(r => r.y1 - r.y0 + 1).sort((x, y) => x - y), med = hs[Math.floor(hs.length / 2)];
    return g.l.filter(r => Math.abs(r.y1 - r.y0 + 1 - med) <= 0.6 * med).length + chroma(g.m) / 1000;
  };
  groupes.sort((x, y) => note(y) - note(x));
  // Le groupe qui donne le plus de bandes (le bois de la table ou les encadrés de côté en donnent moins).
  let meilleur = [];
  for (const g of groupes.slice(0, 5)) {
    if (note(g) < 2) break;
    const bandes = agrandir(g);
    if (bandes.length > meilleur.length) meilleur = bandes;
  }
  if (meilleur.length < 2) return [];
  return completerGrille(meilleur);

  /**
   * Fiches en grille : une bande manquée (soleil, reflet) se devine. Rangées et colonnes des bandes trouvées ;
   * une case vide d'une rangée qui a une colonne connue ailleurs est gardée si elle est bien colorée à cet endroit.
   */
  function completerGrille(bandes) {
    const rangees = [], cols = [];
    for (const r of bandes) {
      const y = rangees.find(q => Math.abs(q.h - r.h) < 0.03); if (y) y.l.push(r); else rangees.push({ h: r.h, b: r.b, l: [r] });
      const x = cols.find(q => Math.abs(q.g - r.g) < 0.03 && Math.abs(q.d - r.d) < 0.03); if (!x) cols.push({ g: r.g, d: r.d });
    }
    if (rangees.length < 2 || cols.length < 2) return bandes;
    const res = [...bandes];
    for (const y of rangees) for (const x of cols) {
      if (y.l.some(r => Math.min(r.d, x.d) - Math.max(r.g, x.g) > 0.5 * (x.d - x.g))) continue;
      const h0 = Math.min(...y.l.map(r => r.h)), b0 = Math.max(...y.l.map(r => r.b));
      let n = 0, t = 0;
      for (let py = Math.round(h0 * H); py < Math.round(b0 * H); py++) for (let px = Math.round(x.g * W); px < Math.round(x.d * W); px += 2) {
        const c = coul(px, py); t++; if (chroma(c) >= 0.15 * Math.max(...c) && memeTeinte(c, y.l[0].couleur)) n++;
      }
      if (t && n >= 0.35 * t) res.push({ g: x.g, d: x.d, h: h0, b: b0, couleur: y.l[0].couleur, devinee: true });
    }
    return res.sort((a, b) => a.h - b.h || a.g - b.g);
  }

  function agrandir(g) {
    const coulBande = g.m;
    const res = [];
    for (const r of g.l) {
      const proche = (x, y) => { const c = coul(x, y); return ecart(c, r.m) <= 26 || (memeTeinte(c, r.m) && chroma(c) >= 0.2 * Math.max(...c)); };
      const part = (y, x0, x1) => { let n = 0, t = 0; for (let x = x0; x <= x1; x += 2) { t++; if (proche(x, y)) n++; } return t ? n / t : 0; };
      const partCol = (x, y0, y1) => { let n = 0, t = 0; for (let y = y0; y <= y1; y++) { t++; if (proche(x, y)) n++; } return t ? n / t : 0; };
      // Agrandir jusqu'aux vrais bords de la bande (les lignes de texte la coupent).
      let y0 = r.y0, y1 = r.y1;
      while (y0 > 0 && part(y0 - 1, r.x0, r.x1) >= 0.4) y0--;
      while (y1 < H - 1 && part(y1 + 1, r.x0, r.x1) >= 0.4) y1++;
      let x0 = r.x0, x1 = r.x1;
      while (x0 > 0 && partCol(x0 - 1, y0, y1) >= 0.5) x0--;
      while (x1 < W - 1 && partCol(x1 + 1, y0, y1) >= 0.5) x1++;
      res.push({ x0, x1, y0, y1, m: r.m });
    }
    // Morceaux d'une même bande : un seul rectangle.
    res.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    const fus = [];
    for (const r of res) {
      const f = fus.find(q => r.y0 <= q.y1 + 0.015 * H && r.y1 >= q.y0 - 0.015 * H && Math.min(q.x1, r.x1) - Math.max(q.x0, r.x0) > -0.01 * W);
      if (f) { f.y0 = Math.min(f.y0, r.y0); f.y1 = Math.max(f.y1, r.y1); f.x0 = Math.min(f.x0, r.x0); f.x1 = Math.max(f.x1, r.x1); } else fus.push({ ...r });
    }
    return fus.filter(r => {
      const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1;
      if (h > 0.12 * W || w / h < 3.5) return false;
      // Dessous : la page, d'une autre couleur (ou plus pâle) que la bande. Le bois de la table continue : non.
      let page = 0, n = 0;
      for (let y = r.y1 + 2; y <= Math.min(H - 1, r.y1 + 2 + Math.max(h, 6)); y += 2) for (let x = r.x0; x <= r.x1; x += 3) {
        const c = coul(x, y); n++; if (ecart(c, r.m) > 35) page++;
      }
      return n > 0 && page >= 0.55 * n;
    }).map(r => ({ g: r.x0 / W, d: (r.x1 + 1) / W, h: r.y0 / H, b: (r.y1 + 1) / H, couleur: r.m.map(Math.round) }));
  }
}

/** Bandes de la photo, en coordonnées des lignes lues, avec leur texte (relu à part si besoin : texte blanc sur vert). */
async function bandesDeLaPhoto(fichier, res, progres) {
  const bm = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  try {
    if (!res.largeur) { res.largeur = bm.width; res.hauteur = bm.height; } // ML Kit : pixels de la photo
    const W = Math.min(600, bm.width), H = Math.max(1, Math.round(bm.height * W / bm.width));
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bm, 0, 0, W, H);
    const pixels = ctx.getImageData(0, 0, W, H).data;
    const bandes = trouverBandes(pixels, W, H);
    c.width = c.height = 0;
    const X = res.largeur, Y = res.hauteur;
    // Fond de chaque mot (0.11.0), seulement si les positions tombent bien dans la photo (sinon ML Kit l'a lue tournée).
    const tout = [...(res.mots || []), ...(res.boites || [])];
    if (tout.length && Math.max(...tout.map(m => m.d)) <= X * 1.05 && Math.max(...tout.map(m => m.b)) <= Y * 1.05) {
      fondsDesMots(pixels, W, H, res.mots || [], X, Y);
      fondsDesMots(pixels, W, H, res.boites || [], X, Y);
    }
    const liste = bandes.map(b => ({ g: b.g * X, d: b.d * X, h: b.h * Y, b: b.b * Y, couleur: b.couleur, titre: '' }));
    // Texte déjà lu dans la bande.
    for (const b of liste) {
      const dedans = (res.boites || []).filter(x => { const m = (x.h + x.b) / 2; return m >= b.h && m <= b.b && Math.min(x.d, b.d) - Math.max(x.g, b.g) > 0.5 * (x.d - x.g); });
      b.titre = dedans.sort((x, y) => x.g - y.g).map(x => x.t).join(' ').trim();
    }
    const aRelire = liste.filter(b => (b.titre.match(/\p{L}/gu) || []).length < 4);
    if (aRelire.length) {
      progres('Lecture des titres d\'étapes…', 96);
      const titres = await lireTitres(bm, aRelire.map(b => ({ g: b.g / X, d: b.d / X, h: b.h / Y, b: b.b / Y, couleur: b.couleur })), res.moteur);
      aRelire.forEach((b, i) => { if (titres[i]) b.titre = titres[i]; });
    }
    return liste;
  } finally { bm.close && bm.close(); }
}

/** Image d'une bande, agrandie, en gris, texte foncé sur fond clair (le blanc sur vert est inversé). */
function imageBande(bm, r) {
  // Un peu plus large que la bande trouvée : ses bouts peuvent être plus clairs (reflet) et manqués.
  const marge = 0.04 * (r.d - r.g);
  const sx = Math.max(0, Math.floor((r.g - marge) * bm.width)), sy = Math.max(0, Math.floor(r.h * bm.height));
  const sw = Math.min(bm.width - sx, Math.ceil((r.d - r.g + 2 * marge) * bm.width)), sh = Math.min(bm.height - sy, Math.ceil((r.b - r.h) * bm.height));
  const e = Math.max(1, 72 / sh);
  const c = document.createElement('canvas'); c.width = Math.round(sw * e); c.height = Math.round(sh * e);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bm, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const img = ctx.getImageData(0, 0, c.width, c.height), p = img.data;
  const fond = 0.299 * r.couleur[0] + 0.587 * r.couleur[1] + 0.114 * r.couleur[2];
  // Gris : distance à la couleur de la bande (fond -> blanc, texte -> noir), quelle que soit la couleur du texte.
  for (let i = 0; i < p.length; i += 4) {
    const d = Math.max(Math.abs(p[i] - r.couleur[0]), Math.abs(p[i + 1] - r.couleur[1]), Math.abs(p[i + 2] - r.couleur[2]));
    const v = d > 60 ? 0 : 255 - Math.round(d * 255 / 60);
    p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: c, fond };
}

async function lireTitres(bm, rects, moteur) {
  const images = rects.map(r => imageBande(bm, r));
  try {
    if (moteur === 'mlkit' && lectureRapide()) {
      const { TextRecognition: tr, Filesystem: fs } = plugins();
      const res = [];
      for (const { canvas } of images) {
        const blob = await new Promise(ok => canvas.toBlob(ok, 'image/png'));
        const nom = `bande-${Date.now()}-${Math.random().toString(36).slice(2)}.png`;
        const { uri } = await fs.writeFile({ path: nom, data: enBase64(await blob.arrayBuffer()), directory: 'CACHE' });
        try { const r = await tr.processImage({ path: uri, script: 'LATIN' }); res.push(lignesDeBlocs(r.blocks).join(' ').trim()); }
        catch { res.push(''); }
        finally { fs.deleteFile({ path: nom, directory: 'CACHE' }).catch(() => {}); }
      }
      return res;
    }
    const Tesseract = await chargerTesseract();
    const worker = await Tesseract.createWorker(['fra', 'eng'], 1);
    try {
      await worker.setParameters({ tessedit_pageseg_mode: '7' }); // une seule ligne
      const res = [];
      for (const { canvas } of images) res.push(String((await worker.recognize(canvas)).data.text || '').replace(/\s+/g, ' ').trim());
      return res;
    } finally { worker.terminate().catch(() => {}); }
  } finally { images.forEach(({ canvas }) => { canvas.width = canvas.height = 0; }); }
}

// ------------------------------------------------------------------ scanner de documents de Google (APK 0.5.0)

/** Vrai dans l'APK 0.5.0 et plus : le scanner trouve les bords, redresse et permet de recadrer. */
export const scannerDispo = () => { const p = plugins(); return !!(p && p.DocumentScanner); };

/** Ouvre le scanner. -> tableau d'images (File), vide si annulé. pages = nombre de pages au plus. */
export async function scanner(pages = 1) {
  const { DocumentScanner } = plugins();
  let r;
  try { r = await DocumentScanner.scanDocument({ galleryImportAllowed: true, pageLimit: pages, resultFormats: 'JPEG', scannerMode: 'FULL' }); }
  catch (e) { if (/cancel|annul/i.test(String(e && (e.message || e.code) || e))) return []; throw e; }
  const res = [];
  for (const [i, uri] of (r.scannedImages || []).entries()) {
    let blob = null;
    try { const rep = await fetch(window.Capacitor.convertFileSrc(uri)); if (rep.ok) blob = await rep.blob(); } catch { /* site en ligne : lire par Filesystem */ }
    if (!blob || !blob.size) {
      const { Filesystem } = plugins();
      const { data } = await Filesystem.readFile({ path: uri });
      const bin = atob(data); const oct = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) oct[k] = bin.charCodeAt(k);
      blob = new Blob([oct], { type: 'image/jpeg' });
    }
    res.push(new File([blob], 'page-' + (i + 1) + '.jpg', { type: 'image/jpeg' }));
  }
  return res;
}

// ------------------------------------------------------------------ nettoyage (pur, testé par outils/photo-test.mjs)

const DEBUT = /^\s*(?:\[[ xX✓✔]?\]|[-–—•·*+>▪◦●○□■☐☑☒✓✔✅⬜🔲▢o](?=\s)|[-–—•·*▪◦●○□■☐☑☒✓✔✅⬜🔲▢]+|\d{1,2}\s*[.)](?=\s)|\d{1,2}\s*[xX×](?=\s)|[xX×]\s*\d{1,2}(?=\s))\s*/u;
const FIN = /\s+(?:[xX×]\s*\d{1,2}|\d{1,2}\s*[xX×])\s*$/;
const HEURE = /\b\d{1,2}\s*[:h]\s*\d{2}\b/;

/** Une ligne lue → nom d'article propre (puces, cases, numéros et « 2x » enlevés). */
export function nettoyerLigne(t) {
  let s = String(t || '').replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 4; i++) { const avant = s; s = s.replace(DEBUT, ''); if (s === avant) break; }
  s = s.replace(FIN, '').replace(/^[\s,;:.\-–—]+|[\s,;:\-–—]+$/g, '').trim();
  return s ? s.charAt(0).toLocaleUpperCase('fr-CA') + s.slice(1) : '';
}

/**
 * Lignes lues → articles proposés [{ t, coche, raison }].
 * Décochés d'avance : sans lettres (heures, chiffres), une seule lettre, phrases longues, déjà dans la liste.
 * Doublons de la photo retirés.
 */
export function proposer(lignes, nomsListe = []) {
  const dans = new Set(nomsListe.map(n => normaliser(n)));
  const vus = new Set(), res = [];
  for (const brut of lignes) {
    const t = nettoyerLigne(brut);
    if (!t) continue;
    const cle = normaliser(t);
    if (!cle || vus.has(cle)) continue;
    vus.add(cle);
    const lettres = (t.match(/\p{L}/gu) || []).length;
    let raison = '';
    if (lettres < 2) raison = 'pas un article ?';
    else if (HEURE.test(t) && lettres < 6) raison = 'heure ?';
    else if (t.length > 40 || t.split(' ').length > 6) raison = 'phrase ?';
    else if (dans.has(cle)) raison = 'déjà dans la liste';
    res.push({ t, coche: !raison, raison });
    if (res.length >= 80) break;
  }
  return res;
}
