/**
 * Réglages › Flux (15/12/2026 ; passation docs/refonte/09-vue-flux.md, section 0 ;
 * maquettes Flux*, TelFlux*) : ce qui se passe seul, dans l'ordre.
 *
 * **Par parcours** (Florent, 26/12/2026) : le tableau de tous les types de rendez-vous, de
 * stage et de vente, puis le diagramme « si… alors » de chacun (ParcoursFlux.tsx). Un envoi du
 * diagramme ouvre le détail de son module. « Ce qui vaut pour tout » garde une ligne par
 * déclencheur et ses modules. Rien n'est écrit ici : les étapes viennent de `@luminose/pratique`
 * (`tousLesParcours`, `FLUX`), que des tests confrontent à ce qui s'exécute. L'écran règle les
 * textes, les délais, les canaux des alertes et ce qui est coupé ; il ne touche jamais à la logique.
 *
 * Messages et Règles y sont fondus : un délai, un canal d'alerte, un texte ne
 * se règlent plus qu'ici. Les deux interrupteurs — la réception du site, les
 * messages aux clients — sont en tête depuis le 17/12/2026 : ce qui arrête
 * tout est au-dessus de ce qu'il arrête. Le canal de chaque alerte se règle
 * sur son module, et nulle part ailleurs. Les limites vivent dans Système et
 * services › Limites : le Flux les montre sur leur module, avec leur valeur et le lien.
 *
 * L'adresse : `#reglages/flux`, `…/parcours/<id>`, `…/textes`, `…/tout`, `#reglages/flux/texte/<message>?cible=…`
 * (l'éditeur, dans une fenêtre, par-dessus la frise). La mise en page a sa
 * rubrique, Coordonnées et habillage.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Bell, CalendarDays, CircleDot, Cog, Globe, Hand, Hourglass, ListTodo, Mail, Megaphone, MousePointerClick, Newspaper, Receipt, UserRound,
} from 'lucide-react';
import {
  dateLue,
  ALERTES_FLUX, CANAUX_ALERTE, DELAIS_FLUX, FLUX, LIMITES_FLUX, NATURES, QUI, REGLAGES_DES_RAPPELS, TYPOLOGIES, causesDeBlocage, effetsDuFlux, modulesBloques, tousLesParcours,
  type CauseBlocage, type DeclencheurFlux, type EffetFlux, type NatureEffet, type QuiDeclenche, type SelonLeType, type SorteSignalement, type TypologieFlux,
} from '@luminose/pratique';
import { Bouton, Carte, Choix, Etiquette, Fenetre, Pastille, Secondaire, TitreCarte, FOCUS } from '../charte';
import { BarreEnregistrer, Compteur, ListeValeurs, Phrase, type OptionValeur } from '../charte/reglage';
import { Tag } from '../charte/tags';
import * as Clients from '../../services/clientsService';
import type { Reservation, TypeReservation } from '../../types-clients';
import { delai } from '../../lib/format';
import { useGardeQuitter } from '../../lib/garde';
import { EtatLecture, messageDe, useLecture } from '../Clients/commun';
import { EditeurMessage, Tableau, adresseMessage, useVue } from './MessagesReglages';
import { DiagrammeParcours, GrilleParcours, adresseParcours } from './ParcoursFlux';
import { PortePublique } from './PortePublique';
import { OPTIONS, enJoursPleins, exempleRappel, lundiProchain } from './ReservationReglages';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const LIEN = cx('font-semibold text-marque underline-offset-[3px] hover:underline', FOCUS);

// ─── Le vocabulaire ─────────────────────────────────────────────────────────

const ICONES_NATURE: Record<NatureEffet, React.ComponentType<{ className?: string }>> = {
  message: Mail, alerte: Bell, agenda: CalendarDays, facture: Receipt, lettre: Newspaper,
  ads: Megaphone, site: Globe, a_traiter: ListTodo, etat: CircleDot, main: Hand,
};
const ICONES_QUI: Record<QuiDeclenche, React.ComponentType<{ className?: string }>> = {
  personne: UserRound, vous: MousePointerClick, temps: Hourglass, gestion: Cog,
};

const PHRASES_SIGNALEMENT: Record<SorteSignalement, string> = {
  ecart_fiche: 'une fiche ne correspond pas au questionnaire reçu',
  second_questionnaire: 'un second questionnaire est arrivé pour une même séance',
  site_echec: 'la page d’un stage n’a pas pu s’écrire sur le site',
  canal_en_attente: 'des envois ont attendu leur service',
  borne_atteinte: 'une limite du jour a été atteinte',
  modele_absent: 'un message est parti chercher un texte qui n’existe pas',
  paiement_tardif: 'un paiement est arrivé en retard',
  paiement_ecart: 'un paiement ne correspond pas au montant attendu',
  conversion_non_importee: 'une conversion n’a pas pu être envoyée à Google Ads',
};

const TYPOLOGIE_DU_GROUPE: Record<Clients.MessageDefini['groupe'], TypologieFlux> = { rdv: 'rdv', stage: 'stages', oracle: 'ventes' };

/**
 * La largeur où le panneau devient une feuille (iPhone, fenêtre étroite). Depuis le 17/12/2026,
 * le Flux vit dans le cadre de Réglages, la liste des sections à sa gauche : c'est la place
 * laissée à la vue qui compte, plus celle de la fenêtre. Sous 768 px (le `@3xl` de la frise),
 * le panneau ne tient plus à côté.
 */
const LARGEUR_DU_PANNEAU = 768;
const useEtroit = (ref: React.RefObject<HTMLElement | null>) => {
  const [etroit, setEtroit] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const suivre = () => setEtroit(el.getBoundingClientRect().width < LARGEUR_DU_PANNEAU);
    suivre();
    const o = new ResizeObserver(suivre);
    o.observe(el);
    return () => o.disconnect();
  }, [ref]);
  return etroit;
};

// ─── Ce qu'un module montre ─────────────────────────────────────────────────

type Valeurs = Record<string, number>;

/** Un type de rendez-vous reçoit-il cet effet ? */
const sApplique = (selon: SelonLeType | undefined, t: TypeReservation | null) => {
  if (!selon || !t) return true;
  if (selon === 'questionnaire') return t.questionnaireRequis;
  if (selon === 'payant') return t.montantCentimes > 0;
  if (selon === 'liste_attente') return t.listeAttenteProposee;
  return t.nature === 'rencontre';
};

/** L'état d'un message pour une cible : « adapté » seulement s'il a un texte. */
const etatPour = (d: Clients.Messages, cle: string, cible: string): Clients.EtatMessage => {
  const e = d.etats.find((x) => x.cle === cle && x.cible === cible)?.etat ?? 'commun';
  return e === 'adapte' && !d.textes.some((t) => t.cle === cle && t.cible === cible) ? 'commun' : e;
};

const enJours = (h: number) => Math.max(1, Math.round(h / 24));

/** Un délai coupé (à 0) coupe le module. */
const delaiCoupe = (e: EffetFlux, v: Valeurs) => {
  const k = e.delais ?? [];
  if (k[0]?.startsWith('rappel_') && k[0] !== 'rappel_heure') return (v[k[0]] ?? 0) === 0;
  if (k[0] === 'relance_inscription_h' || k[0] === 'a_contacter_inscription_h') return (v[k[0]] ?? 0) === 0 && (v[k[1]] ?? 0) === 0;
  return false;
};

/** Le sous-libellé : le délai réglé en tête (« J-3 · si non payée »), sinon ce que dit le référentiel. */
const sousDuModule = (e: EffetFlux, v: Valeurs) => {
  const k = e.delais?.[0];
  if (delaiCoupe(e, v)) return 'coupé';
  if (k?.startsWith('rappel_') && k !== 'rappel_heure') return [`J-${enJours(v[k] ?? 0)}`, e.sous].filter(Boolean).join(' · ');
  if (k === 'retenue_carte_h') return `${delai(v[k] ?? 0)} après`;
  if (k === 'relance_inscription_h' || k === 'a_contacter_inscription_h') return (v[k] ?? 0) > 0 ? `J+${enJours(v[k])}` : `J-${enJours(v[e.delais![1]] ?? 0)} du stage`;
  return e.sous ?? '';
};

type Contexte = {
  d: Clients.Messages;
  type: TypeReservation | null;
  valeurs: Valeurs;
  bloques: ReturnType<typeof modulesBloques>;
};

/** Ce que le module dit de lui-même : attend, adapté, coupé, ne s'applique pas. */
const etatDuModule = (e: EffetFlux, typologie: TypologieFlux, c: Contexte) => {
  const applicable = typologie !== 'rdv' || sApplique(e.selon, c.type);
  const cible = c.type && typologie === 'rdv' ? `type:${c.type.id}` : 'commun';
  const etatMessage = e.message ? etatPour(c.d, e.message, cible) : null;
  const commun = e.message ? etatPour(c.d, e.message, 'commun') : null;
  return {
    applicable,
    bloque: c.bloques.get(e.id)?.cause ?? null,
    adapte: !!c.type && etatMessage === 'adapte',
    coupe: etatMessage === 'off' || commun === 'off' || delaiCoupe(e, c.valeurs),
    pointille: !!e.manuel || !!e.bientot,
  };
};

// ─── Les réglages du Flux : délais et canaux, une seule saisie ─────────────

const CLES_SAISIES = [...DELAIS_FLUX, ...ALERTES_FLUX.map((a) => a.cle)];

const useSaisie = (reservation: Reservation, apres: () => Promise<void>) => {
  const lus = () => Object.fromEntries(CLES_SAISIES.filter((k) => k in reservation.reglages).map((k) => [k, Number(reservation.reglages[k])]));
  const [saisie, setSaisie] = useState<Valeurs>(lus);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [bilan, setBilan] = useState<Clients.BilanRappels | null>(null);
  useEffect(() => { setSaisie(lus()); }, [reservation]);
  const changes = CLES_SAISIES.filter((k) => k in reservation.reglages && saisie[k] !== Number(reservation.reglages[k]));
  useGardeQuitter(changes.length > 0);
  const valeurs: Valeurs = { ...reservation.reglages, ...saisie };
  return {
    valeurs,
    existe: (k: string) => k in reservation.reglages,
    modifie: (k: string) => changes.includes(k as (typeof CLES_SAISIES)[number]),
    poser: (k: string) => (v: number) => { setRefus(null); setBilan(null); setSaisie((x) => ({ ...x, [k]: v })); },
    bilan,
    touchentLesRappels: changes.some((k) => (REGLAGES_DES_RAPPELS as readonly string[]).includes(k)),
    barre: (
      <BarreEnregistrer modifications={changes.length} enCours={enCours} refus={refus}
        onAnnuler={() => { setSaisie(lus()); setRefus(null); }}
        onEnregistrer={async () => {
          setEnCours(true);
          try {
            const r = await Clients.modifierReglagesFlux(Object.fromEntries(changes.map((k) => [k, saisie[k]])));
            setBilan(r.rappels);
            await apres();
          } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
        }} />
    ),
  };
};
type Saisie = ReturnType<typeof useSaisie>;

/** « 3 rappels déplacés, 1 annulé » : ce que le recalcul a fait des rappels déjà programmés. */
const phraseBilan = (b: Clients.BilanRappels) => {
  const n = (x: number, un: string, des: string) => `${x} ${x > 1 ? des : un}`;
  const morceaux = [
    b.deplaces && n(b.deplaces, 'rappel déplacé', 'rappels déplacés'),
    b.annules && n(b.annules, 'rappel annulé', 'rappels annulés'),
    b.ajoutes && n(b.ajoutes, 'rappel ajouté', 'rappels ajoutés'),
  ].filter(Boolean);
  return morceaux.length ? `Enregistré. Les rappels déjà programmés suivent : ${morceaux.join(', ')}.` : 'Enregistré. Aucun rappel déjà programmé n’avait à bouger.';
};

// ─── Les délais en phrases ──────────────────────────────────────────────────

const Liste: React.FC<{ s: Saisie; cle: string; libelle: string; options: readonly OptionValeur[]; horsListe?: (v: number) => string }> =
  ({ s, cle, libelle, options, horsListe = (h) => delai(h) }) => (
    <ListeValeurs id={`flux-${cle}`} libelle={libelle} valeur={s.valeurs[cle] ?? 0} options={options} horsListe={horsListe}
      onChange={s.poser(cle)} modifie={s.modifie(cle)} />
  );

/** Les phrases des délais d'un module, les champs dans la phrase (ex-Réglages › Règles). */
const PhrasesDelais: React.FC<{ e: EffetFlux; s: Saisie }> = ({ e, s }) => {
  const cles = (e.delais ?? []).filter((k) => s.existe(k));
  if (!cles.length) return null;
  const lundi = lundiProchain();
  const heure = s.valeurs.rappel_heure || 8;
  const rappel = cles.find((k) => k.startsWith('rappel_') && k !== 'rappel_heure');
  const exemple = rappel ? exempleRappel(s.valeurs[rappel] ?? 0, heure, lundi) : null;
  const phrases: Record<string, React.ReactNode> = {
    rappel_email_avant_h: <Phrase key="e">Un e-mail de rappel part <Liste s={s} cle="rappel_email_avant_h" libelle="Délai du rappel par e-mail" options={OPTIONS.rappel} /> avant la séance.</Phrase>,
    rappel_sms_avant_h: <Phrase key="s">Un SMS de rappel part <Liste s={s} cle="rappel_sms_avant_h" libelle="Délai du rappel par SMS" options={OPTIONS.rappel} /> avant la séance.</Phrase>,
    rappel_paiement_avant_h: <Phrase key="p">Le rappel de paiement part <Liste s={s} cle="rappel_paiement_avant_h" libelle="Délai du rappel de paiement" options={OPTIONS.rappel} /> avant la séance.</Phrase>,
    rappel_virement_avant_h: <Phrase key="v">Pour un virement, le rappel de paiement part <Liste s={s} cle="rappel_virement_avant_h" libelle="Délai du rappel d’un virement" options={OPTIONS.rappel} /> avant la séance.</Phrase>,
    rappel_questionnaire_avant_h: <Phrase key="q">Le rappel du questionnaire part <Liste s={s} cle="rappel_questionnaire_avant_h" libelle="Délai du rappel du questionnaire" options={OPTIONS.rappel} /> avant la séance.</Phrase>,
    rappel_heure: <Phrase key="h">Les rappels partent à <Liste s={s} cle="rappel_heure" libelle="Heure des rappels" options={OPTIONS.heure} /> (heure de Paris).</Phrase>,
    retenue_carte_h: <Phrase key="c">L’e-mail part <Liste s={s} cle="retenue_carte_h" libelle="E-mail d’un paiement par carte non abouti" options={OPTIONS.carte} /> après un paiement par carte commencé et non abouti.</Phrase>,
    relance_inscription_h: (
      <Phrase key="r">
        Le rappel part <Liste s={s} cle="relance_inscription_h" libelle="Rappel, après l’inscription" options={OPTIONS.stage} horsListe={enJoursPleins} /> après l’inscription,
        ou <Liste s={s} cle="relance_avant_stage_h" libelle="Rappel, avant le stage" options={OPTIONS.stage} horsListe={enJoursPleins} /> avant le stage si c’est plus tôt.
      </Phrase>
    ),
    a_contacter_inscription_h: (
      <Phrase key="a">
        L’inscription passe « À contacter » <Liste s={s} cle="a_contacter_inscription_h" libelle="À contacter, après l’inscription" options={OPTIONS.stage} horsListe={enJoursPleins} /> après l’inscription,
        ou <Liste s={s} cle="a_contacter_avant_stage_h" libelle="À contacter, avant le stage" options={OPTIONS.stage} horsListe={enJoursPleins} /> avant le stage si c’est plus tôt.
      </Phrase>
    ),
    liste_attente_creneau_min_h: <Phrase key="lc">Un créneau libéré est proposé s’il commence dans <Liste s={s} cle="liste_attente_creneau_min_h" libelle="Délai minimum d’un créneau libéré" options={OPTIONS.attente} /> ou plus.</Phrase>,
    liste_attente_seance_min_h: <Phrase key="ls">Une personne est prévenue si sa séance est dans <Liste s={s} cle="liste_attente_seance_min_h" libelle="Délai minimum avant la séance de la personne prévenue" options={OPTIONS.attente} /> ou plus.</Phrase>,
    liste_attente_personnes_max: (
      <Phrase key="lp">Au plus <Compteur id="flux-liste_attente_personnes_max" libelle="Nombre maximum de personnes prévenues" min={1} max={100}
        valeur={s.valeurs.liste_attente_personnes_max ?? 0} onChange={s.poser('liste_attente_personnes_max')} modifie={s.modifie('liste_attente_personnes_max')} /> personnes sont prévenues.</Phrase>
    ),
  };
  return (
    <div className="flex flex-col gap-1">
      <Etiquette as="h3">Délais</Etiquette>
      {cles.map((k) => phrases[k] ?? null)}
      {rappel && (
        <Secondaire>
          Pour une séance le {dateLue({ weekday: 'long', day: 'numeric', month: 'long' }).format(lundi)} à 9 h 00 : {exemple ? `le ${exemple}` : 'rien ne part'}.
        </Secondaire>
      )}
      {cles.some((k) => (REGLAGES_DES_RAPPELS as readonly string[]).includes(k)) && (
        <Secondaire>Les rappels déjà programmés sont recalculés à l’enregistrement.</Secondaire>
      )}
    </div>
  );
};

const ChoixAlerte: React.FC<{ cle: string; s: Saisie; libelle?: string }> = ({ cle, s, libelle }) => (
  <Choix id={`flux-${cle}`} label={libelle ?? 'Vous la recevez par'} value={s.valeurs[cle] ?? 3}
    onChange={(e) => s.poser(cle)(Number(e.target.value))}
    className={s.modifie(cle) ? '[&_select]:!border-marque' : undefined}>
    {CANAUX_ALERTE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
  </Choix>
);

// ─── Un module, un déclencheur ──────────────────────────────────────────────

type Selection = { declencheur: string; effet: string | null } | null;

const Module: React.FC<{ e: EffetFlux; typologie: TypologieFlux; c: Contexte; choisi: boolean; onChoisir: () => void }> =
  ({ e, typologie, c, choisi, onChoisir }) => {
    const Icone = ICONES_NATURE[e.nature];
    const etat = etatDuModule(e, typologie, c);
    const sous = sousDuModule(e, c.valeurs);
    const dit = [NATURES[e.nature], e.titre ?? e.libelle, sous, etat.bloque && 'en attente', etat.adapte && 'texte adapté',
      etat.coupe && 'coupé', !etat.applicable && 'ne s’applique pas à ce type'].filter(Boolean).join(', ');
    return (
      // Survol à la manière de Make : rien autour du module, c'est le cercle qui répond — il se
      // relève (ombre) et prend la couleur de la marque, le libellé avec lui. Choisi, il reste plein.
      <button type="button" onClick={onChoisir} aria-pressed={choisi} aria-label={dit} title={dit}
        className={cx('group flex w-[88px] flex-none cursor-pointer flex-col items-center gap-1 rounded-controle px-0.5 py-1 text-center', FOCUS,
          !etat.applicable && 'opacity-30 hover:opacity-60')}>
        <span className={cx('relative flex size-[30px] items-center justify-center rounded-full border-[1.5px] transition md:size-[34px]',
          'group-hover:-translate-y-px group-hover:shadow-carte',
          choisi ? 'border-marque bg-actif text-marque shadow-carte'
            : etat.bloque ? 'border-sens-alerte bg-surface text-sens-alerte'
            : cx('bg-surface group-hover:border-marque group-hover:text-marque',
              etat.coupe || etat.pointille ? 'border-champ text-second' : 'border-champ text-texte'),
          (etat.coupe || etat.pointille) && 'border-dashed')}>
          <Icone className="size-4" />
          {etat.bloque && <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-sens-alerte text-etiquette font-semibold text-sur-marque">!</span>}
          {!etat.bloque && etat.adapte && <span aria-hidden="true" className="absolute -right-1.5 -top-1.5 flex size-4 items-center justify-center rounded-full bg-marque text-etiquette font-semibold text-sur-marque">A</span>}
        </span>
        <span className={cx('w-full truncate text-etiquette font-semibold transition-colors', choisi ? 'text-marque' : 'text-texte group-hover:text-marque')}>{e.libelle}</span>
        {sous && <span className={cx('w-full truncate text-etiquette', etat.bloque ? 'text-sens-alerte' : 'text-second')}>{sous}</span>}
      </button>
    );
  };

const dateCourte = (t: number) => dateLue({ day: 'numeric', month: 'short' }).format(new Date(t));

const adresseVoir = (v: Clients.SignalementFlux['voir']) => !v ? null
  : v.espace === 'seance' ? `#agenda/${encodeURIComponent(v.id ?? '')}`
  : v.espace === 'stage' ? `#stages/${encodeURIComponent(v.id ?? '')}` : v.id ? `#oracle/${encodeURIComponent(v.id)}` : '#oracle';

/** Le pied d'une étape : ses signalements, sans nom de personne. « Voir » ouvre l'objet ; « Marquer comme vu » les résout. */
const Signalements: React.FC<{ liste: Clients.SignalementFlux[]; onVu: (id: string) => Promise<void> }> = ({ liste, onVu }) => {
  const [refus, setRefus] = useState<string | null>(null);
  if (!liste.length) return null;
  return (
    <div className="flex flex-col gap-1 rounded-controle border border-sens-alerte bg-sens-alerte-fond px-3 py-2 text-secondaire text-sens-alerte">
      <p className="font-semibold">! {liste.length} signalement{liste.length > 1 ? 's' : ''}</p>
      <ul className="flex flex-col gap-1">
        {liste.map((s) => {
          const voir = adresseVoir(s.voir);
          return (
            <li key={s.id} className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-texte">Le {dateCourte(s.le)}, {PHRASES_SIGNALEMENT[s.sorte]}{s.quoi ? ` (${s.quoi})` : ''}.</span>
              {voir && <a href={voir} className={LIEN}>Voir</a>}
              <button type="button" className={LIEN} onClick={async () => {
                setRefus(null);
                try { await onVu(s.id); } catch (e) { setRefus(messageDe(e)); }
              }}>Marquer comme vu</button>
            </li>
          );
        })}
      </ul>
      {refus && <p className="text-sens-erreur">× {refus}</p>}
    </div>
  );
};

const LigneDeclencheur: React.FC<{
  dcl: DeclencheurFlux; typologie: TypologieFlux; c: Contexte; sel: Selection; onChoisir: (s: Selection) => void;
  signalements: Clients.SignalementFlux[]; onVu: (id: string) => Promise<void>;
}> = ({ dcl, typologie, c, sel, onChoisir, signalements, onVu }) => {
  const Icone = ICONES_QUI[dcl.qui];
  const choisi = sel?.declencheur === dcl.id && sel.effet === null;
  return (
    <li className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 @3xl:flex-row @3xl:items-start">
        <button type="button" onClick={() => onChoisir({ declencheur: dcl.id, effet: null })} aria-pressed={choisi}
          className={cx('flex w-full flex-none items-start gap-2.5 rounded-carte border bg-surface px-3 py-2.5 text-left shadow-carte @3xl:w-[208px]', FOCUS,
            (dcl.manuel || dcl.bientot) ? 'border-dashed border-champ' : 'border-bord', choisi && 'ring-2 ring-marque', dcl.bientot && 'opacity-60')}>
          <span className={cx('flex size-7 flex-none items-center justify-center rounded-full', (dcl.manuel || dcl.bientot) ? 'bg-bas text-second' : 'bg-doux text-marque')}>
            <Icone className="size-4" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-etiquette text-second">{QUI[dcl.qui]}{dcl.bientot ? ' · pas encore possible' : dcl.manuel ? ' · à la main' : ''}</span>
            <span className="line-clamp-2 text-secondaire font-semibold text-texte">{dcl.quand}</span>
          </span>
        </button>
        <div className="flex min-w-0 flex-wrap items-start">
          {dcl.effets.map((e, i) => (
            <React.Fragment key={e.id}>
              {i > 0 && <span aria-hidden="true" className="mt-[18px] h-px w-3 flex-none bg-champ md:mt-5" />}
              <Module e={e} typologie={typologie} c={c} choisi={sel?.effet === e.id}
                onChoisir={() => onChoisir({ declencheur: dcl.id, effet: e.id })} />
            </React.Fragment>
          ))}
        </div>
      </div>
      <div className="@3xl:pl-[220px]"><Signalements liste={signalements} onVu={onVu} /></div>
    </li>
  );
};

// ─── Le panneau de détail ───────────────────────────────────────────────────

const Legende: React.FC = () => {
  const rond = 'flex size-6 flex-none items-center justify-center rounded-full border-[1.5px] bg-surface';
  return (
    <div className="flex flex-col gap-2">
      <Etiquette as="h3">Lire les modules</Etiquette>
      <ul className="flex flex-col gap-2 text-secondaire">
        <li className="flex items-center gap-2.5"><span className={cx(rond, 'border-champ')}><Mail className="size-3.5" /></span>Il part seul.</li>
        <li className="flex items-center gap-2.5"><span className={cx(rond, 'border-sens-alerte text-sens-alerte')}><Mail className="size-3.5" /></span>! Il attend : la raison est dans l’avis du haut.</li>
        <li className="flex items-center gap-2.5"><span className={cx(rond, 'border-champ')}><span className="text-etiquette font-semibold text-marque">A</span></span>Un texte est adapté au type choisi.</li>
        <li className="flex items-center gap-2.5"><span className={cx(rond, 'border-dashed border-champ text-second')}><Hand className="size-3.5" /></span>Coupé, ou un geste à faire à la main.</li>
        <li className="flex items-center gap-2.5"><span className={cx(rond, 'border-champ opacity-30')}><Mail className="size-3.5" /></span>Ne s’applique pas au type choisi.</li>
      </ul>
      <Secondaire>Un clic sur un module ou un déclencheur en montre le détail ici.</Secondaire>
    </div>
  );
};

const listeEnFrancais = (l: string[]) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}`);

const DetailEffet: React.FC<{
  e: EffetFlux; dcl: DeclencheurFlux; typologie: TypologieFlux; c: Contexte; s: Saisie; types: TypeReservation[];
}> = ({ e, dcl, typologie, c, s, types }) => {
  const etat = etatDuModule(e, typologie, c);
  const alerte = e.alerte ? ALERTES_FLUX.find((a) => a.cle === e.alerte) : undefined;
  const cible = c.type && typologie === 'rdv' ? `type:${c.type.id}` : undefined;
  const adaptes = e.message && typologie === 'rdv' ? types.filter((t) => etatPour(c.d, e.message!, `type:${t.id}`) === 'adapte').map((t) => t.libelle) : [];
  const coupesPour = e.message && typologie === 'rdv' ? types.filter((t) => etatPour(c.d, e.message!, `type:${t.id}`) === 'off').map((t) => t.libelle) : [];
  const MOTS: Record<Clients.EtatMessage, string> = { commun: 'texte commun', adapte: 'texte adapté', off: 'ne part pas' };
  return (
    <div className="flex flex-col gap-4">
      <div>
        <Etiquette as="p">{NATURES[e.nature]}{e.canaux ? ` · ${e.canaux.map((k) => (k === 'sms' ? 'SMS' : 'e-mail')).join(' et ')}` : ''}</Etiquette>
        <TitreCarte as="h3">{e.titre ?? e.libelle}</TitreCarte>
      </div>
      {/* Ce que fait le module d'abord (retour de Florent, 15/12) : « Fiche client » seul ne disait
          pas si une fiche se crée ou si la commande s'y ajoute. */}
      <div className="flex flex-col gap-1">
        <Etiquette as="h3">Ce que ça fait</Etiquette>
        <p className="text-courant">{e.detail}</p>
        <Secondaire>Quand : {dcl.quand.charAt(0).toLowerCase() + dcl.quand.slice(1)}.</Secondaire>
      </div>
      {etat.bloque && (
        <p role="status" className="rounded-controle border border-sens-alerte bg-sens-alerte-fond px-3 py-2 text-secondaire text-sens-alerte">
          <span className="font-semibold">! En attente :</span> {etat.bloque.raison} <a href={etat.bloque.lien.adresse} className={LIEN}>{etat.bloque.lien.libelle}</a>
        </p>
      )}
      {!etat.applicable && c.type && <Pastille>Ne s’applique pas à {c.type.libelle}</Pastille>}
      {e.bientot && <Pastille>Pas encore possible</Pastille>}
      {e.contenu && (
        <div className="flex flex-col gap-1">
          <Etiquette as="h3">Ce qu’il contient</Etiquette>
          <ul className="flex flex-col gap-0.5 text-secondaire">{e.contenu.map((x) => <li key={x}>· {x}</li>)}</ul>
        </div>
      )}
      {e.conditions && <div className="flex flex-wrap gap-1">{e.conditions.map((x) => <Tag key={x}>{x}</Tag>)}</div>}
      {e.message && (
        <div className="flex flex-col gap-2">
          {c.type && typologie === 'rdv'
            ? <p className="text-secondaire">Pour {c.type.libelle} : <span className="font-semibold">{MOTS[etatPour(c.d, e.message, cible!)]}</span>.</p>
            : <>
              {etatPour(c.d, e.message, 'commun') === 'off' && <p className="text-secondaire font-semibold">Coupé pour tous.</p>}
              {adaptes.length > 0 && <Secondaire>Texte adapté pour {listeEnFrancais(adaptes)}.</Secondaire>}
              {coupesPour.length > 0 && <Secondaire>Ne part pas pour {listeEnFrancais(coupesPour)}.</Secondaire>}
            </>}
          <div><Bouton intention="borde" taille="petit" onClick={() => { window.location.hash = adresseMessage(e.message!, cible).slice(1); }}>Modifier le texte</Bouton></div>
        </div>
      )}
      {alerte && (
        <div className="flex flex-col gap-1">
          <ChoixAlerte cle={alerte.cle} s={s} />
          <Secondaire>Les notifications arrivent sur les appareils abonnés, et les e-mails à votre adresse, dans <a href="#reglages/alertes" className={LIEN}>Mes alertes</a>.</Secondaire>
        </div>
      )}
      <PhrasesDelais e={e} s={s} />
      {e.limites && (
        <div className="flex flex-col gap-1">
          <Etiquette as="h3">Ses limites</Etiquette>
          <dl className="flex flex-col gap-0.5 text-secondaire">
            {e.limites.map((k) => (
              <div key={k} className="flex justify-between gap-3">
                <dt>{LIMITES_FLUX.find((l) => l.cle === k)?.libelle ?? k}</dt>
                <dd className="font-semibold tabular-nums">{s.valeurs[k] ?? '—'}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {e.ailleurs && <a href={e.ailleurs.adresse} className={cx(LIEN, 'text-secondaire')}>{e.ailleurs.libelle} ›</a>}
    </div>
  );
};

const DetailDeclencheur: React.FC<{ dcl: DeclencheurFlux; onChoisir: (s: Selection) => void }> = ({ dcl, onChoisir }) => (
  <div className="flex flex-col gap-4">
    <div>
      <Etiquette as="p">{QUI[dcl.qui]}{dcl.manuel ? ' · à la main' : ''}</Etiquette>
      <TitreCarte as="h3">{dcl.quand}</TitreCarte>
    </div>
    {dcl.bientot && <Pastille>Pas encore possible</Pastille>}
    {dcl.detail && <p className="text-courant">{dcl.detail}</p>}
    <div className="flex flex-col gap-1">
      <Etiquette as="h3">Ce qui suit, dans l’ordre</Etiquette>
      <ol className="flex flex-col">
        {dcl.effets.map((e, i) => (
          <li key={e.id}>
            <button type="button" onClick={() => onChoisir({ declencheur: dcl.id, effet: e.id })}
              className={cx('flex w-full items-baseline gap-2 rounded-controle px-2 py-1.5 text-left hover:bg-survole', FOCUS)}>
              <span className="w-4 text-secondaire text-second tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1"><span className="font-semibold">{e.titre ?? e.libelle}</span> <span className="text-secondaire text-second">· {NATURES[e.nature]}</span></span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  </div>
);

// ─── Ce qui attend ──────────────────────────────────────────────────────────

const NOM_TYPOLOGIE = Object.fromEntries(TYPOLOGIES.map((t) => [t.id, t.libelle])) as Record<TypologieFlux, string>;

/** « N envois attendent » : une ligne par cause, les modules concernés, le lien où corriger. */
const Avis: React.FC<{ causes: CauseBlocage[]; total: number }> = ({ causes, total }) => {
  if (!causes.length) return null;
  return (
    <section aria-labelledby="flux-avis" className="flex flex-col gap-2 rounded-carte border border-sens-alerte bg-sens-alerte-fond px-4 py-3">
      <h3 id="flux-avis" className="text-courant font-semibold text-sens-alerte">! {total} envoi{total > 1 ? 's' : ''} attende{total > 1 ? 'nt' : ''}</h3>
      <ul className="flex flex-col gap-1.5 text-secondaire text-texte">
        {causes.map((c) => {
          const noms = c.effets.map((x) => `${NOM_TYPOLOGIE[x.typologie]} › ${x.effet.titre ?? x.effet.libelle}`);
          const montres = [...new Set(noms)];
          return (
            <li key={c.id}>
              <span className="font-semibold">{c.raison}</span>{' '}
              <span className="text-second">{montres.slice(0, 4).join(', ')}{montres.length > 4 ? ` et ${montres.length - 4} autre${montres.length > 5 ? 's' : ''}` : ''}.</span>{' '}
              <a href={c.lien.adresse} className={LIEN}>{c.lien.libelle}</a>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

// ─── Ce qui vaut pour tout ──────────────────────────────────────────────────

const Envois: React.FC<{ etat: Clients.EtatFlux; r: Valeurs }> = ({ etat, r }) => (
  <Carte as="section" aria-labelledby="flux-envois" className="flex flex-col gap-3 px-5 py-4">
    <div className="flex flex-wrap items-center gap-2">
      <TitreCarte id="flux-envois" className="flex-1">Les envois</TitreCarte>
      <Bouton taille="petit" intention="borde" onClick={() => { window.location.hash = 'reglages/coordonnees'; }}>Coordonnées et habillage</Bouton>
    </div>
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-secondaire sm:grid-cols-[auto_1fr]">
      <dt className="text-second">Limites par jour</dt>
      <dd>{r.emails_max_jour ?? '—'} e-mails · {r.sms_max_jour ?? '—'} SMS</dd>
      <dt className="text-second">Essais avant l’échec</dt>
      <dd>{r.ordre_tentatives_max ?? '—'}, un toutes les {r.ordre_relance_min ?? '—'} min</dd>
      <dt className="text-second">Rythme</dt>
      <dd>Gestion regarde ce qui doit partir toutes les cinq minutes.</dd>
      {(etat.enAttente.email > 0 || etat.enAttente.sms > 0) && <>
        <dt className="text-second">Échus, pas encore partis</dt>
        <dd>{etat.enAttente.email} e-mail{etat.enAttente.email > 1 ? 's' : ''} · {etat.enAttente.sms} SMS</dd>
      </>}
    </dl>
    <Secondaire>Ces limites se règlent dans <a href="#reglages/limites" className={LIEN}>Système et services › Limites</a> : elles protègent la réception autant que les envois.</Secondaire>
  </Carte>
);

// ─── Les onglets ────────────────────────────────────────────────────────────

/**
 * L'écran ouvert. Les adresses d'avant le 26/12/2026 (`rdv`, `stages`, `ventes`) mènent au
 * tableau des parcours ; `texte/…` ne change pas d'écran, l'éditeur s'ouvre par-dessus.
 */
type Ecran = { onglet: 'parcours'; id: string | null } | { onglet: 'textes' } | { onglet: 'tout' };
const ecranDeLAdresse = (): Ecran | null => {
  const [, espace, vue, id] = window.location.hash.replace(/^#/, '').split('?')[0].split('/');
  if (espace !== 'flux' || vue === 'texte') return null;
  if (vue === 'textes' || vue === 'tout') return { onglet: vue };
  return { onglet: 'parcours', id: vue === 'parcours' && id ? decodeURIComponent(id) : null };
};
const adresseEcran = (e: Ecran) => (e.onglet === 'parcours' ? adresseParcours(e.id ?? undefined) : `#reglages/flux/${e.onglet}`);

const ONGLETS: readonly { id: Ecran['onglet']; libelle: string; court: string }[] = [
  { id: 'parcours', libelle: 'Par parcours', court: 'Parcours' },
  { id: 'textes', libelle: 'Tous les textes', court: 'Textes' },
  { id: 'tout', libelle: 'Ce qui vaut pour tout', court: 'Pour tout' },
];

const OngletsFlux: React.FC<{ actif: Ecran['onglet']; comptes: Record<Ecran['onglet'], number> }> = ({ actif, comptes }) => (
  <div role="tablist" aria-label="Vues du Flux" className="-mb-px flex flex-none gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    {ONGLETS.map((t) => {
      const choisi = t.id === actif;
      return (
        <button key={t.id} type="button" role="tab" aria-selected={choisi}
          onClick={() => { window.location.hash = t.id === 'parcours' ? 'reglages/flux' : `reglages/flux/${t.id}`; }}
          className={cx('inline-flex h-11 flex-none items-center gap-2 whitespace-nowrap border-b-2 px-3 font-charte text-courant md:h-10', FOCUS,
            choisi ? 'border-marque font-semibold text-texte' : 'border-transparent text-second hover:text-texte')}>
          <span className="md:hidden">{t.court}</span><span className="hidden md:inline">{t.libelle}</span>
          {comptes[t.id] > 0 && <Pastille ton="alerte" className="!font-semibold">{comptes[t.id]}</Pastille>}
        </button>
      );
    })}
  </div>
);

// ─── La vue ─────────────────────────────────────────────────────────────────

const EFFETS = new Map(effetsDuFlux().map((x) => [x.effet.id, x]));

const Vue: React.FC<{
  d: Clients.Messages; res: Reservation; etat: Clients.EtatFlux; ecran: Ecran;
  rechargerEtat: () => Promise<void>; apresEnregistrement: () => Promise<void>;
}> = ({ d, res, etat, ecran, rechargerEtat, apresEnregistrement }) => {
  const s = useSaisie(res, apresEnregistrement);
  const racine = useRef<HTMLDivElement | null>(null);
  const etroit = useEtroit(racine);
  const [sel, setSel] = useState<Selection>(null);
  const cleEcran = adresseEcran(ecran);
  // Du bas du tableau, un diagramme s'ouvre par son titre ; à l'arrivée sur le Flux, rien ne défile.
  const ecranVu = useRef(cleEcran);
  useEffect(() => {
    setSel(null);
    if (ecranVu.current !== cleEcran) racine.current?.scrollIntoView?.({ block: 'start' });
    ecranVu.current = cleEcran;
  }, [cleEcran]);

  const types = useMemo(() => res.types.filter((t) => t.actif).sort((a, b) => a.ordre - b.ordre), [res.types]);
  const parcours = tousLesParcours(types, s.valeurs);
  const ouvert = ecran.onglet === 'parcours' ? parcours.find((p) => p.id === ecran.id) ?? null : null;
  const type = ouvert?.famille === 'rdv' ? types.find((t) => t.cle === ouvert.id) ?? null : null;
  const causes = useMemo(() => causesDeBlocage(etat), [etat]);
  const bloques = useMemo(() => modulesBloques(etat), [etat]);
  const surTout = [...bloques.values()].filter((x) => x.typologie === 'tout').length;
  const comptes = { parcours: bloques.size - surTout, textes: 0, tout: surTout };
  const c: Contexte = { d, type, valeurs: s.valeurs, bloques };

  // La sélection ne garde que des identifiants : le module se relit dans le référentiel.
  const venu = sel?.effet ? EFFETS.get(sel.effet) : undefined;
  const dcl = venu?.declencheur ?? FLUX.tout.flatMap((p) => p.declencheurs).find((x) => x.id === sel?.declencheur);
  const onVu = async (id: string) => { await Clients.marquerSignalementVu(id); await rechargerEtat(); };
  // Un signalement sans typologie se lit au pied de son étape de « Ce qui vaut pour tout » ; tous les
  // autres, en tête du tableau des parcours. Aucun ne se perd entre les deux.
  const estDe = (g: Clients.SignalementFlux, x: DeclencheurFlux) => g.typologie === null && (x.signalements ?? []).includes(g.sorte);
  const signalementsDe = (x: DeclencheurFlux) => etat.signalements.filter((g) => estDe(g, x));
  const signalementsDesParcours = etat.signalements.filter((g) => !FLUX.tout.some((p) => p.declencheurs.some((x) => estDe(g, x))));

  const detail = venu
    ? <DetailEffet e={venu.effet} dcl={venu.declencheur} typologie={venu.typologie} c={c} s={s} types={types} />
    : dcl ? <DetailDeclencheur dcl={dcl} onChoisir={setSel} /> : null;
  // Le diagramme prend toute la largeur : son détail s'ouvre par-dessus, sur tous les écrans.
  const enFenetre = etroit || ecran.onglet !== 'tout';

  return (
    <div ref={racine} className="@container flex scroll-mt-4 flex-col gap-4">
      {/* Les deux interrupteurs, en tête (17/12/2026) : poser l'un relit ce qui attend. Un diagramme
          ouvert prend la page : ce qui attend y tient en une ligne, et sur chaque envoi concerné. */}
      {!ouvert && <PortePublique partie="interrupteurs" onChange={() => void rechargerEtat()} />}
      <div className="border-b border-bord"><OngletsFlux actif={ecran.onglet} comptes={comptes} /></div>

      {ouvert
        ? bloques.size > 0 && (
          <p className="text-secondaire text-sens-alerte">! {bloques.size} envoi{bloques.size > 1 ? 's attendent' : ' attend'}. <a href={adresseParcours()} className={LIEN}>Voir pourquoi</a></p>
        )
        : <Avis causes={causes} total={bloques.size} />}
      {s.bilan && !(enFenetre && detail) && <p role="status" className="text-secondaire font-semibold text-sens-succes">✓ {phraseBilan(s.bilan)}</p>}

      {ecran.onglet === 'parcours' && (ouvert
        ? <DiagrammeParcours p={ouvert} tous={parcours}
            etat={(id) => {
              const x = EFFETS.get(id);
              if (!x) return { bloque: false, adapte: false, coupe: false };
              const e = etatDuModule(x.effet, x.typologie, c);
              return { bloque: !!e.bloque, adapte: e.adapte, coupe: e.coupe };
            }}
            ouvrir={(id) => { const x = EFFETS.get(id); if (x) setSel({ declencheur: x.declencheur.id, effet: id }); }} />
        : <>
          <Signalements liste={signalementsDesParcours} onVu={onVu} />
          <GrilleParcours parcours={parcours} />
        </>)}

      {ecran.onglet === 'textes' && (['rdv', 'stage', 'oracle'] as const).map((g) => <Tableau key={g} d={d} groupe={g} />)}

      {ecran.onglet === 'tout' && <>
        <Envois etat={etat} r={s.valeurs} />
        <div className="flex items-start gap-6">
          <div className="bg-bas min-w-0 flex-1 rounded-carte border border-bord px-3 py-4 md:px-6 md:py-5">
            {FLUX.tout.map((p) => (
              <section key={p.titre} aria-label={p.titre} className="flex flex-col gap-3 pb-6 last:pb-0">
                <Etiquette as="h3">{p.titre}</Etiquette>
                <ul className="flex flex-col gap-4">
                  {p.declencheurs.map((x) => (
                    <LigneDeclencheur key={x.id} dcl={x} typologie="tout" c={c} sel={sel} onChoisir={setSel}
                      signalements={signalementsDe(x)} onVu={onVu} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {!etroit && (
            <aside aria-label="Détail" className="sticky top-4 w-[340px] flex-none">
              <Carte className="flex max-h-[calc(100vh-2rem)] flex-col gap-4 overflow-y-auto px-5 py-4">
                {detail
                  ? <>{detail}<button type="button" className={cx(LIEN, 'self-start text-secondaire')} onClick={() => setSel(null)}>Fermer le détail</button></>
                  : <Legende />}
              </Carte>
            </aside>
          )}
        </div>
      </>}

      {!(enFenetre && detail) && s.barre}

      {/* La feuille couvre l'écran : la barre d'enregistrement y monte avec elle, sans quoi un délai
          changé ne s'enregistrerait qu'après l'avoir fermée. */}
      <Fenetre feuille ouverte={enFenetre && !!detail} titre={venu ? (venu.effet.titre ?? venu.effet.libelle) : dcl?.quand ?? 'Détail'} onFermer={() => setSel(null)}>
        <div className="flex flex-col gap-4">
          {detail}
          {s.bilan && <p role="status" className="text-secondaire font-semibold text-sens-succes">✓ {phraseBilan(s.bilan)}</p>}
          {s.barre}
        </div>
      </Fenetre>
    </div>
  );
};

// ─── L'écran ────────────────────────────────────────────────────────────────

export const FluxReglages: React.FC = () => {
  const messages = useLecture(() => Clients.lireMessages(), []);
  const reservation = useLecture(() => Clients.lireReservation(), []);
  const etat = useLecture(() => Clients.lireFlux(), []);
  const vue = useVue();
  const [ecran, setEcran] = useState<Ecran>(() => ecranDeLAdresse() ?? { onglet: 'parcours', id: null });
  useEffect(() => {
    const suivre = () => { const e = ecranDeLAdresse(); if (e) setEcran(e); };
    window.addEventListener('hashchange', suivre);
    return () => window.removeEventListener('hashchange', suivre);
  }, []);

  // Le titre, le chapeau et la liste des sections sont ceux de Réglages (SettingsSpace, 17/12/2026) :
  // le Flux n'a plus d'en-tête à lui ni de marge à lui.
  const enAttente = [messages, reservation, etat].find((l) => l.phase !== 'prete');
  if (enAttente || messages.phase !== 'prete' || reservation.phase !== 'prete' || etat.phase !== 'prete') {
    return <EtatLecture lecture={enAttente ?? messages} />;
  }
  const d = messages.donnees;
  const apres = async () => { await Promise.all([reservation.recharger(), messages.recharger()]); };

  const m = vue.page === 'message' ? d.messages.find((x) => x.cle === vue.cle) : undefined;
  const fermer = () => { window.location.hash = adresseEcran(ecran).slice(1); };
  return (
    <div className="flex flex-col gap-4">
      <Vue d={d} res={reservation.donnees} etat={etat.donnees} ecran={ecran}
        rechargerEtat={etat.recharger} apresEnregistrement={apres} />
      <Fenetre large ouverte={!!m} titre={m ? `${NOM_TYPOLOGIE[TYPOLOGIE_DU_GROUPE[m.groupe]]} › ${m.libelle}` : 'Texte'} onFermer={fermer}>
        {m && vue.page === 'message' && (
          <EditeurMessage key={`${m.cle}|${vue.cible ?? ''}`} d={d} m={m} cibleVenue={vue.cible} dansFenetre
            recharger={async () => { await messages.recharger(); await etat.recharger(); }} />
        )}
      </Fenetre>
    </div>
  );
};

export default FluxReglages;
