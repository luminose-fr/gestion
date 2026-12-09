/**
 * Le champ de saisie, et son étiquette.
 *
 * `py-2` et non `py-2.5` — qui était pourtant la valeur la plus répandue :
 * 2.5 n'existe dans les échelles que pour le petit bouton. À paddings égaux, le
 * champ et le bouton normal font tous deux 38 px, bordure comprise : un champ
 * et son bouton posés côte à côte s'alignent.
 */
import React from 'react';
import { Etiquette } from './Etiquette';
import { suggestions } from '../../lib/sansSuggestion';

/**
 * Les classes du contrôle, exportées pour les cas que le composant ne couvre
 * pas — un `<select>` garde son balisage et ses `<option>`, il prend juste
 * les mêmes classes.
 */
export const CLASSES_CHAMP =
  'w-full px-3 py-2 rounded-lg text-sm ' +
  'bg-champ-fond hover:border-champ focus:bg-surface ' +
  'border border-champ-bord ' +
  'text-texte ' +
  'placeholder:text-second ' +
  'outline-hidden focus:border-marque ' +
  'transition-colors disabled:opacity-40';

interface ChampCommun {
  /**
   * `grand` : 44 px, le champ des listes et du composeur (SPEC §13). Sans effet
   * sur une zone multiligne, dont la hauteur suit ses lignes.
   */
  taille?: 'normal' | 'grand';
  label?: React.ReactNode;
  /** Une aide sous le champ. `text-xs` : c'est du texte d'accompagnement. */
  aide?: React.ReactNode;
  /** L'enveloppe. `className`, lui, va au contrôle. */
  classNameEnveloppe?: string;
}

export type ChampProps =
  | (ChampCommun & { multiligne?: false } & React.InputHTMLAttributes<HTMLInputElement>)
  | (ChampCommun & { multiligne: true } & React.TextareaHTMLAttributes<HTMLTextAreaElement>);

/**
 * La référence traverse jusqu'au contrôle : plusieurs écrans donnent le focus
 * à leur champ à l'ouverture (l'ajout rapide d'idée, par exemple). Sans
 * `forwardRef`, la migration perdrait ce focus sans rien signaler.
 */
export const Champ = React.forwardRef<HTMLInputElement | HTMLTextAreaElement, ChampProps>(
  (props, ref) => {
    /*
      L'union discriminée ne survit pas à la déstructuration du reste des
      props : TypeScript ne sait plus s'il répartit vers <input> ou <textarea>.
      D'où une seule assertion, ici, plutôt qu'une chez chaque appelant.
    */
    const {
      label,
      aide,
      classNameEnveloppe = '',
      className = '',
      multiligne,
      id,
      taille = 'normal',
      autoComplete,
      ...attrs
    } = props as ChampCommun & {
      className?: string;
      multiligne?: boolean;
      id?: string;
      autoComplete?: string;
    } & Record<string, unknown>;

    const classes = [CLASSES_CHAMP, taille === 'grand' && !multiligne ? 'h-11' : '', className].filter(Boolean).join(' ');

    // Aucune suggestion du navigateur sans `autoComplete` explicite : voir lib/sansSuggestion.ts.
    const controle = multiligne ? (
      <textarea
        {...suggestions(autoComplete)}
        ref={ref as React.Ref<HTMLTextAreaElement>}
        id={id}
        className={classes}
        {...(attrs as React.TextareaHTMLAttributes<HTMLTextAreaElement>)}
      />
    ) : (
      <input
        {...suggestions(autoComplete)}
        ref={ref as React.Ref<HTMLInputElement>}
        id={id}
        className={classes}
        {...(attrs as React.InputHTMLAttributes<HTMLInputElement>)}
      />
    );

    if (!label && !aide) return controle;

    return (
      <div className={classNameEnveloppe || undefined}>
        {label && (
          <Etiquette as="label" htmlFor={id} className="mb-1">
            {label}
          </Etiquette>
        )}
        {controle}
        {aide && (
          <p className="mt-1 text-xs text-second">{aide}</p>
        )}
      </div>
    );
  },
);
Champ.displayName = 'Champ';

export default Champ;
