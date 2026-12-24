/**
 * Une séance (SPEC §15.4 ; refonte de la console, lot 4). Les notes — un seul
 * texte Markdown, pré-rempli de quelques titres, enregistré pendant la frappe —
 * puis l'écran qui change selon le moment (voir `SeanceView`, plus bas).
 *
 * Le statut passe par la décision qui lui revient : annuler et remettre à
 * « prévue » ont leurs routes ; réalisée et absent, une simple modification.
 */
import { Bandeau } from '../charte/bandeau';
import { duree as dureeEnClair, montant as montantEnClair } from '../../lib/format';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bouton, Carte, Champ, Choix, Etiquette, Fenetre, FOCUS, Pastille, Repliable, Secondaire, TitreCarte, TitreEcran, ZoneTexte } from '../charte';
import { aLeTitre, EVENEMENT_AJOUT_NOTES, insererSousTitre, sousUnTitre, type AjoutNotes } from '../../lib/notes';
import { Markdown } from '../ui';
import * as Clients from '../../services/clientsService';
import { ErreurClients } from '../../services/clientsService';
import type { EtatPaiement, ModeReglement, NotesSeance, SeanceDetaillee, StatutSeance } from '../../types-clients';
import { RichTextarea } from '../RichTextarea';
import { MarkdownToolbar } from '../MarkdownToolbar';
import { PoserRendezVous } from './PoserRendezVous';
import { CarteEnregistrement } from './Enregistrement';
import {
  aller, centimesDepuis, euros, EtatLecture, heure, heureTexte, jourDe, jourEnLettres, messageDe,
  MODES, nomComplet, PAIEMENTS, REGLEMENTS, STATUTS, useGardeSaisie, useLecture,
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

const NATURES: Record<string, string> = { creee: 'Créée', deplacee: 'Déplacée', annulee: 'Annulée', retablie: 'Remise à « prévue »' };
/**
 * La facture brouillon dans Qonto (décision du 29/11/2026) : un bouton tant
 * qu'il n'y en a pas, puis la trace. Florent la relit et l'envoie depuis Qonto ;
 * hors production, elle part dans le bac à sable, et l'écran le dit.
 */
const CarteFacture: React.FC<{ s: SeanceDetaillee; enCours: boolean; agir: (action: () => Promise<unknown>) => Promise<boolean> }> = ({ s, enCours, agir }) => {
  const [bacASable, setBacASable] = useState(false);
  const creer = () => void agir(async () => { const r = await Clients.creerFactureSeance(s.id); setBacASable(r.bacASable); });
  return (
    <Carte className="flex flex-col gap-2 px-4 py-3">
      <TitreCarte>Facture</TitreCarte>
      {s.facture?.etat === 'creee' ? (
        <>
          <div><Pastille ton="succes">{s.facture.numero ? `Brouillon n° ${s.facture.numero}` : 'Brouillon créé'}</Pastille></div>
          <Secondaire>
            {s.facture.creeeLe ? <>Créé dans Qonto le {jourEnLettres(s.facture.creeeLe)}. </> : <>Dans Qonto. </>}
            À relire et envoyer depuis Qonto.{bacASable ? ' Bac à sable : ce n’est pas le vrai compte.' : ''}
          </Secondaire>
        </>
      ) : s.facture?.etat === 'en_cours' ? (
        <>
          <Secondaire>Qonto n’a pas encore répondu. Si rien n’apparaît dans deux minutes, vous pourrez réessayer : vérifiez d’abord dans Qonto qu’aucun brouillon n’y est déjà.</Secondaire>
          <Bouton taille="petit" intention="borde" className="self-start" disabled={enCours} onClick={creer}>Réessayer</Bouton>
        </>
      ) : (
        <>
          <Secondaire>Un brouillon dans Qonto, {montantEnClair(s.montantCentimes)} TTC, à relire et envoyer depuis Qonto.</Secondaire>
          <Bouton taille="petit" className="self-start" disabled={enCours} onClick={creer}>Créer la facture brouillon</Bouton>
        </>
      )}
    </Carte>
  );
};

const EN_LIGNE: Record<string, { libelle: string; ton?: 'succes' | 'alerte' }> = {
  reussi: { libelle: 'Payée en ligne', ton: 'succes' },
  cree: { libelle: 'Paiement en ligne commencé' },
  echoue: { libelle: 'Paiement en ligne manqué', ton: 'alerte' },
  rembourse: { libelle: 'Paiement en ligne remboursé' },
};

/**
 * Le paiement en ligne (SPEC §14.6.6) : le lien à copier dans un message —
 * il ne paie que cette séance, à son montant du moment — et ce que la dernière
 * tentative est devenue. La séance ne passe « payée » que lorsque gestion a fait
 * vérifier le paiement chez Stancer.
 */
const CartePaiementEnLigne: React.FC<{ s: SeanceDetaillee; enCours: boolean; agir: (action: () => Promise<unknown>) => Promise<boolean> }> = ({ s, enCours, agir }) => {
  const [copie, setCopie] = useState<string | null>(null);
  const payable = s.montantCentimes > 0 && (s.etatPaiement === 'a_payer' || s.etatPaiement === 'attente_especes') && s.statut !== 'annulee';
  const copier = () => void agir(async () => {
    const { lien } = await Clients.lienPaiementSeance(s.id);
    // Le presse-papiers peut être refusé (onglet en arrière-plan) : le lien s'affiche alors à sélectionner.
    try { await navigator.clipboard.writeText(lien); setCopie('copie'); } catch { setCopie(lien); }
  });
  const p = s.paiementEnLigne;
  return (
    <Carte className="flex flex-col gap-2 px-4 py-3">
      <TitreCarte>Paiement en ligne</TitreCarte>
      {p && (
        <div className="flex flex-wrap items-center gap-2">
          <Pastille ton={EN_LIGNE[p.statut]?.ton}>{EN_LIGNE[p.statut]?.libelle ?? p.statut}</Pastille>
          <Secondaire>{p.prestataire === 'stancer' ? 'Stancer' : 'Stripe'}{p.le ? `, le ${jourEnLettres(p.le)}` : ''}</Secondaire>
        </div>
      )}
      {payable && (
        <>
          <Secondaire>Un lien à envoyer à la personne : il ne paie que cette séance, {montantEnClair(s.montantCentimes)}, et vaut deux mois.</Secondaire>
          <Bouton taille="petit" intention="borde" className="self-start" disabled={enCours} onClick={copier}>Copier le lien de paiement</Bouton>
          {copie === 'copie' && <Secondaire>Lien copié.</Secondaire>}
          {copie && copie !== 'copie' && <Champ id="seance-lien-paiement" label="Lien de paiement" value={copie} readOnly onFocus={(e) => e.currentTarget.select()} />}
        </>
      )}
    </Carte>
  );
};

/**
 * Le motif d'une séance annulée ou manquée (16/12/2026) : un commentaire libre,
 * saisi à l'annulation ou ici, et modifiable.
 */
const CarteMotif: React.FC<{ s: SeanceDetaillee; enCours: boolean; agir: (action: () => Promise<unknown>) => Promise<boolean> }> = ({ s, enCours, agir }) => {
  const [saisie, setSaisie] = useState<string | null>(null);
  const titre = s.statut === 'absent' ? 'Motif de l’absence' : 'Motif de l’annulation';
  return (
    <Carte className="flex flex-col gap-2 px-4 py-3">
      <TitreCarte>{titre}</TitreCarte>
      {saisie === null ? (
        <>
          {s.motif ? <p className="whitespace-pre-wrap">{s.motif}</p> : <Secondaire>Aucun motif.</Secondaire>}
          <Bouton taille="petit" intention="borde" className="self-start" onClick={() => setSaisie(s.motif ?? '')}>{s.motif ? 'Modifier' : 'Ajouter un motif'}</Bouton>
        </>
      ) : (
        <>
          <ZoneTexte id="seance-motif" label={titre} masquerLabel rows={3} value={saisie} onChange={(e) => setSaisie(e.target.value)} autoFocus />
          <div className="flex gap-2">
            <Bouton taille="petit" disabled={enCours}
              onClick={() => void agir(() => Clients.modifierSeance(s.id, { motif: saisie.trim() || null })).then((ok) => { if (ok) setSaisie(null); })}>Enregistrer</Bouton>
            <Bouton taille="petit" intention="souligne" onClick={() => setSaisie(null)}>Annuler</Bouton>
          </div>
        </>
      )}
    </Carte>
  );
};

const PAR: Record<string, string> = { florent: 'par Florent', personne: 'par la personne', import: 'à l’import' };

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
    <div className="flex flex-col gap-4">
      {notes.reponses.length > 0 && (
        <Carte as="section" aria-label="Réponses données à la réservation" className="flex flex-col gap-2 px-4 py-3">
          <TitreCarte>Réponses données à la réservation</TitreCarte>
          <dl className="flex flex-col gap-2">
            {notes.reponses.map((r) => (
              <div key={r.rang}>
                <dt className="text-secondaire text-second">{r.question}</dt>
                <dd className="whitespace-pre-wrap">{r.reponse || '—'}</dd>
              </div>
            ))}
          </dl>
        </Carte>
      )}

      <Carte as="section" aria-label="Notes de la séance" className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-bord px-4 py-2.5">
          <TitreCarte className="flex-1">Notes</TitreCarte>
          <span role="status" aria-live="polite" className="text-secondaire text-second">{ETATS[etat]}</span>
          {questionnaireAAjouter && (
            <Bouton taille="petit" intention="borde" onClick={() => saisir({ texte: insererSousTitre(texte, 'Questionnaire', notes.questionnaire!) })}>Ajouter le questionnaire</Bouton>
          )}
          {sms && <Bouton taille="petit" intention="borde" onClick={copier}>{copie ? 'Copiée' : 'Copier la réponse SMS'}</Bouton>}
        </div>
        <div className="grid gap-3 border-b border-bord px-4 py-3 md:grid-cols-2">
          <ZoneTexte id="notes-demande" label="Demande initiale" rows={2} className="[&_textarea]:min-h-0"
            value={saisie.demande} onChange={(e) => saisir({ demande: e.target.value })}
            aide={demandeReprise ? 'Reprise de la séance précédente.' : undefined} />
          <ZoneTexte id="notes-intention" label="Intention de la séance" rows={2} className="[&_textarea]:min-h-0"
            value={saisie.intention} onChange={(e) => saisir({ intention: e.target.value })} />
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

// ─── La dernière fois ───────────────────────────────────────────────────────

/** Les notes de la séance précédente, lues à l'ouverture seulement : repliées, elles ne coûtent rien. */
const DerniereFois: React.FC<{ id: string; debut: string }> = ({ id, debut }) => {
  const [notes, setNotes] = useState<string | null | undefined>(undefined);
  const [refus, setRefus] = useState<string | null>(null);
  const ouvrir = (e: React.SyntheticEvent<HTMLElement>) => {
    if (!(e.currentTarget as HTMLDetailsElement).open || notes !== undefined) return;
    Clients.lireNotesSeance(id)
      .then((n) => setNotes(n.texte ?? n.importNotion ?? null))
      .catch((err) => setRefus(messageDe(err)));
  };
  return (
    <Carte className="px-4 py-3">
      <details onToggle={ouvrir} className="group">
        <summary className={`flex min-h-11 cursor-pointer list-none items-center gap-2 md:min-h-10 [&::-webkit-details-marker]:hidden ${FOCUS}`}>
          <span aria-hidden="true" className="mx-1 size-[7px] flex-none -rotate-45 border-b-[1.6px] border-r-[1.6px] border-second transition-transform duration-[var(--duree)] group-open:rotate-45" />
          <span className="font-semibold">La dernière fois</span>
          <span className="truncate text-secondaire text-second">· {jourEnLettres(debut)}</span>
        </summary>
        <div className="pt-2">
          {refus ? <p className="text-secondaire text-sens-erreur">{refus}</p>
            : notes === undefined ? <p className="text-secondaire text-second">Lecture des notes…</p>
              : notes === null ? <p className="text-secondaire text-second">Pas de notes pour cette séance.</p>
                : <Markdown texte={notes} />}
          <a href={`#agenda/${encodeURIComponent(id)}`} className="mt-2 inline-block text-secondaire font-semibold text-marque underline-offset-[3px] hover:underline">Ouvrir cette séance</a>
        </div>
      </details>
    </Carte>
  );
};

// ─── Terminer la séance ─────────────────────────────────────────────────────

/** Sept jours plus tard, même heure : la date du suivant, `AAAA-MM-JJ`. */
const septJoursApres = (iso: string) => {
  const d = new Date(`${jourDe(iso)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  return d.toISOString().slice(0, 10);
};

/**
 * Trois gestes, dans l'ordre (03, §3.2) : réalisée (ou absente), puis
 * l'encaissement demandé explicitement, puis « Poser le suivant », pré-rempli.
 * Une absence reste à payer, en rouge : tant qu'elle n'est pas réglée,
 * Florent ne reprend pas la personne (décision du 28/11/2026).
 */
const Terminer: React.FC<{
  s: SeanceDetaillee; enCours: boolean; agir: (a: () => Promise<unknown>) => Promise<boolean>; onSuivant: () => void;
}> = ({ s, enCours, agir, onSuivant }) => {
  const [reporte, setReporte] = useState(false);
  const etape1 = s.statut === 'realisee' || s.statut === 'absent';
  const etape2 = etape1 && (s.etatPaiement !== 'a_payer' || reporte);
  const Numero: React.FC<{ fait: boolean; n: number }> = ({ fait, n }) => (
    <span aria-hidden="true" className={`flex size-6 flex-none items-center justify-center rounded-full border text-etiquette font-semibold ${fait ? 'border-sens-succes bg-sens-succes-fond text-sens-succes' : 'border-bord text-second'}`}>{fait ? '✓' : n}</span>
  );
  return (
    <Carte as="section" aria-label="Terminer la séance" id="terminer" className="overflow-hidden">
      <div className="px-4 py-3">
        <TitreCarte>Terminer la séance</TitreCarte>
        <Secondaire>Trois gestes, dans l’ordre. Chacun s’ouvre quand le précédent est fait.</Secondaire>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-bord px-4 py-3">
        <Numero fait={etape1} n={1} />
        {etape1 ? (
          <>
            <span className="flex-1">{s.statut === 'absent' ? 'Personne absente' : 'Séance réalisée'}</span>
            <Bouton taille="petit" intention="souligne" disabled={enCours} onClick={() => void agir(() => Clients.remettreAPrevue(s.id))}>Revenir</Bouton>
          </>
        ) : (
          <>
            <span className="flex-1">La séance a-t-elle eu lieu ?</span>
            <Bouton taille="petit" disabled={enCours} onClick={() => void agir(() => Clients.modifierSeance(s.id, { statut: 'realisee' }))}>Séance réalisée</Bouton>
            <Bouton taille="petit" intention="borde" disabled={enCours} onClick={() => void agir(() => Clients.modifierSeance(s.id, { statut: 'absent' }))}>Absente</Bouton>
          </>
        )}
      </div>
      <div className={`flex flex-col gap-2 border-t border-bord px-4 py-3 ${etape1 ? '' : 'opacity-50'}`}>
        <div className="flex items-center gap-3">
          <Numero fait={etape2} n={2} />
          <span className="flex-1">Encaissement{s.etatPaiement === 'offerte' && s.montantCentimes === 0 ? '' : ` · ${montantEnClair(s.montantCentimes)}`}</span>
          {etape2 && <span className="text-secondaire text-second">{PAIEMENTS[s.etatPaiement].libelle}</span>}
        </div>
        {etape1 && !etape2 && (
          <div className="flex flex-wrap gap-2 pl-9">
            <Bouton taille="petit" disabled={enCours} onClick={() => void agir(() => Clients.modifierSeance(s.id, { etatPaiement: 'payee' }))}>Payée maintenant</Bouton>
            <Bouton taille="petit" intention="borde" disabled={enCours} onClick={() => void agir(() => Clients.modifierSeance(s.id, { etatPaiement: 'attente_especes' }))}>En attente d’espèces</Bouton>
            {s.statut !== 'absent' && <Bouton taille="petit" intention="borde" disabled={enCours} onClick={() => void agir(() => Clients.modifierSeance(s.id, { etatPaiement: 'offerte' }))}>Offerte</Bouton>}
            <Bouton taille="petit" intention="souligne" onClick={() => setReporte(true)}>Pas encore payée : à encaisser</Bouton>
          </div>
        )}
      </div>
      <div className={`flex flex-wrap items-center gap-3 border-t border-bord px-4 py-3 ${etape2 ? '' : 'opacity-50'}`}>
        <Numero fait={false} n={3} />
        <span className="min-w-0 flex-1">
          <span className="block">Poser le suivant</span>
          <span className="block text-secondaire text-second">{jourEnLettres(`${septJoursApres(s.debut)}T12:00:00+01:00`)}, {heureTexte(s.debut)} · même type</span>
        </span>
        <Bouton taille="petit" intention={etape2 ? 'plein' : 'borde'} disabled={!etape2 || !s.personne.clientId} onClick={onSuivant}>Poser le suivant</Bouton>
      </div>
    </Carte>
  );
};

// ─── La séance ──────────────────────────────────────────────────────────────

const QUESTIONNAIRE: Record<'relu' | 'non_relu' | 'pas_recu', { ton: 'succes' | 'alerte' | 'neutre'; libelle: string }> = {
  relu: { ton: 'succes', libelle: 'Relu' },
  non_relu: { ton: 'alerte', libelle: 'Non relu' },
  pas_recu: { ton: 'neutre', libelle: 'Pas reçu' },
};

const LIEUX: Record<string, string> = { sur_place: 'en séance, à Villefranche-de-Lauragais', visio: 'en visio', appel: 'au téléphone' };

type Decision = null | 'annuler';

/**
 * Une séance (SPEC §15.4 ; refonte, lot 4 — maquettes Seance, SeanceEntretien,
 * SeanceApres). L'écran change selon le moment : AVANT (la séance à venir),
 * ENTRETIEN (un entretien préalable : la provenance en tête, « Compléter la
 * fiche »), APRÈS (une séance passée à clore : « Terminer la séance »). Les
 * notes, un seul texte Markdown enregistré pendant la frappe, sont au centre.
 */
export const SeanceView: React.FC<{ id: string }> = ({ id }) => {
  const lecture = useLecture(() => Clients.lireSeance(id), [id], `seance:${id}`);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [decision, setDecision] = useState<Decision>(null);
  // Lot 07 : « Prévenir la personne », cochée par défaut, à chaque ouverture de la confirmation.
  const [prevenirAnnulation, setPrevenirAnnulation] = useState(true);
  // Le motif de l'annulation (16/12/2026), saisi dans la confirmation.
  const [motifAnnulation, setMotifAnnulation] = useState('');
  const [fenetre, setFenetre] = useState<null | 'deplacer' | 'suivant'>(null);
  const [montant, setMontant] = useState<string | null>(null);
  // « Terminer la séance » reste à l'écran une fois ouvert : encaisser la fait sortir du moment
  // « après », mais « Poser le suivant » doit rester à portée.
  const [terminerVu, setTerminerVu] = useState(false);

  if (lecture.phase !== 'prete') return <div className="mx-auto max-w-[1180px] px-4 py-5 md:px-8"><EtatLecture lecture={lecture} /></div>;
  const s = lecture.donnees;
  const maintenant = Date.now();
  const passee = Date.parse(s.fin) <= maintenant;
  const entretien = s.nature === 'rencontre';
  const apres = passee && (s.statut === 'prevue' || ((s.statut === 'realisee' || s.statut === 'absent') && s.etatPaiement === 'a_payer'));
  if (apres && !terminerVu) setTerminerVu(true);
  const terminer = apres || terminerVu;
  const dette = s.statut === 'absent' && (s.etatPaiement === 'a_payer' || s.etatPaiement === 'attente_especes');

  const agir = async (action: () => Promise<unknown>) => {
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

  const changerStatut = (statut: StatutSeance) => {
    if (statut === s.statut) return;
    if (statut === 'annulee') { setPrevenirAnnulation(true); setMotifAnnulation(''); setDecision('annuler'); return; }
    if (statut === 'prevue') { void agir(() => Clients.remettreAPrevue(id)); return; }
    void agir(() => Clients.modifierSeance(id, { statut }));
  };

  const typeLibelle = s.type?.libelle ?? s.libelleImporte ?? 'Type inconnu';
  const offerteSansMontant = s.etatPaiement === 'offerte' && s.montantCentimes === 0;
  const resume = [dureeEnClair(s.dureeMin), s.mode ? MODES[s.mode].toLowerCase() : null, montantEnClair(s.montantCentimes),
    s.modePaiement ? REGLEMENTS[s.modePaiement].toLowerCase() : null].filter(Boolean).join(' · ');

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-5 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      {/* Le haut de l'écran (§1.4, 17/12/2026) : le fil dans la barre fine ; le nom et le type,
          le jour et l'heure dessous, les actions à droite. */}
      <Bandeau
        fil={{ libelle: 'Agenda', href: '#agenda' }}
        nomDansLeFil={`${nomComplet(s.personne)} · ${typeLibelle}`}
        sousTitre={<><span className="first-letter:uppercase inline-block">{jourEnLettres(s.debut)}</span>, {heureTexte(s.debut)} – {heureTexte(s.fin)}{s.mode ? ` · ${LIEUX[s.mode] ?? MODES[s.mode]}` : ''}</>}
        titre={<>
          {s.personne.clientId
            ? <a href={`#clients/${encodeURIComponent(s.personne.clientId)}`} className="underline-offset-4 hover:underline">{nomComplet(s.personne)}</a>
            : nomComplet(s.personne)}
          {' · '}{typeLibelle}
        </>}
        actions={<>
          <details className="relative">
            <summary className={`flex h-11 cursor-pointer list-none items-center rounded-controle bg-doux px-4 font-semibold text-marque hover:bg-doux-survol md:h-10 [&::-webkit-details-marker]:hidden ${FOCUS}`}>Autres actions</summary>
            <div role="menu" className="absolute right-0 z-30 mt-1 flex min-w-[220px] flex-col rounded-carte border border-bord bg-surface p-1 shadow-fenetre">
              {s.statut !== 'prevue' && <Bouton role="menuitem" intention="souligne" className="justify-start" disabled={enCours} onClick={() => void agir(() => Clients.remettreAPrevue(id))}>Remettre à « prévue »</Bouton>}
              {s.statut === 'prevue' && <Bouton role="menuitem" intention="souligne" className="justify-start" onClick={() => { setPrevenirAnnulation(true); setMotifAnnulation(''); setDecision('annuler'); }}>Annuler la séance</Bouton>}
            </div>
          </details>
          {s.statut === 'prevue' && <Bouton intention="borde" onClick={() => setFenetre('deplacer')}>Déplacer</Bouton>}
          {entretien && s.personne.clientId && !apres && (
            <a href={`#clients/${encodeURIComponent(s.personne.clientId)}`} className={`inline-flex h-11 items-center rounded-controle bg-marque px-4 font-semibold text-sur-marque hover:bg-marque-survol md:h-10 ${FOCUS}`}>Compléter la fiche</a>
          )}
          {apres && <Bouton onClick={() => document.getElementById('terminer')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>Terminer la séance</Bouton>}
        </>}
      />

      {entretien && (
        <Carte className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3">
          <Etiquette>D’où vient la personne</Etiquette>
          <span className="font-semibold">{s.provenance ?? 'Provenance inconnue'}</span>
        </Carte>
      )}

      <header>
        <div className="flex flex-wrap items-center gap-1.5">
          {s.statut === 'prevue' && passee ? <Pastille ton="alerte">Passée, restée « prévue »</Pastille>
            : s.statut === 'prevue' ? <Pastille>Prévue</Pastille>
              : s.statut === 'realisee' ? <Pastille ton="succes">Réalisée</Pastille>
                : s.statut === 'absent' ? <Pastille ton="erreur">Absente</Pastille>
                  : <Pastille ton="erreur">Annulée</Pastille>}
          {s.listeNoire && s.personne.clientId && (
            <a href={`#clients/${encodeURIComponent(s.personne.clientId)}`} className={`rounded-controle ${FOCUS}`}><Pastille ton="erreur">Liste noire</Pastille></a>
          )}
          {dette ? <Pastille ton="erreur">À régulariser avant toute nouvelle séance</Pastille>
            : s.etatPaiement === 'payee' ? <Pastille ton="succes">Payée</Pastille>
              : s.etatPaiement === 'offerte' ? <Pastille signe="">Offerte</Pastille>
                : s.etatPaiement === 'annulee' ? null
                  : <Pastille ton="alerte">{PAIEMENTS[s.etatPaiement].libelle}</Pastille>}
          {/* À 0 €, le montant se dit « offert » : la pastille l'a déjà dit. */}
          {!offerteSansMontant && <span className="text-secondaire text-second tabular-nums">{montantEnClair(s.montantCentimes)}</span>}
        </div>
      </header>

      {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-4">
          <NotesDeSeance id={id} />
          {/* SPEC §16 : déposer l'enregistrement, relire le résumé proposé. */}
          <CarteEnregistrement seanceId={id} dansLesNotes={entretien ? 'Entretien' : undefined} />
          <Carte className="px-4 py-3">
            <Repliable titre="Histoire du rendez-vous" resume={`${s.mouvements.length} mouvement${s.mouvements.length > 1 ? 's' : ''}`}>
              <ul className="flex flex-col gap-1.5">
                {s.mouvements.map((m) => (
                  <li key={m.id} className="text-secondaire">
                    <span className="font-semibold">{NATURES[m.nature] ?? m.nature}</span> <span className="text-second">{PAR[m.par] ?? ''}, le {jourEnLettres(m.le)}</span>
                    {m.nature === 'deplacee' && m.ancienDebut && m.nouveauDebut && <span className="text-second"> : {jourEnLettres(m.ancienDebut)} {heureTexte(m.ancienDebut)} → {jourEnLettres(m.nouveauDebut)} {heureTexte(m.nouveauDebut)}</span>}
                  </li>
                ))}
              </ul>
            </Repliable>
          </Carte>
        </div>

        <aside className="flex flex-col gap-4">
          {terminer && <Terminer s={s} enCours={enCours} agir={agir} onSuivant={() => setFenetre('suivant')} />}

          {(s.statut === 'annulee' || s.statut === 'absent') && <CarteMotif s={s} enCours={enCours} agir={agir} />}

          <Carte className="flex flex-col gap-2 px-4 py-3">
            <TitreCarte>Questionnaire de santé</TitreCarte>
            {s.questionnaire
              ? <div><Pastille ton={QUESTIONNAIRE[s.questionnaire].ton}>{QUESTIONNAIRE[s.questionnaire].libelle}</Pastille></div>
              : <Secondaire>Pas demandé pour ce type de séance.</Secondaire>}
            {s.questionnaireId && (
              <a href={`#clients/questionnaire/${encodeURIComponent(s.questionnaireId)}`} className={`inline-flex h-8 items-center self-start rounded-controle border border-marque px-3 text-secondaire font-semibold text-marque hover:bg-actif ${FOCUS}`}>Voir le questionnaire</a>
            )}
          </Carte>

          {s.precedente && <DerniereFois id={s.precedente.id} debut={s.precedente.debut} />}

          {(s.paiementEnLigne || (s.montantCentimes > 0 && (s.etatPaiement === 'a_payer' || s.etatPaiement === 'attente_especes') && s.statut !== 'annulee')) && (
            <CartePaiementEnLigne s={s} enCours={enCours} agir={agir} />
          )}

          {(s.facture || (s.personne.clientId && s.montantCentimes > 0 && s.etatPaiement !== 'offerte' && s.etatPaiement !== 'annulee'
            && (s.etatPaiement === 'payee' || s.statut === 'realisee' || s.statut === 'absent'))) && (
            <CarteFacture s={s} enCours={enCours} agir={agir} />
          )}

          <Carte className="px-4 py-3">
            <Repliable titre="Statut, paiement et montant" resume={resume}>
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-3">
                  <Choix id="seance-statut" label="Statut" value={s.statut} disabled={enCours} onChange={(e) => changerStatut(e.target.value as StatutSeance)}>
                    {(Object.keys(STATUTS) as StatutSeance[]).map((k) => <option key={k} value={k}>{STATUTS[k].libelle}</option>)}
                  </Choix>
                  <Choix id="seance-paiement" label="Paiement" value={s.etatPaiement} disabled={enCours}
                    onChange={(e) => void agir(() => Clients.modifierSeance(id, { etatPaiement: e.target.value as EtatPaiement }))}>
                    {(Object.keys(PAIEMENTS) as EtatPaiement[]).map((k) => <option key={k} value={k}>{PAIEMENTS[k].libelle}</option>)}
                  </Choix>
                </div>
                {s.montantCentimes > 0 && (
                  // Le règlement choisi (16/12/2026) : les espèces mettent la séance « en attente
                  // d'espèces », et la quitter la remet « à payer ». Jamais d'espèces à distance.
                  <Choix id="seance-reglement" label="Règlement choisi" value={s.modePaiement ?? ''} disabled={enCours}
                    onChange={(e) => {
                      const v = (e.target.value || null) as ModeReglement | null;
                      const etat: EtatPaiement | undefined = v === 'especes' && s.etatPaiement === 'a_payer' ? 'attente_especes'
                        : v !== 'especes' && s.etatPaiement === 'attente_especes' ? 'a_payer' : undefined;
                      void agir(() => Clients.modifierSeance(id, { modePaiement: v, ...(etat ? { etatPaiement: etat } : {}) }));
                    }}>
                    <option value="">Pas choisi</option>
                    {(Object.keys(REGLEMENTS) as ModeReglement[]).filter((k) => k !== 'especes' || (s.mode !== 'visio' && s.mode !== 'appel') || s.modePaiement === 'especes')
                      .map((k) => <option key={k} value={k}>{REGLEMENTS[k]}</option>)}
                  </Choix>
                )}
                {montant === null ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-second">Montant</span>
                    <span className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums">{montantEnClair(s.montantCentimes)}</span>
                      <Bouton taille="petit" intention="souligne" onClick={() => setMontant(String(s.montantCentimes / 100))}>Modifier</Bouton>
                    </span>
                  </div>
                ) : (
                  <form className="flex items-end gap-2" onSubmit={(e) => {
                    e.preventDefault();
                    const c = centimesDepuis(montant);
                    if (c === null) { setRefus('Le montant ne se lit pas : un nombre, en euros.'); return; }
                    void agir(() => Clients.modifierSeance(id, { montantCentimes: c })).then((ok) => { if (ok) setMontant(null); });
                  }}>
                    <Champ id="seance-montant" label="Montant (€)" inputMode="decimal" value={montant} autoFocus className="flex-1" onChange={(e) => setMontant(e.target.value)} />
                    <Bouton intention="souligne" onClick={() => setMontant(null)}>Annuler</Bouton>
                    <Bouton type="submit" disabled={enCours}>Enregistrer</Bouton>
                  </form>
                )}
                {s.agendaEtat !== 'ecrit' && <Secondaire>Ce rendez-vous n’est pas écrit dans l’agenda Google.</Secondaire>}
              </div>
            </Repliable>
          </Carte>
        </aside>
      </div>

      {fenetre === 'deplacer' && (
        <PoserRendezVous deplacer={s} onFermer={() => setFenetre(null)}
          onPose={() => { setFenetre(null); void lecture.recharger(); }} />
      )}
      {fenetre === 'suivant' && s.personne.clientId && (
        <PoserRendezVous
          fiche={{ id: s.personne.clientId, prenom: s.personne.prenom ?? '', nom: s.personne.nom ?? '' }}
          date={septJoursApres(s.debut)} heureInitiale={heure(s.debut)} typeInitial={s.type?.id}
          onFermer={() => setFenetre(null)}
          onPose={(nouvelle) => { setFenetre(null); aller(`agenda/${encodeURIComponent(nouvelle)}`); }}
        />
      )}

      <Fenetre ouverte={decision === 'annuler'} titre="Annuler cette séance ?" onFermer={() => setDecision(null)}
        actions={<>
          <Bouton intention="souligne" onClick={() => setDecision(null)}>Garder la séance</Bouton>
          <Bouton onClick={() => { setDecision(null); void agir(() => Clients.annulerSeance(id, prevenirAnnulation, motifAnnulation.trim() || null)); }}>Annuler la séance</Bouton>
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
