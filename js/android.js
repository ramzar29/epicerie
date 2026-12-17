// App Android (APK) : l'APK affiche ce site ; ici ce qui ne sert que dans l'APK ou pour s'y rendre.

export const PAQUET = 'ca.epicerie.famille';
// Toujours le dernier APK publié (release GitHub du dépôt ramzar29/epicerie, fichier « Epicerie.apk »).
export const LIEN_APK = 'https://github.com/ramzar29/epicerie/releases/latest/download/Epicerie.apk';

const capacitor = () => window.Capacitor;
/** Vrai si la page tourne dans l'APK. */
export const estNatif = () => !!(capacitor() && capacitor().isNativePlatform && capacitor().isNativePlatform());
/** Vrai sur un téléphone Android, dans Chrome (pas dans l'APK). */
export const estAndroidNavigateur = () => !estNatif() && /Android/i.test(navigator.userAgent);
const moduleApp = () => (estNatif() && capacitor().Plugins && capacitor().Plugins.App) || null;

/** Lien « Ouvrir dans l'app » pour Chrome : ouvre l'APK avec l'invitation ; sans l'APK, télécharge-le. */
export function lienOuvrirApp(code) {
  return 'intent://rejoindre?invite=' + code + '#Intent;scheme=epicerie;package=' + PAQUET +
    ';S.browser_fallback_url=' + encodeURIComponent(LIEN_APK) + ';end';
}

/**
 * Branche les événements de l'APK : bouton Retour du téléphone et liens epicerie://rejoindre?invite=…
 * retour() : vrai si une fenêtre a été fermée (sinon l'app se ferme). lien(url) : lien d'invitation reçu.
 */
export async function brancherAndroid({ retour, lien }) {
  const App = moduleApp();
  if (!App) return;
  App.addListener('backButton', () => { if (!retour()) App.exitApp(); });
  App.addListener('appUrlOpen', e => lien(e && e.url));
  try {
    const depart = await App.getLaunchUrl();
    if (depart && depart.url) lien(depart.url);
  } catch { /* lancée sans lien */ }
}

/** Version de l'APK installé (ex. « 0.2.0 »), ou '' hors de l'APK. */
export async function versionApk() {
  const App = moduleApp();
  if (!App) return '';
  try { return (await App.getInfo()).version || ''; } catch { return ''; }
}

const comparer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

/** Nouvel APK publié (version.json du site) plus récent que celui installé : { version } ou null. */
export async function nouvelApk() {
  const installee = await versionApk();
  if (!installee) return null;
  try {
    const v = await fetch('version.json', { cache: 'no-store' }).then(r => r.json());
    return v && v.apk && comparer(v.apk.version, installee) > 0 ? { version: v.apk.version } : null;
  } catch { return null; }
}
