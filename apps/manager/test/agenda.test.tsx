/**
 * @vitest-environment jsdom
 *
 * L'Agenda (refonte, lot 5) : la semaine en colonnes, les jours fermés et les
 * créneaux libres, « Ouvrir ce jour », et « Fermer des jours ».
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import { PlanningView, FermerJours, retenirAgenda, agendaRetenu } from '../components/Clients/PlanningView';
import { EspaceSeances } from '../components/Clients/Espaces';
import * as Clients from '../services/clientsService';
import { routesChargees, SEANCE } from './helpers/clients';

if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const JOURS = [
  { date: '2027-01-11', ferme: null, exception: false, libres: 2 },
  { date: '2027-01-12', ferme: 'exception' as const, exception: true, libres: 0 },
  { date: '2027-01-16', ferme: 'habitude' as const, exception: false, libres: 0 },
];

describe('l’Agenda', () => {
  it('la semaine : sept colonnes, les libres, les jours fermés ; « Ouvrir ce jour » retire l’exception', async () => {
    routesChargees();
    vi.spyOn(Clients, 'disponibilites').mockResolvedValue({ jours: JOURS, agendaLu: true });
    const ouvrir = vi.spyOn(Clients, 'rendreDateALaSemaine').mockResolvedValue({ date: '2027-01-12' });
    const { container, getAllByText, getByText } = render(<PlanningView vue="semaine" date="2027-01-11" />);
    await waitFor(() => expect(container.textContent).toContain(SEANCE.personne.prenom!));
    expect(container.querySelectorAll('section')).toHaveLength(7);
    expect(container.textContent).toContain('2 libres');
    expect(getAllByText('Jour fermé')).toHaveLength(2);
    // Fermé par habitude (le samedi) : pas de bouton ; fermé par exception : « Ouvrir ce jour ».
    expect(getAllByText('Ouvrir ce jour')).toHaveLength(1);
    fireEvent.click(getByText('Ouvrir ce jour'));
    await waitFor(() => expect(ouvrir).toHaveBeenCalledWith('2027-01-12'));
  });

  it('« Fermer des jours » : les séances déjà prévues se disent, puis chaque jour se ferme', async () => {
    routesChargees();
    vi.spyOn(Clients, 'seancesDeLaPeriode').mockResolvedValue({ seances: [SEANCE] });
    const poser = vi.spyOn(Clients, 'poserDate').mockResolvedValue({ date: 'x', fermee: true });
    const fait = vi.fn();
    const { getByLabelText, getByText, container } = render(<FermerJours onFermer={() => {}} onFait={fait} />);
    fireEvent.change(getByLabelText('Du'), { target: { value: '2027-01-11' } });
    fireEvent.change(getByLabelText('Au'), { target: { value: '2027-01-13' } });
    await waitFor(() => expect(container.textContent).toContain('1 séance déjà prévue'));
    expect(container.textContent).toContain('Fermer les jours ne les annule pas.');
    fireEvent.click(getByText('Fermer ces 3 jours'));
    await waitFor(() => expect(fait).toHaveBeenCalled());
    expect(poser.mock.calls).toEqual([['2027-01-11', []], ['2027-01-12', []], ['2027-01-13', []]]);
  });
});

describe('l’Agenda — le mois sur l’iPhone', () => {
  it('un point par séance ; toucher un jour l’ouvre dessous, et l’adresse le retient', async () => {
    routesChargees();
    vi.spyOn(Clients, 'seancesDeLaPeriode').mockResolvedValue({ seances: [SEANCE] });
    vi.spyOn(Clients, 'disponibilites').mockResolvedValue({ jours: JOURS, agendaLu: true });
    const { getByLabelText, findByLabelText } = render(<PlanningView vue="mois" date="2027-01-01" />);
    const lundi = await findByLabelText('lundi 11 janvier, 1 séance');
    // Le premier jour où il y a quelque chose est ouvert d'office.
    expect(lundi.getAttribute('aria-pressed')).toBe('true');
    expect(getByLabelText('lundi 11 janvier').textContent).toContain(SEANCE.personne.nom!);
    fireEvent.click(getByLabelText('mardi 12 janvier, fermé'));
    expect(getByLabelText('mardi 12 janvier').textContent).toContain('Ouvrir ce jour');
    expect(window.location.hash).toBe('#agenda/mois/2027-01-12');
  });
});

describe('l’Agenda — semaine, mois, semaine', () => {
  it('l’aller-retour ramène à la même semaine, et le mois reste le même', async () => {
    routesChargees();
    window.location.hash = '#agenda/semaine/2027-02-01';
    const { getByRole, rerender } = render(<PlanningView vue="semaine" date="2027-02-01" />);
    for (let i = 0; i < 3; i++) {
      fireEvent.click(getByRole('tab', { name: 'Mois' }));
      expect(window.location.hash).toBe('#agenda/mois/2027-02-01');
      rerender(<PlanningView vue="mois" date="2027-02-01" />);
      fireEvent.click(getByRole('tab', { name: 'Semaine' }));
      expect(window.location.hash).toBe('#agenda/semaine/2027-02-01');
      rerender(<PlanningView vue="semaine" date="2027-02-01" />);
    }
  });
});

describe('l’Agenda — la vue Jour (Florent, 23/12/2026)', () => {
  const ouvrir = (hash: string) => { window.location.hash = hash; return render(<EspaceSeances />); };

  it('un seul jour, sa date en titre, les mêmes cartes ; le jour suivant, sans nouvelle lecture', async () => {
    routesChargees();
    vi.spyOn(Clients, 'seancesDeLaPeriode').mockResolvedValue({ seances: [SEANCE] });
    vi.spyOn(Clients, 'disponibilites').mockResolvedValue({ jours: JOURS, agendaLu: true });
    const { container, getByRole, getByText } = ouvrir('#agenda/jour/2027-01-11');
    await waitFor(() => expect(container.textContent).toContain(SEANCE.personne.prenom!));
    expect(container.querySelectorAll('section')).toHaveLength(1);
    expect(container.textContent).toContain('lundi 11 janvier');
    expect(container.textContent).toContain('2 libres');
    fireEvent.click(getByRole('button', { name: 'Jour suivant' }));
    await waitFor(() => expect(container.textContent).toContain('mardi 12 janvier'));
    expect(window.location.hash).toBe('#agenda/jour/2027-01-12');
    // Fermé par exception : le jour le dit, et se rouvre d'ici.
    expect(getByText('Ouvrir ce jour')).toBeTruthy();
    expect(container.textContent).not.toContain('Lecture de la base des clients');
    fireEvent.click(getByRole('button', { name: 'Jour suivant' }));
    await waitFor(() => expect(container.textContent).toContain('Aucune séance ce jour.'));
  });

  it('Semaine et Mois partent du jour affiché, et « Jour » y ramène', async () => {
    routesChargees();
    const { getByRole } = ouvrir('#agenda/jour/2027-02-03');
    const onglet = async (nom: string, adresse: string) => {
      fireEvent.click(getByRole('tab', { name: nom }));
      await waitFor(() => expect(getByRole('tab', { name: nom }).getAttribute('aria-selected')).toBe('true'));
      expect(window.location.hash).toBe(adresse);
    };
    await onglet('Semaine', '#agenda/semaine/2027-02-01');
    await onglet('Jour', '#agenda/jour/2027-02-03');
    await onglet('Mois', '#agenda/mois/2027-02-01');
    await onglet('Jour', '#agenda/jour/2027-02-03');
    // Une autre semaine que celle du jour quitté : son lundi.
    await onglet('Semaine', '#agenda/semaine/2027-02-01');
    fireEvent.click(getByRole('button', { name: 'Semaine suivante' }));
    await waitFor(() => expect(window.location.hash).toBe('#agenda/semaine/2027-02-08'));
    await onglet('Jour', '#agenda/jour/2027-02-08');
  });

  it('revenir d’une séance rend le jour regardé', () => {
    routesChargees();
    ouvrir('#agenda/jour/2027-03-10');
    cleanup();
    const { container } = ouvrir('#agenda');
    expect(window.location.hash).toBe('#agenda/jour/2027-03-10');
    expect(container.textContent).toContain('mercredi 10 mars');
  });
});

describe('l’Agenda — revenir d’une séance', () => {
  it('« Agenda » tout court rend la semaine regardée, pas la semaine en cours', async () => {
    routesChargees();
    window.location.hash = '#agenda/semaine/2027-03-08';
    render(<EspaceSeances />);
    // Florent ouvre une séance, puis revient par le fil « Agenda ».
    cleanup();
    window.location.hash = '#agenda';
    const { container } = render(<EspaceSeances />);
    expect(window.location.hash).toBe('#agenda/semaine/2027-03-08');
    expect(container.textContent).toContain('Du 8 mars au 14 mars');
  });

  it('le premier clic sur « Semaine suivante » compte, même si la coque se rend avant l’écran', async () => {
    routesChargees();
    retenirAgenda('semaine', '2027-03-08');
    window.location.hash = '#agenda';
    const { container, getByRole, rerender } = render(<EspaceSeances />);
    // Comme App : inscrite avant l'écran, elle se rend dès le changement d'adresse.
    const coque = () => rerender(<EspaceSeances />);
    window.addEventListener('hashchange', coque, { capture: true });
    try {
      fireEvent.click(getByRole('button', { name: 'Semaine suivante' }));
      coque();
      await waitFor(() => expect(container.textContent).toContain('Du 15 mars au 21 mars'));
      expect(window.location.hash).toBe('#agenda/semaine/2027-03-15');
    } finally { window.removeEventListener('hashchange', coque, { capture: true }); }
  });

  it('au bout de trois heures, « Agenda » redevient la semaine en cours', () => {
    routesChargees();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      retenirAgenda('semaine', '2027-03-08');
      expect(agendaRetenu()).toEqual({ vue: 'semaine', date: '2027-03-08' });
      vi.setSystemTime(Date.now() + 3 * 60 * 60 * 1000 + 1);
      expect(agendaRetenu()).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});

describe('l’Agenda — la mémoire des périodes (retour du 16/12/2026)', () => {
  it('les semaines voisines se lisent d’avance, et y aller les montre sans « chargement »', async () => {
    routesChargees();
    const lues = vi.spyOn(Clients, 'seancesDeLaPeriode').mockResolvedValue({ seances: [SEANCE] });
    vi.spyOn(Clients, 'disponibilites').mockResolvedValue({ jours: JOURS, agendaLu: true });
    const { container, rerender } = render(<PlanningView vue="semaine" date="2027-01-11" />);
    await waitFor(() => expect(container.textContent).toContain(SEANCE.personne.prenom!));
    // La semaine d'avant, celle d'après et le mois : lus sans qu'on les demande.
    await waitFor(() => expect(lues.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['2027-01-04', '2027-01-18', '2026-12-28'])));
    rerender(<PlanningView vue="semaine" date="2027-01-18" />);
    // La grille est là tout de suite, sans l'état de chargement.
    expect(container.querySelectorAll('section')).toHaveLength(7);
    expect(container.textContent).not.toContain('Lecture de la base des clients');
  });

  it('une écriture vide la mémoire : rien de ce qui était lu ne resservira', async () => {
    const { retenir, souvenir } = await import('../lib/memoire');
    retenir('agenda:x', { seances: [] });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    await Clients.rendreDateALaSemaine('2027-01-12');
    expect(souvenir('agenda:x')).toBeUndefined();
  });
});
