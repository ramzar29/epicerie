// Épicerie — interface : Liste d'épicerie, Circulaires, Réglages.
import { config, cache, cacheRabais, appeler, lienInvitation, lireInvitation } from './api.js';
import { mots, separerNom, rechercheParDefaut, indexer, correspond, normaliser } from './recherche.js';
import qrcode from './qrcode.js';
import { analyserPrix, textePrix, textePrixCourt, moinsCher, trierParPrix, meilleurComparable } from './prix.js';
import { estNatif, estAndroidNavigateur, lienOuvrirApp, brancherAndroid, versionApk, nouvelApk, LIEN_APK } from './android.js';

const VERSION_APP = 'Épicerie · v0.3.1';
const racine = document.getElementById('app');

let donnees = { liste: [], magasins: [], circulaires: [], codePostal: '', maj: '', luLe: '', erreurLecture: '', utilisateurs: [], ...(cache.get() || {}) };
let rabais = [];           // articles des circulaires (objets enrichis, voir construireRabais)
let chargement = false;
let occupe = '';           // texte d'une longue opération en cours (lecture des circulaires)
let onglet = config.onglet === 'circulaires' ? 'circulaires' : 'liste';
let quand = 'cours';       // Circulaires : 'cours' (en cours) ou 'venir' (à venir)
let texteRecherche = '';   // Circulaires : recherche
let flyerOuvert = null;    // id de la circulaire ouverte
let vueFlyer = 'pages'; // 'articles' | 'pages'
let seulementChangements = false; // circulaire à venir : seulement nouveaux et baisses
let detailId = null;       // article de la liste ouvert
let fenetre = null;        // 'reglages' | 'qr' | null
let zoom = null;           // page agrandie : { flyerId, index }
let zoomEtat = { s: 1, tx: 0, ty: 0 }; // agrandissement et déplacement de la page agrandie
let zoomDepart = null; // ouverture en pinçant : { s (largeur voulue en px), x, y (doigts), fx, fy (point de la page) }
let nbCartes = 40;         // onglet Articles : cartes affichées (on en ajoute en faisant défiler)
let saisie = '';           // case « Ajouter un article »
let magasinSaisie = '';    // épicerie choisie pour l'ajout ('' = n'importe laquelle)
let installation = null;   // événement beforeinstallprompt (bouton Installer l'app)
let invitationRecue = null; // lien d'invitation ouvert dans Chrome sur Android : { inv, code } -> écran « Rejoindre »
let apkNouveau = null;     // nouvel APK publié : { version }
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
  if (m === 'nom-manquant') return 'Écris le nom de l\'article.';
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

// ------------------------------------------------------------------ Page agrandie (zoom)

/**
 * Page en plein écran : deux doigts pour agrandir, un doigt pour déplacer, toucher deux fois pour agrandir/réduire.
 * Toucher un article l'ajoute (ou propose de le retirer), comme dans la liste des pages. Une image plus fine est
 * ajoutée par-dessus dès qu'on agrandit.
 */
function ecranZoom() {
  const c = circulairesParId().get(zoom.flyerId);
  const pages = (c && c.pages) || [];
  const p = pages[zoom.index];
  if (!p) { zoom = null; return null; }
  const articles = rabais.filter(r => r.flyerId === c.flyerId);
  const base = pageEnTuiles(c, p, articles, { prefixe: 'zoom|' });
  const contenu = h('div', { class: 'zoom-contenu' }, base);
  const scene = h('div', { class: 'zoom-scene' }, contenu);
  let fine = null;
  const ajouterFine = () => {
    if (fine || zoomEtat.s < 1.4) return;
    fine = pageEnTuiles(c, p, [], { qualite: 2.5, prefixe: 'zoom|' });
    if (fine) { fine.classList.add('zoom-fine'); contenu.append(fine); }
    else fine = true;
  };
  const borner = () => {
    const W = scene.clientWidth, H = scene.clientHeight;
    const cw = contenu.offsetWidth * zoomEtat.s, ch = contenu.offsetHeight * zoomEtat.s;
    zoomEtat.tx = cw <= W ? (W - cw) / 2 : Math.min(0, Math.max(W - cw, zoomEtat.tx));
    zoomEtat.ty = ch <= H ? (H - ch) / 2 : Math.min(0, Math.max(H - ch, zoomEtat.ty));
  };
  const appliquer = () => {
    borner();
    contenu.style.transform = `translate(${zoomEtat.tx}px, ${zoomEtat.ty}px) scale(${zoomEtat.s})`;
    ajouterFine();
  };
  // Agrandir de facteur f autour du point (x, y) de l'écran.
  const agrandir = (s, x, y) => {
    s = Math.min(6, Math.max(1, s));
    const px = (x - zoomEtat.tx) / zoomEtat.s, py = (y - zoomEtat.ty) / zoomEtat.s;
    zoomEtat = { s, tx: x - px * s, ty: y - py * s };
    appliquer();
  };

  // Gestes : événements tactiles pour les doigts (les plus fiables dans l'app Android), pointer pour la souris.
  const doigts = new Map();
  let depart = null, glisse = false, pince = false, minuterie = null, dernierTap = null;
  const point = e => { const r = scene.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const noter = () => {
    const pts = [...doigts.values()];
    depart = { ...zoomEtat, pts };
  };
  const poser = (id, q) => {
    if (!doigts.size) { glisse = false; pince = false; }
    doigts.set(id, q);
    noter();
  };
  const lever = id => {
    if (!doigts.delete(id)) return;
    noter();
    // Rapetissée à deux doigts jusqu'à la taille normale : on revient à la liste des pages.
    if (!doigts.size && pince && zoomEtat.s <= 1.05) fermer();
  };
  scene.addEventListener('touchstart', e => { for (const t of e.changedTouches) poser(t.identifier, point(t)); }, { passive: true });
  scene.addEventListener('touchmove', e => {
    e.preventDefault();
    let vu = false;
    for (const t of e.changedTouches) if (doigts.has(t.identifier)) { doigts.set(t.identifier, point(t)); vu = true; }
    if (vu) bouger();
  }, { passive: false });
  scene.addEventListener('touchend', e => { for (const t of e.changedTouches) lever(t.identifier); });
  scene.addEventListener('touchcancel', e => { for (const t of e.changedTouches) lever(t.identifier); });
  scene.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') poser('souris', point(e)); });
  scene.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && doigts.has('souris')) { doigts.set('souris', point(e)); bouger(); } });
  scene.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') lever('souris'); });
  scene.addEventListener('dragstart', e => e.preventDefault());
  function bouger() {
    if (!depart) return;
    const pts = [...doigts.values()];
    if (pts.length === 1 && depart.pts.length === 1) {
      const dx = pts[0].x - depart.pts[0].x, dy = pts[0].y - depart.pts[0].y;
      if (!glisse && Math.hypot(dx, dy) < 8) return;
      glisse = true;
      zoomEtat = { s: depart.s, tx: depart.tx + dx, ty: depart.ty + dy };
      appliquer();
    } else if (pts.length >= 2 && depart.pts.length >= 2) {
      glisse = true; pince = true;
      const d0 = Math.hypot(depart.pts[0].x - depart.pts[1].x, depart.pts[0].y - depart.pts[1].y) || 1;
      const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const m0 = { x: (depart.pts[0].x + depart.pts[1].x) / 2, y: (depart.pts[0].y + depart.pts[1].y) / 2 };
      const m = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      const s = Math.min(6, Math.max(1, depart.s * d / d0));
      const px = (m0.x - depart.tx) / depart.s, py = (m0.y - depart.ty) / depart.s;
      zoomEtat = { s, tx: m.x - px * s, ty: m.y - py * s };
      appliquer();
    }
  }
  scene.addEventListener('wheel', e => { e.preventDefault(); const q = point(e); agrandir(zoomEtat.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2), q.x, q.y); }, { passive: false });
  // Toucher : on attend un instant pour savoir si c'est un double toucher (agrandir) ou un toucher simple (article).
  scene.addEventListener('click', e => {
    e.stopPropagation(); e.preventDefault();
    if (glisse) return;
    const q = point(e);
    if (minuterie && dernierTap && Math.hypot(q.x - dernierTap.x, q.y - dernierTap.y) < 40) {
      clearTimeout(minuterie); minuterie = null; dernierTap = null;
      if (zoomEtat.s > 1.3) agrandir(1, q.x, q.y); else agrandir(2.5, q.x, q.y);
      return;
    }
    const zone = e.target.closest && e.target.closest('.zone-article');
    dernierTap = q;
    clearTimeout(minuterie);
    minuterie = setTimeout(() => { minuterie = null; dernierTap = null; if (zone && zone._rabais) ajouterRabais(zone._rabais); }, 280);
  }, true);

  const aller = i => { zoom = { flyerId: c.flyerId, index: i }; zoomEtat = { s: 1, tx: 0, ty: 0 }; afficher(); };
  function fermer() { zoom = null; afficher(); }
  const ecran = h('div', { class: 'zoom', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Page ' + p.page + ' agrandie' },
    h('div', { class: 'zoom-barre' },
      h('button', { class: 'icone', 'aria-label': 'Page précédente', disabled: zoom.index === 0, onclick: () => aller(zoom.index - 1) }, '‹'),
      h('span', {}, 'Page ' + (zoom.index + 1) + ' / ' + pages.length),
      h('button', { class: 'icone', 'aria-label': 'Page suivante', disabled: zoom.index >= pages.length - 1, onclick: () => aller(zoom.index + 1) }, '›'),
      h('button', { class: 'icone', 'aria-label': 'Réduire', onclick: () => agrandir(zoomEtat.s / 1.5, scene.clientWidth / 2, scene.clientHeight / 2) }, '−'),
      h('button', { class: 'icone', 'aria-label': 'Agrandir', onclick: () => agrandir(zoomEtat.s * 1.5, scene.clientWidth / 2, scene.clientHeight / 2) }, '+'),
      h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
    scene);
  requestAnimationFrame(() => {
    // Ouverte en pinçant une page de la liste : même grandeur à l'écran, même endroit sous les doigts.
    const d = zoomDepart;
    zoomDepart = null;
    if (d && contenu.offsetWidth) {
      const r = scene.getBoundingClientRect();
      const s = Math.min(6, Math.max(1, d.s / contenu.offsetWidth));
      zoomEtat = { s, tx: d.x - r.left - d.fx * contenu.offsetWidth * s, ty: d.y - r.top - d.fy * contenu.offsetHeight * s };
    }
    appliquer();
  });
  return ecran;
}

// Couleur du contour des articles déjà dans la liste (réglage de ce téléphone).
const COULEURS = [['Bleu', '#0057ff'], ['Rose', '#ff1f8f'], ['Violet', '#7a2cff'], ['Noir', '#111111'], ['Orange', '#ff7a00'], ['Vert', '#1f9d55']];
const couleurChoisie = () => { const v = localStorage.getItem('epicerie.couleur'); return COULEURS.some(c => c[1] === v) ? v : COULEURS[0][1]; };
function ecrireCouleur(v) { localStorage.setItem('epicerie.couleur', v); appliquerCouleur(); }
function appliquerCouleur() { document.documentElement.style.setProperty('--choisi', couleurChoisie()); }
appliquerCouleur();

function afficher() {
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
    else racine.append(onglet === 'liste' ? ecranListe() : ecranCirculaires(), navigation());
    if (detailId && articleOuvert()) racine.append(ecranArticle());
    if (fenetre === 'reglages') racine.append(ecranReglages());
    if (fenetre === 'qr') racine.append(ecranQR(lienInvitation()));
    if (zoom && flyerOuvert) racine.append(ecranZoom());
  }
  document.body.classList.toggle('bloque', !!(detailId || fenetre || zoom));
  window.scrollTo(0, y);
  const nouvelle = racine.querySelector('.feuille');
  if (nouvelle && feuille) nouvelle.scrollTop = yFeuille;
  if (focus) {
    const n = document.getElementById(focus.id);
    if (n) { n.focus(); try { if (focus.debut !== null) n.setSelectionRange(focus.debut, focus.fin); } catch { /* pas un champ texte */ } }
  }
  synchroniserRetour();
}

// Bouton Retour du téléphone : ferme la fiche, la fenêtre ou la circulaire ouverte (comme ←/✕).
let etapeRetour = false, ignorerRetour = false;
function synchroniserRetour() {
  const ouverte = !!(detailId || fenetre || flyerOuvert || zoom);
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
  if (zoom) zoom = null;
  else if (fenetre === 'qr') fenetre = 'reglages';
  else if (fenetre) fenetre = null;
  else if (detailId) detailId = null;
  else if (flyerOuvert) { flyerOuvert = null; zoom = null; seulementChangements = false; }
  else return false;
  afficher();
  return true;
}

function entete(titre, retour) {
  return h('header', { class: 'entete' },
    retour ? h('button', { class: 'icone', 'aria-label': 'Retour', onclick: retour }, '←') : null,
    h('h1', {}, titre),
    h('button', { class: 'icone' + (chargement ? ' tourne' : ''), 'aria-label': 'Actualiser', onclick: charger }, '↻'),
    h('button', { class: 'icone', 'aria-label': 'Réglages', onclick: () => { fenetre = 'reglages'; afficher(); } }, '⚙'));
}

function navigation() {
  const aFaire = donnees.liste.filter(a => !a.coche).length;
  const venir = (donnees.circulaires || []).filter(c => estAVenir(c)).length;
  const bouton = (cle, icone, texte, pastille) => h('button', {
    class: 'onglet' + (onglet === cle ? ' actif' : ''), 'aria-current': onglet === cle ? 'page' : null,
    onclick: () => { onglet = cle; config.onglet = cle; window.scrollTo(0, 0); afficher(); }
  }, h('span', { class: 'onglet-icone', 'aria-hidden': 'true' }, icone), texte,
  pastille ? h('span', { class: 'pastille' }, pastille) : null);
  return h('nav', { class: 'onglets' },
    bouton('liste', '🛒', 'Liste d\'épicerie', aFaire || null),
    bouton('circulaires', '📰', 'Circulaires', venir ? 'nouv.' : null));
}

function bandeauOccupe() {
  return occupe ? h('p', { class: 'alerte douce', role: 'status' }, '⏳ ' + occupe) : null;
}

// ------------------------------------------------------------------ accueil

function ecranConfiguration() {
  const champ = h('input', { type: 'url', placeholder: 'Colle ici le lien d\'invitation', autocomplete: 'off' });
  return h('main', { class: 'accueil' },
    h('div', { class: 'logo' }, '🛒'),
    h('h1', {}, 'Épicerie'),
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
    h('a', { class: 'principal', href: LIEN_APK }, '1. Télécharger l\'app Épicerie'),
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
  const majSuggestions = () => {
    suggestions.replaceChildren();
    if (mots(saisie).length === 0) return;
    const trouves = chercher(saisie, { magasin: magasinSaisie }).slice(0, 6);
    if (!trouves.length) {
      suggestions.append(h('p', { class: 'petit' }, 'Pas dans les circulaires en cours' + (magasinSaisie ? ' de ' + magasinSaisie : '') + '. « Ajouter » le met quand même dans la liste.'));
      return;
    }
    suggestions.append(h('p', { class: 'petit' }, 'Dans les circulaires (touche pour ajouter ce produit) :'),
      ...trouves.map((r, i) => ligneRabais(r, { meilleur: i === 0 && meilleurComparable(trouves), apres: () => { saisie = ''; } })));
  };
  const champ = h('input', { id: 'champ-ajout', type: 'text', value: saisie, placeholder: 'Ajouter un article (ex. beurre)',
    autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Article à ajouter',
    oninput: e => { saisie = e.target.value; majSuggestions(); } });
  const choix = h('select', { 'aria-label': 'Épicerie', onchange: e => { magasinSaisie = e.target.value; majSuggestions(); } },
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

  return h('div', {},
    entete('Liste d\'épicerie'),
    h('main', { class: 'principal-contenu' },
      bandeauOccupe(),
      apkNouveau ? h('a', { class: 'alerte douce bandeau-apk', href: LIEN_APK }, '⬆️ Nouvelle version de l\'app (' + apkNouveau.version + ') : touche ici pour l\'installer') : null,
      h('form', { class: 'ajout', onsubmit: e => { e.preventDefault(); ajouterTexte(); } },
        champ,
        h('div', { class: 'ajout-boutons' }, choix, h('button', { type: 'submit', class: 'principal' }, 'Ajouter'))),
      suggestions,
      bandeauAVenir(aFaire),
      !donnees.liste.length ? h('p', { class: 'vide' }, 'La liste est vide. Ajoute un article ci-dessus, ou touche un article dans une circulaire.') : null,
      ordre.map(g => h('section', { class: 'groupe' },
        h('h2', { class: 'titre-groupe' }, g || 'Aucun rabais trouvé', h('span', { class: 'petit' }, ' · ' + groupes.get(g).length)),
        groupes.get(g).map(x => ligneArticle(x.a, x.o)))),
      coches.length ? h('section', { class: 'groupe' },
        h('h2', { class: 'titre-groupe' }, '✓ Dans le panier', h('span', { class: 'petit' }, ' · ' + coches.length)),
        coches.map(x => ligneArticle(x.a, x.o)),
        h('button', { class: 'secondaire large', onclick: viderCoches }, 'Retirer les articles cochés de la liste')) : null,
      h('p', { class: 'pied' }, donnees.luLe ? 'Circulaires lues le ' + heure(donnees.luLe) : '')));
}

/** Articles de la liste moins chers (ou en rabais) dans les circulaires à venir. */
function bandeauAVenir(aFaire) {
  const venir = (donnees.circulaires || []).filter(c => estAVenir(c));
  if (!venir.length) return null;
  const moinsChers = aFaire.filter(x => x.o.moinsCherVenir);
  const noms = [...new Set(venir.map(c => c.magasin))].join(', ');
  const debut = jourCourt(venir.map(c => c.debut).sort()[0]);
  return h('section', { class: 'bandeau-venir' },
    h('strong', {}, moinsChers.length
      ? '🔔 ' + moinsChers.length + (moinsChers.length > 1 ? ' articles moins chers' : ' article moins cher') + ' dans les circulaires à venir'
      : '📰 Nouvelles circulaires à venir'),
    h('p', { class: 'petit' }, noms + ' · dès ' + debut),
    moinsChers.map(({ a, o }) => h('button', { class: 'ligne-venir', onclick: () => { detailId = a.id; afficher(); } },
      h('span', {}, a.nom),
      h('span', { class: 'variation baisse' }, textePrixCourt(o.moinsCherVenir) + ' · ' + o.moinsCherVenir.magasin),
      h('span', { class: 'petit' }, o.reference
        ? 'maintenant ' + textePrixCourt(o.reference) + ' chez ' + o.reference.magasin
        : 'pas en rabais cette semaine'))),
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
    etiquettes.push(h('span', { class: 'variation baisse' }, '↓ ' + textePrixCourt(o.moinsCherVenir) + ' chez ' + o.moinsCherVenir.magasin + ' dès ' + jourCourt(o.moinsCherVenir.circulaire.debut)));
  return h('div', { class: 'ligne-article' + (a.coche ? ' coche' : '') + (a.temporaire ? ' attente' : '') },
    h('input', { type: 'checkbox', class: 'case', checked: a.coche, 'aria-label': 'Acheté : ' + a.nom, onchange: e => cocher(a, e.target.checked) }),
    h('button', { class: 'contenu-article', onclick: () => { if (!a.temporaire) { detailId = a.id; afficher(); } } },
      h('span', { class: 'nom-article' }, a.nom),
      h('span', { class: 'carte-info' }, ...infos),
      etiquettes.length ? h('span', { class: 'etiquettes' }, etiquettes) : null,
      a.ajoutePar && a.ajoutePar !== config.moi ? h('span', { class: 'petit' }, 'ajouté par ' + a.ajoutePar) : null),
    imageSure(a.image) ? h('img', { class: 'vignette', src: a.image, alt: '', loading: 'lazy' }) : null);
}

/** Une ligne « article de circulaire » : image, nom, épicerie, prix ; toucher l'ajoute à la liste. */
function ligneRabais(r, { meilleur = false, apres = null } = {}) {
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
      h('label', { class: 'etiquette-champ' }, 'Nom', nom),
      h('label', { class: 'etiquette-champ' }, 'Mots cherchés dans les circulaires', recherche),
      h('p', { class: 'petit' }, 'Ex. « beurre » ou « lait 2% ». Vide = le nom de l\'article.'),
      h('label', { class: 'etiquette-champ' }, 'Épicerie', magasin),
      h('button', { class: 'principal large', onclick: async () => {
        const rep = await action('modifier', { id: a.id, nom: nom.value, recherche: recherche.value, magasin: magasin.value }, rep => {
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
  const segment = (cle, texte, n) => h('button', { class: 'puce' + (quand === cle ? ' active' : ''), onclick: () => { quand = cle; afficher(); } },
    texte + ' (' + n + ')');
  return h('div', {},
    entete('Circulaires'),
    h('main', { class: 'principal-contenu' },
      bandeauOccupe(),
      h('input', { id: 'champ-recherche', type: 'search', value: texteRecherche, placeholder: 'Chercher dans les circulaires (ex. café)',
        autocomplete: 'off', 'aria-label': 'Chercher dans les circulaires', oninput: e => { texteRecherche = e.target.value; majResultats(); } }),
      h('div', { class: 'puces' }, segment('cours', 'En cours', enCours.length), segment('venir', 'À venir', aVenir.length)),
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
    h('button', { class: 'carte carte-circulaire', onclick: () => { flyerOuvert = c.flyerId; vueFlyer = 'pages'; nbCartes = 40; window.scrollTo(0, 0); afficher(); } },
      imageSure(logos.get(c.magasin)) ? h('img', { class: 'logo-magasin', src: logos.get(c.magasin), alt: '' }) : h('span', { class: 'logo-magasin' }),
      h('span', { class: 'carte-texte' },
        h('span', { class: 'nom-article' }, c.magasin),
        titreCirculaire(c) ? h('span', { class: 'petit' }, titreCirculaire(c)) : null,
        h('span', { class: 'petit' }, (estAVenir(c) ? 'À venir · ' : '') + dates(c) + ' · ' + c.nbArticles + ' articles')),
      h('span', { class: 'fleche' }, '›'))));
}

function ecranCirculaire() {
  const c = circulairesParId().get(flyerOuvert);
  const retour = () => { flyerOuvert = null; zoom = null; seulementChangements = false; afficher(); };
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
    entete(c.magasin, retour),
    h('main', { class: 'principal-contenu' },
      h('p', { class: 'sous-titre' }, (titreCirculaire(c) ? titreCirculaire(c) + ' · ' : '') + (estAVenir(c) ? 'À venir · ' : '') + dates(c)),
      h('div', { class: 'puces' },
        pages.length ? h('button', { class: 'puce' + (vueFlyer === 'pages' ? ' active' : ''), onclick: () => { vueFlyer = 'pages'; afficher(); } }, 'Pages (' + pages.length + ')') : null,
        h('button', { class: 'puce' + (vueFlyer === 'articles' || !pages.length ? ' active' : ''), onclick: () => { vueFlyer = 'articles'; afficher(); } }, 'Articles'),
        estAVenir(c) && (vueFlyer === 'articles' || !pages.length) ? h('button', { class: 'puce' + (seulementChangements ? ' active' : ''),
          onclick: () => { seulementChangements = !seulementChangements; afficher(); } }, 'Nouveaux et baisses (' + changement.size + ')') : null),
      vueFlyer === 'pages' && pages.length
        ? h('div', {}, h('p', { class: 'petit' }, 'Touche un article pour l\'ajouter. Écarte deux doigts pour agrandir.'),
            h('div', { class: 'pages' }, pages.map((p, i) => pincerPourAgrandir(h('div', { class: 'page-cadre' }, pageEnTuiles(c, p, tousArticles)), c.flyerId, i))))
        : articles.length ? grilleArticles(articles, changement)
          : h('p', { class: 'vide' }, seulementChangements ? 'Rien de nouveau ni de moins cher.' : 'Aucun article lu dans cette circulaire.')));
}

/**
 * Deux doigts sur une page de la liste : elle grandit sous les doigts, puis s'ouvre en plein écran au même
 * agrandissement et au même endroit (ecranZoom). Ctrl + molette (ou pincer le pavé tactile) fait pareil sur le PC.
 */
function pincerPourAgrandir(cadre, flyerId, index) {
  let d0 = 0, depart = null, s = 1;
  const pts = e => [...e.touches].slice(0, 2).map(t => ({ x: t.clientX, y: t.clientY }));
  const ecart = p => Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y);
  const ouvrir = (s2, d) => {
    zoom = { flyerId, index };
    zoomEtat = { s: 1, tx: 0, ty: 0 };
    zoomDepart = { ...d, s: s2 * d.largeur };
    afficher();
  };
  const reperer = (x, y) => {
    const r = cadre.getBoundingClientRect();
    return { x, y, fx: (x - r.left) / r.width, fy: (y - r.top) / r.height, largeur: r.width };
  };
  cadre.addEventListener('touchstart', e => {
    if (e.touches.length !== 2) return;
    const p = pts(e);
    d0 = ecart(p) || 1; s = 1;
    depart = reperer((p[0].x + p[1].x) / 2, (p[0].y + p[1].y) / 2);
    cadre.style.transformOrigin = (depart.fx * 100) + '% ' + (depart.fy * 100) + '%';
    cadre.classList.add('pince');
  }, { passive: true });
  cadre.addEventListener('touchmove', e => {
    if (!depart || e.touches.length < 2) return;
    e.preventDefault();
    s = Math.max(1, Math.min(6, ecart(pts(e)) / d0));
    cadre.style.transform = 'scale(' + s + ')';
  }, { passive: false });
  const fin = e => {
    if (!depart || e.touches.length >= 2) return;
    const d = depart; depart = null;
    cadre.style.transform = ''; cadre.classList.remove('pince');
    if (s > 1.15) ouvrir(s, d);
  };
  cadre.addEventListener('touchend', fin);
  cadre.addEventListener('touchcancel', fin);
  cadre.addEventListener('wheel', e => {
    if (!e.ctrlKey || e.deltaY >= 0) return;
    e.preventDefault();
    ouvrir(1.8, reperer(e.clientX, e.clientY));
  }, { passive: false });
  return cadre;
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
    const zone = h('button', { class: 'zone-article' + (dejaLa ? ' deja' : ''), 'aria-label': r.titre + (r.prix ? ', ' + textePrixCourt(r) : ''),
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
  const fermer = () => { fenetre = null; afficher(); };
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
        h('div', {}, h('strong', {}, 'Prénom'), h('div', { class: 'petit' }, config.moi)),
        h('button', { class: 'secondaire', onclick: () => { config.moi = null; fenetre = null; afficher(); } }, 'Changer')),
      h('div', { class: 'ligne-reglage empile' },
        h('div', {}, h('strong', {}, 'Couleur des articles choisis'),
          h('div', { class: 'petit' }, 'Contour des articles déjà dans la liste, sur les pages des circulaires (ce téléphone seulement).')),
        h('div', { class: 'choix-couleurs' }, COULEURS.map(([nom, val]) => h('button', {
          class: 'choix-couleur' + (couleurChoisie() === val ? ' active' : ''), style: `--c:${val}`, 'aria-label': nom, 'aria-pressed': String(couleurChoisie() === val),
          onclick: () => { ecrireCouleur(val); afficher(); } }, h('span', {}), nom)))),
      h('div', { class: 'ligne-reglage empile' },
        h('div', {}, h('strong', {}, 'Code postal'), h('div', { class: 'petit' }, 'Pour trouver les circulaires de ta région (commun à toute la famille).')),
        h('form', { class: 'ajout-boutons', onsubmit: e => { e.preventDefault(); changerCodePostal(code.value); } },
          code, h('button', { type: 'submit', class: 'principal', disabled: !!occupe }, 'Enregistrer'))),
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
          h('button', { class: 'principal', onclick: inviter }, 'Partager le lien'),
          h('button', { class: 'secondaire', onclick: () => { fenetre = 'qr'; afficher(); } }, 'Code QR'))),
      apkNouveau ? h('div', { class: 'ligne-reglage' },
        h('div', {}, h('strong', {}, '⬆️ Nouvelle version de l\'app'), h('div', { class: 'petit' }, 'Version ' + apkNouveau.version + ' (installée : ' + apkInstalle + ').')),
        h('a', { class: 'principal', href: LIEN_APK }, 'Installer')) : null,
      estAndroidNavigateur() ? h('div', { class: 'ligne-reglage' },
        h('div', {}, h('strong', {}, 'App Android'), h('div', { class: 'petit' }, 'Télécharge l\'app Épicerie (APK).')),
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
      h('p', { class: 'pied' }, VERSION_APP + (apkInstalle ? ' · Android ' + apkInstalle : '') + ' · circulaires : Flipp')));
}

async function inviter() {
  const lien = lienInvitation();
  const texte = 'Rejoins notre liste d\'épicerie : ouvre ce lien sur ton téléphone (il installe l\'app Épicerie) :';
  try {
    if (navigator.share) await navigator.share({ title: 'Épicerie', text: texte, url: lien });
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

function ecranQR(lien) {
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
        h('h2', {}, 'Code QR · Inviter'),
        h('button', { class: 'icone', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
      h('div', { class: 'zone-qr' }, toile),
      h('p', { class: 'petit' }, 'Avec l\'appareil photo de l\'autre téléphone, vise ce code puis touche le lien. Il s\'ouvre dans Chrome : ensuite « Ajouter à l\'écran d\'accueil ».'),
      h('p', { class: 'petit' }, '🔒 Ce code donne accès à votre liste : ne le montre qu\'aux personnes de confiance.'),
      h('button', { class: 'secondaire', onclick: fermer }, 'Retour')));
}

// ------------------------------------------------------------------ actions

async function action(nom, params, succes) {
  try {
    const rep = await appeler(nom, params);
    if (succes) succes(rep);
    cache.set(donnees);
    afficher();
    return rep;
  } catch (e) {
    toast(messageErreur(e), 5000);
    return null;
  }
}

async function ajouter(article) {
  const temp = { id: 'tmp-' + Date.now(), recherche: '', magasin: '', prix: '', itemId: '', image: '', ajouteLe: new Date().toISOString(),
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
    donnees.erreurLecture, donnees.utilisateurs, (cacheRabais.get() || {}).maj]);
  const avant = signature();
  try {
    const rep = await appeler('liste');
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
  setInterval(() => { if (document.visibilityState === 'visible' && !detailId && !fenetre && !zoom && !occupe) charger(); }, 60000);
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && (fenetre || detailId || flyerOuvert)) fermerDessus(); });
}

demarrer();
