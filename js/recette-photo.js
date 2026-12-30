// Recette lue sur une photo : ranger les lignes de texte dans les cases de la fiche (nom, portions, temps, four,
// ingrédients, étapes, notes). Pur (sans écran) : testé par outils/recette-photo-test.mjs. L'utilisateur relit toujours ensuite.
import { lireIngredient, lireIngredients, lireEtapesGroupees, texteNombre, texteDesEtapes, memeArticle, tempsTotal } from './recettes.js';
import { casse } from './recherche.js';
import { corrigerTexte } from './dico.js';

/** Minuscules sans accents (pour reconnaître les titres de section). */
const simple = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe');

// Titres de section, seuls sur leur ligne (« Ingrédients », « Préparation : », « Étapes »).
const SECTIONS = [
  ['ingredients', /^(in[gc]r[eé]dients?|ce qu'il (vous )?faut|il vous faut|liste d'epicerie|ingredients pour .*)$/],
  ['preparation', /^(preparation|methode|etapes?|instructions?|directions?|marche a suivre|mode de preparation|realisation|deroulement)$/],
  ['preparation', /^(cuisson|cuire|mode de cuisson)$/], // plus de section Cuisson à part (0.11.3) : tout va dans les instructions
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
  return corrigerFractions(String(l || '')).replace(/[\u2022•●▪◦·]\s*/g, '').replace(/^[\s☐□■▢\-*+~=»«]+(?=[\s\d½¼¾⅓⅔\p{L}])/u, '').replace(/\s+/g, ' ')
    .replace(/(\d)\s*(?:m[!}|1iIt)]|rnl|m)(?=\s|$)/g, '$1 ml').trim(); // « 30m! », « 160mi », « 30mt », « 15m » : ml mal lu
}

// « (Double pour 4 portions) », « doubler pour 4 portions » : quantités écrites pour la moitié (0.8.0).
const RE_DOUBLE = /doubl\w*\s+(?:les quantit\w+\s+)?pour\s+(\d+)\s+(?:portions?|personnes?)/i;
// Temps seul sur sa ligne : « 30 minutes », « Temps de cuisson 20 minutes », « Prêt en 45 min », « Temps total : 1 h ».
const RE_TEMPS_SEUL = new RegExp('^(?:(?:temps(?: total)?(?: de (?:cuisson|pr[ée]paration))?|total|pr[êe]t en)\\s*:?\\s*)?' + TEMPS + '$', 'i');
const RE_TITRE_TEMPS = /^(?:temps(?: total)?(?: de (?:cuisson|pr[ée]paration))?|temps total|pr[êe]t en)\s*:?$/i;
// Marques et logos des boîtes-repas (pas dans le nom de la recette).
const MARQUES = /(?<![\p{L}])(?:hello\s*fresh|hello|fresh|march[ée]|[gdc]oo?d\s?food|chefs?\s*plate|cook\s*it|r[ée]cette du jour)(?![\p{L}])/giu;
const sansMarque = t => String(t || '').replace(MARQUES, ' ').replace(/^[^\p{L}\d]+/u, '').replace(/\s+/g, ' ').trim();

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
  const res = { nom: '', portions: '', total: '', prep: '', cuisson: '', four: '', ingredients: '', preparation: '', etapesCuisson: '', notes: '' };
  const parties = { ingredients: [], preparation: [], etapesCuisson: [], notes: [] };
  let section = null, vuSection = false;
  // « TEMPS DE CUISSON » puis « 20 MINUTES » sur la ligne dessous : une seule ligne.
  const lignes = [];
  for (const brute of lignesBrutes || []) {
    const l = nettoyer(brute), avant = lignes[lignes.length - 1];
    if (avant && RE_TITRE_TEMPS.test(avant.replace(/^\W*\b(?:md|o|©)\b\s*/i, '')) && new RegExp('^' + TEMPS + '$', 'i').test(l)) lignes[lignes.length - 1] = avant + ' ' + l;
    else if (l) lignes.push(l);
  }
  // Une page avec « Ingrédients » : ce qui est écrit avant (présentation, publicité) n'est pas gardé, sauf le nom et les temps.
  const iIngredients = lignes.findIndex(l => SECTIONS[0][1].test(simple(l).replace(/\s*:$/, '').trim()));
  lignes.forEach((l, i) => { lignes[i] = { l, avantIngredients: iIngredients > 0 && i < iIngredients }; });
  for (const { l: ligne, avantIngredients } of lignes) {
    let l = ligne;
    if (!l || !/[a-zA-Zà-ÿ0-9½¼¾]/.test(l)) continue;
    if (!/\d/.test(l) && (l.match(/\p{L}/gu) || []).length < 3) continue; // « MD » : bout de logo ou d'icône
    if (/\d/.test(l) && !/\p{L}{3}/u.test(l) && !/[½¼¾⅓⅔]/.test(l)) continue;       // « 556 S330 » : code au bas de la fiche (0.20.0)
    if (RE_TITRE_TEMPS.test(l.replace(/^\W*\b(?:md|o|©)\b\s*/i, ''))) continue;   // « TEMPS DE CUISSON » sans le temps (coupé) (0.20.0)
    const s = simple(l).replace(/\s*:$/, '').trim();

    const dbl = l.length <= 60 && l.match(RE_DOUBLE);
    if (dbl) { if (!res.portions) res.portions = texteNombre(+dbl[1] / 2); continue; }
    const seul = l.replace(/^\W*\b(?:md|o|©)\b\s*/i, '').match(RE_TEMPS_SEUL);
    if (seul) {
      const t = seul[1].trim().toLowerCase();
      if (/cuisson/i.test(l) && !res.cuisson) res.cuisson = t; else if (/pr[ée]p/i.test(l) && !res.prep) res.prep = t; else if (!res.total) res.total = t;
      continue;
    }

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

    // Nom : la première ligne de texte avant toute section (sans la marque de la boîte-repas).
    if (!res.nom && !vuSection && !ressembleIngredient(l) && !debutEtape(l) && l.length <= 70 && /[a-zA-Zà-ÿ]{3}/.test(sansMarque(l))) {
      res.nom = sansMarque(l).replace(/[.:]$/, ''); continue;
    }
    if (avantIngredients) continue;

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
  res.notes = ''; // rien dans les notes : l'utilisateur les écrit lui-même (0.8.0)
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
    r.portions ? (/^[\d\s,.à½]+$/.test(r.portions) ? r.portions + ' portions' : r.portions) : '', r.total ? '⏱️ ' + r.total : '', r.four ? r.four : ''].filter(Boolean).join(' · ');
}

// ------------------------------------------------------------------ fiches d'étapes en colonnes (0.7.1)
// Ex. fiches de boîtes-repas : « 1. RÔTIR LES CAROTTES » (ou un chiffre dans une case, titre dessous), puis les points de l'étape
// dessous, sur 2 ou 3 colonnes. On range chaque ligne sous le titre d'étape au-dessus d'elle, dans la même colonne.

// Case à cocher au début d'une ligne, souvent mal lue : ☐, « O », « D », « QI », « [1 », « fa) », « © »… (suivie d'une majuscule).
const FLECHE = /^\s*(?:→|->|=>|➔|➜)/;
const PUCE = /^\s*(?:[☐□■▢◻❑•·●▪◦✓✔口]\s*|(?:[\[(][oO0QDIl1|]?[\])]?|[oO0QDIJl1|©®]{1,2}\)?|fa\)|=»|->|→|[«»+*=.¢])\s+(?=\p{Lu}))/u;
/**
 * Fractions mal lues (0.14.0, réglé sur les recettes que l'utilisateur a corrigées à la main) :
 * ¼ = « Va », « Ve », « V4 », « Y4 », « a » ; ½ = « Vh », « h », « Vz », « V2 », « Ya », « Yz », « ¥z », « V » ;
 * douteux (« Vs », « V½ » seul, fraction disparue « ( tasse) ») : on devine, et la ligne est montrée « ⚠️ à vérifier ».
 */
let doutes = null; // pendant analyserPages : [{ qte, apres }]
const UNITE_F = '(?=\\s?(?:tasses?\\b|c\\s?[.,]|c\\s+[àa]\\s|lb\\b|[eé]\\s?à\\s))';
const RE_F_QUART = new RegExp('(^|[\\s(])(?:Va|Ve|V4|Y4|¥4|a)\\s?' + UNITE_F, 'g');
const RE_F_DEMI = new RegExp('(^|[\\s(])(?:Vh|h|Vz|V2|Ya|Yz|¥z|¥2|Y2|%2|V)\\s?' + UNITE_F, 'g');
const RE_F_DOUTE = new RegExp('(^|[\\s(])(?:Vs|V½)\\s?' + UNITE_F, 'g');
const RE_F_VIDE = /\(\s+(?=(?:tasses?\b|c\s?[.,]\s?[àa]\s))/g;
function douter(texte, fin, qte, debut) {
  if (!doutes) return;
  const avant = texte.slice(0, debut).replace(/[\s(]+$/, '').split(/\s+/).slice(-3).join(' ');
  const apres = texte.slice(fin).replace(/^\s*(?:tasses?|c\s?[.,]?\s?[àa]\s?(?:soupe|th[ée]|caf[ée])|lb)\s*/i, '').replace(/^\([^)]*\)\s*/, '')
    .replace(/^[\s)(.,;:]+/, '').split(/\s+/).slice(0, 4).join(' ');
  doutes.push({ qte, apres, avant });
}
const corrigerFractions = t => t
  .replace(/(^|\s)(?:Ya|Yz|¥z|¥2|Y2|%2)(?=\s)/g, '$1½').replace(/(^|\s)(?:Y4|¥4)(?=\s)/g, '$1¼')
  .replace(/(\d)\s*[Vv]\s*([½¼¾⅓⅔])/g, '$1 $2')                         // « 1 V½c. » = « 1 ½ c. »
  .replace(/(^|[\s(])[lI|]\s+(?=[½¼¾⅓⅔]|V[a-z4½])/g, '$11 ')               // « l Ve tasse » = « 1 ¼ tasse »
  .replace(/(^|[\s(])[lI|]\s*(?=c\s?[.,]\s?[àa]\s)/g, '$11 ')            // « lc.à soupe » = « 1 c. à soupe »
  .replace(/([½¼¾⅓⅔])\s*[eé]\s*[àa]\s+(?=soupe|th)/g, '$1 c. à ')            // « ½eà soupe »
  .replace(RE_F_QUART, '$1¼ ').replace(RE_F_DEMI, '$1½ ')
  .replace(RE_F_DOUTE, (m, a, i, tout) => { douter(tout, i + m.length, '½', i + a.length); return a + '½ '; })
  .replace(RE_F_VIDE, (m, i, tout) => { douter(tout, i + m.length, '¼', i); return '(¼ '; })
  // 0.16.3 (fiche Goodfood) : « Ajouter % de l'ail » = ⅔ ; « Ála poêle » = « À la poêle ».
  .replace(RE_F_POURCENT, (m, a, i, tout) => { douter(tout, i + m.length, '⅔', i + a.length); return a + '⅔'; })
  .replace(/Á/g, 'À').replace(/À(?=(?:la|le|les)\s|l['’])/g, 'À ')
  .replace(RE_F_DEUX, (m, a, i, tout) => { douter(tout, i + m.length, '½', i + a.length); return a + '½'; });
/** « 2 » mis pour ½ (0.16.3) : « Écraser 2 des pois chiches », « 2 tasse d'eau » (tasse sans s) ; aussi après une ligne coupée. */
const RE_F_DEUX = /(^|[\s(])2(?=\s+(?:des|du|de\s+la|de\s+l['’]|tasse(?!s))(?:\s|$))/g;
const RE_F_POURCENT = /(^|[\s(])%(?=\s+(?:de\b|d['’]|des\b|du\b|tasses?\b|c\s?[.,]))/g;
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
    if (t && utile(t)) L.push({ ...b, t, puce, etoile: /^\*/.test(brut), fleche: FLECHE.test(brut) });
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
    if (m && +m[1] <= 20 && !/[.;,]$/.test(m[2]) && lireIngredient(b.t).unite === null && !/^(min|minutes?|h|heures?|portions?|personnes?)\b/i.test(m[2])) { titres.push({ b, n: +m[1], titre: casse(m[2].trim()) }); continue; }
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

/**
 * Fiche d'étapes avec des bandes de couleur (0.10.0) : chaque bande est le titre d'une étape ; sa zone va de la bande jusqu'à
 * la bande suivante de la même colonne. Le reste de la page (colonne de côté, encadrés) est ignoré.
 * boites : lignes lues [{ t, g, d, h, b }] ; bandes : [{ g, d, h, b, titre }] (mêmes coordonnées). -> { avant: [], etapes, notes } ou null.
 */
export function etapesParBandes(boites, bandes) {
  // Bandes de variantes (« 2 | Former les boulettes ») et pastilles « Changer | … » : pas des étapes.
  const B = (bandes || []).filter(x => !/changer\s*[|:¦]/i.test(x.titre || '') && !/^\s*\d{1,2}\s*[|¦│]/.test(x.titre || ''));
  if (B.length < 2) return null;
  const L = [];
  for (const b of boites || []) {
    const brut = corrigerFractions(String(b.t || '').replace(/\s+/g, ' ').trim());
    // « → Porc haché : même instruction… », « → Tofu : Assécher… » : ignorés, avec leurs lignes suivantes (0.16.3, dans points()).
    const fleche = /^\s*(?:→|->|=>|➔|➜|>)/.test(brut);
    const puce = PUCE.test(brut);
    const t = brut.replace(PUCE, '').replace(/^\s*(?:→|->|=>|➔|➜|>)\s*/, '').trim();
    if (fleche) { L.push({ ...b, t: t || '→', puce: false, fleche }); continue; }
    if (t && utile(t) && !/\bchanger\s*[|:¦]/i.test(t)) L.push({ ...b, t, puce, etoile: /^\*/.test(brut) });
  }
  const hLigne = mediane(L.map(b => b.b - b.h)) || 10;
  const basPage = L.length ? Math.max(...L.map(b => b.h)) : 0;
  const recouvre = (a, z) => Math.min(a.d, z.d) - Math.max(a.g, z.g);
  const etapes = B.map(z => {
    const larg = z.d - z.g, hb = z.b - z.h;
    // Bas de la zone : la bande suivante dessous, dans la même colonne.
    const dessous = B.filter(o => o !== z && o.h > z.b && recouvre(o, z) > 0.5 * larg).map(o => o.h);
    const bas = dessous.length ? Math.min(...dessous) : Infinity;
    let titre = String(z.titre || '').replace(/\s*[|¦]\s*$/, '').trim(), n = null;
    const m = titre.match(/^(\d{1,2})\s*[.)\-–]?\s+(.+)$/);
    if (m) { n = +m[1]; titre = m[2]; }
    // Numéro dans une case au-dessus de la bande (coin de la photo de l'étape).
    if (n === null) {
      const num = L.filter(x => /^\d{1,2}\s*[.)]?$/.test(x.t) && x.b <= z.h + hb && x.g >= z.g - 0.08 * larg && x.g <= z.g + 0.3 * larg && z.h - x.b < 2.5 * larg)
        .sort((x, y) => y.b - x.b)[0];
      if (num) n = parseInt(num.t, 10);
    }
    const lignes = L.filter(x => {
      const mx = (x.g + x.d) / 2, my = (x.h + x.b) / 2;
      if (my <= z.b - 0.2 * hb || x.h >= bas - 0.3 * hLigne) return false;   // la bande elle-même, ou plus bas que la zone
      if (mx < z.g - 0.04 * larg || mx > z.d + 0.04 * larg) return false;   // autre colonne
      if (/^\d{1,2}\s*[.)]?$/.test(x.t)) return false;                      // numéro d'une autre étape
      if (x.etoile && x.h > basPage - 3 * hLigne) return false;              // « ** Cuire jusqu'à… » en bas de page
      return true;
    }).sort((x, y) => x.h - y.h || x.g - y.g);
    // Titre sur 2 lignes (« 2. FAIRE LA GARNITURE ARACHIDES-OIGNONS » / « VERTS ») : la ligne en majuscules juste dessous (0.20.0).
    while (lignes.length && !lignes[0].puce && majuscules(lignes[0].t) && lignes[0].h - z.b < 2.5 * hb) titre += ' ' + lignes.shift().t;
    // Étape avec des cases à cocher : un texte sans case loin sous la dernière ligne n'en fait pas partie (logo, pub, QR).
    const puces = lignes.some(x => x.puce);
    if (puces) for (let i = 1; i < lignes.length; i++) {
      if (!lignes[i].puce && lignes[i].h - lignes[i - 1].b > 4 * hLigne) { lignes.length = i; break; }
    }
    return { z, n, puces, brut: String(z.titre || ''), titre: casse(titre.replace(/^\W+/, '')), points: points(lignes) };
  });
  // Encadrés « Changer | Dinde hachée » sous une étape : leur bande répète le titre de l'étape (« 2 Former les boulettes »,
  // la barre « | » n'est pas toujours lue), ou leur texte commence par « Changer ». Pas des étapes (leurs zones ont déjà
  // servi à arrêter celle de la vraie étape).
  const cleT = e => simple(e.titre).replace(/[^a-z]/g, '');
  for (let i = etapes.length - 1; i >= 0; i--) {
    const e = etapes[i];
    const variante = /^\s*\d{1,2}\s*[|¦│]?\s+\p{L}/u.test(e.brut) && etapes.some(o => o !== e && cleT(o) && cleT(o) === cleT(e));
    if (variante || /^\W*changer\b/i.test(e.points[0] || '')) etapes.splice(i, 1);
  }
  // Case de publicité (« 6. Célébrons la cuisine autochtone… ») : un paragraphe sans cases à cocher alors que les autres
  // étapes en ont (0.20.0).
  // Une vraie étape dont les cases n'ont pas été lues a au moins un verbe de cuisine (« couper », « cuire »).
  const cuisine = e => RE_VERBE_CUISINE.test(simple(e.points.join(' ')));
  if (etapes.filter(e => e.puces).length >= 2) for (let i = etapes.length - 1; i >= 0; i--) if (!etapes[i].puces && etapes[i].points.length && !cuisine(etapes[i])) etapes.splice(i, 1);
  // Ordre : par numéro s'ils sont tous lus (et différents), sinon rangée par rangée, de gauche à droite.
  const nums = etapes.map(e => e.n);
  if (nums.every(x => x !== null) && new Set(nums).size === nums.length) etapes.sort((x, y) => x.n - y.n);
  else {
    const hb = mediane(B.map(z => z.b - z.h)) || 1;
    etapes.sort((x, y) => (Math.abs(x.z.h - y.z.h) < 2 * hb ? 0 : x.z.h - y.z.h) || x.z.g - y.z.g);
  }
  return { avant: [], etapes: etapes.filter(e => e.titre || e.points.length).map((e, i) => ({ n: i + 1, titre: e.titre, points: e.points })), notes: [] };
}

/**
 * Titres d'étapes numérotés en majuscules (« 1. RÔTIR LES CAROTTES », Goodfood : bande bleu pâle presque comme la page)
 * -> fausses bandes pour etapesParBandes. Un titre manqué dans la grille (rangée × colonne) est deviné, sans titre.
 */
export function bandesDeTitres(boites) {
  const T = [];
  for (const b of boites || []) {
    const t = String(b.t || '').replace(/\s+/g, ' ').trim();
    const m = t.match(/^(\d{1,2})\s*[.,)\-–]\s*(.{3,60})$/);
    if (!m) continue;
    const l = m[2].match(/\p{L}/gu) || [], maj = m[2].match(/\p{Lu}/gu) || [];
    if (l.length >= 4 && maj.length >= 0.75 * l.length) T.push({ g: b.g, d: b.d, h: b.h, b: b.b, titre: m[1] + '. ' + m[2] });
  }
  if (T.length < 2) return [];
  const hl = mediane(T.map(x => x.b - x.h)) || 10;
  const rangees = [], cols = [];
  for (const x of T) {
    const r = rangees.find(q => Math.abs(q.h - x.h) < 3 * hl); if (r) r.l.push(x); else rangees.push({ h: x.h, l: [x] });
    if (!cols.some(c => Math.abs(c - x.g) < 6 * hl)) cols.push(x.g);
  }
  cols.sort((a, b) => a - b);
  const ecarts = cols.slice(1).map((c, i) => c - cols[i]);
  const largeur = ecarts.length ? Math.min(...ecarts) * 0.95 : Math.max(...(boites || []).map(b => b.d)) - Math.min(...T.map(x => x.g));
  const res = T.map(x => ({ ...x, d: x.g + largeur }));
  if (rangees.length >= 2 && cols.length >= 2) for (const r of rangees) for (const c of cols) {
    if (r.l.some(x => Math.abs(x.g - c) < 6 * hl)) continue;
    const h = mediane(r.l.map(x => x.h)), b = mediane(r.l.map(x => x.b));
    // Seulement s'il y a du texte d'étape juste dessous (sinon la case est vide sur la fiche).
    if ((boites || []).some(o => o.h > b && o.h < b + 6 * hl && o.g >= c - 2 * hl && o.g < c + 0.5 * largeur)) res.push({ g: c, d: c + largeur, h, b, titre: '' });
  }
  return res;
}

const RE_VERBE_CUISINE = /\b(?:ajout|cuir|cuis|coup|chauff|grill|melang|serv|vers|dispos|retir|prechauff|incorpor|garn|transfer|repart|lav|tranch|hach|fai|reserv|egoutt|port|assaisonn|depos|frott|essuy|plac|remu|rinc|pel|eminc|enfourn|badigeonn|sal|poivr|mijot|fouett|rot|dor|saut|press|arros|reduir|recouvr|couvr)(?:er|ir|re|ez|ant|e|ent)\b/;

/** Ligne écrite en majuscules (au moins 3 lettres). */
function majuscules(t) {
  const l = String(t || '').match(/\p{L}/gu) || [], M = String(t || '').match(/\p{Lu}/gu) || [];
  return l.length >= 3 && M.length >= 0.85 * l.length;
}

/** Points d'une étape : une puce ou une phrase finie commence un nouveau point ; sinon c'est la suite de la ligne d'avant. */
function points(lignes) {
  const res = [];
  let saute = false;
  for (const l of lignes) {
    // « → Tofu : Assécher… » (variante de protéine, sous une ligne) : ignoré jusqu'au prochain point à puce (0.16.3).
    if (l.fleche) { saute = true; continue; }
    if (saute && !l.puce) continue;
    saute = false;
    const dernier = res[res.length - 1];
    if (dernier && !l.puce && !/[.!?)]$/.test(dernier)) res[res.length - 1] = (dernier.endsWith('-') ? dernier.slice(0, -1) : dernier + ' ') + l.t;
    else res.push(l.t);
  }
  return res.map(t => t.replace(RE_F_DEUX, (m, a, i, tout) => { douter(tout, i + m.length, '½', i + a.length); return a + '½'; }));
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

/** Étapes -> texte de la case Préparation : « # Titre » puis « - point » (affiché comme sur la fiche). */
export const texteEtapes = etapes => texteDesEtapes(etapes.map(e => ({ titre: e.titre || 'Étape ' + e.n, points: e.points })));

/**
 * Photo d'UNE étape (pas à pas, ou 📷 sur une carte d'étape) -> { n, titre, points }.
 * Titre : « 1. RÔTIR LES CAROTTES », ou un numéro seul puis le titre dessous, ou une première ligne courte suivie de puces.
 */
export function etapeDePage(page) {
  const o = ordonnerEtapes(page && page.boites);
  if (o && o.etapes.length) {
    const avecTitre = o.etapes.find(e => e.titre) || o.etapes[0];
    return { n: o.etapes[0].n, titre: avecTitre.titre || '', points: o.etapes.flatMap(e => e.points) };
  }
  const L = [];
  for (const brute of (page && page.lignes) || []) {
    const b = corrigerFractions(String(brute || '').replace(/\s+/g, ' ').trim());
    const puce = PUCE.test(b) || /^[-•*·]\s/.test(b);
    const t = b.replace(PUCE, '').replace(/^[-•*·]\s*/, '').trim();
    if (t && utile(t) && !/\bchanger\s*[|:]/i.test(t)) L.push({ t, puce, fleche: FLECHE.test(b) }); // pastilles « Changer | Dinde hachée »
  }
  let n = null, titre = '';
  const court = l => l && !l.puce && l.t.length <= 60 && !/[.;,]$/.test(l.t);
  let m = L.length ? L[0].t.match(/^(\d{1,2})\s*[.)\-–]?\s+(\p{Lu}.{2,60})$/u) : null;
  if (m && !/[.;,]$/.test(m[2]) && lireIngredient(L[0].t).unite === null) { n = +m[1]; titre = casse(m[2].trim()); L.shift(); }
  else if (L.length && /^\d{1,2}\s*[.)]?$/.test(L[0].t)) {
    n = parseInt(L.shift().t, 10);
    if (court(L[0]) && L.length > 1) titre = casse(L.shift().t);
  } else if (court(L[0]) && L.length > 1 && (L[1].puce || L[0].t === L[0].t.toUpperCase())) titre = casse(L.shift().t);
  return { n, titre, points: points(L) };
}

/**
 * Ajoute aux ingrédients écrits ceux lus sur une nouvelle photo, sauf ceux déjà là (même ingrédient, même sans la même quantité).
 * -> { texte, ajoutes }
 */
export function ajouterIngredients(existant, nouveaux) {
  const lignes = String(existant || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const deja = lireIngredients(lignes.join('\n'));
  const cle = i => i.v === null ? i.texte : (i.nomListe || i.nom);
  let ajoutes = 0;
  for (const i of lireIngredients(nouveaux)) {
    if (deja.some(d => memeArticle(cle(d), cle(i)) || simple(d.texte) === simple(i.texte))) continue;
    lignes.push(i.texte); deja.push(i); ajoutes++;
  }
  return { texte: lignes.join('\n'), ajoutes };
}

// ------------------------------------------------------------------ recto des fiches de boîtes-repas (0.8.0)
// HelloFresh : chaque ingrédient = son nom, puis dessous « 250 g | 500 g » (2 portions | 4 portions). On garde la quantité de
// gauche et la recette est pour 2 portions. Goodfood : liste « Ingrédients (Double pour 4 portions) », lue ligne par ligne.

const propre = boites => (boites || []).map(b => ({ ...b, t: String(b.t || '').replace(/\s+/g, ' ').trim() })).filter(b => b.t);
const chevauche = (a, b) => Math.min(a.d, b.d) - Math.max(a.g, b.g) > 0;
const aUnNombre = t => /[\d½¼¾⅓⅔]/.test(t);

/** Quantité lue -> écrite proprement : « 250g » -> « 250 g », « 1c.àsoupe » -> « 1 c. à soupe », « s6g » -> « 56 g ». */
export function normQte(t) {
  return corrigerFractions(String(t || '').trim())
    .replace(/(^|\s)[sS](?=\d)/g, '$15').replace(/(\d)[oO](?=[\dg])/g, '$10')
    .replace(/(\d)\s*m[l!}|1iI](?=\s|$)/g, '$1 ml')
    .replace(/(^|\s)[Vv]\s*(?=tasse)/g, '$1½ ')
    .replace(/c\s*[.,]?\s*[àaèé]?\s*[.,]?\s*(soupe|soups|th[ée]|caf[ée])/gi, (m, u) => 'c. à ' + u.toLowerCase().replace('soups', 'soupe'))
    .replace(/(\d)\s*(g|kg|ml|lb|oz)\b/gi, '$1 $2').replace(/(\d)(c\.)/g, '$1 $2')
    .replace(/^[^\d½¼¾⅓⅔]+(?=[\d½¼¾⅓⅔])/, '') // « Z2c. à soupe » -> « 2 c. à soupe »
    .replace(/\s+/g, ' ').trim();
}

/** Quantité pour 2 portions : celle de gauche ; si elle est illisible ou ne va pas avec celle de droite, la moitié de la droite. */
function quantiteDeux(gauche, droite) {
  const g = normQte(gauche), d = normQte(droite);
  const vg = lireIngredient(g + ' x'), vd = lireIngredient(d + ' x');
  const rapport = vd.v !== null && vg.v ? vd.v / vg.v : null;
  if (vd.v !== null && (vg.v === null || (vg.unite === vd.unite && (rapport < 1.6 || rapport > 2.6)))) {
    const unite = vd.qte.replace(/^[\d\s½¼¾⅓⅔.,/]+/, '').trim();
    return texteNombre(vd.v / 2, vd.unite) + (unite ? ' ' + unite : '');
  }
  return vg.v !== null ? vg.qte : '';
}

/** Nom lu sur deux colonnes d'un coup (« Vinaigre de vin rouge Garniture de salade ») : coupé avant la majuscule la plus proche. */
function couper(nom, x) {
  const t = nom.t, frac = (x - nom.g) / ((nom.d - nom.g) || 1);
  const coupes = [...t.matchAll(/\s(?=\p{Lu})/gu)].map(m => m.index);
  if (!coupes.length) return [t, t];
  const i = coupes.sort((a, b) => Math.abs(a - frac * t.length) - Math.abs(b - frac * t.length))[0];
  return [t.slice(0, i).trim(), t.slice(i).trim()];
}

/** Ingrédients d'un recto « nom / 250 g | 500 g » -> lignes « 250 g Bœuf haché », ou null si ce n'est pas ce genre de page. */
function lireQ(t) {
  let m = t.match(/^(.*?)\s*[|¦]\s*(.*)$/);
  if (!m) { const f = t.match(/^(\d+)\s*[\/1lI]\s*(\d+)$/); if (f && +f[2] === 2 * +f[1]) m = [t, f[1], f[2]]; } // « 2/4 », « 214 » (2 | 4 mal lu)
  if (!m || m[1].length > 22 || !(aUnNombre(m[1]) || /c\.?\s*[àa]/.test(m[1])) || (m[2] && !aUnNombre(m[2]))) return null;
  return { gauche: m[1], droite: m[2] };
}

/**
 * Grille à 2 colonnes : une ligne lue à cheval sur les deux (« Purée d'ail Chapelure panko », « 1 c. à soupe | 3 c. à soupe | »)
 * est coupée en deux là où passe l'espace entre les colonnes. -> { L, col: [x1, x2], milieu, larg } ou null.
 */
function colonnesGrille(L) {
  const Qs = L.filter(b => lireQ(b.t));
  if (Qs.length < 3) return null;
  const xs = Qs.map(b => (b.g + b.d) / 2);
  let c = [Math.min(...xs), Math.max(...xs)];
  for (let k = 0; k < 8; k++) {
    const A = xs.filter(x => Math.abs(x - c[0]) <= Math.abs(x - c[1])), B = xs.filter(x => Math.abs(x - c[0]) > Math.abs(x - c[1]));
    if (!A.length || !B.length) return null;
    c = [mediane(A), mediane(B)];
  }
  const larg = c[1] - c[0], milieu = (c[0] + c[1]) / 2;
  if (larg <= 0) return null;
  const res = [];
  for (const b of L) {
    if (!(b.g < milieu - 0.2 * larg && b.d > milieu + 0.2 * larg && b.d - b.g > 0.75 * larg)) { res.push(b); continue; }
    const t = b.t, frac = (milieu - b.g) / ((b.d - b.g) || 1);
    const enQte = aUnNombre(t[0] || '') || /^[½¼¾⅓⅔]/.test(t);
    const re = enQte ? /\s(?=[\d½¼¾⅓⅔])/g : /\s(?=\p{Lu})/gu;
    let coupes = [...t.matchAll(re)].map(m => m.index);
    if (enQte) { const apresBarre = coupes.filter(i => /[|¦]/.test(t.slice(0, i))); if (apresBarre.length) coupes = apresBarre; } // « 1 c. à soupe | 3 c. … »
    if (!coupes.length) coupes = [...t.matchAll(/\s/g)].map(m => m.index);
    if (!coupes.length) { res.push(b); continue; }
    const i = coupes.sort((x, y) => Math.abs(x - frac * t.length) - Math.abs(y - frac * t.length))[0];
    const a = t.slice(0, i).trim(), z = t.slice(i).trim();
    if (a) res.push({ ...b, t: a, d: milieu });
    if (z) res.push({ ...b, t: z, g: milieu });
  }
  return { L: res, col: c, milieu, larg };
}

export function ingredientsBarres(boites) {
  // « Vtasse » = « ½ tasse » mal lu ; « 4 c, à soupe ».
  let L = propre(boites).map(b => ({ ...b, t: b.t.replace(/(^|\s)[Vv]\s*(?=tasses?\b)/g, '$1½ ').replace(/(\d)\s*c\s*,\s*(?=[àa]\s)/g, '$1 c. ') }));
  const hL = mediane(L.map(b => b.b - b.h)) || 10;
  const grilleCols = colonnesGrille(L);
  if (grilleCols) L = grilleCols.L;
  const Q = [];
  for (const b of L) { const q = lireQ(b.t); if (q) Q.push({ b, ...q }); }
  if (Q.length < 3) return null;
  // Case « Protéine personnalisable » sans son titre (coupé par la photo) : sa rangée a une quantité entre les deux colonnes.
  const horsGrille = new Set();
  if (grilleCols) for (const q of Q) {
    const x = (q.b.g + q.b.d) / 2;
    if (Math.min(...grilleCols.col.map(c => Math.abs(x - c))) > 0.3 * grilleCols.larg)
      for (const o of Q) if (Math.abs(o.b.h - q.b.h) < 1.5 * hL) horsGrille.add(o);
  }
  const estQ = new Set(Q.map(q => q.b));
  // Pas la case « Protéine personnalisable » (sa rangée de quantités), ni la légende « Quantités d'ingrédients » en bas.
  const bas = L.filter(b => /essentiels|quantites?\s*d.?\s*ingr/.test(simple(b.t))).map(b => b.h);
  const basZone = bas.length ? Math.min(...bas) : Infinity;
  const perso = L.find(b => /personnalisable/i.test(b.t));
  const rangeePerso = perso ? Q.filter(q => q.b.h > perso.h).map(q => q.b.h).sort((a, b) => a - b)[0] : undefined;
  const garder = Q.filter(q => !horsGrille.has(q) && q.b.h < basZone && !(rangeePerso !== undefined && Math.abs(q.b.h - rangeePerso) < 1.5 * hL))
    .sort((x, y) => (Math.abs(x.b.h - y.b.h) < 1.5 * hL ? 0 : x.b.h - y.b.h) || x.b.g - y.b.g); // rangée par rangée, de gauche à droite
  // « 1 c. à soupe | » puis « 2 c. à soupe » sur la ligne dessous.
  const suites = new Set();
  for (const q of garder) if (!q.droite) {
    const s = L.filter(b => !estQ.has(b) && !suites.has(b) && b.h > q.b.h && b.h - q.b.b < 1.2 * hL && chevauche(b, q.b)).sort((x, y) => x.h - y.h)[0];
    if (s) { suites.add(s); q.droite = s.t; }
  }
  for (const q of garder) {
    q.nom = L.filter(b => !estQ.has(b) && !suites.has(b) && b.b <= q.b.h + 0.6 * hL && q.b.h - b.b < 3 * hL && chevauche(b, q.b) && lettres(b.t) >= 3)
      .sort((x, y) => y.h - x.h)[0];
  }
  // Case « Protéine personnalisable » (titre coupé) : noms avec ® (« Impossible® »), ou rangée qui répète un ingrédient plus bas
  // (« Bœuf haché 500 g | 1000 g » au-dessus de « Bœuf haché 250 g | 500 g »).
  const cle = t => simple(t).replace(/[^a-z]/g, '');
  const rangee = q => garder.filter(o => Math.abs(o.b.h - q.b.h) < 1.5 * hL);
  const nomsAuDessus = q => L.filter(b => b.b <= q.b.h + 0.6 * hL && q.b.h - b.b < 3 * hL && !estQ.has(b));
  const perso2 = new Set();
  for (const q of garder) {
    const r = rangee(q);
    const marque = r.some(o => nomsAuDessus(o).some(b => /[®™]/.test(b.t)));
    const double = r.some(o => o.nom && garder.some(x => x.nom && x.b.h > o.b.h + 1.5 * hL && cle(x.nom.t) && cle(x.nom.t) === cle(o.nom.t)));
    if (marque || double) r.forEach(o => perso2.add(o));
  }
  const res = [];
  for (const q of garder) {
    if (!q.nom || perso2.has(q)) continue;
    let nom = q.nom.t;
    const autres = garder.filter(o => o.nom === q.nom).sort((x, y) => x.b.g - y.b.g);
    if (autres.length === 2) {
      const [a, b] = autres, parts = couper(q.nom, (a.b.d + b.b.g) / 2);
      nom = q === a ? parts[0] : parts[1];
    }
    nom = nom.replace(/[|¦]+$/, '').trim();
    const qte = quantiteDeux(q.gauche, q.droite || '');
    res.push((qte ? qte + ' ' : '') + nom);
  }
  return res.length >= 3 ? res : null;
}

// ------------------------------------------------------------------ 0.11.0 : grille d'ingrédients lue mot par mot

const ecartC = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const chromaC = c => Math.max(...c) - Math.min(...c);
const corrigerQte = t => corrigerFractions(t.replace(/(^|\s)[Vv]\s*(?=tasses?\b)/g, '$1½ ').replace(/(\d)\s*c\s*,\s*(?=[àa]\s)/g, '$1 c. '));

// Quantités sans la barre « | » : ML Kit ne la lit presque jamais (« 250 g 500 g », « 56g 113 g », « 1 c. à soupe » puis
// « 2 c. à soupe » dessous, « htasse1 tasse » pour « ½ tasse | 1 tasse »).
const NB_Q = '(?:\\d+(?:[.,]\\d+)?(?:\\s*[½¼¾⅓⅔])?|[½¼¾⅓⅔])';
const UNITE_Q = '(?:kg|g|ml|lb|oz|c\\.\\s?à\\s(?:soupe|th[ée]|caf[ée])|tasses?|pinc[ée]es?|gousses?|tranches?|unit[ée]s?)';
const UNE_Q = NB_Q + '\\s*' + UNITE_Q;
const RE_DEUX_Q = new RegExp('^(' + UNE_Q + ')\\s*[|¦]?\\s*(' + UNE_Q + ')$', 'i');
const RE_UNE_Q = new RegExp('^(' + UNE_Q + ')\\s*[|¦]?$', 'i');
const normSansBarre = t => corrigerQte(String(t || '').trim())
  .replace(/(^|\s)h\s?(?=tasse|c\.)/g, '$1½ ')                 // « htasse » = « ½ tasse »
  .replace(/(\d)[oO](?=[\dg\s]|$)/g, '$10').replace(/(\d)[oO](?=[\dg\s]|$)/g, '$10') // « 1O00 g »
  .replace(/c\s*[.,]?\s*[àa]\s*(soupe|th[ée]|caf[ée])/gi, (m, u) => 'c. à ' + u.toLowerCase())
  .replace(/(\d)\s*(c\.)/g, '$1 $2').replace(/(\d)\s*(kg|g|ml|lb|oz)\b/gi, '$1 $2')
  .replace(/([a-zé])(\d)/gi, '$1 $2').replace(/\s+/g, ' ').trim();
/** Quantité de grille, avec ou sans barre -> { gauche, droite } ou null. */
function lireQG(t) {
  const q = lireQ(t);
  if (q) return q;
  const n = normSansBarre(t);
  let m = n.match(RE_DEUX_Q);
  if (m) return { gauche: m[1], droite: m[2] };
  m = n.match(RE_UNE_Q);
  if (m) return { gauche: m[1], droite: '' };
  m = n.match(/^(\d)\s*(\d)$/); // « 2 4 », « 24 » : 2 | 4
  if (m && +m[2] === 2 * +m[1]) return { gauche: m[1], droite: m[2] };
  return null;
}

/** Mots d'une page : ceux lus (ML Kit, Tesseract) ou, à défaut, les lignes coupées en mots (position au prorata des lettres). */
export function motsDePage(p) {
  if (p.mots && p.mots.length) return p.mots.map(m => ({ ...m, t: String(m.t || '').trim() })).filter(m => m.t);
  const res = [];
  for (const b of p.boites || []) {
    const t = String(b.t || '').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    const w = (b.d - b.g) / t.length;
    let i = 0;
    for (const mot of t.split(' ')) {
      res.push({ t: mot, g: b.g + i * w, d: b.g + (i + mot.length) * w, h: b.h, b: b.b, fond: b.fond });
      i += mot.length + 1;
    }
  }
  return res;
}

/** Mots -> lignes : même hauteur, et pas plus loin que ecartMax l'un de l'autre. -> [{ t, g, d, h, b, mots }] */
function lignesDeMots(mots, ecartMax) {
  const L = [];
  for (const m of [...mots].sort((x, y) => (x.h + x.b) - (y.h + y.b))) {
    const hm = m.b - m.h;
    let mieux = null, dist = Infinity;
    for (const l of L) {
      const recouvre = Math.min(l.b, m.b) - Math.max(l.h, m.h);
      if (recouvre < 0.5 * Math.min(hm, l.hm)) continue;
      const dx = Math.max(0, m.g - l.d, l.g - m.d);
      if (dx <= ecartMax && dx < dist) { mieux = l; dist = dx; }
    }
    if (mieux) {
      mieux.mots.push(m); mieux.g = Math.min(mieux.g, m.g); mieux.d = Math.max(mieux.d, m.d);
      mieux.h = Math.min(mieux.h, m.h); mieux.b = Math.max(mieux.b, m.b);
    } else L.push({ g: m.g, d: m.d, h: m.h, b: m.b, hm, mots: [m] });
  }
  for (const l of L) { l.mots.sort((x, y) => x.g - y.g); l.t = corrigerQte(l.mots.map(m => m.t).join(' ').replace(/\s+/g, ' ').trim()); }
  return L.sort((x, y) => x.h - y.h || x.g - y.g);
}

/** Texte d'une ligne qui ressemble à un nom d'ingrédient (pas du bruit lu dans les images : « TTT », « eee », « vom, »). */
const ressembleNom = t => {
  const mots = t.split(' ').filter(m => lettres(m) >= 2);
  if (lettres(t) < 4 || !mots.length) return false;
  if (lettres(t) / t.replace(/\s/g, '').length < 0.6) return false;
  if (!mots.some(m => lettres(m) >= 4 && /[aeiouyéèêàâîôû]/i.test(m) && /[^aeiouyéèêàâîôû\W\d]/i.test(m))) return false;
  return !/^[\p{Lu}\s]+$/u.test(t) || lettres(t) >= 8; // tout en majuscules et court : bruit
};

/**
 * Recto en grille d'images (HelloFresh) : « image / nom / 250 g | 500 g ».
 * 1. Les quantités « x | y » donnent les colonnes de la grille. 2. Chaque mot va à la colonne la plus proche (deux colonnes ne se
 * collent plus). 3. Chaque quantité = un ingrédient ; son nom = la ligne juste au-dessus, dans sa colonne.
 * Texte sur fond coloré (case orange « personnalisable ») et rangée de la case orange ignorés.
 * -> { lignes: ['250 g Bœuf haché', …], restes: ['Cheddar blanc, râpé', …] } ou null si ce n'est pas une grille.
 */
export function ingredientsGrille(page) {
  let M = motsDePage(page);
  if (M.length < 6) return null;
  const hM = mediane(M.map(m => m.b - m.h)) || 10;
  M = M.filter(m => m.b - m.h >= 0.5 * hM && /[\p{L}\d½¼¾⅓⅔|¦]/u.test(m.t));
  const L0 = lignesDeMots(M, 1.5 * hM); // avant d'enlever les fonds colorés (pour trouver la rangée de la case orange)
  // Fond coloré : loin de la couleur de la page et plus coloré qu'elle.
  const fonds = M.filter(m => m.fond).map(m => m.fond);
  if (fonds.length >= 10) {
    const page = [0, 1, 2].map(k => mediane(fonds.map(f => f[k])));
    M = M.filter(m => !m.fond || !(ecartC(m.fond, page) > 35 && chromaC(m.fond) >= chromaC(page) + 22));
  }
  // 1. Quantités (lignes de mots proches) -> colonnes.
  const L1 = lignesDeMots(M, 1.5 * hM);
  const Q1 = L1.filter(l => lireQG(l.t) && l.d - l.g < 12 * hM);
  if (Q1.length < 3) return null;
  const xs = Q1.map(l => (l.g + l.d) / 2).sort((a, b) => a - b);
  const groupes = [];
  for (const x of xs) { const g = groupes[groupes.length - 1]; if (g && x - g[g.length - 1] <= 3 * hM) g.push(x); else groupes.push([x]); }
  const grand = Math.max(...groupes.map(g => g.length));
  const cols = groupes.filter(g => g.length >= 2 && g.length >= 0.2 * grand).map(g => mediane(g));
  if (!cols.length) return null;
  const pas = cols.length > 1 ? Math.min(...cols.slice(1).map((c, i) => c - cols[i])) : 10 * hM;
  const colDe = x => { let k = -1, d = Infinity; cols.forEach((c, i) => { if (Math.abs(x - c) < d) { d = Math.abs(x - c); k = i; } }); return d <= 0.6 * pas ? k : -1; };
  const surColonne = l => { const x = (l.g + l.d) / 2; return Math.min(...cols.map(c => Math.abs(x - c))) <= 0.3 * pas; };
  // Zone de la grille : de un peu au-dessus de la 1re quantité jusqu'à « Essentiels » / « Quantités d'ingrédients ».
  const Qok = Q1.filter(surColonne);
  const haut = Math.min(...Qok.map(l => l.h)) - 4 * hM;
  const fin = L1.filter(l => /essentiels|quantites?\s*d.?\s*ingr|a avoir a la maison/.test(simple(l.t)) && l.h > haut).map(l => l.h);
  const bas = fin.length ? Math.min(...fin) : Math.max(...Qok.map(l => l.b)) + 2 * hM;
  // Rangées de la case orange : une quantité entre deux colonnes, un nom avec ®, ou sous le mot « personnalisable ».
  const exclues = [];
  for (const l of Q1) if (!surColonne(l) && l.d - l.g < 0.6 * pas && l.h > haut && l.h < bas) exclues.push(l.h); // étroite : pas deux cases collées
  for (const l of L1) if (/[®™]/.test(l.t) && l.h > haut && l.h < bas) exclues.push(l.b + 1.5 * hM);
  const perso = L0.find(l => /personnalisable/i.test(l.t));
  if (perso) { const sous = L0.filter(l => lireQG(l.t) && l.h > perso.h).map(l => l.h).sort((a, b) => a - b)[0]; if (sous !== undefined) exclues.push(sous); }
  const exclue = y => exclues.some(e => Math.abs(y - e) < 2 * hM);
  // 2. Chaque mot dans sa colonne, puis les lignes de chaque colonne.
  const parCol = cols.map(() => []);
  for (const m of M) {
    if (m.h < haut || m.h >= bas) continue;
    const k = colDe(/^[|¦]+$/.test(m.t) ? m.g - hM : (m.g + m.d) / 2); // « | » seul : va avec la quantité à sa gauche
    if (k >= 0) parCol[k].push(m);
  }
  const res = [], restes = [];
  parCol.forEach((mots, k) => {
    const L = lignesDeMots(mots, Infinity);
    const utilisees = new Set();
    const ancres = L.filter(l => lireQG(l.t) && surColonne(l));
    for (const a of ancres) {
      if (utilisees.has(a)) continue;
      utilisees.add(a);
      if (exclue(a.h)) { L.filter(l => l.b <= a.h + 0.5 * hM && a.h - l.b < 4 * hM).forEach(l => utilisees.add(l)); continue; }
      const q = lireQG(a.t);
      // « 1 c. à soupe | » puis « 2 c. à soupe » dessous.
      if (!q.droite) {
        const s = L.find(l => !utilisees.has(l) && l.h > a.h && l.h - a.b < 1.2 * hM && aUnNombre(l.t) && !lireQG(l.t)?.droite);
        if (s) { utilisees.add(s); q.droite = s.t; }
      }
      // Nom : la ligne juste au-dessus (et celle d'avant si le nom tient sur deux lignes).
      const dessus = L.filter(l => !utilisees.has(l) && l.b <= a.h + 0.5 * hM && a.h - l.b < 2 * hM && !lireQG(l.t) && lettres(l.t) >= 3)
        .sort((x, y) => y.b - x.b);
      if (!dessus.length) continue;
      const noms = [dessus[0]];
      const avant = L.filter(l => !utilisees.has(l) && l !== dessus[0] && l.b <= dessus[0].h + 0.3 * hM && dessus[0].h - l.b < 0.6 * hM && ressembleNom(l.t))
        .sort((x, y) => y.b - x.b)[0];
      if (avant) noms.unshift(avant);
      noms.forEach(l => utilisees.add(l));
      const nom = noms.map(l => l.t).join(' ').replace(/[|¦]+\s*$/, '').replace(/\bBc?euf\b/g, 'Bœuf').trim(); // « Beuf », « Bceuf » : œ mal lu
      const qte = quantiteDeux(q.gauche, q.droite || '');
      res.push({ y: a.h, k, t: (qte ? qte + ' ' : '') + nom });
    }
    for (const l of L) {
      if (utilisees.has(l) || lireQG(l.t) || !ressembleNom(l.t) || exclue(l.h) || /^[\d½¼¾⅓⅔]/.test(l.t) || /[®™|¦]/.test(l.t)) continue;
      if (/(?:^|\s)(?:tasses?|soupe|th[ée]|c\.? ?à ?(?:soupe|th[ée]))$/i.test(l.t) || /personnalisable|essentiels|quantit[ée]s/i.test(l.t)) continue;
      restes.push({ y: l.h, k, t: l.t.replace(/[|¦]+\s*$/, '').trim() });
    }
  });
  if (res.length < 3) return null;
  const ordre = (x, y) => (Math.abs(x.y - y.y) < 2 * hM ? 0 : x.y - y.y) || x.k - y.k;
  res.sort(ordre); restes.sort(ordre);
  return { lignes: res.map(r => r.t), restes: restes.map(r => r.t) };
}

/** Nom de la recette : le plus gros texte en haut de la page (sans la marque), sa suite dessous et le sous-titre « avec … ». */
export function titreDesBoites(boites) {
  const L = propre(boites).map(b => ({ ...b, t: sansMarque(b.t) })).filter(b => lettres(b.t) >= 4 && /\p{L}{3}/u.test(b.t));
  if (!L.length) return '';
  const haut = Math.min(...L.map(b => b.h)), H = Math.max(...L.map(b => b.b)) - haut || 1;
  const hL = mediane(L.map(b => b.b - b.h)) || 10;
  const dessus = L.filter(b => b.h < haut + 0.15 * H).sort((x, y) => (y.b - y.h) - (x.b - x.h));
  const t0 = dessus[0];
  if (!t0 || t0.b - t0.h < 1.4 * hL) return '';
  const parts = [t0];
  for (let cur = t0; ;) {
    const nxt = dessus.filter(b => !parts.includes(b) && b.h > cur.h && b.h - cur.b < 0.8 * (cur.b - cur.h) && chevauche(b, cur)).sort((x, y) => x.h - y.h)[0];
    if (!nxt) break;
    const avec = /^avec\b/i.test(nxt.t);
    if (!avec && nxt.b - nxt.h < 0.45 * (t0.b - t0.h)) break;
    parts.push(nxt); cur = nxt;
    if (avec) break;
  }
  const titre = parts.map(b => b.t === b.t.toUpperCase() ? casse(b.t).toLowerCase().replace(/^./, c => c.toUpperCase()) : b.t)
    .map((t, i) => i ? t.charAt(0).toLowerCase() + t.slice(1) : t).join(' ').replace(/[.:]$/, '')
    .replace(/\s+\p{Ll}{1,2}$/u, ''); // « … teriyaki eu » : bruit au bout
  return lettres(titre) >= 10 ? titre : ''; // « mere ee » lu dans une photo sans titre : pas un nom
}

/** Temps seul dans une case (« 30 minutes », « 20 MINUTES » sous « TEMPS DE CUISSON ») -> texte, ou ''. */
function tempsDesBoites(boites) {
  for (const b of propre(boites)) {
    const m = b.t.match(new RegExp('^' + TEMPS + '$', 'i'));
    if (m && /min|h/i.test(m[1])) return m[1].trim().toLowerCase();
  }
  return '';
}

/**
 * Plusieurs photos [{ lignes, boites }] -> fiche de recette. Une photo en colonnes avec des titres d'étape numérotés est rangée
 * par étapes ; un recto « nom / 250 g | 500 g » donne les ingrédients pour 2 portions ; les autres sont lues ligne par ligne.
 */
/** Même ingrédient sur deux photos : même nom, ou l'un coupé au bord de la photo (« Cheddar b » / « Cheddar blanc, râpé »). */
const cleIng = l => simple(lireIngredient(l).nom).replace(/[^a-z]/g, '');
function memeIng(a, b) {
  const x = cleIng(a), y = cleIng(b);
  if (!x || !y) return false;
  if (x === y || memeArticle(lireIngredient(a).nom, lireIngredient(b).nom)) return true;
  const [c, l] = x.length < y.length ? [x, y] : [y, x];
  return c.length >= 4 && l.startsWith(c);
}

/**
 * Listes d'ingrédients de plusieurs photos (recto pris deux fois, ou en morceaux) -> une seule liste : la plus complète d'abord,
 * puis seulement ce qui manque des autres (jamais en double ; le nom de la liste la plus complète est gardé).
 */
export function fusionnerListes(listes) {
  const tri = [...listes].sort((a, b) => b.length - a.length);
  const res = [];
  tri.forEach((liste, k) => {
    const avant = res.length;
    for (const l of liste) if (!res.slice(0, avant).some(r => memeIng(r, l)) || !k) res.push(l);
  });
  return res;
}

export function analyserPages(pages, { connus } = {}) {
  doutes = [];
  try { return corrigerLecture(analyserPages0(pages), connus); } finally { doutes = null; }
}

/**
 * Après la lecture (0.14.0) : fautes de français corrigées (dico.js) et lignes dont une quantité a été devinée
 * -> res.aVerifier (montrées « ⚠️ à vérifier » dans la fiche).
 */
function corrigerLecture(res, connus) {
  const c = t => corrigerTexte(t, connus);
  if (res.nom) res.nom = c(res.nom);
  if (res.ingredients) res.ingredients = c(res.ingredients).replace(/(^|\s)([Mm])ais(?=\s|$|,)/g, (m, a, M) => a + M + 'aïs');
  if (res.preparation) res.preparation = c(res.preparation);
  res.restes = (res.restes || []).map(c);
  const lignes = [...String(res.ingredients || '').split('\n'), ...String(res.preparation || '').split('\n')]
    .map(l => l.replace(/^\s*(?:#|-)\s*/, '').trim()).filter(Boolean);
  const v = [];
  for (const d of doutes || []) {
    const apres = c(d.apres), avant = c(d.avant || '');
    const l = (apres.length >= 4 && lignes.find(x => x.includes(apres))) || (avant.length >= 6 && lignes.find(x => x.includes(avant + ' ' + d.qte)))
      || lignes.find(x => x.startsWith(d.qte + ' '));
    if (l && !v.includes(l)) v.push(l);
  }
  res.aVerifier = v;
  return res;
}

function analyserPages0(pages) {
  const simples = [], etapes = [], grilles = [], restes = [];
  let nom = '', total = '', sansTitre = false;
  for (const p of pages || []) {
    // Grille lue mot par mot ; sans les mots (anciennes lectures), la meilleure des deux façons.
    let gr = ingredientsGrille(p);
    if (!(p.mots && p.mots.length)) { const v = ingredientsBarres(p.boites); if (v && (!gr || v.length > gr.lignes.length)) gr = { lignes: v, restes: [] }; }
    const ing = gr ? gr.lignes : ingredientsBarres(p.boites);
    if (ing) {
      grilles.push(ing);
      if (gr) restes.push(...gr.restes);
      nom = nom || titreDesBoites(p.boites);
      total = total || tempsDesBoites(p.boites);
      continue;
    }
    const o = etapesParBandes(p.boites, p.bandes) || etapesParBandes(p.boites, bandesDeTitres(p.boites)) || ordonnerEtapes(p.boites);
    if (!o || o.etapes.length < 2) { // « 3 » et « 4 » lus dans la photo du plat : pas une fiche d'étapes
      simples.push(...(p.lignes || []));
      if (/in[gc]r[ée]dients/i.test((p.lignes || []).join(' '))) {
        nom = nom || titreDesBoites(p.boites);
        // Pas de gros titre sur la photo (coupé) : nom vide plutôt qu'un petit badge (« HAUTS DE CUISSES… ») (0.20.0).
        if (!nom && (p.boites || []).length) sansTitre = true;
      }
      continue;
    }
    simples.push(...o.avant);
    etapes.push(...o.etapes);
  }
  const res = analyserRecette(simples);
  if (!nom && sansTitre) res.nom = '';
  if (nom) res.nom = nom.replace(/\b([Bb])c?euf\b/g, '$1œuf'); // « beuf », « bceuf » : œ mal lu
  const barres = fusionnerListes(grilles);
  if (barres.length) {
    res.ingredients = [...barres, res.ingredients].filter(Boolean).join('\n');
    if (!res.portions) res.portions = '2';
  }
  if (etapes.length) {
    res.preparation = [res.preparation, texteEtapes(etapes)].filter(Boolean).join('\n');
    const tout = etapes.flatMap(e => e.points).join(' ');
    if (!res.four) { const m = tout.match(RE_FOUR); if (m) res.four = m[1] + ' °' + m[2].toUpperCase(); }
    if (!res.portions) { const m = tout.match(RE_DOUBLE); if (m) res.portions = texteNombre(+m[1] / 2); }
  }
  if (!res.total) res.total = total;
  // Un seul temps sur la fiche : c'est le temps total (les fiches donnent rarement préparation et cuisson séparément).
  if (!res.total && !!res.prep !== !!res.cuisson) { res.total = res.prep || res.cuisson; res.prep = res.cuisson = ''; }
  // Préparation et cuisson toutes deux écrites : leur somme devient le temps total (seul temps affiché, 0.11.3).
  if (!res.total) { const t = tempsTotal(res); if (t) { res.total = t; res.prep = res.cuisson = ''; } }
  res.notes = '';
  // Textes lus mais pas placés (grille) : proposés à la vérification, sauf ceux déjà dans la liste.
  const deja = lireIngredients(res.ingredients || '');
  // Pas un ingrédient déjà là, ni un bout de nom coupé au bord d'une photo (« Méla » de « Mélange printanier »).
  res.restes = [...new Set(restes)].filter(t => !deja.some(i => memeArticle(i.nom, t) || memeIng(i.nom, t)));
  return res;
}
