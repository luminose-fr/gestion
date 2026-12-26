/**
 * @vitest-environment jsdom
 *
 * L'Agenda (refonte, lot 5) : la semaine en colonnes, les jours fermés et les
 * créneaux libres, « Ouvrir ce jour », et « Fermer des jours » (ouvert depuis Réglages).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import { FermerJours } from '../components/Clients/FermerJours';
import { PlanningView, retenirAgenda, agendaRetenu } from '../components/Clients/PlanningView';
import { EspaceSeances } from '../components/Clients/Espaces';
import * as Clients from '../services/clientsService';
import { routesChargees, SEANCE } from './helpers/clients';

if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const JOURS = [
  { date: '2027-01-11', ferme: null, exception: false, libres: 2, indisponibles: [{ debut: '00:00', fin: '11:00' }, { debut: '12:00', fin: '14:00' }, { debut: '18:00', fin: '24:00' }] },
  { date: '2027-01-12', ferme: 'exception' as const, exception: true, libres: 0, indisponibles: [{ debut: '00:00', fin: '24:00' }] },
  { date: '2027-01-16', ferme: 'habitude' as const, exception: false, libres: 0, indisponibles: [{ debut: '00:00', fin: '24:00' }] },
];

describe('l’Agenda', () => {
  it('la semaine : sept colonnes, les libres, les jours fermés ; « Ouvrir ce jour » retire l’exception', async () => {
    routesChargees();
    vi.spyOn(Clients, 'disponibilites').mockResolvedValue({ jours: JOURS, agendaLu: true });
    const ouvrir = vi.spyOn(Clients, 'rendreDateALaSemaine').mockResolvedValue({ date: '2027-01-12' });
    const { container, getAllByText } = render(<PlanningView vue="semaine" date="2027-01-11" />);
    await waitFor(() => expect(container.textContent).toContain(SEANCE.personne.prenom!));
    // Sept colonnes sur le Mac, et le jour ouvert de l'iPhone.
    expect(container.querySelectorAll('section')).toHaveLength(8);
    expect(container.textContent).not.toMatch(/libres?\b|complet|Fermer des jours|Poser un rendez-vous/);
    expect(getAllByText('Jour fermé')).toHaveLength(2);
    // Fermé par habitude (le samedi) : pas de bouton ; fermé par exception : « Ouvrir ce jour ».
    expect(getAllByText('Ouvrir ce jour')).toHaveLength(1);
    fireEvent.click(getAllByText('Ouvrir ce jour')[0]);
    await waitFor(() => expect(ouvrir).toHaveBeenCalledWith('2027-01-12'));
  });

  it('une absence se lit aussi sur une séance de moins d’une heure (Florent, 26/12/2026)', async () => {
    routesChargees();
    const courte = { ...SEANCE, statut: 'absent' as const, dureeMin: 30, fin: '2027-01-11T10:00:00+01:00', occupeJusqua: '2027-01-11T10:00:00+01:00' };
    vi.spyOn(Clients, 'seancesDeLaPeriode').mockResolvedValue({ seances: [courte] });
    vi.spyOn(Clients, 'disponibilites').mockResolvedValue({ jours: JOURS, agendaLu: true });
    const { container } = render(<PlanningView vue="semaine" date="2027-01-11" />);
    await waitFor(() => expect(container.querySelectorAll('a[href="#agenda/seance-1"]').length).toBeGreaterThan(0));
    // Après l'heure, sur la première ligne : dans la partie qu'un bloc court ne coupe ni ne masque.
    container.querySelectorAll('a[href="#agenda/seance-1"]').forEach((bloc) => {
      expect(bloc.firstElementChild!.textContent).toMatch(/^9 h 30 Absente Émilie/);
      expect(bloc.textContent!.match(/Absente/g)).toHaveLength(1);
      expect(bloc.getAttribute('title')).toContain('Absente');
    });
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

describe('l’Agenda — la semaine sur l’iPhone (Florent, 24/12/2026)', () => {
  const ouvrir = (hash: string) => {
    routesChargees();
    vi.spyOn(Clients, 'seancesDeLaPeriode').mockResolvedValue({ seances: [SEANCE] });
    vi.spyOn(Clients, 'disponibilites').mockResolvedValue({ jours: JOURS, agendaLu: true });
    window.location.hash = hash;
    return render(<EspaceSeances />);
  };
  const glisser = (e: Element, dx: number, dy = 0) => {
    fireEvent.touchStart(e, { touches: [{ clientX: 200, clientY: 300 }] });
    fireEvent.touchEnd(e, { changedTouches: [{ clientX: 200 + dx, clientY: 300 + dy }] });
  };

  it('sept jours en haut, un seul ouvert : le premier qui a une séance ; toucher en ouvre un autre', async () => {
    const { findByLabelText, getByLabelText } = ouvrir('#agenda/semaine/2027-01-11');
    expect((await findByLabelText('lundi 11 janvier, 1 séance')).getAttribute('aria-pressed')).toBe('true');
    expect(getByLabelText('lundi 11 janvier').textContent).toContain(SEANCE.personne.nom!);
    fireEvent.click(getByLabelText('mardi 12 janvier, fermé'));
    expect(getByLabelText('mardi 12 janvier').textContent).toContain('Ouvrir ce jour');
    expect(window.location.hash).toBe('#agenda/semaine/2027-01-12');
  });

  it('la bande glisse d’une semaine, la vue Jour d’un jour, le mois d’un mois (Florent, 25/12/2026)', async () => {
    const vue = ouvrir('#agenda/semaine/2027-01-12');
    glisser(await vue.findByLabelText('mardi 12 janvier, fermé'), -120);
    expect(window.location.hash).toBe('#agenda/semaine/2027-01-19');
    cleanup();
    const jour = ouvrir('#agenda/jour/2027-01-12');
    glisser(await jour.findByLabelText('mardi 12 janvier'), 120);
    expect(window.location.hash).toBe('#agenda/jour/2027-01-11');
    cleanup();
    const mois = ouvrir('#agenda/mois/2027-01-01');
    glisser(await mois.findByLabelText('mardi 12 janvier, fermé'), -120);
    expect(window.location.hash).toBe('#agenda/mois/2027-02-01');
  });

  it('glisser change de jour, et de semaine passé le lundi ; un défilement ne change rien', async () => {
    const { findByLabelText, getByLabelText } = ouvrir('#agenda/semaine/2027-01-12');
    const jour = await findByLabelText('mardi 12 janvier');
    glisser(jour, -30, -200);
    glisser(jour, -90, -80);
    expect(window.location.hash).toBe('#agenda/semaine/2027-01-12');
    glisser(jour, -120);
    expect(getByLabelText('mercredi 13 janvier')).toBeTruthy();
    glisser(getByLabelText('mercredi 13 janvier'), 120);
    glisser(getByLabelText('mardi 12 janvier'), 120);
    expect(window.location.hash).toBe('#agenda/semaine/2027-01-11');
    glisser(getByLabelText('lundi 11 janvier'), 120);
    await findByLabelText('dimanche 10 janvier');
    expect(window.location.hash).toBe('#agenda/semaine/2027-01-10');
  });

  it('aujourd’hui porte un trait à l’heure qu’il est', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.parse('2027-01-11T10:30:00+01:00'));
      const { container, findByLabelText } = ouvrir('#agenda/semaine/2027-01-11');
      await findByLabelText('lundi 11 janvier');
      const traits = [...container.querySelectorAll<HTMLElement>('[data-maintenant]')].map((t) => t.style.top);
      // Une fois dans la colonne du Mac, une fois dans le jour de l'iPhone — et nulle part ailleurs.
      expect(traits).toEqual(['calc(var(--heure) * 2.5)', 'calc(var(--heure) * 2.5)']);
    } finally { vi.useRealTimers(); }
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
    // De 8 h à 20 h, trois moments gris coupés à ces bords, la séance de 9 h 30 à sa place, une heure et demie de haut.
    expect(container.textContent).toContain('8 h 00');
    expect(container.textContent).toContain('19 h 00');
    expect(container.textContent).not.toContain('20 h 00');
    const gris = [...container.querySelectorAll<HTMLElement>('[data-indisponible]')].map((e) => [e.style.top, e.style.height]);
    expect(gris).toEqual([['calc(var(--heure) * 0)', 'calc(var(--heure) * 3)'], ['calc(var(--heure) * 4)', 'calc(var(--heure) * 2)'], ['calc(var(--heure) * 10)', 'calc(var(--heure) * 2)']]);
    const carte = container.querySelector<HTMLElement>('a[href="#agenda/seance-1"]')!;
    expect([carte.style.top, carte.style.height]).toEqual(['calc(var(--heure) * 1.5)', 'calc(var(--heure) * 1.5)']);
    expect(container.textContent).not.toMatch(/libres?\b|complet/);
    fireEvent.click(getByRole('button', { name: 'Jour suivant' }));
    await waitFor(() => expect(container.textContent).toContain('mardi 12 janvier'));
    expect(window.location.hash).toBe('#agenda/jour/2027-01-12');
    // Fermé par exception : le jour le dit, et se rouvre d'ici.
    expect(getByText('Ouvrir ce jour')).toBeTruthy();
    expect(container.textContent).not.toContain('Lecture de la base des clients');
    fireEvent.click(getByRole('button', { name: 'Jour suivant' }));
    await waitFor(() => expect(container.textContent).toContain('mercredi 13 janvier'));
    expect(container.querySelector('section a')).toBeNull();
  });

  it('une séance hors de 8 h – 20 h allonge la journée ; deux en même temps se rangent côte à côte', async () => {
    routesChargees();
    const a = (id: string, h: string) => ({ ...SEANCE, id, debut: `2027-01-11T${h}:00+01:00` });
    vi.spyOn(Clients, 'seancesDeLaPeriode').mockResolvedValue({ seances: [a('tot', '07:00'), a('x', '14:00'), a('y', '14:30'), a('tard', '19:30')] });
    vi.spyOn(Clients, 'disponibilites').mockResolvedValue({ jours: JOURS, agendaLu: false });
    const { container } = ouvrir('#agenda/jour/2027-01-11');
    await waitFor(() => expect(container.textContent).toContain('7 h 00'));
    expect(container.textContent).toContain('20 h 00');
    const cote = (id: string) => container.querySelector<HTMLElement>(`a[href="#agenda/${id}"]`)!.style;
    expect([cote('x').left, cote('x').width, cote('y').left, cote('tard').width]).toEqual(['0%', '50%', '50%', '100%']);
    // L'agenda Google illisible se dit : sans lui, un moment pris paraîtrait libre.
    expect(container.textContent).toContain('agenda Google n’a pas pu être lu');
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
    // Sept colonnes sur le Mac, et le jour ouvert de l'iPhone.
    expect(container.querySelectorAll('section')).toHaveLength(8);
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
