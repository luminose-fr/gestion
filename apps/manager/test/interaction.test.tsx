/** @vitest-environment jsdom */
import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { Menu } from '../components/ui/Menu';
import { ControleSegmente } from '../components/ui/ControleSegmente';
import { ConfirmModal } from '../components/CommonModals';
import { ErreurEcran } from '../components/ErreurEcran';

afterEach(cleanup);
describe('navigation clavier', () => {
  it('parcourt les choix disponibles et rend le focus au déclencheur avec Échap', () => {
    function Exemple() {
      const [ouvert, poser] = useState(false);
      return <Menu ouvert={ouvert} onFermer={() => poser(false)} entrees={[
        { id: 'a', libelle: 'Premier', onChoisir() {} },
        { id: 'b', libelle: 'Indisponible', desactive: true, onChoisir() {} },
        { id: 'c', libelle: 'Dernier', onChoisir() {} },
      ]}><button onClick={() => poser(true)}>Actions</button></Menu>;
    }
    const vue = render(<Exemple />);
    fireEvent.click(vue.getByText('Actions'));
    expect(document.activeElement?.textContent).toBe('Premier');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('Dernier');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(vue.queryByRole('menu')).toBeNull();
    expect(document.activeElement?.textContent).toBe('Actions');
  });
  it('garde le focus dans la confirmation et le restaure après fermeture', () => {
    function Exemple() {
      const [ouvert, poser] = useState(false);
      return <><button onClick={() => poser(true)}>Supprimer</button><ConfirmModal isOpen={ouvert} onClose={() => poser(false)} onConfirm={() => {}} title="Confirmer ?" message="Une confirmation" /></>;
    }
    const vue = render(<Exemple />);
    const declencheur = vue.getByText('Supprimer');
    declencheur.focus();
    fireEvent.click(declencheur);
    expect(vue.getByRole('dialog').getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement?.textContent).toBe('Annuler');
    fireEvent.keyDown(document.activeElement!, { key: 'Tab', shiftKey: true });
    expect(document.activeElement?.textContent).toBe('Confirmer');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.activeElement).toBe(declencheur);
  });
});
it('une erreur de rendu propose une issue au lieu d’une page blanche', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  function Casse(): React.ReactNode { throw new Error('Rendu impossible'); }
  const vue = render(<ErreurEcran><Casse /></ErreurEcran>);
  expect(vue.getByRole('alert').textContent).toContain('Cet écran n’a pas pu s’afficher.');
  expect(vue.getByText('Recharger l’application')).toBeTruthy();
});

it('les flèches changent le filtre et sautent les choix indisponibles', () => {
  function Exemple() {
    const [valeur, poser] = useState('tout');
    return <ControleSegmente valeur={valeur} onChange={poser} libelle="Filtrer" options={[
      { valeur: 'tout', libelle: 'Tout' },
      { valeur: 'indisponible', libelle: 'Indisponible', desactive: true },
      { valeur: 'publier', libelle: 'Publier' },
    ]} />;
  }
  const vue = render(<Exemple />);
  const tout = vue.getByRole('radio', { name: 'Tout' });
  tout.focus();
  fireEvent.keyDown(tout, { key: 'ArrowRight' });
  const publier = vue.getByRole('radio', { name: 'Publier' });
  expect(document.activeElement).toBe(publier);
  expect(publier.getAttribute('aria-checked')).toBe('true');
  fireEvent.keyDown(publier, { key: 'Home' });
  expect(document.activeElement).toBe(tout);
  expect(tout.getAttribute('aria-checked')).toBe('true');
});

// ─── La console des clients (brief C2, « Les tests ») ───────────────────────

import { waitFor } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as ClientsService from '../services/clientsService';
import { FichesView } from '../components/Clients/FichesView';
import { NouvelleFicheView } from '../components/Clients/NouvelleFicheView';
import { FicheView } from '../components/Clients/FicheView';
import { NotesDeSeance, SeanceView } from '../components/Clients/SeanceView';
import { PoserRendezVous } from '../components/Clients/PoserRendezVous';

// jsdom ne connaît pas showModal : la fenêtre de la charte (un <dialog>) s'ouvre par cette imitation.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); };
}
import { routesChargees, FICHE, NOTES, RECENTS_VIDES } from './helpers/clients';

describe('la console des clients', () => {
  afterEach(() => { vi.restoreAllMocks(); window.location.hash = ''; });

  it('chercher une fiche : la requête part en POST, la saisie dans le corps', async () => {
    const appels: { url: string; init: RequestInit }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      appels.push({ url: String(url), init: init ?? {} });
      const recents = String(url).endsWith('/clients/recents');
      return new Response(JSON.stringify(recents ? RECENTS_VIDES : { fiches: [], total: 0, suite: false }), { status: 200 });
    });
    const vue = render(<FichesView />);
    await waitFor(() => expect(vue.getByLabelText('Chercher une fiche')).toBeTruthy());
    fireEvent.change(vue.getByLabelText('Chercher une fiche'), { target: { value: 'Émilie' } });
    await waitFor(() => expect(appels.some((a) => String(a.init.body).includes('Émilie'))).toBe(true));
    const recherche = appels.find((a) => String(a.init.body).includes('Émilie'))!;
    expect(recherche.init.method).toBe('POST');
    expect(recherche.url).not.toContain('mili');
  });

  it('créer une fiche : la fiche semblable s’affiche, avec « Ouvrir cette fiche »', async () => {
    routesChargees();
    vi.spyOn(ClientsService, 'fichesSemblables').mockResolvedValue({ fiches: [{ id: 'fiche-1', prenom: 'Émilie', nom: 'Martin', ville: null }] });
    const creer = vi.spyOn(ClientsService, 'creerFiche').mockResolvedValue({ id: 'nouvelle-1' });
    const vue = render(<NouvelleFicheView />);
    expect(document.activeElement).toBe(vue.getByLabelText('Prénom'));
    fireEvent.change(vue.getByLabelText('Prénom'), { target: { value: 'Émilie' } });
    fireEvent.change(vue.getByLabelText('Nom'), { target: { value: 'Martin' } });
    await waitFor(() => expect(vue.getByText('Ouvrir cette fiche')).toBeTruthy());
    fireEvent.click(vue.getByText('Enregistrer'));
    await waitFor(() => expect(creer).toHaveBeenCalled());
    expect(creer.mock.calls[0][0]).toMatchObject({ prenom: 'Émilie', nom: 'Martin' });
    await waitFor(() => expect(window.location.hash).toBe('#clients/nouvelle-1'));
  });

  it('modifier une carte puis annuler : rien ne part, la lecture revient', async () => {
    routesChargees();
    const modifier = vi.spyOn(ClientsService, 'modifierFiche').mockResolvedValue({ id: 'fiche-1' });
    const vue = render(<FicheView id="fiche-1" />);
    await waitFor(() => expect(vue.container.textContent).toContain('Coordonnées et identité'));
    fireEvent.click(vue.getAllByRole('button', { name: 'Modifier : Coordonnées et identité' })[0]);
    fireEvent.change(vue.getByLabelText('Profession'), { target: { value: 'Texte d’essai' } });
    expect(vue.container.textContent).toContain('Modifications non enregistrées');
    fireEvent.click(vue.getByText('Annuler'));
    expect(vue.queryByLabelText('Profession')).toBeNull();
    expect(modifier).not.toHaveBeenCalled();
  });

  // Les notes d'une séance : un seul texte, enregistré pendant la frappe.
  const taper = (editeur: HTMLElement, texte: string) => {
    editeur.textContent = texte;
    fireEvent.input(editeur);
  };
  const ATTENTE = { timeout: 4000 };

  it('une note : enregistrée seule après la frappe, avec la version lue', async () => {
    routesChargees();
    const ecrire = vi.spyOn(ClientsService, 'ecrireNotesSeance').mockResolvedValue({ version: 1795777200001 });
    const vue = render(<NotesDeSeance id="seance-1" />);
    await waitFor(() => expect(vue.getByRole('textbox', { name: 'Notes de la séance' })).toBeTruthy());
    taper(vue.getByRole('textbox', { name: 'Notes de la séance' }), 'Texte d’essai — saisi');
    expect(vue.container.textContent).toContain('Modifications en attente');
    expect(ecrire).not.toHaveBeenCalled();
    await waitFor(() => expect(ecrire).toHaveBeenCalledWith('seance-1', { texte: 'Texte d’essai — saisi', demande: null, intention: null }, 1795777200000), ATTENTE);
    await waitFor(() => expect(vue.container.textContent).toContain('Enregistré'), ATTENTE);
    expect(ecrire).toHaveBeenCalledTimes(1);
  });

  it('une note neuve : le modèle de titres, rien d’enregistré sans frappe', async () => {
    routesChargees();
    vi.spyOn(ClientsService, 'lireNotesSeance').mockResolvedValue({ ...NOTES, texte: null, version: null });
    const ecrire = vi.spyOn(ClientsService, 'ecrireNotesSeance').mockResolvedValue({ version: 1 });
    const vue = render(<NotesDeSeance id="seance-1" />);
    await waitFor(() => expect(vue.container.textContent).toContain('Travail personnel'));
    expect(vue.container.textContent).toContain('Idées pour la suite');
    await new Promise((r) => setTimeout(r, 1500));
    expect(ecrire).not.toHaveBeenCalled();
  });

  it('quitter l’écran pendant le délai : la note part tout de suite', async () => {
    routesChargees();
    const ecrire = vi.spyOn(ClientsService, 'ecrireNotesSeance').mockResolvedValue({ version: 2 });
    const vue = render(<NotesDeSeance id="seance-1" />);
    await waitFor(() => expect(vue.getByRole('textbox', { name: 'Notes de la séance' })).toBeTruthy());
    taper(vue.getByRole('textbox', { name: 'Notes de la séance' }), 'Texte d’essai — avant de partir');
    vue.unmount();
    expect(ecrire).toHaveBeenCalledWith('seance-1', { texte: 'Texte d’essai — avant de partir', demande: null, intention: null }, 1795777200000);
  });

  it('une note, refus 409 : l’enregistrement s’arrête, le texte saisi reste, l’onglet est gardé', async () => {
    routesChargees();
    const ecrire = vi.spyOn(ClientsService, 'ecrireNotesSeance').mockRejectedValue(
      new ClientsService.ErreurClients("Cette note a été modifiée ailleurs. Rechargez-la avant d'enregistrer.", 409));
    const vue = render(<NotesDeSeance id="seance-1" />);
    await waitFor(() => expect(vue.getByRole('textbox', { name: 'Notes de la séance' })).toBeTruthy());
    const editeur = vue.getByRole('textbox', { name: 'Notes de la séance' });
    taper(editeur, 'Texte d’essai — à ne pas perdre');
    await waitFor(() => expect(vue.container.textContent).toContain('Cette note a été modifiée ailleurs'), ATTENTE);
    expect(vue.container.textContent).toContain('la note a changé ailleurs');
    expect(editeur.textContent).toBe('Texte d’essai — à ne pas perdre');
    const avant = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(avant);
    expect(avant.defaultPrevented).toBe(true);
    // Arrêté : une nouvelle frappe ne réécrit pas par-dessus la note d'ailleurs.
    taper(editeur, 'Texte d’essai — encore');
    await new Promise((r) => setTimeout(r, 1500));
    expect(ecrire).toHaveBeenCalledTimes(1);
  });

  it('un entretien neuf : les réponses au-dessus de notes vides, le résumé gardé sous « Entretien »', async () => {
    routesChargees();
    vi.spyOn(ClientsService, 'lireNotesSeance').mockResolvedValue({
      ...NOTES, texte: null, version: null, titreDuResume: 'Entretien', modele: '',
      reponses: [{ rang: 1, question: 'Qu’est-ce qui vous amène ?', reponse: 'Texte d’essai — réponse' }],
    });
    const ecrire = vi.spyOn(ClientsService, 'ecrireNotesSeance').mockResolvedValue({ version: 1 });
    const vue = render(<NotesDeSeance id="seance-1" />);
    await waitFor(() => expect(vue.container.textContent).toContain('Texte d’essai — réponse'));
    // Toujours visibles, et avant les notes.
    const reponses = vue.getByLabelText('Réponses données à la réservation');
    expect(reponses.closest('details')).toBeNull();
    expect(reponses.compareDocumentPosition(vue.getByLabelText('Notes de la séance', { selector: 'section' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const { ajouterAuxNotes } = await import('../lib/notes');
    act(() => ajouterAuxNotes({ seanceId: 'seance-1', texte: '## La demande\n\nTexte d’essai — résumé' }));
    await waitFor(() => expect(ecrire).toHaveBeenCalled(), ATTENTE);
    expect(ecrire.mock.calls[0][1].texte).toBe('## Entretien\n\n### La demande\n\nTexte d’essai — résumé\n');
  });

  it('demande initiale et intention : à part du texte ; la demande se reprend de la séance précédente', async () => {
    routesChargees();
    vi.spyOn(ClientsService, 'lireNotesSeance').mockResolvedValue({ ...NOTES, texte: null, version: null, demandePrecedente: 'Texte d’essai — demande' });
    const ecrire = vi.spyOn(ClientsService, 'ecrireNotesSeance').mockResolvedValue({ version: 1 });
    const vue = render(<NotesDeSeance id="seance-1" />);
    await waitFor(() => expect((vue.getByLabelText('Demande initiale') as HTMLTextAreaElement).value).toBe('Texte d’essai — demande'));
    expect(vue.container.textContent).toContain('Reprise de la séance précédente.');
    fireEvent.change(vue.getByLabelText('Intention de la séance'), { target: { value: 'Texte d’essai — intention' } });
    await waitFor(() => expect(ecrire).toHaveBeenCalled(), ATTENTE);
    expect(ecrire.mock.calls[0][1]).toMatchObject({ demande: 'Texte d’essai — demande', intention: 'Texte d’essai — intention' });
  });

  it('la réponse SMS se lit sous son titre', async () => {
    const { reponseSmsDe } = await import('../components/Clients/SeanceView');
    expect(reponseSmsDe('## Séance\n\nA\n\n## Réponse SMS\n\nÀ bientôt\n\n## Autre\nB')).toBe('À bientôt');
    expect(reponseSmsDe('## Séance\n\nA')).toBe('');
  });

  it('changer un statut : réalisée passe par une modification, annulée par sa décision', async () => {
    routesChargees();
    const modifier = vi.spyOn(ClientsService, 'modifierSeance').mockResolvedValue({ id: 'seance-1' });
    const annuler = vi.spyOn(ClientsService, 'annulerSeance').mockResolvedValue({ id: 'seance-1', fait: true });
    const vue = render(<SeanceView id="seance-1" />);
    await waitFor(() => expect(vue.getByLabelText('Statut')).toBeTruthy());
    fireEvent.change(vue.getByLabelText('Statut'), { target: { value: 'realisee' } });
    await waitFor(() => expect(modifier).toHaveBeenCalledWith('seance-1', { statut: 'realisee' }));
    fireEvent.change(vue.getByLabelText('Statut'), { target: { value: 'annulee' } });
    fireEvent.click(vue.getAllByText('Annuler la séance').pop()!);
    await waitFor(() => expect(annuler).toHaveBeenCalledWith('seance-1', true, null));
  });

  it('poser un rendez-vous refusé pour chevauchement : le message s’affiche, la fenêtre reste ouverte', async () => {
    routesChargees();
    vi.spyOn(ClientsService, 'poserRendezVous').mockRejectedValue(new ClientsService.ErreurClients('Ce créneau chevauche un autre rendez-vous.', 409));
    const pose = vi.fn();
    const vue = render(<PoserRendezVous fiche={{ id: FICHE.id, prenom: FICHE.prenom, nom: FICHE.nom }} date="2027-01-11" onFermer={() => {}} onPose={pose} />);
    // Le jour proposé et ses heures libres : choisir 14 h fait apparaître « Poser à cette heure » (§5).
    await waitFor(() => expect(vue.getByText('14 h 00')).toBeTruthy());
    fireEvent.click(vue.getByText('14 h 00'));
    fireEvent.click(vue.getByText('Poser à cette heure'));
    await waitFor(() => expect(vue.container.textContent).toContain('Ce créneau chevauche un autre rendez-vous.'));
    expect(pose).not.toHaveBeenCalled();
    expect(vue.getByRole('dialog')).toBeTruthy();
  });
});

describe('NORMATIF — rien de la base des clients dans le navigateur (§15.2, règle 5)', () => {
  it('ni localStorage, ni sessionStorage, ni indexedDB, ni caches dans les écrans des clients et leur service', () => {
    const racine = join(import.meta.dirname, '..');
    const fichiers = [join(racine, 'services', 'clientsService.ts')];
    const parcourir = (d: string) => {
      for (const n of readdirSync(d)) {
        const c = join(d, n);
        if (statSync(c).isDirectory()) parcourir(c);
        else if (/\.tsx?$/.test(n)) fichiers.push(c);
      }
    };
    parcourir(join(racine, 'components', 'Clients'));
    expect(fichiers.length).toBeGreaterThan(5);
    const fautifs = fichiers.filter((f) => /\b(localStorage|sessionStorage|indexedDB)\b|\bcaches\./.test(readFileSync(f, 'utf8').replace(/^\s*(\*|\/\/).*$/gm, '')));
    expect(fautifs).toEqual([]);
  });
});

import { EvenementView } from '../components/Clients/EvenementsView';
import { routesChargeesC2b, EVENEMENT } from './helpers/clients';

describe('la console des clients — évènements', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('une journée complète : « Inscrire une personne » grisé, avec le motif', async () => {
    routesChargeesC2b();
    const vue = render(<EvenementView id="ev-1" />);
    await waitFor(() => expect(vue.container.textContent).toContain('Complet : les 2 places sont prises'));
    expect((vue.getByText('Inscrire une personne').closest('button') as HTMLButtonElement).disabled).toBe(true);
    expect(vue.queryByLabelText('Inscrire une personne')).toBeNull();
  });

  it('Inscrits : une seule pastille de statut, le questionnaire à côté ; Le stage : en lecture, puis Modifier sur plusieurs jours (retours du 28/11, §4)', async () => {
    routesChargeesC2b();
    vi.spyOn(ClientsService, 'lireEvenement').mockResolvedValue({
      ...EVENEMENT, placesTotales: 3, placesOccupees: 2, placesLibres: 1,
      inscriptions: [
        { ...EVENEMENT.inscriptions[0], questionnaire: { id: 'q-1', etat: 'non_relu' } },
        { ...EVENEMENT.inscriptions[0], id: 'ins-2', statut: 'retenue', modePaiement: 'virement', retenueJusqua: '2027-01-02T12:00:00+01:00', personne: { clientId: 'fiche-2', prenom: 'Ève', nom: 'Dupont' } },
      ],
    });
    const modifier = vi.spyOn(ClientsService, 'modifierEvenement').mockResolvedValue({ id: 'ev-1' } as never);
    const vue = render(<EvenementView id="ev-1" />);
    await waitFor(() => expect(vue.container.textContent).toContain('Ève Dupont'));
    const texte = vue.container.textContent ?? '';
    expect(texte).toContain('Place retenue');
    expect(texte).toContain('Par virement, en attente');
    expect(texte).toContain('Non relu');
    expect(texte).toContain('Pas reçu');
    expect(vue.container.querySelector('select[id^="statut-"]')).toBeNull();
    expect(vue.getAllByText('Encaisser')).toHaveLength(2);

    fireEvent.click(vue.getByRole('tab', { name: /Le stage/ }));
    expect(vue.container.textContent).toContain('Breathwork holotropique');
    expect(vue.container.textContent).toContain('3 · 1 place libre');
    fireEvent.click(vue.getByText('Modifier'));
    fireEvent.click(vue.getByText('+ Ajouter un jour'));
    expect(vue.getByLabelText('Jour 2')).toBeTruthy();
    fireEvent.click(vue.getByText('Enregistrer'));
    await waitFor(() => expect(modifier).toHaveBeenCalled());
    const envoye = modifier.mock.calls[0][1] as { jours: { debut: string }[]; placesTotales: number };
    expect(envoye.jours).toHaveLength(2);
    expect(envoye.placesTotales).toBe(3);
  });

  it('la dernière place prise ailleurs entre-temps : le refus s’affiche tel que la route l’écrit', async () => {
    routesChargeesC2b();
    vi.spyOn(ClientsService, 'lireEvenement').mockResolvedValue({ ...EVENEMENT, placesOccupees: 1, placesLibres: 1 });
    vi.spyOn(ClientsService, 'rechercherFiches').mockResolvedValue({ fiches: [{ id: 'fiche-2', prenom: 'Ève', nom: 'Dupont', ville: null, nbSeances: 0, derniereSeance: null, prochaineSeance: null }], page: 0, suite: false });
    const inscrire = vi.spyOn(ClientsService, 'inscrire').mockRejectedValue(new ClientsService.ErreurClients('Cette journée est complète.', 409));
    const vue = render(<EvenementView id="ev-1" />);
    // « Inscrire une personne » est l'action du bandeau ; elle ouvre une fenêtre (retours du 28/11, §4).
    await waitFor(() => expect((vue.getByText('Inscrire une personne').closest('button') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(vue.getByText('Inscrire une personne'));
    fireEvent.change(vue.getByLabelText('Personne'), { target: { value: 'Ève' } });
    await waitFor(() => expect(vue.getByText('Ève Dupont')).toBeTruthy());
    fireEvent.click(vue.getByText('Ève Dupont'));
    fireEvent.click(vue.getByText('Inscrire'));
    await waitFor(() => expect(vue.container.textContent).toContain('Cette journée est complète.'));
    expect(inscrire).toHaveBeenCalledWith('ev-1', 'fiche-2', false);
  });
});
