/**
 * @vitest-environment jsdom
 *
 * Paiements par mode (18/12/2026) : trois onglets CB, Virement, Espèces ; chaque ligne
 * marquée Séance, Stage ou Oracle ; l'échu, l'à venir, le reçu ; « Mode à choisir » à part.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import { PaiementsView } from '../components/Paiements/PaiementsView';
import * as Clients from '../services/clientsService';
import type { LigneEncaissement } from '../types-clients';

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ''; });

const JOUR = 86_400_000;
const ligne = (id: string, champs: Partial<LigneEncaissement>): LigneEncaissement => ({
  nature: 'seance', id, ancre: `agenda/${id}`, personne: { clientId: 'c', prenom: 'Camille', nom: id },
  libelle: 'Séance', date: new Date(Date.now() + 5 * JOUR).toISOString(), montantCentimes: 8000,
  mode: 'carte', surPlace: false, etat: 'attendu', echu: false, absente: false, tentative: null, ...champs,
});

const LIGNES: LigneEncaissement[] = [
  ligne('Absente', { mode: 'especes', echu: true, absente: true, date: new Date(Date.now() - 9 * JOUR).toISOString(), montantCentimes: 5000 }),
  ligne('Refusee', { tentative: 'refusee' }),
  ligne('Virement', { mode: 'virement' }),
  ligne('SansMode', { mode: null }),
  ligne('Stage', { nature: 'stage', mode: 'virement', libelle: 'Week-end de breathwork', montantCentimes: 28000 }),
  ligne('Oracle', { nature: 'oracle', etat: 'recu', libelle: 'Oracle', montantCentimes: 4300 }),
];

describe('Paiements', () => {
  it('CB par défaut : l’attendu, le reçu, les tags ; « Mode à choisir » au-dessus', async () => {
    vi.spyOn(Clients, 'lirePaiements').mockResolvedValue({ lignes: LIGNES });
    window.location.hash = '#paiements';
    const { container } = render(<PaiementsView />);
    await waitFor(() => expect(container.textContent).toContain('Mode à choisir · 1'));
    const texte = container.textContent!;
    expect(texte).toContain('Camille Refusee');
    expect(texte).toContain('Carte refusée');
    expect(texte).toContain('Reçu · trois derniers mois · 1');
    expect(texte).toContain('Oracle');
    // Les lignes des autres onglets n'y sont pas.
    expect(texte).not.toContain('Camille Absente');
    expect(texte).not.toContain('Camille Stage');
    // Le compte de chaque onglet : l'attendu.
    expect(texte).toMatch(/CB\s*1/);
    expect(texte).toMatch(/Virement\s*2/);
    expect(texte).toMatch(/Espèces\s*1/);
  });

  it('Espèces : l’échu en rouge, « Marquer payé » enregistre puis relit', async () => {
    const lire = vi.spyOn(Clients, 'lirePaiements').mockResolvedValue({ lignes: LIGNES });
    const payer = vi.spyOn(Clients, 'modifierSeance').mockResolvedValue({ id: 'Absente' });
    window.location.hash = '#paiements/especes';
    const { container, getByText } = render(<PaiementsView />);
    await waitFor(() => expect(container.textContent).toContain('Échu, non payé · 1'));
    expect(container.textContent).toContain('Absente');
    expect(container.textContent).toContain('depuis 9 jours');
    fireEvent.click(getByText('Marquer payé'));
    await waitFor(() => expect(payer).toHaveBeenCalledWith('Absente', { etatPaiement: 'payee' }));
    await waitFor(() => expect(lire).toHaveBeenCalledTimes(2));
  });

  it('Virement : un stage s’encaisse par « Virement reçu » ; une séance sans mode reçoit le sien', async () => {
    vi.spyOn(Clients, 'lirePaiements').mockResolvedValue({ lignes: LIGNES });
    const encaisser = vi.spyOn(Clients, 'encaisserInscription').mockResolvedValue({ id: 'Stage' });
    const changer = vi.spyOn(Clients, 'modifierSeance').mockResolvedValue({ id: 'SansMode' });
    window.location.hash = '#paiements/virement';
    const { container, getByText, getByLabelText } = render(<PaiementsView />);
    await waitFor(() => expect(container.textContent).toContain('À venir, non payé · 2'));
    fireEvent.click(getByText('Virement reçu'));
    await waitFor(() => expect(encaisser).toHaveBeenCalledWith('Stage', 'virement'));
    fireEvent.change(getByLabelText('Mode de paiement, Camille SansMode'), { target: { value: 'virement' } });
    await waitFor(() => expect(changer).toHaveBeenCalledWith('SansMode', { modePaiement: 'virement' }));
  });

  it('rien d’attendu ni de reçu : l’écran le dit', async () => {
    vi.spyOn(Clients, 'lirePaiements').mockResolvedValue({ lignes: [] });
    window.location.hash = '#paiements';
    const { container } = render(<PaiementsView />);
    await waitFor(() => expect(container.textContent).toContain('Rien n’est attendu dans cet onglet.'));
    expect(container.textContent).toContain('Rien de reçu ces trois derniers mois.');
  });
});
