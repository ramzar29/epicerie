/**
 * Correction des fautes de lecture des photos de recettes (0.14.0). Pur : testé par outils/dico-test.mjs.
 *
 * Prudente : on ne change un mot que s'il n'est pas connu (dictionnaire de cuisine ci-dessous, ses formes au pluriel et
 * conjuguées, et les mots des recettes déjà enregistrées) et qu'un seul mot connu lui ressemble vraiment :
 *  - mêmes lettres sans les accents (« sesame » -> « sésame », « dorė » -> « doré », « thế » -> « thé ») ;
 *  - apostrophe perdue (« dail » -> « d'ail », « jusquà » -> « jusqu'à », « d huile » -> « d'huile ») ;
 *  - mots collés (« ébullitionà » -> « ébullition à », « 5à7min » -> « 5 à 7 min ») ;
 *  - une seule lettre de différence, seulement pour un mot qui a un signe étrange (« selL » -> « sel »).
 */

const MOTS = `
à a au aux avec de du des d l la le les un une et ou en dans sur sous par pour puis ensuite jusqu jusque entre chaque
quel quels quelle quelles été lune lunes demi même mêmes reste restant restante restantes restants moitié tiers quart tout toute tous toutes autre autres plus moins
bien très peu trop assez environ ce cet cette ces son sa ses leur leurs votre vos notre nos il ils elle elles on se ne pas
si soit sont est être avoir fois min minute minutes heure heures seconde secondes temps total environ légèrement
avant après pendant lorsque quand jusqu'à jusqu'au afin que qui dont où car mais donc aussi encore déjà toujours souvent
occasion couvert découvert remarque conseil astuce note étape étapes portion portions personne personnes double doubler
quantité quantités ingrédient ingrédients préparation cuisson instructions recette recettes garniture service servir
tasse tasses cuillère cuillères soupe thé café pincée pincées gousse gousses tranche tranches morceau morceaux boîte boîtes
paquet paquets sachet sachets botte bottes brin brins feuille feuilles unité unités litre litres canne cannes conserve
gramme grammes kilo kilos livre livres once onces ml g kg lb oz c
petit petite petits petites moyen moyenne moyens moyennes grand grande grands grandes gros grosse gros grosses mince minces
épais épaisse fin fine fins fines chaud chaude chauds chaudes froid froide froids froides tiède tiède tendre tendres
doré dorée dorés dorées croustillant croustillante croustillants croustillantes cuit cuite cuits cuites cru crue crus crues
haché hachée hachés hachées râpé râpée râpés râpées émincé émincée émincés émincées tranché tranchée tranchés tranchées
coupé coupée coupés coupées pelé pelée pelés pelées égoutté égouttée égouttés égouttées rincé rincée rincés rincées
fondu fondue fondus fondues ramolli ramollie battu battue battus battues frais fraîche fraîches sec sèche secs sèches
maigre maigres entier entière entiers entières vert verte verts vertes rouge rouges jaune jaunes blanc blanche blancs blanches
noir noire noirs noires brun brune bruns brunes doux douce sucré sucrée sucrés sucrées salé salée salés salées épicé épicée
grillé grillée grillés grillées rôti rôtie rôtis rôties fumé fumée fumés fumées mariné marinée marinés marinées
élevé élevée feu vif doux élevé élevée moyen-élevé moyen-doux moyen-vif
poêle poêles casserole casseroles bol bols plaque plaques four fours assiette assiettes saladier saladiers planche couteau
fouet spatule cuillère passoire papier parchemin aluminium essuie-tout couvercle micro-ondes mijoteuse friteuse
ajouter verser mélanger remuer fouetter battre cuire chauffer préchauffer réchauffer bouillir porter réduire mijoter
frire sauter poêler rôtir griller gratiner dorer brunir fondre faire laisser reposer refroidir réfrigérer congeler
couper trancher émincer hacher râper peler éplucher égoutter rincer sécher essorer presser zester saler poivrer
assaisonner saupoudrer arroser badigeonner enrober tremper mariner garnir parsemer répartir disposer déposer placer
mettre retirer réserver servir transférer étaler rouler former façonner farcir couvrir découvrir retourner tourner
ouvrir fermer incorporer combiner diviser partager goûter rectifier ajuster augmenter diminuer filtrer tamiser pétrir
abaisser beurrer huiler fariner paner badigeonner défaire écraser piler broyer mixer réduire plier glisser recouvrir
débuter commencer terminer finir continuer attendre vérifier entretemps entre-temps ébullition ébulition légère
ail oignon oignons échalote échalotes poireau poireaux carotte carottes céleri pomme pommes patate patates terre
poivron poivrons tomate tomates concombre concombres courgette courgettes aubergine aubergines brocoli brocolis
chou choux chou-fleur épinard épinards laitue laitues roquette mesclun salade salades champignon champignons
maïs pois petits haricot haricots lentille lentilles pois chiches edamame edamames fève fèves radis betterave betteraves
citron citrons lime limes orange oranges pomme poire poires banane bananes fraise fraises bleuet bleuets framboise
framboises mangue mangues ananas abricot abricots pêche pêches raisin raisins canneberge canneberges avocat avocats
gingembre coriandre persil basilic menthe aneth thym romarin origan sauge ciboulette estragon laurier cumin curcuma
paprika cannelle muscade clou girofle piment piments chili cari curry sésame graines graine noix noisette noisettes
amande amandes arachide arachides pacane pacanes pistache pistaches épice épices mélange mélanges assaisonnement
sel poivre sucre cassonade miel sirop érable vanille levure bicarbonate farine fécule maïzena chapelure panko
riz jasmin basmati collant pâte pâtes nouille nouilles spaghetti penne linguine couscous quinoa orge avoine
pain pains baguette tortilla tortillas pita naan brioche ciabatta sandwich sandwichs burger burgers wrap wraps
bœuf boeuf porc poulet dinde veau agneau canard jambon bacon saucisse saucisses chorizo steak bifteck poitrine
poitrines cuisse cuisses haut hauts surlonge filet filets côtelette côtelettes boulette boulettes
poisson poissons saumon thon morue tilapia aiglefin crevette crevettes pétoncle pétoncles moule moules
œuf œufs oeuf oeufs lait crème beurre fromage fromages cheddar mozzarella parmesan feta ricotta yogourt yaourt
mayonnaise mayo moutarde ketchup vinaigre vinaigrette huile huiles olive olives canola tournesol sauce sauces soya
teriyaki sriracha hoisin tahini pesto salsa bouillon bouillons fond eau vin bière jus zeste coco lait tartinade
tartinades confiture gelée beurre-arachide chocolat cacao noix-de-coco nachos croûtons
printanier printanière jeunes jeune roses rose thaï thaïe mexicain mexicaine italien italienne asiatique coréen
coréenne japonais japonaise indien indienne grec grecque canadien canadienne québécois maison
`;

/** Lecture fautive -> mot juste (fautes vues sur les fiches lues par le téléphone). */
const FAUTES = {
  beuf: 'bœuf', bceuf: 'bœuf', bœeuf: 'bœuf', boeuf: 'bœuf', oeuf: 'œuf', oeufs: 'œufs', ceuf: 'œuf', ceufs: 'œufs', euf: 'œuf', eufs: 'œufs',
  dail: "d'ail", lail: "l'ail", dhuile: "d'huile", lhuile: "l'huile", deau: "d'eau", leau: "l'eau",
  jusquà: "jusqu'à", jusqua: "jusqu'à", jusquau: "jusqu'au", dingrédients: "d'ingrédients", lassiette: "l'assiette",
  doignon: "d'oignon", loignon: "l'oignon", doignons: "d'oignons", lentretemps: "l'entretemps", that: 'thaï', thai: 'thaï',
  ebulition: 'ébullition', ébulition: 'ébullition', ebullition: 'ébullition', mayo: 'mayo',
  enfoumer: 'enfourner', enfoumez: 'enfournez', enfoumé: 'enfourné', ognon: 'oignon', ognons: 'oignons', oignoms: 'oignons',
  // 0.20.0 : fiches Goodfood lues par le téléphone (2026-12-30).
  cingembre: 'gingembre', ern: 'en', feuiles: 'feuilles', pouletet: 'poulet et', retoumant: 'retournant', retoumer: 'retourner',
  retoumez: 'retournez', quil: "qu'il", quils: "qu'ils",
};

// Après d/l/j/qu, ces mots ne font pas une élision (« lunes » n'est pas « l'unes »).
const PETITS = new Set(['un', 'une', 'unes', 'uns', 'aux', 'est', 'ont', 'ils', 'elle', 'elles', 'eux', 'ici', 'été']);
const sansAccents = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/æ/g, 'ae');
const min = s => s.toLowerCase().replace(/[’`]/g, "'");

// Formes : pluriel (s, x), féminin (e), verbes en -er (e, es, é, ée, és, ées, ez, ent, ons, ant, ait, era…).
const FINS_ER = ['e', 'es', 'é', 'ée', 'és', 'ées', 'ez', 'ent', 'ons', 'ant', 'ait', 'era', 'eront', 'ez'];
function formes(m) {
  const f = [m, m + 's', m + 'x', m + 'e', m + 'es'];
  if (m.endsWith('er')) for (const fin of FINS_ER) f.push(m.slice(0, -2) + fin);
  if (m.endsWith('ir')) f.push(m.slice(0, -1) + 's', m.slice(0, -1) + 't', m.slice(0, -2) + 'issez', m.slice(0, -2) + 'issant');
  if (m.endsWith('re')) f.push(m.slice(0, -2) + 'ez', m.slice(0, -1) + 'z', m.slice(0, -2) + 't', m.slice(0, -2) + 's');
  return f;
}

let BASE = null;
function base() {
  if (BASE) return BASE;
  const connus = new Set(), parSans = new Map();
  for (const m of MOTS.split(/\s+/).filter(Boolean)) for (const f of formes(min(m))) {
    connus.add(f);
    const s = sansAccents(f);
    if (!parSans.has(s)) parSans.set(s, new Set());
    parSans.get(s).add(f);
  }
  BASE = { connus, parSans, liste: [...connus].filter(m => m.length >= 5) };
  return BASE;
}

/** Une seule lettre de différence (changée, en trop ou en moins) ? */
function uneLettre(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diff > 1) return false;
    if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; }
  }
  return diff + (a.length - i) + (b.length - j) <= 1;
}

/** Même casse que le mot lu : « Sesame » -> « Sésame », « SESAME » -> « SÉSAME ». */
function casse(lu, juste) {
  if (lu.length > 1 && lu === lu.toUpperCase() && /\p{Lu}/u.test(lu)) return juste.toUpperCase();
  if (/^\p{Lu}/u.test(lu)) return juste.charAt(0).toUpperCase() + juste.slice(1);
  return juste;
}

/** -> mot corrigé, ou le mot lu s'il n'y a rien de sûr. connus : Set de mots en minuscules (tes recettes). */
export function corrigerMot(mot, connus = new Set()) {
  const { connus: dico, parSans, liste } = base();
  const m = min(mot);
  if (FAUTES[m] && FAUTES[m] !== m) return casse(mot, FAUTES[m]);
  // Majuscule au milieu d'un mot connu (« DépOser ») : le reste en minuscules (0.20.0).
  if (/\p{Ll}\p{Lu}/u.test(mot) && mot !== mot.toUpperCase() && (dico.has(m) || connus.has(m))) return mot.charAt(0) + mot.slice(1).toLowerCase();
  if (m.length < 2 || /\d/.test(m) || dico.has(m) || connus.has(m)) return mot;
  // Mot collé à « à » (« ébullitionà », « Ajouterà »).
  if (m.length > 3 && m.endsWith('à') && dico.has(m.slice(0, -1))) return mot.slice(0, -1) + ' à';
  // Accents mal lus ou perdus (« sesame », « Epices », « dorė », « thế ») : parmi les mots connus aux mêmes lettres,
  // celui qui change le moins de lettres (et qui a un accent là où la lecture a un signe bizarre).
  const s = sansAccents(m);
  const memes = parSans.get(s);
  if (memes && memes.size) {
    const bizarre = [...m].map(c => !/[a-z'\-]/.test(c));
    const lu = [...m];
    // Jamais enlever un accent français bien lu (« été », « rinçant ») : seulement en ajouter ou remplacer un signe bizarre.
    const permis = c => [...c].every((ch, i) => ch === lu[i] || !/[àâäçéèêëîïôöûùüÿœ]/.test(lu[i]));
    const score = c => { const cs = [...c]; if (cs.length !== lu.length || !permis(c)) return 99;
      return cs.reduce((n, ch, i) => n + (ch !== lu[i] ? 1 : 0) - (bizarre[i] && !/[a-z]/.test(ch) ? 0.5 : 0), 0); };
    const tries = [...memes].sort((x, y) => score(x) - score(y));
    if (score(tries[0]) < 99 && (tries.length === 1 || score(tries[0]) < score(tries[1]))) return casse(mot, tries[0]);
  }
  // Apostrophe perdue : d/l/j/qu + mot connu qui commence par une voyelle ou un h.
  const el = m.match(/^(d|l|j|qu|jusqu)(.+)$/);
  if (el && el[2].length >= 3 && !PETITS.has(el[2]) && /^[aeiouyhàâéèêîôûœ]/.test(el[2]) && (dico.has(el[2]) || parSans.has(sansAccents(el[2])))) {
    const reste = dico.has(el[2]) ? el[2] : [...parSans.get(sansAccents(el[2]))][0];
    return casse(mot, el[1] + "'" + reste);
  }
  // Une lettre de différence : seulement si le mot a un signe qui n'existe pas en français (« thế », « selL »),
  // sinon on risque de changer un vrai mot (« glacées » n'est pas « placées »).
  const etrange = /[^a-zàâäçéèêëîïôöûùüÿœæ'\-]/.test(m) || /\p{Ll}\p{Lu}/u.test(mot);
  if (/\p{Ll}\p{Lu}$/u.test(mot) && dico.has(m.slice(0, -1))) return mot.slice(0, -1); // « selL » -> « sel »
  if (etrange && m.length >= 3) {
    const proches = liste.concat([...dico].filter(c => c.length >= 3 && c.length < 5)).filter(c => uneLettre(s, sansAccents(c)));
    const racines = new Set(proches.map(c => c.replace(/(es|s|x|e)$/, '')));
    if (proches.length && racines.size === 1) return casse(mot.replace(/\p{Lu}$/u, c => c.toLowerCase()), proches.sort((x, y) => Math.abs(x.length - m.length) - Math.abs(y.length - m.length))[0]);
  }
  return mot;
}

/** Corrige un texte lu (une ou plusieurs lignes). connus : mots de tes recettes, en minuscules. */
export function corrigerTexte(texte, connus = new Set()) {
  return String(texte || '').split('\n').map(l => l
    // Lettres d'autres langues lues à la place des nôtres (0.20.0) : « ďhuile », « cộté », « qưils ».
    .replace(/[ďľ]/g, c => (c === 'ď' ? 'd' : 'l') + "'").replace(/ộ/g, 'ô').replace(/[ưụ]/g, 'u').replace(/[ơọ]/g, 'o').replace(/ạ/g, 'a').replace(/ẹ/g, 'e').replace(/ị/g, 'i')
    .replace(/^((?:[-#]\s*)?)[dDoOqQ0]\s+(?=\p{Lu}\p{Ll}{2})/u, '$1')       // « d Dans une poêle » : case à cocher lue comme une lettre
    .replace(/(^|[-#]\s*|\s)D[AÀ]\s?la\b/g, '$1À la')                      // « DAla poêle »
    .replace(/\bflet\s+d['’]huile/g, "filet d'huile")
    .replace(/\boe que\b/g, 'ce que').replace(/\bqu['’]ls\b/g, "qu'ils").replace(/\bce quelles\b/g, "ce qu'elles")
    .replace(/\bc\s?\.\s?à\s?s\s?[.,](?=\s|$)/g, 'c. à s.').replace(/\bc\s?\.\s?à\s?t\s?[.,](?=\s|$)/g, 'c. à t.')
    .replace(/\bc\s?\.\s?às\s?[.,](?=\s|$)/g, 'c. à s.').replace(/\bc\s?\.\s?àt\s?[.,](?=\s|$)/g, 'c. à t.')
    .replace(/(\d)\s*à\s*(\d)/g, '$1 à $2')                         // « 5à7 »
    .replace(/(^|\s)[lI|](?=\s+(?:œufs?|oeufs?|c?eufs?)\b)/g, '$11')         // « l euf » = « 1 œuf »
    .replace(/(\d)(min|minutes?|h|ml|g|kg|lb|oz)\b/g, '$1 $2')      // « 7min »
    .replace(/(^|[\s(])([dlj])\s(?=(?:[aeiouhàâéèêîôû])\p{L}{2,})/giu, (t, a, b, i, s) => { // « d huile » -> « d'huile »
      const suite = (s.slice(i + t.length).match(/^\p{L}+/u) || [''])[0];
      return base().connus.has(min(suite)) || connus.has(min(suite)) ? a + b + "'" : t;
    })
    .replace(/[\p{L}’'][\p{L}\p{M}’']*/gu, mot => {
      if (/['’]/.test(mot)) { // « d'huil » : on garde l'élision, on corrige le reste
        const i = mot.search(/['’]/);
        const r = mot.slice(i + 1);
        return r && !/['’]/.test(r) ? mot.slice(0, i + 1) + corrigerMot(r, connus) : mot;
      }
      return corrigerMot(mot, connus);
    })
    // Point d'une étape : majuscule lue au milieu d'une phrase sur un mot courant (« qu'elles Commencent à ») (0.20.0).
    .replace(/^(-\s.*?)$/u, pt => pt.replace(/(\p{Ll}[,;]?\s)(\p{Lu})(\p{Ll}{3,})\b/gu, (t, a, M, r) => {
      const w = (M + r).toLowerCase();
      return base().connus.has(w) || connus.has(w) ? a + w : t;
    }))).join('\n');
}

/** Mots des recettes déjà enregistrées (pour ne pas « corriger » un nom que l'utilisateur a écrit). */
export function motsConnus(recettes) {
  const s = new Set();
  for (const r of recettes || []) for (const t of [r.nom, r.ingredients, r.preparation])
    for (const m of String(t || '').match(/\p{L}[\p{L}\p{M}]*/gu) || []) if (!FAUTES[min(m)]) s.add(min(m));
  return s;
}
