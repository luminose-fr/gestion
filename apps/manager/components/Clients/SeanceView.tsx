/**
 * Une séance (SPEC §15.4 ; mise en page du 25/12/2026). Les notes — un seul texte Markdown,
 * pré-rempli de quelques titres, enregistré pendant la frappe — et, autour, ce qu'on lit avant
 * de recevoir la personne. Les blocs et leurs gestes vivent dans `SeanceBlocs.tsx`.
 *
 * Le statut passe par la décision qui lui revient : annuler et remettre à
 * « prévue » ont leurs routes ; réalisée et absent, une simple modification.
 */
import { Bandeau } from '../charte/bandeau';
import { MenuActions, type EntreeActions } from '../charte/menu';
import { montant as montantEnClair } from '../../lib/format';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Action, Bouton, Carte, Fenetre, FOCUS, Pastille, Repliable, Secondaire, TitreCarte, ZoneTexte } from '../charte';
import { aLeTitre, EVENEMENT_AJOUT_NOTES, insererSousTitre, sousUnTitre, type AjoutNotes } from '../../lib/notes';
import * as Clients from '../../services/clientsService';
import { ErreurClients } from '../../services/clientsService';
import type { NotesSeance, SeanceDetaillee } from '../../types-clients';
import { RichTextarea } from '../RichTextarea';
import { MarkdownToolbar } from '../MarkdownToolbar';
import { PoserRendezVous } from './PoserRendezVous';
import { CarteEnregistrement } from './Enregistrement';
import { Bloc, ZoneQuiGrandit } from './blocs';
import { FenetreCompleter, manqueDe, manqueEnClair, useFicheACompleter } from './FicheACompleter';
import { CarteMotif, CarteQuestionnaire, champsRecu, DerniereFois, FenetreTerminer, ReglagesDeLaSeance, RendezVous, resteAPayer, septJoursApres, sommeAttendue, type Agir } from './SeanceBlocs';
import {
  aller, EmailCoupable, EtatLecture, heure, heureTexte, jourEnLettres, lienTel, messageDe,
  MODES, nomComplet, useGardeSaisie, useLecture,
} from './commun';

/**
 * Le modèle d'une note neuve vient de l'API (`modeleDesNotes`, notes.ts) : il
 * dépend de la séance (un entretien préalable commence par des notes vides).
 * Celui-ci ne sert qu'aux tests et à une réponse d'un ancien Worker.
 */
export const MODELE_NOTES = '## Séance\n\n\n## Travail personnel\n\n\n## Idées pour la suite\n\n';

/** Le délai entre la dernière frappe et l'enregistrement. */
export const DELAI_ENREGISTREMENT_MS = 1200;

/** Le texte sous le titre « Réponse SMS », jusqu'au titre suivant ; vide s'il n'y en a pas. */
export const reponseSmsDe = (texte: string): string => {
  const m = /^#{1,3}\s*R[ée]ponse SMS\s*$/im.exec(texte);
  if (!m) return '';
  const suite = texte.slice(m.index + m[0].length);
  const fin = suite.search(/^#{1,3}\s/m);
  return (fin < 0 ? suite : suite.slice(0, fin)).trim();
};

type EtatNotes = 'a-jour' | 'en-attente' | 'enregistrement' | 'echec' | 'conflit';

/** Ce qui s'enregistre ensemble : le texte et les deux champs courts (16/12/2026). */
type Saisie = { texte: string; demande: string; intention: string };
const pareilles = (a: Saisie, b: Saisie) => a.texte === b.texte && a.demande === b.demande && a.intention === b.intention;
const ouNull = (v: string) => (v.trim() ? v : null);

/**
 * Les notes : un texte Markdown et deux champs courts (Demande initiale,
 * Intention de la séance), enregistrés ensemble pendant la frappe, un court
 * délai après la dernière touche. La version lue part avec chaque écriture
 * (règle 7) : si la note a changé ailleurs, le 409 arrête l'enregistrement et
 * le texte saisi reste à l'écran. En quittant l'écran, ce qui attend part tout
 * de suite ; l'avertissement ne vient que si un enregistrement est en cours,
 * attend encore, ou a échoué.
 */
export const NotesDeSeance: React.FC<{ id: string }> = ({ id }) => {
  const lecture = useLecture(() => Clients.lireNotesSeance(id), [id]);
  const [saisie, setSaisie] = useState<Saisie>({ texte: '', demande: '', intention: '' });
  const [etat, setEtat] = useState<EtatNotes>('a-jour');
  const [refus, setRefus] = useState<string | null>(null);
  const [copie, setCopie] = useState(false);
  // Ce que l'enregistrement lit au moment où il part : la saisie courante, la
  // version, et s'il faut repartir parce qu'on a tapé pendant le précédent.
  const vide: Saisie = { texte: '', demande: '', intention: '' };
  const courant = useRef({ saisie: vide, version: null as number | null, enregistre: vide, enVol: false, aRefaire: false, arrete: false });
  const minuteur = useRef<ReturnType<typeof setTimeout> | null>(null);
  const monte = useRef(true);

  // Les notes lues deviennent la saisie DANS le rendu qui les reçoit, pas dans un effet :
  // un effet passerait après une première frappe, et l'effacerait.
  const [luesDe, setLuesDe] = useState<NotesSeance | null>(null);
  if (lecture.phase === 'prete' && luesDe !== lecture.donnees) {
    const n = lecture.donnees;
    const neuve = n.version === null;
    const initiale: Saisie = {
      texte: n.texte ?? (neuve ? n.modele ?? MODELE_NOTES : ''),
      // La demande initiale se reprend de la séance précédente : elle vaut pour tout l'accompagnement.
      demande: n.demande ?? (n.demandePrecedente ?? ''),
      intention: n.intention ?? '',
    };
    const enregistree: Saisie = { texte: n.texte ?? initiale.texte, demande: n.demande ?? initiale.demande, intention: n.intention ?? '' };
    setLuesDe(n);
    setSaisie(initiale);
    setEtat('a-jour');
    setRefus(null);
    courant.current = { saisie: initiale, version: n.version, enregistre: neuve ? initiale : enregistree, enVol: false, aRefaire: false, arrete: false };
  }

  const enregistrer = useCallback(async () => {
    const c = courant.current;
    if (minuteur.current) { clearTimeout(minuteur.current); minuteur.current = null; }
    if (c.arrete) return;
    if (c.enVol) { c.aRefaire = true; return; }
    if (pareilles(c.saisie, c.enregistre)) { if (monte.current) setEtat('a-jour'); return; }
    const envoyee = c.saisie;
    c.enVol = true;
    if (monte.current) { setEtat('enregistrement'); setRefus(null); }
    try {
      const r = await Clients.ecrireNotesSeance(id, {
        texte: ouNull(envoyee.texte), demande: ouNull(envoyee.demande), intention: ouNull(envoyee.intention),
      }, c.version);
      c.version = r.version;
      c.enregistre = envoyee;
      c.enVol = false;
      if (c.aRefaire || !pareilles(c.saisie, envoyee)) { c.aRefaire = false; void enregistrer(); return; }
      if (monte.current) setEtat('a-jour');
    } catch (e) {
      c.enVol = false;
      c.aRefaire = false;
      const conflit = e instanceof ErreurClients && e.statut === 409;
      // Un 409 dit que la note a changé ailleurs : on n'écrase rien, on s'arrête.
      if (conflit) c.arrete = true;
      if (monte.current) {
        setEtat(conflit ? 'conflit' : 'echec');
        setRefus(e instanceof ErreurClients ? e.message : messageDe(e));
      }
    }
  }, [id]);

  const saisir = useCallback((partie: Partial<Saisie>) => {
    const suivante = { ...courant.current.saisie, ...partie };
    courant.current.saisie = suivante;
    setSaisie(suivante);
    if (courant.current.arrete) return;
    setEtat((e) => (e === 'enregistrement' ? e : 'en-attente'));
    if (minuteur.current) clearTimeout(minuteur.current);
    minuteur.current = setTimeout(() => { void enregistrer(); }, DELAI_ENREGISTREMENT_MS);
  }, [enregistrer]);

  // Ce qu'un autre endroit de l'écran ajoute aux notes (le résumé gardé d'un entretien) : comme une frappe.
  const titreDuResume = lecture.phase === 'prete' ? lecture.donnees.titreDuResume ?? null : null;
  useEffect(() => {
    const recevoir = (e: Event) => {
      const a = (e as CustomEvent<AjoutNotes>).detail;
      const titre = a?.titre ?? titreDuResume;
      if (!a || a.seanceId !== id || !titre) return;
      saisir({ texte: insererSousTitre(courant.current.saisie.texte, titre, sousUnTitre(a.texte)) });
    };
    window.addEventListener(EVENEMENT_AJOUT_NOTES, recevoir);
    return () => window.removeEventListener(EVENEMENT_AJOUT_NOTES, recevoir);
  }, [id, saisir, titreDuResume]);

  // En quittant l'écran (une autre adresse de la console) : ce qui attend part tout de suite.
  // `monte` repasse à vrai à chaque montage : le mode strict de React démonte et remonte une fois.
  useEffect(() => {
    monte.current = true;
    return () => {
      monte.current = false;
      if (minuteur.current) void enregistrer();
    };
  }, [enregistrer]);

  // L'onglet qui passe à l'arrière-plan (téléphone verrouillé, autre application) : idem.
  useEffect(() => {
    const cache = () => { if (document.visibilityState === 'hidden' && minuteur.current) void enregistrer(); };
    document.addEventListener('visibilitychange', cache);
    return () => document.removeEventListener('visibilitychange', cache);
  }, [enregistrer]);

  useGardeSaisie(etat === 'en-attente' || etat === 'enregistrement' || etat === 'echec' || etat === 'conflit', {
    // Pour une autre adresse de la console, seul un échec retient : ce qui attend part au démontage.
    adresse: etat === 'echec' || etat === 'conflit',
  });

  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} titre="Lecture des notes" />;
  const notes = lecture.donnees;
  const texte = saisie.texte;
  const sms = reponseSmsDe(texte);
  // Un questionnaire arrivé après les premières notes, ou une note d'avant le 16/12 : il s'ajoute d'un geste.
  const questionnaireAAjouter = notes.questionnaire && !aLeTitre(texte, 'Questionnaire');
  const demandeReprise = notes.demande === null && notes.demandePrecedente !== null && saisie.demande === notes.demandePrecedente;

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(sms);
      setCopie(true);
      setTimeout(() => setCopie(false), 1500);
    } catch { /* le presse-papiers peut être refusé : le texte reste sélectionnable */ }
  };

  const ETATS: Record<EtatNotes, React.ReactNode> = {
    'a-jour': notes.version !== null || !pareilles(saisie, courant.current.enregistre) ? '✓ Enregistré' : undefined,
    'en-attente': 'Modifications en attente…',
    enregistrement: 'Enregistrement…',
    echec: <span className="font-semibold text-sens-erreur">× Pas enregistré.</span>,
    conflit: <span className="font-semibold text-sens-erreur">× Pas enregistré : la note a changé ailleurs.</span>,
  };

  return (
    <div className="flex flex-col gap-3 lg:gap-4">
      {notes.reponses.length > 0 && (
        <Bloc titre="Réponses données à la réservation">
          <dl className="flex flex-col gap-2">
            {notes.reponses.map((r) => (
              <div key={r.rang}>
                <dt className="text-secondaire text-second">{r.question}</dt>
                <dd className="whitespace-pre-wrap">{r.reponse || '—'}</dd>
              </div>
            ))}
          </dl>
        </Bloc>
      )}

      {/* Les deux champs courts, côte à côte sur l'iPhone aussi : on les lit d'un coup d'œil. */}
      <Carte as="section" aria-label="Demande et intention" className="grid grid-cols-2 items-start gap-3 px-4 py-3">
        <ZoneQuiGrandit id="notes-demande" label="Demande initiale"
          value={saisie.demande} onChange={(e) => saisir({ demande: e.target.value })}
          aide={demandeReprise ? 'Reprise de la séance précédente.' : undefined} />
        <ZoneQuiGrandit id="notes-intention" label="Intention de la séance"
          value={saisie.intention} onChange={(e) => saisir({ intention: e.target.value })} />
      </Carte>

      <Carte as="section" id="notes" aria-label="Notes de la séance" className="scroll-mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-bord px-4 py-2.5">
          <TitreCarte className="flex-1">Notes</TitreCarte>
          <span role="status" aria-live="polite" className="text-secondaire text-second">{ETATS[etat]}</span>
          {questionnaireAAjouter && (
            <Bouton taille="petit" intention="borde" onClick={() => saisir({ texte: insererSousTitre(texte, 'Questionnaire', notes.questionnaire!) })}>Ajouter le questionnaire</Bouton>
          )}
          {sms && <Bouton taille="petit" intention="borde" onClick={copier}>{copie ? 'Copiée' : 'Copier la réponse SMS'}</Bouton>}
        </div>
        <MarkdownToolbar className="border-b border-bord" />
        <RichTextarea id="notes-seance" ariaLabel="Notes de la séance" value={texte} onChange={(v) => saisir({ texte: v })} className="w-full min-h-[320px] px-4 py-3 text-champ-tel" placeholder="Les notes de la séance…" />
        {notes.modele !== '' && <p className="border-t border-bord px-4 py-2 text-secondaire text-second">Les titres sont proposés : gardez-les ou effacez-les.</p>}
        {refus && (
          <div role="alert" className="flex flex-wrap items-center gap-2 border-t border-bord px-4 py-2.5 text-secondaire text-sens-erreur">
            <span>{refus}</span>
            {etat === 'echec' && <Bouton taille="petit" intention="borde" onClick={() => { void enregistrer(); }}>Réessayer</Bouton>}
            {etat === 'conflit' && <span>Copiez votre texte avant de recharger la page, pour ne pas le perdre.</span>}
          </div>
        )}
      </Carte>

      {notes.importNotion && (
        <Carte className="px-4 py-3">
          <Repliable titre="Copie reprise de l’ancien outil" resume="en lecture seule">
            <p className="whitespace-pre-wrap text-secondaire text-second">{notes.importNotion}</p>
          </Repliable>
        </Carte>
      )}
    </div>
  );
};

// ─── La séance ──────────────────────────────────────────────────────────────

/**
 * L'écran se redessine à l'instant où la séance commence, puis à celui où elle finit : ouvert avant,
 * il propose « Terminer » sans qu'on ait à le recharger. Une veille du téléphone suspend les
 * minuteurs, d'où la relecture au retour.
 */
const useMoments = (instants: number[]) => {
  const [, redessiner] = useState(0);
  const cle = instants.join(' ');
  useEffect(() => {
    const battre = () => redessiner((n) => n + 1);
    const minuteurs = cle.split(' ').map(Number).map((t) => t - Date.now()).filter((d) => d > 0 && d < 24 * 3_600_000)
      .map((d) => setTimeout(battre, d + 500));
    const retour = () => { if (document.visibilityState === 'visible') battre(); };
    document.addEventListener('visibilitychange', retour);
    return () => { minuteurs.forEach(clearTimeout); document.removeEventListener('visibilitychange', retour); };
  }, [cle]);
};

/** L'état du rendez-vous et l'argent attendu, une pastille chacun ; ce qui est réglé ou offert ne se répète pas ailleurs. */
const Pastilles: React.FC<{ s: SeanceDetaillee; commencee: boolean; finie: boolean }> = ({ s, commencee, finie }) => {
  const attendue = resteAPayer(s);
  const terminee = s.statut === 'realisee' || s.statut === 'absent';
  return (
    <>
      {s.statut === 'prevue' && finie ? <Pastille ton="alerte">Passée, restée « prévue »</Pastille>
        : s.statut === 'prevue' && commencee ? <Pastille signe="○">En cours</Pastille>
          : s.statut === 'prevue' ? <Pastille signe="○">Prévue</Pastille>
            : s.statut === 'realisee' ? <Pastille ton="succes">Réalisée</Pastille>
              : s.statut === 'absent' ? <Pastille ton="erreur">Absente</Pastille>
                : <Pastille ton="erreur">Annulée</Pastille>}
      {s.listeNoire && s.personne.clientId && (
        <a href={`#clients/${encodeURIComponent(s.personne.clientId)}`} className={`rounded-controle ${FOCUS}`}><Pastille ton="erreur">Liste noire</Pastille></a>
      )}
      {s.statut === 'absent' && attendue ? <Pastille ton="erreur">À régulariser avant toute nouvelle séance</Pastille>
        : attendue && (finie || terminee) ? <Pastille ton="alerte">À encaisser</Pastille>
          : attendue ? <Pastille signe="">{sommeAttendue(s)}{s.modePaiement ? '' : ' à payer'}</Pastille>
            : s.etatPaiement === 'payee' ? <Pastille ton="succes">Payée</Pastille>
              : s.etatPaiement === 'offerte' ? <Pastille signe="">Offerte</Pastille> : null}
    </>
  );
};

/**
 * Une séance (SPEC §15.4, écart du 25/12/2026). Un seul écran, le même sur l'ordinateur et sur
 * l'iPhone : les notes au centre, ce qu'on lit avant et ce qu'on fait du rendez-vous à droite —
 * ou au-dessus, sur l'iPhone. Un entretien préalable montre en plus la provenance et ce qui manque
 * à la fiche. « Terminer » n'apparaît qu'une fois la séance commencée.
 */
export const SeanceView: React.FC<{ id: string }> = ({ id }) => {
  const lecture = useLecture(() => Clients.lireSeance(id), [id], `seance:${id}`);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [fenetre, setFenetre] = useState<null | 'deplacer' | 'ajouter' | 'annuler' | 'terminer' | 'absence' | 'completer'>(null);
  // Lot 07 : « Prévenir la personne », cochée par défaut, à chaque ouverture de la confirmation.
  const [prevenirAnnulation, setPrevenirAnnulation] = useState(true);
  // Le motif de l'annulation (16/12/2026), saisi dans la confirmation.
  const [motifAnnulation, setMotifAnnulation] = useState('');
  const lue = lecture.phase === 'prete' ? lecture.donnees : null;
  const entretien = lue?.nature === 'rencontre';
  const aCompleter = useFicheACompleter(entretien ? lue?.personne.clientId ?? null : null);
  useMoments(lue ? [Date.parse(lue.debut), Date.parse(lue.fin)] : []);

  if (lecture.phase !== 'prete') return <div className="mx-auto max-w-[1180px] px-4 py-5 md:px-8"><EtatLecture lecture={lecture} /></div>;
  const s = lecture.donnees;
  const commencee = Date.parse(s.debut) <= Date.now();
  const finie = Date.parse(s.fin) <= Date.now();
  const aTerminer = s.statut === 'prevue' && commencee;
  const terminee = s.statut === 'realisee' || s.statut === 'absent';
  const clientId = s.personne.clientId;

  const agir: Agir = async (action) => {
    setEnCours(true);
    setRefus(null);
    try {
      await action();
      await lecture.recharger();
      return true;
    } catch (e) {
      setRefus(messageDe(e));
      return false;
    } finally {
      setEnCours(false);
    }
  };
  const ouvrir = (f: typeof fenetre) => { setRefus(null); setFenetre(f); };
  const ouvrirAnnulation = () => { setPrevenirAnnulation(true); setMotifAnnulation(''); ouvrir('annuler'); };

  const typeLibelle = s.type?.libelle ?? s.libelleImporte ?? 'Type inconnu';
  const telephone = s.contact?.telephone ?? null;
  const email = s.contact?.email ?? null;
  const manque = aCompleter.lu ? manqueDe(aCompleter.lu.fiche, aCompleter.lu.confiance) : [];
  const ficheAFinir = !!entretien && manque.length > 0;

  // Le menu de l'iPhone : ce qu'on fait de la séance, puis du rendez-vous, puis ce qui l'annule.
  const groupes: EntreeActions[][] = [
    [
      ...(aTerminer ? [
        { id: 'terminer', libelle: 'Terminer la séance…', onChoisir: () => ouvrir('terminer') },
        { id: 'absence', libelle: 'Noter une absence…', onChoisir: () => ouvrir('absence') },
      ] : []),
      ...(resteAPayer(s) ? [{ id: 'recu', libelle: `Noter les ${montantEnClair(s.montantCentimes)} reçus`, onChoisir: () => void agir(() => Clients.modifierSeance(s.id, champsRecu(s))) }] : []),
    ],
    [
      ...(s.statut === 'prevue' ? [{ id: 'deplacer', libelle: 'Déplacer', onChoisir: () => ouvrir('deplacer') }] : []),
      ...(s.statut === 'annulee' ? [{ id: 'retablir', libelle: 'Remettre à « prévue »', onChoisir: () => void agir(() => Clients.remettreAPrevue(s.id)) }] : []),
      ...(clientId ? [{ id: 'ajouter', libelle: terminee ? 'Poser la séance suivante' : 'Ajouter une séance', onChoisir: () => ouvrir('ajouter') }] : []),
    ],
    s.statut === 'prevue' ? [{ id: 'annuler', libelle: 'Annuler la séance…', ton: 'erreur', onChoisir: ouvrirAnnulation }] : [],
  ];

  const LIEN = `rounded-controle font-semibold text-marque ${FOCUS}`;
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-3 px-4 py-4 font-charte text-courant text-texte md:px-8 md:py-6">
      <div className="flex flex-col gap-2">
        <Bandeau compact
          fil={{ libelle: 'Agenda', href: '#agenda' }}
          nomDansLeFil={`${nomComplet(s.personne)} · ${typeLibelle}`}
          titre={clientId
            ? <a href={`#clients/${encodeURIComponent(clientId)}`} className="underline-offset-4 hover:underline">{nomComplet(s.personne)}<span aria-hidden="true" className="font-normal text-second"> ›</span></a>
            : nomComplet(s.personne)}
          sousTitre={(
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>{typeLibelle} · {jourEnLettres(s.debut)}, <span className="whitespace-nowrap">{heureTexte(s.debut)} – {heureTexte(s.fin)}</span>{s.mode && <> · <span className="whitespace-nowrap">{MODES[s.mode].toLowerCase()}</span></>}</span>
              {(telephone || email) && (
                <span className="flex min-w-0 flex-wrap items-center gap-x-4 max-lg:w-full">
                  {telephone && <a className={`${LIEN} inline-flex min-h-11 items-center whitespace-nowrap lg:min-h-0`} href={lienTel(telephone)}>{telephone}</a>}
                  {email && <a className={`${LIEN} inline-flex min-h-11 min-w-0 items-center lg:min-h-0`} href={`mailto:${email}`}><EmailCoupable email={email} /></a>}
                </span>
              )}
            </div>
          )}
          actions={<>
            {aTerminer && <Bouton onClick={() => ouvrir('terminer')}><span className="lg:hidden">Terminer</span><span className="max-lg:hidden">Terminer la séance</span></Bouton>}
            <MenuActions className="lg:hidden" libelle="Autres actions" groupes={groupes} />
          </>}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <Pastilles s={s} commencee={commencee} finie={finie} />
          {entretien && <Secondaire className="max-lg:order-last max-lg:w-full lg:pl-1.5">{s.provenance ? `Venue par ${s.provenance}` : 'Provenance inconnue'}</Secondaire>}
          <Action className="ml-auto lg:hidden" onClick={() => document.getElementById('notes')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Notes ↓</Action>
        </div>
        {refus && fenetre !== 'terminer' && fenetre !== 'absence' && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      </div>

      {s.effaceeDeLAgenda && (
        <Carte as="div" className="!border-sens-alerte !bg-sens-alerte-fond">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 text-sens-alerte">
            <span className="min-w-0 flex-1 basis-64">
              <span className="block font-semibold">! Effacée de Google Agenda</span>
              <span className="block text-secondaire">La séance est toujours prévue ici, et la personne n’a pas été prévenue.</span>
            </span>
            <Bouton intention="borde" className="!border-sens-alerte !text-sens-alerte" disabled={enCours} onClick={ouvrirAnnulation}>Annuler la séance…</Bouton>
            <Bouton intention="borde" className="!border-sens-alerte !text-sens-alerte" disabled={enCours} onClick={() => void agir(() => Clients.remettreDansLAgenda(s.id))}>Remettre dans l’agenda</Bouton>
          </div>
        </Carte>
      )}

      {/* Le code suit l'ordre de l'iPhone ; sur l'ordinateur, le premier et le dernier groupe
          passent dans la colonne de droite, les notes à gauche sur toute la hauteur. */}
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr] lg:gap-x-5 lg:gap-y-4">
        <div className="grid min-w-0 grid-cols-2 gap-3 lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-4">
          <div className={ficheAFinir ? 'max-lg:contents' : 'col-span-2'}>
            <RendezVous s={s} finie={finie} enCours={enCours} agir={agir} moitie={ficheAFinir}
              onDeplacer={() => ouvrir('deplacer')} onCorriger={() => ouvrir('terminer')} onAnnuler={ouvrirAnnulation} onAjouter={() => ouvrir('ajouter')} />
          </div>
          {ficheAFinir && (
            <Bloc moitie titre="Fiche à compléter"
              action={<Action onClick={() => ouvrir('completer')}>Compléter</Action>}>
              <Secondaire>{manqueEnClair(manque)}</Secondaire>
            </Bloc>
          )}
          {(s.statut === 'annulee' || s.statut === 'absent') && <CarteMotif s={s} enCours={enCours} agir={agir} />}
          <CarteQuestionnaire s={s} />
          {s.precedente && <DerniereFois id={s.precedente.id} debut={s.precedente.debut} />}
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:gap-4">
          <NotesDeSeance id={id} />
          {/* SPEC §16 : déposer l'enregistrement, relire le résumé proposé. */}
          <CarteEnregistrement seanceId={id} dansLesNotes={entretien ? 'Entretien' : undefined} />
        </div>

        <div className="min-w-0 lg:col-start-2 lg:row-start-2">
          <ReglagesDeLaSeance s={s} enCours={enCours} agir={agir} onAnnuler={ouvrirAnnulation} onRefus={setRefus} />
        </div>
      </div>

      {(fenetre === 'terminer' || fenetre === 'absence') && (
        <FenetreTerminer s={s} absence={fenetre === 'absence'} enCours={enCours} refus={refus} agir={agir}
          onFermer={() => ouvrir(null)} onSuivante={() => ouvrir('ajouter')} />
      )}
      {fenetre === 'completer' && aCompleter.lu && (
        <FenetreCompleter fiche={aCompleter.lu.fiche} confiance={aCompleter.lu.confiance}
          onFermer={() => { ouvrir(null); void aCompleter.relire(); void lecture.recharger(); }} />
      )}
      {fenetre === 'deplacer' && (
        <PoserRendezVous deplacer={s} onFermer={() => ouvrir(null)}
          onPose={() => { ouvrir(null); void lecture.recharger(); }} />
      )}
      {fenetre === 'ajouter' && clientId && (
        // Une semaine plus tard, même heure, même type ; après un entretien, une séance et non un autre entretien.
        <PoserRendezVous
          fiche={{ id: clientId, prenom: s.personne.prenom ?? '', nom: s.personne.nom ?? '' }}
          date={septJoursApres(s.debut)} heureInitiale={heure(s.debut)} typeInitial={entretien ? undefined : s.type?.id}
          onFermer={() => ouvrir(null)}
          onPose={(nouvelle) => { ouvrir(null); aller(`agenda/${encodeURIComponent(nouvelle)}`); }}
        />
      )}

      <Fenetre ouverte={fenetre === 'annuler'} titre="Annuler cette séance ?" onFermer={() => ouvrir(null)}
        actions={<>
          <Bouton intention="souligne" onClick={() => ouvrir(null)}>Garder la séance</Bouton>
          <Bouton onClick={() => { ouvrir(null); void agir(() => Clients.annulerSeance(id, prevenirAnnulation, motifAnnulation.trim() || null)); }}>Annuler la séance</Bouton>
        </>}>
        <div className="flex flex-col gap-3">
          <p>Elle reste dans l’histoire de la fiche, et son créneau se libère.</p>
          <ZoneTexte id="annulation-motif" label="Motif (facultatif)" rows={2} className="[&_textarea]:min-h-0"
            value={motifAnnulation} onChange={(e) => setMotifAnnulation(e.target.value)} placeholder="Pourquoi la séance est annulée" />
          <label className="flex min-h-11 items-center gap-3 md:min-h-10">
            <input type="checkbox" className="size-[18px] accent-[var(--marque)]" checked={prevenirAnnulation} onChange={(e) => setPrevenirAnnulation(e.target.checked)} />
            Prévenir la personne (e-mail et SMS)
          </label>
        </div>
      </Fenetre>
    </div>
  );
};

export default SeanceView;
