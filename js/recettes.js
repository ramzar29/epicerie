// Recettes : lire les lignes d'ingrédients (« 2 tasses de farine »), changer les portions, additionner les quantités.
// Pur (sans écran) : testé par outils/recettes-test.mjs.
import { mots, normaliser } from './recherche.js';

// Unités connues : forme au singulier, au pluriel, et les façons de l'écrire (sans accents, en minuscules).
const UNITES = [
  ['tasse', 'tasse', 'tasses', 'tasse', 'tasses', 'tas.', 'cup', 'cups'],
  ['cs', 'c. à soupe', 'c. à soupe', 'c. a soupe', 'c.a soupe', 'c a soupe', 'c.a.s.', 'c.a.s', 'c. a s.', 'cas', 'c.s.', 'cs', 'tbsp',
    'cuillere a soupe', 'cuilleres a soupe', 'cuil. a soupe', 'c. soupe', 'c. a table', 'c.a table', 'cuillere a table', 'cuilleres a table', 'c. table'],
  ['ct', 'c. à thé', 'c. à thé', 'c. a the', 'c.a the', 'c a the', 'c.a.t.', 'c.a.t', 'c. a t.', 'cat', 'c.t.', 'ct', 'tsp',
    'cuillere a the', 'cuilleres a the', 'cuil. a the', 'c. the', 'cuillere a cafe', 'cuilleres a cafe', 'c. a cafe'],
  ['lb', 'lb', 'lb', 'lb', 'lbs', 'livre', 'livres'],
  ['oz', 'oz', 'oz', 'oz', 'onces', 'once'],
  ['kg', 'kg', 'kg', 'kg', 'kilo', 'kilos'],
  ['g', 'g', 'g', 'g', 'gr', 'gramme', 'grammes'],
  ['ml', 'ml', 'ml', 'ml', 'millilitre', 'millilitres'],
  ['l', 'l', 'l', 'l', 'litre', 'litres'],
  ['boite', 'boîte', 'boîtes', 'boite', 'boites', 'conserve', 'conserves', 'canne', 'cannes'],
  ['paquet', 'paquet', 'paquets', 'paquet', 'paquets', 'pqt', 'paq.'],
  ['sachet', 'sachet', 'sachets', 'sachet', 'sachets', 'enveloppe', 'enveloppes'],
  ['pincee', 'pincée', 'pincées', 'pincee', 'pincees'],
  ['gousse', 'gousse', 'gousses', 'gousse', 'gousses'],
  ['tranche', 'tranche', 'tranches', 'tranche', 'tranches'],
  ['botte', 'botte', 'bottes', 'botte', 'bottes'],
  ['pot', 'pot', 'pots', 'pot', 'pots'],
  ['contenant', 'contenant', 'contenants', 'contenant', 'contenants'],
  ['bouteille', 'bouteille', 'bouteilles', 'bouteille', 'bouteilles'],
  ['sac', 'sac', 'sacs', 'sac', 'sacs'],
  ['barquette', 'barquette', 'barquettes', 'barquette', 'barquettes'],
  ['tige', 'tige', 'tiges', 'tige', 'tiges'],
  ['branche', 'branche', 'branches', 'branche', 'branches'],
  ['feuille', 'feuille', 'feuilles', 'feuille', 'feuilles'],
  ['morceau', 'morceau', 'morceaux', 'morceau', 'morceaux'],
  ['poignee', 'poignée', 'poignées', 'poignee', 'poignees'],
  ['douzaine', 'douzaine', 'douzaines', 'douzaine', 'douzaines'],
  ['filet', 'filet', 'filets', 'filet', 'filets'],
  ['brique', 'brique', 'briques', 'brique', 'briques'],
  ['rouleau', 'rouleau', 'rouleaux', 'rouleau', 'rouleaux'],
].map(([id, s, p, ...alias]) => ({ id, s, p, alias }));
const PAR_ID = new Map(UNITES.map(u => [u.id, u]));
const ALIAS = UNITES.flatMap(u => u.alias.map(a => [a, u])).sort((a, b) => b[0].length - a[0].length);
const METRIQUES = new Set(['g', 'ml']);

const FRACTIONS = { '½': 1 / 2, '¼': 1 / 4, '¾': 3 / 4, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 };
const JOLIES = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']];

/** Minuscules sans accents, même longueur que le texte d'origine (pour couper l'original au bon endroit). */
const simple = s => String(s).normalize('NFC').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Un nombre au début de t (à partir de i) : « 2 », « 1,5 », « 1/2 », « ½ », « 1 ½ », « 1 1/2 », « 1½ ». */
function lireNombre(t, i) {
  const reste = t.slice(i);
  let m;
  if ((m = reste.match(/^(\d+)\s*([½¼¾⅓⅔⅛⅜⅝⅞])/))) return { v: +m[1] + FRACTIONS[m[2]], fin: i + m[0].length };
  if ((m = reste.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)/)) && +m[3]) return { v: +m[1] + m[2] / m[3], fin: i + m[0].length };
  if ((m = reste.match(/^(\d+)\s*\/\s*(\d+)/)) && +m[2]) return { v: m[1] / m[2], fin: i + m[0].length };
  if ((m = reste.match(/^\d+(?:[.,]\d+)?/))) return { v: parseFloat(m[0].replace(',', '.')), fin: i + m[0].length };
  if ((m = reste.match(/^[½¼¾⅓⅔⅛⅜⅝⅞]/))) return { v: FRACTIONS[m[0]], fin: i + 1 };
  return null;
}

/** Quantité et unité au début d'un texte : { v, v2 (intervalle « 2 à 3 »), unite, fin } ou null. */
function lireQuantite(t) {
  const debut = t.match(/^\s*/)[0].length;
  const n = lireNombre(t, debut);
  if (!n) return null;
  let fin = n.fin, v2 = null;
  const inter = t.slice(fin).match(/^\s*(?:-|–|à|a|ou)\s*/i);
  if (inter) { const n2 = lireNombre(t, fin + inter[0].length); if (n2 && n2.v > n.v) { v2 = n2.v; fin = n2.fin; } }
  let unite = null;
  const apres = t.slice(fin).match(/^\s*/)[0].length;
  const s = simple(t.slice(fin + apres));
  for (const [a, u] of ALIAS) {
    if (!s.startsWith(a)) continue;
    const suivant = s.charAt(a.length);
    if (a.endsWith('.') || suivant === '' || /[\s,()/]/.test(suivant)) { unite = u; fin += apres + a.length; break; }
  }
  // Format entre parenthèses juste après : « 1 boîte (540 ml) » (fait partie de la quantité, ne change pas avec les portions).
  const format = t.slice(fin).match(/^\s*(\([^)]*\))/);
  return { v: n.v, v2, unite, format: format ? format[1] : '', fin: fin + (format ? format[0].length : 0) };
}

/**
 * Une ligne d'ingrédient : { texte, qte (texte d'origine de la quantité), v, v2, unite, format, nom, nomListe }.
 * Sans nombre au début (« Sel et poivre », « une pincée de sel ») : v = null, nom = la ligne.
 */
export function lireIngredient(ligne) {
  const texte = String(ligne || '').replace(/^\s*(?:[-•*·▪●◦]|\d+[.)](?=\s))\s*/, '').trim();
  const q = lireQuantite(texte);
  if (!q) return { texte, qte: '', v: null, v2: null, unite: null, format: '', nom: texte, nomListe: nomPourListe(texte) };
  let nom = texte.slice(q.fin).trim().replace(/^(?:de |d'|d’|of )/i, '').trim();
  if (!nom) nom = texte; // « 2 » seul : pas un ingrédient lisible
  return { texte, qte: texte.slice(0, q.fin).trim(), v: q.v, v2: q.v2, unite: q.unite ? q.unite.id : null, format: q.format, nom, nomListe: nomPourListe(nom) };
}

/** Nom à mettre dans la liste : sans la préparation après la virgule (« Oignon, haché » -> « Oignon »), majuscule. */
function nomPourListe(nom) {
  const t = String(nom).split(/,|\s\(|;/)[0].trim() || String(nom).trim();
  return t.charAt(0).toLocaleUpperCase('fr-CA') + t.slice(1);
}

/**
 * Titre de section dans les ingrédients (0.21.0) : « # Vinaigrette » ou « Vinaigrette : » (sans quantité au début).
 * -> le titre, ou null si la ligne est un ingrédient.
 */
export function titreSection(ligne) {
  const l = String(ligne || '').trim();
  const d = l.match(/^#+\s*(.*)$/);
  if (d) return d[1].replace(/\s*:\s*$/, '').trim();
  const c = l.replace(/^\s*(?:[-•*·▪●◦])\s*/, '').match(/^(.{2,50}?)\s*:\s*$/);
  if (c && /\p{L}/u.test(c[1]) && !lireQuantite(c[1])) return c[1].trim();
  return null;
}

const lignesDe = texte => String(texte || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);

/** Ingrédients d'une recette (une ligne par ingrédient ; lignes vides et titres de section ignorés). */
export const lireIngredients = texte => lignesDe(texte).filter(l => titreSection(l) === null).map(lireIngredient);

/** Ingrédients par section : [{ titre ('' = avant le 1er titre), ingredients: [...] }] ; sections vides de titre sans ingrédient gardées. */
export function lireSections(texte) {
  const sections = [{ titre: '', ingredients: [] }];
  for (const l of lignesDe(texte)) {
    const t = titreSection(l);
    if (t !== null) sections.push({ titre: t, ingredients: [] });
    else sections[sections.length - 1].ingredients.push(lireIngredient(l));
  }
  return sections.filter(s => s.titre || s.ingredients.length);
}

/** Étapes : une par ligne, sans la numérotation écrite à la main (« 1. », « 2) », « - »). */
export const lireEtapes = texte => String(texte || '').split(/\r?\n/)
  .map(l => l.trim().replace(/^(?:\d+\s*[.)-]|[-•*·])\s*/, '').trim()).filter(Boolean);

/**
 * Étapes groupées : « # Titre » (0.9.0) ou « Titre : » (0.7.1) commence une étape, les lignes dessous (« - … ») sont ses points.
 * « # » seul = étape sans titre. Sans aucun titre : une étape par ligne, comme avant. -> [{ titre, points: [...] }]
 */
export function lireEtapesGroupees(texte) {
  const lignes = String(texte || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const diese = l => /^#(?!#)/.test(l);
  const estTitre = l => diese(l) || (/:\s*$/.test(l) && !/^[-•*·]/.test(l) && l.length <= 80);
  if (!lignes.some(estTitre)) return lireEtapes(texte).map(t => ({ titre: '', points: [t] }));
  const res = [];
  for (const l of lignes) {
    if (diese(l)) { res.push({ titre: l.replace(/^#\s*(?:\d{1,2}\b\s*[.)-]?\s*)?/, '').trim(), points: [] }); continue; }
    if (estTitre(l)) { res.push({ titre: l.replace(/^(?:\d+\s*[.)-]|[ée]tape\s*\d+\s*[:.-]?)?\s*/i, '').replace(/\s*:\s*$/, '') || l.replace(/\s*:\s*$/, ''), points: [] }); continue; }
    const point = l.replace(/^[-•*·]\s*/, '');
    if (!res.length) res.push({ titre: '', points: [] });
    res[res.length - 1].points.push(point);
  }
  return res;
}

/**
 * Étapes -> texte enregistré (0.9.0) : « # Titre » puis « - point ». Sans aucun titre et un seul point par étape :
 * une étape par ligne (comme les recettes écrites à la main).
 */
export function texteDesEtapes(etapes) {
  const l = (etapes || []).map(e => ({ titre: String(e.titre || '').replace(/\s+/g, ' ').trim(),
    points: (e.points || []).map(p => String(p).replace(/^[-•*·]\s*/, '').trim()).filter(Boolean) })).filter(e => e.titre || e.points.length);
  if (l.every(e => !e.titre && e.points.length === 1)) return l.map(e => e.points[0]).join('\n');
  return l.flatMap(e => ['# ' + e.titre, ...e.points.map(p => '- ' + p)].map(x => x.trimEnd())).join('\n');
}

/** Nombre joli : 1,5 -> « 1 ½ », 0,333 -> « ⅓ », 2,25 -> « 2 ¼ », sinon 1 décimale (2 si < 1). */
export function texteNombre(v, unite = null) {
  if (!Number.isFinite(v)) return '';
  if (METRIQUES.has(unite) && v >= 10) return String(Math.round(v));
  const entier = Math.floor(v + 0.02), reste = v - entier;
  if (Math.abs(reste) < 0.02) return String(entier);
  const f = JOLIES.find(([x]) => Math.abs(reste - x) < 0.03);
  if (f) return entier ? entier + ' ' + f[1] : f[1];
  return String(Math.round(v * (v < 1 ? 100 : 10)) / (v < 1 ? 100 : 10)).replace('.', ',');
}

/** Quantité écrite : « 2 tasses », « 1 ½ lb », « 2 à 3 », « 2 boîtes (540 ml) ». */
export function texteQuantite(v, v2, unite, format = '') {
  if (!Number.isFinite(v)) return '';
  const u = unite ? PAR_ID.get(unite) : null;
  const n = texteNombre(v, unite) + (v2 ? ' à ' + texteNombre(v2, unite) : '');
  const mot = u ? ((v2 || v) >= 2 ? u.p : u.s) : '';
  return [n, mot, format].filter(Boolean).join(' ');
}

/** Quantité de l'ingrédient pour un facteur de portions (1 = la recette telle qu'écrite, texte d'origine gardé). */
export function quantitePour(ing, facteur) {
  if (ing.v === null) return '';
  if (Math.abs(facteur - 1) < 1e-9) return ing.qte;
  const format = MESURES.has(ing.unite) ? formatPour(ing.format, facteur) : ing.format;
  return texteQuantite(ing.v * facteur, ing.v2 ? ing.v2 * facteur : null, ing.unite, format);
}

/** Unités de mesure : leur équivalent entre parenthèses change avec les portions (0.19.0).
 * « 5 tasses (1,25 L) » x2 -> « 10 tasses (2,5 L) ». Un contenant garde sa taille : « 2 boîtes (540 ml) ». */
const MESURES = new Set(['tasse', 'cs', 'ct', 'lb', 'oz', 'kg', 'g', 'ml', 'l']);

/** Chaque nombre de « (125 mL) » multiplié par le facteur ; l'unité écrite est gardée telle quelle. */
function formatPour(format, facteur) {
  if (!format) return format;
  let res = '', i = 0;
  while (i < format.length) {
    const avant = i === 0 ? '' : format.charAt(i - 1);
    const n = /[\d½¼¾⅓⅔⅛⅜⅝⅞]/.test(format.charAt(i)) && !/[\d.,]/.test(avant) ? lireNombre(format, i) : null;
    if (!n) { res += format.charAt(i); i++; continue; }
    const u = simple(format.slice(n.fin)).trim().match(/^(ml|g|l|kg)\b/);
    const v = n.v * facteur;
    // Litres et kilos en décimales (« 2,5 L »), ml et g arrondis, le reste en fractions (« 2 ½ po »).
    res += u && (u[1] === 'l' || u[1] === 'kg') ? String(Math.round(v * 100) / 100).replace('.', ',') : texteNombre(v, u ? u[1] : null);
    i = n.fin;
  }
  return res;
}

/** Portions écrites dans la recette (« 6 », « 12 muffins », « 4 à 6 ») -> nombre, ou null. */
export function nombrePortions(texte) {
  const n = lireNombre(String(texte || '').trim(), 0);
  return n && n.v > 0 ? n.v : null;
}

/** Même article ? (« Pommes de terre » = « pomme de terre », sans accents ni petits mots). */
export function memeArticle(a, b) {
  const cle = t => mots(t).join(' ') || normaliser(t);
  return cle(a) !== '' && cle(a) === cle(b);
}

/**
 * Additionne une quantité à celle déjà dans la liste.
 * Même unité (ou sans unité des deux côtés) : somme (« 1 lb » + « 2 lb » = « 3 lb ») ; sinon les deux (« 1 lb + 500 g »).
 * Rien dans la liste : la nouvelle quantité. Rien à ajouter : celle de la liste.
 */
export function additionner(existant, ajout) {
  existant = String(existant || '').trim(); ajout = String(ajout || '').trim();
  if (!existant) return ajout;
  if (!ajout) return existant;
  const parties = existant.split(/\s+\+\s+/);
  const b = lireQuantite(ajout);
  const fini = b && b.fin >= ajout.length - 0;
  if (b && fini && !b.v2) {
    for (let i = 0; i < parties.length; i++) {
      const a = lireQuantite(parties[i]);
      if (!a || a.v2 || a.fin < parties[i].length || a.format !== b.format) continue;
      if ((a.unite ? a.unite.id : null) !== (b.unite ? b.unite.id : null)) continue;
      parties[i] = texteQuantite(a.v + b.v, null, a.unite ? a.unite.id : null, a.format);
      return parties.join(' + ');
    }
  }
  return [...parties, ajout].join(' + ');
}

/** Minutes d'un temps écrit (« 1 h 15 », « 35 min », « 1h30 », « 20 minutes ») ou null. */
export function minutes(texte) {
  const t = String(texte || '').toLowerCase().replace(',', '.');
  const hm = t.match(/(\d+(?:\.\d+)?)\s*(?:h|heures?)\s*(\d+)?/);
  const m = t.match(/(\d+)\s*(?:min|minutes?|mn)\b/);
  if (hm) return Math.round(Number(hm[1]) * 60 + Number(hm[2] || (m ? m[1] : 0)));
  if (m) return Number(m[1]);
  return null;
}

export function texteMinutes(n) {
  if (n < 60) return n + ' min';
  return Math.floor(n / 60) + ' h' + (n % 60 ? ' ' + String(n % 60).padStart(2, '0') : '');
}

// Température du four : 3 chiffres, ° ou « degrés » (facultatif), F ou C (« 450°F », « 375 °F », « 200 degrés C »).
const RE_TEMP_FOUR = /\b\d{3}\s*(?:°|º|degr[ée]s?)?\s*[FC]\b/gi;
/**
 * Une ligne d'instructions coupée en morceaux (0.11.4) : textes (string) et températures du four ({ four: '450°F' }).
 * Seulement si la ligne contient le mot « four » (pas « enfourner », « fourchette ») ; le texte n'est pas changé.
 */
export function morceauxFour(texte) {
  const s = String(texte || '');
  if (!/(^|[^\p{L}])four([^\p{L}]|$)/iu.test(s)) return [s];
  const res = [];
  let i = 0;
  for (const m of s.matchAll(RE_TEMP_FOUR)) {
    if (m.index > i) res.push(s.slice(i, m.index));
    res.push({ four: m[0] });
    i = m.index + m[0].length;
  }
  if (i < s.length) res.push(s.slice(i));
  return res.length ? res : [s];
}

/** Temps total écrit, sinon préparation + cuisson additionnées (si les deux se lisent), sinon ''. */
export function tempsTotal(r) {
  if (r.total) return r.total;
  const a = minutes(r.prep), b = minutes(r.cuisson);
  return a !== null && b !== null ? texteMinutes(a + b) : '';
}
