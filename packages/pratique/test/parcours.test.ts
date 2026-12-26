import { describe, it, expect } from 'vitest';
import {
  ETAPES_PARCOURS, effetsDuFlux, effetsDuParcours, tousLesParcours, parcoursDuRendezVous,
  type Noeud, type Parcours, type TypeDuParcours,
} from '../src/index.ts';

// Le garde-fou des diagrammes : aucun renvoi vers un module disparu, aucun module oublié.
const type = (x: Partial<TypeDuParcours>): TypeDuParcours => ({
  cle: 'seance', libelle: 'Séance', nature: 'seance', dureeMin: 90, lieu: 'sur_place', montantCentimes: 8000, etatPaiementDefaut: 'a_payer',
  questionnaireRequis: false, conditionsAnnulation: true, listeAttenteProposee: true, fenetreDebutH: 504, reservableEnLigne: true, ...x,
});
const REGLAGES = {
  rappel_email_avant_h: 72, rappel_sms_avant_h: 48, rappel_heure: 8, rappel_paiement_avant_h: 168, rappel_questionnaire_avant_h: 72, rappel_virement_avant_h: 96,
  retenue_carte_h: 1, relance_inscription_h: 72, relance_avant_stage_h: 168, a_contacter_inscription_h: 168, a_contacter_avant_stage_h: 120,
  liste_attente_creneau_min_h: 48, liste_attente_personnes_max: 8, oracle_prix_centimes: 3500, oracle_port_centimes: 800,
};
const BREATHWORK = type({ cle: 'seance_breathwork', libelle: 'Breathwork', questionnaireRequis: true, listeAttenteProposee: false, montantCentimes: 14000 });
const RENCONTRE = type({ cle: 'rencontre', libelle: 'Rencontre', nature: 'rencontre', dureeMin: 20, lieu: 'visio_ou_appel', montantCentimes: 0, etatPaiementDefaut: 'offerte', listeAttenteProposee: false, fenetreDebutH: 12 });
const SUIVI = type({ cle: 'suivi_integration', libelle: 'Suivi', dureeMin: 30, montantCentimes: 0, listeAttenteProposee: false, reservableEnLigne: false });
const DISTANCE = type({ cle: 'seance_distance', libelle: 'À distance', lieu: 'visio' });
const tous = tousLesParcours([type({}), BREATHWORK, RENCONTRE, SUIVI, DISTANCE], REGLAGES);
const texte = (p: Parcours) => JSON.stringify(p.phases);

describe('les parcours face au référentiel du Flux', () => {
  const connus = effetsDuFlux();
  const cites = new Set(tous.flatMap(effetsDuParcours));

  it('chaque renvoi mène à un module qui existe', () => {
    const ids = new Set(connus.map((x) => x.effet.id));
    expect([...cites].filter((id) => !ids.has(id))).toEqual([]);
  });

  it('chaque module des rendez-vous, des stages et des ventes est dans un parcours', () => {
    // La lettre d'information d'un stage est la même par carte et par virement : un seul renvoi.
    const memes = ['st_virement_lettre'];
    const oublies = connus.filter((x) => x.typologie !== 'tout' && !cites.has(x.effet.id)).map((x) => x.effet.id);
    expect(oublies).toEqual(memes);
  });

  it('des identifiants uniques, une case par étape, aucune question sans deux réponses', () => {
    expect(new Set(tous.map((p) => p.id)).size).toBe(tous.length);
    const voir = (l: Noeud[]): void => l.forEach((n) => {
      if (n.forme === 'si') { expect(n.branches.length, n.question).toBeGreaterThan(1); n.branches.forEach((b) => voir(b.suite)); }
      if (n.forme === 'liste' || n.forme === 'regles') expect(n.lignes.length).toBeGreaterThan(0);
    });
    for (const p of tous) { expect(p.cases, p.id).toHaveLength(ETAPES_PARCOURS.length); p.phases.forEach((f) => voir(f.noeuds)); }
  });
});

describe('un parcours suit les réglages de son type', () => {
  it('payant ou non, à distance ou non, avec questionnaire ou non', () => {
    const [seance, breathwork, rencontre, suivi, distance] = tous;
    expect(texte(seance)).toContain('En espèces, le jour même');
    expect(texte(distance)).not.toMatch(/[Ee]spèces, le jour|passer aux espèces/);
    expect(texte(rencontre)).not.toMatch(/IBAN|Liste noire|paiement/);
    expect(texte(rencontre)).toContain('trois questions');
    expect(texte(seance)).not.toContain('uestionnaire');
    expect(texte(breathwork)).toContain('Questionnaire court');
    expect(suivi.phases[0].titre).toBe('Vous le posez dans Gestion');
  });

  it('les délais viennent des réglages ; à zéro, la règle est dite coupée', () => {
    const p = parcoursDuRendezVous(type({}), { ...REGLAGES, rappel_email_avant_h: 120, rappel_sms_avant_h: 0 });
    const lignes = p.phases.flatMap((f) => f.noeuds).flatMap((n) => (n.forme === 'regles' ? n.lignes : []));
    expect(lignes.find((l) => l.alors[0].effet === 'rdv_rappel_email')?.quand).toBe('J-5');
    expect(lignes.find((l) => l.alors[0].effet === 'rdv_rappel_sms')).toMatchObject({ quand: 'Coupé', coupe: true });
    expect(p.cases[5]).toBe('J-7 si impayée, J-5');
  });
});
