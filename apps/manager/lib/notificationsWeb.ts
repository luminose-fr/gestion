/**
 * Les notifications web de cet appareil (SPEC §14.6.9) : ce que le navigateur
 * permet, s'il est abonné, et l'abonnement lui-même. Séparé de l'écran pour
 * que ses états se testent sans navigateur.
 */

/** Où en est cet appareil. */
export type EtatAppareil =
  /** Le navigateur ne sait pas recevoir de notification web. */
  | 'non_pris_en_charge'
  /** Un iPhone ou un iPad, la console ouverte dans Safari : il faut l'ajouter à l'écran d'accueil. */
  | 'a_installer'
  /** Florent a refusé les notifications pour ce site ; seul le réglage de l'appareil y revient. */
  | 'refuse'
  /** Abonné : la console connaît cet appareil. */
  | 'abonne'
  /** Tout est prêt : un bouton suffit. */
  | 'proposer';

export type Capacites = {
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  permission: NotificationPermission | null;
  /** iOS ou iPadOS (un iPad se dit Macintosh, mais il a un écran tactile). */
  ios: boolean;
  /** Ouverte depuis l'écran d'accueil. */
  installee: boolean;
};

export const lireCapacites = (): Capacites => {
  const n = typeof navigator === 'undefined' ? null : navigator;
  const w = typeof window === 'undefined' ? null : window;
  const ua = n?.userAgent ?? '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (n?.maxTouchPoints ?? 0) > 1);
  return {
    serviceWorker: !!n && 'serviceWorker' in n,
    pushManager: !!w && 'PushManager' in w,
    notification: !!w && 'Notification' in w,
    permission: w && 'Notification' in w ? Notification.permission : null,
    ios,
    installee: !!w && (w.matchMedia?.('(display-mode: standalone)').matches || (n as Navigator & { standalone?: boolean })?.standalone === true),
  };
};

/**
 * L'état de l'appareil. Sur iOS, Safari n'offre les notifications web qu'à
 * une console ajoutée à l'écran d'accueil (iOS 16.4 et suivants) : tant
 * qu'elle ne l'est pas, PushManager est absent — c'est « à installer », pas
 * « non pris en charge ».
 */
export const etatDeLAppareil = (c: Capacites, abonne: boolean): EtatAppareil => {
  if (c.ios && !c.installee) return 'a_installer';
  if (!c.serviceWorker || !c.pushManager || !c.notification) return 'non_pris_en_charge';
  if (c.permission === 'denied') return 'refuse';
  return abonne ? 'abonne' : 'proposer';
};

const versBase64Url = (octets: ArrayBuffer | null): string => {
  if (!octets) return '';
  let s = '';
  for (const o of new Uint8Array(octets)) s += String.fromCharCode(o);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const depuisBase64Url = (t: string): Uint8Array<ArrayBuffer> => {
  const b = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

/** L'empreinte d'une adresse, comme le Worker la calcule (SHA-256, base64url, 22 signes). */
export const empreinteAdresse = async (adresse: string): Promise<string> =>
  versBase64Url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(adresse))).slice(0, 22);

/** Le service worker de la console, inscrit à la demande. */
const inscription = () => navigator.serviceWorker.register('/sw.js');

/** L'abonnement en cours de cet appareil, sans rien demander. */
export const abonnementActuel = async (): Promise<PushSubscription | null> => {
  const r = await navigator.serviceWorker.getRegistration('/');
  return r ? r.pushManager.getSubscription() : null;
};

/** Un nom court pour l'écran : « iPhone », « Mac »… — jamais l'agent complet. */
export const nomDeLAppareil = (): string => {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  return 'Navigateur';
};

/**
 * Demander la permission, puis s'abonner chez le service de l'appareil avec la
 * clé publique du Worker. Rend ce que le Worker garde : l'adresse et les deux
 * clés. `null` : la permission n'a pas été donnée.
 */
export const sAbonner = async (clePublique: string) => {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return null;
  const r = await inscription();
  await navigator.serviceWorker.ready;
  const abonnement = (await r.pushManager.getSubscription())
    ?? await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: depuisBase64Url(clePublique) });
  return {
    adresse: abonnement.endpoint,
    p256dh: versBase64Url(abonnement.getKey('p256dh')),
    auth: versBase64Url(abonnement.getKey('auth')),
    nom: nomDeLAppareil(),
  };
};

/** Se désabonner chez le service de l'appareil. */
export const seDesabonner = async () => {
  const a = await abonnementActuel();
  if (a) await a.unsubscribe();
};
