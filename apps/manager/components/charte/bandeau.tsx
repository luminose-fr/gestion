/**
 * Le haut d'un écran (17/12/2026, option A — remplace le bandeau unique du 28/11, §1.4).
 *
 * Le bandeau du 28/11 mettait le fil, le titre, les onglets et les actions dans une seule
 * bande de 64 px : le titre y était tronqué dès qu'un écran avait des onglets. Les
 * composants sont séparés :
 *   - la barre fine de la coque (48 px) porte le fil d'Ariane — « Stages › Nom du stage »,
 *     « ‹ Stages » sur l'iPhone, le nom de la section au premier niveau — et les outils ;
 *   - `<Bandeau>` se pose dans le contenu, en tête de la zone de travail et à sa largeur :
 *     le titre en entier (sur plusieurs lignes s'il le faut), la ligne d'infos dessous,
 *     les actions à droite ; puis les onglets sur leur rangée, soulignés, sur une bordure
 *     basse. Sur l'iPhone, l'action principale passe en pleine largeur sous les onglets, sauf
 *     `compact` : la séance et la fiche, où elle reste à côté du titre (25/12/2026).
 *
 * Le fil passe par un portail dans la barre fine ; le reste s'écrit en place. Sans
 * `titre`, l'écran prend celui que la coque donne pour sa section (`titreParDefaut`).
 */
import React, { createContext, useContext, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { amenerDansLaRangee, FOCUS, TitreEcran } from './index';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export type SlotsBandeau = {
  /** Le fil d'Ariane de la barre fine ; sans lui, la coque y écrit le nom de la section. */
  fil: HTMLElement | null;
  /** Le titre de l'écran quand il n'en donne pas : celui de sa section. */
  titreParDefaut?: string;
};
/** `null` : aucune coque (un écran monté seul, en test) — le fil s'écrit alors en place. */
export const SlotsBandeauContext = createContext<SlotsBandeau | null>(null);

/** Le texte d'un titre, pour le fil : un nœud React n'en a pas. */
const texte = (n: React.ReactNode): string | undefined =>
  typeof n === 'string' || typeof n === 'number' ? String(n) : undefined;

/**
 * Le fil d'une page de détail. Mac : le parent en lien, puis la page courante. iPhone :
 * « ‹ Parent » seul — la place manque, et le titre est juste dessous.
 */
export const FilAriane: React.FC<{ parent: { libelle: string; href: string }; page?: string }> = ({ parent, page }) => (
  <nav aria-label="Fil d’Ariane" data-fil-ariane className="flex min-w-0 items-center gap-1.5 font-charte text-secondaire">
    <a href={parent.href} className={cx('flex-none rounded-controle font-semibold text-marque hover:underline', FOCUS)}>
      <span aria-hidden="true" className="md:hidden">‹ </span>{parent.libelle}
    </a>
    {page && <>
      <span aria-hidden="true" className="hidden text-second md:inline">›</span>
      <span aria-current="page" className="hidden min-w-0 truncate text-second md:inline">{page}</span>
    </>}
  </nav>
);

export const Bandeau: React.FC<{
  /** Le parent d'une page de détail : « Stages ». */
  fil?: { libelle: string; href: string };
  /** Le titre de l'écran ; absent, celui de sa section. */
  titre?: React.ReactNode;
  /** Le nom de la page dans le fil, quand le titre n'est pas un simple texte. */
  nomDansLeFil?: string;
  /** La ligne d'infos sous le titre : « 14 mars · Lyon · 180 € par personne ». */
  sousTitre?: React.ReactNode;
  /** Les vues de l'écran : `<OngletsBarre>`. */
  onglets?: React.ReactNode;
  /** L'action principale, et ses voisines, à droite (sous les onglets, sur l'iPhone). */
  actions?: React.ReactNode;
  /**
   * Sur l'iPhone, les actions restent à droite du titre au lieu de passer en pleine largeur
   * dessous (25/12/2026) : un bouton court et le menu « ⋯ », pour une page qu'on lit d'abord.
   */
  compact?: boolean;
}> = ({ fil, titre, nomDansLeFil, sousTitre, onglets, actions, compact }) => {
  const slots = useContext(SlotsBandeauContext);
  const leTitre = titre ?? slots?.titreParDefaut;
  const leFil = fil ? <FilAriane parent={fil} page={nomDansLeFil ?? texte(titre)} /> : null;
  if (compact) {
    return (
      <>
        {leFil && (slots ? slots.fil && createPortal(leFil, slots.fil) : leFil)}
        {/* Sous `lg`, la ligne d'infos passe sous les actions, à toute la largeur ; au-dessus, elle
            reste dans la colonne du titre. */}
        <div data-bandeau className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 lg:gap-x-6">
          <TitreEcran className="self-center">{leTitre}</TitreEcran>
          {actions && <div className="flex items-start gap-2 lg:row-span-2">{actions}</div>}
          {sousTitre && <div className="col-span-2 min-w-0 font-charte lg:col-span-1">{sousTitre}</div>}
        </div>
      </>
    );
  }
  return (
    <>
      {leFil && (slots ? slots.fil && createPortal(leFil, slots.fil) : leFil)}
      {/* Une grille : sur l'iPhone, l'ordre du code — titre, onglets, actions ; sur le Mac, les
          actions remontent à droite du titre et les onglets passent dessous, sur deux colonnes. */}
      <div data-bandeau className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-[minmax(0,1fr)_auto]">
        {(leTitre || sousTitre) && (
          <div className="min-w-0 md:col-start-1 md:row-start-1">
            {leTitre && <TitreEcran>{leTitre}</TitreEcran>}
            {sousTitre && <div className="mt-1 font-charte text-secondaire text-second">{sousTitre}</div>}
          </div>
        )}
        {onglets && (
          <div className="-mx-4 overflow-x-auto border-b border-bord px-4 md:col-span-2 md:row-start-2 md:mx-0 md:px-0">{onglets}</div>
        )}
        {actions && (
          <div className="flex flex-col gap-2 *:w-full md:col-start-2 md:row-start-1 md:flex-row md:flex-wrap md:items-start md:justify-end md:*:w-auto">
            {actions}
          </div>
        )}
      </div>
    </>
  );
};

export type OngletBarre<T extends string> = { id: T; libelle: string; compte?: number };

/**
 * Les onglets d'un écran, sur leur rangée sous le titre : l'actif souligné de 2 px
 * sur la bordure basse. Flèches gauche et droite au clavier.
 */
export function OngletsBarre<T extends string>({ onglets, actif, onChange, libelle }: {
  onglets: OngletBarre<T>[]; actif: T; onChange: (id: T) => void; libelle: string;
}) {
  const aller = (i: number, e: React.KeyboardEvent<HTMLElement>) => {
    const n = (i + onglets.length) % onglets.length;
    onChange(onglets[n].id);
    const voisins = (e.currentTarget.parentElement?.querySelectorAll('[role="tab"]') ?? []) as NodeListOf<HTMLElement>;
    voisins[n]?.focus();
  };
  // Sur l'iPhone, la rangée défile : l'onglet actif est amené à la vue — « Recette » s'ouvrait
  // coupé au bord de l'écran. Seule la rangée bouge : `scrollIntoView` aurait aussi pu faire
  // défiler le contenu de l'écran à la verticale (relecture de GPT-6.3 Astra, 19/12/2026).
  const actifRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { amenerDansLaRangee(actifRef.current); }, [actif]);
  return (
    <div role="tablist" aria-label={libelle} className="flex flex-none items-stretch gap-1">
      {onglets.map((o, i) => {
        const choisi = o.id === actif;
        return (
          <button key={o.id} ref={choisi ? actifRef : undefined} type="button" role="tab" aria-selected={choisi} tabIndex={choisi ? 0 : -1}
            onClick={() => onChange(o.id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') { e.preventDefault(); aller(i + 1, e); }
              if (e.key === 'ArrowLeft') { e.preventDefault(); aller(i - 1, e); }
            }}
            className={cx(
              '-mb-px flex h-11 items-center gap-1.5 whitespace-nowrap border-b-2 px-3 font-charte text-courant',
              choisi ? 'border-marque font-semibold text-texte' : 'border-transparent text-second hover:text-texte',
              'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marque',
            )}>
            {o.libelle}
            {o.compte !== undefined && <span className="text-secondaire font-normal text-second tabular-nums">{o.compte}</span>}
          </button>
        );
      })}
    </div>
  );
}
