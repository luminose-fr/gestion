/**
 * L'éditeur d'un texte de message (lot 07, §4) : les champs s'y affichent comme
 * des tags — « Prénom », « Jour et heure » —, pas en `{{prenom}}`, et se
 * suppriment d'un seul coup. Le texte rangé, lui, garde `{{prenom}}` : c'est ce
 * que composent l'envoi et l'aperçu (`@luminose/pratique`).
 *
 * Un `contenteditable` non contrôlé : React ne réécrit le contenu que lorsque
 * la valeur change d'ailleurs (un autre texte choisi, « Annuler », une version
 * reprise). Pendant la frappe, le DOM fait foi et se relit à chaque saisie —
 * réécrire le contenu à chaque touche ferait sauter le curseur.
 */
import React, { useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { FOCUS } from '../charte';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export type EditeurATagsPoignee = { inserer: (champ: string) => void };

const CLASSE_TAG = 'mx-px inline-block whitespace-nowrap rounded-[5px] bg-doux px-1.5 align-baseline font-charte text-etiquette font-semibold leading-[20px] text-marque';

/** Le texte rangé → le contenu de l'éditeur. */
const peindre = (racine: HTMLElement, valeur: string, libelles: Record<string, string>) => {
  racine.replaceChildren();
  for (const morceau of valeur.split(/(\{\{\w+\}\})/)) {
    if (!morceau) continue;
    const champ = /^\{\{(\w+)\}\}$/.exec(morceau)?.[1];
    if (!champ) { racine.append(document.createTextNode(morceau)); continue; }
    racine.append(creerTag(champ, libelles));
  }
};

const creerTag = (champ: string, libelles: Record<string, string>) => {
  const tag = document.createElement('span');
  tag.contentEditable = 'false';
  tag.dataset.champ = champ;
  tag.className = CLASSE_TAG;
  // Un champ inconnu reste lisible tel qu'il est écrit : il signale une faute de frappe.
  tag.textContent = libelles[champ] ?? `{{${champ}}}`;
  return tag;
};

/** Le contenu de l'éditeur → le texte rangé. Les retours à la ligne des navigateurs (div, br) deviennent des `\n`. */
const lire = (racine: Node): string => {
  let texte = '';
  racine.childNodes.forEach((n, i) => {
    if (n.nodeType === Node.TEXT_NODE) { texte += n.textContent ?? ''; return; }
    if (!(n instanceof HTMLElement)) return;
    if (n.dataset.champ) { texte += `{{${n.dataset.champ}}}`; return; }
    // Le dernier <br> d'un éditable n'est que la place du curseur en fin de texte.
    if (n.tagName === 'BR') { if (n !== racine.lastChild) texte += '\n'; return; }
    if (n.tagName === 'DIV' || n.tagName === 'P') { texte += `${i > 0 ? '\n' : ''}${lire(n)}`; return; }
    texte += lire(n);
  });
  return texte;
};

/** La sélection, si elle est dans l'éditeur. */
const selectionDans = (racine: HTMLElement): Range | null => {
  const sel = window.getSelection();
  const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  return range && racine.contains(range.commonAncestorContainer) ? range : null;
};

/**
 * Pose un nœud au curseur — celui du moment, sinon le dernier connu dans
 * l'éditeur, sinon la fin — et place le curseur juste après. Le dernier connu
 * compte : un clic sur « Insérer » ne doit pas jeter le tag au début du texte.
 */
const poserAuCurseur = (racine: HTMLElement, noeud: Node, memoire?: Range | null) => {
  let range = selectionDans(racine) ?? (memoire && racine.contains(memoire.commonAncestorContainer) ? memoire : null);
  if (!range) {
    range = document.createRange();
    range.selectNodeContents(racine);
    range.collapse(false);
  }
  range.deleteContents();
  range.insertNode(noeud);
  range.setStartAfter(noeud);
  range.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  return range;
};

export const EditeurATags = React.forwardRef<EditeurATagsPoignee, {
  id: string; valeur: string; onChange: (v: string) => void; libelles: Record<string, string>;
  /** Une ligne (l'objet d'un e-mail) : Entrée n'y fait rien. */
  uneLigne?: boolean; labelledBy: string; className?: string; modifie?: boolean;
}>(({ id, valeur, onChange, libelles, uneLigne, labelledBy, className, modifie }, poignee) => {
  const ref = useRef<HTMLDivElement>(null);
  const derniere = useRef<string | null>(null);
  const memoire = useRef<Range | null>(null);
  const retenir = () => { if (ref.current) memoire.current = selectionDans(ref.current)?.cloneRange() ?? memoire.current; };

  useLayoutEffect(() => {
    if (!ref.current || valeur === derniere.current) return;
    peindre(ref.current, valeur, libelles);
    derniere.current = valeur;
    // Le contenu est neuf : l'ancien curseur ne désigne plus rien.
    memoire.current = null;
  }, [valeur, libelles]);

  const relire = () => {
    if (!ref.current) return;
    const v = lire(ref.current);
    derniere.current = v;
    onChange(v);
  };

  useImperativeHandle(poignee, () => ({
    inserer: (champ: string) => {
      if (!ref.current) return;
      memoire.current = poserAuCurseur(ref.current, creerTag(champ, libelles), memoire.current).cloneRange();
      ref.current.focus();
      relire();
    },
  }));

  return (
    <div
      ref={ref}
      id={id}
      role="textbox"
      aria-multiline={!uneLigne}
      aria-labelledby={labelledBy}
      contentEditable
      suppressContentEditableWarning
      onInput={() => { relire(); retenir(); }}
      onKeyUp={retenir}
      onMouseUp={retenir}
      onBlur={retenir}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (uneLigne || !ref.current) return;
        // Le navigateur sait placer le curseur après un retour à la ligne, y compris en fin
        // de texte ; poser nous-mêmes un « \n » laisserait la frappe suivante avant lui.
        if (!document.execCommand?.('insertText', false, '\n')) {
          memoire.current = poserAuCurseur(ref.current, document.createTextNode('\n')).cloneRange();
          relire();
        }
      }}
      onPaste={(e) => {
        // Du texte seul : une page copiée apporterait ses balises et ses styles.
        e.preventDefault();
        if (!ref.current) return;
        const t = e.clipboardData.getData('text/plain');
        memoire.current = poserAuCurseur(ref.current, document.createTextNode(uneLigne ? t.replace(/\s*\n\s*/g, ' ') : t)).cloneRange();
        relire();
      }}
      className={cx(
        'w-full cursor-text whitespace-pre-wrap break-words rounded-controle border bg-champ-fond px-3 font-charte text-courant text-texte',
        uneLigne ? 'min-h-10 py-2' : 'min-h-64 py-3 leading-[1.65]',
        modifie ? '!border-marque ring-1 ring-marque' : 'border-champ-bord hover:border-champ',
        FOCUS, className,
      )}
    />
  );
});
EditeurATags.displayName = 'EditeurATags';
