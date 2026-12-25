/**
 * @vitest-environment jsdom
 *
 * SPEC §16 : déposer l'enregistrement d'une séance. Le son part par tranches,
 * le texte assemblé une fois ; le résumé revient proposé, et rien ne se garde
 * sans le geste de Florent.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, waitFor } from '@testing-library/react';

vi.mock('../lib/enregistrement', () => ({
  TRANCHE_S: 300, DUREE_MAX_S: 7200,
  dureeDuSon: vi.fn(async () => 610),
  trancheEnWav: vi.fn(async (_f: Blob, debut: number) => `son-${debut}`),
}));

import * as Clients from '../services/clientsService';
import { CarteEnregistrement } from '../components/Clients/Enregistrement';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('déposer l’enregistrement d’une séance', () => {
  it('trois tranches pour 10 min 10 s, puis le résumé proposé ; « Garder » le garde', async () => {
    let resumes: Clients.ResumeSeance[] = [];
    vi.spyOn(Clients, 'lireResumesSeance').mockImplementation(async () => ({ resumes }));
    const tranche = vi.spyOn(Clients, 'transcrireTranche').mockImplementation(async (_s, audio) => ({ texte: `texte de ${audio}`, duree: 300 }));
    const resumer = vi.spyOn(Clients, 'resumerEnregistrement').mockImplementation(async () => {
      resumes = [{ id: 'r1', seanceId: 's1', resume: '## La demande\nDormir.', etat: 'propose', dureeS: 610, creeLe: '2026-11-29T10:00:00+01:00' }];
      return { id: 'r1', resume: '## La demande\nDormir.', etat: 'propose' };
    });
    const garder = vi.spyOn(Clients, 'garderResume').mockResolvedValue({ id: 'r1' });

    const { container, getByText } = render(<CarteEnregistrement seanceId="s1" />);
    await waitFor(() => expect(container.textContent).toContain('Déposer un fichier audio'));
    const champ = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(champ, { target: { files: [new File(['x'], 'entretien.m4a', { type: 'audio/mp4' })] } });

    await waitFor(() => expect(container.textContent).toContain('Proposé'));
    expect(tranche.mock.calls.map((c) => c[1])).toEqual(['son-0', 'son-300', 'son-600']);
    expect(resumer).toHaveBeenCalledWith('s1', 'texte de son-0 texte de son-300 texte de son-600', 610);
    expect(container.textContent).toContain('Dormir.');

    fireEvent.click(getByText('Garder'));
    await waitFor(() => expect(garder).toHaveBeenCalledWith('r1', '## La demande\nDormir.'));
  });

  it('une panne se dit, et rien n’est proposé', async () => {
    vi.spyOn(Clients, 'lireResumesSeance').mockResolvedValue({ resumes: [] });
    vi.spyOn(Clients, 'transcrireTranche').mockRejectedValue(new Clients.ErreurClients('Workers AI n’a pas transcrit ce passage : quota', 502));
    const resumer = vi.spyOn(Clients, 'resumerEnregistrement');
    const { container } = render(<CarteEnregistrement seanceId="s1" />);
    await waitFor(() => expect(container.textContent).toContain('Déposer un fichier audio'));
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [new File(['x'], 'a.m4a')] } });
    await waitFor(() => expect(container.textContent).toContain('quota'));
    expect(resumer).not.toHaveBeenCalled();
  });

  it('un entretien : « Garder dans les notes » l’y verse ; gardé, il se dit en une ligne (les deux états)', async () => {
    let resumes: Clients.ResumeSeance[] = [{ id: 'r1', seanceId: 's1', resume: '## La demande\nDormir.', etat: 'propose', dureeS: 610, creeLe: '2026-11-29T10:00:00+01:00' }];
    vi.spyOn(Clients, 'lireResumesSeance').mockImplementation(async () => ({ resumes }));
    vi.spyOn(Clients, 'garderResume').mockImplementation(async () => { resumes = [{ ...resumes[0], etat: 'garde' }]; return { id: 'r1' }; });
    const recus: unknown[] = [];
    const ecouter = (e: Event) => recus.push((e as CustomEvent).detail);
    window.addEventListener('luminose:ajout-notes', ecouter);
    const { container, getByText } = render(<CarteEnregistrement seanceId="s1" dansLesNotes="Entretien" />);
    await waitFor(() => expect(container.textContent).toContain('Dormir.'));
    fireEvent.click(getByText('Garder dans les notes'));
    await waitFor(() => expect(container.textContent).toContain('Repris dans les notes, sous « Entretien »'));
    expect(container.textContent).not.toContain('Dormir.');
    expect(recus).toEqual([{ seanceId: 's1', texte: '## La demande\nDormir.', titre: 'Entretien' }]);
    window.removeEventListener('luminose:ajout-notes', ecouter);
  });
});
