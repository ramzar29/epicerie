// Photo ou capture d'écran d'une liste -> lignes de texte -> articles proposés (méthode reprise de Budget Android).
// Dans l'APK : ML Kit de Google (dans le téléphone, rapide, sans Internet). Ailleurs, ou si ML Kit échoue : Tesseract.js.
// La photo ne quitte jamais le téléphone et n'est jamais gardée (fichier temporaire du cache effacé tout de suite).
import { normaliser } from './recherche.js';

export const MOTEURS = { mlkit: '⚡ ML Kit', secours: '🐢 Lecture de secours' };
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
    return { lignes: lignesDeBlocs(r.blocks), boites: boitesDeBlocs(r.blocks) };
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
    return { lignes: String(data.text || '').split('\n'), boites };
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
  if (lectureRapide()) {
    surMoteur('mlkit');
    try { return { ...(await lireMlkit(fichier, progres)), moteur: 'mlkit' }; }
    catch (e) { console.warn('ML Kit', e); }
  }
  surMoteur('secours');
  return { ...(await lireTesseract(fichier, progres, colonnes)), moteur: 'secours' };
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
