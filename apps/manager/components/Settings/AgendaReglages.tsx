/**
 * L'agenda Google (SPEC §14.12), dans la fiche Google de Réglages › Services
 * depuis le 10/12/2026 (passation 08) : l'entrée Pratique › Agenda Google a
 * disparu. Restent ici le choix des agendas et ce que dit le retour de Google ;
 * le client OAuth et le compte connecté sont dans `ServicesReglages.tsx`.
 */
import React, { useState } from 'react';
import { Bouton, Carte, TitreSection } from '../ui';
import * as Clients from '../../services/clientsService';
import { Avis, CLASSES_SELECT, EtatLecture, messageDe, useLecture } from '../Clients/commun';

/** Ce que le retour de Google a dit, lu dans l'adresse (`#reglages/services/google?agenda=…`). */
export const ISSUES_AGENDA: Record<string, { ton: 'neutre' | 'erreur'; texte: string }> = {
  relie: { ton: 'neutre', texte: 'Votre agenda est relié.' },
  refuse: { ton: 'erreur', texte: 'Google n’a pas donné l’autorisation. Recommencez, et acceptez l’accès à l’agenda.' },
  lien_echu: { ton: 'erreur', texte: 'La demande a expiré (dix minutes). Recommencez.' },
  echec: { ton: 'erreur', texte: 'Google a refusé l’échange. Vérifiez l’identifiant, le secret et l’adresse de retour du client OAuth.' },
};

export const issueAgendaDeLAdresse = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('agenda');

/** Les agendas du compte : lesquels rendent Florent indisponible, et lequel reçoit les rendez-vous. */
export const ChoixDesAgendas: React.FC<{ nu?: boolean }> = ({ nu = false }) => {
  const lecture = useLecture(() => Clients.lireAgendas(), []);
  const [lus, setLus] = useState<string[] | null>(null);
  const [ecrit, setEcrit] = useState<string | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  const [fait, setFait] = useState(false);

  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} titre="Lecture de vos agendas" />;
  const { agendas } = lecture.donnees;
  const choisis = lus ?? lecture.donnees.lecture;
  const cible = ecrit ?? lecture.donnees.ecriture;
  const modifie = JSON.stringify([...choisis].sort()) !== JSON.stringify([...lecture.donnees.lecture].sort()) || cible !== lecture.donnees.ecriture;

  const enregistrer = async () => {
    setRefus(null);
    try {
      await Clients.choisirAgendas(choisis, cible);
      await lecture.recharger();
      setLus(null); setEcrit(null); setFait(true);
    } catch (e) { setRefus(messageDe(e)); }
  };

  const contenu = (
    <>
      {!nu && (
        <TitreSection
          as="h3" titre="Vos agendas"
          sousTitre={modifie ? <span className="text-alerte">Modifications non enregistrées.</span> : fait ? 'Enregistré.' : undefined}
          action={<Bouton taille="petit" intention="principale" disabled={!modifie || choisis.length === 0} onClick={enregistrer}>Enregistrer</Bouton>}
        />
      )}
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold text-texte">Agendas lus pour les disponibilités</legend>
        {agendas.map((a) => (
          <label key={a.id} className="flex items-center gap-2 text-sm text-texte">
            <input type="checkbox" checked={choisis.includes(a.id)}
              onChange={(e) => { setFait(false); setLus(e.target.checked ? [...choisis, a.id] : choisis.filter((x) => x !== a.id)); }} />
            {a.nom}{a.principal ? ' (principal)' : ''}
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor="agenda-ecriture" className="mb-1 block text-sm font-semibold text-texte">Agenda où s’écrivent les rendez-vous</label>
        <select id="agenda-ecriture" className={CLASSES_SELECT} value={cible} onChange={(e) => { setFait(false); setEcrit(e.target.value); }}>
          {agendas.filter((a) => a.ecriture).map((a) => <option key={a.id} value={a.id}>{a.nom}{a.principal ? ' (principal)' : ''}</option>)}
        </select>
      </div>
      {refus && <Avis ton="erreur">{refus}</Avis>}
      {/* Dans la fiche Google, la section porte déjà le titre : l'enregistrement passe en bas. */}
      {nu && (
        <div className="flex items-center gap-3">
          <Bouton taille="petit" intention="principale" disabled={!modifie || choisis.length === 0} onClick={enregistrer}>Enregistrer</Bouton>
          {modifie ? <span className="text-xs text-alerte">Modifications non enregistrées.</span> : fait ? <span className="text-xs text-second">Enregistré.</span> : null}
        </div>
      )}
    </>
  );
  return nu ? <div className="space-y-3">{contenu}</div> : <Carte densite="contenu" rythme>{contenu}</Carte>;
};

