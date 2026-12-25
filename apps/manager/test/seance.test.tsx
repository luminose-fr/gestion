/**
 * @vitest-environment jsdom
 *
 * L'écran d'une séance selon le moment (refonte, lot 4) : avant, entretien
 * préalable, après — et la fenêtre unique pour poser et déplacer.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import { SeanceView } from '../components/Clients/SeanceView';
import { PoserRendezVous } from '../components/Clients/PoserRendezVous';
import * as Clients from '../services/clientsService';
import { FICHE, NOTES, routesChargees, SEANCE, SEANCE_DETAILLEE } from './helpers/clients';

if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** Une séance à venir, dans un an : jamais « passée » pendant que la suite tourne. */
const AVENIR = { debut: '2099-01-11T09:30:00+01:00', fin: '2099-01-11T11:00:00+01:00' };
const PASSEE = { debut: '2020-01-13T09:30:00+01:00', fin: '2020-01-13T11:00:00+01:00' };

describe('une séance, selon le moment', () => {
  it('effacée de Google Agenda : l’encart le dit, et « Remettre dans l’agenda » la réécrit', async () => {
    routesChargees();
    const lire = vi.spyOn(Clients, 'lireSeance').mockResolvedValueOnce({ ...SEANCE_DETAILLEE, ...AVENIR, effaceeDeLAgenda: true }).mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR });
    vi.spyOn(Clients, 'lireNotesSeance').mockResolvedValue(NOTES);
    const remettre = vi.spyOn(Clients, 'remettreDansLAgenda').mockResolvedValue({ id: SEANCE.id });
    const { container, findByText } = render(<SeanceView id={SEANCE.id} />);
    fireEvent.click(await findByText('Remettre dans l’agenda'));
    await waitFor(() => expect(container.textContent).not.toContain('Effacée de Google Agenda'));
    expect(remettre).toHaveBeenCalledWith(SEANCE.id);
    expect(lire).toHaveBeenCalledTimes(2);
  });

  it('avant : Déplacer, Noter reçu, Annuler ; pas de « Terminer » ; le téléphone et l’e-mail en tête', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, questionnaire: 'relu', questionnaireId: 'q-1' });
    const { container, getByText, getByRole, queryByRole } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('Histoire du rendez-vous'));
    expect(getByRole('button', { name: 'Déplacer' })).toBeTruthy();
    expect(getByRole('button', { name: 'Noter reçu' })).toBeTruthy();
    expect(getByRole('button', { name: 'Annuler la séance…' })).toBeTruthy();
    expect(queryByRole('button', { name: /^Terminer/ })).toBeNull();
    expect(getByText('+33 6 39 98 00 01').getAttribute('href')).toBe('tel:+33639980001');
    expect(container.querySelector('a[href="mailto:emilie.martin@example.org"]')).not.toBeNull();
    expect(container.textContent).toContain('✓Relu');
    // Avant la séance, la somme se dit sans alerte : elle n'est pas en retard.
    expect(container.textContent).not.toContain('À encaisser');
  });

  it('le questionnaire : les questions à regarder, jamais la réponse', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, questionnaire: 'non_relu', questionnaireId: 'q-1' });
    const { container, getByRole } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('1 réponse à regarder'));
    expect(container.textContent).toContain('Question d’essai une');
    expect(container.textContent).not.toContain('Question d’essai deux');
    expect(container.textContent).not.toContain('Oui, texte d’essai');
    expect(getByRole('link', { name: 'Lire le questionnaire' }).getAttribute('href')).toBe('#clients/questionnaire/q-1');
  });

  it('le questionnaire d’un mineur : l’autorisation parentale se dit sur la séance', async () => {
    routesChargees();
    const lu = await Clients.lireQuestionnaireSante('q-1');
    vi.spyOn(Clients, 'lireQuestionnaireSante').mockResolvedValue({ ...lu, autorisationAObtenir: true });
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, questionnaire: 'non_relu', questionnaireId: 'q-1' });
    const { container } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('Moins de 18 ans : autorisation parentale à obtenir'));
  });

  it('entretien préalable : la provenance, et « Compléter » ce qui manque sans quitter la séance', async () => {
    routesChargees();
    const modifier = vi.spyOn(Clients, 'modifierFiche').mockResolvedValue({ id: 'fiche-1' });
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, nature: 'rencontre', provenance: 'Google Ads · mot-clé : hypnose arrêt tabac' });
    const { container, getAllByRole, getByRole, getByLabelText, queryByLabelText } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('Fiche à compléter'));
    expect(container.textContent).toContain('Venue par Google Ads · mot-clé : hypnose arrêt tabac');
    expect(container.textContent).toContain('Adresse, profession, personne de confiance');
    fireEvent.click(getAllByRole('button', { name: 'Compléter' })[0]);
    expect(getByRole('dialog').textContent).toContain('Compléter la fiche d’Émilie');
    // Seulement ce qui manque : le téléphone est connu.
    expect(queryByLabelText('E-mail')).toBeNull();
    fireEvent.change(getByLabelText('Profession'), { target: { value: 'Texte d’essai' } });
    fireEvent.blur(getByLabelText('Profession'));
    await waitFor(() => expect(modifier).toHaveBeenCalledWith('fiche-1', { profession: 'Texte d’essai' }));
    expect(getByLabelText('Profession')).toBeTruthy();
  });

  it('« Compléter » : un refus garde la fenêtre ouverte, avec le message', async () => {
    routesChargees();
    vi.spyOn(Clients, 'modifierFiche').mockRejectedValue(new Clients.ErreurClients('Refus d’essai.', 400));
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, nature: 'rencontre' });
    const { container, getAllByRole, getByLabelText, getByRole } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('Fiche à compléter'));
    fireEvent.click(getAllByRole('button', { name: 'Compléter' })[0]);
    fireEvent.change(getByLabelText('Profession'), { target: { value: 'Texte d’essai' } });
    fireEvent.click(getByRole('button', { name: 'Terminé' }));
    await waitFor(() => expect(getByRole('alert').textContent).toContain('Refus d’essai.'));
    expect((getByLabelText('Profession') as HTMLInputElement).value).toBe('Texte d’essai');
  });

  it('un entretien dont la fiche est complète n’en parle pas', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireFiche').mockResolvedValue({ ...FICHE, profession: 'x', adresse: 'x', codePostal: '31000' });
    const confiance = vi.spyOn(Clients, 'lireConfiance').mockResolvedValue({ confiance: { civilite: null, prenom: 'Léo', nom: null, telephone: null, email: null, misAJourLe: null } });
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, nature: 'rencontre' });
    const { container } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(confiance).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toContain('Provenance inconnue'));
    expect(container.textContent).not.toContain('Fiche à compléter');
  });

  it('une absence non réglée se voit en rouge, comme une dette', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...PASSEE, statut: 'absent', etatPaiement: 'a_payer' });
    const { container } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('×À régulariser avant toute nouvelle séance'));
  });

  it('la dernière fois, dépliée : le début des notes et les idées pour la suite ; « Tout lire » donne le reste', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, precedente: { id: 'avant', debut: '2027-01-04T09:30:00+01:00' } });
    const texte = '## Séance\n\nTexte **d’essai** un\n\n## Travail personnel\n\nTexte d’essai deux\n\n## Idées pour la suite\n\nTexte d’essai trois';
    const notes = vi.spyOn(Clients, 'lireNotesSeance').mockImplementation(async (id) => (id === 'avant' ? { ...NOTES, texte } : NOTES));
    const { container, getByRole } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('Texte d’essai un'));
    expect(notes).toHaveBeenCalledWith('avant');
    expect(container.textContent).toContain('Idées pour la suiteTexte d’essai trois');
    expect(container.textContent).not.toContain('Texte d’essai deux');
    fireEvent.click(getByRole('button', { name: 'Tout lire' }));
    expect(container.textContent).toContain('Texte d’essai deux');
  });
});

describe('Terminer la séance (25/12/2026)', () => {
  const ouvrir = async (s: Partial<typeof SEANCE_DETAILLEE> = {}, bouton: RegExp = /^Terminer/) => {
    routesChargees();
    const modifier = vi.spyOn(Clients, 'modifierSeance').mockResolvedValue({ id: 'seance-1' });
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...PASSEE, ...s });
    const vue = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(vue.container.textContent).toContain('Histoire du rendez-vous'));
    fireEvent.click(vue.getAllByRole('button', { name: bouton })[0]);
    return { ...vue, modifier, choisir: (nom: string) => fireEvent.click(vue.getByRole('radio', { name: nom })) };
  };

  it('une seule écriture : réalisée, et les espèces reçues', async () => {
    const { modifier, choisir, getByRole, container } = await ouvrir();
    expect(container.textContent).toContain('Passée, restée « prévue »');
    expect(container.textContent).toMatch(/Avez-vous reçu les 80\s€ en espèces/);
    // Rien n'est coché d'avance sur l'argent.
    expect(getByRole('radio', { name: 'Oui, reçus' }).getAttribute('aria-checked')).toBe('false');
    expect(getByRole('radio', { name: 'Pas encore' }).getAttribute('aria-checked')).toBe('false');
    choisir('Oui, reçus');
    fireEvent.click(getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(modifier).toHaveBeenCalledTimes(1));
    expect(modifier).toHaveBeenCalledWith('seance-1', { statut: 'realisee', etatPaiement: 'payee', modePaiement: 'especes' });
  });

  it('sans réponse sur l’argent, ou « Pas encore » : la somme reste due', async () => {
    const { modifier, choisir, getByRole } = await ouvrir();
    choisir('Pas encore');
    fireEvent.click(getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(modifier).toHaveBeenCalledWith('seance-1', { statut: 'realisee' }));
  });

  it('une absence : ce qu’elle entraîne est dit avant, le motif part avec', async () => {
    const { modifier, choisir, getByRole, getByLabelText, container, queryByRole } = await ouvrir();
    choisir('Non, absence');
    expect(container.textContent).toMatch(/80\s€ restent à payer\. Émilie ne pourra plus réserver en ligne/);
    expect(queryByRole('radio', { name: 'Oui, reçus' })).toBeNull();
    fireEvent.change(getByLabelText('Motif (facultatif)'), { target: { value: 'Texte d’essai' } });
    fireEvent.click(getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(modifier).toHaveBeenCalledWith('seance-1', { statut: 'absent', motif: 'Texte d’essai' }));
  });

  it('déjà payée, ou offerte : l’argent ne se demande pas', async () => {
    const payee = await ouvrir({ etatPaiement: 'payee' });
    expect(payee.container.textContent).toContain('La séance a-t-elle eu lieu ?');
    expect(payee.container.textContent).not.toContain('Avez-vous reçu');
    cleanup();
    const offerte = await ouvrir({ etatPaiement: 'offerte', montantCentimes: 0 });
    expect(offerte.container.textContent).not.toContain('Avez-vous reçu');
  });

  it('un refus reste dans la fenêtre', async () => {
    const { modifier, getByRole } = await ouvrir();
    modifier.mockRejectedValue(new Clients.ErreurClients('Refus d’essai.', 409));
    fireEvent.click(getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(getByRole('alert').textContent).toContain('Refus d’essai.'));
    expect(getByRole('radio', { name: 'Oui' })).toBeTruthy();
  });

  it('« Enregistrer, puis poser la suivante » ouvre la fenêtre des rendez-vous', async () => {
    const { getByRole, container } = await ouvrir();
    fireEvent.click(getByRole('button', { name: 'Enregistrer, puis poser la suivante' }));
    await waitFor(() => expect(container.textContent).toContain('Il s’écrit dans l’agenda Google'));
  });

  it('« Corriger » rouvre sur ce qui est enregistré, et peut remettre à « prévue »', async () => {
    const { modifier, choisir, getByRole, getAllByRole, queryByRole } = await ouvrir({ statut: 'realisee', etatPaiement: 'payee', modePaiement: 'especes' }, /^Corriger/);
    const remettre = vi.spyOn(Clients, 'remettreAPrevue').mockResolvedValue({ id: 'seance-1' } as never);
    expect(getByRole('radio', { name: 'Oui, reçus' }).getAttribute('aria-checked')).toBe('true');
    choisir('Pas encore');
    fireEvent.click(getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(modifier).toHaveBeenCalledWith('seance-1', { etatPaiement: 'attente_especes' }));
    await waitFor(() => expect(queryByRole('dialog')).toBeNull());
    fireEvent.click(getAllByRole('button', { name: /^Corriger/ })[0]);
    fireEvent.click(getByRole('button', { name: 'Remettre à « prévue »' }));
    await waitFor(() => expect(remettre).toHaveBeenCalledWith('seance-1'));
  });
});

describe('le rendez-vous et le menu « ⋯ » (25/12/2026)', () => {
  it('« Noter reçu » : payée, en espèces quand rien d’autre n’était choisi sur place ; un virement reste un virement', async () => {
    routesChargees();
    const modifier = vi.spyOn(Clients, 'modifierSeance').mockResolvedValue({ id: 'seance-1' });
    const lire = vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR });
    const { findByRole } = render(<SeanceView id="seance-1" />);
    fireEvent.click(await findByRole('button', { name: 'Noter reçu' }));
    await waitFor(() => expect(modifier).toHaveBeenLastCalledWith('seance-1', { etatPaiement: 'payee', modePaiement: 'especes' }));
    cleanup();
    lire.mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, id: 'seance-2', modePaiement: 'virement' });
    const deux = render(<SeanceView id="seance-2" />);
    fireEvent.click(await deux.findByRole('button', { name: 'Noter reçu' }));
    await waitFor(() => expect(modifier).toHaveBeenLastCalledWith('seance-2', { etatPaiement: 'payee' }));
  });

  it('le menu ne propose que ce qui a un sens à ce moment-là ; Échap le ferme', async () => {
    routesChargees();
    const lire = vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR });
    const { findByRole, getAllByRole, queryByRole } = render(<SeanceView id="seance-1" />);
    fireEvent.click(await findByRole('button', { name: 'Autres actions' }));
    expect(getAllByRole('menuitem').map((e) => e.textContent?.replace(/\s/g, ' '))).toEqual(['Noter les 80 € reçus', 'Déplacer', 'Ajouter une séance', 'Annuler la séance…']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(queryByRole('menu')).toBeNull();
    cleanup();
    lire.mockResolvedValue({ ...SEANCE_DETAILLEE, ...PASSEE });
    const passee = render(<SeanceView id="seance-2" />);
    fireEvent.click(await passee.findByRole('button', { name: 'Autres actions' }));
    expect(passee.getAllByRole('menuitem').slice(0, 2).map((e) => e.textContent)).toEqual(['Terminer la séance…', 'Noter une absence…']);
    fireEvent.click(passee.getByRole('menuitem', { name: 'Noter une absence…' }));
    expect(passee.getByRole('radio', { name: 'Non, absence' }).getAttribute('aria-checked')).toBe('true');
  });

  it('réglée en ligne : rien à corriger ; annulée : « Remettre à prévue », ni déplacer ni annuler', async () => {
    routesChargees();
    const lire = vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, etatPaiement: 'payee', paiementEnLigne: { prestataire: 'stancer', statut: 'reussi', le: null } });
    const { container, queryByRole } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('✓ Réglés en ligne'));
    expect(queryByRole('button', { name: 'Corriger' })).toBeNull();
    cleanup();
    lire.mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, statut: 'annulee', etatPaiement: 'annulee' });
    const annulee = render(<SeanceView id="seance-2" />);
    await annulee.findByRole('button', { name: 'Remettre à « prévue »' });
    expect(annulee.queryByRole('button', { name: 'Déplacer' })).toBeNull();
    expect(annulee.queryByRole('button', { name: 'Annuler la séance…' })).toBeNull();
  });
});

describe('la facture brouillon (29/11/2026)', () => {
  const REALISEE = { ...SEANCE_DETAILLEE, ...PASSEE, statut: 'realisee' as const, etatPaiement: 'payee' as const, montantCentimes: 9000 };

  it('une séance payée : le bouton, qui demande la facture puis relit', async () => {
    routesChargees();
    const creer = vi.spyOn(Clients, 'creerFactureSeance').mockResolvedValue({ id: 'seance-1', numero: null, bacASable: true });
    const lire = vi.spyOn(Clients, 'lireSeance').mockResolvedValue(REALISEE);
    const { getByText } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(getByText('Créer la facture brouillon')).toBeTruthy());
    lire.mockResolvedValue({ ...REALISEE, facture: { etat: 'creee', numero: null, creeeLe: '2026-11-29T20:00:00+01:00' } });
    fireEvent.click(getByText('Créer la facture brouillon'));
    await waitFor(() => expect(getByText('Brouillon créé')).toBeTruthy());
    expect(creer).toHaveBeenCalledWith('seance-1');
    expect(getByText(/Bac à sable/)).toBeTruthy();
  });

  it('une facture faite : sa trace, plus de bouton ; une séance offerte : rien', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...REALISEE, facture: { etat: 'creee', numero: 'F-2026-12', creeeLe: '2026-11-29T20:00:00+01:00' } });
    const vue = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(vue.getByText('Brouillon n° F-2026-12')).toBeTruthy());
    expect(vue.queryByText('Créer la facture brouillon')).toBeNull();
    cleanup();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...REALISEE, etatPaiement: 'offerte' });
    const offerte = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(offerte.container.textContent).toContain('Histoire du rendez-vous'));
    expect(offerte.queryByText('Créer la facture brouillon')).toBeNull();
  });
});

describe('le paiement en ligne (§14.6.6)', () => {
  const A_PAYER = { ...SEANCE_DETAILLEE, ...AVENIR, etatPaiement: 'a_payer' as const, montantCentimes: 8000 };

  it('une séance à payer : « Copier le lien de paiement », qui copie le lien', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue(A_PAYER);
    const lien = vi.spyOn(Clients, 'lienPaiementSeance').mockResolvedValue({ lien: 'https://essai-recette.luminose.fr/#paiement=a.b' });
    const ecrire = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: ecrire }, configurable: true });
    const { getByText } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(getByText('Copier le lien de paiement')).toBeTruthy());
    fireEvent.click(getByText('Copier le lien de paiement'));
    await waitFor(() => expect(getByText('Lien copié.')).toBeTruthy());
    expect(lien).toHaveBeenCalledWith('seance-1');
    expect(ecrire).toHaveBeenCalledWith('https://essai-recette.luminose.fr/#paiement=a.b');
  });

  it('payée en ligne : la trace, plus de lien ; une séance offerte : pas de carte', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({
      ...A_PAYER, etatPaiement: 'payee', paiementEnLigne: { prestataire: 'stancer', statut: 'reussi', le: '2026-12-02T10:00:00+01:00' },
    });
    const vue = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(vue.container.textContent).toContain('Payée en ligne'));
    expect(vue.container.textContent).toContain('Stancer');
    expect(vue.queryByText('Copier le lien de paiement')).toBeNull();
    cleanup();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...A_PAYER, etatPaiement: 'offerte' });
    const offerte = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(offerte.container.textContent).toContain('Histoire du rendez-vous'));
    expect(offerte.container.textContent).not.toContain('Paiement en ligne');
  });
});

describe('la fenêtre des rendez-vous', () => {
  it('déplacer : la personne et le type fixés, la révision lue part avec la demande', async () => {
    routesChargees();
    const deplacer = vi.spyOn(Clients, 'deplacerSeance').mockResolvedValue({ id: 'seance-1' });
    const pose = vi.fn();
    const { getByText, getByLabelText, container } = render(<PoserRendezVous deplacer={{ ...SEANCE, revision: 3 }} onFermer={() => {}} onPose={pose} />);
    expect(container.textContent).toContain('Déplacer le rendez-vous');
    expect(container.querySelector('#rdv-type')).toBeNull();
    await waitFor(() => expect(getByText('14 h 00')).toBeTruthy());
    fireEvent.click(getByText('14 h 00'));
    fireEvent.click(getByText('Déplacer ici'));
    await waitFor(() => expect(deplacer).toHaveBeenCalledWith('seance-1', '2027-01-11T14:00:00+01:00', 3, true));
    // Les heures se lisent sans la séance déplacée : elle ne s'occupe pas elle-même.
    expect(Clients.creneauxLibres).toHaveBeenCalledWith('type-seance', '2027-01-01', '2027-01-31', 'seance-1', false);
    expect(getByLabelText(/, 2 heures libres$/)).toBeTruthy();
    expect(pose).toHaveBeenCalledWith('seance-1');
  });

  it('un chevauchement refusé dit avec qui, et la fenêtre reste ouverte', async () => {
    routesChargees();
    vi.spyOn(Clients, 'deplacerSeance').mockRejectedValue(new Clients.ErreurClients('Ce créneau chevauche le rendez-vous de Léo Martin, de 14 h à 15 h 30.', 409));
    const { getByText, getByRole } = render(<PoserRendezVous deplacer={SEANCE} onFermer={() => {}} onPose={() => {}} />);
    await waitFor(() => expect(getByText('14 h 00')).toBeTruthy());
    fireEvent.click(getByText('14 h 00'));
    fireEvent.click(getByText('Déplacer ici'));
    await waitFor(() => expect(getByRole('alert').textContent).toContain('Léo Martin, de 14 h à 15 h 30'));
  });

  it('les disponibilités comptent : un jour sans heure libre ne se choisit pas (Florent, 25/12/2026)', async () => {
    routesChargees();
    const { getByText, getByLabelText } = render(<PoserRendezVous fiche={{ id: 'fiche-1', prenom: 'Émilie', nom: 'Martin' }} date="2027-01-11" onFermer={() => {}} onPose={() => {}} />);
    await waitFor(() => expect(getByText('14 h 00')).toBeTruthy());
    expect((getByLabelText(/lundi 11 janvier.*heures? libres?$/) as HTMLButtonElement).disabled).toBe(false);
    expect((getByLabelText(/mardi 12 janvier.*aucune heure libre/) as HTMLButtonElement).disabled).toBe(true);
  });

  it('la fenêtre s’ouvre sur le premier jour disponible, même si le type se lit après', async () => {
    routesChargees();
    const { getByText } = render(<PoserRendezVous date="2027-01-08" onFermer={() => {}} onPose={() => {}} />);
    await waitFor(() => expect(getByText('14 h 00')).toBeTruthy());
    expect(getByText('lundi 11 janvier', { exact: false, selector: 'h3' })).toBeTruthy();
  });

  it('« Ignorer mes disponibilités » : les heures se relisent sans lui, et se posent (Florent, 25/12/2026)', async () => {
    routesChargees();
    const lire = vi.spyOn(Clients, 'creneauxLibres').mockImplementation(async (_t, _du, _au, _s, hors) => ({
      creneaux: hors ? ['08:00', '08:30', '09:00', '09:30'].map((h) => `2027-01-12T${h}:00+01:00`) : ['2027-01-14T14:00:00+01:00'], agendaLu: true,
    }));
    const poser = vi.spyOn(Clients, 'poserRendezVous').mockResolvedValue({ id: 'nouvelle' });
    const { getByText, getByLabelText } = render(<PoserRendezVous fiche={{ id: 'fiche-1', prenom: 'Émilie', nom: 'Martin' }} date="2027-01-11" onFermer={() => {}} onPose={() => {}} />);
    await waitFor(() => expect(getByText('14 h 00')).toBeTruthy());
    fireEvent.click(getByLabelText('Ignorer mes disponibilités'));
    await waitFor(() => expect(getByText('8 h 30')).toBeTruthy());
    expect(lire).toHaveBeenLastCalledWith('type-seance', '2027-01-01', '2027-01-31', undefined, true);
    fireEvent.click(getByText('8 h 30'));
    fireEvent.click(getByText('Poser à cette heure'));
    await waitFor(() => expect(poser).toHaveBeenCalledWith(expect.objectContaining({ debut: '2027-01-12T08:30:00+01:00' })));
  });

  it('« Autre heure… » pose hors des heures libres (Florent peut le faire, le site non)', async () => {
    routesChargees();
    const poser = vi.spyOn(Clients, 'poserRendezVous').mockResolvedValue({ id: 'nouvelle' });
    const { getByText, getByLabelText } = render(<PoserRendezVous fiche={{ id: 'fiche-1', prenom: 'Émilie', nom: 'Martin' }} date="2027-01-11" onFermer={() => {}} onPose={() => {}} />);
    await waitFor(() => expect(getByText('14 h 00')).toBeTruthy());
    fireEvent.click(getByText('Autre heure…'));
    fireEvent.change(getByLabelText('Heure'), { target: { value: '19:15' } });
    fireEvent.click(getByText('Poser à cette heure'));
    await waitFor(() => expect(poser).toHaveBeenCalledWith(expect.objectContaining({ clientId: 'fiche-1', debut: '2027-01-11T19:15:00+01:00' })));
  });
});
