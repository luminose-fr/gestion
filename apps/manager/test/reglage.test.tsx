/**
 * @vitest-environment jsdom
 *
 * Les contrôles des réglages (retours du 28/11/2026, §2.3 et §2.4) : la règle
 * de reprise d'une valeur hors liste, le compteur, la barre, et la garde qui
 * demande confirmation avant de quitter un écran modifié.
 */
import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';
import * as Clients from '../services/clientsService';
import * as Api from '../services/apiService';
import { ServicesReglages } from '../components/Settings/ServicesReglages';
import { BarreEnregistrer, Compteur, ListeValeurs } from '../components/charte/reglage';
import { peutQuitter, useGardeQuitter } from '../lib/garde';
import { delai } from '../lib/format';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const OPTIONS = [[12, '12 heures'], [24, '1 jour'], [48, '2 jours']] as const;

describe('ListeValeurs', () => {
  it('une valeur hors liste s’affiche telle quelle, choisie, et reste dans la liste', () => {
    const changer = vi.fn();
    const { getByLabelText } = render(<ListeValeurs id="l" libelle="Délai" valeur={36} options={OPTIONS} horsListe={delai} onChange={changer} />);
    const select = getByLabelText('Délai') as HTMLSelectElement;
    expect(select.value).toBe('36');
    expect([...select.options].map((o) => o.textContent)).toEqual(['12 heures', '1 jour', '36 heures', '2 jours']);
    fireEvent.change(select, { target: { value: '48' } });
    expect(changer).toHaveBeenCalledWith(48);
  });

  it('une valeur de la liste n’ajoute rien', () => {
    const { getByLabelText } = render(<ListeValeurs id="l" libelle="Délai" valeur={24} options={OPTIONS} horsListe={delai} onChange={() => {}} />);
    expect((getByLabelText('Délai') as HTMLSelectElement).options).toHaveLength(3);
  });
});

describe('Compteur', () => {
  it('− et + restent dans leurs bornes', () => {
    const Essai = () => { const [v, setV] = useState(1); return <Compteur id="c" libelle="Personnes" valeur={v} onChange={setV} min={1} max={2} />; };
    const { getByLabelText } = render(<Essai />);
    const moins = getByLabelText('Personnes : un de moins') as HTMLButtonElement;
    expect(moins.disabled).toBe(true);
    fireEvent.click(getByLabelText('Personnes : un de plus'));
    expect((getByLabelText('Personnes') as HTMLInputElement).value).toBe('2');
    expect((getByLabelText('Personnes : un de plus') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('BarreEnregistrer', () => {
  it('absente sans modification ; compte les modifications sinon', () => {
    const { container, rerender } = render(<BarreEnregistrer modifications={0} onAnnuler={() => {}} onEnregistrer={() => {}} />);
    expect(container.textContent).toBe('');
    rerender(<BarreEnregistrer modifications={2} onAnnuler={() => {}} onEnregistrer={() => {}} />);
    expect(container.textContent).toContain('2 modifications non enregistrées');
  });
});

describe('la garde', () => {
  const Ecran: React.FC<{ modifie: boolean }> = ({ modifie }) => { useGardeQuitter(modifie); return null; };

  it('sans modification, on quitte sans question ; avec, on demande', () => {
    const confirmer = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { rerender, unmount } = render(<Ecran modifie={false} />);
    expect(peutQuitter()).toBe(true);
    expect(confirmer).not.toHaveBeenCalled();
    rerender(<Ecran modifie />);
    expect(peutQuitter()).toBe(false);
    confirmer.mockReturnValue(true);
    expect(peutQuitter()).toBe(true);
    unmount();
    confirmer.mockClear();
    expect(peutQuitter()).toBe(true);
    expect(confirmer).not.toHaveBeenCalled();
  });
});

import { estUnMorceauPerime } from '../lib/rechargement';

describe('un morceau périmé après un déploiement', () => {
  it('se reconnaît à son message, et seulement lui', () => {
    expect(estUnMorceauPerime(new TypeError('Failed to fetch dynamically imported module: https://x/assets/Espaces-Bv.js'))).toBe(true);
    expect(estUnMorceauPerime(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(estUnMorceauPerime(new Error('Cannot read properties of undefined'))).toBe(false);
  });
});

import * as ClientsMessages from '../services/clientsService';
import { FluxReglages } from '../components/Settings/FluxReglages';
import { CoordonneesReglages } from '../components/Settings/CoordonneesReglages';
import { RESERVATION } from './helpers/clients';
import { MISE_EN_PAGE_DEFAUT } from '@luminose/pratique';
import { waitFor } from '@testing-library/react';

describe('Réglages › Flux : les textes et la mise en page (ex-Messages, lot 07)', () => {
  const T1 = 'type:t1';
  const DONNEES = (extra: Partial<ClientsMessages.Messages> = {}): ClientsMessages.Messages => ({
    messages: [
      { cle: 'seance_rappel', groupe: 'rdv', libelle: 'Rappel', canaux: ['email', 'sms'], quand: 'avant la séance', variables: ['prenom', 'quand', 'reglement_sur_place'] },
      { cle: 'inscription_annulation', groupe: 'stage', libelle: 'Annulation', canaux: ['email'], quand: 'quand l’inscription est annulée', variables: ['prenom'] },
    ],
    champs: { prenom: 'Prénom', quand: 'Jour et heure', reglement_sur_place: 'Règlement sur place' },
    textes: [
      { cle: 'seance_rappel', canal: 'email', cible: 'commun', version: 2, objet: 'Rappel', corps: 'Bonjour ', modifieLe: 1 },
      { cle: 'seance_rappel', canal: 'email', cible: 'type:t2', version: 1, objet: 'Pour l’enfant', corps: 'Bonjour {{prenom}}', modifieLe: 1 },
    ],
    etats: [{ cle: 'seance_rappel', cible: 'type:t2', etat: 'adapte' }, { cle: 'seance_rappel', cible: 'type:t3', etat: 'off' }],
    types: [
      { id: 't1', libelle: 'Séance', lieu: 'sur_place', montantCentimes: 8000, offert: false, questionnaire: false },
      { id: 't2', libelle: 'Séance enfant', lieu: 'sur_place', montantCentimes: 6000, offert: false, questionnaire: false },
      { id: 't3', libelle: 'Rencontre', lieu: 'visio', montantCentimes: 0, offert: true, questionnaire: false },
    ],
    formats: [{ valeur: 'meditation', libelle: 'Méditation' }],
    reglages: { rappel_email_avant_h: 72, rappel_sms_avant_h: 48, rappel_heure: 8 },
    miseEnPage: { valeurs: MISE_EN_PAGE_DEFAUT, version: 3, modifieLe: 1 },
    ...extra,
  });
  const ETAT_FLUX: ClientsMessages.EtatFlux = {
    envoisOuverts: true, canaux: { email: null, sms: null }, iban: true, limites: { email: false, sms: false }, textesAbsents: [],
    enAttente: { email: 0, sms: 0 }, signalements: [],
  };
  beforeEach(() => {
    vi.spyOn(ClientsMessages, 'lireReservation').mockResolvedValue({ ...RESERVATION, types: [
      { ...RESERVATION.types[0], id: 't1', libelle: 'Séance', ordre: 1 },
      { ...RESERVATION.types[0], id: 't2', libelle: 'Séance enfant', montantCentimes: 6000, ordre: 2 },
      { ...RESERVATION.types[0], id: 't3', libelle: 'Rencontre', nature: 'rencontre', montantCentimes: 0, listeAttenteProposee: false, ordre: 0 },
    ], reglages: { rappel_email_avant_h: 72, rappel_sms_avant_h: 48, rappel_heure: 8, alerte_reservation: 3, alerte_questionnaire: 3, alerte_echec: 3, alerte_annulation: 3 } });
    vi.spyOn(ClientsMessages, 'lireFlux').mockResolvedValue(ETAT_FLUX);
    window.location.hash = '#reglages/flux';
  });

  it('le tableau : ✓ texte commun, « adapté », « — » ; chaque case dit son type et son état', async () => {
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue(DONNEES());
    const { getByLabelText, getByText } = render(<FluxReglages />);
    await waitFor(() => expect(getByText('Tous les textes')).toBeTruthy());
    fireEvent.click(getByText('Tous les textes'));
    fireEvent(window, new HashChangeEvent('hashchange'));
    expect(getByLabelText('Séance : texte commun').getAttribute('href')).toBe(`#reglages/flux/texte/seance_rappel?cible=${encodeURIComponent(T1)}`);
    expect(getByLabelText('Séance enfant : texte adapté à ce type').textContent).toBe('adapté');
    expect(getByLabelText('Rencontre : ne part pas').textContent).toBe('—');
  });

  it('venu de la case d’un type au texte commun : « Écrire un texte adapté », un tag inséré, l’aperçu, l’enregistrement sur ce type', async () => {
    window.location.hash = `#reglages/flux/texte/seance_rappel?cible=${encodeURIComponent(T1)}`;
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue(DONNEES());
    const ecrire = vi.spyOn(ClientsMessages, 'ecrireMessage').mockResolvedValue({ cle: 'seance_rappel', version: 1 });
    const { getByText, getAllByText, container } = render(<FluxReglages />);
    await waitFor(() => expect(getByText('Séance reçoit le texte commun, affiché ci-dessous.')).toBeTruthy());
    expect(container.textContent).toContain('Ce message existe en 2 textes');
    expect(container.textContent).toContain('Ne part pas pour Rencontre.');
    fireEvent.click(getByText('Écrire un texte adapté pour Séance'));
    expect(getAllByText('Texte adapté à Séance · pas encore enregistré').length).toBeGreaterThan(0);
    fireEvent.click(getByText('Prénom'));
    // Le champ s'affiche en tag, pas en {{prenom}}.
    expect(container.querySelector('[data-champ="prenom"]')?.textContent).toBe('Prénom');
    const apercu = container.querySelector('iframe')?.getAttribute('srcdoc') ?? '';
    expect(apercu).toContain('Bonjour Camille');
    fireEvent.click(getByText('Enregistrer'));
    await waitFor(() => expect(ecrire).toHaveBeenCalledWith('seance_rappel', { canal: 'email', cible: T1, objet: 'Rappel', corps: 'Bonjour {{prenom}}', version: 0 }));
  });

  it('un texte adapté : il s’ouvre depuis sa case ; « Supprimer ce texte adapté » remet le type au texte commun', async () => {
    window.location.hash = `#reglages/flux/texte/seance_rappel?cible=${encodeURIComponent('type:t2')}`;
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue(DONNEES());
    const etat = vi.spyOn(ClientsMessages, 'changerEtatMessage').mockResolvedValue({ etat: 'commun' });
    const { getByText, container } = render(<FluxReglages />);
    await waitFor(() => expect(container.querySelector('[data-champ="prenom"]')).toBeTruthy());
    fireEvent.click(getByText('Supprimer ce texte adapté'));
    await waitFor(() => expect(etat).toHaveBeenCalledWith('seance_rappel', 'type:t2', 'commun'));
  });

  it('Coordonnées et habillage : sa page, l’aperçu habillé, l’enregistrement avec sa version', async () => {
    window.location.hash = '#reglages/coordonnees';
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue(DONNEES({
      textes: [{ cle: 'seance_confirmation', canal: 'email', cible: 'commun', version: 1, objet: 'Confirmation', corps: 'Virement : {{coordonnees_bancaires}}', modifieLe: 1 }],
    }));
    const ecrire = vi.spyOn(ClientsMessages, 'ecrireMiseEnPage').mockResolvedValue({ version: 4 });
    const { getByText, getByLabelText, queryByText, container } = render(<CoordonneesReglages />);
    await waitFor(() => expect(getByText('Signature et pied')).toBeTruthy());
    // Sans coordonnées, la ligne disparaît, et Réglages le signale ; saisies, elles deviennent l'encadré du virement.
    expect(container.querySelector('iframe')?.getAttribute('srcdoc')).not.toContain('Virement');
    expect(getByText('Pas d’IBAN.')).toBeTruthy();
    expect(getByText('Pas de téléphone.')).toBeTruthy();
    expect(getByText('Pas de fin de SMS.')).toBeTruthy();
    fireEvent.change(getByLabelText('IBAN'), { target: { value: 'FR76 3000 6000 0112 3456 7890 189' } });
    fireEvent.change(getByLabelText('BIC'), { target: { value: 'AGRIFRPP' } });
    const apercu = container.querySelector('iframe')?.getAttribute('srcdoc') ?? '';
    expect(apercu).toContain('Par virement</b>');
    expect(apercu).toContain('FR76 3000 6000 0112 3456 7890 189');
    expect(queryByText('Pas d’IBAN.')).toBeNull();
    fireEvent.click(getByText('Enregistrer'));
    await waitFor(() => expect(ecrire).toHaveBeenCalledWith({ ...MISE_EN_PAGE_DEFAUT, iban: 'FR76 3000 6000 0112 3456 7890 189', bic: 'AGRIFRPP' }, 3));
  });

  it('un SMS qui dépasse avec un exemple long : la console prévient, et nomme les signes hors alphabet', async () => {
    window.location.hash = '#reglages/coordonnees';
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue(DONNEES({
      textes: [{ cle: 'seance_rappel', canal: 'sms', cible: 'commun', version: 1, objet: '', modifieLe: 1,
        corps: 'Bonjour {{prenom}}, je vous rappelle notre rendez-vous : {{seance}}, {{quand}}. Un empêchement ? Prévenez-moi.' }],
    }));
    const { getByText, findByText } = render(<CoordonneesReglages />);
    await waitFor(() => expect(getByText('SMS de rappel')).toBeTruthy());
    expect(await findByText(/Plus d’un SMS/)).toBeTruthy();
    expect(getByText(/« ê »/)).toBeTruthy();
  });

  // Le récapitulatif des alertes doublait le réglage de chaque module : il est retiré (17/12/2026).
  // « Ce qui vaut pour tout » montre les envois, et renvoie aux limites et aux coordonnées.
  it('« Ce qui vaut pour tout » : plus de récapitulatif des alertes ; les limites et les coordonnées ont leur lien', async () => {
    window.location.hash = '#reglages/flux/tout';
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue(DONNEES());
    const { getByText, queryByText } = render(<FluxReglages />);
    await waitFor(() => expect(getByText('Les envois')).toBeTruthy());
    expect(queryByText('Les alertes pour vous')).toBeNull();
    expect(getByText('Système et services › Limites').getAttribute('href')).toBe('#reglages/limites');
    expect(getByText('Coordonnées et habillage')).toBeTruthy();
  });
});

describe('Réglages › Flux : les parcours, ce qui attend, les délais, les signalements (15 et 26/12/2026)', () => {
  const MESSAGES_VIDES: ClientsMessages.Messages = {
    messages: [], champs: {}, textes: [], etats: [], types: [], formats: [], reglages: {},
    miseEnPage: { valeurs: MISE_EN_PAGE_DEFAUT, version: 1, modifieLe: 1 },
  };
  const REGLAGES = { rappel_email_avant_h: 72, rappel_sms_avant_h: 48, rappel_heure: 8, rappel_paiement_avant_h: 168, rappel_questionnaire_avant_h: 72, alerte_reservation: 3 };
  const etat = (extra: Partial<ClientsMessages.EtatFlux> = {}): ClientsMessages.EtatFlux => ({
    envoisOuverts: true, canaux: { email: null, sms: null }, iban: true, limites: { email: false, sms: false }, textesAbsents: [],
    enAttente: { email: 0, sms: 0 }, signalements: [], ...extra,
  });
  const TYPE_SEANCE = RESERVATION.types.find((x) => x.id === 'type-seance')!;
  beforeEach(() => {
    window.location.hash = '#reglages/flux/rdv';
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue(MESSAGES_VIDES);
    vi.spyOn(ClientsMessages, 'lireReservation').mockResolvedValue({ ...RESERVATION, reglages: REGLAGES });
  });

  it('l’adresse d’avant (« rdv ») ouvre le tableau : une ligne par type, un lien vers son diagramme ; rien n’attend, pas d’avis', async () => {
    vi.spyOn(ClientsMessages, 'lireFlux').mockResolvedValue(etat());
    const { getByText, queryByText, getAllByText } = render(<FluxReglages />);
    await waitFor(() => expect(getByText('Tous les parcours')).toBeTruthy());
    const type = RESERVATION.types.find((x) => x.actif)!;
    expect(getAllByText(type.libelle)[0].closest('a')?.getAttribute('href')).toBe(`#reglages/flux/parcours/${type.cle}`);
    expect(getByText('Stage chez un organisateur')).toBeTruthy();
    expect(getByText('Oracle de mes ressources')).toBeTruthy();
    expect(queryByText(/envois? attend/)).toBeNull();
  });

  it('un parcours inconnu, ou un type retiré : le tableau, pas une page vide', async () => {
    window.location.hash = '#reglages/flux/parcours/disparu';
    vi.spyOn(ClientsMessages, 'lireFlux').mockResolvedValue(etat());
    const { getByText } = render(<FluxReglages />);
    await waitFor(() => expect(getByText('Tous les parcours')).toBeTruthy());
  });

  it('SMS sans clé, pas d’IBAN : « N envois attendent », la raison, le lien ; les onglets comptent', async () => {
    vi.spyOn(ClientsMessages, 'lireFlux').mockResolvedValue(etat({ canaux: { email: null, sms: 'brevo_cle_absente' }, iban: false }));
    const { getByText, container } = render(<FluxReglages />);
    await waitFor(() => expect(getByText(/envois attendent/)).toBeTruthy());
    expect(getByText('Brevo n’a pas de clé : aucun SMS ne part.')).toBeTruthy();
    expect(getByText('La saisir, dans Services › Brevo').getAttribute('href')).toBe('#reglages/services/brevo');
    expect(getByText('Les saisir, dans Coordonnées et habillage').getAttribute('href')).toBe('#reglages/coordonnees');
    const onglets = [...container.querySelectorAll('[role="tab"]')].map((o) => o.textContent);
    // Les SMS (confirmation deux fois, rappel, déplacement, annulation, avancé) et le virement d'un stage, deux fois.
    expect(onglets[0]).toContain('8');
    expect(onglets[2]).toBe('Pour toutCe qui vaut pour tout');
  });

  it('un délai changé depuis le diagramme : la phrase, l’exemple, la barre ; enregistré, les rappels suivent', async () => {
    window.location.hash = `#reglages/flux/parcours/${TYPE_SEANCE.cle}`;
    vi.spyOn(ClientsMessages, 'lireFlux').mockResolvedValue(etat());
    const ecrire = vi.spyOn(ClientsMessages, 'modifierReglagesFlux').mockResolvedValue({ reglages: 1, rappels: { deplaces: 3, annules: 0, ajoutes: 0 } });
    const { getByText, getByLabelText, getAllByRole, findByText } = render(<FluxReglages />);
    await waitFor(() => expect(getAllByRole('button', { name: /Rappel du rendez-vous\./ }).length).toBe(2));
    fireEvent.click(getAllByRole('button', { name: /Rappel du rendez-vous\./ })[0]);
    expect(getByText('Les rappels déjà programmés sont recalculés à l’enregistrement.')).toBeTruthy();
    fireEvent.change(getByLabelText('Délai du rappel par e-mail'), { target: { value: '24' } });
    expect(getByText('1 modification non enregistrée')).toBeTruthy();
    fireEvent.click(getByText('Enregistrer'));
    await waitFor(() => expect(ecrire).toHaveBeenCalledWith({ rappel_email_avant_h: 24 }));
    expect(await findByText(/3 rappels déplacés/)).toBeTruthy();
  });

  it('un signalement en tête du tableau, sans nom ; « Marquer comme vu » le résout', async () => {
    const lire = vi.spyOn(ClientsMessages, 'lireFlux').mockResolvedValue(etat({ signalements: [
      { id: 'a1', sorte: 'second_questionnaire', le: Date.UTC(2026, 11, 12), typologie: 'rdv', voir: { espace: 'seance', id: 's1' }, quoi: null },
    ] }));
    const vu = vi.spyOn(ClientsMessages, 'marquerSignalementVu').mockResolvedValue({ id: 'a1' });
    const { getByText } = render(<FluxReglages />);
    await waitFor(() => expect(getByText('! 1 signalement')).toBeTruthy());
    expect(getByText(/un second questionnaire est arrivé pour une même séance/)).toBeTruthy();
    expect(getByText('Voir').getAttribute('href')).toBe('#agenda/s1');
    fireEvent.click(getByText('Marquer comme vu'));
    await waitFor(() => expect(vu).toHaveBeenCalledWith('a1'));
    expect(lire.mock.calls.length).toBeGreaterThan(1);
  });

  it('le diagramme d’un type ne montre que ce qui le concerne', async () => {
    window.location.hash = `#reglages/flux/parcours/${TYPE_SEANCE.cle}`;
    vi.spyOn(ClientsMessages, 'lireFlux').mockResolvedValue(etat());
    const { getByText, queryByText } = render(<FluxReglages />);
    await waitFor(() => expect(getByText(/^Comment règle-t-elle/)).toBeTruthy());
    expect(getByText('‹ Tous les parcours').getAttribute('href')).toBe('#reglages/flux');
    // Séance ne demande pas le questionnaire.
    expect(queryByText(/questionnaire/i)).toBeNull();
  });
});

describe('Réglages › Services › Google : le droit d’envoyer les e-mails (v3.19)', () => {
  const monter = async (gmail: boolean) => {
    vi.spyOn(Api, 'fetchEnvironnement').mockResolvedValue({ nom: 'recette', clientsReliee: true });
    vi.spyOn(Api, 'fetchProviders').mockResolvedValue({ providers: [] } as never);
    vi.spyOn(Api, 'lireReglagesTexte').mockResolvedValue({ reglages: [] });
    vi.spyOn(Clients, 'lireReservation').mockResolvedValue({ types: [], semaine: [], dates: [], reglages: {} });
    vi.spyOn(Clients, 'lireAgenda').mockResolvedValue({ clientPose: true, relie: true, compte: 'compte@example.org', gmail });
    vi.spyOn(Clients, 'lireAgendas').mockResolvedValue({ agendas: [], lecture: [], ecriture: '' });
    const r = render(<ServicesReglages service="google" onOuvrir={() => {}} />);
    await waitFor(() => expect(r.getByText('compte@example.org', { exact: false })).toBeTruthy(), { timeout: 3000 });
    return r;
  };

  it('une connexion d’avant le 09/12 : l’écran dit que le droit manque, et comment le donner', async () => {
    const { queryByText } = await monter(false);
    expect(queryByText(/Le droit d’envoyer les e-mails manque/)).toBeTruthy();
  });

  it('reconnecté : rien à dire', async () => {
    const { queryByText } = await monter(true);
    expect(queryByText(/Le droit d’envoyer les e-mails manque/)).toBeNull();
  });
});
