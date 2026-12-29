// Échanges avec le serveur (Apps Script) + réglages gardés sur le téléphone.

const CLE = 'epicerie.';
const lireLS = (k, defaut = null) => {
  try { const v = localStorage.getItem(CLE + k); return v === null ? defaut : JSON.parse(v); } catch { return defaut; }
};
const ecrireLS = (k, v) => {
  try { v === null ? localStorage.removeItem(CLE + k) : localStorage.setItem(CLE + k, JSON.stringify(v)); } catch { /* plein */ }
};

export const config = {
  get api() { return lireLS('api'); },
  get jeton() { return lireLS('jeton'); },
  get moi() { return lireLS('moi'); },
  set moi(v) { ecrireLS('moi', v); },
  get onglet() { return lireLS('onglet', 'liste'); },
  set onglet(v) { ecrireLS('onglet', v); },
  enregistrer(api, jeton) { ecrireLS('api', api); ecrireLS('jeton', jeton); },
  oublier() { ['api', 'jeton', 'moi', 'cache', 'rabais'].forEach(k => ecrireLS(k, null)); },
  get configure() { return !!(this.api && this.jeton); }
};

/** Dernière liste reçue (affichée tout de suite à l'ouverture, même hors ligne). */
export const cache = {
  get() { return lireLS('cache'); },
  set(v) { ecrireLS('cache', v); }
};

/** Articles des circulaires : { maj, rabais } ; relus seulement quand le serveur dit que « maj » a changé. */
export const cacheRabais = {
  get() { return lireLS('rabais'); },
  set(v) { ecrireLS('rabais', v); }
};

export async function appeler(action, donnees = {}, api = config.api, jeton = config.jeton, delaiMs = 0) {
  if (!api || !jeton) throw new Error('non-configure');
  // Attente maximale (0.16.3, lecture IA) : passé ce délai, on n'attend plus la réponse.
  const arret = delaiMs ? new AbortController() : null;
  const minuteur = arret ? setTimeout(() => arret.abort(), delaiMs) : null;
  let rep;
  try {
    rep = await fetch(api, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ jeton, action, ...donnees }),
      redirect: 'follow',
      signal: arret ? arret.signal : undefined
    });
  } catch (e) {
    if (arret && arret.signal.aborted) throw new Error('ia-trop-longue');
    throw e;
  } finally { if (minuteur) clearTimeout(minuteur); }
  if (!rep.ok) throw new Error('HTTP ' + rep.status);
  const json = await rep.json();
  if (!json.ok) throw new Error(json.erreur || 'erreur-serveur');
  return json;
}

// ---- Lien d'invitation : https://…/epicerie/#invite=<base64 { u, j }> (le jeton reste dans le #, jamais envoyé à GitHub)
const encoder = o => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const adresseApp = () => location.origin + location.pathname.replace(/index\.html$/, '');

/** Lien d'invitation de ce foyer, ou d'un autre foyer avec son jeton (0.18.0). */
export function lienInvitation(jeton = config.jeton) { return adresseApp() + '#invite=' + encoder({ u: config.api, j: jeton }); }

export function lireInvitation(texte) {
  const m = String(texte || '').match(/invite=([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const b = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const o = JSON.parse(decodeURIComponent(escape(atob(b + '==='.slice((b.length + 3) % 4)))));
    if (typeof o.u === 'string' && /^https:\/\/script\.google(usercontent)?\.com\//.test(o.u) && typeof o.j === 'string') return o;
  } catch { /* lien abîmé */ }
  return null;
}
