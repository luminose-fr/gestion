/**
 * L'Oracle (SPEC §14.6.9, lot 7) — `#oracle`.
 *
 * Les commandes passées sur le site et payées chez Stancer. Les payées d'abord :
 * c'est ce qui reste à envoyer. « Marquer expédiée » une fois le colis parti ;
 * une commande dont le paiement n'est jamais venu peut être annulée.
 *
 * La facture brouillon se crée seule dans Qonto au paiement ; Florent la
 * finalise là-bas, comme avant.
 */
import React, { useState } from 'react';
import { Bouton, Carte, FOCUS, Pastille, Secondaire, TitreCarte, CLASSES_LIBELLE } from '../charte';
import { ChampSuffixe } from '../charte/reglage';
import { useGardeQuitter } from '../../lib/garde';
import { Bandeau } from '../charte/bandeau';
import * as Clients from '../../services/clientsService';
import { centimesDepuis, euros, EtatLecture, messageDe, useLecture } from '../Clients/commun';

const jourCourt = (instant: number) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }).format(instant);

const ETAT: Record<Clients.CommandeOracle['statut'], { ton: 'succes' | 'alerte' | 'neutre'; libelle: string }> = {
  payee: { ton: 'alerte', libelle: 'À expédier' },
  en_attente: { ton: 'neutre', libelle: 'Paiement en attente' },
  expediee: { ton: 'succes', libelle: 'Expédiée' },
  annulee: { ton: 'neutre', libelle: 'Annulée' },
};

const Ligne: React.FC<{ c: Clients.CommandeOracle; premiere: boolean; enCours: boolean; agir: (c: Clients.CommandeOracle, geste: 'expediee' | 'annuler') => void }> = ({ c, premiere, enCours, agir }) => (
  <li className={`flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-2.5 md:flex-nowrap ${premiere ? '' : 'border-t border-bord'}`}>
    <div className="min-w-0 flex-1">
      <span className="block truncate font-semibold">{`${c.prenom} ${c.nom}`.trim()}{c.quantite > 1 ? ` · ${c.quantite} exemplaires` : ''}</span>
      <span className="block whitespace-pre-line text-secondaire text-second">{c.adresse}</span>
      {c.facturation && (
        <span className="block whitespace-pre-line text-secondaire text-second">
          {`Facturation : ${c.facturationNom ? `${c.facturationNom}\n` : ''}${c.facturation}`}
        </span>
      )}
      <span className="block truncate text-secondaire text-second">
        {c.email}{c.telephone ? ` · ${c.telephone}` : ''} · commandée le {jourCourt(c.creeeLe)}
        {c.expedieeLe ? ` · expédiée le ${jourCourt(c.expedieeLe)}` : ''}
        {c.factureNumero ? ` · facture ${c.factureNumero}` : c.statut !== 'en_attente' && c.statut !== 'annulee' && !c.facturee ? ' · facture pas encore créée' : ''}
      </span>
    </div>
    <span className="flex items-center gap-2">
      {c.test && <Pastille ton="neutre">Essai</Pastille>}
      <Pastille ton={ETAT[c.statut].ton}>{ETAT[c.statut].libelle}</Pastille>
    </span>
    <span className="w-20 text-right font-semibold tabular-nums">{euros(c.montantCentimes)}</span>
    {c.statut === 'payee' && <Bouton taille="petit" disabled={enCours} onClick={() => agir(c, 'expediee')}>Marquer expédiée</Bouton>}
    {c.statut === 'en_attente' && <Bouton taille="petit" intention="souligne" disabled={enCours} onClick={() => agir(c, 'annuler')}>Annuler</Bouton>}
  </li>
);

const enSaisie = (centimes: number) => String(centimes / 100).replace('.', ',');

/**
 * Le prix de l'Oracle (17/12/2026) : celui que le site demande, port compris, et la part du port
 * que la facture distingue. Il ne vit qu'ici ; une commande déjà passée garde le sien.
 */
const PrixOracle: React.FC = () => {
  const lecture = useLecture(() => Clients.lireReservation(), []);
  const lus = lecture.phase === 'prete' ? lecture.donnees.reglages : null;
  const initial = { prix: enSaisie(lus?.oracle_prix_centimes ?? 0), port: enSaisie(lus?.oracle_port_centimes ?? 0) };
  const [s, setS] = useState<typeof initial | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const v = s ?? initial;
  const modifie = !!s && (s.prix !== initial.prix || s.port !== initial.port);
  useGardeQuitter(modifie);
  if (!lus) return null;

  const poser = (k: 'prix' | 'port') => (e: React.ChangeEvent<HTMLInputElement>) => { setRefus(null); setS({ ...v, [k]: e.target.value }); };
  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    const prix = centimesDepuis(v.prix);
    const port = centimesDepuis(v.port);
    if (prix === null || port === null) { setRefus('Un montant ne se lit pas : un nombre, en euros.'); return; }
    if (port > prix) { setRefus('Le port ne peut pas dépasser le prix.'); return; }
    setEnCours(true);
    try {
      await Clients.modifierReglages({ oracle_prix_centimes: prix, oracle_port_centimes: port });
      await lecture.recharger();
      setS(null);
    } catch (err) { setRefus(messageDe(err)); }
    finally { setEnCours(false); }
  };
  return (
    <form onSubmit={enregistrer}><Carte className="flex flex-col gap-3 px-4 py-3">
      <TitreCarte as="h2">Prix sur le site</TitreCarte>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col items-start gap-1"><span className={CLASSES_LIBELLE}>Un exemplaire, port compris</span>
          <ChampSuffixe suffixe="€" inputMode="decimal" aria-label="Prix d’un exemplaire, port compris" value={v.prix} onChange={poser('prix')} modifie={!!s && v.prix !== initial.prix} /></label>
        <label className="flex flex-col items-start gap-1"><span className={CLASSES_LIBELLE}>Dont le port</span>
          <ChampSuffixe suffixe="€" inputMode="decimal" aria-label="Part du port" value={v.port} onChange={poser('port')} modifie={!!s && v.port !== initial.port} /></label>
        <Bouton type="submit" disabled={!modifie || enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Bouton>
      </div>
      {refus
        ? <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>
        : <Secondaire>Multiplié par la quantité commandée. Les commandes déjà passées gardent leur prix.</Secondaire>}
    </Carte></form>
  );
};

export const OracleView: React.FC = () => {
  const lecture = useLecture(() => Clients.lireCommandesOracle(), []);
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  const agir = async (c: Clients.CommandeOracle, geste: 'expediee' | 'annuler') => {
    setEnCours(true);
    setRefus(null);
    try {
      if (geste === 'expediee') await Clients.marquerCommandeExpediee(c.id);
      else await Clients.annulerCommandeOracle(c.id);
      await lecture.recharger();
    } catch (e) { setRefus(messageDe(e)); }
    finally { setEnCours(false); }
  };

  const aExpedier = lecture.phase === 'prete' ? lecture.donnees.commandes.filter((c) => c.statut === 'payee').length : 0;
  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-4 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      <Bandeau titre="L’Oracle" />
      {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      {lecture.phase !== 'prete' ? <EtatLecture lecture={lecture} titre="Lecture des commandes" /> : (
        <>
          {lecture.donnees.page === 'sans_page' && (
            <Carte className="px-4 py-3">
              <p className="font-semibold">La commande sur le site est en attente.</p>
              {/* L'adresse du site se saisit dans la console depuis le 10/12/2026 (règle « Code ou console ») ; la page, elle, est fixe. */}
              <Secondaire>Il manque l’adresse du site : les commandes de l’Oracle ne peuvent pas être payées en ligne. <a href="#reglages/services/site" className={`rounded-controle font-semibold text-marque underline hover:no-underline ${FOCUS}`}>La saisir dans Système et services › Site luminose.fr</a></Secondaire>
            </Carte>
          )}
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-second">À expédier</span>
            <span className="font-titre text-ecran-tel md:text-ecran tabular-nums">{aExpedier}</span>
          </p>
          {lecture.donnees.commandes.length === 0 ? (
            <Carte className="px-4 py-4"><p>Aucune commande pour l’instant.</p></Carte>
          ) : (
            <Carte as="div" className="overflow-hidden">
              <ul>{lecture.donnees.commandes.map((c, i) => <Ligne key={c.id} c={c} premiere={i === 0} enCours={enCours} agir={(x, g) => void agir(x, g)} />)}</ul>
            </Carte>
          )}
          <Secondaire>La facture brouillon se crée dans Qonto au paiement : finalisez-la là-bas avant l’envoi.</Secondaire>
          <PrixOracle />
        </>
      )}
    </div>
  );
};

export default OracleView;
