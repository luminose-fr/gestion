/**
 * @vitest-environment jsdom
 *
 * Dans l'app Mac (SPEC §17.5), un écran ouvert se relit quand le serveur dit
 * que sa donnée a bougé — sauf si une saisie attend.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor, cleanup, act } from '@testing-library/react';
import React from 'react';
import { useLecture } from '../components/Clients/commun';
import { useGardeQuitter } from '../lib/garde';
import { EVENEMENT_CHANGEMENT } from '../lib/changements';

afterEach(cleanup);

const Ecran: React.FC<{ lire: () => Promise<number>; modifie?: boolean }> = ({ lire, modifie = false }) => {
  useGardeQuitter(modifie);
  const lecture = useLecture(lire, []);
  return <p>{lecture.phase === 'prete' ? `lu ${lecture.donnees}` : lecture.phase}</p>;
};

const annoncer = () => act(() => { window.dispatchEvent(new CustomEvent(EVENEMENT_CHANGEMENT, { detail: { familles: ['seances'] } })); });

describe('un écran ouvert et les changements', () => {
  it('se relit quand le serveur annonce un changement', async () => {
    let n = 0;
    const lire = vi.fn(async () => ++n);
    const vue = render(<Ecran lire={lire} />);
    await waitFor(() => expect(vue.getByText('lu 1')).toBeTruthy());
    annoncer();
    await waitFor(() => expect(vue.getByText('lu 2')).toBeTruthy());
  });

  it('ne se relit pas pendant une saisie', async () => {
    const lire = vi.fn(async () => 1);
    const vue = render(<Ecran lire={lire} modifie />);
    await waitFor(() => expect(vue.getByText('lu 1')).toBeTruthy());
    annoncer();
    await new Promise((r) => setTimeout(r, 20));
    expect(lire).toHaveBeenCalledTimes(1);
  });
});
