/**
 * Où l'on est (SPEC §14.8) : « Recette », « Local ». Les mots, et la pastille qui les porte.
 *
 * Le bandeau pleine largeur d'avant prenait une rangée à chaque écran (retours du 17/12/2026) :
 * il reste un liseré de 3 px en haut de la fenêtre (`BandeauEnvironnement`), et cette
 * pastille — à côté de « Luminose » dans la barre latérale, à côté du titre de l'écran sur
 * l'iPhone. Le détail (« données fictives… ») passe dans son `title` et dans le texte que lit
 * le lecteur d'écran sur le liseré.
 *
 * Rien en production, ni avant que le nom soit lu : un témoin qui clignote au chargement
 * apprendrait à ne plus le regarder.
 */
import React from 'react';
import { FlaskConical } from 'lucide-react';
import type { NomEnvironnement } from '../../services/apiService';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export const TEXTES_ENVIRONNEMENT: Record<Exclude<NomEnvironnement, 'production'>, { nom: string; detail: string }> = {
  recette: { nom: 'Recette', detail: 'données fictives — rien de ce qui se fait ici n’atteint la production' },
  local: { nom: 'Local', detail: 'poste de développement' },
};

/** Le texte entier, pour un `title` ou un lecteur d'écran ; `null` en production ou avant lecture. */
export const texteEnvironnement = (nom: NomEnvironnement | null | undefined): { nom: string; detail: string; entier: string } | null => {
  if (nom !== 'recette' && nom !== 'local') return null;
  const t = TEXTES_ENVIRONNEMENT[nom];
  return { ...t, entier: `${t.nom} · ${t.detail}` };
};

/**
 * La pastille : la fiole et le nom, en capitales. `icone` : la fiole seule, pour la barre
 * repliée — le nom passe alors dans le `title` et l'`aria-label`.
 */
export const PastilleEnvironnement: React.FC<{ nom: NomEnvironnement | null | undefined; icone?: boolean; className?: string }> =
  ({ nom, icone = false, className }) => {
    const t = texteEnvironnement(nom);
    if (!t) return null;
    return (
      <span
        data-environnement={nom}
        title={t.entier}
        aria-label={icone ? t.entier : undefined}
        role={icone ? 'img' : undefined}
        className={cx(
          'inline-flex shrink-0 items-center rounded-full bg-sens-alerte-fond font-charte text-etiquette font-semibold uppercase text-sens-alerte',
          icone ? 'size-8 justify-center' : 'gap-1 px-2 py-0.5',
          className,
        )}
      >
        <FlaskConical className="size-3.5 shrink-0" aria-hidden />
        {!icone && <span>{t.nom}</span>}
      </span>
    );
  };
