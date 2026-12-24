/**
 * Une fiche (SPEC §15.4). En tête, le nom, l'âge, le téléphone et l'e-mail,
 * qu'on touche pour appeler ou écrire. Des cartes, chacune en lecture ;
 * « Modifier » la passe en saisie, avec Enregistrer et Annuler. Puis les
 * séances, les inscriptions, et chaque questionnaire reçu. Sur ordinateur, les cartes à
 * gauche, les séances à droite.
 *
 * Une carte modifiée et non enregistrée se signale avant de quitter l'écran ;
 * après un refus, la saisie reste en place.
 */
import { Bandeau } from '../charte/bandeau';
import { duree as dureeEnClair, heureListe, jourCourt, montant as montantEnClair } from '../../lib/format';
import React, { useEffect, useState } from 'react';
import { lignesAdresse } from '@luminose/pratique';
import { Bouton, Carte, Champ, Etiquette, FOCUS, Pastille as PastilleCharte, Secondaire, ZoneTexte, CLASSES_LIBELLE } from '../charte';
import * as Clients from '../../services/clientsService';
import type { CommandeDeFiche, Confiance, Fiche, GesteListeNoire, Professionnel } from '../../types-clients';
import {
  aller, dateCourte, euros, EtatLecture, heure, INSCRIPTIONS, jourEnLettres, messageDe, MODES, nomComplet,
  PAIEMENTS, useGardeSaisie, useLecture,
} from './commun';

/** Les tons de l'échelle d'avant (commun.tsx) vers ceux de la charte. */
const TONS: Record<string, 'succes' | 'alerte' | 'erreur' | 'neutre'> = { succes: 'succes', alerte: 'alerte', erreur: 'erreur', neutre: 'neutre' };
import { accord, ChampsCoordonnees, ChampsEssentiels, ChampsProvenanceLiens, SAISIE_VIDE, sansInchanges, versRoute, type Choisi, type SaisieFiche } from './champsFiche';
import { FenetreProfessionnel } from './FenetreProfessionnel';
import { ChoixFiche, type FicheChoisie } from './ChoixFiche';
import { PoserRendezVous } from './PoserRendezVous';
import { ResumesDeLaFiche } from './Enregistrement';
import { EffacerLaPersonne } from './Effacement';

/**
 * Une ligne « libellé : valeur » d'une carte en lecture : la valeur dans une
 * seconde colonne de 150 px, alignée à gauche (retours du 28/11, §3). Une
 * valeur vide ne s'affiche pas : la carte dit « Compléter : … » une fois.
 */
const Ligne: React.FC<{ libelle: string; valeur: React.ReactNode }> = ({ libelle, valeur }) => (
  valeur ? (
    <div className="grid grid-cols-[150px_1fr] gap-3">
      <span className="text-second">{libelle}</span>
      <span className="min-w-0 break-words">{valeur}</span>
    </div>
  ) : null
);

/** « Compléter : naissance, profession », à la place des « — ». */
const Completer: React.FC<{ manque: (string | false | null | undefined)[]; onCompleter: () => void }> = ({ manque, onCompleter }) => {
  const liste = manque.filter((m): m is string => !!m);
  if (liste.length === 0) return null;
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3">
      <span />
      <Bouton taille="petit" intention="souligne" className="!h-auto min-h-8 justify-self-start !whitespace-normal !px-0 text-left" onClick={onCompleter}>Compléter : {liste.join(', ')}</Bouton>
    </div>
  );
};

/**
 * Une carte qui se lit, puis se modifie. `enregistrer` lève en cas de refus : la
 * carte reste en saisie, le message de la route sous les champs.
 */
const CarteModifiable: React.FC<{
  titre: string;
  lecture: React.ReactNode;
  saisie: React.ReactNode;
  modifiee: boolean;
  enEdition: boolean;
  onModifier: () => void;
  onAnnuler: () => void;
  enregistrer: () => Promise<void>;
}> = ({ titre, lecture, saisie, modifiee, enEdition, onModifier, onAnnuler, enregistrer }) => {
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
    <Carte as="section" className={`flex flex-col gap-2.5 px-5 pb-4 pt-3.5 ${enEdition ? '!border-marque' : ''}`}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        {/* Un sur-titre, pas un titre d'élément (retours du 28/11, §3). */}
        <Etiquette as="h2">{titre}</Etiquette>
        {!enEdition && <Bouton taille="petit" intention="souligne" onClick={onModifier}>Modifier</Bouton>}
        {enEdition && <Secondaire>en modification</Secondaire>}
      </div>
      {enEdition ? (
        <form onSubmit={valider} className="flex flex-col gap-3">
          {saisie}
          {modifiee && <p className="text-secondaire text-sens-alerte">! Modifications non enregistrées.</p>}
          {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
          <div className="flex justify-end gap-2">
            <Bouton taille="petit" intention="souligne" onClick={() => { setRefus(null); onAnnuler(); }}>Annuler</Bouton>
            <Bouton type="submit" taille="petit" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Bouton>
          </div>
        </form>
      ) : lecture}
    </Carte>
  );
};

const depuisFiche = (f: Fiche): SaisieFiche => ({
  civilite: f.civilite ?? '', prenom: f.prenom, nom: f.nom, email: f.email ?? '', telephone: f.telephone ?? '',
  dateNaissance: f.dateNaissance ?? '', profession: f.profession ?? '', adresse: f.adresse ?? '', codePostal: f.codePostal ?? '',
  ville: f.ville ?? '', pays: f.pays ?? '', origine: f.origine ?? '', motCleGoogleAds: f.motCleGoogleAds ?? '',
  naissanceApprox: f.naissanceApprox ? '1' : '', anneeNaissanceEstimee: f.anneeNaissanceEstimee ? String(f.anneeNaissanceEstimee) : '',
});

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
const JOUR_MOIS_COURT = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short' });
/** Deux adresses se comparent sans la casse ni les espaces. */
const plie = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Les commandes de l'Oracle d'une fiche (lot 10, 20/12/2026) : une ligne par commande, qui
 * ouvre la commande. La carte n'existe que si la personne a commandé.
 */
const CarteCommandesOracle: React.FC<{ commandes: CommandeDeFiche[] }> = ({ commandes }) => {
  const total = commandes.reduce((t, c) => t + c.montantCentimes, 0);
  return (
    <Carte as="section" className="overflow-hidden">
      <div className="flex items-baseline justify-between gap-3 px-5 pb-1.5 pt-3.5">
        <Etiquette as="h2">Commandes de l’Oracle</Etiquette>
        <Secondaire>{commandes.length} commande{commandes.length > 1 ? 's' : ''} · {montantEnClair(total)}</Secondaire>
      </div>
      <ul className="pb-1.5">
        {commandes.map((c) => (
          <li key={c.id}>
            <a href={`#oracle/${encodeURIComponent(c.id)}`} className="flex items-center gap-3 px-5 py-2 outline-none hover:bg-survole focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marque">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-semibold tabular-nums">{JOUR_MOIS_COURT.format(Date.parse(c.creeeLe))}</span>
                <Secondaire className="truncate">{c.quantite} exemplaire{c.quantite > 1 ? 's' : ''} · livré à {c.ville}</Secondaire>
              </span>
              {c.statut === 'expediee' ? <PastilleCharte ton="succes">Expédiée</PastilleCharte> : <PastilleCharte ton="alerte">À expédier</PastilleCharte>}
              <Secondaire className="w-14 flex-none text-right tabular-nums">{montantEnClair(c.montantCentimes)}</Secondaire>
            </a>
          </li>
        ))}
      </ul>
    </Carte>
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
 * Active, en rouge en tête de la fiche ; sinon, une carte discrète en bas.
 * La règle : une absence restée à payer bloque la réservation en ligne jusqu'au
 * règlement. « Lever » efface les absences non réglées d'aujourd'hui (une
 * nouvelle compterait), « Mettre sur la liste noire » la force, « Revenir à la
 * règle » défait l'un ou l'autre.
 */
const CarteListeNoire: React.FC<{ fiche: Fiche; dettes: Fiche['seances']; onChange: () => void }> = ({ fiche, dettes, onChange }) => {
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
  return (
    <Carte as="section" aria-label="Liste noire" role={ln.active ? 'alert' : undefined}
      className={`flex flex-col gap-2 px-4 py-3 ${ln.active ? '!border-sens-erreur !bg-sens-erreur-fond text-sens-erreur' : ''}`}>
      {ln.active ? (
        <>
          <p className="font-semibold">× Liste noire : ne peut plus réserver en ligne, à régulariser avant toute nouvelle séance.</p>
          <p className="text-secondaire">{pourquoi}{dettes.length > 0 && <> {dettes.map((x) => `${jourEnLettres(x.debut)} (${montantEnClair(x.montantCentimes)})`).join(' · ')}</>}</p>
        </>
      ) : (
        <>
          <Etiquette as="h2">Liste noire</Etiquette>
          <Secondaire>{ln.leveeLe ? `Levée le ${jourEnLettres(ln.leveeLe)} : les absences non réglées d’avant ne comptent plus.` : 'Non. Une absence restée à payer l’y met, jusqu’au règlement.'}</Secondaire>
        </>
      )}
      {ln.motif && geste === null && <p className="text-secondaire"><span className="font-semibold">Motif :</span> <span className="whitespace-pre-wrap">{ln.motif}</span></p>}
      {geste === null ? (
        <div className="flex flex-wrap gap-2">
          {gestes.map((g) => <Bouton key={g} taille="petit" intention="borde" onClick={() => ouvrir(g)}>{GESTES[g].libelle}</Bouton>)}
          {(ln.forcee || ln.leveeLe) && <Bouton taille="petit" intention="souligne" onClick={() => ouvrir('motif')}>{ln.motif ? 'Modifier le motif' : 'Ajouter un motif'}</Bouton>}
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
            <Bouton taille="petit" disabled={enCours} onClick={() => void valider()}>{geste === 'motif' ? 'Enregistrer' : GESTES[geste].confirmer}</Bouton>
            <Bouton taille="petit" intention="souligne" onClick={() => setGeste(null)}>Annuler</Bouton>
          </div>
        </div>
      )}
    </Carte>
  );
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
  const [confiance, setConfiance] = useState<Confiance | null>(null);
  const [saisieConfiance, setSaisieConfiance] = useState({ civilite: '', prenom: '', nom: '', telephone: '', email: '' });
  const [note, setNote] = useState<{ texte: string; version: number | null } | null>(null);
  const [saisieNote, setSaisieNote] = useState('');
  const [rdvOuvert, setRdvOuvert] = useState(false);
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
    Clients.lireConfiance(id).then((r) => { if (vivant) setConfiance(r.confiance); }).catch(() => {});
    Clients.lireNoteFiche(id).then((n) => { if (vivant) { setNote(n); setSaisieNote(n.texte); } }).catch(() => {});
    Clients.listeProfessionnels().then((r) => { if (vivant) setProfessionnels(r.professionnels); }).catch(() => {});
    return () => { vivant = false; };
  }, [id]);

  if (!fiche) return <div className="mx-auto max-w-[1180px] px-4 py-5 md:px-8"><EtatLecture lecture={lecture} /></div>;

  const origine = depuisFiche(fiche);
  const changer = (champ: keyof SaisieFiche, valeur: string) => setSaisie((s) => ({ ...s, [champ]: valeur }));
  const terminer = async () => { setEdition(null); await lecture.recharger(); };
  const annuler = () => { setEdition(null); setSaisie(origine); setViaPro(choisiPro(fiche)); setViaClient(choisiClient(fiche)); setCouple(fiche.couple); };

  const confianceDe = (c: Confiance | null) => ({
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
  const provenance = [origineOracle ?? (parLOracle ? 'L’Oracle' : fiche.origine), fiche.motCleGoogleAds ? `mot-clé : ${fiche.motCleGoogleAds}` : null].filter(Boolean).join(' · ');
  // Ni séance, ni stage, ni questionnaire : une seule carte « Accompagnement » à la place des trois vides.
  const accompagnementVide = fiche.seances.length === 0 && fiche.inscriptions.length === 0 && fiche.listeQuestionnaires.length === 0;
  const realisees = fiche.seances.filter((x) => x.statut === 'realisee').length;
  const aVenir = fiche.seances.filter((x) => x.statut === 'prevue' && Date.parse(x.debut) > Date.now()).length;
  // « À venir » puis « Passées » (§3), chacune de la plus tardive à la plus ancienne, comme la maquette.
  const parDateDecroissante = (a: { debut: string }, b: { debut: string }) => Date.parse(b.debut) - Date.parse(a.debut);
  const seancesAVenir = fiche.seances.filter((x) => x.statut === 'prevue' && Date.parse(x.debut) > Date.now()).sort(parDateDecroissante);
  const passees = fiche.seances.filter((x) => !seancesAVenir.includes(x)).sort(parDateDecroissante);
  const passeesVues = toutesLesSeances ? passees : passees.slice(0, 5);

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-5 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      {/* Sous le nom, l'âge, le téléphone et l'e-mail sur une ligne, sans « · » : des liens de la
          marque, sans soulignement (§3). */}
      <Bandeau fil={{ libelle: 'Clients', href: '#clients' }} titre={nomComplet(fiche)}
        sousTitre={<div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-courant text-texte">
          {fiche.age !== null && <span className="font-semibold">{fiche.naissanceApprox ? `environ ${fiche.age} ans` : `${fiche.age} ans`}</span>}
          {fiche.telephone && <a className={`rounded-controle font-semibold text-marque ${FOCUS}`} href={`tel:${fiche.telephone.replace(/\s/g, '')}`}>{fiche.telephone}</a>}
          {fiche.email && <a className={`rounded-controle font-semibold text-marque ${FOCUS}`} href={`mailto:${fiche.email}`}>{fiche.email}</a>}
          <Secondaire>{provenance ? `Venue par ${provenance}` : 'Provenance inconnue'}</Secondaire>
        </div>}
        actions={<Bouton onClick={() => setRdvOuvert(true)}>Poser un rendez-vous</Bouton>} />

      {(fiche.listeNoire?.active ?? dettes.length > 0) && <CarteListeNoire fiche={fiche} dettes={dettes} onChange={() => void lecture.recharger()} />}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <CarteModifiable
            titre="Identité et coordonnées"
            enEdition={edition === 'identite'}
            modifiee={differe(saisie, origine, CHAMPS_IDENTITE)}
            onModifier={() => setEdition('identite')}
            onAnnuler={annuler}
            enregistrer={async () => { await Clients.modifierFiche(id, sansInchanges(versRoute(extrait(saisie, CHAMPS_IDENTITE)), fiche) as never); await terminer(); }}
            saisie={<><ChampsEssentiels saisie={saisie} changer={changer} prefixe="fiche" focus /><ChampsCoordonnees saisie={saisie} changer={changer} prefixe="fiche" /></>}
            lecture={(
              <div className="flex flex-col gap-2.5">
                <Ligne libelle="Âge" valeur={ageEnClair(fiche)} />
                <Ligne libelle="Civilité" valeur={fiche.civilite} />
                <Ligne libelle="Profession" valeur={fiche.profession} />
                {autreLivraison && adresseFiche ? (
                  <>
                    <Ligne libelle="Adresse de facturation" valeur={adresseFiche} />
                    <Ligne libelle="Adresse de livraison" valeur={<>{autreLivraison} <span className="text-second">· reprise de la commande</span></>} />
                  </>
                ) : <Ligne libelle="Adresse" valeur={adresseFiche || autreLivraison} />}
                <Completer onCompleter={() => setEdition('identite')} manque={[
                  !fiche.civilite && 'civilité', fiche.age === null && 'naissance', !fiche.profession && 'profession',
                  !(fiche.adresse || fiche.ville) && 'adresse',
                ]} />
              </div>
            )}
          />

          <CarteModifiable
            titre="Provenance et liens"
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
                <ChampsProvenanceLiens saisie={saisie} changer={changer} prefixe="fiche" sauf={id} aRecommande={fiche.aRecommande}
                  viaPro={viaPro} setViaPro={setViaPro} viaClient={viaClient} setViaClient={setViaClient} />
                <div className="grid gap-1 sm:grid-cols-[200px_1fr] sm:items-start sm:gap-3">
                  <span className={`${CLASSES_LIBELLE} sm:pt-2.5 sm:text-courant sm:font-normal`}>Couple</span>
                  <ChoixFiche id="fiche-couple" label="Couple" valeur={couple} onChange={setCouple} sauf={id} />
                </div>
              </>
            )}
            lecture={(
              <div className="flex flex-col gap-2.5">
                <Ligne libelle="Origine" valeur={origineOracle && premiereCommande
                  ? <a className={LIEN} href={`#oracle/${encodeURIComponent(premiereCommande.id)}`}>{origineOracle}</a>
                  : parLOracle ? 'L’Oracle' : fiche.origine} />
                <Ligne libelle="Mot-clé" valeur={fiche.motCleGoogleAds} />
                <Ligne libelle={`${accord(fiche.civilite, 'Adressée', 'Adressé', 'Adressé·e')} par`} valeur={fiche.viaProfessionnel && (
                  // En lecture, un lien vers la fenêtre du professionnel (lot 06, §1.3).
                  <button type="button" className={LIEN} onClick={() => setProOuvert(professionnels.find((p) => p.id === fiche.viaProfessionnel?.id) ?? null)}>{fiche.viaProfessionnel.nom}</button>
                )} />
                <Ligne libelle={accord(fiche.civilite, 'Recommandée par', 'Recommandé par', 'Recommandation de')} valeur={fiche.viaClient && <a className={LIEN} href={`#clients/${fiche.viaClient.id}`}>{nomComplet(fiche.viaClient)}</a>} />
                <Ligne libelle="Couple" valeur={fiche.couple && <a className={LIEN} href={`#clients/${fiche.couple.id}`}>{nomComplet(fiche.couple)}</a>} />
                <Ligne libelle="A recommandé" valeur={fiche.aRecommande.length ? fiche.aRecommande.map((r, i) => (
                  <React.Fragment key={r.id}>{i > 0 && ', '}<a className={LIEN} href={`#clients/${r.id}`}>{nomComplet(r)}</a></React.Fragment>
                )) : null} />
                <Completer onCompleter={() => setEdition('provenance')} manque={[!fiche.origine && 'origine']} />
              </div>
            )}
          />

          <CarteModifiable
            titre="Personne de confiance"
            enEdition={edition === 'confiance'}
            modifiee={JSON.stringify(saisieConfiance) !== JSON.stringify(confianceDe(confiance))}
            onModifier={() => { setSaisieConfiance(confianceDe(confiance)); setEdition('confiance'); }}
            onAnnuler={() => { setSaisieConfiance(confianceDe(confiance)); setEdition(null); }}
            enregistrer={async () => {
              const v = Object.fromEntries(Object.entries(saisieConfiance).map(([k, x]) => [k, x.trim() || null])) as Omit<Confiance, 'misAJourLe'>;
              await Clients.ecrireConfiance(id, v);
              setConfiance((await Clients.lireConfiance(id)).confiance);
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
            lecture={confiance ? (
              <div className="flex flex-col gap-2.5">
                <Ligne libelle="Nom" valeur={[confiance.civilite, confiance.prenom, confiance.nom].filter(Boolean).join(' ')} />
                <Ligne libelle="Téléphone" valeur={confiance.telephone} />
                <Ligne libelle="E-mail" valeur={confiance.email} />
              </div>
            ) : <Bouton taille="petit" intention="souligne" className="self-start !px-0" onClick={() => { setSaisieConfiance(confianceDe(confiance)); setEdition('confiance'); }}>Compléter : la personne de confiance</Bouton>}
          />

          <CarteModifiable
            titre="Notes de la fiche"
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
            saisie={<ZoneTexte id="fiche-note" label="Note" rows={8} value={saisieNote} autoFocus onChange={(e) => setSaisieNote(e.target.value)} />}
            lecture={note?.texte ? <p className="whitespace-pre-wrap">{note.texte}</p> : <Secondaire>Aucune note.</Secondaire>}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {/* Venue par l'Oracle : ses commandes en tête (lot 10). */}
          {parLOracle && commandes.length > 0 && <CarteCommandesOracle commandes={commandes} />}

          {accompagnementVide ? (
            <Carte as="section" className="flex flex-col gap-2 px-5 py-4">
              <Etiquette as="h2">Accompagnement</Etiquette>
              <p>Pas encore de séance, de stage ni de questionnaire de santé.</p>
              <button type="button" className={`self-start ${LIEN}`} onClick={() => setRdvOuvert(true)}>Poser une rencontre</button>
            </Carte>
          ) : (
            <>
          <Carte as="section" className="overflow-hidden">
            <div className="flex items-baseline justify-between gap-3 px-5 pb-1.5 pt-3.5">
              <Etiquette as="h2">Séances</Etiquette>
              <Secondaire>{realisees} réalisée{realisees > 1 ? 's' : ''} · {aVenir} à venir</Secondaire>
            </div>
            {fiche.seances.length === 0 ? <Secondaire className="px-5 pb-3">Aucune séance.</Secondaire> : (
              [{ nom: 'À venir', seances: seancesAVenir }, { nom: 'Passées', seances: passeesVues }].filter((g) => g.seances.length > 0).map((g) => (
                <div key={g.nom}>
                  <p className={`px-5 pb-1 pt-2.5 ${CLASSES_LIBELLE}`}>{g.nom}</p>
                  <ul>
                    {g.seances.map((x) => (
                      <li key={x.id}>
                        {/* Une séance se lit par sa date ; plus de « Séance 6 » dans le titre (§3). */}
                        <a href={`#agenda/${encodeURIComponent(x.id)}`} className="flex items-center gap-3 px-5 py-2 outline-none hover:bg-survole focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marque">
                          <span className="flex min-w-38 flex-1 flex-col">
                            <span className="whitespace-nowrap font-semibold tabular-nums">{jourCourt(x.debut)} · {heureListe(x.debut)}</span>
                            <Secondaire className="truncate">{[x.type?.libelle ?? x.libelleImporte ?? 'Type inconnu', x.mode && MODES[x.mode].toLowerCase(), dureeEnClair(x.dureeMin)].filter(Boolean).join(' · ')}</Secondaire>
                            {x.motif && (x.statut === 'annulee' || x.statut === 'absent') && <Secondaire className="truncate italic">Motif : {x.motif}</Secondaire>}
                          </span>
                          <span className="flex min-w-0 flex-wrap justify-end gap-1.5">
                            {x.statut === 'realisee' ? <PastilleCharte ton="succes">Réalisée</PastilleCharte>
                              : x.statut === 'annulee' ? <PastilleCharte signe="×">Annulée</PastilleCharte>
                                : x.statut === 'absent' ? <PastilleCharte ton="erreur">Absente</PastilleCharte>
                                  : <PastilleCharte signe="○">Prévue</PastilleCharte>}
                            {x.etatPaiement === 'payee' ? <PastilleCharte ton="succes">Payée</PastilleCharte>
                              : x.etatPaiement === 'offerte' || x.etatPaiement === 'annulee' || x.statut === 'annulee' || (x.statut === 'prevue' && Date.parse(x.debut) > Date.now()) ? null
                                : <PastilleCharte ton={x.statut === 'absent' ? 'erreur' : 'alerte'}>{PAIEMENTS[x.etatPaiement].libelle}</PastilleCharte>}
                          </span>
                          <Secondaire className="w-14 flex-none text-right tabular-nums">{x.etatPaiement === 'offerte' ? 'offerte' : montantEnClair(x.montantCentimes)}</Secondaire>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
            {passees.length > 5 && !toutesLesSeances && (
              <div className="border-t border-bord px-3 py-2">
                <Bouton taille="petit" intention="souligne" onClick={() => setToutesLesSeances(true)}>Voir les {passees.length - 5} séances plus anciennes</Bouton>
              </div>
            )}
          </Carte>

            </>
          )}

          <ResumesDeLaFiche clientId={fiche.id} />

          {!accompagnementVide && (
            <>
          <Carte as="section" className="overflow-hidden">
            <div className="px-5 pb-1.5 pt-3.5"><Etiquette as="h2">Stages</Etiquette></div>
            {fiche.inscriptions.length === 0 ? <Secondaire className="px-5 pb-3">Aucune inscription.</Secondaire> : (
              <ul className="pb-1.5">
                {fiche.inscriptions.map((i) => (
                  <li key={i.id}>
                    <a className="flex items-center gap-3 px-5 py-2 outline-none hover:bg-survole focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marque" href={`#stages/${encodeURIComponent(i.evenement.id)}`}>
                      <span className="flex min-w-0 flex-1 flex-col"><span className="font-semibold">{i.evenement.nom}</span><Secondaire>{jourEnLettres(i.evenement.debut)}</Secondaire></span>
                      <PastilleCharte ton={TONS[INSCRIPTIONS[i.statut].ton]}>{INSCRIPTIONS[i.statut].libelle}</PastilleCharte>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Carte>

            </>
          )}

          {!parLOracle && commandes.length > 0 && <CarteCommandesOracle commandes={commandes} />}

          {!accompagnementVide && (
            <>
          <Carte as="section" className="overflow-hidden">
            <div className="px-5 pb-1.5 pt-3.5"><Etiquette as="h2">Questionnaires de santé</Etiquette></div>
            {fiche.listeQuestionnaires.length === 0 ? <Secondaire className="px-5 pb-3">Aucun questionnaire.</Secondaire> : (
              <ul className="pb-1.5">
                {fiche.listeQuestionnaires.map((q) => (
                  <li key={q.id}>
                    <a href={`#clients/questionnaire/${encodeURIComponent(q.id)}`} className="flex items-center gap-3 px-5 py-2 outline-none hover:bg-survole focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marque">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-semibold">Reçu le {dateCourte(q.date)}</span>
                        {q.version && <Secondaire>version {q.version === 'complet' ? 'complète' : 'de suivi'}</Secondaire>}
                      </span>
                      <span className="flex gap-1.5">
                        <PastilleCharte ton={q.relu ? 'succes' : 'alerte'}>{q.relu ? 'Relu' : 'Non relu'}</PastilleCharte>
                        {q.aRevoir && <PastilleCharte ton="erreur">À revoir</PastilleCharte>}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Carte>

            </>
          )}

          {!(fiche.listeNoire?.active ?? dettes.length > 0) && <CarteListeNoire fiche={fiche} dettes={dettes} onChange={() => void lecture.recharger()} />}

          <EffacerLaPersonne fiche={{ id: fiche.id, prenom: fiche.prenom, nom: fiche.nom }} />
        </div>
      </div>

      {proOuvert && (
        <FenetreProfessionnel pro={proOuvert} tous={professionnels} onFermer={() => setProOuvert(null)}
          onEnregistre={() => { setProOuvert(null); void lecture.recharger(); }} />
      )}

      {rdvOuvert && (
        <PoserRendezVous
          fiche={{ id: fiche.id, prenom: fiche.prenom, nom: fiche.nom }}
          onFermer={() => setRdvOuvert(false)}
          onPose={(seanceId) => { setRdvOuvert(false); aller(`agenda/${encodeURIComponent(seanceId)}`); }}
        />
      )}
    </div>
  );
};

export default FicheView;
