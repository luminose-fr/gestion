/**
 * Une fiche (SPEC §15.4 ; mise en page du 25/12/2026). En tête, le nom, le téléphone et l'e-mail,
 * qu'on touche pour appeler ou écrire. À gauche, l'accompagnement : la prochaine séance, celles
 * d'avant, le questionnaire de santé et les stages. À droite, la personne : la note, ce qui manque, les
 * coordonnées. Sur l'iPhone, les mêmes blocs dans l'ordre où l'on s'en sert, les plus courts côte
 * à côte, et le menu « ⋯ » pour appeler, écrire ou ajouter une séance.
 *
 * Un bloc modifié et non enregistré se signale avant de quitter l'écran ;
 * après un refus, la saisie reste en place.
 */
import { Bandeau } from '../charte/bandeau';
import { MenuActions, type EntreeActions } from '../charte/menu';
import { heureListe, jourCourt, montant as montantEnClair } from '../../lib/format';
import React, { useCallback, useEffect, useState } from 'react';
import { lignesAdresse } from '@luminose/pratique';
import { Action, Bouton, Carte, Champ, Fenetre, FOCUS, Pastille, Secondaire, TitreCarte, ZoneTexte } from '../charte';
import * as Clients from '../../services/clientsService';
import type { CommandeDeFiche, Confiance, Fiche, GesteListeNoire, Professionnel, SeanceDeFiche } from '../../types-clients';
import {
  aller, EmailCoupable, EtatLecture, INSCRIPTIONS, jourEnLettres, lienTel, messageDe, MODES, nomComplet,
  REGLEMENTS, useGardeSaisie, useLecture,
} from './commun';
import { accord, ChampsCoordonnees, ChampsEssentiels, ChampsProvenanceLiens, depuisFiche, SAISIE_VIDE, sansInchanges, versRoute, type Choisi, type SaisieFiche } from './champsFiche';
import { Bloc } from './blocs';
import { FenetreCompleter, manqueDe, manqueEnClair } from './FicheACompleter';
import { FenetreProfessionnel } from './FenetreProfessionnel';
import { ChoixFiche, type FicheChoisie } from './ChoixFiche';
import { PoserRendezVous } from './PoserRendezVous';
import { ResumesDeLaFiche } from './Enregistrement';
import { EffacerLaPersonne } from './Effacement';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** Une ligne « libellé : valeur » : la valeur dans une seconde colonne. Vide, elle le dit : « À compléter ». */
const Ligne: React.FC<{ libelle: string; children: React.ReactNode }> = ({ libelle, children }) => (
  <div className="grid grid-cols-[84px_minmax(0,1fr)] lg:grid-cols-[104px_minmax(0,1fr)] gap-3">
    <span className="text-second">{libelle}</span>
    <span className="min-w-0 break-words">{children || <span className="text-secondaire text-second">À compléter</span>}</span>
  </div>
);

/**
 * Un bloc qui se lit, puis se modifie. `enregistrer` lève en cas de refus : le
 * bloc reste en saisie, le message de la route sous les champs. En saisie, un bloc
 * d'une demi-largeur prend toute la largeur de l'iPhone.
 */
const BlocModifiable: React.FC<{
  titre: string;
  /** « Compléter » quand le bloc est vide. */
  geste?: string;
  moitie?: boolean;
  className?: string;
  lecture: React.ReactNode;
  saisie: React.ReactNode;
  modifiee: boolean;
  enEdition: boolean;
  onModifier: () => void;
  onAnnuler: () => void;
  enregistrer: () => Promise<void>;
}> = ({ titre, geste = 'Modifier', moitie, className, lecture, saisie, modifiee, enEdition, onModifier, onAnnuler, enregistrer }) => {
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  useGardeSaisie(enEdition && modifiee);
  const valider = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnCours(true);
    setRefus(null);
    try {
      await enregistrer();
    } catch (err) {
      setRefus(messageDe(err));
    } finally {
      setEnCours(false);
    }
  };
  return (
    <Bloc titre={titre} moitie={moitie && !enEdition} className={cx(className, enEdition && '!border-marque')}
      action={enEdition ? undefined : <Action aria-label={`${geste} : ${titre}`} onClick={onModifier}>{geste}</Action>}>
      {enEdition ? (
        <form onSubmit={valider} className="flex flex-col gap-3 pt-1">
          {saisie}
          {modifiee && <p className="text-secondaire text-sens-alerte">! Modifications non enregistrées.</p>}
          {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
          <div className="flex justify-end gap-2">
            <Bouton intention="souligne" onClick={() => { setRefus(null); onAnnuler(); }}>Annuler</Bouton>
            <Bouton type="submit" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Bouton>
          </div>
        </form>
      ) : lecture}
    </Bloc>
  );
};

const CHAMPS_IDENTITE: (keyof SaisieFiche)[] = ['civilite', 'prenom', 'nom', 'email', 'telephone', 'dateNaissance', 'naissanceApprox', 'anneeNaissanceEstimee', 'profession', 'adresse', 'codePostal', 'ville', 'pays'];
const CHAMPS_PROVENANCE: (keyof SaisieFiche)[] = ['origine', 'motCleGoogleAds'];
const extrait = (s: SaisieFiche, champs: (keyof SaisieFiche)[]) => Object.fromEntries(champs.map((c) => [c, s[c]])) as Partial<SaisieFiche>;
const differe = (a: SaisieFiche, b: SaisieFiche, champs: (keyof SaisieFiche)[]) => champs.some((c) => a[c] !== b[c]);

type Carteid = 'identite' | 'provenance' | 'confiance' | 'notes';

const choisiPro = (f: Fiche): Choisi => (f.viaProfessionnel ? { id: f.viaProfessionnel.id, libelle: f.viaProfessionnel.nom } : null);
const choisiClient = (f: Fiche): Choisi => (f.viaClient ? { id: f.viaClient.id, libelle: nomComplet(f.viaClient) } : null);

const DATE_LONGUE = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** « 34 ans · née le 14 mars 1992 » ; sans civilité, « date de naissance : … » ; sans date, « environ 34 ans » (lot 06, §5.1). */
const ageEnClair = (f: Fiche) => {
  if (f.age === null) return null;
  if (!f.dateNaissance) return `environ ${f.age} ans`;
  const date = DATE_LONGUE.format(Date.parse(`${f.dateNaissance}T12:00:00Z`));
  return `${f.age} ans · ${accord(f.civilite, `née le ${date}`, `né le ${date}`, `date de naissance : ${date}`)}`;
};

const LIEN = `rounded-controle font-semibold text-marque ${FOCUS}`;

const JOUR_MOIS = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' });
/** Deux adresses se comparent sans la casse ni les espaces. */
const plie = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();

/** `lun. 14 déc.`, et l'année à la place du jour de la semaine quand ce n'est pas l'année en cours. */
const JOUR_ANNEE = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short', year: 'numeric' });
const jourDeListe = (iso: string) => (jourEnLettres(iso).match(/\d{4}$/) ? JOUR_ANNEE.format(Date.parse(iso)) : jourCourt(iso));

/**
 * Une ligne de liste, un lien entier. Sur l'iPhone, tout tient sur une ligne : le nom, le détail
 * court, la pastille ; sur l'ordinateur, le détail passe dessous et dit tout.
 */
const LigneDeListe: React.FC<{
  href: string; titre: React.ReactNode; detail?: React.ReactNode; detailCourt?: React.ReactNode; suite?: React.ReactNode; pastille?: React.ReactNode;
}> = ({ href, titre, detail, detailCourt, suite, pastille }) => (
  <li className="border-t border-bord">
    <a href={href} className="flex min-h-11 items-center gap-2 px-4 py-2 outline-none hover:bg-survole focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marque">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-x-2 max-lg:flex-wrap lg:flex-col">
          <span className="font-semibold tabular-nums"><span className="inline-block first-letter:uppercase">{titre}</span></span>
          {detailCourt && <span className="min-w-0 truncate tabular-nums lg:hidden text-secondaire text-second">{detailCourt}</span>}
          {detail && <span className="min-w-0 truncate tabular-nums max-lg:hidden text-secondaire text-second">{detail}</span>}
        </span>
        {suite && <span className="block truncate italic text-secondaire text-second">{suite}</span>}
      </span>
      {pastille}
      <span aria-hidden="true" className="flex-none text-second">›</span>
    </a>
  </li>
);

/** Ce qui se remarque d'une séance passée ; une séance faite et réglée n'a pas de pastille. */
const pastilleDe = (x: SeanceDeFiche): React.ReactNode => {
  const due = x.montantCentimes > 0 && (x.etatPaiement === 'a_payer' || x.etatPaiement === 'attente_especes');
  if (x.statut === 'annulee') return <Pastille signe="×">Annulée</Pastille>;
  if (x.statut === 'absent') return due ? <Pastille ton="erreur">Absente, à régler</Pastille> : <Pastille signe="–">Absente</Pastille>;
  if (x.statut === 'prevue') return Date.parse(x.debut) + x.dureeMin * 60_000 > Date.now() ? <Pastille signe="○">En cours</Pastille> : <Pastille ton="alerte">À terminer</Pastille>;
  return due ? <Pastille ton="alerte">À encaisser</Pastille> : null;
};

const typeDe = (x: SeanceDeFiche) => x.type?.libelle ?? x.libelleImporte ?? 'Type inconnu';
const prixDe = (x: SeanceDeFiche) => (x.etatPaiement === 'offerte' || x.montantCentimes === 0 ? 'offerte' : montantEnClair(x.montantCentimes));

const LigneDeSeance: React.FC<{ x: SeanceDeFiche; aVenir?: boolean }> = ({ x, aVenir }) => (
  <LigneDeListe href={`#agenda/${encodeURIComponent(x.id)}`}
    titre={<>{jourDeListe(x.debut)}<span className="max-lg:hidden"> · {heureListe(x.debut)}</span></>}
    detail={[typeDe(x), x.mode && MODES[x.mode].toLowerCase(), prixDe(x)].filter(Boolean).join(' · ')}
    // Le type ne se dit sur l'iPhone que s'il sort de l'ordinaire.
    detailCourt={[heureListe(x.debut), x.type?.cle === 'seance' ? prixDe(x) : typeDe(x).toLowerCase()].join(' · ')}
    suite={x.motif && (x.statut === 'annulee' || x.statut === 'absent') ? `Motif : ${x.motif}` : null}
    pastille={aVenir ? undefined : pastilleDe(x)} />
);

/**
 * Les commandes de l'Oracle d'une fiche (lot 10, 20/12/2026) : une ligne par commande, qui
 * ouvre la commande. Le bloc n'existe que si la personne a commandé.
 */
const CommandesOracle: React.FC<{ commandes: CommandeDeFiche[]; className?: string }> = ({ commandes, className }) => {
  const total = commandes.reduce((t, c) => t + c.montantCentimes, 0);
  return (
    <Bloc brut titre="Commandes de l’Oracle" className={cx('overflow-hidden', className)}
      action={<Secondaire>{commandes.length} commande{commandes.length > 1 ? 's' : ''} · {montantEnClair(total)}</Secondaire>}>
      <ul>
        {commandes.map((c) => (
          <LigneDeListe key={c.id} href={`#oracle/${encodeURIComponent(c.id)}`} titre={jourDeListe(c.creeeLe)}
            detail={`${c.quantite} exemplaire${c.quantite > 1 ? 's' : ''} · livré à ${c.ville} · ${montantEnClair(c.montantCentimes)}`}
            detailCourt={`${c.quantite} ex. · ${c.ville}`}
            pastille={c.statut === 'expediee' ? <Pastille ton="succes">Expédiée</Pastille> : <Pastille ton="alerte">À expédier</Pastille>} />
        ))}
      </ul>
    </Bloc>
  );
};

// ─── La liste noire (16/12/2026) ────────────────────────────────────────────

const GESTES: Record<GesteListeNoire, { libelle: string; confirmer: string }> = {
  forcer: { libelle: 'Mettre sur la liste noire', confirmer: 'Mettre sur la liste noire' },
  lever: { libelle: 'Lever la liste noire', confirmer: 'Lever' },
  regle: { libelle: 'Revenir à la règle', confirmer: 'Revenir à la règle' },
};

/**
 * La liste noire d'une fiche : son état, pourquoi, et les gestes de Florent.
 * Active, en rouge en tête de la fiche ; sinon, une fenêtre qu'on ouvre depuis « Gérer la
 * fiche » ou le menu « ⋯ » (25/12/2026).
 * La règle : une absence restée à payer bloque la réservation en ligne jusqu'au
 * règlement. « Lever » efface les absences non réglées d'aujourd'hui (une
 * nouvelle compterait), « Mettre sur la liste noire » la force, « Revenir à la
 * règle » défait l'un ou l'autre.
 */
const ListeNoire: React.FC<{ fiche: Fiche; dettes: Fiche['seances']; onChange: () => void }> = ({ fiche, dettes, onChange }) => {
  // Une API d'avant le 16/12/2026 ne dit rien : la règle seule, lue sur les séances.
  const ln = fiche.listeNoire ?? { active: dettes.length > 0, forcee: false, leveeLe: null, motif: null };
  const [geste, setGeste] = useState<GesteListeNoire | 'motif' | null>(null);
  const [motif, setMotif] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const ouvrir = (g: GesteListeNoire | 'motif') => { setGeste(g); setMotif(g === 'regle' ? '' : ln.motif ?? ''); setRefus(null); };
  const valider = async () => {
    if (!geste) return;
    setEnCours(true);
    try {
      await Clients.changerListeNoire(fiche.id, geste === 'motif' ? null : geste, motif.trim() || null);
      setGeste(null);
      onChange();
    } catch (e) { setRefus(e instanceof Error ? e.message : String(e)); } finally { setEnCours(false); }
  };
  const pourquoi = ln.forcee ? 'Mise sur la liste noire par vous.'
    : dettes.length === 1 ? 'Une absence n’est pas réglée.' : `${dettes.length} absences ne sont pas réglées.`;
  const gestes: GesteListeNoire[] = [
    ...(ln.active ? ['lever' as const] : ['forcer' as const]),
    // Revenir à la règle défait un geste : la liste forcée, ou la levée.
    ...(ln.forcee || ln.leveeLe ? ['regle' as const] : []),
  ];
  const contenu = (
    <>
      {ln.active ? (
        <>
          <p className="font-semibold">× Liste noire : ne peut plus réserver en ligne, à régulariser avant toute nouvelle séance.</p>
          <p className="text-secondaire">{pourquoi}{dettes.length > 0 && <> {dettes.map((x) => `${jourEnLettres(x.debut)} (${montantEnClair(x.montantCentimes)})`).join(' · ')}</>}</p>
        </>
      ) : (
        <p>{ln.leveeLe ? `Levée le ${jourEnLettres(ln.leveeLe)} : les absences non réglées d’avant ne comptent plus.` : `${fiche.prenom} n’y est pas. Une absence restée à payer l’y met, jusqu’au règlement : la réservation en ligne lui est alors refusée.`}</p>
      )}
      {ln.motif && geste === null && <p className="text-secondaire"><span className="font-semibold">Motif :</span> <span className="whitespace-pre-wrap">{ln.motif}</span></p>}
      {geste === null ? (
        <div className="flex flex-wrap gap-2">
          {gestes.map((g) => <Bouton key={g} intention="borde" onClick={() => ouvrir(g)}>{GESTES[g].libelle}</Bouton>)}
          {(ln.forcee || ln.leveeLe) && <Bouton intention="souligne" onClick={() => ouvrir('motif')}>{ln.motif ? 'Modifier le motif' : 'Ajouter un motif'}</Bouton>}
        </div>
      ) : (
        <div className="flex flex-col gap-2 text-texte">
          {geste !== 'regle' && (
            <ZoneTexte id="liste-noire-motif" label="Motif (facultatif)" rows={2} className="[&_textarea]:min-h-0" autoFocus
              value={motif} onChange={(e) => setMotif(e.target.value)} />
          )}
          {geste === 'regle' && <Secondaire>Le motif s’efface ; seule la règle décide : une absence restée à payer remet sur la liste.</Secondaire>}
          {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
          <div className="flex gap-2">
            <Bouton disabled={enCours} onClick={() => void valider()}>{geste === 'motif' ? 'Enregistrer' : GESTES[geste].confirmer}</Bouton>
            <Bouton intention="souligne" onClick={() => setGeste(null)}>Annuler</Bouton>
          </div>
        </div>
      )}
    </>
  );
  return ln.active
    ? <Carte as="section" aria-label="Liste noire" role="alert" className="flex flex-col gap-2 !border-sens-erreur !bg-sens-erreur-fond px-4 py-3 text-sens-erreur">{contenu}</Carte>
    : <div className="flex flex-col gap-3">{contenu}</div>;
};

export const FicheView: React.FC<{ id: string }> = ({ id }) => {
  const lecture = useLecture(() => Clients.lireFiche(id), [id]);
  const [edition, setEdition] = useState<Carteid | null>(null);
  const [saisie, setSaisie] = useState<SaisieFiche>(SAISIE_VIDE);
  const [viaPro, setViaPro] = useState<Choisi>(null);
  const [viaClient, setViaClient] = useState<Choisi>(null);
  const [couple, setCouple] = useState<FicheChoisie | null>(null);
  const [professionnels, setProfessionnels] = useState<Professionnel[]>([]);
  const [proOuvert, setProOuvert] = useState<Professionnel | null>(null);
  // `undefined` tant que la route n'a pas répondu : on ne dit pas « à compléter » avant de savoir.
  const [confiance, setConfiance] = useState<Confiance | null | undefined>(undefined);
  const [saisieConfiance, setSaisieConfiance] = useState({ civilite: '', prenom: '', nom: '', telephone: '', email: '' });
  const [note, setNote] = useState<{ texte: string; version: number | null } | null>(null);
  const [saisieNote, setSaisieNote] = useState('');
  const [fenetre, setFenetre] = useState<null | 'ajouter' | 'completer' | 'liste-noire' | 'effacer'>(null);
  const [toutesLesSeances, setToutesLesSeances] = useState(false);

  const fiche = lecture.phase === 'prete' ? lecture.donnees : null;

  // La note et la personne de confiance ont leurs routes (règle 4) : lues à part, après la fiche.
  useEffect(() => {
    if (!fiche) return;
    setSaisie(depuisFiche(fiche));
    setViaPro(choisiPro(fiche));
    setViaClient(choisiClient(fiche));
    setCouple(fiche.couple);
  }, [fiche]);
  useEffect(() => {
    let vivant = true;
    setConfiance(undefined);
    Clients.lireConfiance(id).then((r) => { if (vivant) setConfiance(r.confiance); }).catch(() => {});
    Clients.lireNoteFiche(id).then((n) => { if (vivant) { setNote(n); setSaisieNote(n.texte); } }).catch(() => {});
    Clients.listeProfessionnels().then((r) => { if (vivant) setProfessionnels(r.professionnels); }).catch(() => {});
    return () => { vivant = false; };
  }, [id]);

  const relireConfiance = useCallback(async () => {
    try { setConfiance((await Clients.lireConfiance(id)).confiance); } catch { /* la valeur lue reste affichée */ }
  }, [id]);

  if (!fiche) return <div className="mx-auto max-w-[1180px] px-4 py-5 md:px-8"><EtatLecture lecture={lecture} /></div>;

  const origine = depuisFiche(fiche);
  const changer = (champ: keyof SaisieFiche, valeur: string) => setSaisie((s) => ({ ...s, [champ]: valeur }));
  const terminer = async () => { setEdition(null); await lecture.recharger(); };
  const annuler = () => { setEdition(null); setSaisie(origine); setViaPro(choisiPro(fiche)); setViaClient(choisiClient(fiche)); setCouple(fiche.couple); };

  const confianceDe = (c: Confiance | null | undefined) => ({
    civilite: c?.civilite ?? '', prenom: c?.prenom ?? '', nom: c?.nom ?? '', telephone: c?.telephone ?? '', email: c?.email ?? '',
  });

  // Une absence non réglée : Florent ne reprend pas la personne tant qu'elle n'est pas régularisée
  // (décision du 28/11/2026). Elle se voit en tête de la fiche, en rouge.
  // Depuis le 16/12/2026, Florent peut lever la liste noire : les absences d'avant la levée ne comptent plus.
  const leveeLe = fiche.listeNoire?.leveeLe ? Date.parse(fiche.listeNoire.leveeLe) : null;
  const dettes = fiche.seances.filter((x) => x.statut === 'absent' && (x.etatPaiement === 'a_payer' || x.etatPaiement === 'attente_especes')
    && (leveeLe === null || Date.parse(x.debut) > leveeLe));
  // L'Oracle (lot 10) : l'origine « oracle » se dit « L’Oracle · commande du 11 décembre », en lien vers
  // la première commande ; l'adresse de livraison de la dernière commande, quand elle n'est pas celle de la fiche.
  const commandes = fiche.commandesOracle ?? [];
  const premiereCommande = commandes.length ? commandes[commandes.length - 1] : null;
  const parLOracle = fiche.origine === 'oracle';
  const origineOracle = parLOracle && premiereCommande ? `L’Oracle · commande du ${JOUR_MOIS.format(Date.parse(premiereCommande.creeeLe))}` : null;
  const adresseFiche = lignesAdresse(fiche).join(', ');
  const livraison = commandes.length ? lignesAdresse(commandes[0].livraison).join(', ') : null;
  const autreLivraison = livraison && plie(livraison) !== plie(adresseFiche) ? livraison : null;
  const listeNoire = fiche.listeNoire?.active ?? dettes.length > 0;

  // La prochaine, puis celles d'après, dans l'ordre où elles viennent ; les passées, de la plus récente à la plus ancienne.
  const aVenir = fiche.seances.filter((x) => x.statut === 'prevue' && Date.parse(x.debut) > Date.now())
    .sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut));
  const [prochaine, ...suivantes] = aVenir;
  const passees = fiche.seances.filter((x) => !aVenir.includes(x)).sort((a, b) => Date.parse(b.debut) - Date.parse(a.debut));
  const passeesVues = toutesLesSeances ? passees : passees.slice(0, 5);
  const realisees = passees.filter((x) => x.statut === 'realisee').length;
  // Ni séance, ni stage, ni questionnaire : un seul bloc « Accompagnement » à la place des trois vides.
  const accompagnementVide = fiche.seances.length === 0 && fiche.inscriptions.length === 0 && fiche.listeQuestionnaires.length === 0;

  // Une personne qui a seulement commandé l'Oracle n'a rien à compléter : l'entretien n'a pas eu lieu.
  const manque = parLOracle && accompagnementVide ? []
    : manqueDe(fiche, confiance ?? null).filter((m) => m !== 'confiance' || confiance !== undefined);
  const confianceVide = !confiance || !(confiance.prenom || confiance.nom || confiance.telephone || confiance.email);
  const LIEN_TEL = `${LIEN} whitespace-nowrap`;
  const ajouter = () => setFenetre('ajouter');
  // Une saisie en cours dans un bloc serait relue par-dessus : « Compléter » attend qu'elle soit finie.
  const completer = manque.length > 0 && edition === null ? () => setFenetre('completer') : null;

  const groupes: EntreeActions[][] = [
    [
      { id: 'ajouter', libelle: 'Ajouter une séance', onChoisir: ajouter },
      ...(completer ? [{ id: 'completer', libelle: 'Compléter la fiche', onChoisir: completer }] : []),
    ],
    [
      ...(fiche.telephone ? [
        { id: 'appeler', libelle: 'Appeler', href: lienTel(fiche.telephone) },
        { id: 'sms', libelle: 'Écrire un SMS', href: lienTel(fiche.telephone).replace('tel:', 'sms:') },
      ] : []),
      ...(fiche.email ? [{ id: 'email', libelle: 'Écrire un e-mail', href: `mailto:${fiche.email}` }] : []),
    ],
    [
      ...(listeNoire ? [] : [{ id: 'liste-noire', libelle: 'Liste noire…', onChoisir: () => setFenetre('liste-noire') }]),
      { id: 'effacer', libelle: 'Effacer la personne…', ton: 'erreur' as const, onChoisir: () => setFenetre('effacer') },
    ],
  ];

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-3 px-4 py-4 font-charte text-courant text-texte md:px-8 md:py-6">
      <Bandeau compact fil={{ libelle: 'Clients', href: '#clients' }} titre={nomComplet(fiche)}
        sousTitre={(fiche.telephone || fiche.email) && (
          <div className="flex flex-wrap items-center gap-x-4">
            {fiche.telephone && <a className={`${LIEN_TEL} inline-flex min-h-11 items-center lg:min-h-0`} href={lienTel(fiche.telephone)}>{fiche.telephone}</a>}
            {fiche.email && <a className={`${LIEN} inline-flex min-h-11 min-w-0 items-center lg:min-h-0`} href={`mailto:${fiche.email}`}><EmailCoupable email={fiche.email} /></a>}
          </div>
        )}
        actions={<>
          <Bouton className="max-lg:hidden" onClick={ajouter}>Ajouter une séance</Bouton>
          <MenuActions className="lg:hidden" libelle="Autres actions" groupes={groupes} />
        </>} />

      {listeNoire && <ListeNoire fiche={fiche} dettes={dettes} onChange={() => void lecture.recharger()} />}

      {/* Sur l'ordinateur, deux colonnes. Sur l'iPhone, leurs cadres s'effacent (`contents`) et les
          blocs se rangent par `order` dans une seule grille, les plus courts deux par deux. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-start lg:gap-x-5 lg:pt-1">
        <div className="max-lg:contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          {/* Venue par l'Oracle : ses commandes en tête (lot 10). */}
          {parLOracle && commandes.length > 0 && <CommandesOracle commandes={commandes} className="max-lg:order-2" />}

          {accompagnementVide ? (
            <Bloc titre="Accompagnement" className="max-lg:order-2">
              <p>Pas encore de séance, de stage ni de questionnaire de santé.</p>
              <Action className="mt-1 self-start" onClick={ajouter}>Poser une rencontre</Action>
            </Bloc>
          ) : (
            <Bloc moitie={edition !== 'notes'} titre="Prochaine séance" className="max-lg:order-2"
              action={prochaine
                ? <Action href={`#agenda/${encodeURIComponent(prochaine.id)}`} aria-label="Ouvrir la prochaine séance">Ouvrir</Action>
                : <Action onClick={ajouter}>Ajouter une séance</Action>}>
              {prochaine ? (
                <>
                  <p className="font-semibold tabular-nums first-letter:uppercase">{jourCourt(prochaine.debut)}, <span className="whitespace-nowrap">{heureListe(prochaine.debut)}</span></p>
                  <Secondaire>{[typeDe(prochaine), prochaine.mode && MODES[prochaine.mode].toLowerCase(), prixDe(prochaine)].filter(Boolean).join(' · ')}</Secondaire>
                </>
              ) : <Secondaire>Aucune de posée.</Secondaire>}
            </Bloc>
          )}

          {suivantes.length > 0 && (
            <Bloc brut titre="Aussi à venir" className="overflow-hidden max-lg:order-4">
              <ul>{suivantes.map((x) => <LigneDeSeance key={x.id} x={x} aVenir />)}</ul>
            </Bloc>
          )}

          {!accompagnementVide && (
            <Bloc brut titre="Séances passées" className="overflow-hidden max-lg:order-5"
              action={<>
                {realisees > 0 && <Secondaire className="max-lg:hidden">{realisees} réalisée{realisees > 1 ? 's' : ''}</Secondaire>}
                {prochaine && <Action className="lg:hidden" onClick={ajouter}>Ajouter une séance</Action>}
              </>}>
              {passees.length === 0 ? <Secondaire className="px-4 pb-3">Aucune pour l’instant.</Secondaire>
                : <ul>{passeesVues.map((x) => <LigneDeSeance key={x.id} x={x} />)}</ul>}
              {passees.length > 5 && !toutesLesSeances && (
                <div className="border-t border-bord px-4 py-3">
                  <Action onClick={() => setToutesLesSeances(true)}>Voir les {passees.length - 5} séances plus anciennes</Action>
                </div>
              )}
            </Bloc>
          )}

          {!parLOracle && commandes.length > 0 && <CommandesOracle commandes={commandes} className="max-lg:order-6" />}

          <ResumesDeLaFiche clientId={fiche.id} className="max-lg:order-7 max-lg:col-span-2" />

          {!accompagnementVide && (
            <Bloc brut titre="Questionnaires et stages" className="overflow-hidden max-lg:order-8">
              {fiche.listeQuestionnaires.length + fiche.inscriptions.length === 0 ? <Secondaire className="px-4 pb-3">Aucun questionnaire, aucun stage.</Secondaire> : (
                <ul>
                  {fiche.listeQuestionnaires.map((q) => (
                    <LigneDeListe key={q.id} href={`#clients/questionnaire/${encodeURIComponent(q.id)}`}
                      titre={<>Questionnaire<span className="max-lg:hidden"> du {JOUR_MOIS.format(Date.parse(q.date))}</span></>}
                      detail={['Santé', q.version && `version ${q.version === 'complet' ? 'complète' : 'de suivi'}`].filter(Boolean).join(' · ')}
                      detailCourt={jourDeListe(q.date)}
                      pastille={q.aRevoir ? <Pastille ton="erreur">À revoir</Pastille> : q.relu ? undefined : <Pastille ton="alerte">Non relu</Pastille>} />
                  ))}
                  {fiche.inscriptions.map((i) => (
                    <LigneDeListe key={i.id} href={`#stages/${encodeURIComponent(i.evenement.id)}`} titre={i.evenement.nom}
                      detail={`Stage · ${jourEnLettres(i.evenement.debut)}`} detailCourt={jourDeListe(i.evenement.debut)}
                      pastille={i.statut === 'confirmee' || i.statut === 'payee' ? undefined : <Pastille ton={INSCRIPTIONS[i.statut].ton as 'alerte'}>{INSCRIPTIONS[i.statut].libelle}</Pastille>} />
                  ))}
                </ul>
              )}
            </Bloc>
          )}
        </div>

        <div className="max-lg:contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          <BlocModifiable
            titre={`Note sur ${fiche.prenom}`} moitie={!accompagnementVide} geste={note?.texte ? 'Modifier' : 'Écrire'} className="max-lg:order-3"
            enEdition={edition === 'notes'}
            modifiee={saisieNote !== (note?.texte ?? '')}
            onModifier={() => setEdition('notes')}
            onAnnuler={() => { setSaisieNote(note?.texte ?? ''); setEdition(null); }}
            enregistrer={async () => {
              // La version lue part avec le texte : si la note a changé ailleurs, la route refuse (409) et le texte reste.
              const { version } = await Clients.ecrireNoteFiche(id, saisieNote, note?.version ?? null);
              setNote({ texte: saisieNote, version });
              setEdition(null);
            }}
            saisie={<ZoneTexte id="fiche-note" label="Note" masquerLabel rows={8} value={saisieNote} autoFocus onChange={(e) => setSaisieNote(e.target.value)} />}
            lecture={note?.texte ? <p className="whitespace-pre-wrap break-words">{note.texte}</p> : <Secondaire>Aucune note.</Secondaire>}
          />

          {/* Ce qui manque : une ligne sur l'iPhone, la liste et un bouton sur l'ordinateur. */}
          {manque.length > 0 && (
            <Carte as="section" aria-label="Fiche à compléter" className="flex items-center gap-3 !border-sens-alerte !bg-sens-alerte-fond px-4 py-2.5 max-lg:order-1 max-lg:col-span-2 lg:py-3">
              <div className="min-w-0 flex-1">
                <TitreCarte>Fiche à compléter <span className="font-normal lg:hidden">({manque.length})</span></TitreCarte>
                <Secondaire className="max-lg:hidden">{manqueEnClair(manque)}</Secondaire>
              </div>
              <Bouton className="max-lg:hidden" disabled={!completer} onClick={() => completer?.()}>Compléter</Bouton>
              <Action ton="alerte" className="lg:hidden" disabled={!completer} aria-label="Compléter la fiche" onClick={() => completer?.()}>Compléter</Action>
            </Carte>
          )}

          <BlocModifiable
            titre="Coordonnées et identité" className="max-lg:order-9"
            enEdition={edition === 'identite'}
            modifiee={differe(saisie, origine, CHAMPS_IDENTITE)}
            onModifier={() => setEdition('identite')}
            onAnnuler={annuler}
            enregistrer={async () => { await Clients.modifierFiche(id, sansInchanges(versRoute(extrait(saisie, CHAMPS_IDENTITE)), fiche) as never); await terminer(); }}
            saisie={<><ChampsEssentiels saisie={saisie} changer={changer} prefixe="fiche" focus /><ChampsCoordonnees saisie={saisie} changer={changer} prefixe="fiche" /></>}
            lecture={(
              <div className="flex flex-col gap-2">
                <Ligne libelle="Téléphone">{fiche.telephone && <a className={LIEN_TEL} href={lienTel(fiche.telephone)}>{fiche.telephone}</a>}</Ligne>
                <Ligne libelle="E-mail">{fiche.email && <a className={LIEN} href={`mailto:${fiche.email}`}><EmailCoupable email={fiche.email} /></a>}</Ligne>
                <Ligne libelle="Adresse">{adresseFiche || (autreLivraison && <>{autreLivraison} <span className="text-second">· reprise de la commande</span></>)}</Ligne>
                {autreLivraison && adresseFiche && <Ligne libelle="Livraison">{autreLivraison} <span className="text-second">· reprise de la commande</span></Ligne>}
                <Ligne libelle="Naissance">{ageEnClair(fiche)}</Ligne>
                <Ligne libelle="Civilité">{fiche.civilite}</Ligne>
                <Ligne libelle="Profession">{fiche.profession}</Ligne>
              </div>
            )}
          />

          <BlocModifiable
            titre="Personne de confiance" moitie={edition !== 'provenance'} geste={confianceVide ? 'Compléter' : 'Modifier'} className="max-lg:order-10"
            enEdition={edition === 'confiance'}
            modifiee={JSON.stringify(saisieConfiance) !== JSON.stringify(confianceDe(confiance))}
            onModifier={() => { setSaisieConfiance(confianceDe(confiance)); setEdition('confiance'); }}
            onAnnuler={() => { setSaisieConfiance(confianceDe(confiance)); setEdition(null); }}
            enregistrer={async () => {
              const v = Object.fromEntries(Object.entries(saisieConfiance).map(([k, x]) => [k, x.trim() || null])) as Omit<Confiance, 'misAJourLe'>;
              await Clients.ecrireConfiance(id, v);
              await relireConfiance();
              setEdition(null);
            }}
            saisie={(
              <div className="grid gap-3 sm:grid-cols-2">
                {(['civilite', 'prenom', 'nom', 'telephone', 'email'] as const).map((c, i) => (
                  <Champ key={c} id={`confiance-${c}`} autoFocus={i === 0}
                    label={{ civilite: 'Civilité', prenom: 'Prénom', nom: 'Nom', telephone: 'Téléphone', email: 'E-mail' }[c]}
                    value={saisieConfiance[c]} onChange={(e) => setSaisieConfiance((s) => ({ ...s, [c]: e.target.value }))} />
                ))}
              </div>
            )}
            lecture={confianceVide ? <Secondaire>{confiance === undefined ? 'Lecture…' : 'À compléter'}</Secondaire> : (
              <>
                <p>{[confiance?.civilite, confiance?.prenom, confiance?.nom].filter(Boolean).join(' ')}</p>
                {confiance?.telephone && <p><a className={LIEN_TEL} href={lienTel(confiance.telephone)}>{confiance.telephone}</a></p>}
                {confiance?.email && <p><a className={LIEN} href={`mailto:${confiance.email}`}><EmailCoupable email={confiance.email} /></a></p>}
              </>
            )}
          />

          <BlocModifiable
            titre="Provenance et liens" moitie={edition !== 'confiance'} className="max-lg:order-11"
            enEdition={edition === 'provenance'}
            modifiee={differe(saisie, origine, CHAMPS_PROVENANCE) || viaPro?.id !== fiche.viaProfessionnel?.id || viaClient?.id !== fiche.viaClient?.id || couple?.id !== fiche.couple?.id}
            onModifier={() => setEdition('provenance')}
            onAnnuler={annuler}
            enregistrer={async () => {
              await Clients.modifierFiche(id, {
                ...(versRoute(extrait(saisie, CHAMPS_PROVENANCE)) as object),
                viaProfessionnelId: viaPro?.id ?? null, viaClientId: viaClient?.id ?? null, coupleClientId: couple?.id ?? null,
              });
              await terminer();
            }}
            saisie={(
              <>
                <ChampsProvenanceLiens saisie={saisie} changer={changer} prefixe="fiche" empile sauf={id} aRecommande={fiche.aRecommande}
                  viaPro={viaPro} setViaPro={setViaPro} viaClient={viaClient} setViaClient={setViaClient} />
                <ChoixFiche id="fiche-couple" label="Couple" valeur={couple} onChange={setCouple} sauf={id} />
              </>
            )}
            // Des phrases, pas des libellés : elles tiennent dans une demi-largeur.
            lecture={(
              <div className="flex flex-col gap-1.5 break-words">
                {fiche.origine
                  ? <p>{accord(fiche.civilite, 'Venue', 'Venu', 'Venu·e')} par {origineOracle && premiereCommande
                    ? <a className={LIEN} href={`#oracle/${encodeURIComponent(premiereCommande.id)}`}>{origineOracle}</a>
                    : parLOracle ? 'L’Oracle' : fiche.origine}</p>
                  : <Secondaire>Provenance inconnue</Secondaire>}
                {fiche.motCleGoogleAds && <p>Mot-clé : {fiche.motCleGoogleAds}</p>}
                {fiche.viaProfessionnel && (
                  // En lecture, un lien vers la fenêtre du professionnel (lot 06, §1.3).
                  <p>{accord(fiche.civilite, 'Adressée', 'Adressé', 'Adressé·e')} par <button type="button" className={`${LIEN} text-left`} onClick={() => setProOuvert(professionnels.find((p) => p.id === fiche.viaProfessionnel?.id) ?? null)}>{fiche.viaProfessionnel.nom}</button></p>
                )}
                {fiche.viaClient && <p>{accord(fiche.civilite, 'Recommandée', 'Recommandé', 'Recommandé·e')} par <a className={LIEN} href={`#clients/${fiche.viaClient.id}`}>{nomComplet(fiche.viaClient)}</a></p>}
                {fiche.couple && <p>En couple avec <a className={LIEN} href={`#clients/${fiche.couple.id}`}>{nomComplet(fiche.couple)}</a></p>}
                {fiche.aRecommande.length > 0 && (
                  <p>A recommandé {fiche.aRecommande.map((r, i) => (
                    <React.Fragment key={r.id}>{i > 0 && ', '}<a className={LIEN} href={`#clients/${r.id}`}>{nomComplet(r)}</a></React.Fragment>
                  ))}</p>
                )}
              </div>
            )}
          />

          {/* Sur l'iPhone, ces deux gestes sont dans le menu « ⋯ ». */}
          <Bloc titre="Gérer la fiche" className="max-lg:hidden">
            {fiche.listeNoire?.leveeLe && !listeNoire && <Secondaire>Liste noire levée le {jourEnLettres(fiche.listeNoire.leveeLe)}.</Secondaire>}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {!listeNoire && <Action onClick={() => setFenetre('liste-noire')}>Liste noire…</Action>}
              <Action ton="erreur" onClick={() => setFenetre('effacer')}>Effacer la personne…</Action>
            </div>
          </Bloc>
        </div>
      </div>

      {proOuvert && (
        <FenetreProfessionnel pro={proOuvert} tous={professionnels} onFermer={() => setProOuvert(null)}
          onEnregistre={() => { setProOuvert(null); void lecture.recharger(); }} />
      )}

      {fenetre === 'completer' && (
        <FenetreCompleter fiche={fiche} confiance={confiance ?? null}
          onFermer={() => { setFenetre(null); void lecture.recharger(); void relireConfiance(); }} />
      )}

      <Fenetre ouverte={fenetre === 'liste-noire'} feuille titre="Liste noire" onFermer={() => setFenetre(null)}>
        <ListeNoire fiche={fiche} dettes={dettes} onChange={() => { setFenetre(null); void lecture.recharger(); }} />
      </Fenetre>

      <EffacerLaPersonne fiche={{ id: fiche.id, prenom: fiche.prenom, nom: fiche.nom }} ouverte={fenetre === 'effacer'} onFermer={() => setFenetre(null)} />

      {fenetre === 'ajouter' && (
        <PoserRendezVous
          fiche={{ id: fiche.id, prenom: fiche.prenom, nom: fiche.nom }}
          onFermer={() => setFenetre(null)}
          onPose={(seanceId) => { setFenetre(null); aller(`agenda/${encodeURIComponent(seanceId)}`); }}
        />
      )}
    </div>
  );
};

export default FicheView;
