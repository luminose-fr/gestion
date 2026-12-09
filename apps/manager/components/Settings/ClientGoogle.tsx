/**
 * Réglages › Console › Connexions : la ligne du client OAuth de Google
 * (demande de Florent du 30/11/2026 — « il pourrait aller dans cette même
 * liste, sous le même style d'affichage »). Il vivait dans Agenda Google ; il
 * rejoint les clés des fournisseurs parce que c'est la même chose pour qui
 * l'utilise : un accès à un service tiers, posé une fois, qui ne revient
 * jamais à l'écran.
 *
 * Elle lit la base des clients (l'état de l'agenda y est rangé) : sans base
 * reliée, la ligne le dit au lieu d'offrir un champ qui serait refusé.
 */
import React, { useState } from 'react';
import { CheckCircle2, Save } from 'lucide-react';
import { Bouton, CLASSES_CHAMP } from '../ui';
import { EnCours } from '../Feedback';
import * as Clients from '../../services/clientsService';
import { messageDe, useLecture } from '../Clients/commun';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';

export const LigneClientGoogle: React.FC = () => {
  const lecture = useLecture(() => Clients.lireAgenda(), []);
  const [ouvert, setOuvert] = useState(false);
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);

  const etat = lecture.phase === 'prete' ? lecture.donnees : null;
  const pose = etat?.clientPose ?? false;
  const fermer = () => { setOuvert(false); setClientId(''); setSecret(''); setRefus(null); };

  const poser = async () => {
    setEnCours(true);
    setRefus(null);
    try {
      await Clients.poserClientAgenda(clientId.trim(), secret.trim());
      fermer();
      await lecture.recharger();
    } catch (e) {
      setRefus(messageDe(e));
    } finally {
      setEnCours(false);
    }
  };

  return (
    <li className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="font-semibold text-sm text-texte">Google Agenda <span className="font-normal text-second">· client OAuth</span></h3>
          {etat && (pose ? (
            <span className="flex items-center gap-1.5 text-micro font-bold px-2 py-1 rounded-full bg-succes/10 text-succes border border-succes/30">
              <CheckCircle2 className="w-3 h-3" /> Posé
            </span>
          ) : (
            <span className="text-micro font-bold px-2 py-1 rounded-full bg-fond text-texte border border-bord">Aucun client</span>
          ))}
          {lecture.phase === 'chargement' && <span className="text-micro text-second">Lecture…</span>}
          {lecture.phase !== 'prete' && lecture.phase !== 'chargement' && (
            <span className="text-micro text-second">Se règle quand la base des clients est reliée.</span>
          )}
        </div>
        {etat && !(ouvert || !pose) && (
          <Bouton type="button" intention="principale" onClick={() => setOuvert(true)}>Modifier le client</Bouton>
        )}
      </div>
      {etat && (ouvert || !pose) && (
        <form className="flex flex-col gap-2 md:flex-row md:items-center" onSubmit={(e) => { e.preventDefault(); void poser(); }}>
          <input {...SANS_SUGGESTION} type="text" spellCheck={false} aria-label="ID client Google" placeholder="ID client…"
            value={clientId} onChange={(e) => setClientId(e.target.value)} className={`${CLASSES_CHAMP} flex-1 min-w-0 font-mono`} />
          <input {...SANS_SUGGESTION} type="password" spellCheck={false} aria-label="Code secret du client Google" placeholder="Code secret…"
            value={secret} onChange={(e) => setSecret(e.target.value)} className={`${CLASSES_CHAMP} flex-1 min-w-0 font-mono`} />
          {pose && <Bouton type="button" intention="discrete" className="shrink-0" onClick={fermer}>Annuler</Bouton>}
          <Bouton type="submit" intention="principale" className="shrink-0"
            disabled={enCours || clientId.trim().length < 10 || secret.trim().length < 10}>
            {enCours ? <EnCours label="Pose…" /> : <><Save className="w-3.5 h-3.5" /> Poser</>}
          </Bouton>
        </form>
      )}
      {etat && (ouvert || !pose) && (
        <p className="text-micro text-second">
          {pose
            ? 'Le remplacer oublie l’autorisation : il faudra reconnecter l’agenda dans Pratique › Agenda Google.'
            : 'Créé dans Google Cloud (Identifiants → ID client OAuth → Application Web). Ensuite, Pratique › Agenda Google pour relier l’agenda.'}
        </p>
      )}
      {refus && <p className="text-xs font-semibold text-erreur">{refus}</p>}
    </li>
  );
};

export default LigneClientGoogle;
