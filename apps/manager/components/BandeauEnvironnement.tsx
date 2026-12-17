/**
 * Le liseré qui dit où l'on est (SPEC §14.8) : « Recette », « Local ».
 *
 * Permanent, sur tous les écrans, contenu ouvert compris : la recette a la même
 * console que la production, et rien d'autre ne les distingue à l'œil. Une
 * écriture faite par erreur dans la mauvaise console, c'est une donnée fictive
 * en production, ou une vraie en recette.
 *
 * Trois pixels, plus une rangée (17/12/2026) : la rangée pleine largeur d'avant
 * prenait la place d'une ligne de contenu sur chaque écran. Le nom se lit dans la
 * pastille (`charte/environnement.tsx`) ; le liseré, lui, ne s'efface jamais —
 * au-dessus de la barre latérale, de l'en-tête et des fenêtres.
 *
 * Rien en production — ni quand le nom n'est pas encore lu.
 * Le sens « alerte » existant, pas une couleur nouvelle (DESIGN.md).
 */
import React from 'react';
import type { NomEnvironnement } from '../services/apiService';
import { texteEnvironnement } from './charte/environnement';

export const BandeauEnvironnement: React.FC<{ nom: NomEnvironnement | null }> = ({ nom }) => {
  const texte = texteEnvironnement(nom);
  if (!texte) return null;
  return (
    <div
      role="status"
      data-environnement={nom}
      title={texte.entier}
      className="relative z-80 h-[3px] shrink-0 bg-sens-alerte"
    >
      <span className="sr-only">{texte.entier}</span>
    </div>
  );
};

export default BandeauEnvironnement;
