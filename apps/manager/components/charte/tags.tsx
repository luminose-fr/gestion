/**
 * Les tags et les champs qui choisissent (lot 06, §1 —
 * docs/refonte/06-volumes-et-saisies.md ; `.tag`, `.multi`, `.menu` de
 * console-reference.css).
 *
 * Le tag est une étiquette de valeur, au sens de Notion — pas une pastille
 * d'état : une seule couleur (`--doux`), la couleur reste aux états.
 *
 * Le champ à tags choisit une valeur déjà utilisée (avec son nombre d'usages,
 * la plus fréquente en haut) ou en crée une (« Créer [saisie] », toujours en
 * dernier). La recherche d'une entité suit le même motif, mais sa source est
 * une table : un professionnel, une fiche. Les deux suivent le motif ARIA
 * combobox + listbox : ↑ ↓ pour l'option active, Entrée pour la choisir,
 * Échap pour fermer, Retour arrière dans le champ vide pour retirer le dernier tag.
 */
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FOCUS } from './index';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Sans accents ni casse : « re » trouve « Rencontre » et « Présentation ». */
export const sansAccents = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export const Tag: React.FC<{ children: React.ReactNode; onRetirer?: () => void; libelleRetirer?: string; title?: string }> =
  ({ children, onRetirer, libelleRetirer, title }) => (
    <span title={title} className="inline-flex h-[22px] items-center gap-1 whitespace-nowrap rounded-[5px] bg-doux px-2 font-charte text-etiquette font-medium leading-[22px] text-texte">
      {children}
      {onRetirer && (
        <button type="button" aria-label={libelleRetirer ?? `Retirer ${typeof children === 'string' ? children : ''}`}
          onClick={(e) => { e.stopPropagation(); onRetirer(); }}
          className={cx('-mr-0.5 pl-0.5 text-courant leading-none text-second hover:text-texte', FOCUS)}>×</button>
      )}
    </span>
  );

/** Dans un tableau : deux tags au plus, puis « +n », qui dit le reste au survol. */
export const TagsCourts: React.FC<{ valeurs: string[]; max?: number }> = ({ valeurs, max = 2 }) => (
  <span className="inline-flex gap-1">
    {valeurs.slice(0, max).map((v) => <Tag key={v}>{v}</Tag>)}
    {valeurs.length > max && <Tag title={valeurs.slice(max).join(', ')}>+{valeurs.length - max}</Tag>}
  </span>
);

const MULTI = 'flex min-h-10 cursor-text flex-wrap items-center gap-1 rounded-controle border px-2 py-[5px] font-charte';
const multiEtat = (ouvert: boolean) => ouvert
  ? 'border-marque bg-surface outline outline-2 -outline-offset-1 outline-marque'
  : 'border-champ-bord bg-champ-fond hover:border-champ';
const MENU = 'absolute inset-x-0 top-[calc(100%+4px)] z-30 flex max-h-[330px] flex-col gap-px overflow-auto rounded-[10px] border border-bord bg-surface p-1.5 shadow-menu';
const OPTION = 'flex min-h-[34px] cursor-pointer items-center gap-2.5 rounded-[6px] px-2.5 py-1';

/** Ferme le menu d'un clic en dehors. */
const useDehors = (ref: React.RefObject<HTMLElement | null>, ouvert: boolean, fermer: () => void) => {
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) fermer(); };
    document.addEventListener('mousedown', dehors);
    return () => document.removeEventListener('mousedown', dehors);
  }, [ouvert, fermer, ref]);
};

export type ValeurComptee = { valeur: string; n: number };

/**
 * Le champ à tags (§1.2). `multiple` : le menu reste ouvert après un choix ;
 * sinon, choisir remplace la valeur et ferme. La création ne demande pas de
 * confirmation.
 */
export const ChampTags: React.FC<{
  id: string; libelle: string; valeurs: string[]; options: ValeurComptee[]; onChange: (v: string[]) => void;
  multiple?: boolean; placeholder?: string; nom?: string;
}> = ({ id, libelle, valeurs, options, onChange, multiple = false, placeholder, nom = 'valeur' }) => {
  const [saisie, setSaisie] = useState('');
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(0);
  const boite = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const liste = useId();
  useDehors(boite, ouvert, () => setOuvert(false));

  const cle = sansAccents(saisie);
  const visibles = useMemo(() => options
    .filter((o) => !valeurs.includes(o.valeur) && (!cle || sansAccents(o.valeur).includes(cle)))
    .sort((a, b) => b.n - a.n), [options, valeurs, cle]);
  const creer = saisie.trim() && !options.some((o) => sansAccents(o.valeur) === cle) && !valeurs.some((v) => sansAccents(v) === cle) ? saisie.trim() : null;
  const lignes: { valeur: string; n?: number; creation?: boolean }[] = [...visibles, ...(creer ? [{ valeur: creer, creation: true }] : [])];

  const choisir = (v: string) => {
    onChange(multiple ? [...valeurs, v] : [v]);
    setSaisie('');
    setActif(0);
    if (!multiple) setOuvert(false);
  };
  const touche = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOuvert(true); setActif((a) => Math.min(a + 1, lignes.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { if (ouvert && lignes[actif]) { e.preventDefault(); choisir(lignes[actif].valeur); } }
    else if (e.key === 'Escape') { if (ouvert) { e.preventDefault(); e.stopPropagation(); setOuvert(false); } }
    else if (e.key === 'Backspace' && saisie === '' && valeurs.length) onChange(valeurs.slice(0, -1));
  };
  const aide = cle ? `${multiple ? 'Valeurs' : 'Origines'} qui contiennent « ${saisie.trim()} »`
    : `${options.length} ${options.length > 1 ? 'valeurs déjà utilisées' : 'valeur déjà utilisée'} · les plus fréquentes en haut`;

  return (
    <div ref={boite} className="relative">
      <div className={cx(MULTI, multiEtat(ouvert))} onClick={() => { champ.current?.focus(); setOuvert(true); }}>
        {valeurs.map((v) => <Tag key={v} onRetirer={() => onChange(valeurs.filter((x) => x !== v))} libelleRetirer={`Retirer ${v}`}>{v}</Tag>)}
        <input {...SANS_SUGGESTION} ref={champ} id={id} type="text" value={saisie} placeholder={valeurs.length && !multiple ? '' : placeholder}
          role="combobox" aria-label={libelle} aria-expanded={ouvert} aria-controls={liste} aria-autocomplete="list"
          aria-activedescendant={ouvert && lignes[actif] ? `${liste}-${actif}` : undefined}
          onFocus={() => setOuvert(true)} onKeyDown={touche}
          onChange={(e) => { setSaisie(e.target.value); setActif(0); setOuvert(true); }}
          className="h-7 min-w-20 flex-[1_0_80px] border-0 bg-transparent px-1 text-courant text-texte outline-none placeholder:text-second" />
      </div>
      {ouvert && (
        <div id={liste} role="listbox" aria-label={libelle} aria-multiselectable={multiple || undefined} className={MENU}>
          <div className="px-2.5 pb-1 pt-1.5 text-etiquette font-medium text-second">{aide}</div>
          {lignes.length === 0 && <div className="px-2.5 py-1.5 text-secondaire text-second">Rien d’autre à proposer.</div>}
          {lignes.map((l, i) => (
            <div key={`${l.creation ? '+' : ''}${l.valeur}`} id={`${liste}-${i}`} role="option" aria-selected={i === actif}
              onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActif(i)} onClick={() => choisir(l.valeur)}
              className={cx(OPTION, i === actif && 'bg-survole', l.creation && 'font-semibold text-marque')}>
              {l.creation && <span>Créer</span>}
              <Tag>{l.valeur}</Tag>
              {l.n !== undefined && <span className="ml-auto text-secondaire tabular-nums text-second">{l.n}</span>}
            </div>
          ))}
          {creer === null && cle === '' && !multiple && <span className="sr-only">Tapez pour créer une {nom}.</span>}
        </div>
      )}
    </div>
  );
};

export type Resultat = { id: string; titre: string; detail?: string; aDroite?: string };

const Loupe: React.FC = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="ml-1 flex-none text-second">
    <path d="M7 12A5 5 0 107 2a5 5 0 000 10zM11 11l3 3" />
  </svg>
);

/**
 * La recherche d'une entité (§1.3) : un professionnel, une fiche. Six
 * résultats au plus, sur deux lignes ; à partir de deux caractères, 150 ms
 * après la dernière frappe. En-tête « 3 sur 214 · … » ; dernière ligne, la
 * création avec la saisie. Choisi, l'élément s'affiche en tag avec « × ».
 */
export const ChercheEntite: React.FC<{
  id: string; libelle: string; valeur: { id: string; libelle: string } | null; onChange: (v: { id: string; libelle: string } | null) => void;
  chercher: (q: string) => Promise<{ resultats: Resultat[]; total: number }>;
  placeholder: string; entete: (n: number, total: number) => string;
  /** « Nouveau professionnel « saisie » » : ouvre sa fenêtre, le nom déjà rempli. */
  creer?: { libelle: (saisie: string) => string; onCreer: (saisie: string) => void };
}> = ({ id, libelle, valeur, onChange, chercher, placeholder, entete, creer }) => {
  const [saisie, setSaisie] = useState('');
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(0);
  const [trouve, setTrouve] = useState<{ resultats: Resultat[]; total: number; trouves: number } | null>(null);
  const boite = useRef<HTMLDivElement>(null);
  const champ = useRef<HTMLInputElement>(null);
  const liste = useId();
  useDehors(boite, ouvert, () => setOuvert(false));

  // La dernière fonction de recherche : sa source (la liste des professionnels) peut arriver après la frappe.
  const chercherRef = useRef(chercher);
  chercherRef.current = chercher;
  useEffect(() => {
    const q = saisie.trim();
    if (q.length < 2) { setTrouve(null); return; }
    let vivant = true;
    const minuterie = setTimeout(() => {
      chercherRef.current(q).then((r) => { if (vivant) { setTrouve({ resultats: r.resultats.slice(0, 6), total: r.total, trouves: r.resultats.length }); setActif(0); } }).catch(() => { if (vivant) setTrouve({ resultats: [], total: 0, trouves: 0 }); });
    }, 150);
    return () => { vivant = false; clearTimeout(minuterie); };
  }, [saisie]);

  const resultats = trouve?.resultats ?? [];
  const nbLignes = resultats.length + (creer && saisie.trim() ? 1 : 0);
  const choisir = (i: number) => {
    if (i < resultats.length) { onChange({ id: resultats[i].id, libelle: resultats[i].titre }); setSaisie(''); setOuvert(false); }
    else if (creer) { creer.onCreer(saisie.trim()); setOuvert(false); }
  };
  const touche = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOuvert(true); setActif((a) => Math.min(a + 1, nbLignes - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActif((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { if (ouvert && nbLignes) { e.preventDefault(); choisir(actif); } }
    else if (e.key === 'Escape') { if (ouvert) { e.preventDefault(); e.stopPropagation(); setOuvert(false); } }
    else if (e.key === 'Backspace' && saisie === '' && valeur) onChange(null);
  };
  const montre = ouvert && saisie.trim().length >= 2;

  return (
    <div ref={boite} className="relative">
      <div className={cx(MULTI, multiEtat(montre))} onClick={() => champ.current?.focus()}>
        <Loupe />
        {valeur && <Tag onRetirer={() => onChange(null)} libelleRetirer={`Retirer ${valeur.libelle}`}>{valeur.libelle}</Tag>}
        <input {...SANS_SUGGESTION} ref={champ} id={id} type="text" value={saisie} placeholder={valeur ? '' : placeholder}
          role="combobox" aria-label={libelle} aria-expanded={montre} aria-controls={liste} aria-autocomplete="list"
          aria-activedescendant={montre && nbLignes ? `${liste}-${actif}` : undefined}
          onFocus={() => setOuvert(true)} onKeyDown={touche}
          onChange={(e) => { setSaisie(e.target.value); setOuvert(true); }}
          className="h-7 min-w-20 flex-[1_0_80px] border-0 bg-transparent px-1 text-courant text-texte outline-none placeholder:text-second" />
      </div>
      {montre && (
        <div id={liste} role="listbox" aria-label={libelle} className={MENU}>
          <div className="px-2.5 pb-1 pt-1.5 text-etiquette font-medium text-second">{trouve ? entete(trouve.trouves, trouve.total) : 'Recherche…'}</div>
          {resultats.map((r, i) => (
            <div key={r.id} id={`${liste}-${i}`} role="option" aria-selected={i === actif}
              onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActif(i)} onClick={() => choisir(i)}
              className={cx(OPTION, 'items-start py-[7px]', i === actif && 'bg-survole')}>
              <span className="flex min-w-0 flex-1 flex-col"><span className="font-semibold">{r.titre}</span>{r.detail && <span className="text-secondaire text-second">{r.detail}</span>}</span>
              {r.aDroite && <span className="text-secondaire tabular-nums text-second">{r.aDroite}</span>}
            </div>
          ))}
          {creer && saisie.trim() && (
            <div className="-mx-1.5 mt-1 border-t border-bord px-1.5 pt-1">
              <div id={`${liste}-${resultats.length}`} role="option" aria-selected={actif === resultats.length}
                onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActif(resultats.length)} onClick={() => choisir(resultats.length)}
                className={cx(OPTION, 'font-semibold text-marque', actif === resultats.length && 'bg-survole')}>
                {creer.libelle(saisie.trim())}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
