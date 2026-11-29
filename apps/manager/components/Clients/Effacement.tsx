/**
 * Effacer une personne, sur sa demande (SPEC §14.2, règle 8 ; §14.13.3).
 *
 * Un geste qui ne se défait pas : la fenêtre dit d'abord ce qui partira — en
 * nombres, lus sur le serveur —, ce qui reste — les paiements, pièces
 * comptables, et ce qui vit hors de la console —, combien de temps
 * l'historique de la base et les sauvegardes le gardent encore ; puis elle
 * demande de retaper le prénom et le nom.
 *
 * Pas de hook après un retour anticipé (CLAUDE.md) : la fenêtre est toujours
 * montée, ouverte ou fermée.
 */
import React, { useEffect, useState } from 'react';
import { Bouton, Champ, Fenetre, Secondaire } from '../charte';
import * as Clients from '../../services/clientsService';
import { aller, messageDe } from './commun';

const pluriel = (n: number, mot: string, motPluriel = `${mot}s`) => `${n} ${n > 1 ? motPluriel : mot}`;

export const EffacerLaPersonne: React.FC<{ fiche: { id: string; prenom: string; nom: string } }> = ({ fiche }) => {
  const [ouverte, setOuverte] = useState(false);
  const [bilan, setBilan] = useState<Clients.BilanEffacement | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    if (!ouverte) return;
    setBilan(null); setConfirmation(''); setRefus(null);
    Clients.apercuEffacement(fiche.id).then(setBilan).catch((e) => setRefus(messageDe(e)));
  }, [ouverte, fiche.id]);

  const effacer = async () => {
    setEnCours(true);
    setRefus(null);
    try {
      await Clients.effacerLaPersonne(fiche.id, confirmation);
      setOuverte(false);
      aller('clients');
    } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  return (
    <>
      <div className="flex justify-end">
        <Bouton taille="petit" intention="souligne" className="!text-sens-erreur" onClick={() => setOuverte(true)}>
          Effacer cette personne…
        </Bouton>
      </div>
      <Fenetre ouverte={ouverte} titre={`Effacer ${fiche.prenom} ${fiche.nom}`} onFermer={() => setOuverte(false)}
        actions={<>
          <Bouton intention="souligne" onClick={() => setOuverte(false)} disabled={enCours}>Annuler</Bouton>
          <Bouton className="!border-sens-erreur !bg-sens-erreur" disabled={enCours || !bilan || !confirmation.trim()} onClick={() => void effacer()}>
            {enCours ? 'Effacement…' : 'Effacer définitivement'}
          </Bouton>
        </>}>
        <div className="flex flex-col gap-3">
          <p>
            L’effacement retire la fiche et tout ce qui mène à cette personne. <span className="font-semibold">Il ne se défait pas.</span>
          </p>
          {bilan ? (
            <ul className="list-disc pl-5">
              <li>la fiche, ses notes, sa personne de confiance ;</li>
              <li>{pluriel(bilan.seances, 'séance')}, avec leurs notes et leurs résumés ;</li>
              <li>{pluriel(bilan.inscriptions, 'inscription')} à un stage ;</li>
              <li>{pluriel(bilan.sante, 'questionnaire de santé', 'questionnaires de santé')} ;</li>
              <li>les demandes reçues du site qui portent son e-mail ou son téléphone.</li>
            </ul>
          ) : !refus && <Secondaire>Calcul de ce qui sera retiré…</Secondaire>}
          <Secondaire>
            Restent : {bilan ? pluriel(bilan.paiements, 'paiement') : 'ses paiements'}, détachés d’elle (pièces comptables) ; ce qui vit hors
            de la console — les factures dans Qonto, les évènements de votre agenda Google, vos e-mails. L’historique de la base garde
            l’état d’avant pendant 7 jours, et les sauvegardes jusqu’à leur terme (30 jours) : une restauration rejoue l’effacement.
          </Secondaire>
          <Champ id="confirmation-effacement" label={`Pour confirmer, tapez « ${fiche.prenom} ${fiche.nom} »`} value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)} autoComplete="off" />
          {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
        </div>
      </Fenetre>
    </>
  );
};
