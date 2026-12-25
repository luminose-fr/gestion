/**
 * Le menu « ⋯ » d'une page de détail (25/12/2026) : tout ce qu'on peut y faire, rangé par
 * groupes, à portée depuis le haut de l'écran.
 *
 * Il double ce que les blocs de la page proposent chacun à leur place ; il ne porte jamais seul
 * une action courante. Les groupes vont du plus attendu au plus lourd, un filet entre eux, et ce
 * qui ne se défait pas est en rouge, en dernier. Une action qui n'a pas de sens à ce moment-là
 * n'y est pas : l'appelant ne la passe pas.
 *
 * Échap, un clic dehors ou un choix le ferment ; flèches, Début et Fin au clavier.
 */
import React, { useEffect, useRef, useState } from 'react';
import { useMenuNavigation } from '../hooks/useMenuNavigation';
import { FOCUS } from './index';

export type EntreeActions = {
  id: string; libelle: string; ton?: 'erreur';
  /** Une adresse (`tel:`, `sms:`, `mailto:`, `#…`) ou un geste. */
  href?: string; onChoisir?: () => void;
};

export const MenuActions: React.FC<{
  /** Ce que lit un lecteur d'écran : « Autres actions sur la séance ». */
  libelle: string;
  /** Les groupes vides ne laissent pas de filet. */
  groupes: EntreeActions[][];
  className?: string;
}> = ({ libelle, groupes, className = '' }) => {
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const fermer = () => setOuvert(false);
  useMenuNavigation(ouvert, ref, fermer);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOuvert(false); };
    document.addEventListener('pointerdown', dehors);
    return () => document.removeEventListener('pointerdown', dehors);
  }, [ouvert]);

  const pleins = groupes.filter((g) => g.length > 0);
  if (pleins.length === 0) return null;
  const classes = (ton?: 'erreur') => `flex min-h-11 w-full items-center rounded-controle px-3 text-left font-charte text-courant hover:bg-survole ${ton === 'erreur' ? 'text-sens-erreur' : 'text-texte'} ${FOCUS}`;
  return (
    <div ref={ref} className={`relative ${className}`}>
      <button type="button" aria-haspopup="menu" aria-expanded={ouvert} aria-label={libelle} onClick={() => setOuvert((o) => !o)}
        className={`flex size-11 items-center justify-center rounded-controle bg-doux text-marque hover:bg-doux-survol md:size-10 ${FOCUS}`}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="currentColor"><circle cx="3.5" cy="9" r="1.6" /><circle cx="9" cy="9" r="1.6" /><circle cx="14.5" cy="9" r="1.6" /></svg>
      </button>
      {ouvert && (
        <div role="menu" aria-label={libelle} className="ui-popover absolute right-0 z-30 mt-1 w-64 rounded-carte border border-bord bg-surface p-1 shadow-fenetre">
          {pleins.map((g, i) => (
            <div key={g[0].id} role="group" className={i > 0 ? 'mt-1 border-t border-bord pt-1' : undefined}>
              {g.map((e) => (e.href
                ? <a key={e.id} role="menuitem" href={e.href} onClick={fermer} className={classes(e.ton)}>{e.libelle}</a>
                : <button key={e.id} type="button" role="menuitem" onClick={() => { fermer(); e.onChoisir?.(); }} className={classes(e.ton)}>{e.libelle}</button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
