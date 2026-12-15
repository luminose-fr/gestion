/**
 * Réglages › Alertes (SPEC §14.6.9) : recevoir les alertes de la console sur
 * cet appareil, par notification web — ce que faisait l'ancienne application d'alertes.
 *
 * Cinq états, lus de l'appareil (`lib/notificationsWeb.ts`) : non pris en
 * charge, à installer (un iPhone dans Safari), refusé, abonné, à proposer.
 * Aucun hook après un retour anticipé : tout est lu en tête, l'état décide
 * seulement de ce qui s'affiche. Monté dans les cinq états par screens.test.tsx.
 */
import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Send, Share, SquarePlus } from 'lucide-react';
import { Bouton, Carte, TitreSection } from '../ui';
import * as Clients from '../../services/clientsService';
import { Avis, EtatLecture, messageDe, useLecture } from '../Clients/commun';
import {
  abonnementActuel, empreinteAdresse, etatDeLAppareil, lireCapacites, sAbonner, seDesabonner,
  type Capacites,
} from '../../lib/notificationsWeb';

const date = (t: number) => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

export const AlertesReglages: React.FC<{ capacites?: Capacites }> = ({ capacites }) => {
  const lecture = useLecture(() => Clients.lireAppareils(), []);
  const [cap] = useState<Capacites>(() => capacites ?? lireCapacites());
  // L'empreinte de l'abonnement de cet appareil : `null` s'il n'en a pas, `undefined` tant qu'on ne sait pas.
  const [moi, setMoi] = useState<string | null | undefined>(undefined);
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    let vivant = true;
    if (!cap.serviceWorker || !cap.pushManager) { setMoi(null); return; }
    abonnementActuel()
      .then(async (a) => { const e = a ? await empreinteAdresse(a.endpoint) : null; if (vivant) setMoi(e); })
      .catch(() => { if (vivant) setMoi(null); });
    return () => { vivant = false; };
  }, [cap]);

  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} />;
  const { clePublique, appareils } = lecture.donnees;
  const abonne = !!moi && appareils.some((a) => a.id === moi);
  const etat = etatDeLAppareil(cap, abonne);

  const agir = async (geste: () => Promise<void>) => {
    setRefus(null); setInfo(null); setEnCours(true);
    try { await geste(); } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  const recevoir = () => agir(async () => {
    const a = await sAbonner(clePublique!);
    if (!a) { setInfo('Les notifications n’ont pas été autorisées.'); return; }
    const { id } = await Clients.abonnerAppareil(a);
    setMoi(id);
    await lecture.recharger();
    const r = await Clients.essayerAppareil(id);
    setInfo(r.deposee ? 'Cet appareil reçoit les alertes. Une notification d’essai vient de partir.' : 'Abonné, mais la notification d’essai n’a pas pu partir.');
  });

  const neplusRecevoir = () => agir(async () => {
    if (moi) await Clients.retirerAppareil(moi);
    await seDesabonner();
    setMoi(null);
    await lecture.recharger();
    setInfo('Cet appareil ne reçoit plus les alertes.');
  });

  const essayer = () => agir(async () => {
    const r = await Clients.essayerAppareil(moi!);
    if (r.perime) { setMoi(null); await lecture.recharger(); setInfo('L’abonnement de cet appareil avait expiré : abonnez-le de nouveau.'); }
    else setInfo(r.deposee ? 'Une notification d’essai vient de partir.' : 'Le service de notifications n’a pas répondu. Réessayez dans un moment.');
  });

  const retirer = (id: string) => agir(async () => {
    await Clients.retirerAppareil(id);
    if (id === moi) { await seDesabonner(); setMoi(null); }
    await lecture.recharger();
  });

  return (
    <div className="space-y-4">
      <Carte densite="contenu" rythme>
        <TitreSection
          as="h3" titre="Cet appareil"
          sousTitre="Les alertes de la console — une réservation, un questionnaire reçu, un message qui n’a pas pu partir — en notification. Le nom de la personne et l’évènement, jamais de réponse de santé."
        />
        {!clePublique && (
          <Avis ton="alerte">Les notifications ne sont pas prêtes : la console n’a pas pu créer sa clé. Les alertes par e-mail, elles, partent.</Avis>
        )}
        {clePublique && etat === 'non_pris_en_charge' && (
          <Avis ton="neutre">Ce navigateur ne sait pas recevoir de notification web. Les alertes arrivent par e-mail.</Avis>
        )}
        {clePublique && etat === 'a_installer' && (
          <Avis ton="neutre">
            <span className="font-semibold">Sur l’iPhone, ajoutez d’abord la console à l’écran d’accueil.</span>{' '}
            Dans Safari, touchez <Share className="inline size-4 align-text-bottom" aria-label="Partager" />, puis
            « Sur l’écran d’accueil » <SquarePlus className="inline size-4 align-text-bottom" aria-hidden />. Ouvrez la console
            depuis la nouvelle icône Luminose et revenez ici : le bouton pour recevoir les alertes apparaîtra.
          </Avis>
        )}
        {clePublique && etat === 'refuse' && (
          <Avis ton="alerte">
            Les notifications ont été refusées pour la console sur cet appareil. Pour revenir sur ce choix : dans les
            réglages de l’appareil (sur l’iPhone, Réglages › Notifications › Luminose), ou dans ceux du site, dans le navigateur.
          </Avis>
        )}
        {clePublique && etat === 'proposer' && (
          <div><Bouton intention="principale" taille="petit" disabled={enCours || moi === undefined} onClick={recevoir}><Bell /> Recevoir les alertes sur cet appareil</Bouton></div>
        )}
        {clePublique && etat === 'abonne' && (
          <div className="flex flex-wrap gap-2">
            <Bouton intention="secondaire" taille="petit" disabled={enCours} onClick={essayer}><Send /> Envoyer une notification d’essai</Bouton>
            <Bouton intention="secondaire" taille="petit" disabled={enCours} onClick={neplusRecevoir}><BellOff /> Ne plus recevoir sur cet appareil</Bouton>
          </div>
        )}
        {info && <Avis ton="neutre">{info}</Avis>}
        {refus && <Avis ton="erreur">{refus}</Avis>}
      </Carte>

      <Carte densite="contenu" rythme>
        <TitreSection
          as="h3" titre="Appareils abonnés"
          sousTitre={appareils.length
            ? 'Chacun reçoit les alertes réglées sur « Notification ». Cinq au plus : le plus ancien laisse sa place.'
            : 'Aucun pour l’instant : les alertes réglées sur « Notification » seules ne partent pas.'}
        />
        {appareils.length > 0 && (
          <ul className="divide-y divide-bord">
            {appareils.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-2 text-sm text-texte">
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{a.nom || 'Appareil'}</span>
                  {a.id === moi && <span className="text-secondaire"> · cet appareil</span>}
                  <span className="block text-secondaire">Depuis le {date(a.depuis)}</span>
                </span>
                <Bouton intention="discrete" taille="petit" disabled={enCours} onClick={() => retirer(a.id)}>Retirer</Bouton>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-secondaire">
          Quelles alertes, et par quel canal : <a href="#reglages/flux/tout" className="font-semibold underline">Flux › Ce qui vaut pour tout</a>, ou sur le module de chaque alerte.
        </p>
      </Carte>
    </div>
  );
};

export default AlertesReglages;
