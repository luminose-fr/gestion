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
import { routesChargees, SEANCE, SEANCE_DETAILLEE } from './helpers/clients';

if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** Une séance à venir, dans un an : jamais « passée » pendant que la suite tourne. */
const AVENIR = { debut: '2099-01-11T09:30:00+01:00', fin: '2099-01-11T11:00:00+01:00' };
const PASSEE = { debut: '2020-01-13T09:30:00+01:00', fin: '2020-01-13T11:00:00+01:00' };

describe('une séance, selon le moment', () => {
  it('avant : Déplacer, Autres actions, pas de « Terminer »', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, questionnaire: 'relu' });
    const { container, getByText, queryByText } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('Histoire du rendez-vous'));
    expect(getByText('Déplacer')).toBeTruthy();
    expect(getByText('Autres actions')).toBeTruthy();
    expect(queryByText('Trois gestes, dans l’ordre. Chacun s’ouvre quand le précédent est fait.')).toBeNull();
    expect(container.textContent).toContain('✓Relu');
  });

  it('entretien préalable : la provenance en tête, « Compléter la fiche »', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, nature: 'rencontre', provenance: 'Google Ads · mot-clé : hypnose arrêt tabac' });
    const { container, getByText } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('D’où vient la personne'));
    expect(container.textContent).toContain('Google Ads · mot-clé : hypnose arrêt tabac');
    expect(getByText('Compléter la fiche').getAttribute('href')).toBe('#clients/fiche-1');
  });

  it('après : « Terminer la séance » en trois gestes, dans l’ordre', async () => {
    routesChargees();
    const modifier = vi.spyOn(Clients, 'modifierSeance').mockResolvedValue({ id: 'seance-1' });
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...PASSEE });
    const { container, getAllByText, getByText } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('Trois gestes, dans l’ordre.'));
    expect(container.textContent).toContain('Passée, restée « prévue »');
    expect(getAllByText('Poser le suivant').pop()!.closest('button')!.disabled).toBe(true);
    fireEvent.click(getByText('Séance réalisée'));
    await waitFor(() => expect(modifier).toHaveBeenCalledWith('seance-1', { statut: 'realisee' }));
  });

  it('une absence non réglée se voit en rouge, comme une dette', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...PASSEE, statut: 'absent', etatPaiement: 'a_payer' });
    const { container } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('×À régulariser avant toute nouvelle séance'));
  });

  it('la dernière fois : repliée, ses notes ne se lisent qu’à l’ouverture', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireSeance').mockResolvedValue({ ...SEANCE_DETAILLEE, ...AVENIR, precedente: { id: 'avant', debut: '2027-01-04T09:30:00+01:00' } });
    const notes = vi.spyOn(Clients, 'lireNotesSeance');
    const { container } = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(container.textContent).toContain('La dernière fois'));
    expect(notes).not.toHaveBeenCalledWith('avant');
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

  it('« Ne pas tenir compte du planning » : les heures se relisent sans lui, et se posent (Florent, 25/12/2026)', async () => {
    routesChargees();
    const lire = vi.spyOn(Clients, 'creneauxLibres').mockImplementation(async (_t, _du, _au, _s, hors) => ({
      creneaux: hors ? ['08:00', '08:30', '09:00', '09:30'].map((h) => `2027-01-12T${h}:00+01:00`) : ['2027-01-14T14:00:00+01:00'], agendaLu: true,
    }));
    const poser = vi.spyOn(Clients, 'poserRendezVous').mockResolvedValue({ id: 'nouvelle' });
    const { getByText, getByLabelText } = render(<PoserRendezVous fiche={{ id: 'fiche-1', prenom: 'Émilie', nom: 'Martin' }} date="2027-01-11" onFermer={() => {}} onPose={() => {}} />);
    await waitFor(() => expect(getByText('14 h 00')).toBeTruthy());
    fireEvent.click(getByLabelText('Ne pas tenir compte du planning'));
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
