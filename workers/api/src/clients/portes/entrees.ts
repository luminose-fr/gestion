/**
 * Les entrées nommées que gestion ouvre à la porte (SPEC §14.3) —
 * `PortePublique`, exportée par `src/index.ts`. La porte de service, par où l'ancienne automatisation
 * confirmait ses ordres, a fermé avec la v3.19 (§14.6.9) : gestion remet lui-même.
 *
 * **Le seul fichier qui connaît `WorkerEntrypoint`.** Les fonctions de S2a
 * (`publique.ts`…) ne savent rien du transport et ne changent pas
 * de signature ; ces classes ne font que les envelopper. Elles n'ont pas
 * d'adresse : seul un Worker qui déclare la liaison les atteint, et aucune
 * route de `fetch` n'y mène.
 *
 * **Une panne lève un code fixe**, jamais l'exception d'origine ni l'envoi : la
 * porte sert un 5xx. Gestion journalise ce code, et rien d'autre (règle 7).
 */
import { WorkerEntrypoint } from 'cloudflare:workers';
import { avecReglages } from '../../reglages';
import type {
  PortePublique as ContratPublique, Reponse,
} from '@luminose/contrat';
import type { Env } from '../../env';
import { questionnaire, verifierLienQuestionnaire, etatLienQuestionnaire } from './publique';
import { inscrire, etatInscription, verifierCodePromo, payerInscription } from './inscription';
import { ouvrirPaiementSeance, etatPaiementSeance, adressePaiementSeance } from './paiement-seance';
import { creneaux, reserver } from './reservation';
import { adresseADemander } from './adresse';
import { changerReglementSeance, changerReglementInscription } from './reglement';
import { bloquerCreneau, bloquerPlace } from './blocage';
import { lireCreneauLibere, confirmerCreneauLibere } from './creneau-libere';
import { inscrireNewsletter } from './newsletter';
import { remettreLesContactsAussitot } from '../contacts';
import { commanderOracle, etatCommandeOracle, prixOracle } from '../oracle';
import { signaler, FAMILLES_DU_SITE } from '../../changements';

/** Les codes qu'une entrée lève. Le texte d'une erreur levée par S2a n'en sort pas. */
export type CodePanne = 'porte.panne' | 'porte.non_reliee' | 'porte.non_configuree' | 'porte.suite';

/** Le code d'une panne, d'après les incidents que S2a lève — et `porte.panne` pour tout le reste. */
const codeDe = (erreur: unknown): CodePanne => {
  const message = erreur instanceof Error ? erreur.message : '';
  if (message === 'incident: base_non_reliee') return 'porte.non_reliee';
  if (message === 'incident: portes_secret_absent' || message === 'incident: newsletter_en_attente') return 'porte.non_configuree';
  return 'porte.panne';
};

/** Journalise le code, et lève une erreur qui ne porte que lui. */
const panne = (erreur: unknown): never => {
  const code = codeDe(erreur);
  console.error(code);
  throw new Error(code);
};

export class PortePublique extends WorkerEntrypoint<Env> implements ContratPublique {
  /**
   * Gestion tient le `waitUntil` : la fiche se complète APRÈS la réponse
   * (§14.6.1, point 10), et la porte n'attend pas qu'elle le soit. Si ce
   * travail échoue, le passage planifié le reprend (`fiche_completee_le` vide).
   */
  async questionnaire(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await questionnaire(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }).then(() => signaler(this.env, this.ctx, FAMILLES_DU_SITE)));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  async lienQuestionnaire(envoi: unknown): Promise<Reponse> {
    try {
      return await verifierLienQuestionnaire(await avecReglages(this.env), envoi, Date.now());
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Lot 8 : l'état du lien, sans rien de la personne ni de la séance. Rien n'est écrit. */
  async etatLienQuestionnaire(envoi: unknown): Promise<Reponse> {
    try {
      return await etatLienQuestionnaire(await avecReglages(this.env), envoi, Date.now());
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Une lecture : rien n'est écrit (contrat §3.1). */
  async creneaux(lecture: unknown): Promise<Reponse> {
    try {
      return await creneaux(await avecReglages(this.env), lecture, Date.now());
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Ce qui dépend de qui est la personne — l'alerte d'une fiche ambiguë — se fait après la réponse. */
  async reserver(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await reserver(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }).then(() => signaler(this.env, this.ctx, FAMILLES_DU_SITE)));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Garder un créneau quinze minutes (15/12/2026) : rien ne part, rien de la personne n'est écrit. */
  async bloquerCreneau(envoi: unknown): Promise<Reponse> {
    try {
      return await bloquerCreneau(await avecReglages(this.env), envoi, Date.now());
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Garder une place d'un stage quinze minutes (15/12/2026). */
  async bloquerPlace(envoi: unknown): Promise<Reponse> {
    try {
      return await bloquerPlace(await avecReglages(this.env), envoi, Date.now());
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** L'adresse part chez Brevo dans la réponse ; gestion n'en garde rien (newsletter.ts). */
  async newsletter(envoi: unknown): Promise<Reponse> {
    try {
      return await inscrireNewsletter(await avecReglages(this.env), envoi);
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Une inscription à un stage (§14.6.6) : l'alerte d'une fiche ambiguë, ou l'annulation d'un paiement inutile, après la réponse. */
  async inscrire(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await inscrire(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }).then(() => signaler(this.env, this.ctx, FAMILLES_DU_SITE)));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Ce que ferait un code promo : rien n'est écrit. */
  async codePromo(envoi: unknown): Promise<Reponse> {
    try {
      return await verifierCodePromo(await avecReglages(this.env), envoi, Date.now());
    } catch (erreur) {
      return panne(erreur);
    }
  }

  async etatInscription(envoi: unknown): Promise<Reponse> {
    try {
      const reponse = await etatInscription(await avecReglages(this.env), envoi, Date.now());
      signaler(this.env, this.ctx, FAMILLES_DU_SITE);
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Payer une inscription par le lien reçu (03/12/2026) : une place reprise se voit dans la console. */
  async paiementInscription(envoi: unknown): Promise<Reponse> {
    try {
      const reponse = await payerInscription(await avecReglages(this.env), envoi, Date.now());
      signaler(this.env, this.ctx, FAMILLES_DU_SITE);
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Le paiement d'une séance (§14.6.6) : le paiement se crée chez Stancer, par gestion. */
  async paiementSeance(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await ouvrirPaiementSeance(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** L'adresse de facturation, puis le paiement se prépare : l'ordre de Stancer part après la réponse. */
  /** 21/12/2026 : faut-il demander l'adresse de facturation. Une lecture, rien n'est écrit. */
  async adresseConnue(envoi: unknown): Promise<Reponse> {
    try {
      return await adresseADemander(await avecReglages(this.env), envoi);
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** 21/12/2026 : une séance réservée par carte passe aux espèces ; ce qui attendait la carte part après la réponse. */
  async reglementSeance(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await changerReglementSeance(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }).then(() => signaler(this.env, this.ctx, FAMILLES_DU_SITE)));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** 21/12/2026 : une inscription par carte, non payée, passe au virement. */
  async reglementInscription(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await changerReglementInscription(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }).then(() => signaler(this.env, this.ctx, FAMILLES_DU_SITE)));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  async adressePaiementSeance(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await adressePaiementSeance(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }).then(() => signaler(this.env, this.ctx, FAMILLES_DU_SITE)));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  async etatPaiementSeance(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await etatPaiementSeance(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Ce que propose le lien d'un créneau libéré (§14.6.8). Une lecture : rien n'est écrit. */
  async creneauLibere(envoi: unknown): Promise<Reponse> {
    try {
      return await lireCreneauLibere(await avecReglages(this.env), envoi, Date.now());
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Le prix de l'Oracle, tel que réglé (§14.6.9) : ce que le site affiche. Une lecture. */
  async prixOracle(lecture: unknown): Promise<Reponse> {
    try {
      return await prixOracle(this.env, lecture);
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Commander l'Oracle (lot 7) : la commande, son montant fixé par gestion, le paiement chez Stancer. */
  async commanderOracle(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await commanderOracle(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Au retour de Stancer : gestion relit le paiement de la commande et décide. */
  async etatCommandeOracle(envoi: unknown): Promise<Reponse> {
    try {
      const env = await avecReglages(this.env);
      const reponse = await etatCommandeOracle(env, envoi, Date.now());
      // Payé : l'acheteur est dans Brevo en quelques secondes, comme après une réservation (24/12/2026).
      if (reponse.ok && 'paiement' in reponse && reponse.paiement === 'recu') this.ctx.waitUntil(remettreLesContactsAussitot(env));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }

  /** Avancer son rendez-vous : l'agenda, les messages, l'alerte et la cascade après la réponse. */
  async confirmerCreneauLibere(envoi: unknown): Promise<Reponse> {
    try {
      const { reponse, suite } = await confirmerCreneauLibere(await avecReglages(this.env), envoi, Date.now());
      this.ctx.waitUntil(suite().catch(() => { console.error('porte.suite' satisfies CodePanne); }).then(() => signaler(this.env, this.ctx, FAMILLES_DU_SITE)));
      return reponse;
    } catch (erreur) {
      return panne(erreur);
    }
  }
}
