// Recette lue sur une photo : ranger les lignes de texte dans les cases de la fiche (nom, portions, temps, four,
// ingrédients, étapes, notes). Pur (sans écran) : testé par outils/recette-photo-test.mjs. L'utilisateur relit toujours ensuite.
import { lireIngredient } from './recettes.js';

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
  const ing = n(r.ingredients), et = n(r.preparation) + n(r.etapesCuisson);
  return [ing ? ing + (ing > 1 ? ' ingrédients' : ' ingrédient') : '', et ? et + (et > 1 ? ' étapes' : ' étape') : '',
    r.portions ? (/^[\d\s,.à]+$/.test(r.portions) ? r.portions + ' portions' : r.portions) : '', r.cuisson ? 'cuisson ' + r.cuisson : '', r.four ? r.four : ''].filter(Boolean).join(' · ');
}
