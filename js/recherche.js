// Recherche dans les circulaires : comparer un mot tapé (« beurre ») aux noms des articles de Flipp.

const VIDES = new Set(('de du des la le les l d ou et en au aux a un une pour avec sans sur par or and the of with in ' +
  'g kg ml l lb un x paq pqt choix varietes variete assortis assorties format formats selectionnes selectionnees').split(' '));

/** Minuscules, sans accents (œ -> oe : « bœuf » = « boeuf »), seulement lettres, chiffres et %. */
export const normaliser = s => String(s || '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9%]+/g, ' ').trim();

/** Racine simple : enlève le s ou le x final (pommes -> pomme, gâteaux -> gateau). */
const racine = m => m.length > 3 ? m.replace(/(s|x)$/, '') : m;

/** Mots qui comptent dans une recherche (sans petits mots, sans nombres seuls). */
export function mots(texte) {
  return normaliser(texte).split(' ').filter(m => m.length >= 2 && !VIDES.has(m) && !/^\d+(%)?$/.test(m)).map(racine);
}

/** Partie française d'un nom Flipp « BEURRE LACTANTIA | BUTTER, 454 G » -> { titre, detail }. */
export function separerNom(nom) {
  const [fr, ...reste] = String(nom || '').split(' | ');
  return { titre: casse(fr.trim()), detail: reste.join(' | ').trim() };
}

/** « BEURRE LACTANTIA » -> « Beurre lactantia » (seulement si le texte est presque tout en majuscules). */
export function casse(t) {
  const lettres = t.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (!lettres || lettres.replace(/[^A-ZÀ-Þ]/g, '').length / lettres.length < 0.6) return t;
  const bas = t.toLocaleLowerCase('fr-CA');
  return bas.charAt(0).toLocaleUpperCase('fr-CA') + bas.slice(1);
}

/** Mots de recherche proposés pour un article pris dans une circulaire : les 2 premiers mots utiles. */
export function rechercheParDefaut(nom) {
  return mots(separerNom(nom).titre).slice(0, 2).join(' ');
}

/** Index des mots d'un nom (calculé une seule fois par article de circulaire). */
export function indexer(nom) { return new Set(mots(nom)); }

/** Vrai si l'article (mots indexés) répond à la recherche. */
export function correspond(motsRecherche, index) {
  if (!motsRecherche.length) return false;
  let trouves = 0;
  for (const m of motsRecherche) {
    if (index.has(m)) { trouves++; continue; }
    for (const i of index) if (i.length > m.length && i.startsWith(m) && m.length >= 4) { trouves++; break; }
  }
  return motsRecherche.length <= 2 ? trouves === motsRecherche.length : trouves / motsRecherche.length >= 0.67;
}
