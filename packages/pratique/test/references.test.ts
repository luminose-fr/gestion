/**
 * Les références du gabarit (brief du 06/12/2026, « Prouver ») : chaque message
 * et chaque alerte, rendus avec un jeu d'essai, en HTML et en texte, gardés
 * dans `test/references/`. Un changement du gabarit se relit dans ces
 * fichiers : c'est leur différence que la revue regarde, comme une golden
 * fixture de prompt.
 *
 * Régénérer après un changement voulu :
 *   REFERENCES=ecrire npx vitest run test/references.test.ts
 *
 * Les textes sont ceux d'un jeu d'essai, pas ceux que Florent saisit dans
 * Réglages › Messages : ici, on éprouve l'habillage. Noms inventés, IBAN
 * factice (l'exemple de la norme).
 */
import { describe, it, expect } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { composerCourriel, familleDuMessage, MISE_EN_PAGE_DEFAUT, type MiseEnPage } from '../src/courriel.ts';
import { composerAlerte, type Alerte } from '../src/alerte.ts';

const DOSSIER = join(import.meta.dirname, 'references');
const ECRIRE = process.env.REFERENCES === 'ecrire';

const PAGE: MiseEnPage = {
  ...MISE_EN_PAGE_DEFAUT,
  iban: 'FR76 3000 6000 0112 3456 7890 189', bic: 'AGRIFRPP',
  telephone: '06 00 00 00 00', email: 'contact@exemple.fr', finSms: 'Pour me répondre : 06 00 00 00 00',
};

const RDV = {
  prenom: 'Camille', seance: 'Séance individuelle', jour: 'lundi 14 décembre', quand: 'lundi 14 décembre à 9 h 30',
  lieu: 'au 2 avenue de Verdun, Le Moulin de Barrelles, 31290 Villefranche-de-Lauragais', visio: '', montant: '80 €',
  lien_paiement: 'https://www.luminose.fr/#paiement=exemple.jeton.signe',
  reglement_sur_place: 'Pour une séance sur place, vous pouvez aussi régler en espèces le jour même, en me prévenant.',
  questionnaire: 'Avant la séance, merci de remplir le questionnaire de santé (moins de 5 minutes) : https://www.luminose.fr/#r=exemple.jeton',
  enregistrement: '', objet_virement: 'Camille Martin, 14 décembre',
};
const STAGE = {
  prenom: 'Jean-Luc', evenement: 'Journée de breathwork holotropique en groupe', dates: 'samedi 12 décembre',
  lieu: 'à Montesquieu-Lauragais', montant: '90 €', reste_a_payer: '90 €',
  lien_paiement: 'https://www.luminose.fr/inscription/#paiement=exemple.jeton.signe', objet_virement: 'Jean-Luc Martin, 12 décembre',
};

/** Le jeu d'essai : un texte par message, écrit comme la maquette du 06/12. */
const MESSAGES: { nom: string; cle: string; objet: string; corps: string; valeurs: Record<string, string>; page?: MiseEnPage }[] = [
  {
    nom: 'seance_confirmation', cle: 'seance_confirmation', valeurs: RDV,
    objet: 'Votre rendez-vous du {{quand}}',
    corps: 'Bonjour {{prenom}},\n\nVotre rendez-vous est confirmé. Je me réjouis de vous recevoir.\n\n{{faits}}\n\n{{questionnaire}}\n\nPour régler en ligne avant la séance :\n{{lien_paiement}}\n\n{{reglement_sur_place}}\n\nUn empêchement ? Répondez simplement à ce message.\n\nFlorent',
  },
  {
    nom: 'seance_paiement_rappel', cle: 'seance_paiement_rappel', valeurs: RDV,
    objet: 'Votre séance du {{jour}} : le règlement',
    corps: 'Bonjour {{prenom}},\n\nVotre séance approche, et je n’ai pas encore reçu votre règlement.\n\n{{faits}}\n\n{{lien_paiement}}\n\nOu par virement : {{coordonnees_bancaires}}\n\nFlorent',
  },
  {
    nom: 'seance_rappel', cle: 'seance_rappel', valeurs: { ...RDV, lien_paiement: '' },
    objet: 'À bientôt : votre séance du {{jour}}',
    corps: 'Bonjour {{prenom}},\n\nUn petit rappel de notre rendez-vous.\n\n{{faits}}\n\n{{questionnaire}}\n\nFlorent',
  },
  {
    nom: 'seance_annulation', cle: 'seance_annulation', valeurs: { ...RDV, questionnaire: '', lien_paiement: '' },
    objet: 'Votre rendez-vous du {{jour}} est annulé',
    corps: 'Bonjour {{prenom}},\n\nVotre rendez-vous est annulé.\n\n{{faits}}\n\nPour en reprendre un : https://www.luminose.fr/rendez-vous/\n\nFlorent',
  },
  {
    nom: 'inscription_confirmation', cle: 'inscription_confirmation', valeurs: { ...STAGE, reste_a_payer: '', lien_paiement: '' },
    objet: 'Votre inscription : {{evenement}}',
    corps: 'Bonjour {{prenom}},\n\nVotre paiement est bien reçu : votre place est confirmée.\n\n{{faits}}\n\nJe vous écrirai la semaine précédente avec les infos pratiques. En attendant, la vidéo de présentation : https://www.luminose.fr/breathwork/video/\n\nFlorent',
  },
  {
    nom: 'inscription_paiement_attente', cle: 'inscription_paiement_attente', valeurs: STAGE,
    objet: 'Votre place est gardée : {{evenement}}',
    corps: 'Bonjour {{prenom}},\n\nVotre place à la journée vous attend, le temps de votre virement.\n\n{{faits}}\n\n{{coordonnees_bancaires}}\n\nVous préférez payer par carte ?\n{{lien_paiement}}\n\nUn empêchement ? Répondez simplement à ce message.\n\nFlorent',
  },
  {
    nom: 'inscription_relance', cle: 'inscription_relance', valeurs: STAGE,
    objet: 'Votre place à « {{evenement}} »',
    corps: 'Bonjour {{prenom}},\n\nVotre place à la journée de breathwork holotropique vous attend, mais je n’ai pas encore reçu votre paiement.\n\n{{faits}}\n\n{{lien_paiement}}\n\nOu par virement : {{coordonnees_bancaires}}\n\nUn empêchement ? Répondez simplement à ce message.\n\nFlorent',
  },
  {
    nom: 'creneau_libere', cle: 'creneau_libere',
    valeurs: { prenom: 'Camille', rendez_vous_actuel: 'jeudi 17 décembre à 14 h', creneau_libere: 'mardi 15 décembre à 10 h', lien_deplacement: 'https://www.luminose.fr/#d=exemple.jeton' },
    objet: 'Un créneau s’est libéré',
    corps: 'Bonjour {{prenom}},\n\nUn créneau plus proche s’est libéré.\n\n{{faits}}\n\n{{lien_deplacement}}\n\nFlorent',
  },
  // ─── Les cas limites ───
  {
    nom: 'limite_sans_montant_sans_lieu', cle: 'seance_confirmation', valeurs: { ...RDV, montant: '', lieu: '', lien_paiement: '', questionnaire: '', reglement_sur_place: '' },
    objet: 'Votre rendez-vous du {{quand}}',
    corps: 'Bonjour {{prenom}},\n\nVotre rendez-vous est confirmé.\n\n{{faits}}\n\nPour régler : {{lien_paiement}}\n\nFlorent',
  },
  {
    nom: 'limite_evenement_long_apostrophe', cle: 'inscription_relance',
    valeurs: { ...STAGE, prenom: 'Ma’ëlle d’Orléans', evenement: 'Week-end de breathwork holotropique et d’intégration en pleine nature, en résidence', objet_virement: 'Ma’ëlle d’Orléans, 12 décembre' },
    objet: 'Votre place à « {{evenement}} »',
    corps: 'Bonjour {{prenom}},\n\nVotre place vous attend.\n\n{{faits}}\n\n{{lien_paiement}}\n\nOu par virement : {{coordonnees_bancaires}}\n\nFlorent',
  },
  {
    nom: 'limite_coordonnees_vides', cle: 'inscription_relance', valeurs: STAGE, page: { ...PAGE, iban: '', bic: '' },
    objet: 'Votre place à « {{evenement}} »',
    corps: 'Bonjour {{prenom}},\n\nVotre place vous attend.\n\n{{faits}}\n\n{{lien_paiement}}\n\nOu par virement : {{coordonnees_bancaires}}\n\nFlorent',
  },
  {
    nom: 'limite_lien_dans_la_phrase', cle: 'seance_paiement_rappel', valeurs: RDV,
    objet: 'Votre séance du {{jour}}',
    corps: 'Bonjour {{prenom}},\n\nVous pouvez {{lien_paiement}} dès maintenant, ou régler sur place. {{questionnaire}}\n\nFlorent',
  },
];

/** Les alertes, avec les mêmes personnes inventées. */
const ALERTES: { nom: string; alerte: Alerte }[] = [
  {
    nom: 'alerte_reservation',
    alerte: {
      titre: 'Nouvelle réservation', precision: 'Séance individuelle, mar. 15 déc. à 14 h',
      phrase: 'Camille Martin a réservé : Séance individuelle, mardi 15 décembre à 14 h, sur place.',
      faits: [
        { nom: 'Personne', valeur: 'Camille Martin' },
        { nom: 'Pour', valeur: 'Séance individuelle\nmardi 15 décembre à 14 h, sur place' },
        { nom: 'À faire', etiquette: 'À rattacher', valeur: 'à une fiche, ou en créer une' },
      ],
      bouton: { libelle: 'Ouvrir la séance', adresse: 'https://gestion-recette.luminose.fr/#agenda/seance-essai' },
    },
  },
  {
    nom: 'alerte_questionnaire',
    alerte: {
      ton: 'alerte',
      titre: 'Questionnaire de santé reçu', precision: 'Bob Durand',
      phrase: 'Bob Durand vient de l’envoyer. Il est à relire avant la séance.',
      faits: [
        { nom: 'Personne', valeur: 'Bob Durand' },
        { nom: 'Pour', valeur: 'Séance de breathwork holotropique\nmardi 15 décembre à 14 h' },
        { nom: 'À faire', etiquette: 'À relire', valeur: 'avant le mardi 15 décembre' },
      ],
      bouton: { libelle: 'Ouvrir le questionnaire', adresse: 'https://gestion-recette.luminose.fr/#clients/questionnaire/q-essai' },
      note: 'Aucune réponse de santé n’est écrite dans cet e-mail.',
    },
  },
  {
    nom: 'alerte_paiement',
    alerte: {
      ton: 'succes',
      titre: 'Paiement reçu', precision: '80 €, Camille Martin',
      phrase: 'Camille Martin a payé 80 € en ligne.',
      faits: [
        { nom: 'Personne', valeur: 'Camille Martin' },
        { nom: 'Pour', valeur: 'Séance individuelle\nmardi 15 décembre à 14 h' },
        { nom: 'Montant', valeur: '80 €' },
      ],
      bouton: { libelle: 'Ouvrir la séance', adresse: 'https://gestion-recette.luminose.fr/#agenda/seance-essai' },
    },
  },
  {
    nom: 'alerte_echec',
    alerte: {
      ton: 'erreur',
      titre: 'Un message n’est pas parti', precision: 'E-mail « Confirmation », Camille Martin',
      phrase: 'L’e-mail « Confirmation » pour Camille Martin n’a pas pu partir.',
      faits: [
        { nom: 'Personne', valeur: 'Camille Martin' },
        { nom: 'Message', valeur: 'E-mail · Confirmation' },
        { nom: 'Raison', valeur: 'L’envoi n’a jamais été confirmé' },
        { nom: 'À faire', etiquette: 'À vérifier', valeur: 'prévenir la personne autrement' },
      ],
      bouton: { libelle: 'Ouvrir la séance', adresse: 'https://gestion-recette.luminose.fr/#agenda/seance-essai' },
    },
  },
  {
    nom: 'alerte_annulation',
    alerte: {
      ton: 'erreur',
      titre: 'Annulation', precision: 'Séance individuelle, mar. 15 déc. à 14 h',
      phrase: 'Camille Martin a annulé son rendez-vous, le 14 décembre, à moins de 48 h.',
      faits: [
        { nom: 'Personne', valeur: 'Camille Martin' },
        { nom: 'Pour', valeur: 'Séance individuelle\nmardi 15 décembre à 14 h' },
        { nom: 'À faire', etiquette: 'À décider', valeur: 'séance due, sauf force majeure' },
      ],
      bouton: { libelle: 'Ouvrir la fiche', adresse: 'https://gestion-recette.luminose.fr/#clients/fiche-essai' },
    },
  },
];

const comparer = (fichier: string, contenu: string) => {
  const chemin = join(DOSSIER, fichier);
  if (ECRIRE || !existsSync(chemin)) {
    mkdirSync(DOSSIER, { recursive: true });
    writeFileSync(chemin, contenu);
    if (!ECRIRE) throw new Error(`Référence absente, écrite : ${fichier}. Relisez-la, puis relancez.`);
    return;
  }
  expect(contenu, `${fichier} a changé : relisez la différence, puis REFERENCES=ecrire`).toBe(readFileSync(chemin, 'utf8'));
};

describe('les références des e-mails aux personnes', () => {
  for (const m of MESSAGES) {
    it(m.nom, () => {
      const c = composerCourriel({ objet: m.objet, corps: m.corps }, m.valeurs, m.page ?? PAGE, familleDuMessage(m.cle));
      // Aucun champ oublié, aucune adresse d'action en clair dans le HTML.
      expect(c.html).not.toMatch(/\{\{\w+\}\}/);
      expect(c.html).not.toContain('>https://');
      comparer(`${m.nom}.html`, c.html);
      comparer(`${m.nom}.txt`, `Objet : ${c.objet}\nAperçu : ${c.entree}\n\n${c.texte}\n`);
    });
  }
});

describe('les références des alertes', () => {
  for (const a of ALERTES) {
    it(a.nom, () => {
      const c = composerAlerte(a.alerte, true);
      expect(c.objet.startsWith('[Recette] ')).toBe(true);
      comparer(`${a.nom}.html`, c.html);
      comparer(`${a.nom}.txt`, `Objet : ${c.objet}\nNotification : ${c.objet} — ${c.phrase}\n\n${c.texte}\n`);
    });
  }
});
