/**
 * Réglages › Mes alertes (17/12/2026) : où vous arrivent vos alertes. L'adresse e-mail vivait
 * dans la fiche Google, les appareils dans « Alertes », le choix des canaux en double dans le Flux :
 * les deux premiers sont réunis ici ; le canal de chaque alerte reste sur son module du Flux.
 */
import React from 'react';
import { Carte, TitreSection } from '../ui';
import { AlertesReglages } from './AlertesReglages';
import { AdresseDesAlertes } from './ServicesReglages';

export const MesAlertes: React.FC = () => (
  <div className="flex flex-col gap-5">
    <Carte densite="contenu" rythme>
      <TitreSection as="h3" titre="Par e-mail" sousTitre="L’adresse où partent les alertes réglées sur « E-mail »." />
      <AdresseDesAlertes />
    </Carte>
    <AlertesReglages />
  </div>
);

export default MesAlertes;
