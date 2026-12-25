/**
 * @vitest-environment jsdom
 *
 * Clients (refonte, lot 6) : la provenance en tête de la fiche, l'absence non
 * réglée en rouge, la liste, son raccourci « / » et ses résultats.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react';
import React from 'react';
import { FicheView } from '../components/Clients/FicheView';
import { FichesView } from '../components/Clients/FichesView';
import * as Clients from '../services/clientsService';
import { routesChargees, FICHE } from './helpers/clients';

if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('la fiche', () => {
  it('en tête, de quoi appeler et écrire ; la provenance dans son bloc', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireFiche').mockResolvedValue({ ...FICHE, origine: 'Publicité - Google', motCleGoogleAds: 'hypnose arrêt tabac' });
    const { container, getByRole } = render(<FicheView id="fiche-1" />);
    await waitFor(() => expect(getByRole('region', { name: 'Provenance et liens' }).textContent).toContain('Venue par Publicité - GoogleMot-clé : hypnose arrêt tabac'));
    expect(container.querySelector('[data-bandeau] a[href="tel:+33639980001"]')).not.toBeNull();
    expect(container.querySelector('[data-bandeau] a[href="mailto:emilie.martin@example.org"]')).not.toBeNull();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('la prochaine séance, puis les passées ; une séance faite et réglée n’a pas de pastille ; ce qui manque se dit une fois', async () => {
    routesChargees();
    const passee = { ...FICHE.seances[0], id: 'passee', numero: 6, statut: 'realisee' as const, etatPaiement: 'payee' as const, debut: '2026-11-23T08:30:00.000Z' };
    const due = { ...passee, id: 'due', etatPaiement: 'a_payer' as const, debut: '2026-11-16T08:30:00.000Z' };
    const oubliee = { ...due, id: 'oubliee', statut: 'prevue' as const, debut: '2026-11-09T08:30:00.000Z' };
    const avenir = { ...FICHE.seances[0], id: 'avenir', numero: 7, statut: 'prevue' as const, debut: '2099-12-07T08:30:00.000Z' };
    const apres = { ...avenir, id: 'apres', debut: '2099-12-14T08:30:00.000Z' };
    vi.spyOn(Clients, 'lireFiche').mockResolvedValue({ ...FICHE, profession: null, seances: [passee, due, oubliee, apres, avenir] });
    const { container, getByRole, getAllByRole } = render(<FicheView id="fiche-1" />);
    await waitFor(() => expect(getAllByRole('link', { name: 'Ouvrir la prochaine séance' })[0].getAttribute('href')).toBe('#agenda/avenir'));
    expect(getByRole('region', { name: 'Aussi à venir' }).querySelector('a')?.getAttribute('href')).toBe('#agenda/apres');
    const lignes = [...getByRole('region', { name: 'Séances passées' }).querySelectorAll('li')].map((l) => l.textContent ?? '');
    expect(lignes).toHaveLength(3);
    expect(lignes[0]).not.toMatch(/À encaisser|À terminer|Payée/);
    expect(lignes[1]).toContain('À encaisser');
    expect(lignes[2]).toContain('À terminer');
    const texte = container.textContent ?? '';
    expect(texte).not.toMatch(/Séance [67]/);
    expect(getByRole('region', { name: 'Fiche à compléter' }).textContent).toContain('profession');
    expect(texte).not.toContain('—');
  });

  it('« Compléter » enregistre la personne de confiance par sa route à elle', async () => {
    routesChargees();
    const ecrire = vi.spyOn(Clients, 'ecrireConfiance').mockResolvedValue({ id: 'fiche-1' } as never);
    const modifier = vi.spyOn(Clients, 'modifierFiche').mockResolvedValue({ id: 'fiche-1' });
    const { findAllByRole, getByRole, container } = render(<FicheView id="fiche-1" />);
    await waitFor(() => expect(container.textContent).toContain('personne de confiance'));
    fireEvent.click((await findAllByRole('button', { name: 'Compléter la fiche' }))[0]);
    fireEvent.change(container.querySelector('#completer-confiance-prenom')!, { target: { value: 'Léo' } });
    fireEvent.click(getByRole('button', { name: 'Terminé' }));
    await waitFor(() => expect(ecrire).toHaveBeenCalledWith('fiche-1', { civilite: null, prenom: 'Léo', nom: null, telephone: null, email: null }));
    expect(modifier).not.toHaveBeenCalled();
    await waitFor(() => expect(container.querySelector('#completer-confiance-prenom')).toBeNull());
  });

  it('le menu « ⋯ » : appeler, écrire, et en dernier ce qui efface ; la liste noire s’ouvre en fenêtre', async () => {
    routesChargees();
    const { findByRole, getAllByRole, getByRole } = render(<FicheView id="fiche-1" />);
    fireEvent.click(await findByRole('button', { name: 'Autres actions' }));
    const entrees = getAllByRole('menuitem');
    expect(entrees.map((e) => e.textContent)).toEqual(['Ajouter une séance', 'Compléter la fiche', 'Appeler', 'Écrire un SMS', 'Écrire un e-mail', 'Liste noire…', 'Effacer la personne…']);
    expect(entrees[3].getAttribute('href')).toBe('sms:+33639980001');
    fireEvent.click(entrees[5]);
    expect(getByRole('button', { name: 'Mettre sur la liste noire' })).toBeTruthy();
  });

  it('une absence non réglée : un bandeau rouge, avec la date et le montant', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireFiche').mockResolvedValue({ ...FICHE, seances: [{ ...FICHE.seances[0], statut: 'absent', etatPaiement: 'a_payer' }] });
    const { getByRole } = render(<FicheView id="fiche-1" />);
    await waitFor(() => expect(getByRole('alert').textContent).toContain('Liste noire : ne peut plus réserver en ligne'));
    expect(getByRole('alert').textContent).toContain('Une absence n’est pas réglée.');
    expect(getByRole('alert').textContent).toMatch(/80\s€/);
  });

  it('une absence à une séance à 0 € : aucun bandeau, rien n’est dû', async () => {
    routesChargees();
    vi.spyOn(Clients, 'lireFiche').mockResolvedValue({ ...FICHE, seances: [{ ...FICHE.seances[0], statut: 'absent', etatPaiement: 'a_payer', montantCentimes: 0 }] });
    const { findAllByText, queryByText } = render(<FicheView id="fiche-1" />);
    await findAllByText('Absente');
    expect(queryByText(/n’est pas réglée/)).toBeNull();
  });

  it('la liste noire se lève avec un motif ; levée, la fenêtre le dit et propose de revenir à la règle (16/12/2026)', async () => {
    routesChargees();
    const absente = { ...FICHE.seances[0], statut: 'absent' as const, etatPaiement: 'a_payer' as const };
    const lire = vi.spyOn(Clients, 'lireFiche').mockResolvedValue({ ...FICHE, seances: [absente],
      listeNoire: { active: true, forcee: false, leveeLe: null, motif: null } });
    const changer = vi.spyOn(Clients, 'changerListeNoire').mockResolvedValue({ id: 'fiche-1' });
    const { getByRole, getByLabelText, findByRole } = render(<FicheView id="fiche-1" />);
    fireEvent.click(await findByRole('button', { name: 'Lever la liste noire' }));
    fireEvent.change(getByLabelText('Motif (facultatif)'), { target: { value: 'Entente' } });
    lire.mockResolvedValue({ ...FICHE, seances: [absente],
      listeNoire: { active: false, forcee: false, leveeLe: '2026-12-16T10:00:00.000Z', motif: 'Entente' } });
    fireEvent.click(getByRole('button', { name: 'Lever' }));
    await waitFor(() => expect(changer).toHaveBeenCalledWith('fiche-1', 'lever', 'Entente'));
    fireEvent.click(await findByRole('button', { name: 'Liste noire…' }));
    expect(getByRole('button', { name: 'Revenir à la règle' })).toBeTruthy();
    expect(getByRole('dialog').textContent).toContain('Motif : Entente');
  });
});

describe('Toutes les fiches (lot 06, §2.3)', () => {
  it('le tri au clic sur l’en-tête, le second clic l’inverse ; le filtre et le tri dans l’adresse, pas la saisie', async () => {
    routesChargees();
    window.location.hash = '#clients/toutes';
    const toutes = vi.mocked(Clients.lireToutes);
    const { getByRole, getByLabelText } = render(<FichesView vue="toutes" />);
    await waitFor(() => expect(getByRole('button', { name: /^Nom/ })).toBeTruthy());
    // Par défaut, par prénom de A à Z, rangé par lettre (29/11/2026) : « Émilie » sous E.
    await waitFor(() => expect(getByRole('columnheader', { name: 'E' })).toBeTruthy());
    fireEvent.click(getByRole('button', { name: /^Nom/ }));
    await waitFor(() => expect(toutes).toHaveBeenLastCalledWith(expect.objectContaining({ tri: 'nom', sens: 'desc' })));
    fireEvent.click(getByRole('button', { name: /^Nom/ }));
    await waitFor(() => expect(toutes).toHaveBeenLastCalledWith(expect.objectContaining({ tri: 'nom', sens: 'asc' })));
    expect(window.location.hash).toBe('#clients/toutes?tri=nom&sens=asc');
    fireEvent.change(getByLabelText('Filtrer les fiches'), { target: { value: 'Émilie' } });
    await waitFor(() => expect(toutes).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Émilie' })));
    expect(window.location.hash).not.toContain('mili');
  });
});

describe('la liste des fiches', () => {
  it('le focus dans la recherche ; « / » y ramène ; un résultat ne dit que le prénom et le nom', async () => {
    routesChargees();
    const { container, getByLabelText, getByRole } = render(<FichesView />);
    // Récents : une liste, la recherche a le focus (lot 06, §2.2 ; une seule liste depuis le 29/11).
    await waitFor(() => expect(container.textContent).toContain('Modifiées récemment'));
    expect(container.textContent).not.toContain('Sans suite prévue');
    const champ = getByLabelText('Chercher une fiche');
    expect(document.activeElement).toBe(champ);
    expect(container.textContent).toContain('Émilie Martin');
    const lien = container.querySelector('a[href="#clients/fiche-1"]') as HTMLAnchorElement;
    lien.focus();
    fireEvent.keyDown(lien, { key: '/' });
    expect(document.activeElement).toBe(champ);
    // Pendant la frappe, la liste cède la place aux résultats : le nom seul, qui mène à la fiche (Florent, 23/12/2026).
    fireEvent.change(champ, { target: { value: 'Émi' } });
    await waitFor(() => expect(getByRole('region', { name: 'Résultats' })).toBeTruthy());
    const resultats = getByRole('region', { name: 'Résultats' });
    expect(resultats.textContent).toBe('Émilie Martin');
    expect(resultats.querySelector('a')?.getAttribute('href')).toBe('#clients/fiche-1');
    expect(resultats.querySelector('button')).toBeNull();
  });
});

import { ChampNaissance, ChampsProvenanceLiens, SAISIE_VIDE as VIDE, type SaisieFiche as Saisie } from '../components/Clients/champsFiche';
import { PROFESSIONNEL } from './helpers/clients';

describe('la naissance et la provenance (lot 06, §5 et recette §7)', () => {
  const Naissance: React.FC = () => {
    const [s, setS] = React.useState<Saisie>(VIDE);
    return <><ChampNaissance saisie={s} prefixe="t" changer={(c, v) => setS((x) => ({ ...x, [c]: v }))} /><output>{s.dateNaissance}|{s.naissanceApprox}|{s.anneeNaissanceEstimee}</output></>;
  };

  it('le masque, l’âge pendant la frappe : 29/02/2000 → 26 ans ; une date future : erreur', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));
    const { getByLabelText, container } = render(<Naissance />);
    const champ = getByLabelText('Date de naissance') as HTMLInputElement;
    fireEvent.change(champ, { target: { value: '29022000' } });
    expect(champ.value).toBe('29/02/2000');
    expect(container.textContent).toContain('26 ans');
    expect(container.querySelector('output')?.textContent).toBe('2000-02-29||');
    fireEvent.change(champ, { target: { value: '01/01/2030' } });
    expect(container.textContent).toContain('Cette date est dans le futur.');
    vi.useRealTimers();
  });

  it('« Ne saisir que l’âge » : un compteur, l’année estimée, « environ »', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-28T12:00:00Z'));
    const { getByText, container } = render(<Naissance />);
    fireEvent.click(getByText('Ne saisir que l’âge'));
    expect(container.textContent).toContain('environ 30 ans');
    fireEvent.click(getByText('+'));
    expect(container.querySelector('output')?.textContent).toBe('|1|1995');
    vi.useRealTimers();
  });

  it('la fiche dit l’âge, et « née le » selon la civilité', async () => {
    routesChargees();
    const { container } = render(<FicheView id="fiche-1" />);
    await waitFor(() => expect(container.textContent).toMatch(/\d+ ans · née le 12 avril 1988/));
  });

  it('« dum » dans « Adressée par un professionnel » : les résultats, puis la création', async () => {
    const pros = ['Claire Dumas', 'Bernard Dumoulin', 'Cabinet Dumont', 'Autre Cabinet'].map((nom, i) => ({ ...PROFESSIONNEL, id: `p${i}`, nom }));
    vi.spyOn(Clients, 'listeProfessionnels').mockResolvedValue({ professionnels: pros });
    vi.spyOn(Clients, 'lireValeursFiches').mockResolvedValue({ origines: [], villes: [] });
    const { getByLabelText, findByText, getAllByRole } = render(
      <ChampsProvenanceLiens saisie={{ ...VIDE, civilite: 'Mme' }} changer={() => {}} prefixe="t" viaPro={null} setViaPro={() => {}} viaClient={null} setViaClient={() => {}} />);
    fireEvent.change(getByLabelText('Adressée par un professionnel'), { target: { value: 'dum' } });
    await findByText('3 sur 4 · nom, ville ou catégorie');
    expect(getAllByRole('option').map((o) => o.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Claire Dumas'), 'Nouveau professionnel « dum »']));
    expect(getAllByRole('option')).toHaveLength(4);
  });
});
