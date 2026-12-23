/**
 * Les espaces de la base des clients, au premier niveau de la barre latérale
 * (décision de Florent du 27/11/2026, qui remplace les onglets du §15.4) :
 *
 *   #clients                      les fiches
 *   #clients/nouvelle             une nouvelle fiche
 *   #clients/<id>                 une fiche
 *   #clients/questionnaire/<id>   un questionnaire de santé (lot 8)
 *   #clients/rattacher            ce qui attend une fiche (lot 8)
 *   #agenda[/semaine/<lundi>]     le planning, à la semaine
 *   #agenda/jour/<date>           le planning, un seul jour
 *   #agenda/mois/<premier>        le planning, au mois
 *   #agenda/poser                 le planning, « Poser un rendez-vous » ouvert
 *   #agenda/<id>                  une séance et ses notes
 *   #stages[/nouveau|/<id>]       les stages (EvenementsView.tsx)
 *
 * `#seances` et `#evenements`, les adresses d'avant la refonte (lot 2),
 * sont remplacées par App sans entrée d'historique.
 *   #professionnels               les professionnels (ProfessionnelsView.tsx)
 *
 * Chaque espace lit lui-même la suite de son adresse : App ne connaît que
 * l'espace. Des identifiants et des dates, jamais un nom (§15.2, règle 3).
 */
import React, { useEffect } from 'react';
import { FichesView } from './FichesView';
import { NouvelleFicheView } from './NouvelleFicheView';
import { FicheView } from './FicheView';
import { SeanceView } from './SeanceView';
import { agendaRetenu, PlanningView } from './PlanningView';
import { QuestionnaireView } from './QuestionnaireView';
import { RattacherView } from './RattacherView';
import { useAdresse } from './commun';

export const EspaceClients: React.FC = () => {
  const [premier, second] = useAdresse();
  if (!premier) return <FichesView />;
  if (premier === 'toutes') return <FichesView vue="toutes" />;
  if (premier === 'rattacher') return <RattacherView />;
  if (premier === 'questionnaire' && second) return <QuestionnaireView key={second} id={decodeURIComponent(second)} />;
  if (premier === 'nouvelle') return <NouvelleFicheView />;
  return <FicheView key={premier} id={decodeURIComponent(premier)} />;
};

const VUES = ['jour', 'semaine', 'mois'] as const;

export const EspaceSeances: React.FC = () => {
  const [premier, second] = useAdresse();
  // `#agenda` tout court — le fil d'une séance, la barre latérale — rend la
  // semaine que Florent regardait, pas la semaine en cours (Florent, 01/12).
  const retenu = premier ? null : agendaRetenu();
  const adresseRetenue = retenu && `#agenda/${retenu.vue}/${retenu.date}`;
  // L'adresse dit la semaine affichée, sans entrée d'historique en plus. Après le rendu, et
  // seulement si elle est encore nue : écrite pendant le rendu, elle effaçait celle que le
  // premier clic sur « semaine suivante » venait de poser, et ce clic se perdait (22/12/2026).
  useEffect(() => {
    if (adresseRetenue && /^#(agenda|seances)$/.test(window.location.hash)) window.history.replaceState(null, '', adresseRetenue);
  }, [adresseRetenue]);
  if (premier === 'poser') return <PlanningView vue="semaine" poser />;
  // L'écran Calendly, retiré le 28/11/2026 : son ancienne adresse mène à la semaine.
  if (premier === 'calendly') return <PlanningView vue="semaine" />;
  if (retenu) return <PlanningView vue={retenu.vue} date={retenu.date} />;
  if (!premier || (VUES as readonly string[]).includes(premier)) {
    return <PlanningView vue={(premier as (typeof VUES)[number]) ?? 'semaine'} date={second} />;
  }
  return <SeanceView key={premier} id={decodeURIComponent(premier)} />;
};
