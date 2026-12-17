// Prix des circulaires : unité (« /lb », « /kg », « /100 g »), « 2 pour 5 $ », et valeur pour comparer.
//   Au poids : on compare le prix aux 100 g. Sinon : le prix d'un article (2 pour 5 $ -> 2,50 $).
//   Un prix au poids n'est jamais comparé à un prix à l'unité (genre 'poids' / 'unite').

const GRAMMES_PAR_LB = 453.59237;

const argent = v => Number(v).toLocaleString('fr-CA', { style: 'currency', currency: 'CAD' });

/** Analyse le prix d'un article : avant / unite / apres = textes de la fiche Flipp (« 2/ », « /lb », « Revient à »…). */
export function analyserPrix(prix, avant = '', unite = '', apres = '') {
  const texte = (unite + ' ' + apres).toLowerCase();
  let poids = '';
  if (/100\s*g/.test(texte)) poids = '100g';
  else if (/\bkg\b/.test(texte)) poids = 'kg';
  else if (/\blb\b|livre/.test(texte)) poids = 'lb';
  const m = String(avant || '').match(/^\s*(\d+)\s*(\/|pour\b|for\b)/i);
  const quantite = m && Number(m[1]) > 1 ? Number(m[1]) : 1;
  let p100 = null;
  if (prix && poids === 'lb') p100 = prix * 100 / GRAMMES_PAR_LB;
  else if (prix && poids === 'kg') p100 = prix / 10;
  else if (prix && poids === '100g') p100 = prix;
  return {
    poids, quantite, p100,
    genre: poids ? 'poids' : 'unite',
    valeur: prix ? (poids ? p100 : prix / quantite) : null,
    avant: String(avant || ''), unite: String(unite || ''), apres: String(apres || '')
  };
}

/** Texte du prix : { principal, sous } (ex. « 14,88 $/lb » et « 3,28 $ / 100 g »). */
export function textePrix(r) {
  if (!r || !r.prix) return { principal: '—', sous: '' };
  if (r.quantite > 1) return { principal: r.quantite + ' pour ' + argent(r.prix), sous: argent(r.prix / r.quantite) + ' ch.' };
  if (r.poids === 'lb') return { principal: argent(r.prix) + '/lb', sous: argent(r.p100) + ' / 100 g' };
  if (r.poids === 'kg') return { principal: argent(r.prix) + '/kg', sous: argent(r.p100) + ' / 100 g' };
  if (r.poids === '100g') return { principal: argent(r.prix) + ' / 100 g', sous: '' };
  const avant = /\d/.test(r.avant || '') ? '' : (r.avant || '');   // ex. « Revient à »
  return { principal: (avant ? avant + ' ' : '') + argent(r.prix) + (r.unite ? ' ' + r.unite : ''), sous: r.apres || '' };
}

/** Texte court sur une ligne (« 14,88 $/lb (3,28 $ / 100 g) »). */
export function textePrixCourt(r) {
  const t = textePrix(r);
  return t.sous && r.poids ? t.principal + ' (' + t.sous + ')' : t.principal;
}

/** Vrai si a est moins cher que b (même genre seulement : poids avec poids, unité avec unité). */
export const moinsCher = (a, b) => !!(a && b && a.genre === b.genre && a.valeur !== null && b.valeur !== null && a.valeur < b.valeur - 0.001);

/** Trie des articles : le genre le plus fréquent d'abord, puis du moins cher au plus cher. */
export function trierParPrix(liste) {
  const compte = {};
  for (const r of liste) compte[r.genre] = (compte[r.genre] || 0) + 1;
  return liste.sort((a, b) => (compte[b.genre] - compte[a.genre]) || (a.genre < b.genre ? -1 : a.genre > b.genre ? 1 : 0) || (a.valeur - b.valeur));
}

/** « Meilleur prix » seulement s'il y a au moins deux prix comparables (même genre). */
export const meilleurComparable = liste => liste.length > 1 && liste.filter(r => r.genre === liste[0].genre).length > 1;
