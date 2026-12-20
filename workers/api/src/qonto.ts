/**
 * Qonto : de quoi créer une facture brouillon (décision du 29/11/2026).
 *
 * Ce module ne connaît ni les bases ni les fiches : il reçoit une personne et
 * une ligne de facture, il parle à Qonto, il rend des identifiants. Le contenu
 * reprend celui que l'ancien scénario posait jusqu'ici (scénario « Stancer Paiement
 * Confirmé ») : même intitulé, même description, TVA à 20 %, prix hors taxe
 * déduit du montant payé, émise et échue le jour même, payable sur le compte
 * de Luminose (le compte principal de l'organisation Qonto).
 *
 * **Hors production, le bac à sable et lui seul.** L'adresse se choisit sur
 * `ENVIRONNEMENT`, jamais sur la clé : une clé de production posée par erreur
 * en recette se heurte au bac à sable, qui la refuse, et rien n'atteint le
 * vrai compte.
 *
 * Rien de personnel dans les journaux : une panne se journalise par un code
 * d'étape et un statut HTTP, jamais par le corps reçu.
 */
import type { Env } from './env';
import { Refus } from './refus';
import { resolveApiKey } from './keys';

export const QONTO_PRODUCTION = 'https://thirdparty.qonto.com';
export const QONTO_BAC_A_SABLE = 'https://thirdparty-sandbox.staging.qonto.co';


/** La ligne d'une séance, telle que l'ancien scénario l'écrivait (40 caractères au plus pour l'intitulé). */
export const LIGNE_SEANCE = {
  titre: 'Séance de thérapie',
  description: 'Hypnothérapie, méditation, breathwork holotropique',
  tauxTva: '0.2',
};

export const MESSAGE_CLE_QONTO_ABSENTE =
  'La clé de Qonto n’est pas posée. Renseignez-la dans Réglages › Services › Qonto, sous la forme identifiant:clé-secrète.';
export const MESSAGE_BAC_A_SABLE_ABSENT =
  'Le bac à sable de Qonto n’est pas configuré dans cet environnement : il manque le jeton du portail des développeurs.';
export const MESSAGE_CLE_QONTO_REFUSEE =
  'Qonto refuse la clé posée. Vérifiez-la dans Réglages › Services › Qonto (identifiant:clé-secrète).';
/**
 * Qonto ne facture pas un client sans adresse. Une réservation payée en espèces ou par
 * virement n'en demande pas (seule la carte la demande) : le cas est donc courant, et le
 * motif brut de Qonto (« attributes/customer/billing_address : … must have a valu », vu en
 * recette le 18/12/2026) ne disait pas quoi faire. L'adresse de la fiche complète le client
 * Qonto au prochain essai (`completerAdresse`).
 */
export const MESSAGE_ADRESSE_MANQUANTE =
  'Qonto ne facture pas sans adresse : complétez l’adresse sur la fiche (Identité et coordonnées), puis recréez la facture.';

const DELAI_MS = 15_000;

export type Connexion = { base: string; entetes: Record<string, string>; bacASable: boolean };

/** Où et comment parler à Qonto, ou le refus qui dit quoi poser. */
export const connexionQonto = (env: Env, cle: string | null): Connexion => {
  if (!cle) throw new Refus(MESSAGE_CLE_QONTO_ABSENTE, 400);
  const entetes: Record<string, string> = { Authorization: cle, 'Content-Type': 'application/json', Accept: 'application/json' };
  if (env.ENVIRONNEMENT === 'production') return { base: QONTO_PRODUCTION, entetes, bacASable: false };
  const jeton = env.QONTO_JETON_STAGING?.trim();
  if (!jeton) throw new Refus(MESSAGE_BAC_A_SABLE_ABSENT, 400);
  return { base: QONTO_BAC_A_SABLE, entetes: { ...entetes, 'X-Qonto-Staging-Token': jeton }, bacASable: true };
};

type Etape = 'organisation' | 'client_lu' | 'client_cherche' | 'client_cree' | 'client_adresse' | 'facture' | 'facture_lue';

/**
 * Un appel. 401 et 403 : la clé, que Florent peut corriger. 422 : ce que Qonto
 * reproche, rendu à Florent (un refus ne se journalise pas). Le reste est une
 * panne. `null` pour un 404, que l'appelant sait traiter.
 */
const appeler = async <T>(cx: Connexion, etape: Etape, methode: 'GET' | 'POST' | 'PATCH', chemin: string, corps?: unknown): Promise<T | null> => {
  let res: Response;
  try {
    res = await fetch(`${cx.base}${chemin}`, {
      method: methode, headers: cx.entetes,
      body: corps === undefined ? undefined : JSON.stringify(corps),
      signal: AbortSignal.timeout(DELAI_MS),
    });
  } catch {
    throw new Error(`qonto_${etape}_injoignable`);
  }
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) throw new Refus(MESSAGE_CLE_QONTO_REFUSEE, 400);
  if (res.status === 422 || res.status === 400) {
    const motif = await motifDe(res);
    if (etape === 'facture' && motif?.includes('billing_address')) throw new Refus(MESSAGE_ADRESSE_MANQUANTE, 400);
    throw new Refus(`Qonto refuse ${etape === 'facture' ? 'la facture' : 'la fiche'}${motif ? ` : ${motif}` : '.'}`, 400);
  }
  if (!res.ok) throw new Error(`qonto_${etape}_${res.status}`);
  return (await res.json()) as T;
};

/** Ce que Qonto dit d'un refus : ses `errors[].detail`, sans plus. */
const motifDe = async (res: Response): Promise<string | null> => {
  try {
    const b = (await res.json()) as { errors?: { detail?: string; code?: string; source?: { pointer?: string } }[] };
    const motifs = (b.errors ?? []).map((e) => [e.source?.pointer?.replace(/^\/?(data\/)?/, ''), e.detail ?? e.code].filter(Boolean).join(' : ')).filter(Boolean);
    return motifs.length ? motifs.slice(0, 3).join(' ; ') : null;
  } catch {
    return null;
  }
};

/**
 * Le compte où se paie la facture : celui des Coordonnées (`ibanDesCoordonnees`) s'il est
 * parmi ceux de l'organisation, sinon le compte principal — celui que l'ancien scénario
 * indiquait. Le numéro ne s'écrit pas dans le dépôt : Qonto le donne.
 */
export const ibanDeLOrganisation = async (cx: Connexion, prefere?: string): Promise<string> => {
  const o = await appeler<{ organization?: { bank_accounts?: { iban?: string; main?: boolean; status?: string; is_external_account?: boolean }[] } }>(cx, 'organisation', 'GET', '/v2/organization');
  const lus = (o?.organization?.bank_accounts ?? [])
    .filter((c) => c.iban && c.status !== 'closed' && !c.is_external_account)
    .map((c) => ({ iban: c.iban!.replace(/\s/g, '').toUpperCase(), main: !!c.main }));
  // Qonto refuse un IBAN dont la clé ne tombe pas juste ; mieux vaut le voir avant.
  const comptes = lus.filter((c) => ibanValide(c.iban));
  const voulu = prefere?.replace(/\s/g, '').toUpperCase();
  const iban = (voulu ? comptes.find((c) => c.iban === voulu)?.iban : undefined)
    ?? comptes.find((c) => c.main)?.iban ?? comptes[0]?.iban;
  // Le bac à sable masque ses IBAN (« …XXXX », vu le 29/11/2026) : on y indique
  // celui de l'exemple de la documentation de Qonto, valide, qui n'est à personne.
  if (!iban && cx.bacASable) return voulu && ibanValide(voulu) ? voulu : IBAN_BAC_A_SABLE;
  if (!iban) {
    // Les quatre derniers caractères, jamais plus : assez pour reconnaître le compte.
    const vus = lus.map((c) => `…${c.iban.slice(-4)}${c.main ? ' (principal)' : ''}`).join(', ');
    throw new Refus(`Qonto n’indique aucun compte dont l’IBAN soit valide${cx.bacASable ? ' dans le bac à sable' : ''}${vus ? ` (comptes lus : ${vus})` : ' (aucun compte lu)'}.`, 400);
  }
  return iban;
};

/** L'IBAN de l'exemple de la documentation de Qonto : le bac à sable, et lui seul. */
export const IBAN_BAC_A_SABLE = 'FR7616798000010000005663951';

/** La clé d'un IBAN (ISO 13616) : le reste de la division par 97 doit valoir 1. */
export const ibanValide = (iban: string): boolean => {
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const chiffres = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (l) => String(l.charCodeAt(0) - 55));
  let reste = 0;
  for (const c of chiffres) reste = (reste * 10 + Number(c)) % 97;
  return reste === 1;
};

export type Personne = {
  prenom: string; nom: string; email: string | null;
  /** Un nom de facturation qui n'est pas une personne (une entreprise, l'Oracle offert) : un client « company ». */
  raisonSociale?: string | null;
  adresse: string | null; codePostal: string | null; ville: string | null; pays: string | null;
};

/**
 * Le pays en ISO 3166 alpha-2, EN CAPITALES : Qonto refuse « fr » (vu en
 * recette le 29/11/2026, malgré l'exemple de sa documentation). La fiche porte
 * « FR » ; une valeur de la reprise de Notion, « France - FR », donne ses deux
 * dernières lettres ; tout le reste, la France.
 */
export const codePays = (pays: string | null): string => {
  const code = pays?.trim().slice(-2).toUpperCase() ?? '';
  return /^[A-Z]{2}$/.test(code) ? code : 'FR';
};

/** Le client Qonto d'une personne. Le corps suit celui de l'ancien scénario : nom en capitales, adresse de facturation. */
export const corpsClient = (p: Personne) => {
  const nom = (p.nom.trim() || p.prenom.trim()).toLocaleUpperCase('fr-FR');
  const adresse = p.adresse || p.codePostal || p.ville
    ? {
      billing_address: {
        street_address: p.adresse ?? '', zip_code: p.codePostal ?? '', city: p.ville ?? '',
        country_code: codePays(p.pays),
      },
    }
    : {};
  const qui = p.raisonSociale?.trim()
    ? { kind: 'company', name: p.raisonSociale.trim() }
    : { kind: 'individual', first_name: p.prenom.trim(), last_name: nom };
  return { ...qui, ...(p.email ? { email: p.email } : {}), currency: 'EUR', locale: 'FR', ...adresse };
};

type ClientLu = { id?: string; billing_address?: { street_address?: string | null; zip_code?: string | null; city?: string | null } | null };

/** Un client Qonto sans adresse de facturation : Qonto refuse alors sa facture (vu en recette le 02/12/2026). */
const sansAdresse = (c: ClientLu) => {
  const a = c.billing_address;
  return !a || !(a.street_address?.trim() || a.zip_code?.trim() || a.city?.trim());
};

/**
 * Un client retrouvé (par la fiche, ou par son e-mail) qui n'a pas d'adresse
 * de facturation reçoit celle de la fiche, si elle en a une, avant toute
 * facture : sans elle, Qonto refuse la facture. Une adresse déjà connue de
 * Qonto n'est jamais remplacée — c'est peut-être Florent qui l'a corrigée là-bas.
 */
const completerAdresse = async (cx: Connexion, c: ClientLu, p: Personne) => {
  if (!c.id || !sansAdresse(c)) return;
  const adresse = (corpsClient(p) as { billing_address?: unknown }).billing_address;
  if (!adresse) return;
  await appeler(cx, 'client_adresse', 'PATCH', `/v2/clients/${encodeURIComponent(c.id)}`, { billing_address: adresse });
};

/**
 * Le client Qonto : celui que la fiche connaît s'il existe encore, sinon celui
 * de même adresse e-mail, sinon un nouveau. Deux appels au plus avant la
 * création, et un de plus pour compléter l'adresse d'un client retrouvé qui
 * n'en a pas. `nouveau` : l'identifiant est à ranger sur la fiche.
 */
export const clientQonto = async (cx: Connexion, connu: string | null, p: Personne): Promise<{ id: string; nouveau: boolean }> => {
  if (connu) {
    const lu = await appeler<{ client?: ClientLu }>(cx, 'client_lu', 'GET', `/v2/clients/${encodeURIComponent(connu)}`);
    if (lu?.client?.id) {
      await completerAdresse(cx, lu.client, p);
      return { id: lu.client.id, nouveau: false };
    }
  }
  if (p.email) {
    const trouves = await appeler<{ clients?: ClientLu[] }>(cx, 'client_cherche', 'GET', `/v2/clients?filter[email]=${encodeURIComponent(p.email)}`);
    const trouve = trouves?.clients?.[0];
    if (trouve?.id) {
      await completerAdresse(cx, trouve, p);
      return { id: trouve.id, nouveau: true };
    }
  }
  const cree = await appeler<{ client?: { id?: string } }>(cx, 'client_cree', 'POST', '/v2/clients', corpsClient(p));
  if (!cree?.client?.id) throw new Error('qonto_client_cree_sans_id');
  return { id: cree.client.id, nouveau: true };
};

/** « 83.33 » : le hors-taxe d'un montant toutes taxes comprises, en centimes, au centime près. */
export const horsTaxe = (ttcCentimes: number, taux: string) =>
  (Math.round(ttcCentimes / (1 + Number(taux))) / 100).toFixed(2);

export type Ligne = { titre: string; description: string; tauxTva: string };

export type Facture = {
  clientId: string; iban: string; jour: string; prestation: string; ttcCentimes: number;
  /** Le dernier jour de la prestation, s'il n'est pas le premier (un stage de deux jours). */
  prestationFin?: string;
  /** La ligne : celle d'une séance, par défaut. */
  ligne?: Ligne;
  /**
   * Plusieurs lignes, chacune sa quantité et son prix unitaire toutes taxes
   * comprises (l'Oracle : le livre, la livraison). Elles remplacent `ligne` ;
   * `ttcCentimes` reste le total, pour mémoire.
   */
  lignes?: { ligne: Ligne; quantite: number; ttcUnitaireCentimes: number }[];
};

/**
 * La ligne d'un stage (02/12/2026) : son nom en intitulé — Qonto le coupe à 40
 * caractères, comme avant —, ses dates en description. Même TVA qu'une séance.
 */
export const ligneDeStage = (nom: string, dates: string): Ligne => ({
  titre: nom.replace(/\s+/g, ' ').trim().slice(0, 40), description: dates, tauxTva: LIGNE_SEANCE.tauxTva,
});

/** Le corps de la facture brouillon. `jour` et `prestation` : AAAA-MM-JJ, à Paris. */
export const corpsFacture = (f: Facture) => {
  const ligne = f.ligne ?? LIGNE_SEANCE;
  return {
    client_id: f.clientId,
    status: 'draft',
    issue_date: f.jour,
    due_date: f.jour,
    performance_start_date: f.prestation,
    performance_end_date: f.prestationFin ?? f.prestation,
    currency: 'EUR',
    payment_methods: { iban: f.iban },
    items: f.lignes?.length
      ? f.lignes.map((l) => ({
        title: l.ligne.titre,
        ...(l.ligne.description ? { description: l.ligne.description } : {}),
        quantity: String(l.quantite),
        unit_price: { value: horsTaxe(l.ttcUnitaireCentimes, l.ligne.tauxTva), currency: 'EUR' },
        vat_rate: l.ligne.tauxTva,
      }))
      : [{
        title: ligne.titre,
        description: ligne.description,
        quantity: '1',
        unit_price: { value: horsTaxe(f.ttcCentimes, ligne.tauxTva), currency: 'EUR' },
        vat_rate: ligne.tauxTva,
      }],
  };
};

export const creerFactureBrouillon = async (cx: Connexion, f: Facture): Promise<{ id: string; numero: string | null }> => {
  const r = await appeler<{ client_invoice?: { id?: string; number?: string | null } }>(cx, 'facture', 'POST', '/v2/client_invoices', corpsFacture(f))
    .catch((e: unknown) => {
      // Qonto ne dit pas quel compte il refuse : on le dit, par ses quatre derniers caractères.
      if (e instanceof Refus && /iban/i.test(e.message)) throw new Refus(`${e.message} (compte indiqué : …${f.iban.slice(-4)})`, 400);
      throw e;
    });
  if (!r?.client_invoice?.id) throw new Error('qonto_facture_sans_id');
  return { id: r.client_invoice.id, numero: r.client_invoice.number ?? null };
};

/**
 * Où en est une facture dans Qonto (lot 10 de l'Oracle, 20/12/2026) : `brouillon` tant que
 * Florent ne l'a pas finalisée, `finalisee` ensuite (à payer, payée), `annulee`. Une
 * lecture pour l'écran, jamais bloquante : sans clé, ou Qonto injoignable, `illisible`.
 * `url` : le lien que Qonto donne à la facture, quand il en donne un.
 */
export type EtatFactureQonto = { etat: 'brouillon' | 'finalisee' | 'annulee' | 'illisible'; url: string | null };
export const lireFactureQonto = async (env: Env, id: string): Promise<EtatFactureQonto> => {
  try {
    const cx = connexionQonto(env, await resolveApiKey(env, 'qonto'));
    const r = await appeler<{ client_invoice?: { status?: string; invoice_url?: string | null } }>(cx, 'facture_lue', 'GET', `/v2/client_invoices/${encodeURIComponent(id)}`);
    const statut = r?.client_invoice?.status;
    const url = r?.client_invoice?.invoice_url && /^https:\/\//.test(r.client_invoice.invoice_url) ? r.client_invoice.invoice_url : null;
    if (statut === 'draft') return { etat: 'brouillon', url };
    if (statut === 'unpaid' || statut === 'paid') return { etat: 'finalisee', url };
    if (statut === 'canceled') return { etat: 'annulee', url };
    return { etat: 'illisible', url: null };
  } catch {
    return { etat: 'illisible', url: null };
  }
};
