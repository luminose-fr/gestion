/**
 * Paiements — `#paiements` (CB), `#paiements/virement`, `#paiements/especes`.
 *
 * Trois onglets par mode de paiement (décision de Florent, 18/12/2026) : l'onglet
 * répond à « comment cet argent arrive » ; chaque ligne dit ce qu'elle paie — Séance,
 * Stage ou Oracle. Dans chaque onglet, l'attendu, l'échu en tête (c'est la dette, une
 * absence y reste due, décision du 28/11/2026), puis ce qui est à venir ; dessous, le
 * reçu des trois derniers mois. Une ligne sans mode (un rendez-vous posé sans
 * règlement, une séance importée) ne tombe entre aucun onglet : elle est au-dessus,
 * « Mode à choisir ».
 *
 * Avant, l'écran ne montrait une séance qu'une fois passée, un stage dès la place
 * gardée, et jamais l'Oracle : « 0 séance » au-dessus de séances à venir non payées.
 */
import { montant as montantEnClair } from '../../lib/format';
import React, { useState } from 'react';
import { Bouton, Carte, Choix, Etiquette, FOCUS, Pastille, Secondaire } from '../charte';
import { Bandeau, OngletsBarre } from '../charte/bandeau';
import * as Clients from '../../services/clientsService';
import type { LigneEncaissement } from '../../types-clients';
import { aller, euros, EtatLecture, jourEnLettres, messageDe, nomComplet, useAdresse, useLecture } from '../Clients/commun';

type Onglet = 'carte' | 'virement' | 'especes';
const ONGLETS: { id: Onglet; libelle: string; adresse: string }[] = [
  { id: 'carte', libelle: 'CB', adresse: 'paiements' },
  { id: 'virement', libelle: 'Virement', adresse: 'paiements/virement' },
  { id: 'especes', libelle: 'Espèces', adresse: 'paiements/especes' },
];
const NATURE: Record<LigneEncaissement['nature'], string> = { seance: 'Séance', stage: 'Stage', oracle: 'Oracle' };
/** Le geste d'encaissement d'un stage, selon l'onglet : la carte, ici, c'est le terminal (Zettle). */
const ENCAISSER_STAGE: Record<Onglet, { moyen: 'zettle' | 'virement' | 'especes'; libelle: string }> = {
  carte: { moyen: 'zettle', libelle: 'Encaissé sur place' },
  virement: { moyen: 'virement', libelle: 'Virement reçu' },
  especes: { moyen: 'especes', libelle: 'Espèces reçues' },
};

/** « depuis 9 jours », « dans 3 jours » : l'âge d'une dette, ou son échéance, d'un coup d'œil. */
const echeance = (l: LigneEncaissement) => {
  if (l.echu) {
    const jours = Math.floor((Date.now() - Date.parse(l.date)) / 86_400_000);
    return jours <= 0 ? 'aujourd’hui' : jours === 1 ? 'depuis hier' : `depuis ${jours} jours`;
  }
  const avant = Math.ceil((Date.parse(l.date) - Date.now()) / 86_400_000);
  return avant <= 0 ? 'aujourd’hui' : avant === 1 ? 'demain' : `dans ${avant} jours`;
};

type Actions = {
  enCours: boolean;
  marquerPaye: (l: LigneEncaissement) => void;
  encaisserStage: (l: LigneEncaissement, moyen: 'zettle' | 'virement' | 'especes') => void;
  choisirMode: (l: LigneEncaissement, mode: Onglet) => void;
};

const Ligne: React.FC<{ l: LigneEncaissement; onglet: Onglet | null; premiere: boolean; actions: Actions }> = ({ l, onglet, premiere, actions }) => (
  <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 md:flex-nowrap ${premiere ? '' : 'border-t border-bord'}`}>
    {/* Sur l'iPhone, le nom et la date ont leur ligne : à côté des pastilles et du montant, ils se réduisaient à « Émilie … ». */}
    <a href={`#${l.ancre}`} className={`min-w-0 flex-1 basis-full rounded-controle hover:text-marque md:basis-0 ${FOCUS}`}>
      <span className="block truncate font-semibold">{nomComplet(l.personne)}</span>
      <span className="block truncate text-secondaire text-second">
        <span className="first-letter:uppercase inline-block">{jourEnLettres(l.date)}</span> · {l.libelle}
      </span>
    </a>
    <span className="flex flex-wrap items-center gap-2">
      <Pastille>{NATURE[l.nature]}</Pastille>
      {l.absente && <Pastille ton="erreur">Absente</Pastille>}
      {l.tentative === 'refusee' && <Pastille ton="erreur">Carte refusée</Pastille>}
      {l.tentative === 'commencee' && <Pastille ton="alerte">Paiement commencé</Pastille>}
      {l.surPlace && <Pastille>Sur place</Pastille>}
      {l.etat === 'attendu' && <span className="text-secondaire text-second">{echeance(l)}</span>}
    </span>
    <span className="w-20 shrink-0 text-right font-semibold tabular-nums">{montantEnClair(l.montantCentimes)}</span>
    {onglet === null ? (
      l.nature === 'seance' ? (
        <span className="flex items-center gap-2">
        {l.etat === 'recu' && <Pastille ton="succes">Payé</Pastille>}
        <Choix label={`Mode de paiement, ${nomComplet(l.personne)}`} masquerLabel className="w-40" value="" disabled={actions.enCours}
          onChange={(e) => { if (e.target.value) actions.choisirMode(l, e.target.value as Onglet); }}>
          <option value="">Choisir…</option>
          <option value="carte">CB</option>
          <option value="virement">Virement</option>
          <option value="especes">Espèces</option>
        </Choix>
        </span>
      ) : l.etat === 'attendu' && l.nature === 'stage' ? (
        <span className="flex gap-1.5">
          {ONGLETS.map((o) => (
            <Bouton key={o.id} taille="petit" intention="borde" disabled={actions.enCours}
              onClick={() => actions.encaisserStage(l, ENCAISSER_STAGE[o.id].moyen)}>{o.libelle}</Bouton>
          ))}
        </span>
      ) : null
    ) : l.etat === 'recu' ? (
      <Pastille ton="succes">Payé</Pastille>
    ) : l.nature === 'seance' ? (
      <Bouton taille="petit" disabled={actions.enCours} onClick={() => actions.marquerPaye(l)}>Marquer payé</Bouton>
    ) : l.nature === 'stage' ? (
      <Bouton taille="petit" disabled={actions.enCours} onClick={() => actions.encaisserStage(l, ENCAISSER_STAGE[onglet].moyen)}>{ENCAISSER_STAGE[onglet].libelle}</Bouton>
    ) : null}
  </li>
);

const Bloc: React.FC<{ titre: string; lignes: LigneEncaissement[]; onglet: Onglet | null; actions: Actions; vide?: string }> = ({ titre, lignes, onglet, actions, vide }) => {
  if (!lignes.length && !vide) return null;
  return (
    <section className="flex flex-col gap-2">
      <Etiquette as="h2">{titre}{lignes.length ? ` · ${lignes.length}` : ''}</Etiquette>
      {lignes.length ? (
        <Carte as="div" className="overflow-hidden">
          <ul>{lignes.map((l, i) => <Ligne key={`${l.nature}:${l.id}`} l={l} onglet={onglet} premiere={i === 0} actions={actions} />)}</ul>
        </Carte>
      ) : <Carte className="px-4 py-4"><p>{vide}</p></Carte>}
    </section>
  );
};

const total = (lignes: LigneEncaissement[]) => lignes.reduce((t, l) => t + l.montantCentimes, 0);

export const PaiementsView: React.FC = () => {
  const [premier] = useAdresse();
  const onglet: Onglet = premier === 'virement' ? 'virement' : premier === 'especes' ? 'especes' : 'carte';
  const lecture = useLecture(() => Clients.lirePaiements(), [], 'paiements');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  const agir = async (action: () => Promise<unknown>) => {
    setEnCours(true);
    setRefus(null);
    try { await action(); await lecture.recharger(); }
    catch (e) { setRefus(messageDe(e)); }
    finally { setEnCours(false); }
  };
  const actions: Actions = {
    enCours,
    marquerPaye: (l) => void agir(() => Clients.modifierSeance(l.id, { etatPaiement: 'payee' })),
    encaisserStage: (l, moyen) => void agir(() => Clients.encaisserInscription(l.id, moyen)),
    choisirMode: (l, mode) => void agir(() => Clients.modifierSeance(l.id, { modePaiement: mode })),
  };

  const lignes = lecture.phase === 'prete' ? lecture.donnees.lignes : [];
  const attendus = (o: Onglet) => lignes.filter((l) => l.mode === o && l.etat === 'attendu');
  const ici = lignes.filter((l) => l.mode === onglet);
  const sansMode = lignes.filter((l) => l.mode === null);
  const echus = ici.filter((l) => l.etat === 'attendu' && l.echu);
  const aVenir = ici.filter((l) => l.etat === 'attendu' && !l.echu);
  const recus = ici.filter((l) => l.etat === 'recu').sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-4 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      <Bandeau onglets={<OngletsBarre<Onglet> libelle="Paiements" actif={onglet}
        onChange={(o) => aller(ONGLETS.find((x) => x.id === o)!.adresse)}
        onglets={ONGLETS.map((o) => ({ id: o.id, libelle: o.libelle, compte: lecture.phase === 'prete' ? attendus(o.id).length : undefined }))} />} />
      {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      {lecture.phase !== 'prete' ? <EtatLecture lecture={lecture} titre="Lecture des paiements" /> : (
        <>
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-second">Attendu</span>
            <span className="font-titre text-ecran-tel md:text-ecran tabular-nums">{euros(total([...echus, ...aVenir]))}</span>
            {echus.length > 0 && <span className="text-secondaire font-semibold text-sens-erreur">dont {euros(total(echus))} échu</span>}
          </p>
          <Bloc titre="Mode à choisir" lignes={sansMode} onglet={null} actions={actions} />
          <Bloc titre="Échu, non payé" lignes={echus} onglet={onglet} actions={actions} />
          <Bloc titre="À venir, non payé" lignes={aVenir} onglet={onglet} actions={actions}
            vide={echus.length ? undefined : 'Rien n’est attendu dans cet onglet.'} />
          <Bloc titre="Reçu · trois derniers mois" lignes={recus} onglet={onglet} actions={actions} vide="Rien de reçu ces trois derniers mois." />
          <Secondaire>
            {onglet === 'carte'
              ? 'Payé en ligne, une ligne passe seule dans « Reçu ». « Encaissé sur place » : le terminal, pour un stage.'
              : 'Encaisser un stage à la main demande la facture brouillon. Une séance s’encaisse aussi depuis son écran.'}
          </Secondaire>
        </>
      )}
    </div>
  );
};

export default PaiementsView;
