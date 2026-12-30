// Ma Popote & Circulaires (ex-Épicerie) — interface : Liste d'épicerie, Circulaires, Recettes, Réglages.
import { config, cache, cacheRabais, appeler, lienInvitation, lireInvitation } from './api.js';
import { mots, separerNom, rechercheParDefaut, indexer, correspond, normaliser } from './recherche.js';
import qrcode from './qrcode.js';
import { analyserPrix, textePrix, textePrixCourt, moinsCher, trierParPrix, meilleurComparable } from './prix.js';
import { estNatif, estAndroidNavigateur, lienOuvrirApp, brancherAndroid, versionApk, nouvelApk, LIEN_APK } from './android.js';
import { lireImage, proposer, MOTEURS, scannerDispo, scanner, mesurerNettete, SEUIL_FLOU } from './photo.js';
import { analyserPages, resumeLecture, etapeDePage, ajouterIngredients } from './recette-photo.js';
import { motsConnus, corrigerTexte } from './dico.js';
import { lireIngredients, lireEtapes, lireEtapesGroupees, texteDesEtapes, quantitePour, nombrePortions, memeArticle, additionner, texteNombre, tempsTotal, morceauxFour } from './recettes.js';

const VERSION_APP = 'Ma Popote · v0.19.0';
const NOM_APP = 'Ma Popote & Circulaires';
const racine = document.getElementById('app');

let donnees = { liste: [], magasins: [], circulaires: [], codePostal: '', maj: '', luLe: '', erreurLecture: '', utilisateurs: [], recettes: [], ...(cache.get() || {}) };
if (!Array.isArray(donnees.recettes)) donnees.recettes = [];
let rabais = [];           // articles des circulaires (objets enrichis, voir construireRabais)
let chargement = false;
let occupe = '';           // texte d'une longue opération en cours (lecture des circulaires)
let onglet = ['circulaires', 'recettes'].includes(config.onglet) ? config.onglet : 'liste';
let quand = 'cours';       // Circulaires : 'cours' (en cours) ou 'venir' (à venir)
let texteRecherche = '';   // Circulaires : recherche
let flyerOuvert = null;    // id de la circulaire ouverte
let retourCirculaire = null; // 🛒 touché dans une circulaire : { flyerId, vue, zoom, gauche, y, onglet } pour y revenir (← ou Retour)
let vueFlyer = 'pages'; // 'articles' | 'pages'
let seulementChangements = false; // circulaire à venir : seulement nouveaux et baisses
let detailId = null;       // article de la liste ouvert
let fenetre = null;        // 'reglages' | 'qr' | 'photo' | 'recette' (modifier) | 'ajout-recette' | null
let cible = null;          // article à montrer dans la circulaire ouverte : { itemId, fin } (encadré qui clignote)
let recetteId = null;      // recette ouverte (onglet Recettes)
let portionsVues = null;   // portions affichées de la recette ouverte (null = celles de la recette ; jamais enregistré)
let rechercheRecette = ''; // onglet Recettes : recherche (nom ou ingrédient)
let categorieFiltre = '';  // onglet Recettes : catégorie choisie ('' = toutes)
let motsClesChoisis = new Set(); // onglet Recettes : mots clés touchés (noms) ; plusieurs = l'un OU l'autre (0.17.0)
let motCleEdite = null;    // Réglages : mot clé en cours de modification (index) ou 'nouveau'
let nouveauFoyer = false;  // Réglages : formulaire « ＋ Nouveau foyer » ouvert (0.18.0)
let qrFoyer = null;        // code QR d'invitation d'un autre foyer : { nom, jeton } (null = ce foyer)
let brouillon = null;      // fenêtre 'recette' : recette en cours de modification (copie)
let ajoutRecette = null;   // fenêtre 'ajout-recette' : { recette, portions, lignes: [{ nom, quantite, coche, existant }] }
let photoRecette = null;   // fenêtre 'photo-recette' : { etape: 'choix' | 'lecture' | 'resultat', moteur, lignes (toutes les photos), nbPhotos }
let recadrage = null;      // recadrer la photo du plat (sans le scanner) : { bm, coins, fini }
let lecture = null;        // lecture d'une photo en cours par-dessus tout : { statut, pct, moteur } (cartes d'étapes, ingrédients, pas à pas)
let photoEnGrand = null;   // photo du plat montrée en grand : référence « n:cle »
let photo = null;          // fenêtre Photo : { etape: 'choix' | 'lecture' | 'resultat', moteur, articles: [{ t, coche, raison }] }
let zoomPages = 1;         // agrandissement de la liste des pages (1 à 5), remis à 1 en ouvrant une circulaire
let gauchePages = 0;       // défilement gauche-droite de la liste des pages agrandie
let nbCartes = 40;         // onglet Articles : cartes affichées (on en ajoute en faisant défiler)
let saisie = '';           // case « Ajouter un article »
let magasinSaisie = '';    // épicerie choisie pour l'ajout ('' = n'importe laquelle)
let installation = null;   // événement beforeinstallprompt (bouton Installer l'app)
let invitationRecue = null; // lien d'invitation ouvert dans Chrome sur Android : { inv, code } -> écran « Rejoindre »
let apkNouveau = null;     // nouvel APK publié : { version }
let derniereLecture = null; // dernière lecture d'une photo de recette (0.11.0) : { quand, pages }, pour « 📤 Envoyer la lecture »
let apkCache = false;      // bandeau jaune fermé (✕) : revient à la prochaine ouverture de l'app
let apkInstalle = '';      // version de l'APK installé ('' hors de l'APK)

// ------------------------------------------------------------------ outils

/** Crée un élément. Le texte passe toujours par textContent (jamais du HTML). */
function h(tag, attrs = {}, ...enfants) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'value') n.value = v;
    else if (k === 'checked') n.checked = !!v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const e of enfants.flat()) {
    if (e === null || e === undefined || e === false) continue;
    n.append(e instanceof Node ? e : document.createTextNode(String(e)));
  }
  return n;
}

const jourCourt = d => d ? new Date(d).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
const dates = c => jourCourt(c.debut) + ' au ' + jourCourt(new Date(new Date(c.fin).getTime() - 1000));
const heure = d => d ? new Date(d).toLocaleString('fr-CA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
const imageSure = u => /^https:\/\//i.test(String(u || '')) ? u : null;
const estAVenir = c => new Date(c.debut) > new Date();
const estTerminee = c => new Date(c.fin) < new Date();
/** Titre de la circulaire, sans les titres anglais génériques (« Weekly Flyer - Valid … »). */
const titreCirculaire = c => /^(weekly flyer|flyer)\b/i.test(c.titre || '') ? '' : (c.titre || '');

let minuterieToast;
function toast(texte, duree = 3500) {
  const t = document.getElementById('toast');
  t.textContent = texte;
  t.classList.add('visible');
  clearTimeout(minuterieToast);
  minuterieToast = setTimeout(() => t.classList.remove('visible'), duree);
}

function messageErreur(e) {
  const m = String(e && e.message || e);
  if (m === 'jeton-invalide') return 'Code d\'accès refusé : redemande le lien d\'invitation.';
  if (m === 'article-introuvable') return 'Cet article a déjà été retiré.';
  if (m === 'code-postal-invalide') return 'Code postal non reconnu (ex. J5T 0C3).';
  if (m === 'mots-cles-trop-longs') return 'Trop de mots clés : enlève-en quelques-uns.';
  if (m === 'nom-foyer-manquant') return 'Écris le nom du foyer.';
  if (m === 'reserve-principal') return 'Ce réglage est seulement sur le téléphone du foyer principal.';
  if (m === 'mots-cles-invalides') return 'Mots clés non enregistrés.';
  if (m === 'nom-manquant') return 'Écris le nom de l\'article.';
  if (m === 'nom-recette-manquant') return 'Écris le nom de la recette.';
  if (m === 'recette-introuvable') return 'Cette recette a été supprimée.';
  if (m === 'photo-invalide' || m === 'photo-trop-grosse') return 'Cette photo n\'a pas pu être enregistrée (format ou taille).';
  if (/openById|SpreadsheetApp\.create|autoris|permission/i.test(m)) return 'Photos pas encore autorisées dans le script Google (voir les instructions).';
  if (m === 'cle-ia-invalide') return 'Cette clé ne ressemble pas à une clé Gemini : recopie-la au complet.';
  if (m === 'cle-ia-refusee') return 'Google refuse la clé Gemini : vérifie-la dans Réglages.';
  if (m === 'limite-ia') return 'Limite du jour de l\'IA atteinte : la photo est lue par le téléphone.';
  if (m === 'pas-de-cle-ia' || m === 'ia-indisponible') return 'L\'IA ne répond pas : la photo est lue par le téléphone.';
  if (m === 'ia-trop-longue') return 'L\'IA met trop de temps : la photo est lue par le téléphone.';
  if (m === 'action-inconnue') return 'Le serveur n\'est pas encore à jour : réessaie dans quelques minutes.';
  if (/^Flipp a répondu/.test(m)) return 'Les circulaires ne répondent pas pour l\'instant (' + m + '). Réessaie plus tard.';
  if (/Failed to fetch|NetworkError|HTTP/.test(m)) return 'Pas de connexion au serveur.';
  return 'Erreur : ' + m;
}

// ------------------------------------------------------------------ données

/** Circulaires gardées par le serveur, par id. */
function circulairesParId() {
  const m = new Map();
  for (const c of donnees.circulaires || []) m.set(c.flyerId, c);
  return m;
}

/** Transforme les tableaux compacts du serveur en articles utilisables (une seule fois par réception). */
function construireRabais() {
  offresMemo.clear();
  const brut = cacheRabais.get();
  const circ = circulairesParId();
  rabais = [];
  for (const [flyerId, itemId, nom, brutPrix, image, page, avant, unite, apres, zones] of (brut && brut.rabais) || []) {
    const c = circ.get(flyerId);
    if (!c || estTerminee(c)) continue;
    const { titre, detail } = separerNom(nom);
    const prix = brutPrix === '' || brutPrix === null ? null : Number(brutPrix);
    rabais.push({ flyerId, itemId, nom, titre, detail, prix, image, page, zones: lireZones(zones), ...analyserPrix(prix, avant, unite, apres),
      magasin: c.magasin, circulaire: c, aVenir: estAVenir(c), index: indexer(nom) });
  }
}

/** Rectangles d'un article sur les pages : [[gauche, droite, haut, bas], …] (texte JSON du serveur). */
function lireZones(texte) {
  try { const z = JSON.parse(texte || '[]'); return Array.isArray(z) ? z.filter(r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite)) : []; }
  catch { return []; }
}

/** Articles des circulaires qui répondent à une recherche, du moins cher au plus cher (au poids : aux 100 g). */
function chercher(texte, { aVenir = false, magasin = '' } = {}) {
  const m = mots(texte);
  if (!m.length) return [];
  return trierParPrix(rabais.filter(r => r.aVenir === aVenir && r.valeur && (!magasin || r.magasin === magasin) && correspond(m, r.index)));
}

/** Meilleures offres pour un article de la liste (en cours, à venir, et dans son épicerie). */
// Meilleures offres déjà calculées (vidé quand les circulaires changent).
const offresMemo = new Map();
function offres(a) {
  const cle = [a.id, a.nom, a.recherche, a.magasin, a.itemId].join('|');
  if (!offresMemo.has(cle)) offresMemo.set(cle, calculerOffres(a));
  return offresMemo.get(cle);
}

function calculerOffres(a) {
  const q = a.recherche || a.nom;
  const cours = chercher(q);
  const venir = chercher(q, { aVenir: true });
  // L'article exact choisi dans une circulaire compte même si la recherche ne le trouve pas.
  const exact = a.itemId ? rabais.find(r => r.itemId === a.itemId && r.valeur) || null : null;
  if (exact) { const l = exact.aVenir ? venir : cours; if (!l.includes(exact)) { l.push(exact); trierParPrix(l); } }
  // On compare au poids OU à l'unité : le genre de l'article choisi, sinon celui du meilleur résultat.
  const genre = exact ? exact.genre : (cours[0] || venir[0] || {}).genre;
  const comparables = l => l.filter(r => r.genre === genre);
  const meilleur = comparables(cours)[0] || null;
  const coursMagasin = a.magasin ? comparables(cours).find(r => r.magasin === a.magasin) || null : null;
  const reference = a.magasin ? coursMagasin : meilleur;
  const meilleurVenir = comparables(venir)[0] || null;
  const moinsCherVenir = meilleurVenir && (!reference || moinsCher(meilleurVenir, reference)) ? meilleurVenir : null;
  return { cours, venir, meilleur, coursMagasin, reference, moinsCherVenir };
}

function articleOuvert() { return donnees.liste.find(a => a.id === detailId) || null; }
const magasinsActifs = () => (donnees.magasins || []).filter(m => m.actif).map(m => m.nom).sort((a, b) => a.localeCompare(b, 'fr'));

// ------------------------------------------------------------------ affichage

// Couleur du contour des articles déjà dans la liste (réglage de ce téléphone).
const COULEURS = [['Bleu', '#0057ff'], ['Rose', '#ff1f8f'], ['Violet', '#7a2cff'], ['Noir', '#111111'], ['Orange', '#ff7a00'], ['Vert', '#1f9d55']];
const couleurChoisie = () => { const v = localStorage.getItem('epicerie.couleur'); return COULEURS.some(c => c[1] === v) ? v : COULEURS[0][1]; };
function ecrireCouleur(v) { localStorage.setItem('epicerie.couleur', v); appliquerCouleur(); }
function appliquerCouleur() { document.documentElement.style.setProperty('--choisi', couleurChoisie()); }
appliquerCouleur();

function afficher() {
  // Pendant qu'on glisse un article de la liste (0.19.0), on redessine seulement à la fin.
  if (glisseEnCours) { afficherApres = true; return; }
  const y = window.scrollY;
  const actif = document.activeElement;
  const focus = actif && actif.id ? { id: actif.id, debut: actif.selectionStart, fin: actif.selectionEnd } : null;
  const feuille = racine.querySelector('.feuille');
  const yFeuille = feuille ? feuille.scrollTop : 0;
  racine.replaceChildren();
  if (invitationRecue) racine.append(ecranRejoindre());
  else if (!config.configure) racine.append(ecranConfiguration());
  else if (!config.moi) racine.append(ecranPrenom());
  else {
    if (flyerOuvert) racine.append(ecranCirculaire());
    else if (onglet === 'recettes' && recetteId && recetteOuverte()) racine.append(ecranRecette());
    else racine.append(onglet === 'liste' ? ecranListe() : onglet === 'recettes' ? ecranRecettes() : ecranCirculaires(), navigation());
    if (detailId && articleOuvert()) racine.append(ecranArticle());
    if (fenetre === 'reglages') racine.append(ecranReglages());
    if (fenetre === 'qr') racine.append(ecranQR(qrFoyer ? lienInvitation(qrFoyer.jeton) : lienInvitation(), qrFoyer && qrFoyer.nom));
    if (fenetre === 'photo' && photo) racine.append(ecranPhoto());
    if (fenetre === 'recette' && brouillon) racine.append(ecranModifierRecette());
    if (fenetre === 'ajout-recette' && ajoutRecette) racine.append(ecranAjoutRecette());
    if (fenetre === 'photo-recette' && photoRecette) racine.append(ecranPhotoRecette());
    if (fenetre === 'nouvelle-recette') racine.append(ecranNouvelleRecette());
    if (photoEnGrand) racine.append(ecranPhotoEnGrand());
    if (recadrage) racine.append(ecranRecadrage());
    if (lecture) racine.append(ecranLecture());
  }
  document.body.classList.toggle('bloque', !!(detailId || fenetre || photoEnGrand || lecture || recadrage));
  const pz = racine.querySelector('.pages-zoom');
  if (pz) pz.scrollLeft = gauchePages;
  window.scrollTo(0, y);
  const nouvelle = racine.querySelector('.feuille');
  if (nouvelle && feuille) nouvelle.scrollTop = yFeuille;
  if (focus) {
    const n = document.getElementById(focus.id);
    if (n) { n.focus(); try { if (focus.debut !== null) n.setSelectionRange(focus.debut, focus.fin); } catch { /* pas un champ texte */ } }
  }
  synchroniserRetour();
  remplirPhotos();
}

// Bouton Retour du téléphone : ferme la fiche, la fenêtre ou la circulaire ouverte (comme ←/✕).
let etapeRetour = false, ignorerRetour = false;
function synchroniserRetour() {
  const ouverte = !!(lecture || recadrage || photoEnGrand || detailId || fenetre || flyerOuvert || retourCirculaire || (onglet === 'recettes' && recetteId));
  if (ouverte && !etapeRetour) { history.pushState({ feuille: true }, ''); etapeRetour = true; }
  else if (!ouverte && etapeRetour) { etapeRetour = false; ignorerRetour = true; history.back(); }
}
window.addEventListener('popstate', () => {
  if (ignorerRetour) { ignorerRetour = false; return; }
  if (!etapeRetour) return;
  etapeRetour = false;
  fermerDessus();
});
function fermerDessus() {
  if (lecture) { lecture = null; afficher(); return true; }
  if (photoEnGrand) { photoEnGrand = null; afficher(); return true; }
  if (recadrage) { recadrage = null; afficher(); return true; }
  if (fenetre === 'qr') fenetre = 'reglages';
  else if (fenetre) { fenetre = null; photo = null; brouillon = null; ajoutRecette = null; photoRecette = null; }
  else if (detailId) detailId = null;
  else if (retourCirculaire && !flyerOuvert) { revenirCirculaire(); return true; }
  else if (flyerOuvert) { flyerOuvert = null; seulementChangements = false; }
  else if (onglet === 'recettes' && recetteId) { recetteId = null; portionsVues = null; }
  else return false;
  afficher();
  return true;
}

function entete(titre, retour, { texteRetour = '', extra = null } = {}) {
  return h('header', { class: 'entete' },
    retour ? h('button', { class: 'icone' + (texteRetour ? ' retour-texte' : ''), 'aria-label': texteRetour ? 'Retour à ' + texteRetour : 'Retour', onclick: retour },
      '←', texteRetour ? h('span', {}, ' ' + texteRetour) : null) : null,
    h('h1', {}, titre),
    extra,
    h('button', { class: 'icone' + (chargement ? ' tourne' : ''), 'aria-label': 'Actualiser', onclick: charger }, '↻'),
    h('button', { class: 'icone', 'aria-label': 'Réglages', onclick: () => { fenetre = 'reglages'; afficher(); } }, '⚙'),
    bandeauMiseAJour());
}

/** Bandeau jaune sous la barre du haut, dans tous les onglets, quand un APK plus récent est publié (0.10.1). */
function bandeauMiseAJour() {
  if (!apkNouveau || apkCache) return null;
  return h('div', { class: 'bandeau-maj', role: 'status' },
    h('span', { class: 'texte-maj' }, '⬆️ Nouvelle version de l\'app (' + apkNouveau.version + ')'),
    h('a', { class: 'bouton-maj', href: LIEN_APK }, 'Installer'),
    h('button', { class: 'fermer-maj', 'aria-label': 'Cacher jusqu\'à la prochaine ouverture', onclick: () => { apkCache = true; afficher(); } }, '✕'));
}

function navigation() {
  const aFaire = donnees.liste.filter(a => !a.coche).length;
  const venir = (donnees.circulaires || []).filter(c => estAVenir(c)).length;
  const bouton = (cle, icone, texte, pastille) => h('button', {
    class: 'onglet' + (onglet === cle ? ' actif' : ''), 'aria-current': onglet === cle ? 'page' : null,
    onclick: () => { onglet = cle; config.onglet = cle; retourCirculaire = null; window.scrollTo(0, 0); afficher(); }
  }, h('span', { class: 'onglet-icone', 'aria-hidden': 'true' }, icone), texte,
  pastille ? h('span', { class: 'pastille' }, pastille) : null);
  return h('nav', { class: 'onglets' },
    bouton('liste', '🛒', 'Liste d\'épicerie', aFaire || null),
    bouton('circulaires', '📰', 'Circulaires', venir ? 'nouv.' : null),
    bouton('recettes', '🍲', 'Recettes', repasSemaine().length || null));
}

function bandeauOccupe() {
  return occupe ? h('p', { class: 'alerte douce', role: 'status' }, '⏳ ' + occupe) : null;
}

// ------------------------------------------------------------------ accueil

function ecranConfiguration() {
  const champ = h('input', { type: 'url', placeholder: 'Colle ici le lien d\'invitation', autocomplete: 'off' });
  return h('main', { class: 'accueil' },
    h('div', { class: 'logo' }, '🍲'),
    h('h1', {}, NOM_APP),
    h('p', {}, 'Pour commencer, ouvre le lien d\'invitation que tu as reçu (ou colle-le ci-dessous).'),
    champ,
    h('button', { class: 'principal', onclick: () => {
      const inv = lireInvitation(champ.value);
      if (!inv) { toast('Lien d\'invitation non reconnu.'); return; }
      connecter(inv);
    } }, 'Continuer'));
}

/** Lien d'invitation ouvert dans Chrome sur un téléphone Android : installer l'app, puis l'ouvrir avec l'invitation. */
function ecranRejoindre() {
  const { inv, code } = invitationRecue;
  return h('main', { class: 'accueil' },
    h('div', { class: 'logo' }, '🛒'),
    h('h1', {}, 'Rejoindre la liste d\'épicerie'),
    h('p', {}, 'Deux étapes :'),
    h('a', { class: 'principal', href: LIEN_APK }, '1. Télécharger l\'app Ma Popote'),
    h('p', { class: 'petit' }, 'Ouvre le fichier téléchargé et installe-le (Android demande d\'autoriser Chrome à installer des apps : accepte). Puis reviens sur cette page.'),
    h('a', { class: 'principal', href: lienOuvrirApp(code) }, '2. Ouvrir dans l\'app'),
    h('p', { class: 'petit' }, 'L\'app s\'ouvre et se connecte toute seule à votre liste.'),
    h('button', { class: 'lien', onclick: () => { invitationRecue = null; connecter(inv); } }, 'Continuer plutôt dans le navigateur'));
}

/** Code d'invitation (ce qui suit « invite= ») d'un lien, ou ''. */
const codeInvitation = texte => (String(texte || '').match(/invite=([A-Za-z0-9_-]+)/) || [])[1] || '';

async function connecter(inv) {
  try {
    await appeler('ping', {}, inv.u, inv.j);
    config.enregistrer(inv.u, inv.j);
    toast('Connecté ✓');
    afficher();
    charger();
  } catch (e) {
    toast(messageErreur(e), 5000);
  }
}

function ecranPrenom() {
  const champ = h('input', { type: 'text', placeholder: 'Ton prénom', maxlength: 40, autocomplete: 'given-name' });
  const choisir = async nom => {
    nom = String(nom || '').trim();
    if (!nom) { toast('Écris ton prénom.'); return; }
    config.moi = nom;
    afficher();
    try { donnees.utilisateurs = (await appeler('ajouterUtilisateur', { nom })).utilisateurs; } catch { /* sans importance */ }
  };
  return h('main', { class: 'accueil' },
    h('div', { class: 'logo' }, '🛒'),
    h('h1', {}, 'Qui es-tu ?'),
    h('p', {}, 'Ton prénom est affiché sur les articles que tu ajoutes à la liste.'),
    (donnees.utilisateurs || []).length ? h('div', { class: 'puces' },
      donnees.utilisateurs.map(u => h('button', { class: 'puce', onclick: () => choisir(u) }, u))) : null,
    champ,
    h('button', { class: 'principal', onclick: () => choisir(champ.value) }, 'C\'est moi'));
}

// ------------------------------------------------------------------ Liste d'épicerie

function ecranListe() {
  const suggestions = h('div', { class: 'suggestions' });
  let toutVoir = false; // 0.18.2 : les 6 moins chers d'abord, puis « Voir les n autres »
  const majSuggestions = () => {
    suggestions.replaceChildren();
    if (mots(saisie).length === 0) return;
    const tous = chercher(saisie, { magasin: magasinSaisie });
    const trouves = toutVoir ? tous : tous.slice(0, 6);
    if (!trouves.length) {
      suggestions.append(h('p', { class: 'petit' }, 'Pas dans les circulaires en cours' + (magasinSaisie ? ' de ' + magasinSaisie : '') + '. « Ajouter » le met quand même dans la liste.'));
      return;
    }
    suggestions.append(h('p', { class: 'petit' }, tous.length + ' résultat' + (tous.length > 1 ? 's' : '') + ' dans les circulaires (touche pour ajouter ce produit) :'),
      ...trouves.map((r, i) => ligneRabais(r, { meilleur: i === 0 && meilleurComparable(tous), apres: () => { saisie = ''; } })),
      tous.length > trouves.length ? h('button', { class: 'secondaire large voir-autres', onclick: () => { toutVoir = true; majSuggestions(); } },
        'Voir ' + (tous.length - trouves.length > 1 ? 'les ' + (tous.length - trouves.length) + ' autres' : 'l\'autre') + ' ▾') : null);
  };
  const champ = h('input', { id: 'champ-ajout', type: 'text', value: saisie, placeholder: 'Ajouter un article (ex. beurre)',
    autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Article à ajouter',
    oninput: e => { saisie = e.target.value; toutVoir = false; majSuggestions(); } });
  const choix = h('select', { 'aria-label': 'Épicerie', onchange: e => { magasinSaisie = e.target.value; toutVoir = false; majSuggestions(); } },
    h('option', { value: '' }, 'N\'importe quelle épicerie'),
    magasinsActifs().map(m => h('option', { value: m }, m)));
  choix.value = magasinSaisie;
  majSuggestions();

  const toutes = donnees.liste.map(a => ({ a, o: offres(a) }));
  const aFaire = toutes.filter(x => !x.a.coche);
  const coches = toutes.filter(x => x.a.coche);

  // Regroupement par épicerie : celle choisie, sinon celle du meilleur prix.
  const groupes = new Map();
  for (const x of aFaire) {
    const g = x.a.magasin || (x.o.meilleur ? x.o.meilleur.magasin : '');
    if (!groupes.has(g)) groupes.set(g, []);
    groupes.get(g).push(x);
  }
  const ordre = [...groupes.keys()].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, 'fr'));
  // Place choisie en glissant (0.19.0) ; sans place = à la fin, dans l'ordre d'ajout.
  const rang = x => (typeof x.a.ordre === 'number' ? x.a.ordre : Infinity);
  for (const l of groupes.values()) l.sort((p, q) => (rang(p) - rang(q)) || 0);

  return h('div', {},
    retourCirculaire ? entete('Liste d\'épicerie', revenirCirculaire, { texteRetour: retourCirculaire.magasin }) : entete('Liste d\'épicerie'),
    h('main', { class: 'principal-contenu' },
      bandeauOccupe(),
      h('form', { class: 'ajout', onsubmit: e => { e.preventDefault(); ajouterTexte(); } },
        champ,
        h('div', { class: 'ajout-boutons' }, choix,
          h('button', { type: 'button', class: 'secondaire bouton-photo', 'aria-label': 'Ajouter depuis une photo', title: 'Ajouter depuis une photo',
            onclick: () => { photo = { etape: 'choix' }; fenetre = 'photo'; afficher(); } }, '📷'),
          h('button', { type: 'submit', class: 'principal' }, 'Ajouter'))),
      suggestions,
      bandeauAVenir(aFaire),
      !donnees.liste.length ? h('p', { class: 'vide' }, 'La liste est vide. Ajoute un article ci-dessus, ou touche un article dans une circulaire.') : null,
      ordre.map(g => h('section', { class: 'groupe' },
        h('h2', { class: 'titre-groupe' }, g || 'Aucun rabais trouvé', h('span', { class: 'petit' }, ' · ' + groupes.get(g).length)),
        groupes.get(g).map(x => deplacable(ligneArticle(x.a, x.o), x.a)))),
      coches.length ? h('section', { class: 'groupe' },
        h('h2', { class: 'titre-groupe' }, '✓ Dans le panier', h('span', { class: 'petit' }, ' · ' + coches.length)),
        coches.map(x => ligneArticle(x.a, x.o)),
        h('button', { class: 'secondaire large', onclick: viderCoches }, 'Retirer les articles cochés de la liste')) : null,
      h('p', { class: 'pied' }, donnees.luLe ? 'Circulaires lues le ' + heure(donnees.luLe) : '')));
}

/**
 * Réorganiser la liste (0.19.0) : tenir un article 1 s (il se soulève, petite vibration), le glisser plus haut ou plus bas
 * dans son épicerie, puis le lâcher. Bouger le doigt avant 1 s = défilement normal. L'ordre est enregistré (action ordonner).
 */
let glisseEnCours = false, afficherApres = false;
function deplacable(ligne, a) {
  if (a.temporaire || !a.id) return ligne;
  ligne.dataset.id = a.id;
  let minuterie = null, actif = false, aGlisse = false, x0 = 0, y0 = 0, yDoigt = 0, scroll0 = 0;
  let lignes = [], centres = [], depart = 0, cible = 0, pas = 0, image = 0;
  const annuler = () => { clearTimeout(minuterie); minuterie = null; };
  const debut = (x, y) => { annuler(); x0 = x; y0 = yDoigt = y; minuterie = setTimeout(lever, 1000); };
  const lever = () => {
    minuterie = null;
    if (!ligne.isConnected || !ligne.parentElement) return;
    lignes = [...ligne.parentElement.children].filter(e => e.classList.contains('ligne-article') && e.dataset.id);
    if (lignes.length < 2) return;
    actif = true; aGlisse = true; glisseEnCours = true; afficherApres = false;
    depart = cible = lignes.indexOf(ligne);
    // Les articles n'ont pas tous la même hauteur : les autres se poussent de la hauteur de celui qu'on glisse.
    const rects = lignes.map(e => e.getBoundingClientRect());
    const ecart = Math.max(0, rects[1].top - rects[0].bottom);
    pas = rects[depart].height + ecart;
    centres = rects.map(r => r.top + r.height / 2);
    scroll0 = window.scrollY;
    ligne.classList.add('souleve');
    document.body.classList.add('glisse-liste');
    if (navigator.vibrate) navigator.vibrate(30);
    boucle();
  };
  const placer = () => {
    const dy = yDoigt - y0 + (window.scrollY - scroll0);
    ligne.style.transform = 'translateY(' + dy + 'px)';
    const centre = centres[depart] + dy;
    cible = centres.filter((c, i) => i !== depart && c < centre).length;
    lignes.forEach((e, i) => {
      if (e === ligne) return;
      const d = depart < cible && i > depart && i <= cible ? -pas : depart > cible && i < depart && i >= cible ? pas : 0;
      e.style.transform = d ? 'translateY(' + d + 'px)' : '';
    });
  };
  // Près du haut ou du bas de l'écran, la page défile toute seule.
  const boucle = () => {
    if (!actif) return;
    const v = yDoigt > innerHeight - 120 ? 9 : yDoigt < 130 ? -9 : 0;
    if (v) window.scrollBy(0, v);
    placer();
    image = requestAnimationFrame(boucle);
  };
  const fin = () => {
    annuler();
    window.removeEventListener('mousemove', sourisBouge);
    window.removeEventListener('mouseup', fin);
    if (!actif) return;
    actif = false;
    cancelAnimationFrame(image);
    for (const e of lignes) e.style.transform = '';
    ligne.classList.remove('souleve');
    document.body.classList.remove('glisse-liste');
    glisseEnCours = false;
    if (cible !== depart) {
      const ids = lignes.map(e => e.dataset.id);
      ids.splice(cible, 0, ids.splice(depart, 1)[0]);
      enregistrerOrdre(ids);
    } else if (afficherApres) afficher();
    afficherApres = false;
  };
  const sourisBouge = e => {
    if (actif) { yDoigt = e.clientY; e.preventDefault(); placer(); }
    else if (minuterie && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) annuler();
  };
  const horsCase = e => !e.target.closest('input');
  ligne.addEventListener('touchstart', e => { if (e.touches.length === 1 && horsCase(e)) debut(e.touches[0].clientX, e.touches[0].clientY); else annuler(); }, { passive: true });
  ligne.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (actif) { yDoigt = t.clientY; if (e.cancelable) e.preventDefault(); placer(); }
    else if (minuterie && Math.hypot(t.clientX - x0, t.clientY - y0) > 10) annuler();
  }, { passive: false });
  ligne.addEventListener('touchend', fin);
  ligne.addEventListener('touchcancel', fin);
  ligne.addEventListener('mousedown', e => {
    if (e.button !== 0 || !horsCase(e) || e.sourceCapabilities?.firesTouchEvents) return;
    debut(e.clientX, e.clientY);
    window.addEventListener('mousemove', sourisBouge);
    window.addEventListener('mouseup', fin);
  });
  // Après un glissement, lever le doigt n'ouvre pas la fiche de l'article.
  ligne.addEventListener('click', e => { if (aGlisse) { aGlisse = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  ligne.addEventListener('pointerdown', () => { aGlisse = false; });
  ligne.addEventListener('contextmenu', e => e.preventDefault());
  return ligne;
}

async function enregistrerOrdre(ids) {
  ids.forEach((id, i) => { const a = donnees.liste.find(x => String(x.id) === String(id)); if (a) a.ordre = i + 1; });
  afficher();
  if (!(await action('ordonner', { ids }))) charger();
}

/** Articles de la liste moins chers (ou en rabais) dans les circulaires à venir. */
function bandeauAVenir(aFaire) {
  const venir = (donnees.circulaires || []).filter(c => estAVenir(c));
  if (!venir.length) return null;
  const moinsChers = aFaire.filter(x => x.o.moinsCherVenir);
  const noms = [...new Set(venir.map(c => c.magasin))].join(', ');
  const debut = jourCourt(venir.map(c => c.debut).sort()[0]);
  // Repliable (0.17.0) : le choix reste sur ce téléphone.
  const replie = localStorage.getItem('epicerie.venirReplie') === '1';
  const basculer = () => { localStorage.setItem('epicerie.venirReplie', replie ? '0' : '1'); afficher(); };
  const titre = moinsChers.length
    ? '🔔 ' + moinsChers.length + (moinsChers.length > 1 ? ' articles moins chers' : ' article moins cher') + (replie ? ' à venir' : ' dans les circulaires à venir')
    : '📰 Nouvelles circulaires à venir';
  if (replie) return h('section', { class: 'bandeau-venir replie' },
    h('button', { class: 'titre-venir', 'aria-expanded': 'false', onclick: basculer }, h('strong', {}, titre), h('span', { class: 'chevron', 'aria-hidden': 'true' }, '▸')));
  return h('section', { class: 'bandeau-venir' },
    h('button', { class: 'titre-venir', 'aria-expanded': 'true', onclick: basculer }, h('strong', {}, titre), h('span', { class: 'chevron', 'aria-hidden': 'true' }, '▾')),
    h('p', { class: 'petit' }, noms + ' · dès ' + debut),
    moinsChers.map(({ a, o }) => h('div', { class: 'ligne-venir-cadre' },
      h('button', { class: 'ligne-venir', onclick: () => { detailId = a.id; afficher(); } },
        h('span', {}, a.nom),
        h('span', { class: 'variation baisse' }, textePrixCourt(o.moinsCherVenir) + ' · ' + o.moinsCherVenir.magasin),
        h('span', { class: 'petit' }, o.reference
          ? 'maintenant ' + textePrixCourt(o.reference) + ' chez ' + o.reference.magasin
          : 'pas en rabais cette semaine')),
      // 📰 (0.16.4) : la circulaire à venir, ouverte à l'article.
      boutonVenir(a, o.moinsCherVenir))),
    h('button', { class: 'lien', onclick: () => { onglet = 'circulaires'; quand = 'venir'; config.onglet = onglet; afficher(); } },
      'Voir les circulaires à venir →'));
}

function ligneArticle(a, o) {
  const infos = [];
  if (a.magasin) {
    if (o.coursMagasin) infos.push(h('span', { class: 'prix-ligne' }, textePrixCourt(o.coursMagasin)), ' · ' + a.magasin);
    else infos.push('Pas en rabais chez ' + a.magasin + ' cette semaine');
  } else if (o.meilleur) infos.push(h('span', { class: 'prix-ligne' }, textePrixCourt(o.meilleur)), ' · ' + o.meilleur.magasin);
  else infos.push('Aucun rabais trouvé cette semaine');
  const etiquettes = [];
  if (a.magasin && o.meilleur && (!o.coursMagasin || moinsCher(o.meilleur, o.coursMagasin)) && o.meilleur.magasin !== a.magasin)
    etiquettes.push(h('span', { class: 'etiquette orange' }, 'Moins cher chez ' + o.meilleur.magasin + ' : ' + textePrixCourt(o.meilleur)));
  if (o.moinsCherVenir)
    etiquettes.push(h('span', { class: 'variation baisse touchable', role: 'link', title: 'Voir dans la circulaire à venir',
      onclick: e => { e.stopPropagation(); if (!a.temporaire) voirDansCirculaire(o.moinsCherVenir); } },
      '↓ ' + textePrixCourt(o.moinsCherVenir) + ' chez ' + o.moinsCherVenir.magasin + ' dès ' + jourCourt(o.moinsCherVenir.circulaire.debut) + ' 📰'));
  return h('div', { class: 'ligne-article' + (a.coche ? ' coche' : '') + (a.temporaire ? ' attente' : '') },
    h('input', { type: 'checkbox', class: 'case', checked: a.coche, 'aria-label': 'Acheté : ' + a.nom, onchange: e => cocher(a, e.target.checked) }),
    h('button', { class: 'contenu-article', onclick: () => { if (!a.temporaire) { detailId = a.id; afficher(); } } },
      h('span', { class: 'nom-article' }, a.nom, a.quantite ? h('span', { class: 'quantite' }, ' · ' + a.quantite) : null),
      h('span', { class: 'carte-info' }, ...infos),
      etiquettes.length ? h('span', { class: 'etiquettes' }, etiquettes) : null,
      a.ajoutePar && a.ajoutePar !== config.moi ? h('span', { class: 'petit' }, 'ajouté par ' + a.ajoutePar) : null),
    imageSure(a.image) ? h('img', { class: 'vignette', src: a.image, alt: '', loading: 'lazy' }) : null,
    boutonCirculaire(a, o));
}

/** Rabais à montrer pour un article de la liste : le produit choisi dans une circulaire, sinon celui affiché sous le nom. */
function offreAVoir(a, o) {
  const exact = a.itemId ? rabais.find(r => r.itemId === a.itemId) : null;
  return exact || (a.magasin ? o.coursMagasin : o.meilleur) || null;
}

/** Bouton 📰 : ouvre la circulaire à la page de l'article (rien si aucun rabais). */
function boutonCirculaire(a, o) {
  const r = !a.temporaire && (offreAVoir(a, o) || o.moinsCherVenir); // 0.16.4 : sinon la circulaire à venir
  if (!r) return null;
  return h('button', { class: 'bouton-circulaire', 'aria-label': 'Voir ' + a.nom + ' dans la circulaire ' + r.magasin,
    title: 'Voir dans la circulaire', onclick: () => voirDansCirculaire(r) }, '📰');
}

/** 📰 de l'encadré « à venir » (0.16.4). */
function boutonVenir(a, r) {
  if (!r || a.temporaire) return null;
  return h('button', { class: 'bouton-circulaire', 'aria-label': 'Voir ' + a.nom + ' dans la circulaire à venir ' + r.magasin,
    title: 'Voir dans la circulaire à venir', onclick: () => voirDansCirculaire(r) }, '📰');
}

/** Ouvre la circulaire de ce rabais sur sa page et fait clignoter l'article (si Flipp donne son emplacement). */
function voirDansCirculaire(r) {
  const c = circulairesParId().get(r.flyerId);
  if (!c) { toast('Cette circulaire n\'est plus disponible.'); return; }
  detailId = null; fenetre = null; photo = null; retourCirculaire = null;
  flyerOuvert = c.flyerId; seulementChangements = false; nbCartes = 40; zoomPages = 1; gauchePages = 0;
  vueFlyer = (c.pages || []).length ? 'pages' : 'articles';
  cible = { itemId: r.itemId, fin: Date.now() + 3500 };
  window.scrollTo(0, 0);
  afficher();
  const montrer = () => {
    if (flyerOuvert !== c.flyerId) return;
    const zone = [...racine.querySelectorAll('.zone-article')].find(z => z._rabais && z._rabais.itemId === r.itemId);
    const page = [...racine.querySelectorAll('.page-cadre')].find(p => p._page && String(p._page.p.page) === String(r.page));
    const vise = zone || page;
    if (!vise) return;
    const b = vise.getBoundingClientRect();
    if (b.bottom < 60 || b.top > innerHeight - 40) vise.scrollIntoView({ block: zone ? 'center' : 'start' });
  };
  // Encore une fois un peu plus tard : un retour en arrière juste avant (← puis 📰 vite) remet le défilement en haut.
  requestAnimationFrame(montrer);
  setTimeout(montrer, 300);
  setTimeout(() => { cible = null; racine.querySelectorAll('.zone-article.cible').forEach(z => z.classList.remove('cible')); }, 3600);
}

/** Une ligne « article de circulaire » : image, nom, épicerie, prix ; toucher l'ajoute à la liste. */
/** Article d'une circulaire trouvé (recherche, suggestions, fiche) : toucher = ajouter ; 📰 = le voir dans la circulaire (0.18.0). */
function ligneRabais(r, options = {}) {
  const dejaLa = donnees.liste.some(a => a.itemId === r.itemId && !a.coche);
  return h('div', { class: 'ligne-rabais-cadre' + (dejaLa ? ' deja' : '') }, boutonRabais(r, options),
    h('button', { class: 'bouton-circulaire', 'aria-label': 'Voir ' + r.titre + ' dans la circulaire ' + r.magasin,
      title: 'Voir dans la circulaire', onclick: () => voirDansCirculaire(r) }, '📰'));
}

function boutonRabais(r, { meilleur = false, apres = null } = {}) {
  const dejaLa = donnees.liste.some(a => a.itemId === r.itemId && !a.coche);
  return h('button', { class: 'ligne-rabais' + (dejaLa ? ' deja' : ''), onclick: () => { ajouterRabais(r); if (apres) apres(); } },
    imageSure(r.image) ? h('img', { src: r.image, alt: '', loading: 'lazy' }) : h('span', { class: 'sans-image' }, '🛒'),
    h('span', { class: 'ligne-rabais-texte' },
      h('span', { class: 'nom-article' }, r.titre),
      r.detail ? h('span', { class: 'petit' }, r.detail) : null,
      h('span', { class: 'petit' }, r.magasin + (r.aVenir ? ' · dès ' + jourCourt(r.circulaire.debut) : ''))),
    h('span', { class: 'ligne-rabais-prix' },
      h('strong', {}, textePrix(r).principal),
      textePrix(r).sous ? h('span', { class: 'petit' }, textePrix(r).sous) : null,
      meilleur ? h('span', { class: 'variation baisse' }, 'Meilleur prix') : null,
      dejaLa ? h('span', { class: 'petit' }, '✓ dans la liste') : null));
}

function ecranArticle() {
  const a = articleOuvert();
  const o = offres(a);
  const fermer = () => { detailId = null; afficher(); };
  const nom = h('input', { type: 'text', value: a.nom, maxlength: 200, 'aria-label': 'Nom' });
  const recherche = h('input', { type: 'text', value: a.recherche, placeholder: a.nom, maxlength: 100, 'aria-label': 'Mots cherchés' });
  const quantite = h('input', { type: 'text', value: a.quantite || '', placeholder: 'ex. 2 lb', maxlength: 80, 'aria-label': 'Quantité' });
  const magasin = h('select', { 'aria-label': 'Épicerie' },
    h('option', { value: '' }, 'N\'importe quelle épicerie'),
    [...new Set([...magasinsActifs(), a.magasin].filter(Boolean))].map(m => h('option', { value: m }, m)));
  magasin.value = a.magasin;
  const liste = (titre, l, vide) => h('section', {},
    h('h3', {}, titre),
    l.length ? l.slice(0, 8).map((r, i) => ligneRabais(r, { meilleur: i === 0 && meilleurComparable(l) })) : h('p', { class: 'petit' }, vide));
  return h('div', { class: 'fond', onclick: e => { if (e.target === e.currentTarget) fermer(); } },
    h('section', { class: 'feuille', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'feuille-entete' },
        h('h2', {}, a.nom),
        h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      h('p', { class: 'petit' }, 'Ajouté par ' + (a.ajoutePar || '?') + ' le ' + jourCourt(a.ajouteLe)),
      offreAVoir(a, o) ? h('button', { class: 'secondaire large', onclick: () => voirDansCirculaire(offreAVoir(a, o)) },
        '📰 Voir dans la circulaire (' + offreAVoir(a, o).magasin + ')') : null,
      o.moinsCherVenir && o.moinsCherVenir !== offreAVoir(a, o) ? h('button', { class: 'secondaire large', onclick: () => voirDansCirculaire(o.moinsCherVenir) },
        '📰 Voir dans la circulaire à venir (' + o.moinsCherVenir.magasin + ', dès ' + jourCourt(o.moinsCherVenir.circulaire.debut) + ')') : null,
      h('label', { class: 'etiquette-champ' }, 'Nom', nom),
      h('label', { class: 'etiquette-champ' }, 'Quantité', quantite),
      h('label', { class: 'etiquette-champ' }, 'Mots cherchés dans les circulaires', recherche),
      h('p', { class: 'petit' }, 'Ex. « beurre » ou « lait 2% ». Vide = le nom de l\'article.'),
      h('label', { class: 'etiquette-champ' }, 'Épicerie', magasin),
      h('button', { class: 'principal large', onclick: async () => {
        const rep = await action('modifier', { id: a.id, nom: nom.value, quantite: quantite.value, recherche: recherche.value, magasin: magasin.value }, rep => {
          Object.assign(a, rep.article);
        });
        if (rep) { detailId = null; afficher(); }
      } }, 'Enregistrer'),
      liste('Cette semaine', o.cours, 'Aucun rabais trouvé dans les circulaires en cours.'),
      (donnees.circulaires || []).some(c => estAVenir(c)) ? liste('Circulaires à venir', o.venir, 'Rien de trouvé dans les circulaires à venir.') : null,
      h('div', { class: 'actions' },
        h('button', { class: 'danger', onclick: () => supprimer(a) }, 'Retirer de la liste'),
        h('button', { class: 'secondaire', onclick: fermer }, 'Fermer'))));
}

// ------------------------------------------------------------------ Circulaires

function ecranCirculaires() {
  const circ = (donnees.circulaires || []).filter(c => !estTerminee(c));
  const enCours = circ.filter(c => !estAVenir(c)), aVenir = circ.filter(c => estAVenir(c));
  const resultats = h('div', { class: 'resultats' });
  const majResultats = () => {
    resultats.replaceChildren();
    if (!mots(texteRecherche).length) { resultats.append(listeCirculaires(quand === 'venir' ? aVenir : enCours)); return; }
    const trouves = chercher(texteRecherche, { aVenir: quand === 'venir' });
    if (!trouves.length) { resultats.append(h('p', { class: 'vide' }, 'Rien trouvé pour « ' + texteRecherche + ' ».')); return; }
    resultats.append(h('p', { class: 'petit' }, trouves.length + ' résultat' + (trouves.length > 1 ? 's' : '') + ', du moins cher au plus cher. Touche un article pour l\'ajouter à la liste.'),
      ...trouves.slice(0, 80).map((r, i) => ligneRabais(r, { meilleur: i === 0 && meilleurComparable(trouves) })));
  };
  majResultats();
  const segment = (cle, texte) => h('button', { class: 'puce' + (quand === cle ? ' active' : ''), onclick: () => { quand = cle; afficher(); } }, texte);
  return h('div', {},
    entete('Circulaires'),
    h('main', { class: 'principal-contenu' },
      bandeauOccupe(),
      h('input', { id: 'champ-recherche', type: 'search', value: texteRecherche, placeholder: 'Chercher dans les circulaires (ex. café)',
        autocomplete: 'off', 'aria-label': 'Chercher dans les circulaires', oninput: e => { texteRecherche = e.target.value; majResultats(); } }),
      h('div', { class: 'puces' }, segment('cours', 'En cours'), segment('venir', 'À venir')),
      donnees.erreurLecture ? h('p', { class: 'alerte douce' }, 'Dernière lecture des circulaires en erreur : ' + donnees.erreurLecture) : null,
      resultats));
}

function listeCirculaires(liste) {
  if (!liste.length) {
    return h('p', { class: 'vide' }, quand === 'venir'
      ? 'Aucune circulaire à venir pour l\'instant. Elles arrivent habituellement quelques jours avant le jeudi.'
      : (magasinsActifs().length ? 'Aucune circulaire en cours (touche ↻ ou attends la prochaine lecture).' : 'Aucune épicerie active : choisis-en dans Réglages.'));
  }
  const logos = new Map((donnees.magasins || []).map(m => [m.nom, m.logo]));
  return h('div', {}, [...liste].sort((a, b) => a.magasin.localeCompare(b.magasin, 'fr') || b.nbArticles - a.nbArticles).map(c =>
    h('button', { class: 'carte carte-circulaire', onclick: () => { flyerOuvert = c.flyerId; vueFlyer = 'pages'; nbCartes = 40; zoomPages = 1; gauchePages = 0; window.scrollTo(0, 0); afficher(); } },
      imageSure(logos.get(c.magasin)) ? h('img', { class: 'logo-magasin', src: logos.get(c.magasin), alt: '' }) : h('span', { class: 'logo-magasin' }),
      h('span', { class: 'carte-texte' },
        h('span', { class: 'nom-article' }, c.magasin),
        titreCirculaire(c) ? h('span', { class: 'petit' }, titreCirculaire(c)) : null,
        h('span', { class: 'petit' }, (estAVenir(c) ? 'À venir · ' : '') + dates(c) + ' · ' + c.nbArticles + ' articles')),
      h('span', { class: 'fleche' }, '›'))));
}

/** 🛒 dans la barre du haut d'une circulaire : va à la liste ; ← (ou Retour) revient à la même page, au même endroit. */
function boutonVersListe(c) {
  const n = donnees.liste.filter(a => !a.coche).length;
  return h('button', { class: 'icone vers-liste', 'aria-label': 'Aller à la liste d\'épicerie' + (n ? ' (' + n + ' à acheter)' : ''), title: 'Liste d\'épicerie',
    onclick: () => {
      const pz = racine.querySelector('.pages-zoom');
      retourCirculaire = { flyerId: c.flyerId, magasin: c.magasin, vue: vueFlyer, zoom: zoomPages, gauche: pz ? pz.scrollLeft : gauchePages, y: window.scrollY, onglet,
        changements: seulementChangements, nbCartes };
      flyerOuvert = null; onglet = 'liste';
      window.scrollTo(0, 0);
      afficher();
    } }, '🛒', n ? h('span', { class: 'pastille' }, String(n)) : null);
}

function revenirCirculaire() {
  const rc = retourCirculaire;
  retourCirculaire = null;
  if (!rc || !circulairesParId().get(rc.flyerId)) { afficher(); return; }
  flyerOuvert = rc.flyerId; vueFlyer = rc.vue; zoomPages = rc.zoom; gauchePages = rc.gauche; onglet = rc.onglet;
  seulementChangements = rc.changements; nbCartes = Math.max(40, rc.nbCartes || 40);
  afficher();
  // Les images des pages se chargent : on revient au même endroit dès que la page est assez haute.
  let essais = 0;
  const placer = () => {
    if (flyerOuvert !== rc.flyerId) return;
    window.scrollTo(0, rc.y);
    const pz = racine.querySelector('.pages-zoom');
    if (pz) pz.scrollLeft = rc.gauche;
    if (Math.abs(window.scrollY - rc.y) > 4 && ++essais < 20) setTimeout(placer, 150);
  };
  requestAnimationFrame(placer);
}

function ecranCirculaire() {
  const c = circulairesParId().get(flyerOuvert);
  const retour = () => { flyerOuvert = null; seulementChangements = false; afficher(); };
  if (!c) { flyerOuvert = null; return h('div', {}, entete('Circulaire', retour), h('p', { class: 'vide' }, 'Cette circulaire n\'est plus disponible.')); }
  const tousArticles = rabais.filter(r => r.flyerId === c.flyerId);
  let articles = tousArticles;
  // Circulaire à venir : comparer à la circulaire en cours de la même épicerie (même nom = même produit).
  const changement = new Map();
  if (estAVenir(c)) {
    const avant = new Map();
    for (const r of rabais) if (!r.aVenir && r.magasin === c.magasin) {
      const k = normaliser(r.nom);
      const ex = avant.get(k);
      if (!ex || (r.valeur && (!ex.valeur || moinsCher(r, ex)))) avant.set(k, r);
    }
    for (const r of articles) {
      const k = normaliser(r.nom);
      if (!avant.has(k)) changement.set(r.itemId, { texte: 'Nouveau', classe: 'etiquette orange' });
      else if (moinsCher(r, avant.get(k))) changement.set(r.itemId, { texte: '↓ était ' + textePrixCourt(avant.get(k)), classe: 'variation baisse' });
    }
    if (seulementChangements) articles = articles.filter(r => changement.has(r.itemId));
  }
  const pages = c.pages || [];
  return h('div', {},
    entete(c.magasin, retour, { extra: boutonVersListe(c) }),
    h('main', { class: 'principal-contenu' },
      h('p', { class: 'sous-titre' }, (titreCirculaire(c) ? titreCirculaire(c) + ' · ' : '') + (estAVenir(c) ? 'À venir · ' : '') + dates(c)),
      h('div', { class: 'puces' },
        pages.length ? h('button', { class: 'puce' + (vueFlyer === 'pages' ? ' active' : ''), onclick: () => { vueFlyer = 'pages'; afficher(); } }, 'Pages (' + pages.length + ')') : null,
        h('button', { class: 'puce' + (vueFlyer === 'articles' || !pages.length ? ' active' : ''), onclick: () => { vueFlyer = 'articles'; afficher(); } }, 'Articles'),
        estAVenir(c) && (vueFlyer === 'articles' || !pages.length) ? h('button', { class: 'puce' + (seulementChangements ? ' active' : ''),
          onclick: () => { seulementChangements = !seulementChangements; afficher(); } }, 'Nouveaux et baisses (' + changement.size + ')') : null),
      vueFlyer === 'pages' && pages.length
        ? h('div', {}, h('p', { class: 'petit' }, 'Touche un article pour l\'ajouter. Écarte deux doigts pour agrandir.'),
            pagesZoomables(c, pages, tousArticles))
        : articles.length ? grilleArticles(articles, changement)
          : h('p', { class: 'vide' }, seulementChangements ? 'Rien de nouveau ni de moins cher.' : 'Aucun article lu dans cette circulaire.')));
}

/**
 * Pages agrandies sur place : deux doigts sur la liste des pages font grandir toute la colonne sous les doigts
 * (1× à 5×), sans changer d'écran. Pendant le geste on étire l'image (transform, fluide) ; en levant les doigts la
 * colonne prend sa vraie largeur (zoomPages × 100 %) et on défile normalement : haut-bas avec la page, gauche-droite
 * dans le cadre .pages-zoom. Une image plus fine est posée sur chaque page dès 1,4×. Ctrl + molette sur le PC.
 */
function pagesZoomables(c, pages, articles) {
  const colonne = h('div', { class: 'pages', style: 'width:' + (zoomPages * 100) + '%' }, pages.map(p => {
    const cadre = h('div', { class: 'page-cadre' }, pageEnTuiles(c, p, articles));
    cadre._page = { c, p };
    return cadre;
  }));
  const cadreZoom = h('div', { class: 'pages-zoom', onscroll: () => { gauchePages = cadreZoom.scrollLeft; } }, colonne);
  ajouterImagesFines(colonne);

  // Fixe l'agrandissement s : le point (lx, ly) de la colonne (mesuré à l'agrandissement actuel) va sous (mx, my).
  const fixer = (s, lx, ly, mx, my) => {
    s = s < 1.05 ? 1 : Math.min(5, s);
    const k = s / zoomPages;
    zoomPages = s;
    colonne.style.transform = '';
    colonne.style.width = (s * 100) + '%';
    const r = colonne.getBoundingClientRect();
    cadreZoom.scrollLeft += r.left + lx * k - mx;
    window.scrollBy(0, r.top + ly * k - my);
    gauchePages = cadreZoom.scrollLeft;
    ajouterImagesFines(colonne);
  };
  const ecart = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const milieu = t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  let geste = null;
  cadreZoom.addEventListener('touchstart', e => {
    if (e.touches.length !== 2) return;
    const m = milieu(e.touches), r = colonne.getBoundingClientRect();
    geste = { d0: ecart(e.touches) || 1, m0: m, m, lx: m.x - r.left, ly: m.y - r.top, s: zoomPages };
    colonne.style.transformOrigin = geste.lx + 'px ' + geste.ly + 'px';
  }, { passive: true });
  cadreZoom.addEventListener('touchmove', e => {
    if (!geste || e.touches.length < 2) return;
    if (e.cancelable) e.preventDefault();
    geste.m = milieu(e.touches);
    geste.s = Math.max(1, Math.min(5, zoomPages * ecart(e.touches) / geste.d0));
    colonne.style.transform = 'translate(' + (geste.m.x - geste.m0.x) + 'px,' + (geste.m.y - geste.m0.y) + 'px) scale(' + (geste.s / zoomPages) + ')';
  }, { passive: false });
  const lever = e => {
    if (!geste || e.touches.length >= 2) return;
    const g = geste; geste = null;
    fixer(g.s, g.lx, g.ly, g.m.x, g.m.y);
  };
  cadreZoom.addEventListener('touchend', lever);
  cadreZoom.addEventListener('touchcancel', lever);
  cadreZoom.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const r = colonne.getBoundingClientRect();
    fixer(zoomPages * (e.deltaY < 0 ? 1.25 : 1 / 1.25), e.clientX - r.left, e.clientY - r.top, e.clientX, e.clientY);
  }, { passive: false });
  return cadreZoom;
}

// Image plus fine par-dessus chaque page quand c'est agrandi (les tuiles ne se chargent qu'en arrivant à l'écran).
function ajouterImagesFines(colonne) {
  for (const cadre of colonne.querySelectorAll('.page-cadre')) {
    const ancienne = cadre.querySelector('.page-fine');
    const fine = zoomPages >= 1.4 && cadre._page ? pageEnTuiles(cadre._page.c, cadre._page.p, [], { qualite: zoomPages, prefixe: 'fin|' }) : null;
    if (fine === ancienne) continue;
    if (ancienne) ancienne.remove();
    if (fine) { fine.classList.add('page-fine'); cadre.append(fine); }
  }
}

/**
 * Une page de circulaire, refaite avec les tuiles d'image de Flipp (256 px) :
 * https://f.wishabi.net/<chemin><niveau>_<colonne>_<rangée>.jpg, niveau = index dans « resolutions »
 * (à ce niveau, l'image fait la grande image ÷ resolutions[niveau]). Les rangées se comptent à partir
 * du BAS de la grande image (rangée 0 = en bas). On prend le niveau le plus petit qui reste net à l'écran.
 */
// Pages déjà dessinées : on réutilise les mêmes images d'un affichage à l'autre (sinon le téléphone redessine
// des centaines de tuiles à chaque toucher). Seules les zones touchables sont refaites.
const pagesDessinees = new Map();

/**
 * qualite : 1 = taille de l'écran ; 2 = deux fois plus fin (page agrandie). Renvoie null si la qualité demandée
 * n'existe pas (circulaire déjà à sa meilleure image). prefixe : copie séparée (page agrandie).
 */
function pageEnTuiles(c, p, articles = [], { qualite = 1, prefixe = '' } = {}) {
  const res = c.resolutions || [];
  if (!/^flyers\/[\w-]+\/$/.test(c.chemin || '') || !res.length || !c.hauteur) return null;
  const largeur = p.d - p.g, hauteur = p.h - p.b;
  const niveauPour = q => {
    const voulu = Math.min(window.innerWidth * (window.devicePixelRatio || 1), 1100) * q;
    for (let i = 0; i < res.length; i++) if (largeur / res[i] >= voulu) return i;
    return res.length - 1; // la plus grande image (les niveaux vont de la plus petite à la plus grande)
  };
  const niveau = niveauPour(qualite);
  if (qualite > 1 && niveau === niveauPour(1)) return null;
  const r = res[niveau];
  // Page en pixels du niveau : x de gauche à droite, y mesuré depuis le bas de la grande image.
  const x0 = p.g / r, x1 = p.d / r, bas = (p.b + c.hauteur) / r, haut = (p.h + c.hauteur) / r;
  const kx = 100 / (x1 - x0), ky = 100 / (haut - bas);
  const cle = prefixe + c.chemin + '|' + p.page + '|' + niveau;
  let page = pagesDessinees.get(cle);
  if (!page) {
  const tuiles = [];
  for (let col = Math.floor(x0 / 256); col * 256 < x1; col++) {
    for (let rang = Math.floor(bas / 256); rang * 256 < haut; rang++) {
      // Le haut de la tuile est à (rang + 1) × 256 depuis le bas ; à l'écran on compte depuis le haut de la page.
      tuiles.push(h('img', { src: 'https://f.wishabi.net/' + c.chemin + niveau + '_' + col + '_' + rang + '.jpg', alt: '', loading: 'lazy',
        style: `left:${(col * 256 - x0) * kx}%;top:${(haut - (rang + 1) * 256) * ky}%;width:${256 * kx}%;height:${256 * ky}%` }));
    }
  }
  page = h('div', { class: 'page-circulaire', 'aria-label': 'Page ' + p.page, style: `aspect-ratio:${largeur}/${hauteur}` }, tuiles);
  if (pagesDessinees.size > 120) pagesDessinees.clear();
  pagesDessinees.set(cle, page);
  }
  // Zones touchables : une par article de la page (rectangles en coordonnées de la grande image, comme la page).
  const zones = [];
  for (const r of articles) for (const [g, d, zh, zb] of r.zones || []) {
    const gauche = Math.max(g, p.g), droite = Math.min(d, p.d), haut2 = Math.min(zh, p.h), bas2 = Math.max(zb, p.b);
    if (droite - gauche < 5 || haut2 - bas2 < 5) continue; // pas sur cette page
    const dejaLa = estDansListe(r);
    const vise = cible && cible.itemId === r.itemId && Date.now() < cible.fin;
    const zone = h('button', { class: 'zone-article' + (dejaLa ? ' deja' : '') + (vise ? ' cible' : ''), 'aria-label': r.titre + (r.prix ? ', ' + textePrixCourt(r) : ''),
      title: r.titre, onclick: () => ajouterRabais(r),
      style: `left:${(gauche - p.g) / largeur * 100}%;top:${(p.h - haut2) / hauteur * 100}%;width:${(droite - gauche) / largeur * 100}%;height:${(haut2 - bas2) / hauteur * 100}%` });
    zone._rabais = r;
    zones.push(zone);
  }
  page.querySelectorAll('.zone-article').forEach(z => z.remove());
  page.append(...zones);
  return page;
}

// Cartes déjà dessinées (onglet Articles) : réutilisées, seul « déjà dans la liste » est remis à jour.
const cartesDessinees = new Map();
function carteMemo(r, changement) {
  const cle = r.flyerId + '|' + r.itemId + '|' + (changement ? changement.texte : '');
  let carte = cartesDessinees.get(cle);
  if (!carte) {
    carte = carteRabais(r, changement);
    if (cartesDessinees.size > 3000) cartesDessinees.clear();
    cartesDessinees.set(cle, carte);
  }
  carte.classList.toggle('deja', estDansListe(r));
  return carte;
}

/** Grille de l'onglet Articles : 40 cartes, puis d'autres à mesure qu'on descend. */
function grilleArticles(articles, changement) {
  const grille = h('div', { class: 'grille' }, articles.slice(0, nbCartes).map(r => carteMemo(r, changement.get(r.itemId))));
  if (articles.length <= nbCartes) return grille;
  const suite = h('div', { class: 'suite-cartes', 'aria-hidden': 'true' });
  const obs = new IntersectionObserver(entrees => {
    if (!entrees.some(e => e.isIntersecting)) return;
    const debut = nbCartes;
    nbCartes += 60;
    suite.before(...articles.slice(debut, nbCartes).map(r => carteMemo(r, changement.get(r.itemId))));
    if (nbCartes >= articles.length) { obs.disconnect(); suite.remove(); }
  }, { rootMargin: '800px' });
  obs.observe(suite);
  return h('div', {}, grille, suite);
}

function carteRabais(r, changement) {
  const dejaLa = estDansListe(r);
  return h('button', { class: 'carte-rabais' + (dejaLa ? ' deja' : ''), onclick: () => ajouterRabais(r) },
    imageSure(r.image) ? h('img', { src: r.image, alt: '', loading: 'lazy' }) : h('span', { class: 'sans-image' }, '🛒'),
    h('span', { class: 'carte-rabais-prix' }, r.prix ? textePrix(r).principal : 'Voir page ' + r.page),
    r.prix && textePrix(r).sous ? h('span', { class: 'petit' }, textePrix(r).sous) : null,
    h('span', { class: 'carte-rabais-nom' }, r.titre),
    changement ? h('span', { class: changement.classe }, changement.texte) : null,
    h('span', { class: 'coche-liste' }, '✓ dans la liste'));
}

// ------------------------------------------------------------------ Réglages

function ecranReglages() {
  const cleIA = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Clé Gemini', 'aria-label': 'Clé Gemini', spellcheck: 'false' });
  const fermer = () => { fenetre = null; motCleEdite = null; nouveauFoyer = false; afficher(); };
  const principal = estPrincipal();
  const code = h('input', { type: 'text', value: donnees.codePostal ? donnees.codePostal.replace(/^(...)(...)$/, '$1 $2') : '',
    maxlength: 7, autocomplete: 'postal-code', 'aria-label': 'Code postal', style: 'text-transform:uppercase' });
  const tous = [...(donnees.magasins || [])].sort((a, b) => (b.actif - a.actif) || a.nom.localeCompare(b.nom, 'fr'));
  return h('div', { class: 'fond', onclick: e => { if (e.target === e.currentTarget) fermer(); } },
    h('section', { class: 'feuille', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'feuille-entete' },
        h('h2', {}, 'Réglages'),
        h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      bandeauOccupe(),
      h('div', { class: 'ligne-reglage' },
        h('div', {}, h('strong', {}, 'Prénom'), h('div', { class: 'petit' }, config.moi + (!principal && donnees.foyer.nom ? ' · foyer ' + donnees.foyer.nom : ''))),
        h('button', { class: 'secondaire', onclick: () => { config.moi = null; fenetre = null; afficher(); } }, 'Changer')),
      h('div', { class: 'ligne-reglage empile' },
        h('div', {}, h('strong', {}, 'Couleur des articles choisis'),
          h('div', { class: 'petit' }, 'Contour des articles déjà dans la liste, sur les pages des circulaires (ce téléphone seulement).')),
        h('div', { class: 'choix-couleurs' }, COULEURS.map(([nom, val]) => h('button', {
          class: 'choix-couleur' + (couleurChoisie() === val ? ' active' : ''), style: `--c:${val}`, 'aria-label': nom, 'aria-pressed': String(couleurChoisie() === val),
          onclick: () => { ecrireCouleur(val); afficher(); } }, h('span', {}), nom)))),
      h('div', { class: 'ligne-reglage empile' },
        h('div', {}, h('strong', {}, 'Code postal'), h('div', { class: 'petit' }, 'Pour trouver les circulaires de ta région (commun à ton foyer).')),
        h('form', { class: 'ajout-boutons', onsubmit: e => { e.preventDefault(); changerCodePostal(code.value); } },
          code, h('button', { type: 'submit', class: 'principal', disabled: !!occupe }, 'Enregistrer'))),
      principal ? h('div', { class: 'ligne-reglage empile' },
        h('div', {}, h('strong', {}, '✨ Lecture des recettes par l\'IA'),
          h('div', { class: 'petit' }, donnees.ia
            ? 'Active : les photos de recettes sont lues par Google Gemini Flash (clé gratuite, commune à la famille). Si l\'IA ne répond pas, le téléphone lit la photo lui-même.'
            : 'Colle ici ta clé Gemini gratuite, créée sur aistudio.google.com (« Get API key »). Elle est gardée dans ton script Google, jamais sur ce téléphone.')),
        donnees.ia
          ? h('button', { class: 'secondaire', disabled: !!occupe, onclick: () => changerCleIA('') }, 'Enlever la clé')
          : h('form', { class: 'ajout-boutons', onsubmit: e => { e.preventDefault(); changerCleIA(cleIA.value); } },
            cleIA, h('button', { type: 'submit', class: 'principal', disabled: !!occupe }, 'Enregistrer'))) : null,
      reglageMotsCles(),
      h('div', { class: 'ligne-reglage empile' },
        h('div', {}, h('strong', {}, 'Épiceries'), h('div', { class: 'petit' }, 'Cochées = leurs circulaires sont lues et comparées. Les autres épiceries trouvées dans ta région sont ajoutées ici automatiquement, décochées.')),
        tous.length ? h('div', { class: 'liste-magasins' }, tous.map(m => h('label', { class: 'ligne-magasin' },
          h('input', { type: 'checkbox', checked: m.actif, disabled: !!occupe, onchange: e => changerMagasin(m, e.target.checked) }),
          imageSure(m.logo) ? h('img', { src: m.logo, alt: '', loading: 'lazy' }) : h('span', { class: 'logo-vide' }),
          h('span', {}, m.nom))))
          : h('p', { class: 'petit' }, 'Aucune épicerie trouvée pour l\'instant.')),
      h('div', { class: 'ligne-reglage' },
        h('div', {}, h('strong', {}, 'Circulaires'),
          h('div', { class: 'petit' }, donnees.luLe ? 'Lues le ' + heure(donnees.luLe) + ' (automatiquement toutes les 4 heures)' : 'Pas encore lues')),
        h('button', { class: 'secondaire', disabled: !!occupe, onclick: actualiser }, 'Relire')),
      donnees.erreurLecture ? h('p', { class: 'alerte douce' }, donnees.erreurLecture) : null,
      h('div', { class: 'ligne-reglage empile' },
        h('div', {}, h('strong', {}, 'Inviter quelqu\'un'), h('div', { class: 'petit' }, 'Même liste d\'épicerie, partagée.')),
        h('div', { class: 'deux-boutons' },
          h('button', { class: 'principal', onclick: () => inviter() }, 'Partager le lien'),
          h('button', { class: 'secondaire', onclick: () => { qrFoyer = null; fenetre = 'qr'; afficher(); } }, 'Code QR'))),
      principal ? reglageFoyers() : null,
      apkNouveau ? h('div', { class: 'ligne-reglage' },
        h('div', {}, h('strong', {}, '⬆️ Nouvelle version de l\'app'), h('div', { class: 'petit' }, 'Version ' + apkNouveau.version + ' (installée : ' + apkInstalle + ').')),
        h('a', { class: 'principal', href: LIEN_APK }, 'Installer')) : null,
      estAndroidNavigateur() ? h('div', { class: 'ligne-reglage' },
        h('div', {}, h('strong', {}, 'App Android'), h('div', { class: 'petit' }, 'Télécharge l\'app Ma Popote (APK).')),
        h('a', { class: 'secondaire', href: LIEN_APK }, 'Télécharger')) : null,
      installation && !estAndroidNavigateur() ? h('div', { class: 'ligne-reglage' },
        h('div', {}, h('strong', {}, 'Installer l\'app'), h('div', { class: 'petit' }, 'Icône sur l\'écran d\'accueil.')),
        h('button', { class: 'secondaire', onclick: installer }, 'Installer')) : null,
      h('div', { class: 'ligne-reglage' },
        h('div', {}, h('strong', {}, 'Ce téléphone'), h('div', { class: 'petit' }, 'Retire l\'accès à la liste sur cet appareil.')),
        h('button', { class: 'danger', onclick: () => {
          if (!confirm('Déconnecter ce téléphone ? Il faudra le lien d\'invitation pour revenir.')) return;
          config.oublier(); location.reload();
        } }, 'Déconnecter')),
      h('p', { class: 'pied' }, NOM_APP),
      h('p', { class: 'pied' }, VERSION_APP + (apkInstalle ? ' · Android ' + apkInstalle : '') + ' · circulaires : Flipp')));
}

/** Réglages → 🏷️ Mots clés des recettes (0.17.0) : ajouter, modifier, supprimer ; partagés (feuille Google). */
function reglageMotsCles() {
  const liste = motsClesRecettes();
  const ligne = (mc, i) => motCleEdite === i ? formulaireMotCle(mc, i) : h('div', { class: 'ligne-mot-cle' },
    h('button', { class: 'texte-mot-cle', 'aria-label': 'Modifier ' + mc.nom, onclick: () => { motCleEdite = i; afficher(); } },
      h('strong', {}, (mc.emoji ? mc.emoji + ' ' : '') + mc.nom),
      (mc.mots || []).length ? h('span', { class: 'petit' }, mc.mots.join(', ')) : null),
    h('button', { class: 'icone', 'aria-label': 'Supprimer ' + mc.nom, disabled: !!occupe,
      onclick: () => enregistrerMotsCles(liste.filter((_, k) => k !== i)) }, '🗑️'));
  return h('div', { class: 'ligne-reglage empile' },
    h('div', {}, h('strong', {}, '🏷️ Mots clés des recettes'),
      h('div', { class: 'petit' }, 'Boutons sous la recherche des recettes (communs à la famille). « Autres mots » sont trouvés aussi, ex. saumon, morue pour Poisson. Touche un mot clé pour le modifier.')),
    h('div', { class: 'liste-mots-cles' }, liste.map(ligne)),
    motCleEdite === 'nouveau' ? formulaireMotCle({ nom: '', emoji: '', mots: [] }, 'nouveau')
      : h('button', { class: 'secondaire', disabled: !!occupe, onclick: () => { motCleEdite = 'nouveau'; afficher(); } }, '＋ Ajouter un mot clé'));
}

function formulaireMotCle(mc, i) {
  const emoji = h('input', { type: 'text', value: mc.emoji || '', placeholder: '🍝', maxlength: 8, class: 'champ-emoji', 'aria-label': 'Emoji (facultatif)' });
  const nom = h('input', { type: 'text', value: mc.nom || '', placeholder: 'Nom (ex. Pâtes)', maxlength: 40, 'aria-label': 'Nom du mot clé' });
  const autres = h('input', { type: 'text', value: (mc.mots || []).join(', '), placeholder: 'Autres mots (ex. spaghetti, penne)', 'aria-label': 'Autres mots à chercher (facultatif)' });
  return h('form', { class: 'form-mot-cle', onsubmit: async e => {
    e.preventDefault();
    const n = nom.value.trim();
    if (!n) { toast('Écris le nom du mot clé.'); return; }
    const liste = [...motsClesRecettes()];
    if (liste.some((x, k) => k !== i && normaliser(x.nom) === normaliser(n))) { toast('Ce mot clé existe déjà.'); return; }
    const nouveau = { nom: n, emoji: emoji.value.trim(), mots: autres.value.split(/[,;\n]+/).map(x => x.trim()).filter(Boolean) };
    if (i === 'nouveau') liste.push(nouveau); else liste[i] = nouveau;
    if (await enregistrerMotsCles(liste)) { motCleEdite = null; afficher(); }
  } },
    h('div', { class: 'deux-champs' }, emoji, nom), autres,
    h('div', { class: 'deux-boutons' },
      h('button', { type: 'submit', class: 'principal', disabled: !!occupe }, 'Enregistrer'),
      h('button', { type: 'button', class: 'secondaire', onclick: () => { motCleEdite = null; afficher(); } }, 'Annuler')));
}

async function enregistrerMotsCles(liste) {
  return action('motsCles', { motsCles: liste }, rep => { donnees.motsCles = rep.motsCles; });
}

const estPrincipal = () => !donnees.foyer || donnees.foyer.principal !== false;

/** Réglages → 🏠 Foyers (0.18.0, foyer principal seulement) : d'autres familles, chacune avec sa liste et ses circulaires. */
function reglageFoyers() {
  const foyers = donnees.foyers || [];
  const nom = h('input', { type: 'text', placeholder: 'Nom (ex. Julie)', maxlength: 40, 'aria-label': 'Nom du foyer' });
  const code = h('input', { type: 'text', placeholder: 'Code postal (ex. J4B 1A1)', maxlength: 7, autocomplete: 'off', 'aria-label': 'Code postal du foyer', style: 'text-transform:uppercase' });
  return h('div', { class: 'ligne-reglage empile' },
    h('div', {}, h('strong', {}, '🏠 Autres foyers'),
      h('div', { class: 'petit' }, 'Une autre famille avec sa propre liste, ses recettes et les circulaires de son code postal. Vous ne voyez pas ses données dans l\'app, et elle ne voit pas les vôtres.')),
    foyers.length ? h('div', { class: 'liste-mots-cles' }, foyers.map(f => h('div', { class: 'ligne-foyer' },
      h('div', { class: 'texte-foyer' }, h('strong', {}, f.nom), h('span', { class: 'petit' }, f.codePostal.replace(/^(...)(...)$/, '$1 $2'))),
      h('button', { class: 'secondaire', onclick: () => inviter(f) }, 'Lien'),
      h('button', { class: 'secondaire', onclick: () => { qrFoyer = { nom: f.nom, jeton: f.jeton }; fenetre = 'qr'; afficher(); } }, 'QR'),
      h('button', { class: 'icone', 'aria-label': 'Supprimer le foyer ' + f.nom, disabled: !!occupe, onclick: () => {
        if (!confirm('Supprimer le foyer « ' + f.nom + ' » ? Son accès est coupé et sa liste et ses recettes sont effacées.')) return;
        relecture('Suppression du foyer ' + f.nom + '…', 'supprimerFoyer', { id: f.id });
      } }, '🗑️')))) : null,
    nouveauFoyer ? h('form', { class: 'form-mot-cle', onsubmit: e => {
      e.preventDefault();
      const n = nom.value.trim(), c = code.value.toUpperCase().replace(/\s+/g, '');
      if (!n) { toast('Écris le nom du foyer.'); return; }
      if (!/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(c)) { toast('Code postal non reconnu (ex. J4B 1A1).'); return; }
      nouveauFoyer = false;
      relecture('Création du foyer ' + n + ' et lecture de ses circulaires… (quelques minutes)', 'creerFoyer', { nom: n, codePostal: c });
    } }, nom, code,
      h('div', { class: 'deux-boutons' },
        h('button', { type: 'submit', class: 'principal', disabled: !!occupe }, 'Créer'),
        h('button', { type: 'button', class: 'secondaire', onclick: () => { nouveauFoyer = false; afficher(); } }, 'Annuler')))
      : h('button', { class: 'secondaire', disabled: !!occupe, onclick: () => { nouveauFoyer = true; afficher(); } }, '＋ Nouveau foyer'));
}

/** Partager le lien d'invitation de ce foyer, ou d'un autre foyer (f = { nom, jeton }). */
async function inviter(f = null) {
  const lien = f ? lienInvitation(f.jeton) : lienInvitation();
  const texte = f
    ? 'Voici ta propre liste d\'épicerie et tes recettes : ouvre ce lien sur ton téléphone (il installe l\'app Ma Popote) :'
    : 'Rejoins notre liste d\'épicerie et nos recettes : ouvre ce lien sur ton téléphone (il installe l\'app Ma Popote) :';
  try {
    if (navigator.share) await navigator.share({ title: NOM_APP, text: texte, url: lien });
    else { await navigator.clipboard.writeText(lien); toast('Lien copié ✓'); }
  } catch { /* partage annulé */ }
}

async function installer() {
  if (!installation) return;
  installation.prompt();
  await installation.userChoice.catch(() => null);
  installation = null;
  afficher();
}

function ecranQR(lien, nomFoyer = '') {
  const fermer = () => { fenetre = 'reglages'; afficher(); };
  const qr = qrcode(0, 'M');
  qr.addData(lien, 'Byte');
  qr.make();
  const n = qr.getModuleCount(), marge = 4, taille = 8;
  const toile = document.createElement('canvas');
  toile.width = toile.height = (n + marge * 2) * taille;
  toile.className = 'code-qr';
  toile.setAttribute('role', 'img');
  toile.setAttribute('aria-label', 'Code QR d\'invitation');
  const c = toile.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, toile.width, toile.height);
  c.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++)
    if (qr.isDark(r, k)) c.fillRect((k + marge) * taille, (r + marge) * taille, taille, taille);
  return h('div', { class: 'fond', onclick: e => { if (e.target === e.currentTarget) fermer(); } },
    h('section', { class: 'feuille' },
      h('div', { class: 'feuille-entete' },
        h('h2', {}, nomFoyer ? 'Code QR · Foyer ' + nomFoyer : 'Code QR · Inviter'),
        h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      h('div', { class: 'zone-qr' }, toile),
      h('p', { class: 'petit' }, 'Avec l\'appareil photo de l\'autre téléphone, vise ce code puis touche le lien. Il s\'ouvre dans Chrome : ensuite « Ajouter à l\'écran d\'accueil ».'),
      h('p', { class: 'petit' }, nomFoyer ? '🔒 Ce code donne accès à la liste du foyer ' + nomFoyer + ' (pas à la vôtre).' : '🔒 Ce code donne accès à votre liste : ne le montre qu\'aux personnes de confiance.'),
      h('button', { class: 'secondaire', onclick: fermer }, 'Retour')));
}

// ------------------------------------------------------------------ Photo d'une liste

/** Fenêtre Photo : choisir l'image, lecture en cours, puis « Articles trouvés ». */
function ecranPhoto() {
  const fermer = () => { photo = null; fenetre = null; afficher(); };
  const corps = [];
  if (photo.etape === 'choix') {
    corps.push(h('h2', {}, 'Ajouter depuis une photo'),
      h('div', { class: 'grille-choix' },
        h('button', { class: 'choix', onclick: () => choisirImage(true) }, h('span', { class: 'gros' }, '📷'), 'Prendre une photo'),
        h('button', { class: 'choix', onclick: () => choisirImage(false) }, h('span', { class: 'gros' }, '🖼️'), 'Choisir une image')),
      h('p', { class: 'petit' }, 'Une liste écrite, imprimée ou une capture d\'écran (texto, notes…). Tu pourras corriger avant d\'ajouter.'),
      h('p', { class: 'petit' }, '🔒 La photo reste sur ce téléphone et n\'est pas gardée.'));
  } else if (photo.etape === 'lecture') {
    corps.push(h('h2', {}, 'Lecture de la photo'),
      h('div', { class: 'lecture-photo' }, h('div', { class: 'logo' }, '🔎'),
        h('p', { id: 'photo-statut', class: 'petit centre' }, photo.statut || 'Préparation de l\'image…'),
        h('div', { class: 'barre-photo' }, h('span', { id: 'photo-barre', style: 'width:' + (photo.pct || 5) + '%' })),
        photo.moteur ? h('p', { class: 'petit centre' }, MOTEURS[photo.moteur]) : null,
        photo.moteur === 'secours' ? h('p', { class: 'petit centre' }, 'La première fois, l\'app télécharge le module de lecture (environ 10 Mo). Ensuite, c\'est plus rapide.') : null),
      h('button', { class: 'secondaire large', onclick: fermer }, 'Annuler'));
  } else {
    const a = photo.articles;
    const nb = () => a.filter(x => x.coche && x.t.trim()).length;
    const bouton = h('button', { class: 'principal large', onclick: () => ajouterPhoto() });
    const majBouton = () => { const n = nb(); bouton.textContent = n ? 'Ajouter (' + n + ')' : 'Rien à ajouter'; bouton.disabled = !n; };
    majBouton();
    corps.push(h('h2', {}, 'Articles trouvés'),
      a.length
        ? h('p', { class: 'petit' }, 'Décoche ce qui n\'est pas un article, touche un nom pour le corriger.' + (magasinSaisie ? ' Épicerie : ' + magasinSaisie + '.' : ''))
        : h('p', { class: 'vide' }, 'Aucun texte lisible sur cette image. Essaie une photo plus nette, bien éclairée, ou une capture d\'écran.'),
      h('div', { class: 'liste-photo' }, a.map(x => h('div', { class: 'ligne-photo' + (x.coche ? '' : ' decochee') },
        h('input', { type: 'checkbox', class: 'case', checked: x.coche, 'aria-label': 'Ajouter ' + x.t,
          onchange: e => { x.coche = e.target.checked; e.target.parentNode.classList.toggle('decochee', !x.coche); majBouton(); } }),
        h('input', { type: 'text', value: x.t, maxlength: 80, 'aria-label': 'Nom de l\'article',
          oninput: e => { x.t = e.target.value; majBouton(); } }),
        x.raison ? h('span', { class: 'petit raison' }, x.raison) : null))),
      h('p', { class: 'petit' }, MOTEURS[photo.moteur] || ''),
      h('div', { class: 'boutons-photo' },
        h('button', { class: 'secondaire', onclick: () => { photo = { etape: 'choix' }; afficher(); } }, 'Autre photo'), bouton));
  }
  return h('div', { class: 'fond', onclick: e => { if (e.target === e.currentTarget) fermer(); } },
    h('section', { class: 'feuille', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'feuille-entete' }, corps.shift(),
        h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      ...corps));
}

/** Ouvre l'appareil photo ou le choix d'image (doit se faire pendant le toucher). */
function choisirImage(camera, traiter = lirePhoto, { plusieurs = false } = {}) {
  const entree = h('input', { type: 'file', accept: 'image/*', capture: camera ? 'environment' : null, multiple: plusieurs && !camera ? true : null, style: 'display:none' });
  document.body.append(entree);
  entree.addEventListener('change', () => {
    const tous = Array.from(entree.files || []);
    entree.remove();
    if (!tous.length) return;
    const images = tous.filter(f => f.type.startsWith('image/'));
    if (!images.length) { toast(tous[0].type === 'application/pdf' ? 'PDF refusé : fais plutôt une capture d\'écran.' : 'Ce fichier n\'est pas une image.'); return; }
    if (images.length < tous.length) toast((tous.length - images.length) + ' fichier(s) ignoré(s) : pas une image.');
    traiter(plusieurs ? images : images[0]);
  });
  entree.click();
}

async function lirePhoto(fichier) {
  const moi = photo = { etape: 'lecture' };
  afficher();
  const progres = (texte, pct) => {
    if (photo !== moi) return;
    moi.statut = texte; moi.pct = Math.round(pct);
    const s = document.getElementById('photo-statut'), b = document.getElementById('photo-barre');
    if (s) s.textContent = texte;
    if (b) b.style.width = moi.pct + '%';
  };
  try {
    const r = await lireImage(fichier, progres, m => { if (photo === moi && moi.moteur !== m) { moi.moteur = m; afficher(); } });
    if (photo !== moi) return; // fenêtre fermée : annulé
    const noms = donnees.liste.filter(a => !a.coche).map(a => a.nom);
    photo = { etape: 'resultat', moteur: r.moteur, articles: proposer(r.lignes, noms) };
    afficher();
  } catch (e) {
    console.warn('photo', e);
    if (photo !== moi) return;
    photo = { etape: 'choix' };
    afficher();
    toast(e && e.message === 'telechargement' ? 'Module de lecture indisponible (pas de connexion ?).' : 'Lecture de la photo impossible.', 5000);
  }
}

async function ajouterPhoto() {
  const choisis = photo.articles.filter(x => x.coche && x.t.trim()).map(x => x.t.trim());
  photo = null; fenetre = null;
  afficher();
  for (const nom of choisis) await ajouter({ nom, magasin: magasinSaisie });
}

// ------------------------------------------------------------------ Recettes

function recetteOuverte() { return (donnees.recettes || []).find(r => r.id === recetteId) || null; }
const trierRecettes = l => [...l].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
/** « 6 » -> « 6 portions » ; « 12 muffins » reste tel quel. */
const textePortions = p => /^\d+(?:[.,]\d+)?$/.test(String(p || '').trim()) ? p + ' portion' + (parseFloat(p) > 1 ? 's' : '') : String(p || '');
const resumeRecette = r => [textePortions(r.portions), tempsTotal(r) ? '⏱️ ' + tempsTotal(r) : ''].filter(Boolean).join(' · ');
const nouvelleRecette = () => ({ nom: '', categorie: '', portions: '', total: '', prep: '', cuisson: '', four: '', ingredients: '', preparation: '', etapesCuisson: '', notes: '' });

// Catégories proposées au départ (l'utilisateur peut en écrire d'autres : elles s'ajoutent à la liste).
const CATEGORIES = ['Entrée', 'Soupe', 'Plat principal', 'Accompagnement', 'Dessert', 'Déjeuner', 'Collation', 'Punch et boisson', 'Sauce'];
/** Catégories de départ, puis celles écrites dans les recettes (ordre alphabétique). */
function categoriesConnues() {
  const autres = [...new Set((donnees.recettes || []).map(r => String(r.categorie || '').trim()).filter(c => c && !CATEGORIES.includes(c)))];
  return [...CATEGORIES, ...autres.sort((a, b) => a.localeCompare(b, 'fr'))];
}
// Mots clés des recettes (0.17.0) : boutons sous la recherche ; modifiables dans Réglages (partagés, feuille Google).
const MOTS_CLES_DEPART = [
  { nom: 'Poulet', emoji: '🐔', mots: [] },
  { nom: 'Bœuf', emoji: '🐄', mots: ['steak', 'bifteck'] },
  { nom: 'Porc', emoji: '🐖', mots: ['bacon', 'jambon', 'saucisse'] },
  { nom: 'Poisson', emoji: '🐟', mots: ['saumon', 'morue', 'tilapia', 'thon', 'aiglefin', 'truite'] },
  { nom: 'Fruits de mer', emoji: '🦐', mots: ['crevette', 'pétoncle', 'homard', 'moule'] }
];
const motsClesRecettes = () => Array.isArray(donnees.motsCles) ? donnees.motsCles : MOTS_CLES_DEPART;
/** Lignes d'ingrédients d'une recette trouvées par un mot clé (son nom ou ses autres mots), ou null si rien (ni dans le nom). */
function trouverMotCle(r, mc) {
  const termes = [mc.nom, ...(mc.mots || [])].map(t => mots(t)).filter(m => m.length);
  const lignes = lireIngredients(r.ingredients).filter(i => termes.some(m => correspond(m, indexer(i.v === null ? i.texte : i.nom))));
  if (lignes.length) return lignes;
  return termes.some(m => correspond(m, indexer(r.nom))) ? [] : null;
}

/** Appui long (0,5 s) sur une carte de recette : bulle avec le nom complet, sans ouvrir la recette (0.17.0). */
function avecNomComplet(bouton, nom) {
  let minuterie = null, bulle = null, montre = false, x = 0, y = 0;
  const cacher = () => { clearTimeout(minuterie); minuterie = null; if (bulle) { bulle.remove(); bulle = null; } };
  bouton.addEventListener('pointerdown', e => {
    cacher(); montre = false; x = e.clientX; y = e.clientY;
    minuterie = setTimeout(() => {
      minuterie = null; montre = true;
      const r = bouton.getBoundingClientRect();
      bulle = h('div', { class: 'bulle-nom', role: 'tooltip' }, nom);
      document.body.append(bulle);
      bulle.style.left = Math.max(8, Math.min(innerWidth - bulle.offsetWidth - 8, r.left + 12)) + 'px';
      const haut = r.top - bulle.offsetHeight - 8;
      bulle.style.top = (haut > 8 ? haut : r.bottom + 8) + 'px';
      if (navigator.vibrate) navigator.vibrate(15);
    }, 500);
  });
  bouton.addEventListener('pointermove', e => { if (minuterie && Math.hypot(e.clientX - x, e.clientY - y) > 10) cacher(); });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) bouton.addEventListener(t, cacher);
  // Après un appui long, lever le doigt n'ouvre pas la recette.
  bouton.addEventListener('click', e => { if (montre) { montre = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  bouton.addEventListener('contextmenu', e => e.preventDefault());
  return bouton;
}

const nbEtoiles = r => Math.max(0, Math.min(5, Math.round(Number(r.etoiles) || 0)));
const triRecettesChoisi = () => localStorage.getItem('epicerie.triRecettes') === 'etoiles' ? 'etoiles' : 'nom';
/** Étoiles en lecture seule (carte de la liste des recettes). */
const etoilesCarte = r => nbEtoiles(r) ? h('span', { class: 'etoiles-carte', 'aria-label': nbEtoiles(r) + ' étoiles sur 5' },
  h('span', { class: 'pleines' }, '★'.repeat(nbEtoiles(r))), h('span', { class: 'vides' }, '★'.repeat(5 - nbEtoiles(r)))) : null;

function ecranRecettes() {
  const toutes = donnees.recettes || [];
  const utilisees = categoriesConnues().filter(c => toutes.some(r => r.categorie === c));
  const sansCategorie = toutes.some(r => !r.categorie);
  if (categorieFiltre && categorieFiltre !== '-' && !utilisees.includes(categorieFiltre)) categorieFiltre = '';
  const tri = triRecettesChoisi();
  const resultats = h('div', { class: 'liste-recettes' });
  // Mots clés montrés : seulement ceux qui trouvent au moins une recette.
  const motsCles = motsClesRecettes().filter(mc => toutes.some(r => trouverMotCle(r, mc)));
  for (const n of [...motsClesChoisis]) if (!motsCles.some(mc => mc.nom === n)) motsClesChoisis.delete(n);
  const majResultats = () => {
    const m = mots(rechercheRecette);
    let l = toutes.filter(r => !categorieFiltre || (categorieFiltre === '-' ? !r.categorie : r.categorie === categorieFiltre));
    // Recherche : dans le nom de la recette ou dans ses ingrédients (on montre les lignes trouvées).
    const trouvees = new Map();
    if (m.length) {
      l = l.filter(r => {
        const lignes = lireIngredients(r.ingredients).filter(i => correspond(m, indexer(i.v === null ? i.texte : i.nom)));
        if (lignes.length) trouvees.set(r.id, lignes);
        return lignes.length || correspond(m, indexer(r.nom));
      });
    }
    // Mots clés touchés : la recette en contient au moins un (l'un OU l'autre).
    const choisis = motsCles.filter(mc => motsClesChoisis.has(mc.nom));
    if (choisis.length) {
      l = l.filter(r => {
        const lignes = choisis.map(mc => trouverMotCle(r, mc)).filter(Boolean);
        if (!lignes.length) return false;
        const vues = [...(trouvees.get(r.id) || []), ...lignes.flat()];
        if (vues.length) trouvees.set(r.id, [...new Set(vues)]);
        return true;
      });
    }
    l.sort((a, b) => (tri === 'etoiles' ? nbEtoiles(b) - nbEtoiles(a) : 0) || a.nom.localeCompare(b.nom, 'fr'));
    resultats.replaceChildren(...(l.length ? l.map(r => avecNomComplet(h('button', { class: 'carte carte-circulaire', onclick: () => ouvrirRecette(r.id) },
      r.photo ? imagePhoto(r.photo, 'v', { class: 'logo-recette photo', alt: '' }) : h('span', { class: 'logo-recette', 'aria-hidden': 'true' }, '🍲'),
      h('span', { class: 'carte-texte' },
        h('span', { class: 'nom-recette' }, h('span', { class: 'nom-article' }, r.nom), etoilesCarte(r)),
        [r.categorie, resumeRecette(r)].filter(Boolean).length ? h('span', { class: 'petit' }, [r.categorie, resumeRecette(r)].filter(Boolean).join(' · ')) : null,
        trouvees.has(r.id) ? h('span', { class: 'petit contient' }, 'contient : ' + trouvees.get(r.id).slice(0, 3).map(i => i.texte).join(' · ')) : null),
      h('span', { class: 'fleche' }, '›')), r.nom))
      : [h('p', { class: 'vide' }, !toutes.length
        ? 'Aucune recette pour l\'instant. Touche « Nouvelle recette » pour écrire la première : ingrédients et instructions.'
        : m.length ? 'Aucune recette avec « ' + rechercheRecette + ' »' + (choisis.length ? ' et ces mots clés' : '') + (categorieFiltre ? ' dans cette catégorie.' : '.')
          : choisis.length ? 'Aucune recette avec ' + (choisis.length > 1 ? 'ces mots clés' : 'ce mot clé') + (categorieFiltre ? ' dans cette catégorie.' : '.')
          : 'Aucune recette dans cette catégorie.')]));
  };
  majResultats();
  const puce = (valeur, texte) => h('button', { class: 'puce' + (categorieFiltre === valeur ? ' active' : ''), 'aria-pressed': String(categorieFiltre === valeur),
    onclick: () => { categorieFiltre = valeur; afficher(); } }, texte);
  const choixTri = (valeur, texte) => h('button', { class: 'puce' + (tri === valeur ? ' active' : ''), 'aria-pressed': String(tri === valeur),
    onclick: () => { localStorage.setItem('epicerie.triRecettes', valeur); afficher(); } }, texte);
  const semaine = repasSemaine();
  return h('div', {},
    entete('Recettes'),
    h('main', { class: 'principal-contenu' },
      semaine.length ? h('section', { class: 'semaine', 'aria-label': 'Repas de la semaine' },
        h('h2', {}, '📅 Repas de la semaine ', h('span', { class: 'nb' }, '(' + semaine.length + ')')),
        h('div', { class: 'liste-recettes' }, semaine.map(r => h('div', { class: 'carte carte-circulaire carte-semaine' },
          avecNomComplet(h('button', { class: 'ouvrir-semaine', onclick: () => ouvrirRecette(r.id) },
            r.photo ? imagePhoto(r.photo, 'v', { class: 'logo-recette photo', alt: '' }) : h('span', { class: 'logo-recette', 'aria-hidden': 'true' }, '🍲'),
            h('span', { class: 'carte-texte' }, h('span', { class: 'nom-recette' }, h('span', { class: 'nom-article' }, r.nom)),
              resumeRecette(r) ? h('span', { class: 'petit' }, resumeRecette(r)) : null)), r.nom),
          h('button', { class: 'bouton-fait', 'aria-label': 'Fait : enlever ' + r.nom + ' de la semaine', onclick: () => mettreSemaine(r, false) }, '✓ Fait'))))) : null,
      h('button', { class: 'principal large', onclick: () => { fenetre = 'nouvelle-recette'; afficher(); } }, '＋ Nouvelle recette'),
      toutes.length ? h('input', { id: 'champ-recette', type: 'search', value: rechercheRecette, placeholder: 'Chercher un ingrédient ou une recette (ex. bœuf)',
        autocomplete: 'off', 'aria-label': 'Chercher un ingrédient ou une recette', oninput: e => { rechercheRecette = e.target.value; majResultats(); } }) : null,
      motsCles.length ? h('div', { class: 'puces defile mots-cles' }, motsCles.map(mc => h('button', {
        class: 'puce' + (motsClesChoisis.has(mc.nom) ? ' active' : ''), 'aria-pressed': String(motsClesChoisis.has(mc.nom)),
        onclick: () => { if (motsClesChoisis.has(mc.nom)) motsClesChoisis.delete(mc.nom); else motsClesChoisis.add(mc.nom); afficher(); }
      }, (mc.emoji ? mc.emoji + ' ' : '') + mc.nom))) : null,
      utilisees.length ? h('div', { class: 'puces defile' }, puce('', 'Toutes (' + toutes.length + ')'),
        utilisees.map(c => puce(c, c + ' (' + toutes.filter(r => r.categorie === c).length + ')')),
        sansCategorie ? puce('-', 'Sans catégorie') : null) : null,
      toutes.length > 1 ? h('div', { class: 'puces tri' }, h('span', { class: 'petit' }, 'Trier :'), choixTri('nom', 'A → Z'), choixTri('etoiles', '★ Étoiles')) : null,
      resultats));
}

function ouvrirRecette(id) { recetteId = id; portionsVues = null; window.scrollTo(0, 0); afficher(); }

/** Repas de la semaine : recettes avec une date « semaine », dans l'ordre où elles ont été ajoutées (0.12.0). */
function repasSemaine() {
  return (donnees.recettes || []).filter(r => r.semaine).sort((a, b) => String(a.semaine).localeCompare(String(b.semaine)) || a.nom.localeCompare(b.nom, 'fr'));
}

/** Mettre (dans = true) ou enlever une recette des repas de la semaine ; partagé par la feuille Google. */
async function mettreSemaine(r, dans) {
  if (!!r.semaine === dans) return;
  const avant = { semaine: r.semaine, semainePar: r.semainePar };
  r.semaine = dans ? new Date().toISOString() : ''; r.semainePar = dans ? config.moi : '';
  afficher();
  const rep = await action('semaineRecette', { id: r.id, dans, par: config.moi }, rep => Object.assign(r, rep.recette));
  if (!rep) { Object.assign(r, avant); afficher(); }
}

/** Une recette : portions (− / +, seulement à l'écran), ingrédients ajustés, instructions (🔥 à côté de la température du four), notes. */
function ecranRecette() {
  const r = recetteOuverte();
  const retour = () => { recetteId = null; portionsVues = null; afficher(); };
  const base = nombrePortions(r.portions);
  const vues = base ? (portionsVues || base) : null;
  const facteur = base ? vues / base : 1;
  const changer = d => { portionsVues = Math.max(1, Math.round((vues + d) * 100) / 100); afficher(); };
  const ingredients = lireIngredients(r.ingredients);
  // Anciennes « étapes de cuisson » : ajoutées à la fin des instructions (0.11.3).
  const prep = lireEtapesGroupees([r.preparation, r.etapesCuisson].filter(Boolean).join('\n'));
  // « four » + température dans une ligne : 🔥 à côté de la température (le texte ne change pas).
  const avecFour = t => morceauxFour(t).map(m => typeof m === 'string' ? m : h('span', { class: 'puce-four' }, '🔥 ' + m.four));
  // Étape avec titre : titre en gras, puis ses points ; sinon une phrase.
  const etape = (e, i) => h('li', { class: 'etape' }, h('span', { class: 'num-etape', 'aria-hidden': 'true' }, String(i + 1)),
    h('div', {}, e.titre ? h('strong', { class: 'titre-etape' }, avecFour(e.titre)) : null,
      e.titre && e.points.length ? h('ul', { class: 'points-etape' }, e.points.map(p => h('li', {}, avecFour(p)))) : avecFour(e.points.join(' '))));
  const n = nbEtoiles(r);
  return h('div', {},
    entete(r.nom, retour),
    h('main', { class: 'principal-contenu recette' },
      r.photo ? h('button', { class: 'photo-plat', 'aria-label': 'Voir la photo en grand', onclick: () => { photoEnGrand = r.photo; afficher(); } },
        imagePhoto(r.photo, 'g', { alt: 'Photo de ' + r.nom })) : null,
      h('div', { class: 'tete-recette' },
        r.categorie ? h('button', { class: 'puce', onclick: () => { categorieFiltre = r.categorie; retour(); } }, r.categorie) : null,
        h('div', { class: 'etoiles', role: 'group', 'aria-label': 'Étoiles : ' + n + ' sur 5' }, [1, 2, 3, 4, 5].map(i => h('button', {
          class: 'etoile' + (i <= n ? ' pleine' : ''), 'aria-label': i + (i > 1 ? ' étoiles' : ' étoile'), 'aria-pressed': String(i <= n),
          onclick: () => noterRecette(r, i === n ? 0 : i) }, '★')))),
      base ? h('div', { class: 'portions' },
        h('span', {}, 'Portions :'),
        h('button', { class: 'secondaire rond', 'aria-label': 'Moins de portions', disabled: vues <= 1, onclick: () => changer(-1) }, '−'),
        h('strong', { class: 'nb-portions', 'aria-live': 'polite' }, texteNombre(vues)),
        h('button', { class: 'secondaire rond', 'aria-label': 'Plus de portions', onclick: () => changer(1) }, '+'),
        facteur !== 1 ? h('button', { class: 'lien', onclick: () => { portionsVues = null; afficher(); } }, 'Revenir à ' + textePortions(r.portions)) : null)
        : r.portions ? h('p', { class: 'petit' }, textePortions(r.portions)) : null,
      facteur !== 1 ? h('p', { class: 'alerte douce' }, 'Quantités ajustées pour ' + texteNombre(vues) + ' portions. La recette garde ses ' + texteNombre(base) + ' portions d\'origine.') : null,
      tempsTotal(r) ? h('p', { class: 'petit' }, '⏱️ ' + tempsTotal(r)) : null,
      h('h2', { class: 'titre-recette' }, 'Ingrédients'),
      ingredients.length ? h('div', { class: 'ingredients' }, ingredients.map(i => h('div', { class: 'ingredient' + (facteur !== 1 && i.v !== null ? ' ajuste' : '') },
        // « (2,5 L) » ne se coupe pas en deux lignes (0.19.0).
        h('span', { class: 'qte' }, quantitePour(i, facteur).replace(/\([^)]*\)/g, m => m.replace(/ /g, '\u00a0'))),
        h('span', {}, i.v === null ? i.texte : i.nom))))
        : h('p', { class: 'petit' }, 'Aucun ingrédient écrit.'),
      ingredients.length ? h('button', { class: 'principal large', onclick: () => ouvrirAjoutRecette(r, facteur, vues) }, '🛒 Ajouter à ma liste') : null,
      r.semaine ? h('div', { class: 'dans-semaine' }, h('span', {}, '📅 Dans les repas de la semaine'),
        h('button', { class: 'secondaire petit-bouton', onclick: () => mettreSemaine(r, false) }, 'Enlever'))
        : h('button', { class: 'secondaire large bouton-semaine', onclick: () => mettreSemaine(r, true) }, '📅 Ajouter à la semaine'),
      prep.length ? [h('h2', { class: 'titre-recette' }, 'Instructions'),
        h('ol', { class: 'etapes numerotees' }, prep.map(etape))] : null,
      r.notes ? [h('h2', { class: 'titre-recette' }, 'Notes'), h('p', { class: 'notes-recette' }, r.notes)] : null,
      h('button', { class: 'secondaire large', onclick: () => { brouillon = { ...r }; fenetre = 'recette'; afficher(); } }, '✎ Modifier la recette'),
      h('p', { class: 'pied' }, 'Ajoutée par ' + (r.ajoutePar || '?') + (r.modifieLe ? ' · modifiée' + (r.modifiePar ? ' par ' + r.modifiePar : '') + ' le ' + jourCourt(r.modifieLe) : ''))));
}

/** Fenêtre « Nouvelle recette » / « Modifier la recette ». Les textes sont gardés exactement comme écrits. */
function ecranModifierRecette() {
  const b = Object.assign(brouillon, simplifierRecette(brouillon));
  const fermer = () => { if (aChange() && !confirm('Quitter sans enregistrer ?')) return; brouillon = null; fenetre = null; afficher(); };
  const origine = simplifierRecette(b.id ? (donnees.recettes || []).find(r => r.id === b.id) || nouvelleRecette() : nouvelleRecette());
  const norm = (k, v) => k === 'preparation' ? texteDesEtapes(lireEtapesGroupees(v)) : String(v || '');
  const aChange = () => !!(b.photoNouvelle || b.photoEnlevee) || Object.keys(nouvelleRecette()).some(k => norm(k, b[k]) !== norm(k, origine[k]));
  const champ = (cle, etiquette, attrs = {}) => h('label', { class: 'etiquette-champ' }, etiquette,
    h(attrs.lignes ? 'textarea' : 'input', { id: 'rec-' + cle, type: attrs.lignes ? null : 'text', rows: attrs.lignes || null, value: b[cle] || '',
      placeholder: attrs.exemple || '', maxlength: attrs.max || 200, 'aria-label': etiquette,
      oninput: e => { b[cle] = e.target.value; if (attrs.apres) attrs.apres(); } }));
  const apercu = h('div', { class: 'apercu-ingredients' });
  const majApercu = () => {
    const l = lireIngredients(b.ingredients);
    apercu.replaceChildren(...(l.length ? [h('p', { class: 'petit' }, 'Compris comme :'),
      ...l.map(i => h('div', { class: 'ingredient' }, h('span', { class: 'qte' }, i.qte || '—'), h('span', {}, i.v === null ? i.texte : i.nom)))] : []));
  };
  majApercu();
  return h('div', { class: 'fond', onclick: e => { if (e.target === e.currentTarget) fermer(); } },
    h('section', { class: 'feuille', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'feuille-entete' },
        h('h2', {}, b.id ? 'Modifier la recette' : 'Nouvelle recette'),
        h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      b.dePhoto ? h('p', { class: 'alerte douce' }, '📷 Lue sur une photo : relis chaque case et corrige ce qui est mal lu (surtout les fractions comme ½) avant d\'enregistrer.') : null,
      champPhotoPlat(b),
      champ('nom', 'Nom de la recette', { exemple: 'ex. Pâté chinois' }),
      champCategorie(b),
      h('div', { class: 'champs-temps' },
        champ('portions', 'Portions', { exemple: 'ex. 6', max: 20 }),
        champ('total', 'Temps total', { exemple: 'ex. 30 min', max: 40 })),
      h('div', { class: 'relire' }, h('span', { class: 'petit' }, 'Il en manque ?'),
        h('button', { class: 'secondaire petit-bouton', onclick: () => prendrePhoto(f => relireIngredients(b, f), { plusieurs: true }) }, '📷 Relire les ingrédients'),
        h('button', { class: 'secondaire petit-bouton', 'aria-label': 'Relire les ingrédients depuis une image', onclick: () => choisirImage(false, f => relireIngredients(b, f), { plusieurs: true }) }, '🖼️')),
      aVerifierLus(b),
      champ('ingredients', 'Ingrédients (un par ligne)', { lignes: 8, max: 20000, apres: majApercu,
        exemple: '1 lb bœuf haché\n1 oignon, haché\n2 boîtes (398 ml) maïs en crème\n½ tasse lait' }),
      restesLus(b),
      h('p', { class: 'petit' }, 'Écris la quantité au début de la ligne : « 2 tasses de farine », « 1 ½ c. à soupe huile ». Une ligne sans nombre (« Sel et poivre ») ne change pas avec les portions.'),
      apercu,
      editeurEtapes(b, 'preparation', 'Instructions'),
      champ('notes', 'Notes', { lignes: 3, max: 10000, exemple: 'ex. Se congèle bien.' }),
      h('div', { class: 'actions' },
        h('button', { class: 'principal large', onclick: enregistrerRecette }, 'Enregistrer'),
        b.id ? h('button', { class: 'danger', onclick: supprimerRecette }, 'Supprimer') : null,
        h('button', { class: 'secondaire' + (b.id ? '' : ' large'), onclick: fermer }, 'Annuler'))));
}

/**
 * Recette d'avant 0.11.3 : étapes de cuisson ajoutées à la fin des instructions ;
 * préparation + cuisson additionnées dans le temps total s'il est vide (ces deux temps ne sont plus affichés).
 */
function simplifierRecette(r) {
  const s = { ...r };
  if (s.etapesCuisson) { s.preparation = [s.preparation, s.etapesCuisson].filter(Boolean).join('\n'); s.etapesCuisson = ''; }
  if (!s.total) { const t = tempsTotal(s); if (t) { s.total = t; s.prep = s.cuisson = ''; } }
  return s;
}

/** Catégorie : une de la liste, ou « Nouvelle catégorie… » (champ texte). */
function champCategorie(b) {
  const liste = categoriesConnues();
  const autre = h('input', { id: 'rec-categorie-autre', type: 'text', maxlength: 60, placeholder: 'ex. Plats de Noël', 'aria-label': 'Nouvelle catégorie',
    value: liste.includes(b.categorie) ? '' : b.categorie, oninput: e => { b.categorie = e.target.value.trim(); } });
  const champAutre = h('label', { class: 'etiquette-champ', hidden: !(b.choixAutre) }, 'Nouvelle catégorie', autre);
  const choix = h('select', { id: 'rec-categorie', 'aria-label': 'Catégorie', onchange: e => {
    b.choixAutre = e.target.value === '+';
    champAutre.hidden = !b.choixAutre;
    b.categorie = b.choixAutre ? autre.value.trim() : e.target.value;
    if (b.choixAutre) autre.focus();
  } }, h('option', { value: '' }, 'Aucune'), liste.map(c => h('option', { value: c }, c)), h('option', { value: '+' }, '＋ Nouvelle catégorie…'));
  choix.value = b.choixAutre ? '+' : (liste.includes(b.categorie) ? b.categorie : '');
  return h('div', {}, h('label', { class: 'etiquette-champ' }, 'Catégorie', choix), champAutre);
}

/** Toucher une étoile : enregistré tout de suite (partagé), sans changer « modifiée le ». Même étoile = enlever les étoiles. */
async function noterRecette(r, etoiles) {
  const avant = r.etoiles;
  r.etoiles = String(etoiles);
  afficher();
  const rep = await action('noterRecette', { id: r.id, etoiles, par: config.moi }, rep => Object.assign(r, rep.recette));
  if (!rep) { r.etoiles = avant; afficher(); }
}

async function enregistrerRecette() {
  const b = brouillon;
  if (!String(b.nom || '').trim()) { toast('Écris le nom de la recette.'); document.getElementById('rec-nom')?.focus(); return; }
  // Les étoiles ne passent pas par « Modifier » (l'autre téléphone a pu les changer entre-temps).
  const { etoiles, choixAutre, dePhoto, photoNouvelle, photoEnlevee, photo: _photo, _cartes, restes: _restes, aVerifier: _aVerifier, ...recette } = b;
  const rep = await action('enregistrerRecette', { recette: b.id ? recette : { ...recette, etoiles: etoiles || 0 }, par: config.moi }, rep => {
    donnees.recettes = [...(donnees.recettes || []).filter(r => r.id !== rep.recette.id), rep.recette];
  });
  if (!rep) return;
  if (brouillon === b) { brouillon = null; fenetre = null; }
  recetteId = rep.recette.id; portionsVues = null;
  afficher();
  // Photo du plat : envoyée après la recette (elle a besoin de son id).
  const remplacer = x => { donnees.recettes = [...(donnees.recettes || []).filter(r => r.id !== x.recette.id), x.recette]; };
  if (photoNouvelle) {
    const ok = await action('envoyerPhoto', { id: rep.recette.id, grande: photoNouvelle.grande, vignette: photoNouvelle.vignette, par: config.moi }, x => {
      const ref = x.recette.photo;
      memoPhotos.set(ref + '|g', photoNouvelle.grande); memoPhotos.set(ref + '|v', photoNouvelle.vignette);
      garderPhoto(ref, 'g', photoNouvelle.grande); garderPhoto(ref, 'v', photoNouvelle.vignette);
      remplacer(x);
    });
    if (!ok) toast('La recette est enregistrée, mais pas la photo. Réessaie avec « Modifier la recette ».', 6000);
  } else if (photoEnlevee) await action('enleverPhoto', { id: rep.recette.id, par: config.moi }, remplacer);
}

async function supprimerRecette() {
  const b = brouillon;
  if (!confirm('Supprimer la recette « ' + b.nom + ' » ? Elle disparaîtra aussi sur l\'autre téléphone.')) return;
  const rep = await action('supprimerRecette', { id: b.id, par: config.moi }, () => {
    donnees.recettes = (donnees.recettes || []).filter(r => r.id !== b.id);
  });
  if (!rep) return;
  brouillon = null; fenetre = null; recetteId = null; portionsVues = null;
  afficher();
}

/** Prépare la fenêtre « Ajouter à ma liste » : un article par ingrédient, avec la quantité pour les portions choisies. */
function ouvrirAjoutRecette(r, facteur, vues) {
  const lignes = [];
  for (const i of lireIngredients(r.ingredients)) {
    const nom = i.nomListe, quantite = quantitePour(i, facteur);
    const meme = lignes.find(l => memeArticle(l.nom, nom)); // le même ingrédient deux fois dans la recette : une seule ligne
    if (meme) { meme.quantite = additionner(meme.quantite, quantite); continue; }
    const existant = donnees.liste.find(a => !a.coche && !a.temporaire && memeArticle(a.nom, nom)) || null;
    lignes.push({ nom, quantite, coche: !existant || !!(existant.quantite && quantite), existant });
  }
  ajoutRecette = { recette: r.nom, recetteId: r.id, portions: vues, lignes };
  fenetre = 'ajout-recette';
  afficher();
}

function ecranAjoutRecette() {
  const a = ajoutRecette;
  const fermer = () => { ajoutRecette = null; fenetre = null; afficher(); };
  const nb = () => a.lignes.filter(l => l.coche).length;
  const bouton = h('button', { class: 'principal large', onclick: ajouterRecetteListe });
  const majBouton = () => { const n = nb(); bouton.textContent = n ? 'Ajouter (' + n + ')' : 'Rien à ajouter'; bouton.disabled = !n; };
  majBouton();
  const info = l => {
    // Déjà dans la liste : on additionne la quantité. Sans quantité dans la liste (ex. « beurre ») : décoché d'avance.
    if (l.existant) return !l.quantite ? 'Déjà dans la liste'
      : l.existant.quantite ? 'Déjà dans la liste : ' + l.existant.quantite + ' → ' + additionner(l.existant.quantite, l.quantite)
        : 'Déjà dans la liste, sans quantité (coche pour y écrire ' + l.quantite + ')';
    const o = calculerOffres({ nom: l.nom, recherche: '', magasin: magasinSaisie, itemId: '' });
    const r = magasinSaisie ? o.coursMagasin : o.meilleur;
    return r ? textePrixCourt(r) + ' · ' + r.magasin : '';
  };
  return h('div', { class: 'fond', onclick: e => { if (e.target === e.currentTarget) fermer(); } },
    h('section', { class: 'feuille', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'feuille-entete' },
        h('h2', {}, 'Ajouter à ma liste'),
        h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      h('p', { class: 'petit' }, a.recette + (a.portions ? ' · ' + texteNombre(a.portions) + ' portions' : '') + '. Décoche ce que tu as déjà à la maison.'),
      h('div', { class: 'liste-photo' }, a.lignes.map(l => h('label', { class: 'ligne-photo ligne-ajout' + (l.coche ? '' : ' decochee') },
        h('input', { type: 'checkbox', class: 'case', checked: l.coche, 'aria-label': 'Ajouter ' + l.nom,
          onchange: e => { l.coche = e.target.checked; e.target.closest('.ligne-ajout').classList.toggle('decochee', !l.coche); majBouton(); } }),
        h('span', { class: 'texte-ajout' },
          h('span', {}, l.nom, l.quantite ? h('strong', {}, ' — ' + l.quantite) : null),
          info(l) ? h('span', { class: 'petit' }, info(l)) : null)))),
      magasinSaisie ? h('p', { class: 'petit' }, 'Épicerie : ' + magasinSaisie + ' (choisie dans la Liste d\'épicerie).') : null,
      bouton));
}

async function ajouterRecetteListe() {
  const choisis = ajoutRecette.lignes.filter(l => l.coche);
  const recette = (donnees.recettes || []).find(r => r.id === ajoutRecette.recetteId);
  ajoutRecette = null; fenetre = null;
  afficher();
  // Ingrédients d'une recette mis dans la liste : la recette va dans les repas de la semaine (0.12.0).
  if (recette && choisis.length) mettreSemaine(recette, true);
  for (const l of choisis) {
    const ex = l.existant && donnees.liste.includes(l.existant) ? l.existant : null;
    if (ex) {
      if (!l.quantite) continue; // déjà dans la liste, rien à additionner
      const quantite = additionner(ex.quantite, l.quantite);
      await action('modifier', { id: ex.id, quantite }, rep => Object.assign(ex, rep.article));
    } else await ajouter({ nom: l.nom, quantite: l.quantite, magasin: magasinSaisie });
  }
}

// ------------------------------------------------------------------ Recette depuis une photo

/** Fenêtre « Recette depuis une photo » : choisir, lecture, puis ce qui a été trouvé (autre photo ou ouvrir la fiche). */
function ecranPhotoRecette() {
  const p = photoRecette;
  const fermer = () => { photoRecette = null; fenetre = null; afficher(); };
  const corps = [];
  if (p.etape === 'choix') {
    const pile = p.pile || [];
    const n = pile.length;
    corps.push(h('h2', {}, p.nbPhotos ? 'Photos suivantes' : 'Photos de la recette'),
      n ? h('div', { class: 'pile-photos' }, ...pile.map((f, i) => h('div', { class: 'vignette-pile' },
        h('img', { src: f._url || (f._url = URL.createObjectURL(f)), alt: 'Photo ' + (i + 1) }),
        h('button', { class: 'enlever-pile', 'aria-label': 'Enlever la photo ' + (i + 1), onclick: () => {
          try { URL.revokeObjectURL(f._url); } catch { /* rien */ }
          p.pile = pile.filter(x => x !== f); afficher(); } }, '✕')))) : null,
      h('div', { class: 'grille-choix' },
        h('button', { class: 'choix', onclick: () => prendrePhoto(ajouterPile, { plusieurs: true }) }, h('span', { class: 'gros' }, '📷'),
          n ? '＋ Autre photo' : scannerDispo() ? 'Scanner les pages' : 'Prendre une photo'),
        h('button', { class: 'choix', onclick: () => choisirImage(false, ajouterPile, { plusieurs: true }) }, h('span', { class: 'gros' }, '🖼️'), 'Choisir des images')),
      n ? h('button', { class: 'principal large', onclick: () => { const l = p.pile; p.pile = []; lirePhotoRecette(l); } },
        (donnees.ia ? '✨ Lire ' : '🔎 Lire ') + (n > 1 ? 'les ' + n + ' photos' : 'la photo')) : null,
      h('p', { class: 'petit' }, n ? 'Ajoute toutes les photos de la recette (recto, verso, pages), puis touche « Lire » : tout est lu d\'un coup.'
        : p.nbPhotos ? 'La suite de la recette (autre page, autre capture) : elle s\'ajoute à ce qui est déjà lu.'
        : 'Un livre, une fiche (recto et verso), une page de magazine ou une capture d\'écran. Prends toutes les photos, puis touche « Lire » : la fiche s\'ouvrira déjà remplie, tu pourras tout corriger.'),
      h('p', { class: 'petit' }, donnees.ia ? '✨ Les photos sont lues par Google Gemini (clé gratuite : Google peut s\'en servir pour améliorer ses produits). L\'app ne les garde pas.'
        : '🔒 La photo reste sur ce téléphone et n\'est pas gardée.'),
      p.nbPhotos ? h('button', { class: 'secondaire large', onclick: () => { p.etape = 'resultat'; afficher(); } }, 'Retour') : null);
  } else if (p.etape === 'lecture') {
    corps.push(h('h2', {}, 'Lecture de la photo'),
      h('div', { class: 'lecture-photo' }, h('div', { class: 'logo' }, '🔎'),
        h('p', { id: 'photo-statut', class: 'petit centre' }, p.statut || 'Préparation de l\'image…'),
        h('div', { class: 'barre-photo' }, h('span', { id: 'photo-barre', style: 'width:' + (p.pct || 5) + '%' })),
        p.moteur ? h('p', { class: 'petit centre' }, MOTEURS[p.moteur]) : null,
        p.moteur === 'secours' ? h('p', { class: 'petit centre' }, 'La première fois, l\'app télécharge le module de lecture (environ 10 Mo). Ensuite, c\'est plus rapide.') : null),
      h('button', { class: 'secondaire large', onclick: () => { p.etape = p.nbPhotos ? 'resultat' : 'choix'; afficher(); } }, 'Annuler'));
  } else {
    const a = combinerIA(p.pages.length ? analyserPages(p.pages, { connus: motsConnus(donnees.recettes) }) : null, p.ia);
    corps.push(h('h2', {}, 'Recette lue'),
      p.lignes.length || (p.ia || []).length ? h('div', { class: 'carte' },
        h('div', { class: 'nom-article' }, a.nom || '(nom à écrire)'),
        h('div', { class: 'petit' }, resumeLecture(a) || 'Rien de reconnu comme ingrédient ou étape : tout sera à placer dans la fiche.'),
        h('div', { class: 'petit' }, p.nbPhotos + (p.nbPhotos > 1 ? ' photos lues' : ' photo lue') + ' · ' + (MOTEURS[p.moteur] || '')),
        a.aVerifier.length ? h('div', { class: 'petit avis-verifier' }, '⚠️ ' + a.aVerifier.length + (a.aVerifier.length > 1 ? ' quantités mal lues, à vérifier dans la fiche' : ' quantité mal lue, à vérifier dans la fiche')) : null)
        : h('p', { class: 'vide' }, 'Aucun texte lisible sur cette image. Essaie une photo plus nette, bien éclairée, ou une capture d\'écran.'),
      h('div', { class: 'boutons-photo' },
        h('button', { class: 'secondaire', onclick: () => { p.etape = 'choix'; afficher(); } }, '＋ Autre photo'),
        h('button', { class: 'principal', disabled: !p.lignes.length && !(p.ia || []).length, onclick: () => {
          brouillon = { ...nouvelleRecette(), ...a, categorie: categorieFiltre === '-' ? '' : categorieFiltre, dePhoto: true };
          photoRecette = null; fenetre = 'recette'; afficher();
        } }, 'Ouvrir la recette')),
      p.lignes.length ? h('p', { class: 'petit' }, 'Il manque une page ? « Autre photo » ajoute la suite.') : null,
      p.lignes.length || (p.ia || []).length ? h('button', { class: 'lien-diagnostic', onclick: envoyerDiagnostic }, '📤 Envoyer la lecture pour vérification') : null);
  }
  return h('div', { class: 'fond', onclick: e => { if (e.target === e.currentTarget) fermer(); } },
    h('section', { class: 'feuille', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'feuille-entete' }, corps.shift(),
        h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      ...corps));
}

/** 📷 / 🖼️ (0.16.0) : les photos s'empilent ; « Lire » les lit toutes d'un coup (une seule demande à l'IA). */
async function ajouterPile(fichiers) {
  const p = photoRecette;
  if (!p) return;
  const liste = Array.isArray(fichiers) ? fichiers : [fichiers];
  for (let i = 0; i < liste.length; i++) {
    if (photoRecette !== p) return;
    if (await accepterNettete(liste[i], i, liste.length)) { liste[i]._accepte = true; p.pile = [...(p.pile || []), liste[i]]; }
  }
  if (photoRecette === p) { p.etape = 'choix'; afficher(); }
}

async function lirePhotoRecette(fichiers) {
  const p = photoRecette;
  if (!p) return;
  const liste = Array.isArray(fichiers) ? fichiers : [fichiers];
  const essai = {};
  p.lecture = essai; p.etape = 'lecture'; p.statut = ''; p.pct = 5;
  afficher();
  const actif = () => photoRecette === p && p.lecture === essai && p.etape === 'lecture';
  let rang = 0;
  const progres = (texte, pct) => {
    if (!actif()) return;
    if (liste.length > 1) { texte = 'Photo ' + (rang + 1) + ' sur ' + liste.length + ' · ' + texte; pct = (rang * 100 + pct) / liste.length; }
    p.statut = texte; p.pct = Math.round(pct);
    const s = document.getElementById('photo-statut'), b = document.getElementById('photo-barre');
    if (s) s.textContent = texte;
    if (b) b.style.width = p.pct + '%';
  };
  try {
    // Photos floues : on prévient avant de lire (0.14.0).
    for (rang = 0; rang < liste.length; rang++) {
      if (liste[rang]._accepte) continue; // déjà vérifiée en l'ajoutant à la pile
      if (!(await accepterNettete(liste[rang], rang, liste.length))) { if (actif()) { p.etape = p.nbPhotos ? 'resultat' : 'choix'; afficher(); } return; }
      if (!actif()) return;
    }
    // ✨ Lecture par l'IA (0.15.0) : toutes les photos d'un coup ; sinon (pas de clé, limite, pas de réseau) le téléphone.
    let parIA = false;
    if (donnees.ia && navigator.onLine !== false) {
      const etatIA = (texte, pct) => { if (!actif()) return; p.statut = texte; p.pct = pct; const st = document.getElementById('photo-statut'), b = document.getElementById('photo-barre');
        if (st) st.textContent = texte; if (b) b.style.width = pct + '%'; };
      p.moteur = 'ia'; afficher(); etatIA(liste.length > 1 ? 'Envoi des ' + liste.length + ' photos à l\'IA…' : 'Envoi de la photo à l\'IA…', 15);
      try {
        const photos = [];
        for (const f of liste) photos.push(await imagePourIA(f));
        if (!actif()) return;
        const t0 = Date.now();
        const tic = () => { const sec = Math.round((Date.now() - t0) / 1000);
          etatIA('Lecture par l\'IA… ' + sec + ' s (jusqu\'à 2 min)', Math.min(95, 45 + Math.round(sec / 2))); };
        tic();
        const minuterie = setInterval(() => { if (!actif()) clearInterval(minuterie); else tic(); }, 1000);
        let r;
        try { r = await appeler('lireRecetteIA', { photos }, undefined, undefined, 130000); } finally { clearInterval(minuterie); }
        if (!actif()) return;
        p.ia = [...(p.ia || []), r.recette];
        p.nbPhotos += liste.length;
        p.fichiersIA = [...(p.fichiersIA || []), ...liste];
        derniereLecture = { quand: new Date().toISOString(), pages: p.pages, ia: p.ia, modele: r.modele, journal: r.journal || [], fichiers: p.fichiersIA };
        parIA = true;
      } catch (e) {
        console.warn('IA', e);
        p.erreurIA = e.message || String(e);
        if (!actif()) return;
        toast(messageErreur(e), 5000);
      }
    }
    for (rang = 0; !parIA && rang < liste.length; rang++) {
      const r = await lireImage(liste[rang], progres, m => { if (actif() && p.moteur !== m) { p.moteur = m; afficher(); } }, { colonnes: true });
      if (!actif()) return; // annulé
      r.nettete = liste[rang]._nettete;
      p.lignes.push(...r.lignes); p.moteur = r.moteur;
      if (r.lignes.some(l => l.trim())) { p.pages.push(pageLue(r)); derniereLecture = { quand: new Date().toISOString(), pages: p.pages, ia: p.ia, erreurIA: p.erreurIA || '', fichiers: p.fichiersIA }; }
      if (r.lignes.length) p.nbPhotos++;
    }
    p.etape = 'resultat';
    afficher();
  } catch (e) {
    console.warn('photo recette', e);
    if (!actif()) return;
    p.etape = p.nbPhotos ? 'resultat' : 'choix';
    afficher();
    toast(e && e.message === 'telechargement' ? 'Module de lecture indisponible (pas de connexion ?).' : 'Lecture de la photo impossible.', 5000);
  }
}

// ------------------------------------------------------------------ Photos du plat (0.9.0)
// Gardées par le script Google dans des fichiers « Ma Popote — Photos » ; ici : en mémoire, puis dans le téléphone (Cache).

const memoPhotos = new Map();   // « ref|taille » -> data:image/…
const demandees = new Set();    // déjà demandées au serveur (pas deux fois)
const CACHE_PHOTOS = 'popote-photos';
const urlCache = (ref, taille) => new URL('photo-cache/' + taille + '/' + encodeURIComponent(ref), location.href).href;
async function garderPhoto(ref, taille, data) {
  try { const c = await caches.open(CACHE_PHOTOS); await c.put(urlCache(ref, taille), new Response(data)); } catch { /* pas de cache : on la redemandera */ }
}
async function photoGardee(ref, taille) {
  try { const c = await caches.open(CACHE_PHOTOS); const r = await c.match(urlCache(ref, taille)); return r ? await r.text() : null; } catch { return null; }
}

/** Image d'une photo de plat : remplie par remplirPhotos() dès qu'elle est connue (vignette 'v' ou grande 'g'). */
function imagePhoto(ref, taille, attrs = {}) {
  const src = memoPhotos.get(ref + '|' + taille) || memoPhotos.get(ref + '|v') || null;
  return h('img', { ...attrs, src, 'data-photo': ref, 'data-taille': taille, class: (attrs.class || '') + (src ? '' : ' en-attente'), decoding: 'async' });
}

function remplirPhotos() {
  const manque = { v: new Set(), g: new Set() };
  for (const img of racine.querySelectorAll('img[data-photo]')) {
    const ref = img.dataset.photo, t = img.dataset.taille === 'g' ? 'g' : 'v';
    const d = memoPhotos.get(ref + '|' + t) || memoPhotos.get(ref + '|v');
    if (d && img.getAttribute('src') !== d) { img.src = d; img.classList.remove('en-attente'); }
    if (!memoPhotos.has(ref + '|' + t) && !demandees.has(ref + '|' + t)) manque[t].add(ref);
  }
  for (const t of ['v', 'g']) if (manque[t].size) chargerPhotos([...manque[t]], t);
}

async function chargerPhotos(refs, taille) {
  refs.forEach(r => demandees.add(r + '|' + taille));
  const reste = [];
  for (const ref of refs) { const d = await photoGardee(ref, taille); if (d) memoPhotos.set(ref + '|' + taille, d); else reste.push(ref); }
  remplirPhotos();
  const paquet = taille === 'g' ? 3 : 40;
  for (let i = 0; i < reste.length; i += paquet) {
    const morceau = reste.slice(i, i + paquet);
    try {
      const rep = await appeler('photos', { cles: morceau, taille });
      for (const [ref, d] of Object.entries(rep.photos || {})) { memoPhotos.set(ref + '|' + taille, d); garderPhoto(ref, taille, d); }
    } catch (e) { console.warn('photos', e); morceau.forEach(r => demandees.delete(r + '|' + taille)); }
    remplirPhotos();
  }
}

/** Image réduite (côté le plus long = largeur), en WebP (JPEG si le téléphone ne sait pas faire du WebP). */
async function reduireImage(fichier, largeur, qualite) {
  const bm = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  const e = Math.min(1, largeur / Math.max(bm.width, bm.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bm.width * e)); c.height = Math.max(1, Math.round(bm.height * e));
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bm, 0, 0, c.width, c.height);
  bm.close && bm.close();
  const d = c.toDataURL('image/webp', qualite);
  return d.startsWith('data:image/webp') ? d : c.toDataURL('image/jpeg', qualite);
}

/** Photo du plat : grande (800 px) et vignette (160 px) pour la liste des recettes. */
async function preparerPhotoPlat(fichier) {
  let grande = await reduireImage(fichier, 800, 0.75);
  if (grande.length > 580000) grande = await reduireImage(fichier, 800, 0.5);
  return { grande, vignette: await reduireImage(fichier, 160, 0.6) };
}

/** Haut de la fiche : photo du plat (📷 / 🖼️ / 🗑️). Envoyée en enregistrant la recette. */
function champPhotoPlat(b) {
  // Scanner (APK) : déjà recadrée et redressée. Sinon : écran de recadrage (4 coins, ↻).
  const garder = async f => {
    try { b.photoNouvelle = await preparerPhotoPlat(f); b.photoEnlevee = false; afficher(); }
    catch (e) { console.warn('photo du plat', e); toast('Cette image ne peut pas être lue.'); }
  };
  const recadrer = f => ouvrirRecadrage(f, garder);
  const choisir = camera => camera && scannerDispo() ? prendrePhoto(garder) : choisirImage(camera, recadrer);
  const apercu = b.photoNouvelle ? h('img', { class: 'apercu-plat', src: b.photoNouvelle.grande, alt: 'Photo du plat' })
    : b.photo && !b.photoEnlevee ? imagePhoto(b.photo, 'g', { class: 'apercu-plat', alt: 'Photo du plat' }) : null;
  return h('div', { class: 'champ-photo-plat' },
    apercu || h('div', { class: 'apercu-plat vide-plat', 'aria-hidden': 'true' }, '🍲'),
    h('div', { class: 'boutons-plat' },
      h('button', { class: 'secondaire petit-bouton', onclick: () => choisir(true) }, apercu ? '📷 Changer la photo' : '📷 Photo du plat'),
      h('button', { class: 'secondaire petit-bouton', 'aria-label': 'Choisir une image du plat', onclick: () => choisir(false) }, '🖼️'),
      apercu ? h('button', { class: 'secondaire petit-bouton', 'aria-label': 'Enlever la photo du plat', onclick: () => { b.photoNouvelle = null; b.photoEnlevee = !!b.photo; afficher(); } }, '🗑️') : null));
}

function ecranPhotoEnGrand() {
  const fermer = () => { photoEnGrand = null; afficher(); };
  return h('div', { class: 'photo-grand', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Photo du plat', onclick: fermer },
    imagePhoto(photoEnGrand, 'g', { alt: 'Photo du plat' }),
    h('button', { class: 'icone fermer-grand', 'aria-label': 'Fermer', onclick: fermer }, '✕'));
}

// ------------------------------------------------------------------ Étapes en cartes (0.9.0)

const etapeDePages = pages => { const l = pages.map(etapeDePage); return { titre: (l.find(e => e.titre) || {}).titre || '', points: l.flatMap(e => e.points) }; };

/** Cartes d'étapes dans la fiche : titre, points (un par ligne), ↑ ↓, 📷 relire cette étape, 🗑️. */
function editeurEtapes(b, cle, titre) {
  b._cartes = b._cartes || {};
  if (!b._cartes[cle]) b._cartes[cle] = lireEtapesGroupees(b[cle]).map(e => ({ titre: e.titre, points: e.points.join('\n') }));
  const cartes = b._cartes[cle];
  const ecrire = () => { b[cle] = texteDesEtapes(cartes.map(c => ({ titre: c.titre, points: c.points.split('\n') }))); };
  const boite = h('div', { class: 'editeur-etapes' });
  const bouger = (i, d) => { const j = i + d; if (j < 0 || j >= cartes.length) return; [cartes[i], cartes[j]] = [cartes[j], cartes[i]]; ecrire(); dessiner(); };
  const petit = (texte, attrs) => h('button', { class: 'secondaire petit-bouton', ...attrs }, texte);
  const carte = (c, i) => h('div', { class: 'carte-etape' },
    h('div', { class: 'tete-carte-etape' },
      h('span', { class: 'num-etape' }, String(i + 1)),
      h('input', { id: 'et-' + cle + '-' + i + '-t', type: 'text', value: c.titre, maxlength: 120, placeholder: 'Titre (ex. Rôtir les carottes)',
        'aria-label': 'Titre de l\'étape ' + (i + 1), oninput: e => { c.titre = e.target.value; ecrire(); } })),
    h('textarea', { id: 'et-' + cle + '-' + i + '-p', rows: Math.min(8, Math.max(2, c.points.split('\n').length + 1)), value: c.points, maxlength: 5000,
      placeholder: 'Un point par ligne', 'aria-label': 'Points de l\'étape ' + (i + 1), oninput: e => { c.points = e.target.value; ecrire(); } }),
    h('div', { class: 'actions-etape' },
      petit('↑', { 'aria-label': 'Monter l\'étape ' + (i + 1), disabled: i === 0, onclick: () => bouger(i, -1) }),
      petit('↓', { 'aria-label': 'Descendre l\'étape ' + (i + 1), disabled: i === cartes.length - 1, onclick: () => bouger(i, 1) }),
      petit('📷 Relire', { 'aria-label': 'Relire l\'étape ' + (i + 1) + ' avec une photo', onclick: () => prendrePhoto(f => relireEtape(b, cle, c, f), { plusieurs: true }) }),
      petit('🖼️', { 'aria-label': 'Relire l\'étape ' + (i + 1) + ' depuis une image', onclick: () => choisirImage(false, f => relireEtape(b, cle, c, f), { plusieurs: true }) }),
      petit('🗑️', { 'aria-label': 'Supprimer l\'étape ' + (i + 1), onclick: () => {
        if ((c.titre.trim() || c.points.trim()) && !confirm('Supprimer l\'étape ' + (i + 1) + ' ?')) return;
        cartes.splice(i, 1); ecrire(); dessiner();
      } })));
  const dessiner = () => boite.replaceChildren(h('div', { class: 'etiquette-champ' }, titre), ...cartes.map(carte),
    h('button', { class: 'secondaire large', onclick: () => {
      cartes.push({ titre: '', points: '' }); ecrire(); dessiner();
      document.getElementById('et-' + cle + '-' + (cartes.length - 1) + '-t')?.focus();
    } }, '＋ Ajouter une étape'));
  dessiner();
  return boite;
}

async function relireEtape(b, cle, c, fichiers) {
  const pages = await lirePages(fichiers);
  if (!pages || brouillon !== b) return;
  const e = etapeDePages(pages);
  if (!e.titre && !e.points.length) { toast('Aucun texte lisible sur cette photo.'); return; }
  if (e.titre) c.titre = e.titre;
  c.points = e.points.join('\n');
  b[cle] = texteDesEtapes(b._cartes[cle].map(x => ({ titre: x.titre, points: x.points.split('\n') })));
  afficher();
}

async function relireIngredients(b, fichiers) {
  const pages = await lirePages(fichiers);
  if (!pages || brouillon !== b) return;
  const a = analyserPages(pages, { connus: motsConnus(donnees.recettes) });
  const r = ajouterIngredients(b.ingredients, a.ingredients);
  b.aVerifier = [...new Set([...(b.aVerifier || []), ...(a.aVerifier || [])])];
  const avant = (b.restes || []).length;
  b.restes = [...new Set([...(b.restes || []), ...(a.restes || [])])];
  if (r.ajoutes) b.ingredients = r.texte;
  nettoyerRestes(b);
  if (!r.ajoutes && b.restes.length === avant) { toast('Aucun ingrédient manquant trouvé sur cette photo.', 4000); return; }
  afficher();
}

/** Restes déjà dans la liste (écrits à la main ou ajoutés) : plus proposés. */
function nettoyerRestes(b) {
  const deja = lireIngredients(b.ingredients || '');
  b.restes = (b.restes || []).filter(t => !deja.some(i => memeArticle(i.nom, t)));
}

/** ⚠️ (0.14.0) : lignes dont une quantité mal lue a été devinée ; une ligne disparaît d'ici dès qu'on la change. */
function aVerifierLus(b) {
  const tout = String(b.ingredients || '') + '\n' + String(b.preparation || '');
  const v = (b.aVerifier || []).filter(l => tout.includes(l));
  if (!v.length) return null;
  return h('div', { class: 'avis-verifier' },
    h('p', { class: 'petit' }, v.length > 1 ? '⚠️ Quantités mal lues sur la photo, à vérifier :' : '⚠️ Quantité mal lue sur la photo, à vérifier :'),
    h('ul', {}, ...v.map(l => h('li', { class: 'petit' }, l.length > 90 ? l.slice(0, 90) + '…' : l))));
}

/** « Lu mais pas utilisé » : textes lus sur la photo que l'app n'a pas placés ; un toucher l'ajoute aux ingrédients. */
function restesLus(b) {
  nettoyerRestes(b);
  const outils = derniereLecture ? h('button', { class: 'lien-diagnostic', onclick: envoyerDiagnostic }, '📤 Envoyer la lecture pour vérification') : null;
  if (!b.restes.length) return outils;
  return h('div', { class: 'restes-lus' },
    h('p', { class: 'petit' }, 'Lu mais pas utilisé (touche pour ajouter) :'),
    h('div', { class: 'puces-restes' }, ...b.restes.map(t => h('button', { class: 'puce-reste', onclick: () => {
      b.ingredients = [String(b.ingredients || '').replace(/\s+$/, ''), t].filter(Boolean).join('\n');
      b.restes = b.restes.filter(x => x !== t);
      afficher();
    } }, '＋ ' + t))),
    outils);
}

// ------------------------------------------------------------------ Lecture d'une ou plusieurs photos (par-dessus la fenêtre)

/** Lit les images -> [{ lignes, boites }], ou null (annulé, erreur ou rien de lisible). */
async function lirePages(fichiers) {
  const liste = Array.isArray(fichiers) ? fichiers : [fichiers];
  const moi = lecture = { statut: '', pct: 5, moteur: '' };
  afficher();
  const actif = () => lecture === moi;
  let rang = 0;
  const progres = (texte, pct) => {
    if (!actif()) return;
    if (liste.length > 1) { texte = 'Photo ' + (rang + 1) + ' sur ' + liste.length + ' · ' + texte; pct = (rang * 100 + pct) / liste.length; }
    moi.statut = texte; moi.pct = Math.round(pct);
    const s = document.getElementById('lecture-statut'), b = document.getElementById('lecture-barre');
    if (s) s.textContent = texte;
    if (b) b.style.width = moi.pct + '%';
  };
  const pages = [];
  try {
    for (rang = 0; rang < liste.length; rang++) {
      if (!(await accepterNettete(liste[rang], rang, liste.length))) { if (actif()) { lecture = null; afficher(); } return null; }
      if (!actif()) return null;
      const r = await lireImage(liste[rang], progres, m => { if (actif() && moi.moteur !== m) { moi.moteur = m; afficher(); } }, { colonnes: true });
      if (!actif()) return null;
      r.nettete = liste[rang]._nettete;
      if (r.lignes.some(l => l.trim())) pages.push(pageLue(r));
    }
  } catch (e) {
    console.warn('lecture', e);
    if (actif()) { lecture = null; afficher(); toast(e && e.message === 'telechargement' ? 'Module de lecture indisponible (pas de connexion ?).' : 'Lecture de la photo impossible.', 5000); }
    return null;
  }
  if (!actif()) return null;
  lecture = null;
  afficher();
  if (!pages.length) { toast('Aucun texte lisible sur cette image. Essaie une photo plus nette, bien éclairée.', 5000); return null; }
  derniereLecture = { quand: new Date().toISOString(), pages };
  return pages;
}

/** Ce qu'on garde d'une lecture : texte, lignes et mots avec leur position (et la couleur du fond), moteur. */
const pageLue = r => {
  const p = { lignes: r.lignes, boites: r.boites || [], mots: r.mots || [], bandes: r.bandes || [], largeur: r.largeur || 0, hauteur: r.hauteur || 0, moteur: r.moteur || '', nettete: r.nettete == null ? null : Math.round(r.nettete) };
  if (r.fichier) Object.defineProperty(p, 'fichier', { value: r.fichier, enumerable: false });
  return p;
};

/** Photo pour l'IA (0.15.0) : JPEG 1600 px (côté le plus long). -> { data (base64), mime }. */
async function imagePourIA(fichier) {
  const bm = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
  const e = Math.min(1, 1600 / Math.max(bm.width, bm.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bm.width * e)); c.height = Math.max(1, Math.round(bm.height * e));
  const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(bm, 0, 0, c.width, c.height);
  bm.close && bm.close();
  const d = c.toDataURL('image/jpeg', 0.85);
  c.width = c.height = 0;
  return { data: d.slice(d.indexOf(',') + 1), mime: 'image/jpeg' };
}

/** Recette lue par l'IA -> même forme qu'analyserPages. */
function recetteDeIA(r) {
  const connus = motsConnus(donnees.recettes);
  // Renvois vers une note en bas de fiche (« roses** », « *Cuire… ») : les astérisques sont enlevés (0.16.1).
  const sansRenvoi = s => s.replace(/(\S)\*{1,3}(?=[\s.,;:!?)»]|$)/g, '$1').replace(/^\*{1,3}\s*/, '');
  const t = v => corrigerTexte(sansRenvoi(String(v == null ? '' : v).trim()), connus);
  return { nom: t(r.nom), portions: t(r.portions).replace(/\s*portions?$/i, ''), total: t(r.total), four: t(r.four), prep: '', cuisson: '', notes: '',
    ingredients: (r.ingredients || []).map(t).filter(Boolean).join('\n'),
    preparation: texteDesEtapes((r.etapes || []).map(e => { const titre = t(e.titre), points = (e.points || []).map(t).filter(Boolean);
      // Étape sans titre sur la fiche : l'IA recopie parfois la phrase dans le titre.
      return { titre: points.length === 1 && points[0] === titre ? '' : titre, points }; })),
    aVerifier: (r.aVerifier || []).map(t).filter(Boolean), restes: [], etapesCuisson: '' };
}

/** Lecture du téléphone (ou null) + lectures de l'IA : une seule recette (seulement les ingrédients qui manquent). */
function combinerIA(base, ias) {
  let a = base || { nom: '', portions: '', total: '', four: '', prep: '', cuisson: '', notes: '', ingredients: '', preparation: '', aVerifier: [], restes: [], etapesCuisson: '' };
  for (const brut of ias || []) {
    const r = recetteDeIA(brut);
    a = { ...a, nom: a.nom || r.nom, portions: a.portions || r.portions, total: a.total || r.total, four: a.four || r.four,
      ingredients: ajouterIngredients(a.ingredients, r.ingredients).texte,
      // Même page relue : ses étapes (blocs « # Titre » + points) ne sont pas ajoutées une 2e fois.
      preparation: [a.preparation, ...r.preparation.split(/\n(?=#)/).filter(b => b.trim() && !(a.preparation || '').includes(b.trim()))].filter(Boolean).join('\n'),
      aVerifier: [...new Set([...(a.aVerifier || []), ...r.aVerifier])] };
  }
  return a;
}

/** Photo floue (0.14.0) : on prévient avant de lire. -> true = lire, false = arrêter (pour la reprendre). */
async function accepterNettete(fichier, rang, nb) {
  const n = await mesurerNettete(fichier);
  fichier._nettete = n;
  if (n == null || n >= SEUIL_FLOU) return true;
  return confirm((nb > 1 ? 'La photo ' + (rang + 1) : 'La photo') + ' semble floue : la lecture risque d\'être mauvaise.\n\n'
    + 'OK : la lire quand même\nAnnuler : arrêter pour la reprendre (bien à plat, bonne lumière, sans bouger)');
}

/** 📤 : la dernière lecture (texte, positions et photo réduite à 1600 px) dans le fichier des photos, pour vérifier la lecture. */
async function envoyerDiagnostic() {
  if (!derniereLecture) return;
  toast('Envoi de la lecture…', 2500);
  const rond = o => ({ ...o, g: Math.round(o.g), d: Math.round(o.d), h: Math.round(o.h), b: Math.round(o.b) });
  const pages = [];
  for (const p of derniereLecture.pages) {
    let photo = '';
    if (p.fichier) { try { photo = await reduireImage(p.fichier, 1600, 0.7); } catch (e) { console.warn('photo diagnostic', e); } }
    pages.push({ ...p, boites: p.boites.map(rond), mots: p.mots.map(rond), bandes: p.bandes.map(rond), photo });
  }
  const photosIA = [];
  for (const f of derniereLecture.fichiers || []) { try { photosIA.push(await reduireImage(f, 1600, 0.7)); } catch (e) { console.warn('photo diagnostic', e); } }
  const texte = JSON.stringify({ quand: derniereLecture.quand, version: VERSION_APP, pages, ia: derniereLecture.ia || null, modele: derniereLecture.modele || '', journal: derniereLecture.journal || [], erreurIA: derniereLecture.erreurIA || '', photosIA });
  const ok = await action('diagnostic', { donnees: texte, par: config.moi });
  if (ok) toast('Lecture envoyée. Tu peux le dire à Claude.', 4000);
}

function ecranLecture() {
  const l = lecture;
  return h('div', { class: 'fond fond-lecture' },
    h('section', { class: 'feuille', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Lecture de la photo' },
      h('h2', {}, 'Lecture de la photo'),
      h('div', { class: 'lecture-photo' }, h('div', { class: 'logo' }, '🔎'),
        h('p', { id: 'lecture-statut', class: 'petit centre' }, l.statut || 'Préparation de l\'image…'),
        h('div', { class: 'barre-photo' }, h('span', { id: 'lecture-barre', style: 'width:' + (l.pct || 5) + '%' })),
        l.moteur ? h('p', { class: 'petit centre' }, MOTEURS[l.moteur]) : null,
        l.moteur === 'secours' ? h('p', { class: 'petit centre' }, 'La première fois, l\'app télécharge le module de lecture (environ 10 Mo). Ensuite, c\'est plus rapide.') : null),
      h('button', { class: 'secondaire large', onclick: () => { lecture = null; afficher(); } }, 'Annuler')));
}

// ------------------------------------------------------------------ Nouvelle recette : depuis des photos ou à la main

const choixLigne = (icone, titre, texte, faire) => h('button', { class: 'carte carte-circulaire choix-ligne', onclick: faire },
  h('span', { class: 'logo-recette', 'aria-hidden': 'true' }, icone),
  h('span', { class: 'carte-texte' }, h('span', { class: 'nom-article' }, titre), h('span', { class: 'petit' }, texte)),
  h('span', { class: 'fleche' }, '›'));

function ecranNouvelleRecette() {
  const fermer = () => { fenetre = null; afficher(); };
  const cat = categorieFiltre === '-' ? '' : categorieFiltre;
  return h('div', { class: 'fond', onclick: e => { if (e.target === e.currentTarget) fermer(); } },
    h('section', { class: 'feuille', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'feuille-entete' }, h('h2', {}, 'Nouvelle recette'), h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      h('div', { class: 'choix-recette' },
        choixLigne('📷', 'Depuis des photos', 'Recto et verso de la fiche, un livre, une capture d\'écran : toutes les photos d\'un coup.', () => {
          photoRecette = { etape: 'choix', lignes: [], pages: [], nbPhotos: 0 }; fenetre = 'photo-recette'; afficher();
        }),
        choixLigne('✍️', 'Écrire à la main', 'Une fiche vide à remplir.', () => { brouillon = { ...nouvelleRecette(), categorie: cat }; fenetre = 'recette'; afficher(); })),
      h('p', { class: 'petit' }, '🔒 Le texte est lu sur ce téléphone. Seule la photo du plat est gardée (dans ta feuille Google).')));
}


// ------------------------------------------------------------------ Scanner (APK 0.5.0) et recadrage (0.10.0)

/** 📷 : le scanner de Google dans l'APK (trouve les bords, redresse, plusieurs pages), sinon l'appareil photo. */
async function prendrePhoto(traiter, { plusieurs = false } = {}) {
  if (!scannerDispo()) { choisirImage(true, traiter, { plusieurs }); return; }
  try {
    const f = await scanner(plusieurs ? 10 : 1);
    if (f.length) traiter(plusieurs ? f : f[0]);
  } catch (e) {
    console.warn('scanner', e);
    choisirImage(true, traiter, { plusieurs }); // scanner indisponible (services Google) : appareil photo
  }
}

/** Écran de recadrage : 4 coins à placer sur les bords de la photo, ↻ pour tourner ; la photo est redressée. */
async function ouvrirRecadrage(fichier, fini) {
  try {
    const bm = await createImageBitmap(fichier, { imageOrientation: 'from-image' });
    recadrage = { bm, coins: [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]], fini };
    afficher();
  } catch (e) { console.warn('recadrage', e); toast('Cette image ne peut pas être lue.'); }
}

/** Tourne l'image d'un quart de tour (sens des aiguilles). */
function tournerImage(bm) {
  const c = document.createElement('canvas'); c.width = bm.height; c.height = bm.width;
  const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(bm, 0, 0);
  return c;
}

function ecranRecadrage() {
  const r = recadrage;
  const W = r.bm.width, H = r.bm.height;
  const zone = h('div', { class: 'zone-recadrage' });
  const toile = h('canvas', { class: 'toile-recadrage' });
  toile.width = W; toile.height = H;
  toile.getContext('2d').drawImage(r.bm, 0, 0);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.classList.add('cadre-recadrage');
  const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  svg.append(poly);
  const poignees = r.coins.map((c, i) => h('span', { class: 'coin-recadrage', role: 'slider', 'aria-label': ['Coin en haut à gauche', 'Coin en haut à droite', 'Coin en bas à droite', 'Coin en bas à gauche'][i] }));
  const placer = () => {
    poly.setAttribute('points', r.coins.map(([x, y]) => (x * 100) + ',' + (y * 100)).join(' '));
    poignees.forEach((p, i) => { p.style.left = (r.coins[i][0] * 100) + '%'; p.style.top = (r.coins[i][1] * 100) + '%'; });
  };
  poignees.forEach((p, i) => p.addEventListener('pointerdown', e => {
    e.preventDefault();
    p.setPointerCapture(e.pointerId);
    const bouger = ev => {
      const b = zone.getBoundingClientRect();
      r.coins[i] = [Math.max(0, Math.min(1, (ev.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (ev.clientY - b.top) / b.height))];
      placer();
    };
    const fin = () => { p.removeEventListener('pointermove', bouger); p.removeEventListener('pointerup', fin); p.removeEventListener('pointercancel', fin); };
    p.addEventListener('pointermove', bouger); p.addEventListener('pointerup', fin); p.addEventListener('pointercancel', fin);
  }));
  zone.append(toile, svg, ...poignees);
  placer();
  const fermer = () => { recadrage = null; afficher(); };
  return h('div', { class: 'fond-recadrage', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Recadrer la photo' },
    h('p', { class: 'aide-recadrage' }, 'Place les 4 coins sur les bords de la photo du plat.'),
    zone,
    h('div', { class: 'boutons-recadrage' },
      h('button', { class: 'secondaire', onclick: fermer }, 'Annuler'),
      h('button', { class: 'secondaire', 'aria-label': 'Tourner d\'un quart de tour', onclick: async () => {
        const c = tournerImage(r.bm);
        const nb = await createImageBitmap(c); c.width = c.height = 0;
        r.bm.close && r.bm.close(); r.bm = nb;
        r.coins = r.coins.map(([x, y]) => [1 - y, x]); r.coins = [r.coins[3], r.coins[0], r.coins[1], r.coins[2]];
        afficher();
      } }, '↻ Tourner'),
      h('button', { class: 'principal', onclick: async () => {
        const c = redresser(r.bm, r.coins);
        const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.92));
        c.width = c.height = 0;
        r.bm.close && r.bm.close();
        recadrage = null; afficher();
        r.fini(new File([blob], 'plat.jpg', { type: 'image/jpeg' }));
      } }, '✔ Valider')));
}

/** Coins (fractions) -> image droite (perspective corrigée), au plus 1600 px. */
function redresser(bm, coins) {
  const P = coins.map(([x, y]) => [x * bm.width, y * bm.height]);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let w = Math.max(dist(P[0], P[1]), dist(P[3], P[2])), hh = Math.max(dist(P[0], P[3]), dist(P[1], P[2]));
  const e = Math.min(1, 1600 / Math.max(w, hh)); w = Math.max(1, Math.round(w * e)); hh = Math.max(1, Math.round(hh * e));
  const Hm = homographie([[0, 0], [w, 0], [w, hh], [0, hh]], P);
  const src = document.createElement('canvas'); src.width = bm.width; src.height = bm.height;
  const sx = src.getContext('2d', { willReadFrequently: true }); sx.drawImage(bm, 0, 0);
  const sp = sx.getImageData(0, 0, bm.width, bm.height).data;
  src.width = src.height = 0;
  const out = document.createElement('canvas'); out.width = w; out.height = hh;
  const ox = out.getContext('2d'); const img = ox.createImageData(w, hh); const op = img.data;
  for (let v = 0; v < hh; v++) for (let u = 0; u < w; u++) {
    const z = Hm[6] * u + Hm[7] * v + 1;
    const x = Math.min(bm.width - 1, Math.max(0, Math.round((Hm[0] * u + Hm[1] * v + Hm[2]) / z)));
    const y = Math.min(bm.height - 1, Math.max(0, Math.round((Hm[3] * u + Hm[4] * v + Hm[5]) / z)));
    const i = (y * bm.width + x) * 4, o = (v * w + u) * 4;
    op[o] = sp[i]; op[o + 1] = sp[i + 1]; op[o + 2] = sp[i + 2]; op[o + 3] = 255;
  }
  ox.putImageData(img, 0, 0);
  return out;
}

/** Homographie qui envoie 4 points de (de) sur 4 points de (vers) : 8 coefficients (h22 = 1). */
function homographie(de, vers) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = de[i], [X, Y] = vers[i];
    A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); B.push(X);
    A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); B.push(Y);
  }
  // Élimination de Gauss.
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = 0; r < 8; r++) if (r !== c) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      B[r] -= f * B[c];
    }
  }
  return B.map((b, i) => b / A[i][i]);
}

// ------------------------------------------------------------------ actions

// Changements faits sur ce téléphone : une liste relue du serveur pendant l'un d'eux est périmée (on la jette).
let actionsEnCours = 0, versionLocale = 0;

async function action(nom, params, succes) {
  actionsEnCours++;
  try {
    const rep = await appeler(nom, params);
    if (succes) succes(rep);
    cache.set(donnees);
    afficher();
    return rep;
  } catch (e) {
    // Déjà retiré (par l'autre téléphone, ou deux touchers rapides) : c'est ce qu'on voulait.
    if (nom === 'supprimer' && String(e && e.message || e) === 'article-introuvable') return { ok: true };
    toast(messageErreur(e), 5000);
    return null;
  } finally {
    actionsEnCours--;
    versionLocale++;
  }
}

async function ajouter(article) {
  const temp = { id: 'tmp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7), recherche: '', magasin: '', prix: '', itemId: '', image: '', quantite: '', ajouteLe: new Date().toISOString(),
    ...article, ajoutePar: config.moi, coche: false, temporaire: true };
  donnees.liste.push(temp);
  afficher();
  const rep = await action('ajouter', { ...article, par: config.moi }, r => {
    const i = donnees.liste.indexOf(temp);
    if (i >= 0) donnees.liste[i] = r.article;
  });
  if (!rep) { donnees.liste = donnees.liste.filter(a => a !== temp); afficher(); }
  // Retiré pendant que l'ajout se faisait : on l'enlève maintenant que le serveur lui a donné un numéro.
  else if (temp.aRetirer && rep.article) await action('supprimer', { id: rep.article.id, par: config.moi });
  return rep;
}

function ajouterTexte() {
  const nom = saisie.trim();
  if (!nom) { toast('Écris le nom de l\'article.'); return; }
  saisie = '';
  ajouter({ nom, magasin: magasinSaisie });
}

const estDansListe = r => donnees.liste.some(a => a.itemId === r.itemId && !a.coche);

/** Toucher un article de circulaire : l'ajoute, ou propose de le retirer s'il est déjà dans la liste. */
function ajouterRabais(r) {
  const deja = donnees.liste.find(a => a.itemId === r.itemId && !a.coche);
  if (deja) {
    if (confirm('Retirer « ' + deja.nom + ' » de la liste ?')) supprimer(deja);
    return;
  }
  ajouter({ nom: r.titre, recherche: rechercheParDefaut(r.nom), magasin: r.magasin, prix: r.prix || '', itemId: r.itemId, image: r.image || '' });
}

async function cocher(a, coche) {
  a.coche = coche;
  afficher();
  const rep = await action('cocher', { id: a.id, coche });
  if (!rep) { a.coche = !coche; afficher(); }
}

async function supprimer(a) {
  detailId = null;
  donnees.liste = donnees.liste.filter(x => x !== a);
  afficher();
  if (a.temporaire) { a.aRetirer = true; return; } // ajout pas encore fini : ajouter() le retirera ensuite
  const rep = await action('supprimer', { id: a.id, par: config.moi });
  if (!rep) charger();
}

async function viderCoches() {
  const n = donnees.liste.filter(a => a.coche).length;
  if (!n || !confirm('Retirer les ' + n + ' articles cochés de la liste ?')) return;
  donnees.liste = donnees.liste.filter(a => !a.coche);
  afficher();
  if (!(await action('viderCoches', { par: config.moi }))) charger();
}

/** Opérations qui relisent les circulaires (jusqu'à une minute) : magasin, code postal, relire. */
async function relecture(texte, nom, params) {
  if (occupe) return;
  occupe = texte;
  afficher();
  try {
    const rep = await appeler(nom, params);
    await appliquerListe(rep);
  } catch (e) {
    toast(messageErreur(e), 6000);
    charger();
  } finally {
    occupe = '';
    afficher();
  }
}

function changerMagasin(m, actif) {
  m.actif = actif;
  relecture((actif ? 'Lecture des circulaires de ' : 'Retrait des circulaires de ') + m.nom + '…', 'magasin', { merchantId: m.merchantId, actif });
}

function changerCodePostal(valeur) {
  const code = String(valeur || '').toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(code)) { toast('Code postal non reconnu (ex. J5T 0C3).'); return; }
  if (code === donnees.codePostal) { toast('C\'est déjà ce code postal.'); return; }
  relecture('Recherche des circulaires pour ' + code.replace(/^(...)(...)$/, '$1 $2') + '…', 'codePostal', { code });
}

/** Clé Gemini (0.15.0) : envoyée au script, qui la garde ; '' = l'enlever. */
async function changerCleIA(valeur) {
  const cle = String(valeur || '').trim();
  if (!cle && donnees.ia && !confirm('Enlever la clé Gemini ? Les photos de recettes seront lues par le téléphone.')) return;
  if (!cle && !donnees.ia) { toast('Colle d\'abord la clé.'); return; }
  await action('cleIA', { cle }, rep => { donnees.ia = !!rep.ia; });
}

function actualiser() { relecture('Lecture des circulaires…', 'actualiser', {}); }

// ------------------------------------------------------------------ chargement

async function appliquerListe(rep) {
  const { ok, ...reste } = rep;
  donnees = { ...donnees, ...reste };
  cache.set(donnees);
  const brut = cacheRabais.get();
  if (!brut || brut.maj !== rep.maj) {
    const r = await appeler('rabais');
    cacheRabais.set({ maj: r.maj, rabais: r.rabais });
  }
  construireRabais();
}

async function charger() {
  if (!config.configure || chargement) return;
  chargement = true;
  const tourner = oui => document.querySelectorAll('[aria-label="Actualiser"]').forEach(b => b.classList.toggle('tourne', oui));
  tourner(true);
  const signature = () => JSON.stringify([donnees.liste, donnees.circulaires, donnees.magasins, donnees.codePostal, donnees.luLe,
    donnees.erreurLecture, donnees.utilisateurs, donnees.recettes, (cacheRabais.get() || {}).maj]);
  const avant = signature();
  const version = versionLocale;
  try {
    if (actionsEnCours) { setTimeout(charger, 2000); return; }
    const rep = await appeler('liste');
    if (actionsEnCours || version !== versionLocale) { setTimeout(charger, 2000); return; }
    const temporaires = donnees.liste.filter(a => a.temporaire);
    await appliquerListe(rep);
    donnees.liste.push(...temporaires);
  } catch (e) {
    toast(messageErreur(e), 5000);
  } finally {
    chargement = false;
    tourner(false);
    if (signature() !== avant) afficher(); // rien de changé : l'écran reste tel quel (plus rapide, pas de clignotement)
  }
}

function demarrer() {
  const inv = lireInvitation(location.hash);
  const code = codeInvitation(location.hash);
  if (location.hash) history.replaceState(null, '', location.pathname);
  // Sur Android dans Chrome, le lien d'invitation propose d'abord l'app (APK).
  if (inv && estAndroidNavigateur()) invitationRecue = { inv, code };
  construireRabais();
  afficher();
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installation = e; });
  if (inv && !invitationRecue) connecter(inv);
  else if (config.configure) charger();
  // Dans l'APK : bouton Retour, liens epicerie://rejoindre?invite=…, nouvel APK publié.
  brancherAndroid({
    retour: () => fermerDessus(),
    lien: url => { const i = lireInvitation(url); if (i) connecter(i); }
  });
  versionApk().then(v => { apkInstalle = v; return nouvelApk(); }).then(n => { if (n) { apkNouveau = n; afficher(); } });

  window.addEventListener('online', charger);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') charger(); });
  // Liste partagée : relire de temps en temps pendant que l'app est ouverte.
  setInterval(() => { if (document.visibilityState === 'visible' && !detailId && !fenetre && !occupe) charger(); }, 60000);
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && (fenetre || detailId || flyerOuvert)) fermerDessus(); });
}

demarrer();
