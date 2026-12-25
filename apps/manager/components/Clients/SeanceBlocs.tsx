/**
 * Les blocs d'une séance (SPEC §15.4, écart du 25/12/2026) : le rendez-vous, le questionnaire de
 * santé, la dernière fois, ce qui sert rarement — et la fenêtre « Terminer la séance ».
 *
 * Chaque bloc porte ses propres actions : la date se déplace là où elle se lit, l'argent se note
 * là où il se lit. Le menu « ⋯ » de l'en-tête les reprend toutes pour l'iPhone.
 */
import React, { useEffect, useState } from 'react';
import { duree as dureeEnClair, jourCourt, montant as montantEnClair } from '../../lib/format';
import { extraitDesNotes } from '../../lib/notes';
import { Action, Bouton, Carte, Champ, Choix, Fenetre, Pastille, Question, Repliable, Secondaire, TitreCarte, ZoneTexte } from '../charte';
import { Markdown } from '../ui';
import * as Clients from '../../services/clientsService';
import type { EtatPaiement, ModeReglement, ModificationSeance, QuestionnaireSante, SeanceDetaillee, StatutSeance } from '../../types-clients';
import { Bloc, deQui } from './blocs';
import { centimesDepuis, heureTexte, jourDe, jourEnLettres, messageDe, MODES, PAIEMENTS, REGLEMENTS, STATUTS } from './commun';

export type Agir = (action: () => Promise<unknown>) => Promise<boolean>;

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ─── L'argent d'une séance, dit une seule fois ──────────────────────────────

const aDistance = (s: SeanceDetaillee) => s.mode === 'visio' || s.mode === 'appel';

/** Une somme est attendue : ni réglée, ni offerte, ni sur une séance annulée. */
export const resteAPayer = (s: SeanceDetaillee) =>
  s.montantCentimes > 0 && (s.etatPaiement === 'a_payer' || s.etatPaiement === 'attente_especes') && s.statut !== 'annulee';

/** Réglée sur le site : la preuve est chez le prestataire, elle ne se corrige pas d'un geste. */
const regleeEnLigne = (s: SeanceDetaillee) => s.paiementEnLigne?.statut === 'reussi';

/**
 * Se règle-t-elle en espèces ? Le règlement choisi le dit ; sans choix, une séance sur place
 * réglée de la main à la main l'est toujours — la carte se paie sur le site.
 */
const enEspeces = (s: SeanceDetaillee) => s.modePaiement === 'especes' || (!s.modePaiement && !aDistance(s));

/** « 80 € en espèces », « 80 € par virement », « 80 € ». */
export const sommeAttendue = (s: SeanceDetaillee) =>
  `${montantEnClair(s.montantCentimes)}${s.modePaiement === 'especes' ? ' en espèces' : s.modePaiement ? ` ${REGLEMENTS[s.modePaiement].toLowerCase()}` : ''}`;

/** Noter la somme reçue, et avec elle le règlement quand la personne n'en avait pas choisi. */
export const champsRecu = (s: SeanceDetaillee): ModificationSeance =>
  ({ etatPaiement: 'payee', ...(!s.modePaiement && enEspeces(s) ? { modePaiement: 'especes' as const } : {}) });
/** Revenir dessus : la somme est de nouveau attendue, comme avant. */
const champsPasRecu = (s: SeanceDetaillee): ModificationSeance =>
  ({ etatPaiement: s.modePaiement === 'especes' ? 'attente_especes' : 'a_payer' });

// ─── Le rendez-vous ─────────────────────────────────────────────────────────

/** Une moitié du bloc sur l'iPhone, une ligne sur l'ordinateur : ce qu'on lit, puis ce qu'on peut en faire. */
const Moitie: React.FC<{ titre: React.ReactNode; detail: React.ReactNode; filet?: boolean; children?: React.ReactNode }> = ({ titre, detail, filet, children }) => (
  <div className={cx('flex min-w-0 flex-col lg:flex-row lg:items-center lg:gap-3 lg:border-t lg:border-bord lg:px-4 lg:py-3', filet && 'max-lg:border-l max-lg:border-bord max-lg:pl-3')}>
    <div className="min-w-0 flex-1">
      <p className="font-semibold tabular-nums first-letter:uppercase">{titre}</p>
      <Secondaire>{detail}</Secondaire>
    </div>
    {children}
  </div>
);

/** Le geste d'une moitié : un texte sur l'iPhone, un bouton doux sur l'ordinateur. */
const Geste: React.FC<{ onClick: () => void; disabled?: boolean; children: React.ReactNode }> = ({ onClick, disabled, children }) => (
  <Bouton intention="souligne" disabled={disabled} onClick={onClick}
    className="max-lg:mt-auto max-lg:self-start max-lg:!h-auto max-lg:min-h-11 max-lg:!whitespace-normal max-lg:!border-0 max-lg:!px-0 max-lg:text-left lg:bg-doux lg:!px-4 lg:hover:bg-doux-survol">{children}</Bouton>
);

export const RendezVous: React.FC<{
  s: SeanceDetaillee; finie: boolean; enCours: boolean; agir: Agir;
  /** Un entretien offert à côté de « Fiche à compléter » : une demi-largeur sur l'iPhone. */
  moitie?: boolean;
  onDeplacer: () => void; onCorriger: () => void; onAnnuler: () => void; onAjouter: () => void;
}> = ({ s, finie, enCours, agir, moitie, onDeplacer, onCorriger, onAnnuler, onAjouter }) => {
  const terminee = s.statut === 'realisee' || s.statut === 'absent';
  const attendue = resteAPayer(s);
  const recue = s.montantCentimes > 0 && s.etatPaiement === 'payee';
  const argent = attendue || recue;
  const cadre = [dureeEnClair(s.dureeMin), s.mode ? MODES[s.mode].toLowerCase() : null].filter(Boolean).join(' · ');
  return (
    <Carte as="section" aria-label="Le rendez-vous" className="flex h-full min-w-0 flex-col overflow-hidden">
      <TitreCarte className={cx('pb-1.5 pt-3 lg:px-4 lg:pb-3', moitie ? 'px-3' : 'px-4')}>Le rendez-vous</TitreCarte>
      <div className={cx('max-lg:grid max-lg:flex-1 max-lg:gap-3', argent ? 'max-lg:grid-cols-2' : 'max-lg:grid-cols-1', moitie ? 'max-lg:px-3' : 'max-lg:px-4')}>
        <Moitie titre={<>{jourCourt(s.debut)}, <span className="whitespace-nowrap">{heureTexte(s.debut)}</span></>}
          detail={s.statut === 'realisee' ? '✓ Réalisée' : s.statut === 'absent' ? '– Absence' : s.statut === 'annulee' ? '× Annulée' : cadre}>
          {s.statut === 'prevue' && <Geste onClick={onDeplacer}>Déplacer</Geste>}
          {terminee && <Geste onClick={onCorriger}>Corriger</Geste>}
          {s.statut === 'annulee' && <Geste disabled={enCours} onClick={() => void agir(() => Clients.remettreAPrevue(s.id))}>Remettre à « prévue »</Geste>}
        </Moitie>
        {attendue && (
          <Moitie filet titre={sommeAttendue(s)} detail={finie || terminee ? 'À encaisser' : s.modePaiement === 'especes' ? 'À recevoir ce jour-là' : 'À payer'}>
            <Geste disabled={enCours} onClick={() => void agir(() => Clients.modifierSeance(s.id, champsRecu(s)))}>Noter reçu</Geste>
          </Moitie>
        )}
        {recue && (
          <Moitie filet titre={sommeAttendue(s)} detail={regleeEnLigne(s) ? '✓ Réglés en ligne' : '✓ Reçus'}>
            {!regleeEnLigne(s) && <Geste disabled={enCours} onClick={() => void agir(() => Clients.modifierSeance(s.id, champsPasRecu(s)))}>Corriger</Geste>}
          </Moitie>
        )}
      </div>
      {/* Sur l'iPhone, le menu « ⋯ » porte ces gestes ; après la séance, la suivante se pose d'ici aussi. */}
      {(s.personne.clientId || s.statut === 'prevue') && s.statut !== 'annulee' && (
        <div className={cx('flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-bord px-4 py-3', !terminee && 'max-lg:hidden')}>
          {s.personne.clientId && <Action onClick={onAjouter}>{terminee ? 'Poser la séance suivante' : 'Ajouter une séance'}</Action>}
          {s.statut === 'prevue' && <Action ton="erreur" onClick={onAnnuler}>Annuler la séance…</Action>}
        </div>
      )}
    </Carte>
  );
};

// ─── Le questionnaire de santé ──────────────────────────────────────────────

const ETATS_QUESTIONNAIRE: Record<'relu' | 'non_relu' | 'pas_recu', { ton: 'succes' | 'alerte' | 'neutre'; libelle: string }> = {
  relu: { ton: 'succes', libelle: 'Relu' },
  non_relu: { ton: 'alerte', libelle: 'Non relu' },
  pas_recu: { ton: 'neutre', libelle: 'Pas reçu' },
};

/**
 * Son état vient avec la séance ; les réponses à regarder, par la route du questionnaire, la seule
 * qui les donne (§15.2, règle 4). Une lecture manquée laisse l'état et le lien.
 */
export const CarteQuestionnaire: React.FC<{ s: SeanceDetaillee }> = ({ s }) => {
  const [lu, setLu] = useState<QuestionnaireSante | null>(null);
  const qid = s.questionnaireId ?? null;
  useEffect(() => {
    setLu(null);
    if (!qid) return;
    let vivant = true;
    Clients.lireQuestionnaireSante(qid).then((q) => { if (vivant) setLu(q); }).catch(() => {});
    return () => { vivant = false; };
  }, [qid]);
  if (!s.questionnaire) return null;
  const etat = ETATS_QUESTIONNAIRE[s.questionnaire];
  const aRegarder = lu?.questions.filter((q) => q.aRegarder) ?? [];
  return (
    <Bloc titre="Questionnaire de santé" pastille={<Pastille ton={etat.ton}>{etat.libelle}</Pastille>}
      action={qid && <Action href={`#clients/questionnaire/${encodeURIComponent(qid)}`} aria-label="Lire le questionnaire">Lire</Action>}>
      {/* L'âge n'est pas une réponse : dit à part, sinon « rien à regarder » le cachait (essais du 25/12/2026). */}
      {lu?.autorisationAObtenir && <p className="font-semibold">Moins de 18 ans : autorisation parentale à obtenir</p>}
      {lu && (aRegarder.length > 0
        // Les questions du site sont longues (« Maladies cardiovasculaires, hypertension… ») : une ligne chacune, deux au plus.
        ? (
          <>
            <p className="font-semibold">{aRegarder.length} réponse{aRegarder.length > 1 ? 's' : ''} à regarder</p>
            <ul className="flex flex-col gap-1">
              {aRegarder.map((q, i) => <li key={i} className="flex gap-2"><span aria-hidden="true">•</span><span className="line-clamp-2 min-w-0">{q.libelle}</span></li>)}
            </ul>
          </>
        )
        : <Secondaire>Rien à regarder dans les réponses.</Secondaire>)}
      {s.questionnaire === 'pas_recu' && <Secondaire>Demandé pour ce type de séance.</Secondaire>}
    </Bloc>
  );
};

// ─── La dernière fois ───────────────────────────────────────────────────────

/** La séance d'avant, dépliée (25/12/2026) : le début des notes et les idées pour la suite ; « Tout lire » donne le reste. */
export const DerniereFois: React.FC<{ id: string; debut: string }> = ({ id, debut }) => {
  const [notes, setNotes] = useState<string | null | undefined>(undefined);
  const [refus, setRefus] = useState<string | null>(null);
  const [toutLire, setToutLire] = useState(false);
  useEffect(() => {
    let vivant = true;
    setNotes(undefined); setRefus(null); setToutLire(false);
    Clients.lireNotesSeance(id)
      .then((n) => { if (vivant) setNotes((n.texte ?? n.importNotion)?.trim() || null); })
      .catch((e) => { if (vivant) setRefus(messageDe(e)); });
    return () => { vivant = false; };
  }, [id]);
  const extrait = notes ? extraitDesNotes(notes) : null;
  const vide = extrait !== null && !extrait.debut && !extrait.suite;
  return (
    <Bloc titre="La dernière fois"
      action={extrait && !extrait.entier && !vide && <Action onClick={() => setToutLire((v) => !v)}>{toutLire ? 'Réduire' : 'Tout lire'}</Action>}>
      <Secondaire>
        <a href={`#agenda/${encodeURIComponent(id)}`} className="underline-offset-[3px] hover:underline"><span className="inline-block first-letter:uppercase">{jourEnLettres(debut)}</span></a>
      </Secondaire>
      {refus ? <p className="text-secondaire text-sens-erreur">× {refus}</p>
        : notes === undefined ? <Secondaire>Lecture des notes…</Secondaire>
          : !extrait || vide ? <Secondaire>Pas de notes pour cette séance.</Secondaire>
            : toutLire ? <Markdown texte={notes!} />
              : <>
                {extrait.debut && <p className="whitespace-pre-line">{extrait.debut}</p>}
                {extrait.suite && <div><p className="font-semibold">Idées pour la suite</p><p className="whitespace-pre-line">{extrait.suite}</p></div>}
              </>}
    </Bloc>
  );
};

// ─── Le motif d'une annulation ou d'une absence ─────────────────────────────

/** Un commentaire libre (16/12/2026), saisi à l'annulation, à l'absence, ou ici. */
export const CarteMotif: React.FC<{ s: SeanceDetaillee; enCours: boolean; agir: Agir }> = ({ s, enCours, agir }) => {
  const [saisie, setSaisie] = useState<string | null>(null);
  const titre = s.statut === 'absent' ? 'Motif de l’absence' : 'Motif de l’annulation';
  return (
    <Bloc titre={titre} action={saisie === null && <Action onClick={() => setSaisie(s.motif ?? '')}>{s.motif ? 'Modifier' : 'Ajouter'}</Action>}>
      {saisie === null ? (
        s.motif ? <p className="whitespace-pre-wrap">{s.motif}</p> : <Secondaire>Aucun motif.</Secondaire>
      ) : (
        <>
          <ZoneTexte id="seance-motif" label={titre} masquerLabel rows={3} value={saisie} onChange={(e) => setSaisie(e.target.value)} autoFocus />
          <div className="flex justify-end gap-2">
            <Bouton intention="souligne" onClick={() => setSaisie(null)}>Annuler</Bouton>
            <Bouton disabled={enCours}
              onClick={() => void agir(() => Clients.modifierSeance(s.id, { motif: saisie.trim() || null })).then((ok) => { if (ok) setSaisie(null); })}>Enregistrer</Bouton>
          </div>
        </>
      )}
    </Bloc>
  );
};

// ─── Terminer la séance ─────────────────────────────────────────────────────

/**
 * Une fenêtre, deux questions (25/12/2026 — remplace les trois étapes du 28/11). La séance a-t-elle
 * eu lieu ? A-t-il reçu la somme ? Tout part en une écriture ; la réponse sur l'argent n'est jamais
 * cochée d'avance, et une somme déjà réglée ou offerte ne se demande pas.
 *
 * Une absence reste à payer : tant qu'elle ne l'est pas, la personne est sur la liste noire
 * (décision du 28/11/2026), et la fenêtre le dit avant d'enregistrer.
 *
 * La même fenêtre corrige : elle s'ouvre alors sur ce qui est enregistré.
 */
export const FenetreTerminer: React.FC<{
  s: SeanceDetaillee; absence?: boolean; enCours: boolean; refus: string | null; agir: Agir;
  onFermer: () => void; onSuivante: () => void;
}> = ({ s, absence, enCours, refus, agir, onFermer, onSuivante }) => {
  const correction = s.statut === 'realisee' || s.statut === 'absent';
  const [lieu, setLieu] = useState<'oui' | 'absence'>(absence || s.statut === 'absent' ? 'absence' : 'oui');
  const [recu, setRecu] = useState<'oui' | 'non' | null>(correction && s.etatPaiement === 'payee' ? 'oui' : null);
  const [motif, setMotif] = useState(s.motif ?? '');
  const somme = montantEnClair(s.montantCentimes);
  const demanderLArgent = lieu === 'oui' && (resteAPayer(s) || (correction && s.montantCentimes > 0 && s.etatPaiement === 'payee' && !regleeEnLigne(s)));
  const statut = lieu === 'oui' ? 'realisee' as const : 'absent' as const;

  const enregistrer = async (suivante: boolean) => {
    const champs: ModificationSeance = {};
    if (statut !== s.statut) champs.statut = statut;
    if (demanderLArgent && recu === 'oui' && s.etatPaiement !== 'payee') Object.assign(champs, champsRecu(s));
    if (demanderLArgent && recu === 'non' && s.etatPaiement === 'payee') Object.assign(champs, champsPasRecu(s));
    const dit = lieu === 'absence' ? motif.trim() || null : null;
    if (dit !== (s.motif ?? null)) champs.motif = dit;
    if (Object.keys(champs).length > 0 && !(await agir(() => Clients.modifierSeance(s.id, champs)))) return;
    onFermer();
    if (suivante) onSuivante();
  };

  return (
    <Fenetre ouverte feuille titre={`${correction ? 'Corriger' : 'Terminer'} la séance${deQui(s.personne.prenom)}`} onFermer={onFermer}
      actions={<>
        {lieu === 'oui' && !correction && s.personne.clientId && <Bouton intention="souligne" className="max-md:!px-0" disabled={enCours} onClick={() => void enregistrer(true)}>Enregistrer, puis poser la suivante</Bouton>}
        <Bouton disabled={enCours} onClick={() => void enregistrer(false)}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Bouton>
      </>}>
      <div className="flex flex-col gap-4">
        <Question question="La séance a-t-elle eu lieu ?" valeur={lieu} onChange={setLieu}
          options={[{ valeur: 'oui', libelle: 'Oui' }, { valeur: 'absence', libelle: 'Non, absence' }]} />
        {demanderLArgent && (
          <Question question={`Avez-vous reçu les ${somme}${enEspeces(s) ? ' en espèces' : ''} ?`} valeur={recu} onChange={setRecu}
            options={[{ valeur: 'oui', libelle: 'Oui, reçus' }, { valeur: 'non', libelle: 'Pas encore' }]} />
        )}
        {lieu === 'absence' && resteAPayer(s) && (
          <p className="rounded-carte border border-sens-alerte bg-sens-alerte-fond px-4 py-3">
            <span className="font-semibold">{somme} restent à payer.</span>{' '}
            {s.personne.clientId && <>{s.personne.prenom ?? 'La personne'} ne pourra plus réserver en ligne tant que ce n’est pas réglé.</>}
          </p>
        )}
        {lieu === 'absence' && (
          <ZoneTexte id="absence-motif" label="Motif (facultatif)" rows={2} className="[&_textarea]:min-h-0" value={motif} onChange={(e) => setMotif(e.target.value)} />
        )}
        {correction && (
          <Action className="self-start" disabled={enCours} onClick={() => void agir(() => Clients.remettreAPrevue(s.id)).then((ok) => { if (ok) onFermer(); })}>Remettre à « prévue »</Action>
        )}
        {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      </div>
    </Fenetre>
  );
};

/** Sept jours plus tard, même heure : la date proposée pour la suivante, jamais dans le passé. */
export const septJoursApres = (iso: string, maintenant = Date.now()) => {
  const d = new Date(`${jourDe(iso)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  const jour = d.toISOString().slice(0, 10);
  const aujourdhui = jourDe(new Date(maintenant).toISOString());
  return jour < aujourdhui ? aujourdhui : jour;
};

// ─── Ce qui sert rarement ───────────────────────────────────────────────────

const Partie: React.FC<{ titre: string; children: React.ReactNode }> = ({ titre, children }) => (
  <section aria-label={titre} className="flex flex-col gap-2 border-t border-bord pt-3">
    <TitreCarte as="h3">{titre}</TitreCarte>
    {children}
  </section>
);

/**
 * La facture brouillon dans Qonto (décision du 29/11/2026) : un bouton tant
 * qu'il n'y en a pas, puis la trace. Florent la relit et l'envoie depuis Qonto ;
 * hors production, elle part dans le bac à sable, et l'écran le dit.
 */
const Facture: React.FC<{ s: SeanceDetaillee; enCours: boolean; agir: Agir }> = ({ s, enCours, agir }) => {
  const [bacASable, setBacASable] = useState(false);
  const creer = () => void agir(async () => { const r = await Clients.creerFactureSeance(s.id); setBacASable(r.bacASable); });
  return (
    <Partie titre="Facture">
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
          <Bouton intention="borde" className="self-start" disabled={enCours} onClick={creer}>Réessayer</Bouton>
        </>
      ) : (
        <>
          <Secondaire>Un brouillon dans Qonto, {montantEnClair(s.montantCentimes)} TTC, à relire et envoyer depuis Qonto.</Secondaire>
          <Bouton intention="borde" className="self-start" disabled={enCours} onClick={creer}>Créer la facture brouillon</Bouton>
        </>
      )}
    </Partie>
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
const PaiementEnLigne: React.FC<{ s: SeanceDetaillee; enCours: boolean; agir: Agir }> = ({ s, enCours, agir }) => {
  const [copie, setCopie] = useState<string | null>(null);
  const copier = () => void agir(async () => {
    const { lien } = await Clients.lienPaiementSeance(s.id);
    // Le presse-papiers peut être refusé (onglet en arrière-plan) : le lien s'affiche alors à sélectionner.
    try { await navigator.clipboard.writeText(lien); setCopie('copie'); } catch { setCopie(lien); }
  });
  const p = s.paiementEnLigne;
  return (
    <Partie titre="Paiement en ligne">
      {p && (
        <div className="flex flex-wrap items-center gap-2">
          <Pastille ton={EN_LIGNE[p.statut]?.ton}>{EN_LIGNE[p.statut]?.libelle ?? p.statut}</Pastille>
          <Secondaire>{p.prestataire === 'stancer' ? 'Stancer' : 'Stripe'}{p.le ? `, le ${jourEnLettres(p.le)}` : ''}</Secondaire>
        </div>
      )}
      {resteAPayer(s) && (
        <>
          <Secondaire>Un lien à envoyer à la personne : il ne paie que cette séance, {montantEnClair(s.montantCentimes)}, et vaut deux mois.</Secondaire>
          <Bouton intention="borde" className="self-start" disabled={enCours} onClick={copier}>Copier le lien de paiement</Bouton>
          {copie === 'copie' && <Secondaire>Lien copié.</Secondaire>}
          {copie && copie !== 'copie' && <Champ id="seance-lien-paiement" label="Lien de paiement" value={copie} readOnly onFocus={(e) => e.currentTarget.select()} />}
        </>
      )}
    </Partie>
  );
};

const NATURES: Record<string, string> = { creee: 'Créée', deplacee: 'Déplacée', annulee: 'Annulée', retablie: 'Remise à « prévue »' };
const PAR: Record<string, string> = { florent: 'par Florent', personne: 'par la personne', import: 'à l’import' };

export const ReglagesDeLaSeance: React.FC<{
  s: SeanceDetaillee; enCours: boolean; agir: Agir; onAnnuler: () => void; onRefus: (message: string) => void;
}> = ({ s, enCours, agir, onAnnuler, onRefus }) => {
  const [montant, setMontant] = useState<string | null>(null);
  const changerStatut = (statut: StatutSeance) => {
    if (statut === s.statut) return;
    if (statut === 'annulee') { onAnnuler(); return; }
    if (statut === 'prevue') { void agir(() => Clients.remettreAPrevue(s.id)); return; }
    void agir(() => Clients.modifierSeance(s.id, { statut }));
  };
  const facturable = s.facture || (s.personne.clientId && s.montantCentimes > 0 && s.etatPaiement !== 'offerte' && s.etatPaiement !== 'annulee'
    && (s.etatPaiement === 'payee' || s.statut === 'realisee' || s.statut === 'absent'));
  return (
    <Carte className="px-4 py-1">
      <Repliable titre="Montant, paiement, facture, histoire">
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <Choix id="seance-statut" label="Statut" value={s.statut} disabled={enCours} onChange={(e) => changerStatut(e.target.value as StatutSeance)}>
                {(Object.keys(STATUTS) as StatutSeance[]).map((k) => <option key={k} value={k}>{STATUTS[k].libelle}</option>)}
              </Choix>
              <Choix id="seance-paiement" label="Paiement" value={s.etatPaiement} disabled={enCours}
                onChange={(e) => void agir(() => Clients.modifierSeance(s.id, { etatPaiement: e.target.value as EtatPaiement }))}>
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
                  void agir(() => Clients.modifierSeance(s.id, { modePaiement: v, ...(etat ? { etatPaiement: etat } : {}) }));
                }}>
                <option value="">Pas choisi</option>
                {(Object.keys(REGLEMENTS) as ModeReglement[]).filter((k) => k !== 'especes' || !aDistance(s) || s.modePaiement === 'especes')
                  .map((k) => <option key={k} value={k}>{REGLEMENTS[k]}</option>)}
              </Choix>
            )}
            {montant === null ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-second">Montant</span>
                <span className="flex items-center gap-4">
                  <span className="font-semibold tabular-nums">{montantEnClair(s.montantCentimes)}</span>
                  <Action aria-label="Modifier le montant" onClick={() => setMontant(String(s.montantCentimes / 100))}>Modifier</Action>
                </span>
              </div>
            ) : (
              <form className="flex flex-wrap items-end justify-end gap-2" onSubmit={(e) => {
                e.preventDefault();
                const c = centimesDepuis(montant);
                if (c === null) { onRefus('Le montant ne se lit pas : un nombre, en euros.'); return; }
                void agir(() => Clients.modifierSeance(s.id, { montantCentimes: c })).then((ok) => { if (ok) setMontant(null); });
              }}>
                <Champ id="seance-montant" label="Montant (€)" inputMode="decimal" value={montant} autoFocus className="min-w-24 flex-1" onChange={(e) => setMontant(e.target.value)} />
                <Bouton intention="souligne" onClick={() => setMontant(null)}>Annuler</Bouton>
                <Bouton type="submit" disabled={enCours}>Enregistrer</Bouton>
              </form>
            )}
            {(s.agendaEtat !== 'ecrit' || s.effaceeDeLAgenda) && <Secondaire>Ce rendez-vous n’est pas écrit dans l’agenda Google.</Secondaire>}
          </div>

          {(s.paiementEnLigne || resteAPayer(s)) && <PaiementEnLigne s={s} enCours={enCours} agir={agir} />}
          {facturable && <Facture s={s} enCours={enCours} agir={agir} />}

          <Partie titre="Histoire du rendez-vous">
            <ul className="flex flex-col gap-1.5">
              {s.mouvements.map((m) => (
                <li key={m.id} className="text-secondaire">
                  <span className="font-semibold">{NATURES[m.nature] ?? m.nature}</span> <span className="text-second">{PAR[m.par] ?? ''}, le {jourEnLettres(m.le)}</span>
                  {m.nature === 'deplacee' && m.ancienDebut && m.nouveauDebut && <span className="text-second"> : {jourEnLettres(m.ancienDebut)} {heureTexte(m.ancienDebut)} → {jourEnLettres(m.nouveauDebut)} {heureTexte(m.nouveauDebut)}</span>}
                </li>
              ))}
            </ul>
          </Partie>
        </div>
      </Repliable>
    </Carte>
  );
};
