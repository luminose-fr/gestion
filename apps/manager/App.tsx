import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { RefreshCw, LogOut, AlertCircle, Cpu, ChevronDown } from 'lucide-react';
import { ContentItem, ContentStatus, AIModel, Serie, Verdict, Platform, isObjectif, isProfondeur } from './types';
import * as Api from './services/apiService';
import * as StorageService from './services/storageService';
import {
  AI_ACTIONS, VIDEO_DIRECTE, bodyJsonToText, buildSerieContextSection, familleDeAction, premierRangLibre,
  etapeCourante, dernierFait, resumerLeFait, momentDuFait, estEtape,
  type Etape, type EtapeCourante, type PlanSeriesEntry, type SerieSibling,
} from '@luminose/editorial';
import type { ResumeFils, ResumeMontages } from '@luminose/shared';
import * as AiService from './services/aiService';
import * as Activite from './services/activityService';
import { enregistrerCatalogue, modelesDeTexte, propositionsAVoir } from './services/catalogueModeles';
import { generateSeriePlan } from './services/seriesService';

import { PERSONAS_NAV, personaParId, cheminPersona } from './components/Settings/apercus';
import { BLOCS, CORPUS_SECTIONS, CorpusSection, isBloc, isCorpusSection } from './components/Corpus/sections';
import { fetchDocumentsCorpus, fetchInbox } from './services/apiService';
import {
  SettingsSection, isSettingsSection, sectionDAvant, serviceDAvant, PAGE_D_OUVERTURE, PAGE_SANS_BASE,
  RUBRIQUES, PAGES_REGLAGES, pageVisible, rubriqueDe,
  grouperParAdaptateur,
} from './components/Settings/sections';
import { SERVICES } from './components/Settings/services';
import { comptesDeNavigation, lireDonnees as lireDonneesServices } from './components/Settings/ServicesReglages';
import { lireFlux, lireAujourdhui, seancesDuJour, lireComptesOracle } from './services/clientsService';
import { modulesBloques } from '@luminose/pratique';
import AnalysisModal from './components/AnalysisModal';
import { LoginPage, SessionExpiree } from './components/LoginPage';
import { isAuthenticated, logout, SESSION_EXPIREE } from './auth';
import { AlertModal } from './components/CommonModals';
import { BandeauActivite, EnCours, FiletActivite, Patience } from './components/Feedback';
import { ecran, TitreEcran } from './components/ui';

// Components refactorisés
import { BarreLaterale, BarreDuBas, FeuilleAjouter, EcranPlus, ListeSecondNiveau, useReception, type IdNav, type Geste, type ComptesNav } from './components/charte/cadre';
import { Bandeau, OngletsBarre, SlotsBandeauContext } from './components/charte/bandeau';
import { Recherche, type Resultat } from './components/charte/Recherche';
import { PRATIQUE, EDITORIAL, AUJOURDHUI } from './components/charte/cadre';
import { proposerSaisie } from './components/Clients/NouvelleFicheView';
import { peutQuitter } from './lib/garde';
import { surChangement } from './lib/changements';
import type { ModeSuppressionSerie } from '@luminose/shared';
import { SeriePlanView } from './components/Series/SeriePlanView';
import { ConversationsView, type FiltreGeste, type DernierMot } from './components/Contenus/ConversationsView';
import { IdeesView } from './components/Contenus/IdeesView';
import { PubliesView, type VuePublies } from './components/Contenus/PubliesView';
import { LISTES, REDIRECTIONS, estListe, libelleDeListe, listeDuContenu, type ListeContenus } from './components/Contenus/listes';
import { PanneauSerie, AvancementSerie } from './components/Contenu/Serie';
import { CadreContenu, PiedContenu } from './components/Contenu/CadreContenu';
import { BandeauEnvironnement } from './components/BandeauEnvironnement';
import { PastilleEnvironnement } from './components/charte/environnement';

const SettingsSpace = lazy(() => import('./components/Settings/SettingsSpace'));
const CorpusSpace = lazy(() => import('./components/Corpus/CorpusSpace'));
const ContentEditor = lazy(() => import('./components/ContentEditor'));
const PageComposants = lazy(() => import('./components/charte/PageComposants'));
const AujourdhuiView = lazy(() => import('./components/Aujourdhui/AujourdhuiView'));
const PaiementsView = lazy(() => import('./components/Paiements/PaiementsView'));
const OracleView = lazy(() => import('./components/Oracle/OracleView'));
const PsychedelicsCalculator = lazy(() => import('./components/PsychedelicsCalculator'));
const EspaceClients = lazy(() => import('./components/Clients/Espaces').then((m) => ({ default: m.EspaceClients })));
const EspaceSeances = lazy(() => import('./components/Clients/Espaces').then((m) => ({ default: m.EspaceSeances })));
const EspaceEvenements = lazy(() => import('./components/Clients/EvenementsView'));
const EspaceProfessionnels = lazy(() => import('./components/Clients/ProfessionnelsView'));

/**
 * Les espaces de la barre latérale. Clients, Séances, Évènements et
 * Professionnels sont chacun au premier niveau (décision de Florent du
 * 27/11/2026) ; chacun lit lui-même la suite de son adresse.
 */
type SpaceView = 'social' | 'clients' | 'seances' | 'evenements' | 'professionnels' | 'oracle' | 'psychedelics' | 'corpus' | 'settings' | 'plus' | 'aujourdhui' | 'paiements';
/** Les trois listes, et `series` : l'adresse d'un plan de série (SPEC §13). */
type SocialTab = ListeContenus | 'series';


const getSpaceHash = (space: SpaceView) => {
    if (space === 'psychedelics') return 'psychedeliques';
    if (space === 'corpus') return 'corpus';
    if (space === 'settings') return 'reglages';
    // Refonte, lot 2 : Séances devient Agenda, Évènements devient Stages (docs/refonte/01, §3).
    if (space === 'seances') return 'agenda';
    if (space === 'evenements') return 'stages';
    return space;
};

const getHashState = () => {
    const [chemin, requete = ''] = window.location.hash.replace('#', '').split('?');
    const parts = chemin.split('/');
    const vuePublies: VuePublies = new URLSearchParams(requete).get('vue') === 'calendrier' ? 'calendrier' : 'liste';
    
    let space: SpaceView = 'social';
    if (parts[0] === 'clients') space = 'clients';
    if (parts[0] === 'seances' || parts[0] === 'agenda') space = 'seances';
    if (parts[0] === 'evenements' || parts[0] === 'stages') space = 'evenements';
    if (parts[0] === 'professionnels') space = 'professionnels';
    if (parts[0] === 'oracle') space = 'oracle';
    if (parts[0] === 'psychedelics' || parts[0] === 'psychedeliques') space = 'psychedelics';
    if (parts[0] === 'corpus') space = 'corpus';
    if (parts[0] === 'settings' || parts[0] === 'reglages') space = 'settings';
    if (parts[0] === 'plus') space = 'plus';
    if (parts[0] === 'aujourdhui') space = 'aujourdhui';
    if (parts[0] === 'paiements') space = 'paiements';
    
    let tab: SocialTab = 'conversations';
    if (parts[1] && (estListe(parts[1]) || parts[1] === 'series')) {
        tab = parts[1] as SocialTab;
    }

    // Sur Réglages, le deuxième segment nomme la section — même place que
    // l'onglet de Contenus, pour que l'URL reste lisible. Un troisième segment
    // nomme le rôle ouvert sous Personas, comme le bloc sous Documents :
    // une destination, pas un filtre — elle survit au rechargement.
    const settingsSection: SettingsSection =
        space === 'settings' && parts[1] && isSettingsSection(parts[1]) ? parts[1]
        : space === 'settings' && parts[1] && sectionDAvant(parts[1]) ? sectionDAvant(parts[1])!
        : PAGE_D_OUVERTURE;
    const settingsPersona: string | null =
        settingsSection === 'personas'
            ? (personaParId(parts[2])?.id ?? PERSONAS_NAV[0].id)
            : null;
    // La fiche ouverte sous Services (passation 08) : `#reglages/services/stancer`.
    // `#reglages/agenda` (le retour de Google d'avant) mène à la fiche Google.
    const settingsService: string | null =
        settingsSection !== 'services' ? null
        : parts[1] === 'services' ? (parts[2] && SERVICES.some((x) => x.id === parts[2]) ? parts[2] : null)
        : serviceDAvant(parts[1] ?? '');

    /**
     * Sur Corpus, deux segments : la section, puis le bloc quand on lit des
     * documents — `#corpus/documents/socle`. Le bloc est une destination, pas
     * un filtre : il doit survivre à un rechargement et se partager par URL.
     */
    const corpusSection: CorpusSection =
        space === 'corpus' && parts[1] && isCorpusSection(parts[1]) ? parts[1] : 'etat';

    const corpusBloc: string | null =
        corpusSection === 'documents' && parts[2] && isBloc(parts[2]) ? parts[2] : null;

    /**
     * Sur l'onglet Séries, l'URL porte DEUX identifiants :
     * `#social/series/<serie>/<contenu>/<etape>`.
     *
     * C'est ce qui permet de travailler une publication sans quitter sa série :
     * la route se souvient d'où l'on vient, et « retour » ramène au plan plutôt
     * qu'à la boîte à idées.
     */
    const surSeries = space === 'social' && tab === 'series';
    const segment = (i: number) => (parts[i] && parts[i].trim() !== '' ? parts[i] : null);

    const serieId = surSeries ? segment(2) : null;
    const itemId = surSeries ? segment(3) : segment(2);
    const etapeIndex = surSeries ? 4 : 3;
    
    /*
     * L'étape écrite dans l'adresse est respectée (rechargement, retour) ;
     * absente, le contenu s'ouvre sur son étape courante (SPEC §13.4). Les
     * noms d'avant la v2.19 restent compris.
     */
    let step: Etape | null = null;
    const ETAPES_D_AVANT: Record<string, Etape> = {
        idea: 'ouverture', postcourt: 'brouillon', interview: 'atelier', content: 'atelier',
    };
    const brut = parts[etapeIndex];
    if (brut) step = estEtape(brut) ? brut : ETAPES_D_AVANT[brut] ?? null;

    return { space, tab, settingsSection, settingsPersona, settingsService, corpusSection, corpusBloc, serieId, itemId, step, vuePublies };
};

/**
 * L'adresse qui remplace une adresse d'avant la v2.19 (SPEC §13), ou `null`.
 * Un favori, un onglet resté ouvert : aucun ne doit tomber sur un écran vide.
 */
const adresseRemplacee = (): string | null => {
    const [chemin] = window.location.hash.replace('#', '').split('?');
    const parts = chemin.split('/');
    if (parts[0] === 'videos') return 'social/conversations';
    // Les adresses d'avant la refonte (lot 2) : un lien de l'agenda Google, un favori.
    if (parts[0] === 'seances') return ['agenda', ...parts.slice(1)].join('/');
    // Les rôles IA ont quitté Réglages pour Corpus → Carte (refonte, lot 9).
    if ((parts[0] === 'reglages' || parts[0] === 'settings') && parts[1] === 'personas') return 'corpus/carte';
    // Le rangement en six rubriques (17/12/2026) : la mise en page a sa rubrique, l'export est parti
    // dans Corpus → État, le thème dans le menu.
    if (parts[0] === 'reglages' && (parts[1] === 'flux' || parts[1] === 'messages') && parts[2] === 'mise-en-page') return 'reglages/coordonnees';
    if (parts[0] === 'reglages' && parts[1] === 'backup') return 'corpus/etat';
    if (parts[0] === 'reglages' && parts[1] === 'apparence') return 'plus';
    // Règles et Messages sont devenus le Flux (15/12/2026) : un texte, la mise en page gardent leur place.
    if (parts[0] === 'reglages' && parts[1] === 'regles') return 'reglages/flux/rdv';
    if (parts[0] === 'reglages' && parts[1] === 'messages') {
        const reste = window.location.hash.includes('?') ? `?${window.location.hash.split('?')[1]}` : '';
        if (!parts[2]) return 'reglages/flux';
        return parts[2] === 'mise-en-page' ? 'reglages/coordonnees' : `reglages/flux/texte/${parts[2]}${reste}`;
    }
    if (parts[0] === 'evenements') return ['stages', ...parts.slice(1)].join('/');
    if (parts[0] !== 'social') return null;
    if (!parts[1]) return 'social/conversations';
    if (parts[1] === 'series' && !parts[2]) return 'social/conversations';
    const cible = REDIRECTIONS[parts[1]];
    if (!cible) return null;
    // Un contenu ouvert garde son identifiant et son étape : seule la liste change.
    return parts[2] ? `social/${cible.split('?')[0]}/${parts.slice(2).join('/')}` : `social/${cible}`;
};

function App() {
  const [authenticated, setAuthenticated] = useState(false);
  const [nomEnvironnement, setNomEnvironnement] = useState<Api.NomEnvironnement | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [items, setItems] = useState<ContentItem[]>([]);
  const latestItemsRef = useRef(items);
  latestItemsRef.current = items;
  const [aiModels, setAiModels] = useState<AIModel[]>([]);
  const [series, setSeries] = useState<Serie[]>([]);
  /** Modèle affecté à chaque action ; une action absente prend le modèle actif. */
  const [actionModels, setActionModels] = useState<Record<string, string>>({});
  /** Le modèle de chaque famille (03/11/2026) : le repli d'une action sans réglage. */
  const [familleModels, setFamilleModels] = useState<Record<string, string>>({});
  
  const [isInitializing, setIsInitializing] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSingleAnalyzing, setIsSingleAnalyzing] = useState(false); 
  const [error, setError] = useState<string | null>(null);
  
  const [currentSpace, setCurrentSpace] = useState<SpaceView>('social');
  const [currentSocialTab, setCurrentSocialTab] = useState<SocialTab>('conversations');
  const [currentCorpusSection, setCurrentCorpusSection] = useState<CorpusSection>('etat');
  const [currentCorpusBloc, setCurrentCorpusBloc] = useState<string | null>(null);
  /** Pastilles du panneau Corpus. Chargées à la première ouverture de l'espace,
   *  pas au démarrage : personne ne paie deux requêtes pour un espace qu'il
   *  n'ouvrira peut-être pas de la journée. */
  const [corpusCounts, setCorpusCounts] = useState<{ inbox?: number; parBloc?: Record<string, number> }>({});
  const [currentSettingsSection, setCurrentSettingsSection] = useState<SettingsSection>(PAGE_D_OUVERTURE);
  const [currentSettingsPersona, setCurrentSettingsPersona] = useState<string | null>(null);
  const [currentSettingsService, setCurrentSettingsService] = useState<string | null>(null);
  /** Les pastilles de Services et de Recette, relues à chaque lecture de ces écrans. */
  const [comptesServices, setComptesServices] = useState<{ services: number; recette: number }>({ services: 0, recette: 0 });
  /** Les envois qui attendent, dans le Flux : la pastille de son entrée (les signalements n'y comptent pas — Florent, 15/12/2026). */
  const [fluxBloques, setFluxBloques] = useState(0);
  /** Les pastilles d'Aujourd'hui (séances de la journée) et d'Oracle (commandes à expédier) — Florent, 19/12/2026. */
  const [seancesAujourdhui, setSeancesAujourdhui] = useState(0);
  const [oracleAExpedier, setOracleAExpedier] = useState(0);
  
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingSerieId, setEditingSerieId] = useState<string | null>(null);
  /** L'étape demandée par l'adresse ; `null` : le contenu s'ouvre sur son étape courante. */
  const [currentEditorStep, setCurrentEditorStep] = useState<Etape | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  /** Le geste que la liste Conversations isole ; la vue des Publiés vit dans l'adresse. */
  const [filtreGeste, setFiltreGeste] = useState<FiltreGeste>('tout');
  const [vuePublies, setVuePublies] = useState<VuePublies>('liste');
  /** « + Nouveau → Idée » : Idées s'ouvre le champ d'ajout en main. */
  const [ideeEnAvant, setIdeeEnAvant] = useState(false);
  /** « Supprimer la série », au pied du plan : la confirmation s'ouvre. */
  const [suppressionSerie, setSuppressionSerie] = useState(false);

  /**
   * Ce que les listes savent du fil et du montage de chaque contenu, sans
   * l'ouvrir (SPEC §13.7) : c'est de là que l'étape se calcule. Lus avec la
   * synchronisation, et relus en quittant un contenu — c'est là qu'ils ont pu
   * changer. `null` tant qu'ils ne sont pas arrivés : la liste s'affiche quand
   * même, sans étape fine.
   */
  const [fils, setFils] = useState<ResumeFils | null>(null);
  const [montages, setMontages] = useState<ResumeMontages | null>(null);
  
  /** Le portail de la barre fine, où un écran de détail écrit son fil d'Ariane (§1.4, 17/12/2026). */
  const [slotFil, setSlotFil] = useState<HTMLElement | null>(null);
  /** Le « + » de la barre du bas (refonte, lot 2). */
  const [ajoutOuvert, setAjoutOuvert] = useState(false);
  /** La base des clients : `null` tant qu'on ne sait pas, et rien ne se grise pendant ce temps. */
  const [baseReliee, setBaseReliee] = useState<boolean | null>(null);
  const reception = useReception(baseReliee);
  /** Rechercher (⌘K, refonte lot 7) : rien n'en est gardé d'une ouverture à l'autre. */
  const [rechercheOuverte, setRechercheOuverte] = useState(false);
  useEffect(() => {
      const touche = (e: KeyboardEvent) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setRechercheOuverte((o) => !o); }
      };
      window.addEventListener('keydown', touche);
      return () => window.removeEventListener('keydown', touche);
  }, []);
  /** La planche de la charte (refonte, lot 1) : une adresse à part, hors des espaces. */
  const [surComposants, setSurComposants] = useState(() => window.location.hash === '#composants');
  useEffect(() => {
      const suivre = () => setSurComposants(window.location.hash === '#composants');
      window.addEventListener('hashchange', suivre);
      return () => window.removeEventListener('hashchange', suivre);
  }, []);
  /** Adaptateurs et état de leur clé — l'écriture seule fait que seule l'empreinte revient (SPEC §5.5). */
  const [providers, setProviders] = useState<Api.ProviderKeyState[]>([]);
  /** La veille des modèles (SPEC §5.7) : ses propositions font la pastille de Réglages. */
  const [veille, setVeille] = useState<Api.VeilleReponse | null>(null);

  // Modèle IA actif — vérité runtime localStorage, seedé depuis le modèle « Défaut » du catalogue.
  const [activeModelId, setActiveModelIdState] = useState<string>(
      () => StorageService.getActiveModelId() || ''
  );

  // State for Batch Analysis Execution Modal
  const [batchAnalysisState, setBatchAnalysisState] = useState<{
      isOpen: boolean;
      modelId: string;
      /** Les idées à préparer : trois à la fois, les plus récentes (SPEC §13). */
      ids: string[];
  }>({ isOpen: false, modelId: '', ids: [] });

  const [alertInfo, setAlertInfo] = useState<{ isOpen: boolean, title: string, message: string, type: 'error' | 'success' | 'info' }>({
      isOpen: false, title: '', message: '', type: 'info'
  });

  /**
   * Le registre d'activité ne connaît que des identifiants : on lui prête le
   * catalogue pour qu'il puisse NOMMER le modèle dans la carte d'activité — c'est la
   * moitié de l'information quand on doute de son fournisseur (SPEC §3.5.1).
   */
  useEffect(() => { Activite.enregistrerModeles(aiModels); }, [aiModels]);
  useEffect(() => { enregistrerCatalogue(aiModels, familleModels.illustrer ?? null); }, [aiModels, familleModels]);

  /**
   * Tout échec d'appel IA s'annonce ici, quelle que soit sa provenance : le
   * service qui les porte tous prévient, et l'application montre. Un écran qui
   * dépendrait de la vigilance de chaque appelant finirait par en oublier un —
   * c'est ce qui a rendu une « Lecture froide » muette le 24/08/2026.
   */
  useEffect(() => AiService.surEchecIA(echec => {
      setAlertInfo({
          isOpen: true,
          title: echec.action ? `Échec — ${echec.action}` : 'Échec de l’appel au modèle',
          message: echec.message,
          type: 'error',
      });
  }), []);

  // Contenus dont l'écriture serveur a échoué : ils n'existent qu'en local.
  // Le ref porte la version à réémettre (toujours à jour, même dans une closure
  // de sync périmée) ; le state ne sert qu'à l'affichage du bandeau.
  const unsavedItemsRef = useRef<Map<string, ContentItem>>(new Map(StorageService.getPendingContents().map(item => [item.id, item])));
  const failedIdsRef = useRef(new Set(unsavedItemsRef.current.keys()));
  const saveQueue = useRef(new Map<string, Promise<void>>());
  const localEditsRef = useRef(new Map<string, ContentItem>());
  const [unsavedIds, setUnsavedIds] = useState<string[]>(() => [...unsavedItemsRef.current.keys()]);
  const [isRetryingUnsaved, setIsRetryingUnsaved] = useState(false);

  const syncUnsavedState = () => setUnsavedIds([...failedIdsRef.current].filter(id => unsavedItemsRef.current.has(id)));

  const markItemSaved = (item: ContentItem) => {
      try { StorageService.acknowledgePendingContent(item); } catch (e) { console.warn('Acquittement local impossible :', e); }
      if (JSON.stringify(unsavedItemsRef.current.get(item.id)) === JSON.stringify(item)) {
          unsavedItemsRef.current.delete(item.id);
          failedIdsRef.current.delete(item.id);
          syncUnsavedState();
      }
  };

  const markItemUnsaved = (item: ContentItem) => {
      localEditsRef.current.set(item.id, item);
      unsavedItemsRef.current.set(item.id, item);
      try { StorageService.stagePendingContent(item); return true; }
      catch (e) { failedIdsRef.current.add(item.id); syncUnsavedState(); console.warn('Copie locale impossible :', e); return false; }
  };

  // Garde-fou navigateur : on ne quitte pas la page sur du travail non enregistré
  useEffect(() => {
      const handler = (e: BeforeUnloadEvent) => {
          if (unsavedItemsRef.current.size) { e.preventDefault(); e.returnValue = ''; }
      };
      window.addEventListener('beforeunload', handler);
      return () => window.removeEventListener('beforeunload', handler);
  }, []);

  const mergeById = <T extends { id: string }>(current: T[], updates: T[]): T[] => {
      if (updates.length === 0) return current;
      const map = new Map(current.map(item => [item.id, item]));
      updates.forEach(item => map.set(item.id, item));
      return Array.from(map.values());
  };

  const sortByLastEditedDesc = (list: ContentItem[]): ContentItem[] =>
      [...list].sort((a, b) => b.updatedAt - a.updatedAt);

  const sortByUpdatedDesc = (list: Serie[]): Serie[] =>
      [...list].sort((a, b) => b.updatedAt - a.updatedAt);

  /**
   * Le modèle d'une action : son réglage, sinon celui de sa famille, sinon le
   * modèle actif — à condition que ce modèle existe encore au catalogue et
   * qu'il écrive. Un réglage qui pointe vers un modèle supprimé ne doit pas
   * faire échouer l'action au moment de l'appel.
   */
  const modelFor = (action: string): string => {
      const ecrit = (id: string | undefined): id is string => !!id && aiModels.some(m => m.id === id && m.sortie !== 'image');
      const preset = actionModels[action];
      if (ecrit(preset)) return preset;
      const famille = familleModels[familleDeAction(action) ?? ''];
      return ecrit(famille) ? famille : activeModelId;
  };

  useEffect(() => {
      // L'adresse acceptée en dernier : celle qu'on remet si l'on refuse de quitter
      // un écran aux modifications non enregistrées (retours du 28/11, §2.4).
      let adresseAcceptee = window.location.hash;
      const handleHashChange = () => {
          if (window.location.hash !== adresseAcceptee && !peutQuitter()) {
              window.history.replaceState(null, '', adresseAcceptee || window.location.pathname);
              return;
          }
          // Une adresse d'avant la v2.19 est remplacée sans entrée d'historique :
          // « retour » ne doit pas y ramener.
          const remplacee = adresseRemplacee();
          if (remplacee) {
              window.history.replaceState(null, '', `#${remplacee}`);
          }
          const { space, tab, settingsSection, settingsPersona, settingsService, corpusSection, corpusBloc, serieId, itemId, step, vuePublies } = getHashState();
          setCurrentSpace(space);
          if (space === 'corpus') {
              setCurrentCorpusSection(corpusSection);
              setCurrentCorpusBloc(corpusBloc);
          }
          if (space === 'social') {
              setCurrentSocialTab(tab);
              setVuePublies(vuePublies);
          }
          if (space === 'settings') {
              setCurrentSettingsSection(settingsSection);
              setCurrentSettingsPersona(settingsPersona);
              setCurrentSettingsService(settingsService);
          }
          setEditingItemId(itemId);
          setEditingSerieId(serieId);
          setCurrentEditorStep(step);
          adresseAcceptee = window.location.hash;
      };
      
      handleHashChange();

      window.addEventListener('hashchange', handleHashChange);
      return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  /** Séries : `#social/series/<serie>[/<contenu>[/<etape>]]`. */
  const updateSerieRoute = (serieId: string, contentId?: string | null, step: Etape | null = null) => {
      const hash = contentId
          ? `social/series/${serieId}/${contentId}${step ? `/${step}` : ''}`
          : `social/series/${serieId}`;
      if (window.location.hash !== `#${hash}`) window.location.hash = hash;
  };

  /**
   * Réglages : `#reglages/<section>`, et `#reglages/personas/<role>`.
   *
   * Ouvrir Personas sans rôle retombe sur le premier — comme Documents sans
   * bloc. Un écran de vérification qui s'ouvre vide oblige à un clic pour ne
   * rien apprendre.
   */
  const updateSettingsRoute = (section: SettingsSection, persona?: string | null) => {
      let hash = `reglages/${section}`;
      if (section === 'personas') {
          hash += `/${cheminPersona(persona ?? currentSettingsPersona ?? PERSONAS_NAV[0].id)}`;
      }
      if (section === 'services' && persona) hash += `/${persona}`;
      if (window.location.hash !== `#${hash}`) window.location.hash = hash;
  };

  /** `#social/publies?vue=calendrier` : la vue des Publiés se partage et survit au rechargement. */
  const poserVuePublies = (vue: VuePublies) => {
      const hash = vue === 'calendrier' ? 'social/publies?vue=calendrier' : 'social/publies';
      if (window.location.hash !== `#${hash}`) window.location.hash = hash;
  };

  /**
   * `#corpus/documents/socle`. Ouvrir Documents sans bloc retombe sur le
   * premier : un écran de documents sans document est une impasse, pas un état.
   */
  const updateCorpusRoute = (section: CorpusSection, bloc?: string | null) => {
      let hash = `corpus/${section}`;
      if (section === 'documents') hash += `/${bloc ?? currentCorpusBloc ?? BLOCS[0].id}`;
      if (window.location.hash !== `#${hash}`) window.location.hash = hash;
  };

  const updateRoute = (space: SpaceView, tab: SocialTab, itemId: string | null = null, step: Etape | null = null) => {
      if (space === 'corpus') return updateCorpusRoute(currentCorpusSection, currentCorpusBloc);
      let hash = `${getSpaceHash(space)}`;
      if (space === 'social') {
          hash += `/${tab}`;
          if (itemId) {
              hash += `/${itemId}`;
              if (step) hash += `/${step}`;
          }
      }
      if (window.location.hash !== `#${hash}`) {
          window.location.hash = hash;
      }
  };

  const editingItem = editingItemId ? items.find(i => i.id === editingItemId) || null : null;

  // Sur l'onglet Séries, le troisième segment de l'URL désigne la série
  // ouverte ; le quatrième, la publication qu'on y travaille.
  const editingSerie = editingSerieId ? series.find(s => s.id === editingSerieId) || null : null;

  useEffect(() => {
    void isAuthenticated().then(setAuthenticated).finally(() => setCheckingAuth(false));
  }, []);

  // La session expirée en cours de travail : la connexion par-dessus, l'écran et sa saisie dessous.
  const [sessionExpiree, setSessionExpiree] = useState(false);
  useEffect(() => {
    const expirer = () => setSessionExpiree(true);
    window.addEventListener(SESSION_EXPIREE, expirer);
    return () => window.removeEventListener(SESSION_EXPIREE, expirer);
  }, []);

  // Où l'on est (SPEC §14.8) : lu une fois la session ouverte, pour le bandeau.
  // Un échec laisse le nom vide — pas de bandeau, comme en production : la
  // console ne doit pas se bloquer sur une information d'affichage.
  useEffect(() => {
    if (!authenticated) return;
    let vivant = true;
    Api.fetchEnvironnement()
      .then(e => {
        if (!vivant) return;
        setNomEnvironnement(e?.nom ?? null);
        setBaseReliee(typeof e?.clientsReliee === 'boolean' ? e.clientsReliee : null);
        // La console s'ouvre sur Aujourd'hui quand la base est reliée (refonte, lot 3) ; sans
        // elle, sur Contenus, comme avant. Seulement à l'ouverture sans adresse : un lien
        // ou un rechargement gardent la leur. `replace` : « retour » ne ramène pas à vide.
        const [chemin] = window.location.hash.replace('#', '').split('?');
        if (e?.clientsReliee === true && chemin === '') window.location.replace('#aujourdhui');
      })
      .catch(() => {});
    return () => { vivant = false; };
  }, [authenticated]);

  // Les pastilles de Services et de Recette : lues à la première ouverture de
  // Réglages, comme celles du Corpus, puis à chaque lecture de ces deux écrans.
  // Lues dès l'ouverture : elles comptent dans la pastille de Réglages (17/12/2026).
  const servicesLus = useRef(false);
  useEffect(() => {
    if (!authenticated || servicesLus.current) return;
    servicesLus.current = true;
    lireDonneesServices().then((d) => setComptesServices(comptesDeNavigation(d))).catch(() => {});
  }, [authenticated]);

  // Sans la base des clients, la pratique n'a pas de réglages : Réglages s'ouvre sur la rédaction.
  useEffect(() => {
    if (currentSpace !== 'settings' || baseReliee !== false) return;
    const page = PAGES_REGLAGES.find((p) => p.id === currentSettingsSection);
    if (page?.base) window.location.replace(`#reglages/${PAGE_SANS_BASE}`);
  }, [currentSpace, currentSettingsSection, baseReliee]);

  // La pastille du Flux : lue dès l'ouverture — elle compte dans celle de Réglages, qui ne dit que ce
  // qui bloque (17/12/2026) —, puis relue chaque fois qu'on revient dans Réglages ou dans le Flux.
  useEffect(() => {
    if (!authenticated || baseReliee !== true) return;
    let vivant = true;
    lireFlux().then((e) => { if (vivant) setFluxBloques(modulesBloques(e).size); }).catch(() => {});
    return () => { vivant = false; };
  }, [authenticated, currentSpace === 'settings', currentSettingsSection === 'flux', baseReliee]);

  // Les pastilles d'Aujourd'hui et d'Oracle : lues dès l'ouverture, puis relues en entrant dans
  // leur écran et en le quittant — une séance posée dans l'Agenda, un colis marqué expédié se voient
  // au retour. Une lecture qui échoue garde le dernier nombre : la pastille n'est qu'un repère.
  const surLaJournee = currentSpace === 'aujourdhui' || currentSpace === 'seances';
  useEffect(() => {
    if (!authenticated || baseReliee !== true) return;
    let vivant = true;
    lireAujourdhui().then((a) => { if (vivant) setSeancesAujourdhui(seancesDuJour(a).length); }).catch(() => {});
    return () => { vivant = false; };
  }, [authenticated, baseReliee, surLaJournee]);
  useEffect(() => {
    if (!authenticated || baseReliee !== true) return;
    let vivant = true;
    // L'écran de l'Oracle annonce ses gestes (« oracle:geste ») : la pastille suit sans attendre qu'on le quitte.
    const relire = () => lireComptesOracle()
      .then((o) => { if (vivant) setOracleAExpedier(o.comptes.aExpedier); })
      .catch(() => {});
    void relire();
    window.addEventListener('oracle:geste', relire);
    return () => { vivant = false; window.removeEventListener('oracle:geste', relire); };
  }, [authenticated, baseReliee, currentSpace === 'oracle']);

  // Les pastilles du panneau Corpus. Rechargées à chaque changement de section :
  // capturer puis revenir sur l'état doit faire bouger le compteur, sinon la
  // pastille ment jusqu'au prochain rechargement de page.
  useEffect(() => {
    if (currentSpace !== 'corpus' || !authenticated) return;
    void Promise.all([fetchDocumentsCorpus(), fetchInbox()])
      .then(([docs, inbox]) => {
        const parBloc: Record<string, number> = {};
        for (const d of docs.documents) parBloc[d.bloc] = (parBloc[d.bloc] ?? 0) + 1;
        setCorpusCounts({ inbox: inbox.enAttente, parBloc });
      })
      .catch(() => setCorpusCounts({}));
  }, [currentSpace, currentCorpusSection, authenticated]);

  const initData = async () => {
      let cachedItems: ContentItem[] = [];
      let cachedModels: AIModel[] = [];
      let cachedSeries: Serie[] = [];
      try {
          [cachedItems, cachedModels, cachedSeries] = await Promise.all([
              StorageService.getCachedContent(),
              StorageService.getCachedModels(),
              StorageService.getCachedSeries()
          ]);

          if (cachedItems.length > 0) setItems(cachedItems);
          if (cachedModels.length > 0) setAiModels(cachedModels);
          if (cachedSeries.length > 0) setSeries(cachedSeries);

      } catch (e) {
          console.error("Erreur lecture cache:", e);
      } finally {
          setIsInitializing(false);
          synchroniser(false, { items: cachedItems, models: cachedModels, series: cachedSeries });
      }
  };

  /** Le fil et le montage de chaque contenu, d'où se calcule son étape (SPEC §13.1). */
  const lireLesEtapes = async () => {
      const [f, m] = await Promise.all([
          Api.fetchResumeFils().catch((e) => { console.warn('Fils non lus :', e); return null; }),
          Api.fetchResumeMontages().catch((e) => { console.warn('Montages non lus :', e); return null; }),
      ]);
      if (f) setFils(f);
      if (m) setMontages(m);
  };

  /** Le studio a déposé, transcrit ou exporté : l'étape du contenu ouvert se relit sans attendre sa fermeture. */
  const lireLesMontages = () => {
      void Api.fetchResumeMontages()
          .then(setMontages)
          .catch((e) => { console.warn('Montages non lus :', e); });
  };

  const synchroniser = async (
      forceFullSync = false,
      baseCache?: { items?: ContentItem[]; models?: AIModel[]; series?: Serie[] }
  ) => {
    if (isSyncing) return;
    setIsSyncing(true);
    setError(null);

    // La synchronisation se NOMME dans la carte d'activité au lieu de poser un voile sur
    // l'écran : elle ne réclame rien de Florent, donc elle ne doit rien lui
    // interdire — surtout celle qui part toute seule au démarrage.
    const suivi = Activite.ouvrir({ label: 'Synchronisation', cle: 'app:sync' });
    const editionsAuDepart = new Map(localEditsRef.current);
    let abouti = false;

    try {
        // Synchronisation incrémentale (SPEC §8). Il n'y a plus de sync
        // complète périodique ni de balayage d'identifiants : la suppression
        // étant logique, elle remonte comme une modification ordinaire.
        // Un marqueur hérité de l'ère Notion est une date ISO : Number() en fait
        // NaN, donc 0, donc une synchronisation complète. C'est le comportement
        // voulu au premier lancement après la bascule.
        const lastSync = Number(StorageService.getLastSync("content")) || 0;
        const since = forceFullSync || !lastSync ? undefined : lastSync;
        const lastSerieSync = Number(StorageService.getLastSync("series")) || 0;
        const sinceSeries = forceFullSync || !lastSerieSync ? undefined : lastSerieSync;

        const [contentRes, modelRes, serieRes, actionRes, providerRes] = await Promise.all([
            Api.fetchContents(since),
            Api.fetchModels(),
            Api.fetchSeries(sinceSeries),
            Api.fetchActionModels(),
            Api.fetchProviders(),
        ]);
        // Le fil et le montage suivent, sans retenir les listes : sans eux,
        // chaque ligne s'affiche quand même, avec une étape moins fine.
        void lireLesEtapes();

        const baseItems = since ? (baseCache?.items ?? items) : [];

        // Un contenu non enregistré porte du travail qui n'existe nulle part
        // ailleurs : la version serveur ne doit jamais l'écraser.
        const unsaved = unsavedItemsRef.current;
        const merged = (since ? mergeById(baseItems, contentRes.items) : contentRes.items)
            .map(item => unsaved.get(item.id) ?? item);

        // Les lignes supprimées remontent avec un deletedAt : on les retire du
        // cache, sauf si elles portent du travail non enregistré.
        const pendantLaLecture = [...localEditsRef.current.values()].filter(i => editionsAuDepart.get(i.id) !== i);
        const alive = mergeById(merged, [...unsaved.values(), ...pendantLaLecture]).filter(item => !item.deletedAt || unsaved.has(item.id));

        // Une série supprimée remonte comme une modification ordinaire, avec
        // son deletedAt : on la retire du cache au passage (SPEC §8).
        const baseSeries = sinceSeries ? (baseCache?.series ?? series) : [];
        const nextSeries = sortByUpdatedDesc(
            (sinceSeries ? mergeById(baseSeries, serieRes.items) : serieRes.items)
                .filter(serie => !serie.deletedAt)
        );

        const nextItems = sortByLastEditedDesc(alive);
        const nextModels = modelRes.items;

        latestItemsRef.current = nextItems;
        setItems(nextItems);
        setAiModels(nextModels);
        setSeries(nextSeries);
        setActionModels(actionRes.actions ?? {});
        setFamilleModels(actionRes.familles ?? {});
        setProviders(providerRes.providers ?? []);

        await Promise.all([
            StorageService.setCachedContent(nextItems),
            StorageService.setCachedModels(nextModels),
            StorageService.setCachedSeries(nextSeries),
        ]);

        StorageService.setLastSync("content", String(contentRes.syncedAt));
        StorageService.setLastSync("series", String(serieRes.syncedAt));
        abouti = true;

    } catch (err: any) {
        console.error("Sync Error:", err);
        let msg = err.message || "Impossible de synchroniser.";
        setError(msg);
    } finally {
        suivi.fermer(abouti);
        setIsSyncing(false);
    }
  };

  useEffect(() => {
    if (authenticated) {
      initData();
    }
  }, [authenticated]);

  // Lue à part de la synchronisation : une route en échec — une migration pas
  // encore appliquée, par exemple — éteint la pastille, rien d'autre.
  useEffect(() => {
    if (!authenticated) return;
    Api.fetchVeille().then(setVeille).catch(() => setVeille(null));
  }, [authenticated]);

  useEffect(() => {
      setSearchQuery("");
      // Le champ d'ajout ne prend la main que pour l'arrivée depuis « + Nouveau → Idée ».
      if (currentSocialTab !== 'ideas') setIdeeEnAvant(false);
  }, [currentSocialTab]);

  // Dans l'app Mac (SPEC §17.5) : un contenu ou une série modifiés ailleurs
  // déclenchent la synchronisation incrémentale, qui ne relit que ce qui a bougé.
  const synchroniserRef = useRef(synchroniser);
  synchroniserRef.current = synchroniser;
  useEffect(() => surChangement((familles) => {
    if (familles.some((f) => f === 'contents' || f === 'series')) void synchroniserRef.current(false);
  }), []);

  const handleLoginSuccess = () => {
    setAuthenticated(true);
    setSessionExpiree(false);
  };

  const handleLogout = async () => {
    try { await logout(); }
    catch (e: any) { setError(e.message); return; }
    setAuthenticated(false);
    setItems([]);
    setAiModels([]);
    setSeries([]);
    setIsInitializing(true);
  };

  const handleModelsChange = (newModels: AIModel[]) => {
      setAiModels(newModels);
      StorageService.setCachedModels(newModels);
  };

  // Seed du modèle actif depuis le « Défaut » du catalogue, tant que l'utilisateur n'a pas choisi explicitement.
  useEffect(() => {
      // Le modèle actif écrit : un modèle d'image n'en est jamais un.
      const textes = modelesDeTexte(aiModels);
      if (textes.length === 0) return;

      // Un réglage hérité contient un CODE d'API, plus un identifiant : il ne
      // correspond à aucun modèle et l'appel IA échouerait en 404. On repart
      // alors du modèle « Défaut », comme au premier lancement.
      const stored = StorageService.getActiveModelId();
      if (stored && textes.some(m => m.id === stored)) return;

      const def = textes.find(m => m.isDefault) || textes[0];
      if (def) handleActiveModelChange(def.id);
  }, [aiModels]);

  const handleActiveModelChange = (modelId: string) => {
      setActiveModelIdState(modelId);
      StorageService.setActiveModelId(modelId);
      // Write-back best-effort : la case « Défaut » du catalogue suit le choix.
      const chosen = aiModels.find(m => m.id === modelId);
      // Marquer un défaut démarque les autres côté Worker, dans le même batch :
      // plus besoin de démarquer les précédents un par un.
      if (chosen) Api.setModelDefault(chosen.id, true).catch(console.error);
      // Reflète l'état localement
      setAiModels(prev => prev.map(m => ({ ...m, isDefault: m.id === modelId })));
  };

  const handleQuickAddIdea = async (title: string, notes: string, targetFormat?: string | null) => {
    setIsSyncing(true);
    try {
        const { content: newItem } = await Api.createContent({
            title, notes, targetFormat: targetFormat ?? null,
        });
        const newItems = [newItem, ...items];
        setItems(newItems);
        await StorageService.setCachedContent(newItems);
    } catch (e: any) {
        setAlertInfo({
            isOpen: true,
            title: "Création impossible",
            message: e.message || "Erreur lors de la création.",
            type: 'error'
        });
        throw e; // Permet à la vue de savoir qu'il y a eu une erreur
    } finally {
        setIsSyncing(false);
    }
  };

  /**
   * Une vidéo directe sans script (SPEC §12.7) : un contenu en Brouillon dont le
   * format et le brouillon vide viennent du registre, ouvert sur son montage.
   */
  const creerVideoDirecte = async (titre: string): Promise<void> => {
    try {
        const { content } = await Api.createContent({
            title: titre,
            status: ContentStatus.DRAFTING,
            targetFormat: VIDEO_DIRECTE.format,
            draft: VIDEO_DIRECTE.brouillon(),
        });
        const suite = [content, ...items];
        setItems(suite);
        await StorageService.setCachedContent(suite);
        // Une vidéo sans script n'a qu'à recevoir sa prise : elle s'ouvre sur son montage.
        ouvrirContenu(content, 'conversations');
    } catch (e: any) {
        setAlertInfo({ isOpen: true, title: 'Création impossible', message: e?.message || 'La vidéo n’a pas pu être créée.', type: 'error' });
        throw e;
    }
  };

  /** L'étape d'un contenu, calculée — ou, faute du fil et du montage, déduite du contenu seul. */
  const etapeDe = (item: ContentItem): EtapeCourante =>
      etapes[item.id] ?? etapeCourante({ contenu: item });

  /**
   * Un contenu s'ouvre sur son étape courante, d'où qu'on vienne (SPEC §13.4) :
   * la liste d'où l'on part ne décide que du retour.
   */
  const ouvrirContenu = (item: ContentItem, depuis?: ListeContenus) => {
      const etape = etapeDe(item).etape;
      if (depuis === undefined && item.serieId && currentSocialTab === 'series') updateSerieRoute(item.serieId, item.id, etape);
      else updateRoute('social', depuis ?? listeDuContenu(item), item.id, etape);
  };

  /** Fermer un contenu ouvert depuis sa série ramène au plan, pas à la liste. */
  const handleCloseEditor = () => {
      if (editingSerieId) updateSerieRoute(editingSerieId);
      else updateRoute(currentSpace, currentSocialTab);
      // Ce qu'on vient de faire dans le contenu a pu changer son étape.
      void lireLesEtapes();
  };

  const handleStepChange = (newStep: Etape) => {
      if (!editingItemId) return;
      if (editingSerieId) updateSerieRoute(editingSerieId, editingItemId, newStep);
      else updateRoute(currentSpace, currentSocialTab, editingItemId, newStep);
  };

  /**
   * « Préparer 3 idées » remplace « Analyser tout » (SPEC §13) : l'Analyste
   * prépare l'ouverture des trois idées les plus récentes qui ne le sont pas.
   * Trois, parce qu'on prépare ce qu'on va ouvrir bientôt, pas une réserve.
   */
  const preparerIdees = () => {
      const ids = items
          .filter(i => i.status === ContentStatus.IDEA && !i.analyzedAt)
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, 3)
          .map(i => i.id);
      if (ids.length === 0) return;
      setBatchAnalysisState({ isOpen: true, modelId: modelFor('ANALYZE_BATCH'), ids });
  };

  const handleAnalysisComplete = () => {
      synchroniser(); 
  };

  /**
   * Écriture optimiste : l'UI et le cache passent en premier, le serveur ensuite.
   * En cas d'échec on NE revient PAS en arrière (ce serait effacer la frappe
   * de Florent) : l'item est marqué non sauvegardé, ce qui le protège de la
   * synchronisation et déclenche le bandeau de rattrapage.
   *
   * L'erreur est propagée : c'est ce qui permet à l'éditeur d'afficher
   * "Erreur sauvegarde" au lieu d'un "Enregistré" mensonger.
   */
  const handleUpdateItem = async (input: ContentItem, champs?: Array<'draft' | 'slides'>): Promise<void> => {
    const base = unsavedItemsRef.current.get(input.id) ?? latestItemsRef.current.find(i => i.id === input.id) ?? input;
    const updatedItem = champs ? { ...base, ...Object.fromEntries(champs.map(champ => [champ, input[champ]])) } : input;
    markItemUnsaved(updatedItem);
    setItems(prev => prev.map(i => i.id === updatedItem.id ? updatedItem : i));
    StorageService.updateCachedItem(updatedItem).catch(console.error);
    // Les requêtes d'un même contenu gardent l'ordre des frappes, même si le réseau ralentit.
    const precedente = saveQueue.current.get(updatedItem.id) ?? Promise.resolve();
    const ecriture = precedente.catch(() => {}).then(async () => {
      await Api.updateContent(updatedItem.id, updatedItem);
      markItemSaved(updatedItem);
    });
    saveQueue.current.set(updatedItem.id, ecriture);
    try { await ecriture; }
    catch (e) { failedIdsRef.current.add(updatedItem.id); syncUnsavedState(); throw e; }
    finally { if (saveQueue.current.get(updatedItem.id) === ecriture) saveQueue.current.delete(updatedItem.id); }
  };

  /** Réémet vers le serveur tous les contenus restés en échec. */
  const retryUnsavedItems = async () => {
    if (isRetryingUnsaved) return;
    setIsRetryingUnsaved(true);
    let lastError: string | null = null;

    for (const id of Array.from(unsavedItemsRef.current.keys())) {
        const item = unsavedItemsRef.current.get(id);
        if (!item) continue;
        try {
            await handleUpdateItem(item);
        } catch (e: any) {
            lastError = e?.message || "Erreur inconnue";
        }
    }

    syncUnsavedState();
    setIsRetryingUnsaved(false);

    if (unsavedItemsRef.current.size === 0) {
        setAlertInfo({
            isOpen: true,
            title: "Sauvegarde réussie",
            message: "Tous les contenus en attente ont été enregistrés.",
            type: 'success'
        });
    } else if (lastError) {
        setAlertInfo({
            isOpen: true,
            title: "L'enregistrement échoue toujours",
            message: lastError,
            type: 'error'
        });
    }
  };

  const handleDeleteItem = async (itemToDelete: ContentItem): Promise<void> => {
      // La suppression attend les écritures déjà parties et ne masque rien si elle échoue.
      await saveQueue.current.get(itemToDelete.id)?.catch(() => {});
      await Api.deleteContent(itemToDelete.id);
      unsavedItemsRef.current.delete(itemToDelete.id);
      failedIdsRef.current.delete(itemToDelete.id);
      localEditsRef.current.delete(itemToDelete.id);
      try { StorageService.discardPendingContent(itemToDelete.id); } catch (e) { console.warn(e); }
      syncUnsavedState();
      setItems(prev => {
          const restants = prev.filter(i => i.id !== itemToDelete.id);
          void StorageService.setCachedContent(restants).catch(console.error);
          return restants;
      });
      setAlertInfo({ isOpen: true, title: 'Suppression réussie', message: 'L’élément a été supprimé.', type: 'success' });
  };

  // --- SÉRIES (SPEC §6) ---

  const persistSeries = (next: Serie[]) => {
      const sorted = sortByUpdatedDesc(next);
      setSeries(sorted);
      StorageService.setCachedSeries(sorted).catch(console.error);
  };

  /**
   * Crée la série et ouvre son écran de plan dans la foulée : créer une série
   * vide n'a aucun intérêt en soi, ce qu'on veut c'est la remplir.
   * L'erreur est propagée pour que le formulaire garde la saisie.
   */
  const handleCreateSerie = async (input: {
      titre: string; intention?: string | null; sourceContentId?: string | null;
  }): Promise<Serie> => {
      try {
          const { serie } = await Api.createSerie(input);
          persistSeries([serie, ...series]);
          updateSerieRoute(serie.id);
          return serie;
      } catch (e: any) {
          setAlertInfo({
              isOpen: true,
              title: "Création impossible",
              message: e.message || "La série n'a pas pu être créée.",
              type: 'error'
          });
          throw e;
      }
  };

  const handleUpdateSerie = async (id: string, patch: Partial<Serie>): Promise<void> => {
      try {
          const { serie } = await Api.updateSerie(id, patch);
          persistSeries(series.map(s => (s.id === id ? serie : s)));
      } catch (e: any) {
          setAlertInfo({
              isOpen: true,
              title: "Enregistrement impossible",
              message: e.message || "La série n'a pas pu être mise à jour.",
              type: 'error'
          });
      }
  };

  /** La série disparaît, ses contenus survivent — détachés (SPEC §3.3). */
  /**
   * `mode` décide du sort des publications (SPEC §3.3) : détachées, elles
   * perdent leur rattachement et leur rang ; supprimées, elles quittent la
   * liste avec la série. Le cache local suit le même sort dans la foulée —
   * sinon la série disparaît de l'écran mais ses publications y restent
   * jusqu'à la synchronisation suivante.
   */
  const handleDeleteSerie = async (serie: Serie, mode: ModeSuppressionSerie): Promise<void> => {
      try {
          await Api.deleteSerie(serie.id, mode);
          persistSeries(series.filter(s => s.id !== serie.id));
          const suivants = mode === 'supprimer'
              ? items.filter(i => i.serieId !== serie.id)
              : items.map(i => (i.serieId === serie.id ? { ...i, serieId: null, seriePosition: null } : i));
          setItems(suivants);
          StorageService.setCachedContent(suivants).catch(console.error);
          updateRoute('social', 'conversations');
      } catch (e: any) {
          setAlertInfo({
              isOpen: true,
              title: "Suppression impossible",
              message: e.message || "La série n'a pas pu être supprimée.",
              type: 'error'
          });
      }
  };

  /**
   * Le plan devient des contenus, en une seule écriture transactionnelle
   * (SPEC §6.3). L'erreur remonte à l'écran de plan, qui garde le tableau
   * intact : rien n'est perdu si le lot est refusé.
   */
  const handleCreateSeriePlan = async (serieId: string, entries: PlanSeriesEntry[]): Promise<void> => {
      const ts = Date.now();
      // Allonger une série existante : les nouvelles publications viennent APRÈS les siennes.
      const premier = premierRangLibre(items.filter(i => i.serieId === serieId).map(i => i.seriePosition));
      const { items: created } = await Api.createContentsBatch(entries.map((entry, index) => ({
          title: entry.titre,
          // L'angle du plan est celui de CE contenu dans la série.
          angle: entry.angle || null,
          // La matière produite par l'Éclateur devient les notes : c'est ce que
          // Florent aurait écrit à la main, et ce sur quoi l'Atelier mordra.
          notes: entry.notes || '',
          targetFormat: entry.format,
          objectif: entry.objectif,
          justification: entry.justification || null,
          serieId,
          // Le rang fait la progression : la série se relit dans cet ordre.
          seriePosition: premier + index,
          // L'Éclateur EST l'Analyste de la série : il a décidé angle, format et
          // objectif en voyant l'ensemble. Les repasser un par un à l'Analyste
          // casserait l'équilibre qu'il vient de construire — ils arrivent donc
          // analysés, et « Analyser tout » ne les reprend pas.
          analyzedAt: ts,
          /**
           * Directement en Brouillon, pas en Idée.
           *
           * L'étape Idée sert à décider ce qu'on fait d'une intuition : format,
           * angle, objectif, et faut-il l'analyser. Pour une publication de
           * série, TOUT cela est déjà tranché — par l'Éclateur, en voyant
           * l'ensemble, et le format est désormais exigé avant création. Il ne
           * reste rien à y faire : c'était une étape de passage, pas de travail.
           */
          status: ContentStatus.DRAFTING,
      })));
      const next = sortByLastEditedDesc([...created, ...items]);
      setItems(next);
      await StorageService.setCachedContent(next);
  };

  /** L'Éclateur : un plan proposé, jamais créé — c'est le tableau qui décide (SPEC §6.2). */
  const handleGenerateSeriePlan = (serie: Serie) =>
      (nombreSouhaite: number, dejaPrevus: SerieSibling[]): Promise<PlanSeriesEntry[]> =>
          generateSeriePlan({
              serie,
              sourceContent: serie.sourceContentId
                  ? items.find(i => i.id === serie.sourceContentId) || null
                  : null,
              dejaPrevus,
              modelId: modelFor('PLAN_SERIES'),
              nombreSouhaite,
          });

  /** « Décliner » depuis un contenu Prêt ou Publié : il devient le pilier. */
  const handleDeclineContent = (item: ContentItem) => {
      void handleCreateSerie({
          titre: item.title || 'Nouvelle série',
          intention: null,
          sourceContentId: item.id,
      }).catch(() => { /* alerte déjà affichée */ });
  };

  /** Ouvrir une publication depuis sa série y reste : c'est le même travail. */
  const handleOpenSerieContent = (item: ContentItem) => {
      const etape = etapeDe(item).etape;
      if (item.serieId) updateSerieRoute(item.serieId, item.id, etape);
      else updateRoute('social', listeDuContenu(item), item.id, etape);
  };

  /**
   * Ce qu'un déplacement ou une remise en ordre a changé (SPEC §3.3, v2.36) :
   * la série, le rang et l'angle de chaque contenu touché, et rien d'autre. Une
   * frappe pas encore enregistrée sur l'un d'eux ne doit pas être écrasée par la
   * réponse du serveur.
   */
  const integrerLesRangs = (recus: ContentItem[]) => {
      const parId = new Map(recus.map(c => [c.id, c]));
      setItems(prev => {
          const suivants = prev.map(i => {
              const r = parId.get(i.id);
              return r ? { ...i, serieId: r.serieId, seriePosition: r.seriePosition, angle: r.angle, updatedAt: r.updatedAt } : i;
          });
          void StorageService.setCachedContent(suivants).catch(console.error);
          return suivants;
      });
  };

  /**
   * Changer un contenu de série, l'en sortir, ou le placer à un autre rang —
   * depuis sa fiche. L'erreur remonte au formulaire, qui l'affiche à côté du
   * bouton. Rend la phrase du geste laissé au fil.
   */
  const handleDeplacerContenu = async (
      item: ContentItem,
      cible: { serieId: string | null; position?: number; angle?: string | null },
  ): Promise<string | null> => {
      const r = await Api.deplacerContenu(item.id, cible);
      integrerLesRangs([r.content, ...(r.depart?.contents ?? []), ...(r.arrivee?.contents ?? [])]);
      // Ouvert depuis le plan d'une série qu'il vient de quitter : l'adresse le suit.
      if (editingSerieId && editingItemId === item.id && r.content.serieId !== editingSerieId) {
          if (r.content.serieId) updateSerieRoute(r.content.serieId, item.id, currentEditorStep);
          else updateRoute('social', listeDuContenu(r.content), item.id, currentEditorStep);
      }
      // Le dernier fait du fil a changé : la liste le dira au retour.
      void lireLesEtapes();
      return r.geste;
  };

  /** L'ordre complet d'une série, depuis son plan. L'erreur remonte à l'écran du plan. */
  const handleReordonnerSerie = async (serieId: string, ids: string[]): Promise<void> => {
      const { contents } = await Api.reordonnerSerie(serieId, ids);
      integrerLesRangs(contents);
  };

  // --- AI ANALYSIS FLOW (sans modale — modèle actif global) ---

  const triggerSingleAnalysis = (item: ContentItem) => {
      void performSingleAnalysis(modelFor('ANALYZE_BATCH'), item.id);
  };

  const performSingleAnalysis = async (modelId: string, itemId?: string) => {
      const itemToAnalyze = items.find(i => i.id === itemId);
      if (!itemToAnalyze) return;

      setIsSingleAnalyzing(true);
      try {
          const actionConfig = AI_ACTIONS.ANALYZE_BATCH;
          const systemInstruction = actionConfig.getSystemInstruction();

          const contentPayload = [{
              id: itemToAnalyze.id,
              titre: itemToAnalyze.title,
              notes: itemToAnalyze.notes,
              format_cible: itemToAnalyze.targetFormat || "Non précisé",
          }];
          
          const { text: responseText, usage } = await AiService.generateContent({
              modelId: modelId,
              systemInstruction: systemInstruction,
              prompt: JSON.stringify(contentPayload),
              action: 'Analyse des idées',
              aiAction: 'ANALYZE_BATCH',
          });

          let results: any[] = [];
          try {
              results = JSON.parse(responseText);
          } catch(e) {
              const cleaned = responseText.replace(/```json\s?/g, '').replace(/```\s?/g, '').trim();
              results = JSON.parse(cleaned);
          }
          
          if (Array.isArray(results) && results.length > 0) {
              const res = results[0];
              const rawPlatforms = Array.isArray(res.plateformes) ? res.plateformes : [];
              const mappedPlatforms: Platform[] = rawPlatforms
                .map((p: string) => p as Platform)
                .filter((p: any) => Object.values(Platform).includes(p));

              // Le format cible est choisi par l'utilisateur et ne doit pas être écrasé par l'IA.
              // L'objectif d'une publication de série non plus : il vient du plan,
              // décidé en voyant l'ensemble — l'Analyste, lui, ne voit qu'une idée.
              const objectif = itemToAnalyze.serieId
                  ? undefined
                  : (isObjectif(res.objectif) ? res.objectif : undefined);
              const justification = typeof res.justification === 'string' ? res.justification : undefined;
              const suggestedMetaphor = typeof res.metaphore_suggeree === 'string' ? res.metaphore_suggeree : undefined;
              const suggestedTitle = typeof res.titre === 'string' ? res.titre : undefined;
              const depth = isProfondeur(res.profondeur) ? res.profondeur : undefined;

              const modelName = aiModels.find(m => m.id === modelId)?.name || modelId;

              const rawAngle = (res.angle_strategique ?? res.angle ?? "");
              const angleWithTitle = suggestedTitle
                  ? `**Titre suggéré :** ${suggestedTitle}\n\n${rawAngle}`
                  : rawAngle;

              const updatedItem: ContentItem = {
                  ...itemToAnalyze,
                  // Le titre initial n'est PAS remplacé — le titre suggéré est visible dans le bloc Analyse IA
                  verdict: res.verdict,
                  // Plus de signature collée derrière le texte : la provenance
                  // part au journal des productions (SPEC §2.6).
                  strategicAngle: angleWithTitle,
                  platforms: mappedPlatforms.length > 0 ? mappedPlatforms : itemToAnalyze.platforms,
                  // targetFormat non modifié : Florent le choisit, à l'Ouverture (SPEC §4.1 point 4)
                  objectif: objectif || itemToAnalyze.objectif,
                  justification: justification ?? itemToAnalyze.justification,
                  suggestedMetaphor: suggestedMetaphor ?? itemToAnalyze.suggestedMetaphor,
                  depth: depth ?? itemToAnalyze.depth,
                  analyzedAt: Date.now(),
              };
              await handleUpdateItem(updatedItem);

              // L'analyse ne vise aucune colonne en particulier — elle en
              // remplit plusieurs : journalisée sans être appliquée.
              Api.recordGeneration(itemToAnalyze.id, {
                  kind: 'analysis', modelId, modelLabel: modelName, payload: JSON.stringify(res),
                  promptTokens: usage.entree, completionTokens: usage.sortie, costUsd: usage.coutUsd,
              }).catch(e => console.warn('Analyse non journalisée :', e));
          }
      } catch (error: any) {
          // Déjà annoncé si l'appel lui-même a échoué : ne reste ici que ce qui
          // casse APRÈS la réponse — un parsing, une écriture.
          if (!AiService.estSignalee(error)) setAlertInfo({ isOpen: true, title: "Analyse impossible", message: error.message, type: "error" });
      } finally {
          setIsSingleAnalyzing(false);
      }
  };

  // ── Hooks dérivés — TOUJOURS avant tout return conditionnel ──────────────

  const filteredItems = useMemo(() => items.filter(item =>
    item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    bodyJsonToText(item.draft || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
    item.notes.toLowerCase().includes(searchQuery.toLowerCase())
  ), [items, searchQuery]);

  /**
   * Ce que le Rédacteur reçoit EN PLUS quand le contenu ouvert appartient à
   * une série (SPEC §6.4) : le thème, l'intention, le texte du pilier, et les
   * angles des frères — jamais leur texte.
   */
  const editorSerieContext = useMemo(() => {
      if (!editingItem?.serieId) return undefined;
      const serie = series.find(s => s.id === editingItem.serieId);
      if (!serie) return undefined;

      // Un pilier qui serait le contenu ouvert lui-même ne s'auto-alimente pas.
      const source = serie.sourceContentId && serie.sourceContentId !== editingItem.id
          ? items.find(i => i.id === serie.sourceContentId) || null
          : null;

      return buildSerieContextSection({
          titre: serie.titre,
          intention: serie.intention,
          sourceText: source ? (bodyJsonToText(source.draft || '') || source.notes) : null,
          position: editingItem.seriePosition,
          titreCourant: editingItem.title,
          freres: items
              .filter(i => i.serieId === serie.id && i.id !== editingItem.id)
              .map(i => ({ titre: i.title, angle: i.angle, position: i.seriePosition })),
      });
  }, [editingItem, series, items]);

  /**
   * L'étape de chaque contenu (SPEC §13.1) : un calcul, servi à toutes les
   * listes, au plan de série et à l'ouverture — ils ne peuvent plus se
   * contredire.
   */
  const etapes = useMemo(() => {
      const parId: Record<string, EtapeCourante> = {};
      for (const item of items) {
          const fil = fils?.contenus[item.id];
          parId[item.id] = etapeCourante({
              contenu: item,
              session: fil ? { messages: fil.messages, tours: fil.tours } : null,
              relecture: fil?.relecture ?? null,
              brouillonLe: fil?.brouillonLe ?? null,
              montage: montages?.contenus[item.id] ?? null,
          });
      }
      return parId;
  }, [items, fils, montages]);

  /** Ce qui s'est dit ou fait en dernier, par contenu : la seconde ligne de Conversations. */
  const derniers = useMemo(() => {
      const parId: Record<string, DernierMot | null> = {};
      const maintenant = Date.now();
      for (const item of items) {
          if (item.status === ContentStatus.IDEA || item.status === ContentStatus.PUBLISHED) continue;
          const fait = dernierFait(fils?.contenus[item.id]?.dernier ?? null, montages?.contenus[item.id] ?? null);
          parId[item.id] = fait
              ? { ...resumerLeFait(fait, etapes[item.id]?.sorte ?? 'ecrit'), moment: momentDuFait(fait.le, maintenant) }
              : null;
      }
      return parId;
  }, [items, fils, montages, etapes]);

  const ideaItems = useMemo(() => filteredItems.filter(i => i.status === ContentStatus.IDEA), [filteredItems]);
  const conversationItems = useMemo(
      () => filteredItems.filter(i => i.status !== ContentStatus.IDEA && i.status !== ContentStatus.PUBLISHED),
      [filteredItems],
  );
  const publishedItems = useMemo(() => filteredItems.filter(i => i.status === ContentStatus.PUBLISHED), [filteredItems]);

  const counts = useMemo(() => ({
      conversations: items.filter(i => i.status !== ContentStatus.IDEA && i.status !== ContentStatus.PUBLISHED).length,
      ideas: items.filter(i => i.status === ContentStatus.IDEA).length,
      publies: items.filter(i => i.status === ContentStatus.PUBLISHED).length,
  }), [items]);

  // ── Returns conditionnels (après tous les hooks) ──────────────────────────

  if (checkingAuth) {
    return (
      <div className="h-dvh flex items-center justify-center bg-fond">
        <Patience titre="Vérification de la session" />
      </div>
    );
  }

  if (!authenticated) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  if (surComposants) {
    return <Suspense fallback={null}><PageComposants /></Suspense>;
  }

  // Un contenu ouvert, ou un plan de série : le cadre du contenu prend l'écran (SPEC §13.9).
  const surLePlan = currentSocialTab === 'series' && !!editingSerie && !editingItem;
  const isEditorTakeover = currentSpace === 'social' && (!!editingItem || surLePlan);

  // ── Le cadre (refonte, lot 2) : l'entrée active, la navigation, les gestes du « + » ──
  const ESPACE_DE: Record<Exclude<IdNav, 'reglages' | 'contenus' | 'corpus'>, SpaceView> = {
      agenda: 'seances', clients: 'clients', stages: 'evenements', professionnels: 'professionnels', oracle: 'oracle',
      psychedeliques: 'psychedelics', plus: 'plus', aujourdhui: 'aujourdhui', paiements: 'paiements',
  };
  // Réglages (17/12/2026) : les pages visibles d'une rubrique, et les pastilles. Seul ce qui bloque
  // compte — un envoi qui attend, un service à compléter, la recette sans détournement ; la veille des
  // modèles reste une pastille de l'onglet Catalogue, elle ne compte pas dans celle de Réglages.
  const pagesVisibles = (r: string) => PAGES_REGLAGES.filter((p) => p.rubrique === r && pageVisible(p, baseReliee, nomEnvironnement));
  const comptePage: Partial<Record<SettingsSection, number>> = {
      flux: fluxBloques,
      services: comptesServices.services,
      recette: nomEnvironnement && nomEnvironnement !== 'production' ? comptesServices.recette : 0,
  };
  const comptesRubriques: Record<string, number> = Object.fromEntries(RUBRIQUES.map((r) =>
      [r.id, pagesVisibles(r.id).reduce((n, p) => n + (comptePage[p.id] ?? 0), 0)]));
  const compteReglages = Object.values(comptesRubriques).reduce((a, b) => a + b, 0);
  const comptesNav: ComptesNav = { aujourdhui: seancesAujourdhui, oracle: oracleAExpedier };
  const ongletsReglages = pagesVisibles(rubriqueDe(currentSettingsSection)).map((p) => ({
      id: p.id, libelle: p.label, compte: p.id === 'models' ? propositionsAVoir(veille, aiModels).length : comptePage[p.id],
  }));

  const idNav: IdNav | null =
      currentSpace === 'social' ? 'contenus'
      : currentSpace === 'settings' ? 'reglages'
      : currentSpace === 'corpus' ? 'corpus'
      : (Object.keys(ESPACE_DE) as (keyof typeof ESPACE_DE)[]).find(k => ESPACE_DE[k] === currentSpace) ?? null;
  const naviguer = (id: IdNav) => {
      if (id === 'contenus') return updateRoute('social', 'conversations');
      if (id === 'reglages') return updateSettingsRoute(currentSettingsSection);
      if (id === 'corpus') return updateCorpusRoute(currentCorpusSection, currentCorpusBloc);
      updateRoute(ESPACE_DE[id], 'conversations');
  };
  // La recherche reste dans le métier où l'on est : les personnes, depuis la pratique seulement.
  const depuisPratique = idNav !== null && ['aujourdhui', 'agenda', 'clients', 'paiements', 'stages', 'professionnels', 'oracle', 'psychedeliques'].includes(idNav);
  const ecransCherchables: Resultat[] = [AUJOURDHUI, ...PRATIQUE, ...EDITORIAL]
      .filter((e) => !(e.base && baseReliee === false))
      .map((e) => ({ cle: `ecran-${e.id}`, nom: e.libelle, detail: PRATIQUE.includes(e) ? 'Pratique' : EDITORIAL.includes(e) ? 'Éditorial' : undefined, agir: () => naviguer(e.id) }))
      .concat(PAGES_REGLAGES.filter((p) => pageVisible(p, baseReliee, nomEnvironnement)).map((p) => {
          const r = RUBRIQUES.find((x) => x.id === p.rubrique)!;
          return { cle: `reglages-${p.id}`, nom: p.label, detail: p.label === r.label ? 'Réglages' : `Réglages › ${r.label}`, agir: () => updateSettingsRoute(p.id) };
      }));
  const actionsCherchables = (q: string): Resultat[] => [
      ...(baseReliee !== false && depuisPratique ? [
          { cle: 'action-fiche', nom: q ? `Nouvelle fiche « ${q} »` : 'Nouvelle fiche', detail: q ? 'Le texte tapé est reporté dans la fiche' : 'Pendant l’entretien préalable',
            agir: () => { proposerSaisie(q); faireGeste('fiche'); } },
          { cle: 'action-rdv', nom: 'Poser un rendez-vous', detail: 'Choisir la personne, puis le créneau', agir: () => faireGeste('rendez-vous') },
      ] : []),
      { cle: 'action-idee', nom: 'Noter une idée', detail: 'Pour un contenu', agir: () => faireGeste('idee') },
  ];
  const contenusCherchables = (depuisPratique && idNav !== 'aujourdhui') ? [] : items.map((i) => ({ id: i.id, titre: i.title || 'Sans titre', detail: libelleDeListe(listeDuContenu(i)) }));

  const faireGeste = (g: Geste) => {
      setAjoutOuvert(false);
      if (g === 'idee') { setIdeeEnAvant(true); updateRoute('social', 'ideas'); return; }
      const adresse = g === 'fiche' ? 'clients/nouvelle' : 'agenda/poser';
      if (window.location.hash !== `#${adresse}`) window.location.hash = adresse;
  };

  /** Les publications d'une série, dans l'ordre du plan. */
  const publicationsDe = (serieId: string) => items
      .filter(i => i.serieId === serieId)
      .sort((a, b) => (a.seriePosition ?? 9999) - (b.seriePosition ?? 9999));

  const serieDuContenu = editingItem?.serieId ? series.find(s => s.id === editingItem.serieId) ?? null : null;
  /** Les séries qu'un contenu peut rejoindre, avec leurs publications dans l'ordre (sa fiche). */
  const seriesAuChoix = series.map(s => ({
      id: s.id, titre: s.titre, terminee: s.statut === 'terminee',
      publications: publicationsDe(s.id).map(p => ({ id: p.id, titre: p.title || 'Sans titre' })),
  }));
  const panneauDeLaSerie = (serie: Serie, active: string | null) => (
      <PanneauSerie serie={serie} publications={publicationsDe(serie.id)} etapes={etapes} active={active}
          onPlan={() => updateSerieRoute(serie.id)} onOuvrir={handleOpenSerieContent} />
  );

  /** Le nom de la section : le fil d'Ariane du premier niveau, et le titre d'un écran qui n'en donne pas. */
  const nomDeSection =
      currentSpace === 'social' ? (currentSocialTab === 'series' && editingSerie ? `Série · ${editingSerie.titre}` : 'Contenus')
      : ({ clients: 'Clients', seances: 'Agenda', evenements: 'Stages', plus: 'Plus', aujourdhui: 'Aujourd’hui',
          paiements: 'Paiements', oracle: 'Oracle', professionnels: 'Professionnels', psychedelics: 'Psychédéliques',
          corpus: 'Corpus', settings: 'Réglages' } as Record<string, string>)[currentSpace] ?? '';
  const slotsBandeau = { fil: slotFil, titreParDefaut: nomDeSection };

  return (
    <SlotsBandeauContext.Provider value={slotsBandeau}>
    {/* `h-dvh`, pas `h-screen` : sur l'iPhone, 100vh vaut la hauteur barre de Safari repliée : la page dépassait sous la barre, et la
        navigation du bas finissait dessous (retours du 30/11/2026). La hauteur dynamique suit la barre. */}
    <div data-barre-du-bas={isEditorTakeover ? undefined : ''} className="relative flex flex-col h-dvh">
    {/* Le liseré de 3 px, au-dessus de tout, barre latérale comprise : il ne s'efface jamais (SPEC §14.8).
        Le nom se lit dans la pastille, à côté de « Luminose » — ou du titre de l'écran sur l'iPhone. */}
    <BandeauEnvironnement nom={nomEnvironnement} />
    <div className="flex flex-1 min-h-0 bg-fond text-second font-sans transition-colors duration-200 overflow-hidden border-t border-bord">

      <BarreLaterale
          actif={idNav}
          onNaviguer={naviguer}
          baseReliee={baseReliee}
          reception={reception.portes}
          compteReglages={compteReglages}
          comptes={comptesNav}
          forcerRepliee={isEditorTakeover}
          onRechercher={() => setRechercheOuverte(true)}
          environnement={nomEnvironnement}
      />

      <div className="flex-1 flex flex-col overflow-hidden min-w-0 relative">

        {/*
            Le voile bloquant de la synchronisation a disparu : il masquait tout
            l'écran pour une opération que personne n'attend — celle du démarrage
            partait toute seule — et il n'apprenait rien de plus que le bandeau.
            Ne reste que la première lecture, où il n'y a de toute façon rien à
            afficher derrière.
        */}
        {isInitializing && (
            <div className="absolute inset-0 z-50 flex items-center justify-center bg-fond">
                <Patience titre="Chargement de vos contenus" detail="Cache local, puis synchronisation" />
            </div>
        )}

        {/* La barre fine (§1.4, 17/12/2026) : le fil d'Ariane à gauche — le nom de la section au premier
            niveau, « Stages › Nom du stage » sur une page de détail, que l'écran y écrit par <Bandeau> —,
            les outils à droite. Le titre, les onglets et les actions vivent dans le contenu.
            Un contenu ouvert a son propre bandeau (SPEC §13.9) : celle-ci s'efface.
            `sticky`, alors qu'elle ne défile pas : posée sur l'écran d'accueil, iOS 26 et suivants floutent le haut
            de la page, sauf si un en-tête fixe ou collant, opaque et pleine largeur, y touche — ils prolongent
            alors sa couleur derrière l'heure (Florent, 23/12/2026). */}
        {!isEditorTakeover && <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-4 border-b border-bord bg-surface px-4 md:px-8">
            <div ref={setSlotFil} className="group flex min-w-0 flex-1 items-center gap-2">
              <span className="truncate font-charte text-secondaire font-semibold text-texte group-has-[[data-fil-ariane]]:hidden">{nomDeSection}</span>
              {/* L'iPhone n'a pas de barre latérale : la pastille Recette suit le fil (`order-last` la range après). */}
              <PastilleEnvironnement nom={nomEnvironnement} className="order-last md:hidden" />
            </div>

            <div className="ml-auto flex flex-none items-center gap-1.5">
                 {/* Sélecteur global du modèle IA — le repli des familles sans réglage. Il n'a de sens que dans
                     l'éditorial (retours du 28/11, §1.4) ; sur téléphone, la barre fine n'a de place que pour le fil. */}
                 {(currentSpace === 'social' || currentSpace === 'corpus') && <div className="relative hidden md:flex items-center">
                     <Cpu className="w-[13px] h-[13px] absolute left-2 text-second pointer-events-none" />
                     <select
                        value={activeModelId}
                        onChange={(e) => handleActiveModelChange(e.target.value)}
                        title="Modèle IA des familles sans réglage — Réglages › Rédaction IA › Modèle par usage"
                        className="appearance-none pl-6 pr-6 py-1.5 max-w-[180px] truncate rounded-lg border border-bord bg-fond text-xs font-semibold text-texte outline-hidden focus:border-marque transition-colors cursor-pointer"
                     >
                        {modelesDeTexte(aiModels).length === 0 && <option value="">Aucun modèle configuré</option>}
                        {/* Groupé par adaptateur : le même modèle peut être joignable
                            par deux chemins, et le nom seul ne les distingue pas. */}
                        {grouperParAdaptateur(modelesDeTexte(aiModels), providers)
                            .filter(g => g.models.length > 0)
                            .map(g => (
                                <optgroup key={g.id} label={g.label}>
                                    {g.models.map(m => (
                                        <option key={m.id} value={m.id}>{m.name}</option>
                                    ))}
                                </optgroup>
                            ))}
                     </select>
                     <ChevronDown className="w-3 h-3 absolute right-2 text-second pointer-events-none" />
                 </div>}

                 {/* L'icône tourne, pas le bouton : `disabled:animate-spin` faisait
                     pivoter la zone cliquable entière, halo de survol compris. */}
                 {/* Sur l'iPhone, la barre fine ne garde que le fil et la déconnexion. */}
                 <button
                    onClick={() => synchroniser(true)}
                    disabled={isSyncing}
                    className="hidden md:block p-2 rounded-lg text-second hover:bg-survole hover:text-texte transition-colors disabled:opacity-60"
                    title={isSyncing ? 'Synchronisation en cours…' : 'Synchroniser'}
                 >
                     <RefreshCw className={`w-[14px] h-[14px] ${isSyncing ? 'animate-spin' : ''}`} />
                 </button>
                 <button
                    onClick={handleLogout}
                    className="p-2 rounded-lg text-second hover:bg-erreur/10 hover:text-erreur transition-colors"
                    title="Déconnexion"
                 >
                     <LogOut className="w-[14px] h-[14px]" />
                 </button>
            </div>

            {/* Le filet court sur la bordure basse de l'en-tête : toujours au même
                endroit, quel que soit l'écran ouvert, et sans rien pousser. */}
            <FiletActivite />
        </header>}

        {/* La carte des appels en cours vit ici, dans la coque : un appel lancé
            depuis l'atelier reste visible quand on revient à la liste (SPEC §3.5.1).
            Flottante, elle ne pousse rien ; sur l'iPhone, elle se pose sur la barre du bas. */}
        <BandeauActivite auDessusDeLaBarre={!isEditorTakeover} />

        {/* Contenus et Corpus : la coque pose le haut de l'écran — le titre, puis les vues en onglets
            (jusqu'à quatre, §1.4) — à la largeur des listes, au-dessus de la vue choisie. */}
        {currentSpace === 'social' && !isEditorTakeover && (
          <div className="shrink-0 px-4 pt-5 md:px-8 md:pt-6"><div className="mx-auto max-w-6xl">
          <Bandeau onglets={
            <OngletsBarre libelle="Contenus" actif={currentSocialTab === 'series' ? 'conversations' : currentSocialTab}
              onChange={(tab) => updateRoute('social', tab)}
              onglets={LISTES.map(l => ({ id: l.id, libelle: l.label, compte: counts[l.id] }))} />
          } />
          </div></div>
        )}
        {currentSpace === 'corpus' && (
          <div className="shrink-0 px-4 pt-5 md:px-8 md:pt-6"><div className="mx-auto max-w-6xl">
          <Bandeau onglets={
            <OngletsBarre libelle="Corpus" actif={currentCorpusSection} onChange={(section) => updateCorpusRoute(section)}
              onglets={CORPUS_SECTIONS.map(c => ({ id: c.id, libelle: c.label, compte: c.id === 'inbox' ? corpusCounts.inbox : undefined }))} />
          } />
          </div></div>
        )}

        {error && (
          <div className="bg-erreur/10 border-b border-erreur/30 px-4 py-2 text-center text-xs shrink-0 animate-fade-in">
              <span className="text-erreur flex items-center justify-center gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4" />
                      {error}
                  </div>
                  <button onClick={() => synchroniser()} className="underline font-bold hover:no-underline ml-2">Réessayer</button>
              </span>
          </div>
        )}

        {/* Travail non enregistré : bandeau persistant tant que le serveur n'a pas accepté */}
        {unsavedIds.length > 0 && (
          <div className="bg-alerte/10 border-b border-alerte/30 px-4 py-2 text-xs shrink-0 animate-fade-in">
              <div className="text-alerte flex items-center justify-center gap-3 flex-wrap">
                  <span className="flex items-center gap-2 font-semibold">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {unsavedIds.length === 1
                          ? "1 contenu n'a pas pu être enregistré — il n'existe que sur cet appareil."
                          : `${unsavedIds.length} contenus n'ont pas pu être enregistrés — ils n'existent que sur cet appareil.`}
                  </span>
                  <button
                      onClick={retryUnsavedItems}
                      disabled={isRetryingUnsaved}
                      className="inline-flex items-center gap-1.5 underline font-bold hover:no-underline disabled:opacity-40 disabled:no-underline"
                  >
                      {isRetryingUnsaved
                          ? <EnCours label="Enregistrement…" taille="xs" />
                          : "Réessayer maintenant"}
                  </button>
              </div>
          </div>
        )}

        <Suspense fallback={<Patience titre="Chargement de l’écran" />}>
        {currentSpace === 'clients' && <main className="flex-1 defile-sous-barre overflow-y-auto"><EspaceClients /></main>}
        {currentSpace === 'seances' && <main className="flex-1 defile-sous-barre overflow-y-auto"><EspaceSeances /></main>}
        {currentSpace === 'evenements' && <main className="flex-1 defile-sous-barre overflow-y-auto"><EspaceEvenements /></main>}
        {currentSpace === 'professionnels' && <main className="flex-1 defile-sous-barre overflow-y-auto"><EspaceProfessionnels /></main>}

        {currentSpace === 'paiements' && <main className="flex-1 defile-sous-barre overflow-y-auto bg-fond"><PaiementsView /></main>}
        {currentSpace === 'oracle' && <main className="flex-1 defile-sous-barre overflow-y-auto bg-fond"><OracleView /></main>}

        {currentSpace === 'aujourdhui' && (
            <main className="flex-1 defile-sous-barre overflow-y-auto bg-fond"><AujourdhuiView reception={reception} /></main>
        )}

        {currentSpace === 'plus' && (
            <main className="flex-1 defile-sous-barre overflow-y-auto bg-fond">
                <EcranPlus onNaviguer={naviguer} baseReliee={baseReliee} reception={reception.portes}
                    compteReglages={compteReglages} comptes={comptesNav} onRechercher={() => setRechercheOuverte(true)} />
            </main>
        )}

        {currentSpace === 'settings' && (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row">
            {/* Au-delà de quatre vues, la liste vit dans l'écran (refonte, lot 2) ; le Flux aussi (17/12/2026). */}
            {/* Six rubriques (17/12/2026) ; une rubrique rouvre sa première page visible. */}
            <ListeSecondNiveau
                libelle="Réglages"
                actif={rubriqueDe(currentSettingsSection)}
                onChoisir={(id) => { const p = pagesVisibles(id)[0]; if (p) updateSettingsRoute(p.id); }}
                entrees={RUBRIQUES
                    .filter(r => pagesVisibles(r.id).length > 0)
                    .map(r => ({ id: r.id, libelle: r.label, groupe: r.groupe, compte: comptesRubriques[r.id] }))}
            />
            {currentSettingsSection === 'personas' && (
                <ListeSecondNiveau
                    libelle="Rôles"
                    actif={currentSettingsPersona}
                    onChoisir={(id) => updateSettingsRoute('personas', id)}
                    entrees={PERSONAS_NAV.map(r => ({ id: r.id, libelle: r.label }))}
                />
            )}
            <div className="flex-1 min-w-0 min-h-0 flex flex-col">
            <SettingsSpace
                section={currentSettingsSection}
                onglets={ongletsReglages}
                onChoisirOnglet={(id) => updateSettingsRoute(id)}
                persona={currentSettingsPersona}
                service={currentSettingsService}
                onOuvrirService={(id) => updateSettingsRoute('services', id)}
                onDonneesServices={(d) => setComptesServices(comptesDeNavigation(d))}
                aiModels={aiModels}
                onModelsChange={handleModelsChange}
                activeModelId={activeModelId}
                onActiveModelChange={handleActiveModelChange}
                actionModels={actionModels}
                onActionModelsChange={setActionModels}
                familleModels={familleModels}
                onFamilleModelsChange={setFamilleModels}
                providers={providers}
                onProvidersChange={setProviders}
                veille={veille}
                onVeilleChange={setVeille}
            />
            </div>
          </div>
        )}

        {currentSpace === 'corpus' && (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row">
            {/* Documents porte sa liste à gauche, comme Réglages : il prend toute la hauteur (retours du 28/11, §2.7). */}
            {currentCorpusSection === 'documents' ? (
                <CorpusSpace section={currentCorpusSection} bloc={currentCorpusBloc} />
            ) : (
            <main className="flex-1 min-w-0 defile-sous-barre overflow-y-auto">
                <div className={ecran('liste')}>
                    <CorpusSpace section={currentCorpusSection} bloc={currentCorpusBloc} />
                </div>
            </main>
            )}
          </div>
        )}

        {currentSpace === 'psychedelics' && (
            <main className="flex-1 defile-sous-barre overflow-y-auto">
                <div className={ecran('liste')}>
                    <p className="text-xs text-second mb-4">
                        Calculateur de repères de dosage et aide à la réduction des risques
                    </p>
                    <PsychedelicsCalculator />
                </div>
            </main>
        )}

        {currentSpace === 'social' && (
            <main className="flex-1 overflow-hidden relative flex flex-col">

                {editingItem ? (
                    <ContentEditor
                        // Un contenu, un éditeur : ni la conversation ni l'atelier d'une
                        // publication ne doivent suivre sur la suivante (SPEC §2.7).
                        key={editingItem.id}
                        item={editingItem}
                        aiModels={aiModels}
                        activeModelId={activeModelId}
                        onClose={handleCloseEditor}
                        libelleRetour={editingSerieId ? 'Plan de la série' : currentSocialTab === 'series' ? 'Conversations' : libelleDeListe(currentSocialTab)}
                        onSave={handleUpdateItem}
                        onPending={markItemUnsaved}
                        onDelete={handleDeleteItem}
                        onDecline={handleDeclineContent}
                        modelFor={modelFor}
                        serieContext={editorSerieContext}
                        activeStep={currentEditorStep ?? etapeDe(editingItem).etape}
                        onStepChange={handleStepChange}
                        panneauSerie={serieDuContenu ? panneauDeLaSerie(serieDuContenu, editingItem.id) : undefined}
                        series={seriesAuChoix}
                        onDeplacer={handleDeplacerContenu}
                        resumeFil={fils?.contenus[editingItem.id] ?? null}
                        resumeMontage={montages?.contenus[editingItem.id] ?? null}
                        onMontageChange={lireLesMontages}
                        onAnalyser={() => triggerSingleAnalysis(editingItem)}
                        analyseEnCours={isSingleAnalyzing}
                    />
                ) : surLePlan && editingSerie ? (
                    <CadreContenu
                        retour={{ libelle: 'Conversations', onClick: () => updateRoute('social', 'conversations') }}
                        titre={editingSerie.titre}
                        pastilles={(() => {
                            const pubs = publicationsDe(editingSerie.id);
                            const publiees = pubs.filter(p => p.status === ContentStatus.PUBLISHED).length;
                            return ['Série', `${pubs.length} publication${pubs.length > 1 ? 's' : ''} · ${publiees} publiée${publiees > 1 ? 's' : ''}`];
                        })()}
                        selecteur={<AvancementSerie publications={publicationsDe(editingSerie.id)} etapes={etapes} />}
                        panneauSerie={panneauDeLaSerie(editingSerie, null)}
                        pied={<PiedContenu etat="idle" libelleSupprimer="Supprimer la série" onSupprimer={() => setSuppressionSerie(true)} />}
                    >
                        <SeriePlanView
                            serie={editingSerie}
                            contents={publicationsDe(editingSerie.id)}
                            sourceContent={
                                editingSerie.sourceContentId
                                    ? items.find(i => i.id === editingSerie.sourceContentId) || null
                                    : null
                            }
                            etapes={etapes}
                            onUpdate={(patch) => handleUpdateSerie(editingSerie.id, patch)}
                            suppressionDemandee={suppressionSerie}
                            onFermerSuppression={() => setSuppressionSerie(false)}
                            onDelete={async (mode) => { setSuppressionSerie(false); await handleDeleteSerie(editingSerie, mode); }}
                            onCreateContents={(entries) => handleCreateSeriePlan(editingSerie.id, entries)}
                            onOpenContent={handleOpenSerieContent}
                            onReordonner={(ids) => handleReordonnerSerie(editingSerie.id, ids)}
                            onGeneratePlan={handleGenerateSeriePlan(editingSerie)}
                        />
                    </CadreContenu>
                ) : (
                    <div className="flex-1 defile-sous-barre overflow-y-auto">
                        <div className={ecran('liste')}>

                            {currentSocialTab === 'conversations' && (
                                <ConversationsView
                                    items={conversationItems}
                                    tous={items}
                                    series={series}
                                    etapes={etapes}
                                    derniers={derniers}
                                    searchQuery={searchQuery}
                                    onSearchChange={setSearchQuery}
                                    filtre={filtreGeste}
                                    onFiltre={setFiltreGeste}
                                    onOuvrir={(item) => ouvrirContenu(item, 'conversations')}
                                    onOuvrirPlan={(serie) => updateSerieRoute(serie.id)}
                                    onNouvelleIdee={() => { setIdeeEnAvant(true); updateRoute('social', 'ideas'); }}
                                    onCreerSerie={async (titre) => { await handleCreateSerie({ titre, intention: null }); }}
                                    onCreerVideoDirecte={creerVideoDirecte}
                                    isInitializing={isInitializing}
                                />
                            )}

                            {currentSocialTab === 'ideas' && (
                                <IdeesView
                                    items={ideaItems}
                                    searchQuery={searchQuery}
                                    onSearchChange={setSearchQuery}
                                    onOuvrir={(item) => ouvrirContenu(item, 'ideas')}
                                    onAjouter={async (titre, format) => { await handleQuickAddIdea(titre, '', format); }}
                                    onPreparer={preparerIdees}
                                    ajoutEnAvant={ideeEnAvant}
                                    isSyncing={isSyncing}
                                    isInitializing={isInitializing}
                                />
                            )}

                            {currentSocialTab === 'publies' && (
                                <PubliesView
                                    items={publishedItems}
                                    etapes={etapes}
                                    vue={vuePublies}
                                    onVue={poserVuePublies}
                                    searchQuery={searchQuery}
                                    onSearchChange={setSearchQuery}
                                    onOuvrir={(item) => ouvrirContenu(item, 'publies')}
                                    isInitializing={isInitializing}
                                />
                            )}


                        </div>
                    </div>
                )}

                <AnalysisModal
                    isOpen={batchAnalysisState.isOpen}
                    onClose={() => setBatchAnalysisState({ ...batchAnalysisState, isOpen: false })}
                    itemsToAnalyze={items.filter(i => batchAnalysisState.ids.includes(i.id))}
                    aiModels={aiModels}
                    selectedModelId={batchAnalysisState.modelId}
                    onAnalysisComplete={handleAnalysisComplete}
                />

                <AlertModal
                    isOpen={alertInfo.isOpen}
                    onClose={() => setAlertInfo({ ...alertInfo, isOpen: false })}
                    title={alertInfo.title}
                    message={alertInfo.message}
                    type={alertInfo.type}
                />
            </main>
        )}
        </Suspense>
      </div>

    </div>
    {/* L'iPhone : la barre du bas flotte sur la page, qui défile derrière.
        Un contenu ouvert prend l'écran entier, comme il prend la largeur sur le Mac. */}
    {!isEditorTakeover && (
        <BarreDuBas actif={idNav} onNaviguer={naviguer} onAjouter={() => setAjoutOuvert(true)} baseReliee={baseReliee} comptes={comptesNav} />
    )}
    <Recherche
        ouverte={rechercheOuverte}
        onFermer={() => setRechercheOuverte(false)}
        personnes={depuisPratique && baseReliee !== false}
        ecrans={ecransCherchables}
        actions={actionsCherchables}
        contenus={contenusCherchables}
        onOuvrirContenu={(contenuId) => { const it = items.find((i) => i.id === contenuId); if (it) ouvrirContenu(it); }}
        onOuvrirFiche={(ficheId) => { window.location.hash = `clients/${encodeURIComponent(ficheId)}`; }}
    />
    {sessionExpiree && (
        <SessionExpiree><LoginPage expiree onLoginSuccess={handleLoginSuccess} /></SessionExpiree>
    )}
    <FeuilleAjouter ouverte={ajoutOuvert} onFermer={() => setAjoutOuvert(false)} onGeste={faireGeste} baseReliee={baseReliee} />
    </div>
    </SlotsBandeauContext.Provider>
  );
}

export default App;
