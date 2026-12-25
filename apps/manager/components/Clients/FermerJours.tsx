/**
 * « Fermer des jours » : une plage de dates fermée d'un geste (congés). La fenêtre s'ouvre depuis
 * Réglages › Agenda et réservations › Horaires, avec les dates d'exception ; elle a quitté l'Agenda
 * le 25/12/2026 (Florent : « utile, mais très rarement »).
 */
import React, { useEffect, useState } from 'react';
import { dateLue } from '@luminose/pratique';
import { Bouton, Champ, Fenetre, FOCUS, Pastille, Secondaire } from '../charte';
import * as Clients from '../../services/clientsService';
import type { Seance } from '../../types-clients';
import { aujourdhui, heureTexte, messageDe, nomComplet, plusJours } from './commun';

const JOUR_COURT = dateLue({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Paris' });

/** Fermer des jours : une plage de dates, les séances déjà prévues dessus — fermer ne les annule pas. */
export const FermerJours: React.FC<{ onFermer: () => void; onFait: () => void }> = ({ onFermer, onFait }) => {
  const [du, setDu] = useState(aujourdhui());
  const [au, setAu] = useState(aujourdhui());
  const [prevues, setPrevues] = useState<Seance[] | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const valide = /^\d{4}-\d{2}-\d{2}$/.test(du) && /^\d{4}-\d{2}-\d{2}$/.test(au) && au >= du;
  const nbJours = valide ? Math.round((Date.parse(`${au}T12:00:00Z`) - Date.parse(`${du}T12:00:00Z`)) / 86_400_000) + 1 : 0;

  useEffect(() => {
    if (!valide || nbJours > 62) { setPrevues(null); return; }
    let vivant = true;
    Clients.seancesDeLaPeriode(du, au)
      .then((r) => { if (vivant) setPrevues(r.seances.filter((s) => s.statut === 'prevue')); })
      .catch(() => { if (vivant) setPrevues(null); });
    return () => { vivant = false; };
  }, [du, au, valide, nbJours]);

  const fermer = async () => {
    setEnCours(true);
    setRefus(null);
    try {
      // Une date après l'autre : c'est la route des dates d'exception, telle qu'elle est.
      for (let d = du; d <= au; d = plusJours(d, 1)) await Clients.poserDate(d, []);
      onFait();
    } catch (e) { setRefus(messageDe(e)); setEnCours(false); }
  };

  return (
    <Fenetre ouverte titre="Fermer des jours" onFermer={() => { if (!enCours) onFermer(); }}
      actions={<>
        <Bouton intention="souligne" onClick={onFermer} disabled={enCours}>Ne rien fermer</Bouton>
        <Bouton onClick={() => void fermer()} disabled={!valide || nbJours > 62 || enCours}>
          {enCours ? 'Fermeture…' : nbJours > 1 ? `Fermer ces ${nbJours} jours` : 'Fermer ce jour'}
        </Bouton>
      </>}>
      <div className="flex flex-col gap-4 font-charte text-courant">
        <Secondaire>Aucune réservation ne sera possible sur le site pendant ces jours.</Secondaire>
        <div className="grid grid-cols-2 gap-3">
          <Champ id="fermer-du" label="Du" type="date" value={du} onChange={(e) => { setDu(e.target.value); if (e.target.value > au) setAu(e.target.value); }} autoFocus />
          <Champ id="fermer-au" label="Au" type="date" value={au} min={du} onChange={(e) => setAu(e.target.value)} />
        </div>
        {nbJours > 62 && <p className="text-secondaire text-sens-erreur">× 62 jours au plus à la fois.</p>}
        {prevues && prevues.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-bord pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Pastille ton="alerte">{prevues.length} séance{prevues.length > 1 ? 's' : ''} déjà prévue{prevues.length > 1 ? 's' : ''}</Pastille>
              <Secondaire>Fermer les jours ne les annule pas.</Secondaire>
            </div>
            {prevues.map((s) => (
              <div key={s.id} className="flex items-center gap-3">
                <span className="w-32 flex-none text-secondaire tabular-nums">{JOUR_COURT.format(new Date(s.debut))}, {heureTexte(s.debut)}</span>
                <span className="min-w-0 flex-1 truncate">{nomComplet(s.personne)}</span>
                <a href={`#agenda/${encodeURIComponent(s.id)}`} className={`text-secondaire font-semibold text-marque underline-offset-[3px] hover:underline ${FOCUS}`}>Ouvrir</a>
              </div>
            ))}
          </div>
        )}
        {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      </div>
    </Fenetre>
  );
};
