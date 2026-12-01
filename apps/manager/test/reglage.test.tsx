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
import { MessagesReglages } from '../components/Settings/MessagesReglages';
import { MISE_EN_PAGE_DEFAUT } from '@luminose/pratique';
import { waitFor } from '@testing-library/react';

describe('Réglages › Messages', () => {
  beforeEach(() => {
    vi.spyOn(ClientsMessages, 'lireReservation').mockResolvedValue({ types: [], semaine: [], dates: [], reglages: { alerte_reservation: 3, alerte_questionnaire: 3, alerte_echec: 3, alerte_annulation: 3 } } as any);
  });
  const MESSAGE = { cle: 'seance_rappel', libelle: 'Rappel avant le rendez-vous', quand: 'Au délai réglé.', variables: ['prenom', 'quand'], version: 2, objet: 'Rappel', corps: 'Bonjour ', modifieLe: 1 };

  it('un champ s’insère, l’aperçu le remplit, l’enregistrement part avec la version lue', async () => {
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue({ messages: [MESSAGE], sms: [], miseEnPage: { valeurs: MISE_EN_PAGE_DEFAUT, version: 0, modifieLe: null } });
    const ecrire = vi.spyOn(ClientsMessages, 'ecrireMessage').mockResolvedValue({ cle: 'seance_rappel', version: 3 });
    const { getByText, getAllByText, getByLabelText, container } = render(<MessagesReglages />);
    await waitFor(() => expect(getByText('Rappel avant le rendez-vous')).toBeTruthy());
    const zone = getByLabelText('Texte') as HTMLTextAreaElement;
    zone.setSelectionRange(zone.value.length, zone.value.length);
    fireEvent.click(getByText('Prénom'));
    expect(zone.value).toBe('Bonjour {{prenom}}');
    fireEvent.click(getAllByText('Aperçu')[0]);
    // L'aperçu est l'e-mail lui-même, dans le gabarit Luminose.
    const apercu = [...container.querySelectorAll('iframe')].pop()?.getAttribute('srcdoc') ?? '';
    expect(apercu).toContain('Bonjour Camille');
    expect(apercu).toContain('luminose-logo');
    expect(container.textContent).toContain('1 modification non enregistrée');
    fireEvent.click(getByText('Enregistrer'));
    await waitFor(() => expect(ecrire).toHaveBeenCalledWith('seance_rappel', 'Rappel', 'Bonjour {{prenom}}', 2));
  });

  it('la mise en page : visible d’emblée, modifiée, elle habille l’aperçu et s’enregistre avec sa version', async () => {
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue({ messages: [MESSAGE], sms: [], miseEnPage: { valeurs: MISE_EN_PAGE_DEFAUT, version: 3, modifieLe: 1 } });
    const ecrire = vi.spyOn(ClientsMessages, 'ecrireMiseEnPage').mockResolvedValue({ version: 4 });
    const { getByText, getByLabelText, container } = render(<MessagesReglages />);
    await waitFor(() => expect(getByText('Mise en page commune')).toBeTruthy());
    fireEvent.change(getByLabelText('Signature : titre'), { target: { value: 'Accompagnement' } });
    expect(container.querySelector('iframe')?.getAttribute('srcdoc')).toContain('Accompagnement');
    expect(container.textContent).toContain('1 modification non enregistrée');
    fireEvent.click(getByText('Enregistrer'));
    await waitFor(() => expect(ecrire).toHaveBeenCalledWith({ ...MISE_EN_PAGE_DEFAUT, signatureTitre: 'Accompagnement' }, 3));
  });

  it('les SMS et mes alertes : le compte des SMS, l’enregistrement de chacun avec sa version', async () => {
    vi.spyOn(ClientsMessages, 'lireMessages').mockResolvedValue({
      messages: [], miseEnPage: { valeurs: MISE_EN_PAGE_DEFAUT, version: 0, modifieLe: null },
      sms: [{ cle: 'seance_rappel', libelle: 'Rappel avant le rendez-vous', quand: 'Au délai réglé.', variables: ['prenom', 'quand'], version: 1, corps: 'Bonjour {{prenom}}', modifieLe: 1 }],
    });
    const ecrireSms = vi.spyOn(ClientsMessages, 'ecrireSms').mockResolvedValue({ cle: 'seance_rappel', version: 2 });
    const reglages = vi.spyOn(ClientsMessages, 'modifierReglages').mockResolvedValue({ reglages: 1 });
    const { getByText, getByLabelText, container } = render(<MessagesReglages />);
    await waitFor(() => expect(getByText('SMS · Rappel avant le rendez-vous')).toBeTruthy());
    expect(container.textContent).toContain('Bonjour Camille');
    expect(container.textContent).toContain('15 caractères, 1 SMS.');
    fireEvent.change(getByLabelText('Texte du SMS'), { target: { value: 'À bientôt {{prenom}}' } });
    expect(container.textContent).toContain('70 caractères par SMS');
    await waitFor(() => expect(getByLabelText('Un questionnaire de santé reçu')).toBeTruthy());
    fireEvent.change(getByLabelText('Un questionnaire de santé reçu'), { target: { value: '2' } });
    expect(container.textContent).toContain('2 modifications non enregistrées');
    fireEvent.click(getByText('Enregistrer'));
    await waitFor(() => expect(ecrireSms).toHaveBeenCalledWith('seance_rappel', 'À bientôt {{prenom}}', 1));
    await waitFor(() => expect(reglages).toHaveBeenCalledWith({ alerte_questionnaire: 2 }));
  });
});
