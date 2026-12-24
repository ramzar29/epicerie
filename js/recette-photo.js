// Recette lue sur une photo : ranger les lignes de texte dans les cases de la fiche (nom, portions, temps, four,
// ingrédients, étapes, notes). Pur (sans écran) : testé par outils/recette-photo-test.mjs. L'utilisateur relit toujours ensuite.
import { lireIngredient, lireEtapesGroupees } from './recettes.js';
import { casse } from './recherche.js';

/** Minuscules sans accents (pour reconnaître les titres de section). */
const simple = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe');

// Titres de section, seuls sur leur ligne (« Ingrédients », « Préparation : », « Étapes »).
const SECTIONS = [
  ['ingredients', /^(ingredients?|ce qu'il (vous )?faut|il vous faut|liste d'epicerie|ingredients pour .*)$/],
  ['preparation', /^(preparation|methode|etapes?|instructions?|directions?|marche a suivre|mode de preparation|realisation|deroulement)$/],
  ['etapesCuisson', /^(cuisson|cuire|mode de cuisson)$/],
  ['notes', /^(notes?|astuces?|conseils?|variantes?|trucs?|le truc du chef|suggestions?|conservation|a savoir)$/],
];
const TEMPS = '(\\d+(?:[.,]\\d+)?\\s*(?:h(?:eures?)?|hr?s?\\.?|min(?:utes?)?\\.?)(?:\\s*\\d+\\s*(?:min(?:utes?)?)?)?(?:\\s*(?:a|à|-)\\s*\\d+\\s*(?:h|min)\\w*)?)';
const RE_PREP = new RegExp('(?:temps de )?pr[ée]p(?:aration|\\.)?\\s*:?\\s*' + TEMPS, 'i');
const RE_CUISSON = new RegExp('(?:temps de )?cuisson\\s*:?\\s*' + TEMPS, 'i');
const RE_FOUR = /(\d{3})\s*(?:°|º|degr[ée]s?)?\s*([FC])\b/i;
const RE_PORTIONS = /(?:portions?|rendement|donne|pour)\s*:?\s*(\d+(?:\s*(?:à|a|-)\s*\d+)?)\s*([a-zàâçéèêëîïôûùüÿœ]+)?/i;
const RE_PORTIONS_APRES = /\b(\d+(?:\s*(?:à|a|-)\s*\d+)?)\s*(portions?|personnes?|parts?|services?)\b/i;
const MOTS_PORTION = /^(portions?|personnes?|parts?|services?|pers\.?)$/i;

/** Nettoie une ligne lue : espaces, puces, cases à cocher. */
function nettoyer(l) {
  return String(l || '').replace(/[\u2022•●▪◦·]\s*/g, '').replace(/^[\s☐□■▢\-*]+/, '').replace(/\s+/g, ' ').trim();
}

/** Ligne qui commence comme une étape numérotée (« 1. », « 2) », « Étape 3 : »). */
const debutEtape = l => /^(?:\d{1,2}\s*[.)]\s|[ée]tape\s*\d+\s*:?)/i.test(l);
const sansNumero = l => l.replace(/^(?:\d{1,2}\s*[.)-]\s*|[ée]tape\s*\d+\s*[:.-]?\s*)/i, '').trim();
const finDePhrase = l => /[.!?:]$/.test(l);
const ressembleIngredient = l => lireIngredient(l).v !== null && l.length <= 70;

/**
 * Range des lignes lues sur une ou plusieurs photos.
 * Renvoie { nom, portions, prep, cuisson, four, ingredients, preparation, etapesCuisson, notes } (textes, une ligne par élément).
 */
export function analyserRecette(lignesBrutes) {
  const res = { nom: '', portions: '', prep: '', cuisson: '', four: '', ingredients: '', preparation: '', etapesCuisson: '', notes: '' };
  const parties = { ingredients: [], preparation: [], etapesCuisson: [], notes: [] };
  let section = null, vuSection = false;
  for (const brute of lignesBrutes || []) {
    let l = nettoyer(brute);
    if (!l || !/[a-zA-Zà-ÿ0-9½¼¾]/.test(l)) continue;
    const s = simple(l).replace(/\s*:$/, '').trim();

    // Titre de section seul sur sa ligne.
    const titre = SECTIONS.find(([, re]) => re.test(s));
    if (titre) { section = titre[0]; vuSection = true; continue; }

    // Renseignements : temps, four, portions (on les garde aussi dans une étape « Cuire 35 min à 375 °F »).
    let reste = l;
    const prendre = (re, cle, val, ok = () => true) => {
      const m = reste.match(re);
      if (!m || !ok(m)) return false;
      if (!res[cle]) res[cle] = val(m);
      reste = reste.replace(m[0], ' ');
      return true;
    };
    const estInfo = !debutEtape(l) && l.length <= 80;
    if (estInfo) {
      prendre(RE_PREP, 'prep', m => m[1].trim());
      prendre(RE_CUISSON, 'cuisson', m => m[1].trim());
      prendre(RE_PORTIONS, 'portions', m => m[1].replace(/\s*(à|a|-)\s*/, ' à ') + (m[2] && !MOTS_PORTION.test(m[2]) ? ' ' + m[2] : ''),
        m => !/^(min|minutes?|h|heures?|hr|secondes?|sec|lb|g|kg|ml|l|tasses?|c|oz)$/i.test(m[2] || '')) // « cuire pour 20 minutes »
        || prendre(RE_PORTIONS_APRES, 'portions', m => m[1].replace(/\s*(à|a|-)\s*/, ' à '));
    }
    const four = l.match(RE_FOUR);
    if (four && !res.four) res.four = four[1] + ' °' + four[2].toUpperCase();
    if (estInfo) {
      if (four) reste = reste.replace(four[0], ' ');
      // Ligne faite seulement de renseignements (« Préparation : 20 min · Cuisson : 35 min ») : rien d'autre à garder.
      const autre = simple(reste).replace(/\b(temps|de|total|au|four|a|min|minutes?|heures?|h|°|portions?|personnes?|donne|pour|rendement|repos|refrigeration)\b/g, '').replace(/[^a-z]/g, '');
      if (reste !== l && autre.length < 3) continue;
    }

    // Nom : la première ligne de texte avant toute section.
    if (!res.nom && !vuSection && !ressembleIngredient(l) && !debutEtape(l) && l.length <= 70 && /[a-zA-Zà-ÿ]{3}/.test(l)) {
      res.nom = l.replace(/[.:]$/, ''); continue;
    }

    let ou = section;
    if (!ou) ou = ressembleIngredient(l) || (l.length <= 40 && !finDePhrase(l)) ? 'ingredients' : 'preparation';
    // Sans titre « Préparation » : une longue phrase dans les ingrédients est une étape.
    if (ou === 'ingredients' && !ressembleIngredient(l) && (debutEtape(l) || (l.length > 55 && /[.!]$/.test(l)))) {
      if (section === 'ingredients') section = 'preparation'; // la suite aussi
      ou = 'preparation';
    }
    ajouter(parties[ou], l, ou);
  }
  res.ingredients = parties.ingredients.join('\n');
  res.preparation = parties.preparation.join('\n');
  res.etapesCuisson = parties.etapesCuisson.join('\n');
  res.notes = parties.notes.join('\n');
  return res;
}

/** Ajoute une ligne à une section, en recollant une phrase coupée sur deux lignes. */
function ajouter(liste, l, section) {
  const avant = liste[liste.length - 1];
  if (section === 'ingredients') {
    // « 1 tasse de bouillon » / « de poulet » : une suite en minuscules sans quantité.
    if (avant && /^[a-zà-ÿ(]/.test(l) && lireIngredient(l).v === null && !/[.:]$/.test(avant)) { liste[liste.length - 1] = avant + ' ' + l; return; }
    liste.push(l);
    return;
  }
  if (avant && !debutEtape(l) && !finDePhrase(avant) && !/^[-–•]/.test(l)) { liste[liste.length - 1] = avant + ' ' + l; return; }
  liste.push(sansNumero(l));
}

/** Résumé de ce qui a été trouvé (« 7 ingrédients · 4 étapes »). */
export function resumeLecture(r) {
  const n = t => String(t || '').split('\n').filter(Boolean).length;
  const ing = n(r.ingredients), et = lireEtapesGroupees(r.preparation).length + lireEtapesGroupees(r.etapesCuisson).length;
  return [ing ? ing + (ing > 1 ? ' ingrédients' : ' ingrédient') : '', et ? et + (et > 1 ? ' étapes' : ' étape') : '',
    r.portions ? (/^[\d\s,.à]+$/.test(r.portions) ? r.portions + ' portions' : r.portions) : '', r.cuisson ? 'cuisson ' + r.cuisson : '', r.four ? r.four : ''].filter(Boolean).join(' · ');
}

// ------------------------------------------------------------------ fiches d'étapes en colonnes (0.7.1)
// Ex. fiches de boîtes-repas : « 1. RÔTIR LES CAROTTES » (ou un chiffre dans une case, titre dessous), puis les points de l'étape
// dessous, sur 2 ou 3 colonnes. On range chaque ligne sous le titre d'étape au-dessus d'elle, dans la même colonne.

// Case à cocher au début d'une ligne, souvent mal lue : ☐, « O », « D », « QI », « [1 », « fa) », « © »… (suivie d'une majuscule).
const PUCE = /^\s*(?:[☐□■▢◻❑•·●▪◦✓✔口]\s*|(?:[\[(][oO0QDIl1|]?[\])]?|[oO0QDIl|©®]{1,2}\)?|fa\)|=»|->|→|[«»+*=.¢])\s+(?=\p{Lu}))/u;
/** « Ya tasse », « ¥z des épices » : ½ mal lu par la lecture de secours. */
const corrigerFractions = t => t.replace(/(^|\s)(?:Ya|Yz|¥z|¥2|Y2|%2)(?=\s)/g, '$1½').replace(/(^|\s)(?:Y4|¥4)(?=\s)/g, '$1¼');
const lettres = t => (t.match(/\p{L}/gu) || []).length;
/** Ligne lue utile : du texte (pas du bruit lu dans une photo de plat), ou un numéro d'étape seul. */
const utile = t => /^\d{1,2}\s*[.)]?$/.test(t) || (lettres(t) >= 2 && lettres(t) / t.replace(/\s/g, '').length >= 0.45);
const mediane = l => { const a = [...l].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };

/**
 * Lignes avec position [{ t, g, d, h, b }] -> { avant, etapes: [{ n, titre, points }], notes } dans l'ordre des numéros,
 * ou null si la photo n'a pas au moins deux titres d'étape numérotés (on garde alors la lecture ligne par ligne).
 */
export function ordonnerEtapes(boites) {
  const L = [];
  for (const b of boites || []) {
    const brut = corrigerFractions(String(b.t || '').replace(/\s+/g, ' ').trim());
    const puce = PUCE.test(brut);
    const t = brut.replace(PUCE, '').trim();
    if (t && utile(t)) L.push({ ...b, t, puce, etoile: /^\*/.test(brut) });
  }
  if (L.length < 3) return null;
  const gauche = Math.min(...L.map(b => b.g)), W = Math.max(...L.map(b => b.d)) - gauche || 1;
  const hLigne = mediane(L.map(b => b.b - b.h)) || 10;
  const basPage = Math.max(...L.map(b => b.h));
  // « * Santé Canada recommande… » tout en bas de la page = note (une puce « * » plus haut = un point d'étape).
  const estNote = b => b.etoile && b.h > basPage - 3 * hLigne;

  const titres = [];
  for (const b of L) {
    let m = b.t.match(/^(\d{1,2})\s*[.)\-–]?\s+(\p{Lu}.{2,60})$/u);
    if (m && +m[1] <= 20 && !/[.;,]$/.test(m[2]) && lireIngredient(b.t).unite === null) { titres.push({ b, n: +m[1], titre: casse(m[2].trim()) }); continue; }
    m = b.t.match(/^(\d{1,2})\s*[.)]?$/);
    if (m && +m[1] >= 1 && +m[1] <= 20) titres.push({ b, n: +m[1], titre: '', seul: true });
  }
  if (new Set(titres.map(t => t.n)).size < 2) return grille(L, W, hLigne, estNote);

  // Largeur d'une colonne : écart entre les débuts de colonnes des titres (sinon toute la page).
  const debuts = [...titres.map(t => t.b.g)].sort((a, b) => a - b);
  let colW = W;
  for (let i = 1; i < debuts.length; i++) if (debuts[i] - debuts[i - 1] > 0.15 * W) colW = Math.min(colW, debuts[i] - debuts[i - 1]);

  const groupes = titres.map(t => ({ ...t, lignes: [] }));
  const estTitre = new Set(titres.map(t => t.b));
  const avant = [], notes = [];
  for (const b of L) {
    if (estTitre.has(b)) continue;
    if (estNote(b)) { notes.push(b); continue; }                // « * Santé Canada recommande… »
    if (/\bchanger\s*[|:]/i.test(b.t)) continue;                 // pastilles « Changer | Dinde hachée »
    const cand = groupes.filter(g => g.b.h <= b.h + hLigne * 0.3 && b.g >= g.b.g - 0.06 * W && b.g < g.b.g + colW * 0.9);
    if (!cand.length) { if (lettres(b.t) >= 3) avant.push(b); continue; }
    cand.sort((x, y) => y.b.h - x.b.h);
    cand[0].lignes.push(b);
  }
  for (const g of groupes) {
    g.lignes.sort((x, y) => x.h - y.h || x.g - y.g);
    // Numéro seul dans une case : le titre est la première ligne courte dessous.
    if (g.seul) {
      const i = g.lignes.findIndex(l => !l.puce && l.t.length <= 60 && !/[.;,]$/.test(l.t));
      if (i >= 0 && i <= 2) { g.titre = casse(g.lignes[i].t); g.lignes.splice(0, i + 1); }
    }
    g.points = points(g.lignes);
  }
  groupes.sort((x, y) => x.n - y.n || x.b.h - y.b.h);
  return {
    avant: avant.sort((x, y) => x.h - y.h || x.g - y.g).map(b => b.t),
    etapes: groupes.filter(g => g.titre || g.points.length).map(g => ({ n: g.n, titre: g.titre, points: g.points })),
    notes: notes.sort((x, y) => x.h - y.h).map(b => b.t.replace(/^\*+\s*/, ''))
  };
}

/** Points d'une étape : une puce ou une phrase finie commence un nouveau point ; sinon c'est la suite de la ligne d'avant. */
function points(lignes) {
  const res = [];
  for (const l of lignes) {
    const dernier = res[res.length - 1];
    if (dernier && !l.puce && !/[.!?)]$/.test(dernier)) res[res.length - 1] = (dernier.endsWith('-') ? dernier.slice(0, -1) : dernier + ' ') + l.t;
    else res.push(l.t);
  }
  return res;
}

/**
 * Fiche en colonnes dont les numéros d'étape ne sont pas lus (ex. chiffre blanc dans une case verte) : on repère les colonnes
 * et les blocs de texte, puis on les lit rangée par rangée, de gauche à droite (1, 2, 3, puis 4, 5, 6).
 * Seulement s'il y a au moins deux colonnes, des puces, et pas de titre « Ingrédients » (sinon : lecture ligne par ligne).
 */
function grille(L, W, hLigne, estNote) {
  if (L.some(b => SECTIONS[0][1].test(simple(b.t).replace(/[\s:]+$/, '')))) return null;
  // Débuts de colonnes : valeurs de « gauche » qui reviennent au moins 3 fois.
  const gs = L.map(b => b.g).sort((a, b) => a - b), cols = [];
  for (const g of gs) { const c = cols[cols.length - 1]; if (c && g - c.max <= 0.06 * W) { c.max = g; c.n++; } else cols.push({ min: g, max: g, n: 1 }); }
  const debuts = cols.filter(c => c.n >= 3).map(c => c.min);
  if (debuts.length < 2) return null;
  const colonneDe = b => { let k = -1; debuts.forEach((d, i) => { if (b.g >= d - 0.06 * W) k = i; }); return k; };
  const notes = [], parCol = debuts.map(() => []);
  for (const b of L) {
    if (estNote(b)) { notes.push(b); continue; }
    if (/\bchanger\s*[|:]/i.test(b.t)) continue;
    const k = colonneDe(b);
    if (k < 0 || lettres(b.t) < 3) continue;
    // Petit bout à droite d'une colonne (fin d'une ligne de travers, mal coupée) : on le laisse tomber.
    if (b.t.length < 8 && b.g - debuts[k] > 0.12 * W) continue;
    parCol[k].push(b);
  }
  // Blocs : lignes d'une colonne séparées par un grand espace (une photo de plat entre deux étapes).
  const blocs = [];
  parCol.forEach((ls, k) => {
    ls.sort((x, y) => x.h - y.h || x.g - y.g);
    let bloc = null;
    for (const b of ls) {
      if (!bloc || b.h - bloc.bas > 3 * hLigne) blocs.push(bloc = { k, haut: b.h, bas: b.b, lignes: [] });
      bloc.lignes.push(b); bloc.bas = Math.max(bloc.bas, b.b);
    }
  });
  const vrais = blocs.filter(bl => bl.lignes.reduce((n, l) => n + lettres(l.t), 0) >= 20 && bl.lignes.some(l => /\p{L}{4}/u.test(l.t)));
  if (vrais.length < 2 || !vrais.some(bl => bl.lignes.some(l => l.puce))) return null;
  // Rangées : blocs qui commencent à peu près à la même hauteur.
  vrais.sort((x, y) => x.haut - y.haut);
  const rangees = [];
  for (const bl of vrais) {
    const r = rangees[rangees.length - 1];
    if (r && bl.haut < r.bas - 4 * hLigne && bl.haut - r.haut < 8 * hLigne) { r.blocs.push(bl); r.bas = Math.max(r.bas, bl.bas); }
    else rangees.push({ haut: bl.haut, bas: bl.bas, blocs: [bl] });
  }
  const etapes = [];
  for (const r of rangees) for (const bl of r.blocs.sort((x, y) => x.k - y.k)) {
    const ls = bl.lignes;
    let titre = '';
    if (ls.length > 1 && !ls[0].puce && ls[0].t.length <= 60 && !/[.;,]$/.test(ls[0].t) && ls[1].puce) titre = casse(ls.shift().t);
    etapes.push({ n: etapes.length + 1, titre, points: points(ls) });
  }
  return { avant: [], etapes, notes: notes.map(b => b.t.replace(/^\*+\s*/, '')) };
}

/** Étapes -> texte de la case Préparation : « Titre : » puis « - point » (affiché comme sur la fiche). */
export const texteEtapes = etapes => etapes.flatMap(e => [(e.titre || 'Étape ' + e.n) + ' :', ...e.points.map(p => '- ' + p)]).join('\n');

/**
 * Plusieurs photos [{ lignes, boites }] -> fiche de recette. Une photo en colonnes avec des titres d'étape numérotés est rangée
 * par étapes ; les autres sont lues ligne par ligne comme avant.
 */
export function analyserPages(pages) {
  const simples = [], etapes = [], notes = [];
  for (const p of pages || []) {
    const o = ordonnerEtapes(p.boites);
    if (!o) { simples.push(...(p.lignes || [])); continue; }
    simples.push(...o.avant);
    etapes.push(...o.etapes);
    notes.push(...o.notes);
  }
  const res = analyserRecette(simples);
  if (etapes.length) {
    res.preparation = [res.preparation, texteEtapes(etapes)].filter(Boolean).join('\n');
    if (!res.four) { const m = etapes.flatMap(e => e.points).join(' ').match(RE_FOUR); if (m) res.four = m[1] + ' °' + m[2].toUpperCase(); }
  }
  if (notes.length) res.notes = [res.notes, ...notes].filter(Boolean).join('\n');
  return res;
}
