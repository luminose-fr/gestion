/**
 * @vitest-environment jsdom
 *
 * Lot 06, §1 et §3 : le champ à tags (choisir ou créer, sans accents ni casse,
 * au clavier) et le filtre « n'a pas reçu » des professionnels.
 */
import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { ChampTags } from '../components/charte/tags';
import * as Clients from '../services/clientsService';
import { ProfessionnelsView } from '../components/Clients/ProfessionnelsView';
import { PROFESSIONNEL } from './helpers/clients';

afterEach(() => { cleanup(); vi.restoreAllMocks(); window.location.hash = ''; });

const OPTIONS = [{ valeur: 'Présentation 2025', n: 41 }, { valeur: 'Rencontre maison de santé', n: 9 }, { valeur: 'Stage de mars', n: 3 }];

const Essai: React.FC<{ multiple?: boolean; depart?: string[] }> = ({ multiple, depart = [] }) => {
  const [v, setV] = useState<string[]>(depart);
  return <><ChampTags id="t" libelle="Courriers" valeurs={v} options={OPTIONS} onChange={setV} multiple={multiple} /><output>{v.join('|')}</output></>;
};

describe('le champ à tags', () => {
  it('« re » trouve « Rencontre » et « Présentation », sans accents ni casse ; le plus fréquent d’abord', () => {
    const { getByRole, getAllByRole } = render(<Essai multiple />);
    fireEvent.change(getByRole('combobox'), { target: { value: 're' } });
    expect(getAllByRole('option').map((o) => o.textContent)).toEqual(['Présentation 202541', 'Rencontre maison de santé9', 'Créerre']);
  });

  it('Entrée choisit l’option active ; plusieurs valeurs : le menu reste ouvert ; Retour arrière retire la dernière', () => {
    const { getByRole, container } = render(<Essai multiple />);
    const champ = getByRole('combobox');
    fireEvent.focus(champ);
    fireEvent.keyDown(champ, { key: 'ArrowDown' });
    fireEvent.keyDown(champ, { key: 'Enter' });
    expect(container.querySelector('output')?.textContent).toBe('Rencontre maison de santé');
    expect(getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(champ, { key: 'Backspace' });
    expect(container.querySelector('output')?.textContent).toBe('');
  });

  it('une valeur inconnue se crée sans confirmation ; une seule valeur : le choix remplace et ferme', () => {
    const { getByRole, getByText, queryByRole, container } = render(<Essai depart={['Stage de mars']} />);
    const champ = getByRole('combobox');
    fireEvent.change(champ, { target: { value: 'salon' } });
    fireEvent.click(getByText('Créer'));
    expect(container.querySelector('output')?.textContent).toBe('salon');
    expect(queryByRole('listbox')).toBeNull();
  });
});

describe('les professionnels', () => {
  it('« n’a pas reçu » un courrier : celui qui l’a reçu disparaît (recette §7)', async () => {
    const autre = { ...PROFESSIONNEL, id: 'pro-2', nom: 'Cabinet sans courrier', courriers: [] };
    vi.spyOn(Clients, 'listeProfessionnels').mockResolvedValue({ professionnels: [PROFESSIONNEL, autre] });
    const { getByText, container } = render(<ProfessionnelsView />);
    await waitFor(() => expect(container.textContent).toContain('Cabinet sans courrier'));
    fireEvent.click(getByText('Courriers ▾'));
    fireEvent.click(getByText('N’a pas reçu « Mai 2025 »'));
    expect(container.textContent).not.toContain('Cabinet d’essai');
    expect(container.textContent).toContain('Cabinet sans courrier');
    expect(window.location.hash).toBe('#professionnels?pasRecu=Mai+2025');
  });
});
