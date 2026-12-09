/**
 * Le contrat en schémas : ses exemples passent, ce qui sort du contrat est
 * refusé, et un refus ne recopie rien de l'envoi (SPEC §14.2, règle 7).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  questionnaire, confirmation, messageEmail, messageSms, reponse, valider, champPiegeRempli, LONGUEURS, MOTIFS,
  lienQuestionnaire, reponseSansDonnee, inscriptionNewsletter, contactBrevo,
  dateAvecDecalage, dateSansHeure, cle,
  inscription, adressePaiementSeance, paiementSeance, reponseInscription, reponsePaiementSeance,
  lectureCreneauLibere, confirmationCreneauLibere, reponseCreneauLibere, commandeOracle,
} from '../src/index.ts';

const EXEMPLES = join(import.meta.dirname, '..', 'exemples');
const exemple = (nom: string) => JSON.parse(readFileSync(join(EXEMPLES, nom), 'utf8'));
const SCHEMAS = { questionnaire, confirmation, 'message-email': messageEmail, 'message-sms': messageSms, reponse, 'lien-questionnaire': lienQuestionnaire, newsletter: inscriptionNewsletter, 'contact-brevo': contactBrevo,
  inscription, 'paiement-seance-adresse': adressePaiementSeance, 'paiement-seance': paiementSeance,
  'creneau-libere': lectureCreneauLibere, 'confirmer-creneau-libere': confirmationCreneauLibere, 'commande-oracle': commandeOracle } as const;

describe('les exemples du contrat sont des fixtures', () => {
  const fichiers = readdirSync(EXEMPLES).filter((f) => f.endsWith('.json'));

  it('chaque exemple a son schéma', () => {
    expect(fichiers.length).toBeGreaterThanOrEqual(9);
    for (const f of fichiers) expect(Object.keys(SCHEMAS).some((s) => f.startsWith(s)), f).toBe(true);
  });

  it.each(fichiers)('%s passe son schéma', (f) => {
    const schema = Object.entries(SCHEMAS).find(([s]) => f.startsWith(s))![1];
    const r = schema.safeParse(exemple(f));
    expect(r.error?.issues ?? []).toEqual([]);
  });

  it('des identités fictives : adresses en example.org', () => {
    for (const f of fichiers) {
      for (const adresse of readFileSync(join(EXEMPLES, f), 'utf8').match(/[\w.+-]+@[\w.-]+/g) ?? []) {
        expect(adresse, f).toMatch(/@example\.org$/);
      }
    }
  });
});

const REPERE = 'Repère-Zéphyrin';
const base = () => exemple('questionnaire-seance.json');

describe('le questionnaire (contrat §3.2)', () => {
  it('un champ inconnu est refusé, sans que son nom soit recopié', () => {
    const r = valider(questionnaire, { ...base(), [REPERE]: REPERE, identite: { ...base().identite, [`${REPERE}@example.org`]: 1 } });
    expect(r.valide).toBe(false);
    if (r.valide) return;
    expect(r.refus).toEqual({ ok: false, motif: 'invalide', champs: ['champ_inconnu', 'identite.champ_inconnu'] });
    expect(JSON.stringify(r.refus)).not.toContain('Repère');
  });

  it('une longueur dépassée : le nom du champ, pas sa valeur', () => {
    const r = valider(questionnaire, { ...base(), identite: { ...base().identite, prenom: REPERE.repeat(10) } });
    expect(r).toEqual({ valide: false, refus: { ok: false, motif: 'invalide', champs: ['identite.prenom'] } });
  });

  it('une réponse trop longue se nomme sans sa position', () => {
    const reponses = [...base().reponses, { cle: 'x', libelle: 'L', reponse: 'r'.repeat(LONGUEURS.reponse + 1) }];
    const r = valider(questionnaire, { ...base(), reponses });
    expect(r.valide || r.refus.champs).toEqual(['reponses.reponse']);
    const trop = Array.from({ length: LONGUEURS.reponses + 1 }, (_, i) => ({ cle: `q${i}`, libelle: 'L', reponse: 'non' }));
    expect(valider(questionnaire, { ...base(), reponses: trop }).valide).toBe(false);
  });

  it('declaration: false, accord refusé ou sans version : refusés', () => {
    expect(valider(questionnaire, { ...base(), declaration: false })).toMatchObject({ refus: { champs: ['declaration'] } });
    expect(valider(questionnaire, { ...base(), accord: { accepte: false, version: 1 } })).toMatchObject({ refus: { champs: ['accord.accepte'] } });
    expect(valider(questionnaire, { ...base(), accord: { accepte: true } })).toMatchObject({ refus: { champs: ['accord.version'] } });
  });

  it('jamais une référence ET un évènement', () => {
    expect(valider(questionnaire, { ...base(), evenement: 'essai-evenement' })).toMatchObject({ refus: { champs: ['evenement'] } });
    const { reference: _r, ...sans } = base();
    expect(valider(questionnaire, sans).valide).toBe(true);
  });

  it('une adresse e-mail invalide se nomme, sans être recopiée', () => {
    const r = valider(questionnaire, { ...base(), identite: { ...base().identite, email: REPERE } });
    expect(r).toEqual({ valide: false, refus: { ok: false, motif: 'invalide', champs: ['identite.email'] } });
  });

  it('un envoi qui n’est pas un objet : invalide, sans champ', () => {
    for (const envoi of [null, 'texte', 42, [base()]]) {
      expect(valider(questionnaire, envoi)).toEqual({ valide: false, refus: { ok: false, motif: 'invalide', champs: [] } });
    }
  });

  it('le champ piège : lu sur l’envoi brut', () => {
    expect(champPiegeRempli(base())).toBe(false);
    expect(champPiegeRempli({ ...base(), site_web: '' })).toBe(false);
    expect(champPiegeRempli({ ...base(), site_web: 'https://example.org' })).toBe(true);
    expect(champPiegeRempli(null)).toBe(false);
  });

  it('la clé d’envoi : 16 à 64 caractères sûrs', () => {
    expect(cle.safeParse('a'.repeat(16)).success).toBe(true);
    expect(cle.safeParse('a'.repeat(15)).success).toBe(false);
    expect(cle.safeParse('a'.repeat(65)).success).toBe(false);
    expect(cle.safeParse('abc/def+ghi=jklmno').success).toBe(false);
  });
});

describe('les briques de date', () => {
  it('une date sans heure, réelle', () => {
    expect(dateSansHeure.safeParse('1988-04-12').success).toBe(true);
    expect(dateSansHeure.safeParse('2026-02-30').success).toBe(false);
    expect(dateSansHeure.safeParse('12/04/1988').success).toBe(false);
  });

  it('une date avec son décalage', () => {
    expect(dateAvecDecalage.safeParse('2026-12-17T09:30:00+01:00').success).toBe(true);
    expect(dateAvecDecalage.safeParse('2026-12-17T09:30:00Z').success).toBe(true);
    expect(dateAvecDecalage.safeParse('2026-12-17T09:30:00').success).toBe(false);
  });
});

describe('Make (contrat §4)', () => {
  it('un échec sans motif est refusé', () => {
    expect(valider(confirmation, { ordre: 'o1', issue: 'echec' })).toMatchObject({ refus: { champs: ['motif'] } });
    expect(valider(confirmation, { ordre: 'o1', issue: 'fait' }).valide).toBe(true);
  });

  it('un motif est un code, pas un texte', () => {
    expect(valider(confirmation, { ordre: 'o1', issue: 'echec', motif: `${REPERE} a refusé` }).valide).toBe(false);
  });

  it('les refus de la porte : la liste fermée', () => {
    expect(MOTIFS).toEqual(['creneau_pris', 'hors_fenetre', 'journee_complete', 'code_invalide', 'lien_invalide', 'invalide', 'trop_de_demandes', 'ferme']);
    expect(reponse.safeParse({ ok: false, motif: 'perdu' }).success).toBe(false);
  });
});

describe('vérifier un lien de questionnaire (SPEC §14.5)', () => {
  it('la référence, et rien d’autre', () => {
    expect(valider(lienQuestionnaire, { reference: 'abc.def' }).valide).toBe(true);
    const r = valider(lienQuestionnaire, { reference: 'abc', [REPERE]: 1 });
    expect(r.valide || r.refus).toEqual({ ok: false, motif: 'invalide', champs: ['champ_inconnu'] });
  });

  it('une forme fausse ou trop longue se dit `reference`, sans sa valeur', () => {
    for (const reference of [`${REPERE} x`, 'a'.repeat(LONGUEURS.reference + 1), '', 12]) {
      const r = valider(lienQuestionnaire, { reference });
      expect(r.valide || r.refus).toEqual({ ok: false, motif: 'invalide', champs: ['reference'] });
    }
    const vide = valider(lienQuestionnaire, {});
    expect(vide.valide || vide.refus).toEqual({ ok: false, motif: 'invalide', champs: ['reference'] });
  });

  it('sa réponse ne porte que son issue', () => {
    expect(reponseSansDonnee.safeParse({ ok: true }).success).toBe(true);
    expect(reponseSansDonnee.safeParse({ ok: false, motif: 'lien_invalide' }).success).toBe(true);
    expect(reponseSansDonnee.safeParse({ ok: true, prenom: REPERE }).success).toBe(false);
  });
});

describe('la lettre d’information (SPEC §14.5)', () => {
  it('une adresse, et rien d’autre que le champ piège', () => {
    expect(valider(inscriptionNewsletter, { email: 'camille.durand@example.org' }).valide).toBe(true);
    expect(valider(inscriptionNewsletter, { email: 'pas-une-adresse' })).toEqual({ valide: false, refus: { ok: false, motif: 'invalide', champs: ['email'] } });
    expect(valider(inscriptionNewsletter, { email: 'camille.durand@example.org', prenom: 'Camille' })).toEqual({
      valide: false, refus: { ok: false, motif: 'invalide', champs: ['champ_inconnu'] },
    });
  });

  it('le champ piège rempli se voit', () => {
    expect(champPiegeRempli({ email: 'camille.durand@example.org', site_web: 'https://example.org' })).toBe(true);
    expect(champPiegeRempli(exemple('newsletter.json'))).toBe(false);
  });
});

describe('payer (SPEC §14.6.6) : le montant ne vient jamais du navigateur', () => {
  const insc = () => exemple('inscription-stage.json');

  it('une inscription qui porte un montant est refusée, sans recopier sa valeur', () => {
    const v = valider(inscription, { ...insc(), montant_centimes: 1 });
    expect(v.valide).toBe(false);
    expect(JSON.stringify(v)).not.toContain('"1"');
  });

  it('la carte ou le virement (03/12/2026), et pas de questionnaire joint', () => {
    expect(inscription.safeParse({ ...insc(), paiement: 'virement' }).success).toBe(true);
    expect(inscription.safeParse({ ...insc(), paiement: 'especes' }).success).toBe(false);
    expect(inscription.safeParse({ ...insc(), questionnaire: { version: 'suivi' } }).success).toBe(false);
  });

  it('la réponse d’une inscription : une adresse de paiement https, une échéance, un montant', () => {
    const ok = { ok: true, inscription: 'r7m2xQ9pL4kT8vZ2', montant_centimes: 16000, retenue_jusqua: '2026-12-01T15:10:00+01:00',
      paiement: { mode: 'carte', url_paiement: 'https://payment.stancer.com/payment_intents/pi_1' } };
    expect(reponseInscription.safeParse(ok).success).toBe(true);
    expect(reponseInscription.safeParse({ ...ok, paiement: { mode: 'carte', url_paiement: 'http://x.example.org' } }).success).toBe(false);
    expect(reponseInscription.safeParse({ ...ok, nom: 'Martin' }).success).toBe(false);
    // Sans échéance (la place ne s'échoit plus) ; par virement, sans adresse de paiement.
    const { retenue_jusqua: _, ...sansEcheance } = ok;
    expect(reponseInscription.safeParse(sansEcheance).success).toBe(true);
    expect(reponseInscription.safeParse({ ...sansEcheance, paiement: { mode: 'virement' } }).success).toBe(true);
    expect(reponseInscription.safeParse({ ...sansEcheance, paiement: { mode: 'virement', url_paiement: 'https://x.example.org' } }).success).toBe(false);
  });

  it('la page de paiement d’une séance : une adresse https, rien d’autre', () => {
    const ok = { ok: true, libelle: 'Séance du 3 décembre 2026', montant_centimes: 8000, adresse_requise: false, paiement: 'pret',
      url_paiement: 'https://payment.stancer.com/test_x/pi_1' };
    expect(reponsePaiementSeance.safeParse(ok).success).toBe(true);
    expect(reponsePaiementSeance.safeParse({ ...ok, url_paiement: 'http://x.example.org' }).success).toBe(false);
    expect(reponsePaiementSeance.safeParse({ ...ok, prenom: 'Émilie' }).success).toBe(false);
  });
});

describe('un créneau libéré (06/12/2026)', () => {
  const ISO = '2026-12-17T10:00:00+01:00';
  const RDV = { seance: 'Séance individuelle', duree_min: 75, lieu: '2 avenue de Verdun, 31290 Villefranche-de-Lauragais' };
  it('chaque état a sa forme, et rien de plus', () => {
    expect(reponseCreneauLibere.safeParse({ ok: true, etat: 'propose', actuel: ISO, propose: ISO, ...RDV }).success).toBe(true);
    expect(reponseCreneauLibere.safeParse({ ok: true, etat: 'deplace', nouveau: ISO, ...RDV }).success).toBe(true);
    expect(reponseCreneauLibere.safeParse({ ok: true, etat: 'pris', actuel: ISO }).success).toBe(true);
    expect(reponseCreneauLibere.safeParse({ ok: true, etat: 'change' }).success).toBe(true);
    // Un nom, un e-mail, l'identifiant de la séance : jamais.
    expect(reponseCreneauLibere.safeParse({ ok: true, etat: 'pris', actuel: ISO, prenom: 'Émilie' }).success).toBe(false);
    expect(reponseCreneauLibere.safeParse({ ok: true, etat: 'change', actuel: ISO }).success).toBe(false);
  });
  it('la confirmation porte une clé ; la lecture, non', () => {
    expect(confirmationCreneauLibere.safeParse({ jeton: 'a.b' }).success).toBe(false);
    expect(lectureCreneauLibere.safeParse({ jeton: 'a.b', cle: 'cle-essai-00000001-xyz' }).success).toBe(false);
  });
});
