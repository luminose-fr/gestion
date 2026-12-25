/**
 * Les blocs de la séance et de la fiche (25/12/2026) : les mêmes sur l'ordinateur et sur l'iPhone.
 *
 * Un bloc a un titre et, sur la même ligne, son action en texte : « Lire », « Modifier »,
 * « Compléter ». Sur l'iPhone, deux blocs courts se posent côte à côte (`moitie`) : leur action
 * passe alors au pied, la ligne du titre n'a pas la place des deux.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { Carte, TitreCarte, ZoneTexte } from '../charte';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Sous `lg`, l'écran est une grille de deux colonnes : un bloc en prend deux, ou une s'il est court. */
export const Bloc: React.FC<{
  titre: React.ReactNode;
  /** Le nom du bloc pour un lecteur d'écran, quand le titre n'est pas un simple texte. */
  nom?: string;
  action?: React.ReactNode;
  /** Un état, à côté du titre. */
  pastille?: React.ReactNode;
  moitie?: boolean;
  /** Le contenu porte ses propres marges (une liste de lignes). */
  brut?: boolean;
  id?: string;
  className?: string;
  children?: React.ReactNode;
}> = ({ titre, nom, action, pastille, moitie, brut, id, className, children }) => (
  <Carte as="section" id={id} aria-label={nom ?? (typeof titre === 'string' ? titre : undefined)}
    className={cx('flex min-w-0 flex-col', moitie ? 'max-lg:col-span-1' : 'max-lg:col-span-2', className)}>
    <div className={cx('flex items-center gap-2 pt-3', moitie ? 'px-3 lg:px-4' : 'px-4', brut ? 'pb-3' : 'pb-1.5')}>
      <TitreCarte className="min-w-0">{titre}</TitreCarte>
      {pastille}
      {action && <div className={cx('ml-auto flex-none', moitie && 'max-lg:hidden')}>{action}</div>}
    </div>
    {brut ? children : (
      <div className={cx('flex flex-1 flex-col gap-1.5 pb-3', moitie ? 'px-3 lg:px-4' : 'px-4')}>
        {children}
        {moitie && action && <div className="mt-auto pt-3 lg:hidden">{action}</div>}
      </div>
    )}
  </Carte>
);

/** Une zone de texte courte qui grandit avec ce qu'on y écrit : rien n'y défile, rien n'y est caché. */
export const ZoneQuiGrandit: React.FC<React.ComponentProps<typeof ZoneTexte>> = ({ className, ...reste }) => {
  const zone = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const z = zone.current;
    if (!z) return;
    z.style.height = 'auto';
    // `scrollHeight` ne compte pas les deux bordures ; il vaut 0 quand la page ne se dessine pas (tests).
    if (z.scrollHeight > 0) z.style.height = `${z.scrollHeight + 2}px`;
  }, [reste.value]);
  return <ZoneTexte ref={zone} rows={2} {...reste} className={cx('min-w-0 [&_textarea]:min-h-0 [&_textarea]:resize-none [&_textarea]:overflow-hidden', className)} />;
};

/** « de Claire », « d’Émilie » : l'élision suit la première lettre. */
export const deQui = (prenom: string | null | undefined) =>
  !prenom ? '' : /^[aeiouàâäéèêëîïôöùûüœh]/i.test(prenom) ? ` d’${prenom}` : ` de ${prenom}`;
