/**
 * Google Ads, appelé par le Worker lui-même (SPEC §14.6.9, v3.19) : l'import
 * d'une conversion hors ligne par l'API Data Manager, son retrait par l'API
 * Google Ads. Pas de dépendance : `fetch`, et le jeton OAuth renouvelé ici.
 *
 * Pourquoi deux API : Google ferme `UploadClickConversions` de l'API Google
 * Ads aux nouveaux venus depuis le 15/06/2026 et désigne Data Manager pour les
 * imports ; Data Manager, lui, n'a pas de retrait.
 *
 * Les accès sont des secrets du Worker, posés par Florent. Absents, la
 * conversion attend (`acces_absents`) : rien n'est appelé, rien ne casse.
 */
import type { Env } from '../env';
import { appeler, type Issue } from './remise';

const JETON = 'https://oauth2.googleapis.com/token';
const INGESTION = 'https://datamanager.googleapis.com/v1/events:ingest';
/**
 * La version de l'API Google Ads du retrait. Google en retire une par
 * trimestre environ : à relever quand elle approche de sa fin (la date est
 * sur developers.google.com/google-ads/api/docs/sunset-dates).
 */
export const VERSION_GOOGLE_ADS = 'v22';

export type AccesGoogleAds = {
  clientId: string; clientSecret: string; jetonRenouvellement: string;
  /** Le compte Google Ads, chiffres seuls. */
  compte: string;
  /** Le compte administrateur par lequel on y accède, s'il y en a un. */
  compteAdministrateur: string | null;
  /** L'action de conversion, son identifiant numérique. */
  action: string;
  /** Le jeton de développeur : le retrait seulement. */
  jetonDeveloppeur: string | null;
};

const chiffres = (v: string | undefined) => (v ?? '').replace(/-/g, '').trim();

/** Les accès, s'ils sont tous là ; `null` : la conversion attend. */
export const accesGoogleAds = (env: Env): AccesGoogleAds | null => {
  const a = {
    clientId: env.GOOGLE_ADS_CLIENT_ID?.trim() ?? '',
    clientSecret: env.GOOGLE_ADS_CLIENT_SECRET?.trim() ?? '',
    jetonRenouvellement: env.GOOGLE_ADS_REFRESH_TOKEN?.trim() ?? '',
    compte: chiffres(env.GOOGLE_ADS_CUSTOMER_ID),
    compteAdministrateur: chiffres(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) || null,
    action: chiffres(env.GOOGLE_ADS_CONVERSION_ACTION),
    jetonDeveloppeur: env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim() || null,
  };
  if (!a.clientId || !a.clientSecret || !a.jetonRenouvellement || !/^\d+$/.test(a.compte) || !/^\d+$/.test(a.action)) return null;
  if (a.compteAdministrateur && !/^\d+$/.test(a.compteAdministrateur)) return null;
  return a;
};

/** Un jeton d'accès, ou l'issue qui dit pourquoi il n'y en a pas. */
const jetonDAcces = async (a: AccesGoogleAds): Promise<{ jeton: string } | Issue> => {
  let jeton = '';
  const issue = await appeler('google', JETON, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: a.clientId, client_secret: a.clientSecret, refresh_token: a.jetonRenouvellement, grant_type: 'refresh_token',
    }),
  }, async (r) => { jeton = String(((await r.json()) as { access_token?: string }).access_token ?? ''); return undefined; });
  if (issue.issue !== 'fait') {
    // Une autorisation retirée chez Google répond 400 invalid_grant : c'est un accès, pas un refus.
    return issue.issue === 'refus' && issue.motif === 'refus_google_400' ? { issue: 'acces', motif: 'acces_google_ads_expire' } : issue;
  }
  return jeton ? { jeton } : { issue: 'passagere', motif: 'jeton_google_illisible' };
};

export type Clic = { type: 'gclid' | 'gbraid' | 'wbraid'; id: string };
export type Conversion = { clic: Clic; instant: number; valeurCentimes: number; numeroDeCommande: string };

/** Le corps de l'import (Data Manager) : pur, pour qu'un test le lise. */
export const corpsImport = (a: AccesGoogleAds, c: Conversion) => ({
  destinations: [{
    operatingAccount: { accountType: 'GOOGLE_ADS', accountId: a.compte },
    ...(a.compteAdministrateur ? { loginAccount: { accountType: 'GOOGLE_ADS', accountId: a.compteAdministrateur } } : {}),
    productDestinationId: a.action,
  }],
  // Le clic n'est rangé, sur le site, qu'avec l'accord de la personne.
  consent: { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_GRANTED' },
  events: [{
    adIdentifiers: { [c.clic.type]: c.clic.id },
    transactionId: c.numeroDeCommande,
    eventTimestamp: new Date(c.instant).toISOString(),
    conversionValue: c.valeurCentimes / 100,
    currency: 'EUR',
    eventSource: 'WEB',
  }],
});

/** Importer une conversion. Un rejeu est sans effet : Google déduplique sur le numéro de commande. */
export const importerConversion = async (a: AccesGoogleAds, c: Conversion): Promise<Issue> => {
  const j = await jetonDAcces(a);
  if ('issue' in j) return j;
  return appeler('datamanager', INGESTION, {
    method: 'POST',
    headers: { Authorization: `Bearer ${j.jeton}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpsImport(a, c)),
  }, async (r) => ((await r.json()) as { requestId?: string }).requestId);
};

/** L'heure au format de l'API Google Ads : `aaaa-mm-jj hh:mm:ss+00:00`. */
const heureGoogleAds = (t: number) => `${new Date(t).toISOString().slice(0, 19).replace('T', ' ')}+00:00`;

/**
 * Retirer une conversion importée (`RETRACTION`, même numéro de commande).
 * L'API répond 200 même pour un refus partiel : on le lit dans la réponse.
 */
export const retirerConversion = async (a: AccesGoogleAds, numeroDeCommande: string, maintenant: number): Promise<Issue> => {
  if (!a.jetonDeveloppeur) return { issue: 'acces', motif: 'jeton_developpeur_absent' };
  const j = await jetonDAcces(a);
  if ('issue' in j) return j;
  let refuse = false;
  const issue = await appeler('google_ads', `https://googleads.googleapis.com/${VERSION_GOOGLE_ADS}/customers/${a.compte}:uploadConversionAdjustments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${j.jeton}`, 'Content-Type': 'application/json', 'developer-token': a.jetonDeveloppeur,
      ...(a.compteAdministrateur ? { 'login-customer-id': a.compteAdministrateur } : {}),
    },
    body: JSON.stringify({
      conversionAdjustments: [{
        conversionAction: `customers/${a.compte}/conversionActions/${a.action}`,
        adjustmentType: 'RETRACTION',
        orderId: numeroDeCommande,
        adjustmentDateTime: heureGoogleAds(maintenant),
      }],
      partialFailure: true,
    }),
  }, async (r) => { refuse = !!((await r.json()) as { partialFailureError?: unknown }).partialFailureError; return undefined; });
  return issue.issue === 'fait' && refuse ? { issue: 'refus', motif: 'refus_google_ads_partiel' } : issue;
};
