/**
 * Réglages › Sécurité : les clés d'accès (SPEC §14.11, phase S4 ; Touch ID,
 * choix de Florent du 29/11/2026).
 *
 * Une clé par appareil — le Mac, l'iPhone ; une clé du trousseau iCloud vaut
 * pour tous les appareils du compte. Tant qu'aucune n'existe, le mot de passe
 * ouvre l'éditorial mais pas les données des clients. Ensuite, la connexion
 * demande les deux.
 *
 * La base ne range que la clé publique : rien ici ne permet de se connecter.
 */
import React, { useState } from 'react';
import { dateLue } from '@luminose/pratique';
import { Bouton, Carte, Pastille, Secondaire, TitreCarte } from '../charte';
import { ajouterCle, lireCles, retirerCle } from '../../auth';
import { EtatLecture, messageDe, useLecture } from '../Clients/commun';

const date = dateLue({ day: 'numeric', month: 'long', year: 'numeric' });

export const SecuriteReglages: React.FC = () => {
  const lecture = useLecture(() => lireCles(), []);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);

  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} titre="Lecture des clés d’accès" />;
  const { cles, deuxFacteurs } = lecture.donnees;

  const agir = async (geste: () => Promise<void>) => {
    setRefus(null);
    setEnCours(true);
    try { await geste(); await lecture.recharger(); } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  return (
    <div className="flex flex-col gap-5">
      <Carte as="section" aria-labelledby="titre-cles" className="flex flex-col gap-3 px-5 py-4">
        <div className="flex items-center gap-2">
          <TitreCarte id="titre-cles" className="flex-1">Clés d’accès</TitreCarte>
          {deuxFacteurs ? <Pastille ton="succes">Session ouverte avec une clé</Pastille> : <Pastille ton="alerte">Session au mot de passe seul</Pastille>}
        </div>
        <Secondaire>
          La connexion demande le mot de passe, puis Touch ID. Les données des clients ne s’ouvrent qu’avec une clé.
          Ajoutez une clé sur chaque appareil dont vous vous servez, pour ne pas dépendre d’un seul.
        </Secondaire>

        {cles.length === 0 ? (
          <p className="rounded-carte border border-bord bg-fond px-4 py-3">
            Aucune clé pour l’instant : les données des clients sont fermées. Ajoutez la première depuis cet appareil.
          </p>
        ) : (
          <ul className="flex flex-col">
            {cles.map((c, i) => (
              <li key={c.id} className={`flex items-center gap-3 py-2.5 ${i > 0 ? 'border-t border-bord' : ''}`}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">{c.appareil ?? 'Clé d’accès'}</span>
                  <Secondaire>Ajoutée le {date.format(c.creeeLe)}{c.utiliseeLe ? ` · dernière connexion le ${date.format(c.utiliseeLe)}` : ' · pas encore servi'}</Secondaire>
                </span>
                {cles.length > 1 && deuxFacteurs && (
                  <Bouton taille="petit" intention="souligne" className="!text-sens-erreur" disabled={enCours}
                    onClick={() => { if (window.confirm(`Retirer la clé « ${c.appareil ?? 'Clé d’accès'} » ? Cet appareil ne pourra plus ouvrir Gestion.`)) void agir(() => retirerCle(c.id)); }}>
                    Retirer
                  </Bouton>
                )}
              </li>
            ))}
          </ul>
        )}

        {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Bouton disabled={enCours || (cles.length > 0 && !deuxFacteurs)} onClick={() => void agir(ajouterCle)}>
            {enCours ? 'Touch ID…' : cles.length ? 'Ajouter une clé sur cet appareil' : 'Créer ma clé d’accès'}
          </Bouton>
          {cles.length > 0 && !deuxFacteurs && <Secondaire>Reconnectez-vous avec une clé pour en ajouter une autre.</Secondaire>}
        </div>
      </Carte>
      <Secondaire>
        Appareil perdu, et plus aucune clé : les clés se retirent depuis la VM (la commande est dans la migration 0019),
        la connexion repasse au mot de passe seul, et l’on en crée une nouvelle ici.
      </Secondaire>
    </div>
  );
};
