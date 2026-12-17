/**
 * Réglages › Coordonnées et habillage (17/12/2026) : ce que les messages reprennent — l'IBAN, le
 * téléphone, le nom des SMS, la signature — et l'habillage des e-mails, avec l'aperçu. C'était la
 * « Mise en page des e-mails », derrière un bouton du Flux : on y cherchait l'IBAN sans le trouver.
 * L'écran n'a pas changé ; il a une rubrique à lui.
 */
import React from 'react';
import * as Clients from '../../services/clientsService';
import { EtatLecture, useLecture } from '../Clients/commun';
import { MiseEnPagePage } from './MessagesReglages';

export const CoordonneesReglages: React.FC = () => {
  const messages = useLecture(() => Clients.lireMessages(), []);
  if (messages.phase !== 'prete') return <EtatLecture lecture={messages} />;
  return <MiseEnPagePage d={messages.donnees} recharger={messages.recharger} />;
};

export default CoordonneesReglages;
