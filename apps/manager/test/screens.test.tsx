/**
 * @vitest-environment jsdom
 *
 * Tests de montage des écrans.
 *
 * Ce que ces tests protègent : le 16/08/2026, un useEffect placé après le
 * `if (!isOpen) return null;` de SettingsPanel a passé typecheck ET build, a été
 * déployé, et rendait une page blanche au clic sur Réglages (React refuse un
 * nombre de hooks variable entre deux rendus). Aucun outil statique ne voit ça —
 * seul un rendu réel le voit.
 *
 * D'où la règle : tout composant doit être monté ici, et tout composant qui a un
 * retour anticipé doit être monté dans les DEUX états.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';

import SettingsSpace from '../components/Settings/SettingsSpace';
import CorpusSpace from '../components/Corpus/CorpusSpace';
import DocumentsView from '../components/Corpus/DocumentsView';
import InboxView from '../components/Corpus/InboxView';
import { Markdown } from '../components/ui';
import * as Api from '../services/apiService';
import * as AiService from '../services/aiService';
import * as Storage from '../services/storageService';
import { PAGES_REGLAGES } from '../components/Settings/sections';
import { CreditOpenRouterLu, QuotasCloudflare } from '../components/Settings/Quotas';
import { PERSONAS_NAV } from '../components/Settings/apercus';
import { AI_ACTION_CATALOG } from '@luminose/editorial';
import { LoginPage, SessionExpiree } from '../components/LoginPage';
import { SESSION_EXPIREE, signalerSession } from '../auth';
import { PontAppMac } from '../components/PontAppMac';
import CalendarView from '../components/CalendarView';
import PsychedelicsCalculator from '../components/PsychedelicsCalculator';
import { BandeauEnvironnement } from '../components/BandeauEnvironnement';
import { PastilleEnvironnement } from '../components/charte/environnement';
import { Bandeau, OngletsBarre, SlotsBandeauContext } from '../components/charte/bandeau';
import { BaseClients } from '../components/Settings/BaseClients';
import { AlertesReglages } from '../components/Settings/AlertesReglages';
import { ServicesReglages, RecetteReglages } from '../components/Settings/ServicesReglages';
import { OracleView } from '../components/Oracle/OracleView';
import type { Capacites } from '../lib/notificationsWeb';
import { PortePublique } from '../components/Settings/PortePublique';
import { ConversationsView } from '../components/Contenus/ConversationsView';
import { IdeesView } from '../components/Contenus/IdeesView';
import { PubliesView } from '../components/Contenus/PubliesView';
import { etapeCourante, etapesDuSelecteur, composerLeFil, buildColdReadApplyInstruction } from '@luminose/editorial';
import { SeriePlanView } from '../components/Series/SeriePlanView';
import { PanneauSerie, AvancementSerie } from '../components/Contenu/Serie';
import { ConfirmSuppressionSerie } from '../components/Series/ConfirmSuppressionSerie';
import ContentEditor from '../components/ContentEditor';
import { Fil } from '../components/Contenu/Fil';
import { SelecteurEtape } from '../components/Contenu/CadreContenu';
import { ChoixSerie, type SerieAuChoix } from '../components/Contenu/ChoixSerie';
import { BodyRenderer } from '../components/ContentEditor/renderers/BodyRenderer';
import { SceneLuminose } from '../components/Video/SceneLuminose';
import PanneauMontage from '../components/Video/PanneauMontage';
import { VisuelsAFournir } from '../components/Video/VisuelsAFournir';
import { AvantDExporter } from '../components/Video/AvantDExporter';
import { CeQuiSeraPublie, LectureScript } from '../components/Contenu/Lecture';
import { SlidesRenderer } from '../components/ContentEditor/renderers/SlidesRenderer';
import { Studio } from '../components/Contenu/Studio';
import { DepotPrise } from '../components/Video/DepotPrise';
import { MontageTexte } from '../components/Video/MontageTexte';
import { ReglagesPrise } from '../components/Video/ReglagesPrise';
import { CoupDePoingLuminose, BandeauSignature, CartonFinal } from '../components/Video/SceneLuminose';
import { calerSurLaPrise, voixEntiere, minuterReel, planDeMontage, coupesProposees, coupesAppliquees, instantDansLaVideo, compterMots } from '@luminose/editorial';

/*
 * Le lecteur Remotion mesure son conteneur et le moteur de rendu exige
 * WebCodecs : ni l'un ni l'autre n'existent dans jsdom. On les remplace — ce
 * qu'on monte ici, c'est l'écran qui les entoure, pas Remotion.
 */
vi.mock('@remotion/player', () => ({
  Player: (props: { durationInFrames: number }) => <div data-testid="lecteur-remotion" data-images={props.durationInFrames} />,
}));
vi.mock('@remotion/web-renderer', () => ({ renderMediaOnWeb: vi.fn() }));
vi.mock('@remotion/media', () => ({ Video: () => null }));

/** Un montage lu, sans R2 lié — l'état d'un Worker où le bucket manque. */
const MONTAGE_SANS_R2 = {
  etat: { prises: [], visuels: [], stockage: { octets: 0, plafond: 10e9, disponible: false } },
  erreur: null,
  recharger: async () => {},
};
import { Barre, BandeauActivite, EnCours, FiletActivite, Patience } from '../components/Feedback';
import * as Activite from '../services/activityService';
import { enregistrerCatalogue } from '../services/catalogueModeles';
import { ContentStatus } from '../types';
import type { AIModel, ContentItem, Serie, CoachMessage, CoachSession } from '../types';

const now = Date.now();

const MODELS: AIModel[] = [
  {
    id: 'm1', name: 'GPT-5.2 Pro', apiCode: 'gpt-5.2-pro',
    provider: 'onemin', vendor: 'OpenAI', cost: 'high',
    strengths: '', bestUseCases: '', textQuality: 5, isDefault: true, sortie: 'texte',
    createdAt: now, updatedAt: now, deletedAt: null,
  },
];

const ITEM: ContentItem = {
  id: 'i1', title: 'Le piège chinois', status: ContentStatus.DRAFTING, platforms: [],
  targetFormat: null, objectif: null, depth: null,
  analyzedAt: null, verdict: null, strategicAngle: null, justification: null,
  suggestedMetaphor: null, notes: '', draft: null, slides: null,
  coachStatus: null, coachFormatCible: null, coachBrief: null, coachValidatedAt: null,
  serieId: null, angle: null, seriePosition: null, scheduledDate: null, legacyJson: null,
  createdAt: now, updatedAt: now, deletedAt: null,
};

const SERIE: Serie = {
  id: 's1', titre: 'Qu’est-ce qu’un psychopraticien transpersonnel ?',
  intention: 'Faire comprendre le métier', statut: 'en_cours', sourceContentId: null,
  createdAt: now, updatedAt: now, deletedAt: null,
};

const noop = () => {};
const asyncNoop = async () => {};

beforeEach(() => {
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 200 }));
});

afterEach(() => { cleanup(); localStorage.clear(); });

/** Le crédit OpenRouter tel que la route le rend : solde du compte et consommation de la clé. */
const SOLDE = {
  gestionPosee: true, compte: { credite: 50, consomme: 37.65, solde: 12.35 }, compteErreur: null,
  clePosee: true, cle: { libelle: 'console', limite: null, reste: null, reinitialisation: null, jour: 0.42, semaine: 3.1, mois: 9.8 }, cleErreur: null,
};

describe('espace Réglages', () => {
  const props = {
    aiModels: MODELS,
    onModelsChange: noop,
    activeModelId: 'm1',
    onActiveModelChange: noop,
    actionModels: {},
    familleModels: {},
    onFamilleModelsChange: noop,
    onActionModelsChange: noop,
    providers: [
      { id: 'onemin', label: '1min.ai', configured: true, hint: '…f4d9', source: 'environnement' as const, updatedAt: null },
      { id: 'openrouter', label: 'OpenRouter', configured: true, hint: '…0000', source: 'base' as const, updatedAt: 1 },
      { id: 'openai', label: 'OpenAI', configured: false, hint: null, source: null, updatedAt: null },
    ],
    onProvidersChange: noop,
  };

  /**
   * Chaque section est un état de rendu distinct — c'est la règle née de la
   * page blanche de SettingsPanel : ce qui n'est pas monté ici n'est vérifié
   * par rien.
   */
  it.each(PAGES_REGLAGES.map(s => s.id))('la page %s se monte', (section) => {
    expect(() => render(<SettingsSpace {...(props as any)} section={section} />)).not.toThrow();
  });

  /**
   * L'écran de mesures a un métier précis : rendre lisible le DÉBIT. C'est lui
   * qui sépare « le modèle produit trop » de « l'hébergeur est lent », et les
   * deux ne se corrigent pas au même endroit — l'un dans un budget de
   * réflexion, l'autre dans un suffixe de routage.
   */
  it('affiche le débit, la durée et les échecs de chaque action', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({
      mesures: [{
        action: 'DRAFT_CONTENT', format: 'Article (long/SEO)', modelLabel: 'Kimi K3',
        provider: 'openrouter', appels: 3, echecs: 1,
        entreeMoy: 16264, sortieMoy: 18073, sortieMax: 19000,
        dureeMoyMs: 594_000, dureeMaxMs: 600_000, feuilleCarMoy: 24178,
        coutTotal: 0.96, jetonsParSeconde: 30.4, dernier: now,
      }],
    }), { status: 200 }));

    const { container, findByText } = render(<SettingsSpace {...(props as any)} section="mesures" />);
    await findByText('DRAFT_CONTENT');

    expect(container.textContent).toContain('Article (long/SEO)');
    expect(container.textContent).toContain('Kimi K3');
    expect(container.textContent).toContain('30,4');      // jetons par seconde
    expect(container.textContent).toContain('9,9 min');   // la durée, en clair
    expect(container.textContent).toContain('0,960 $');
  });

  it('dit qu’il n’y a rien, plutôt que de montrer un tableau vide', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ mesures: [] }), { status: 200 }));
    const { findByText } = render(<SettingsSpace {...(props as any)} section="mesures" />);
    await findByText(/Aucun appel mesuré/);
  });

  const QUOTAS = (postes: unknown[]) => ({
    postes, depuis: '2026-09-01T00:00:00.000Z', seuilsReleves: '2026-09-01',
  });

  it('affiche chaque poste avec sa part et son état', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(QUOTAS([
      { id: 'workers-requetes', service: 'Workers', libelle: 'Requêtes',
        valeur: 1500, seuil: 100_000, unite: 'requetes', periode: 'jour' },
      { id: 'd1-lignes-ecrites', service: 'D1', libelle: 'Lignes écrites',
        valeur: 92_000, seuil: 100_000, unite: 'lignes', periode: 'jour' },
      { id: 'd1-stockage', service: 'D1', libelle: 'Stockage',
        valeur: 12_500_000, seuil: 5_000_000_000, unite: 'octets', periode: 'total' },
    ])), { status: 200 }));

    const { container, findByText } = render(<QuotasCloudflare />);
    await findByText('Requêtes');

    expect(container.textContent).toContain('1,5 %');
    expect(container.textContent).toContain('dans le plan gratuit');
    // Un poste à 92 % doit le DIRE, pas seulement changer de teinte : une
    // alerte portée par la seule couleur n'existe pas pour tout le monde.
    expect(container.textContent).toContain('92 %');
    expect(container.textContent).toContain('proche du plafond');
    // Les octets se lisent en unité, pas en chiffre brut.
    expect(container.textContent).toContain('12,5 Mo');
  });

  /**
   * R2 compte au mois et Workers AI en neurones ; et des plafonds relevés à des
   * dates différentes portent chacun la leur.
   */
  it('affiche R2 au mois, Workers AI en neurones, et la date de chaque relevé', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(QUOTAS([
      { id: 'workers-requetes', service: 'Workers', libelle: 'Requêtes',
        valeur: 1500, seuil: 100_000, unite: 'requetes', periode: 'jour' },
      { id: 'r2-classe-a', service: 'R2', libelle: 'Écritures (classe A)',
        valeur: 45, seuil: 1_000_000, unite: 'requetes', periode: 'mois', releveLe: '2026-10-04' },
      { id: 'r2-stockage', service: 'R2', libelle: 'Stockage',
        valeur: 2_500_000_000, seuil: 10_000_000_000, unite: 'octets', periode: 'total', releveLe: '2026-10-04',
        note: 'Au-delà, R2 facture.' },
      { id: 'ia-neurones', service: 'Workers AI', libelle: 'Neurones (transcriptions)',
        valeur: 233.5, seuil: 10_000, unite: 'neurones', periode: 'jour', releveLe: '2026-10-04' },
    ])), { status: 200 }));

    const { container, findByText } = render(<QuotasCloudflare />);
    await findByText('Écritures (classe A)');

    expect(container.textContent).toContain('R2 · par mois');
    expect(container.textContent).toContain('2,50 Go');
    expect(container.textContent).toContain('Au-delà, R2 facture.');
    expect(container.textContent).toContain('234');
    expect(container.textContent).toContain('Workers le 01/09/2026');
    expect(container.textContent).toContain('R2, Workers AI le 04/10/2026');
  });

  /**
   * NORMATIF — un poste non renseigné ne s'affiche jamais comme un poste à
   * zéro. « Je ne sais pas ce que je consomme » et « je ne consomme rien » se
   * lisent à l'envers l'un de l'autre, et c'est le second qui rassure à tort.
   */
  it('dit « non communiqué » plutôt que zéro — NORMATIF', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(QUOTAS([
      { id: 'workers-requetes', service: 'Workers', libelle: 'Requêtes',
        valeur: null, seuil: 100_000, unite: 'requetes', periode: 'jour',
        note: 'Cloudflare : unknown field "max"' },
    ])), { status: 200 }));

    const { container, findByText } = render(<QuotasCloudflare />);
    await findByText('Requêtes');

    expect(container.textContent).toContain('non communiqué');
    expect(container.textContent).not.toContain('0 %');
    // Et la raison voyage jusqu'au lecteur : un poste muet dit ce qui lui manque.
    expect(container.textContent).toContain('unknown field');
  });

  /**
   * Un jeton absent est un refus, pas une panne : l'écran doit dire où le
   * saisir, pas « Erreur interne ». C'est le défaut qui avait rendu
   * invisible le conseil le plus utile de l'application (§ refus.ts).
   */
  it('dit où saisir le jeton quand il manque', async () => {
    vi.stubGlobal('fetch', async (url: string) => String(url).includes('/quotas/openrouter')
      ? new Response(JSON.stringify(SOLDE), { status: 200 })
      : new Response(
        JSON.stringify({ error: 'Aucun jeton Cloudflare. Renseignez-le dans Réglages › Services › Cloudflare (portée « Account Analytics: Read »).' }),
        { status: 409 },
      ));

    const { findByText } = render(<><CreditOpenRouterLu /><QuotasCloudflare /></>);
    expect(await findByText(/Réglages › Services › Cloudflare/)).toBeTruthy();
    // Le crédit OpenRouter se lit quand même : l'échec de Cloudflare ne l'emporte pas.
    expect(await findByText('12,35 $')).toBeTruthy();
  });

  it('sans clé de gestion OpenRouter, Coûts et durées dit où la poser, et la consommation de la clé se lit', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(String(url).includes('/quotas/openrouter')
      ? { ...SOLDE, gestionPosee: false, compte: null }
      : { postes: [], depuis: '2026-12-02T00:00:00Z', seuilsReleves: '2026-09-01' }), { status: 200 }));
    const { findByText, container } = render(<CreditOpenRouterLu />);
    expect(await findByText(/Réglages › Système et services › OpenRouter, « Clé de lecture du solde »/)).toBeTruthy();
    expect(container.textContent).toContain('Consommé : 0,42 $ aujourd\'hui');
  });

  it('range le catalogue sous ses adaptateurs', () => {
    const { container } = render(<SettingsSpace {...(props as any)} section="models" />);
    expect(container.textContent).toContain('1min.ai');
    expect(container.textContent).toContain('OpenRouter');
    // Le modèle de test est sur l'adaptateur onemin : il tombe sous son groupe,
    // et l'adaptateur sans modèle le dit plutôt que de disparaître.
    expect(container.textContent).toContain('GPT-5.2 Pro');
    // OpenRouter a une clé mais aucun modèle : il se montre, et il le dit.
    expect(container.textContent).toContain('Aucun modèle sur cet adaptateur');
  });

  /**
   * Le conseil doit être là où se prend la décision : sous chaque famille, et
   * sur chaque carte. En préambule, il ne sert qu'à la première lecture.
   */
  it('donne le conseil de choix par famille ET par action', () => {
    const { container } = render(<SettingsSpace {...(props as any)} section="presets" />);
    for (const famille of ['Juger', 'Recopier', 'Synthétiser', 'Porter la voix', 'Illustrer']) {
      expect(container.textContent).toContain(famille);
    }
    // Ce que la famille implique pour la dépense…
    expect(container.textContent).toContain('c’est là qu’est le volume');
    // …et ce qui est propre à une action.
    expect(container.textContent).toContain('la conversation grossit à chaque tour');
    expect(container.textContent).not.toContain('Ce qui compte vraiment');
  });

  /**
   * Cinq réglages au lieu de neuf (03/11/2026) : un par famille. Une action
   * réglée à part le dit sur la carte de sa famille, et y revient d'un clic.
   */
  it('un modèle par famille ; une action réglée à part se voit sur sa famille, et y revient', async () => {
    const image = { ...MODELS[0], id: 'img', name: 'Nano Banana Pro', apiCode: 'google/gemini-3-pro-image', provider: 'openrouter', sortie: 'image' as const };
    const remettre = vi.spyOn(Api, 'setActionModel').mockResolvedValue({ action: 'COLD_READ', modelId: null });
    const changer = vi.fn();
    const { container, getByText } = render(<SettingsSpace {...(props as any)} section="presets" aiModels={[...MODELS, image]}
      actionModels={{ COLD_READ: 'm1' }} onActionModelsChange={changer} familleModels={{ voix: 'm1', illustrer: 'img' }} />);
    const selects = Array.from(container.querySelectorAll('select'));
    // Les cinq familles d'abord, puis les neuf actions, repliées.
    expect(selects).toHaveLength(14);
    expect(selects.slice(0, 5).map(s => s.value)).toEqual(['', '', '', 'm1', 'img']);
    // Le menu d'Illustrer ne propose que les modèles d'image ; les autres, jamais.
    expect(Array.from(selects[4].querySelectorAll('option')).map(o => o.value)).toEqual(['', 'img']);
    expect(Array.from(selects[3].querySelectorAll('option')).map(o => o.value)).toEqual(['', 'm1']);
    expect(container.textContent).toContain('Relecture à froid suit son propre réglage : GPT-5.2 Pro.');
    expect(container.textContent).toContain('1 réglée à part');
    fireEvent.click(getByText('Suivre la famille'));
    await waitFor(() => expect(remettre).toHaveBeenCalledWith('COLD_READ', null));
    expect(changer).toHaveBeenCalledWith({});
  });

  it('les sélecteurs d’action rangent les modèles sous leur adaptateur', () => {
    const { container } = render(<SettingsSpace {...(props as any)} section="presets" />);
    const groupes = container.querySelectorAll('optgroup');
    expect(groupes.length).toBeGreaterThan(0);
    expect(Array.from(groupes).map(g => g.getAttribute('label'))).toContain('1min.ai');
  });

  /**
   * Trois adaptateurs, deux avec une clé, des modèles sur un seul : OpenRouter
   * se montre vide (il a une clé, on va lui en ajouter), OpenAI disparaît.
   * On compte le message de groupe vide — « OpenAI » apparaît aussi comme
   * FABRICANT sur une carte, ce qui ne dit rien du catalogue.
   */
  it('laisse hors du catalogue un adaptateur sans clé ni modèle', () => {
    const { container } = render(<SettingsSpace {...(props as any)} section="models" />);
    const vides = container.textContent?.match(/Aucun modèle sur cet adaptateur/g) ?? [];
    expect(vides).toHaveLength(1);
  });

  /**
   * L'explorateur est un état de rendu à part entière : il se monte, et il
   * annonce ce que ses indices mesurent — sinon on les prend pour un verdict.
   */
  const catalogueStub = (over: Record<string, unknown> = {}) => ({
    models: [{
      id: 'anthropic/claude-fable-5', name: 'Claude Fable 5', contextLength: 1000000,
      promptPrice: 10, completionPrice: 50, intelligence: 71.2, coding: 65.8, agentic: 58.3,
      elo: 1932.4, ecriture: 16.81, slop: 10.28, suivi: 18.49,
      forces: ['Rythme', "Évite l'emphase"],
      selection: true, palier: 'premium', palierLibelle: '> 15 $',
    }],
    benchmarksAvailable: true, benchmarksReason: null,
    ecritureAvailable: true, ecritureReason: null,
    selection: ['anthropic/claude-fable-5'], fetchedAt: Date.now(),
    ...over,
  });

  it('l’explorateur de catalogue se monte et dit ce qu’il mesure', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(catalogueStub()), { status: 200 }));

    const { container, findByText } = render(<SettingsSpace {...(props as any)} section="models" />);
    fireEvent.click(await findByText('Explorer les catalogues'));

    expect(container.textContent).toContain('aucune tâche de votre flux');
    expect(await findByText('anthropic/claude-fable-5')).toBeTruthy();
    // La colonne la plus parlante ne doit pas se lire à l'envers.
    expect(container.textContent).toContain('plus bas est meilleur');
  });

  it('l’explorateur s’ouvre sur la courte liste et sait montrer le reste', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(catalogueStub()), { status: 200 }));

    const { container, findByText } = render(<SettingsSpace {...(props as any)} section="models" />);
    fireEvent.click(await findByText('Explorer les catalogues'));
    await findByText('anthropic/claude-fable-5');

    expect(container.textContent).toContain('La sélection · 1');
    expect(container.textContent).toContain('Tout le catalogue · 1');
    fireEvent.click(await findByText('Tout le catalogue · 1'));
    expect(container.textContent).toContain('sélection · > 15 $');
  });

  /** EQ-Bench n'est pas une API publiée : son absence doit se voir, pas se subir. */
  it('sans notes d’écriture, l’explorateur bascule sur le catalogue entier et le dit', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(catalogueStub({
      ecritureAvailable: false, ecritureReason: 'injoignable', selection: [],
      models: [{
        id: 'anthropic/claude-fable-5', name: 'Claude Fable 5', contextLength: 1000000,
        promptPrice: 10, completionPrice: 50, intelligence: 71.2, coding: 65.8, agentic: 58.3,
        elo: null, ecriture: null, slop: null, suivi: null, forces: [],
        selection: false, palier: null, palierLibelle: null,
      }],
    })), { status: 200 }));

    const { container, findByText } = render(<SettingsSpace {...(props as any)} section="models" />);
    fireEvent.click(await findByText('Explorer les catalogues'));
    await findByText('anthropic/claude-fable-5');

    expect(container.textContent).toContain("Notes d'écriture indisponibles (injoignable)");
    expect(container.textContent).not.toContain('La sélection ·');
  });

  /**
   * Un onglet par adaptateur (SPEC §5.6). Le code affiché est celui que
   * l'adaptateur attend : « Ajouter » doit poser CET adaptateur, sans quoi
   * l'appel partirait chez OpenRouter avec un code qu'il ne connaît pas.
   */
  it('l’explorateur lit un autre adaptateur, et y ajoute avec lui', async () => {
    const appels: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      appels.push(String(url));
      if (String(url).includes('/catalogue/anthropic')) {
        return new Response(JSON.stringify(catalogueStub({
          source: 'anthropic', referenceAvailable: true, selection: [],
          models: [{
            ...catalogueStub().models[0], id: 'claude-fable-5-20261015', reference: 'anthropic/claude-fable-5',
            selection: false, palier: null, palierLibelle: null, sortie: 'texte', creeLe: 1,
          }],
        })), { status: 200 });
      }
      return new Response(JSON.stringify(catalogueStub()), { status: 200 });
    });

    const { container, findByText, getByRole, getByText } = render(<SettingsSpace {...(props as any)} section="models" />);
    fireEvent.click(await findByText('Explorer les catalogues'));
    await findByText('anthropic/claude-fable-5');

    fireEvent.click(getByRole('radio', { name: 'Anthropic en direct' }));
    await findByText('claude-fable-5-20261015');
    expect(container.textContent).toContain('lus avec votre clé');
    expect(container.textContent).toContain('Mesures de anthropic/claude-fable-5');
    // Une dizaine de modèles : la liste entière, pas de courte liste.
    expect(container.textContent).not.toContain('La sélection ·');

    fireEvent.click(getByText('Ajouter'));
    const adaptateur = Array.from(container.querySelectorAll('select')).find(sel => sel.value === 'anthropic');
    expect(adaptateur).toBeTruthy();
    expect(container.querySelector('input[value="claude-fable-5-20261015"]')).toBeTruthy();

    // Revenir sur OpenRouter ne relit rien : chaque liste est gardée une fois lue.
    expect(appels.filter(u => u.includes('/models/catalogue')).length).toBe(2);
  });

  /**
   * Le même modèle sur deux adaptateurs : « Actualiser » réécrit l'entrée qui
   * existe, « Ajouter » reste offert là où il manque. Sur l'onglet de son
   * adaptateur, seul « Actualiser » reste.
   */
  it('déjà là se juge par adaptateur', async () => {
    const ligne = (over: Record<string, unknown>) => ({
      ...catalogueStub().models[0], selection: false, palier: null, palierLibelle: null, ...over,
    });
    vi.stubGlobal('fetch', async (url: string) => {
      if (String(url).includes('/catalogue/onemin')) {
        return new Response(JSON.stringify(catalogueStub({
          source: 'onemin', selection: [],
          models: [ligne({ id: 'gpt-5.2-pro', name: 'GPT-5.2 Pro', reference: 'openai/gpt-5.2-pro' })],
        })), { status: 200 });
      }
      return new Response(JSON.stringify(catalogueStub({
        selection: [], models: [ligne({ id: 'openai/gpt-5.2-pro', name: 'GPT-5.2 Pro' })],
      })), { status: 200 });
    });

    const { container, findByText, getByRole, queryByText } = render(<SettingsSpace {...(props as any)} section="models" />);
    fireEvent.click(await findByText('Explorer les catalogues'));
    await findByText('openai/gpt-5.2-pro');
    expect(queryByText('Actualiser')).toBeTruthy();
    expect(queryByText('Ajouter')).toBeTruthy();

    fireEvent.click(getByRole('radio', { name: '1min.ai' }));
    await findByText('gpt-5.2-pro');
    expect(container.textContent).toContain("n'est pas documentée");
    expect(queryByText('Actualiser')).toBeTruthy();
    expect(queryByText('Ajouter')).toBeNull();
  });

  it('une source muette se dit sous son onglet, et seulement là', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (String(url).includes('/catalogue/onemin')) {
        return new Response(JSON.stringify({ error: '1min.ai est injoignable.' }), { status: 502 });
      }
      return new Response(JSON.stringify(catalogueStub()), { status: 200 });
    });
    const { container, findByText, getByRole } = render(<SettingsSpace {...(props as any)} section="models" />);
    fireEvent.click(await findByText('Explorer les catalogues'));
    await findByText('anthropic/claude-fable-5');
    fireEvent.click(getByRole('radio', { name: '1min.ai' }));
    await findByText(/1min\.ai est injoignable\./);
    fireEvent.click(getByRole('radio', { name: 'OpenRouter' }));
    expect(container.textContent).not.toContain('1min.ai est injoignable.');
  });

  /**
   * La veille des modèles (SPEC §5.7). « Mettre à jour » ouvre la fiche de la
   * version d'avant, avec le nom et le code de la nouvelle : les familles, les
   * actions et le défaut désignent un identifiant, et la suivent donc sans
   * qu'on ait à les régler une à une.
   */
  const VEILLE = {
    propositions: [{
      id: 'onemin:gpt-5.5-pro', provider: 'onemin', apiCode: 'gpt-5.5-pro', nom: 'GPT-5.5 Pro',
      remplaceModelId: 'm1', remplaceNom: 'GPT-5.2 Pro', publieLe: null, detecteLe: 1,
    }],
    etat: { le: Date.now(), sources: { onemin: { lue: true, raison: null, suivis: 1 } }, propositions: 1 },
  };

  it('« Mettre à jour » remplace la version d’avant dans sa fiche, et l’enregistre en place', async () => {
    const maj = vi.spyOn(Api, 'updateModel').mockResolvedValue({ model: MODELS[0] } as any);
    const creer = vi.spyOn(Api, 'createModel');
    const changer = vi.fn();
    const { container, getByText } = render(<SettingsSpace {...(props as any)} section="models"
      aiModels={[{ ...MODELS[0], bestUseCases: 'Relecture' }]} onModelsChange={changer} veille={VEILLE} />);
    expect(container.textContent).toContain('Nouvelles versions · 1');
    expect(container.textContent).toContain('après GPT-5.2 Pro');
    expect(container.textContent).not.toContain('Ajouter au catalogue');

    fireEvent.click(getByText('Mettre à jour'));
    expect(container.textContent).toContain('Modifier le modèle');
    expect(container.querySelector('input[value="gpt-5.5-pro"]')).toBeTruthy();
    expect(container.querySelector('input[value="GPT-5.5 Pro"]')).toBeTruthy();
    expect(Array.from(container.querySelectorAll('select')).some(sel => sel.value === 'onemin')).toBe(true);

    fireEvent.click(getByText('Enregistrer'));
    await waitFor(() => expect(maj).toHaveBeenCalledTimes(1));
    expect(maj.mock.calls[0][0]).toBe('m1');
    expect(maj.mock.calls[0][1]).toMatchObject({ apiCode: 'gpt-5.5-pro', name: 'GPT-5.5 Pro', provider: 'onemin', bestUseCases: 'Relecture' });
    expect(creer).not.toHaveBeenCalled();
    // Même identifiant : tout ce qui désignait l'ancienne version désigne la nouvelle.
    expect(changer.mock.calls[0][0].map((m: any) => [m.id, m.apiCode])).toEqual([['m1', 'gpt-5.5-pro']]);
  });

  it('la version d’avant a quitté le catalogue : on l’ajoute, sur son adaptateur', () => {
    const { container, getByText, queryByText } = render(<SettingsSpace {...(props as any)} section="models"
      veille={{ ...VEILLE, propositions: [{ ...VEILLE.propositions[0], remplaceModelId: 'retire' }] }} />);
    expect(queryByText('Mettre à jour')).toBeNull();
    expect(container.textContent).not.toContain('« Mettre à jour »');
    expect(container.textContent).toContain('s\'ajoute comme un modèle neuf');
    fireEvent.click(getByText('Ajouter au catalogue'));
    expect(container.textContent).toContain('Nouveau modèle');
    expect(container.querySelector('input[value="gpt-5.5-pro"]')).toBeTruthy();
    expect(Array.from(container.querySelectorAll('select')).some(sel => sel.value === 'onemin')).toBe(true);
  });

  it('« Ignorer » écarte la proposition, côté serveur puis à l’écran', async () => {
    const ignorer = vi.spyOn(Api, 'ignorerVeille').mockResolvedValue({ ok: true });
    const changer = vi.fn();
    const { getByText } = render(<SettingsSpace {...(props as any)} section="models" veille={VEILLE} onVeilleChange={changer} />);
    fireEvent.click(getByText('Ignorer'));
    await waitFor(() => expect(changer).toHaveBeenCalledWith({ ...VEILLE, propositions: [] }));
    expect(ignorer).toHaveBeenCalledWith('onemin:gpt-5.5-pro');
  });

  it('une proposition déjà au catalogue sur son adaptateur ne s’affiche plus', () => {
    const deja = { ...MODELS[0], id: 'm2', name: 'GPT-5.5 Pro', apiCode: 'gpt-5.5-pro', isDefault: false };
    const { container } = render(<SettingsSpace {...(props as any)} section="models" aiModels={[...MODELS, deja]} veille={VEILLE} />);
    expect(container.textContent).not.toContain('Nouvelles versions');
    expect(container.textContent).toContain('rien de nouveau');
  });

  it('une veille sans trouvaille dit quand elle a regardé, et ce qu’elle n’a pas lu', () => {
    const { container } = render(<SettingsSpace {...(props as any)} section="models" veille={{
      propositions: [],
      etat: { le: Date.now(), propositions: 0, sources: { anthropic: { lue: false, raison: 'aucune clé posée', suivis: 1 } } },
    }} />);
    expect(container.textContent).toContain('rien de nouveau au');
    expect(container.textContent).toContain('Non lu — Anthropic : aucune clé posée.');
    cleanup();
    const jamais = render(<SettingsSpace {...(props as any)} section="models" veille={null} />);
    expect(jamais.container.textContent).toContain('aucun passage encore');
  });

  it('« Vérifier maintenant » relance la veille et rend son résultat', async () => {
    const lancer = vi.spyOn(Api, 'lancerVeille').mockResolvedValue(VEILLE as any);
    const changer = vi.fn();
    const { getByText } = render(<SettingsSpace {...(props as any)} section="models" veille={null} onVeilleChange={changer} />);
    fireEvent.click(getByText('Vérifier maintenant'));
    await waitFor(() => expect(changer).toHaveBeenCalledWith(VEILLE));
    expect(lancer).toHaveBeenCalledTimes(1);
  });

  /**
   * L'écran Personas ne liste plus rien : la liste est passée dans le panneau
   * de troisième niveau, et l'écran montre le détail du rôle que porte la
   * route. Ce qui compte ici est qu'un rôle sans feuille DISE qu'il n'en a
   * pas — un vide se lit comme un oubli, et un écran de vérification qui
   * laisse croire à un oubli est pire que pas d'écran.
   */
  it('sans role dans la route, ouvre le premier plutot qu\u2019un ecran vide', () => {
    vi.spyOn(Api, 'fetchFeuilleAction').mockReturnValue(new Promise(() => {}) as any);
    const { container } = render(<SettingsSpace {...(props as any)} section="personas" persona={null} />);
    expect(container.textContent).toContain(PERSONAS_NAV[0].persona);
    expect(container.textContent).toContain(AI_ACTION_CATALOG[0].id);
  });

  it('un role sans feuille dit que c\u2019est voulu', async () => {
    vi.spyOn(Api, 'fetchFeuilleAction').mockResolvedValue({
      action: 'COLD_READ', chemins: null, neRecoitRien: true,
      texte: '', hash: '', taille: 0, documents: [],
    } as any);
    const { findByText } = render(
      <SettingsSpace {...(props as any)} section="personas" persona="COLD_READ" />,
    );
    await findByText(/ne re\u00e7oit rien du corpus/i);
  });

  it('un role avec feuille montre son empreinte et ses documents', async () => {
    vi.spyOn(Api, 'fetchFeuilleAction').mockResolvedValue({
      action: 'ANALYZE_BATCH', chemins: ['socle/identite'], neRecoitRien: false,
      texte: '# Ce qu\u2019il faut savoir', hash: 'abcd1234', taille: 22,
      documents: ['socle/identite/positionnement'],
    } as any);
    const { container, findByText } = render(
      <SettingsSpace {...(props as any)} section="personas" persona="ANALYZE_BATCH" />,
    );
    await findByText('abcd1234');
    expect(container.textContent).toContain('socle/identite/positionnement');
  });

  /**
   * Le cas qui ne doit PAS se lire comme « ne reçoit rien » : la table prévoit
   * une feuille, mais aucun document ne correspond. C'est une dérive du corpus,
   * pas une décision — l'écran doit la nommer.
   */
  it('signale une feuille prevue mais vide', async () => {
    vi.spyOn(Api, 'fetchFeuilleAction').mockResolvedValue({
      action: 'ANALYZE_BATCH', chemins: ['socle/disparu'], neRecoitRien: false,
      texte: '', hash: '', taille: 0, documents: [],
    } as any);
    const { container, findByText } = render(
      <SettingsSpace {...(props as any)} section="personas" persona="ANALYZE_BATCH" />,
    );
    await findByText(/rien ne partira/i);
    expect(container.textContent).not.toMatch(/ne re\u00e7oit rien du corpus/i);
  });
});

/**
 * L'atelier a deux états de rendu que rien ne couvrait : en cours et validé.
 * C'est exactement là qu'était le piège — validé, le chat passait en lecture
 * seule DÉFINITIVEMENT, et une rédaction qui échouait derrière laissait la
 * publication sans aucune action possible.
 */
describe('le contenu ouvert (SPEC §13.9, §13.10)', () => {
  const editeur = (item: ContentItem, etape: any, over: Record<string, unknown> = {}) => (
    <ContentEditor item={item} aiModels={MODELS} activeModelId="m1" modelFor={() => 'm1'}
      onClose={noop} libelleRetour="Conversations" onSave={asyncNoop} onDelete={asyncNoop}
      activeStep={etape} onStepChange={noop} {...over} />
  );
  const boutons = (c: HTMLElement) => Array.from(c.querySelectorAll('button')).map(b => b.textContent?.trim());
  const POST = JSON.stringify({ format: 'Post Texte', accroche: 'Une accroche.', corps: 'Un corps qui se lit.' });

  it('conserve une frappe puis l’enregistre quand on quitte avant le délai automatique', async () => {
    const sauvegarder = vi.fn(async () => {});
    const { findByLabelText, unmount } = render(editeur({ ...ITEM, notes: '' }, 'ouverture', { onSave: sauvegarder }));
    const titre = await findByLabelText('Titre du contenu');
    fireEvent.change(titre, { target: { value: 'Une frappe à conserver' } });
    expect(Storage.getPendingContents().find(i => i.id === ITEM.id)?.title).toBe('Une frappe à conserver');
    unmount();
    await waitFor(() => expect(sauvegarder).toHaveBeenCalledWith(expect.objectContaining({ title: 'Une frappe à conserver' })));
  });

  it('une réponse IA arrivée après la fermeture reste journalisée et enregistrée', async () => {
    let terminer!: (valeur: any) => void;
    const redaction = new Promise<any>(resolve => { terminer = resolve; });
    const generer = vi.spyOn(AiService, 'generateContent').mockImplementation((req) =>
      req.aiAction === 'COLD_READ'
        ? Promise.resolve({ text: JSON.stringify({ lecture_naive: { sujet: 'Une accroche' }, verdict: 'Publiable' }), usage: { entree: null, sortie: null, coutUsd: null } })
        : redaction);
    const journaliser = vi.spyOn(Api, 'recordGeneration').mockResolvedValue({} as any);
    const sauvegarder = vi.fn(async () => {});
    const route = vi.fn();
    const { findByText, unmount } = render(editeur({ ...ITEM, status: ContentStatus.DRAFTING, targetFormat: 'Post Texte (Court)' as any, draft: null }, 'ouverture', { onSave: sauvegarder, onStepChange: route }));
    fireEvent.click(await findByText('Rédiger sans atelier'));
    await waitFor(() => expect(generer).toHaveBeenCalled());
    unmount();
    terminer({ text: POST, usage: { entree: 1, sortie: 2, coutUsd: 0.01 } });
    await waitFor(() => expect(journaliser).toHaveBeenCalledWith(ITEM.id, expect.objectContaining({ kind: 'draft', payload: expect.stringContaining('Une accroche.') })));
    await waitFor(() => expect(sauvegarder).toHaveBeenCalledWith(expect.objectContaining({ draft: expect.stringContaining('Une accroche.') }), ['draft']));
    expect(route).not.toHaveBeenCalled();
  });

  it.each([null, '2026-10-20'])('annule le marquage publié en rétablissant le statut et la date précédente (%s)', async (dateInitiale) => {
    const sauvegarder = vi.fn(async () => {});
    const item = { ...ITEM, status: ContentStatus.READY, targetFormat: 'Post Texte (Court)' as any, draft: POST, scheduledDate: dateInitiale };
    const vue = render(editeur(item, 'publication', { onSave: sauvegarder }));
    // Une date qui ne peut pas être aujourd'hui : sans date initiale, le champ revient à celle du jour.
    // Le 03/11/2026, la date tapée était justement celle du jour, et le test échouait.
    fireEvent.change(await vue.findByLabelText('Publié le'), { target: { value: '2001-01-01' } });
    fireEvent.click(vue.getByText('Marquer publié'));
    const annuler = await vue.findByText('Annuler le marquage');
    expect(sauvegarder).toHaveBeenCalledWith(expect.objectContaining({ status: ContentStatus.PUBLISHED, scheduledDate: '2001-01-01' }));
    fireEvent.click(annuler);
    await waitFor(() => expect(sauvegarder).toHaveBeenCalledWith(expect.objectContaining({ status: ContentStatus.READY, scheduledDate: dateInitiale })));
    expect(vue.queryByText('Annuler le marquage')).toBeNull();
    const champDate = vue.getByLabelText('Publié le') as HTMLInputElement;
    if (dateInitiale) expect(champDate.value).toBe(dateInitiale);
    else expect(champDate.value).not.toBe('2001-01-01');
  });

  it('ne confirme pas une publication dont l’enregistrement a échoué', async () => {
    const sauvegarder = vi.fn(async () => { throw new Error('Réseau indisponible'); });
    const vue = render(editeur({ ...ITEM, status: ContentStatus.READY, targetFormat: 'Post Texte (Court)' as any, draft: POST }, 'publication', { onSave: sauvegarder }));
    fireEvent.click(await vue.findByText('Marquer publié'));
    await vue.findByText('Non enregistré');
    expect(vue.queryByText('Annuler le marquage')).toBeNull();
  });

  it('se monte sans contenu, puis avec : ses hooks précèdent son retour anticipé', async () => {
    const { container, rerender, findByText } = render(editeur(null as any, 'ouverture'));
    expect(container.textContent).toBe('');
    rerender(editeur({ ...ITEM, status: ContentStatus.IDEA }, 'ouverture'));
    expect(await findByText('Ouvrir l’atelier avec le Coach')).toBeTruthy();
  });

  it('une idée s’ouvre à l’Ouverture : notes, format, et l’atelier ne part jamais seul', async () => {
    const appels: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { appels.push(String(url)); return new Response('{}', { status: 200 }); });
    const idee = { ...ITEM, status: ContentStatus.IDEA, targetFormat: 'Post Texte (Court)' as any, notes: 'Une note' };
    const { container, findByText } = render(editeur(idee, 'ouverture', { onAnalyser: noop }));
    await findByText('Ouvrir l’atelier avec le Coach');
    expect(container.textContent).toContain('Modifiable jusqu’à l’ouverture de l’atelier.');
    expect(container.textContent).toContain('Demander l’ouverture à l’Analyste');
    expect(container.textContent).toContain('Enregistré automatiquement');
    expect(boutons(container)).not.toContain('Enregistrer');
    // Rien n'est parti chez un modèle : l'atelier attend qu'on l'ouvre.
    expect(appels.some(u => u.includes('/ai'))).toBe(false);
    vi.unstubAllGlobals();
  });

  it('un brouillon : « Bon à publier » en action principale, le reste sous « ⋯ », le composeur au Rédacteur', async () => {
    const { container, findByText, getByLabelText } = render(editeur({ ...ITEM, targetFormat: 'Post Texte (Court)' as any, draft: POST }, 'brouillon'));
    await findByText('Bon à publier');
    expect(container.textContent).toContain('Au Rédacteur');
    fireEvent.click(getByLabelText('Autres actions'));
    expect(container.textContent).toContain('Relire à froid');
    expect(container.textContent).toContain('Régénérer');
    expect(container.textContent).toContain('Modifier à la main');
  });

  it('une vidéo prête à tourner : le script en grand, ce qui sera à l’écran, et « Déposer la prise »', async () => {
    const reel = JSON.stringify({ format: 'Reel expliqué', sequences: [
      { plan: 'camera', role: 'Accroche', voix: 'Vous relisez trois fois un message ?' },
      { plan: 'scene', role: 'Mécanique', voix: 'Une alarme qui sonne.', titre: 'Une [alarme]', elements: [{ type: 'carte', texte: 'Une [alarme]', apparait_sur: 'une alarme' }] },
    ] });
    const { container, findByText } = render(editeur({ ...ITEM, status: ContentStatus.READY, targetFormat: 'Reel expliqué (scènes animées)' as any, draft: reel }, 'tournage'));
    await findByText('Déposer la prise');
    expect(container.textContent).toContain('À l’écran');
    expect(container.textContent).toContain('Une alarme');
    expect(container.textContent).toContain('Votre visage, face caméra.');
  });

  it('la Publication : ce qui sera publié, la date, et la porte des séries', async () => {
    const { container, findByText } = render(editeur({ ...ITEM, status: ContentStatus.READY, targetFormat: 'Post Texte (Court)' as any, draft: POST }, 'publication', { onDecline: noop }));
    await findByText('Marquer publié');
    expect(container.textContent).toContain('Ce qui sera publié');
    expect(container.textContent).toContain('Texte à copier');
    expect(container.textContent).toContain('Décliner en série');
  });

  it('une étape verrouillée de l’adresse retombe sur l’étape courante', async () => {
    const { container, findByText } = render(editeur({ ...ITEM, targetFormat: 'Post Texte (Court)' as any }, 'publication'));
    await findByText('Ouvrir l’atelier avec le Coach');
    expect(container.textContent).not.toContain('Marquer publié');
  });

  it('réinitialiser l’atelier demande confirmation', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(String(url).includes('/generations') ? '{"generations":[]}' : JSON.stringify({
      content: ITEM, coachSession: { status: 'in_progress', formatCible: null, brief: null, validatedAt: null, messages: [
        { id: 'm1', contentId: 'i1', role: 'assistant', content: 'Une question ?', createdAt: now, quickReplies: [], readyForEditor: false },
      ] },
    }), { status: 200 }));
    const { container, findByText, getByLabelText } = render(editeur({ ...ITEM, coachStatus: 'in_progress' }, 'atelier'));
    await findByText('Une question ?');
    fireEvent.click(getByLabelText('Autres actions'));
    fireEvent.click(Array.from(container.querySelectorAll('[role="menuitem"]')).find(b => b.textContent?.includes('Réinitialiser'))!);
    expect(document.body.textContent).toContain('Réinitialiser l’atelier ?');
    vi.unstubAllGlobals();
  });

  it('le sélecteur dit où en est chaque étape, et verrouille ce qui manque', () => {
    const lignes = etapesDuSelecteur({ contenu: { ...ITEM, targetFormat: 'Carrousel (Slide par Slide)', draft: '{"format":"Carrousel","slides":[]}' } as any });
    const choisies: string[] = [];
    const { container, getByText } = render(<SelecteurEtape lignes={lignes} affichee="brouillon" onChoisir={(e) => choisies.push(e)} />);
    expect(container.textContent).toContain('Étape 3 sur 5');
    fireEvent.click(container.querySelector('button')!);
    expect(getByText('Aller à une étape')).toBeTruthy();
    const slides = Array.from(container.querySelectorAll('[role="menuitem"]')).find(b => b.textContent?.includes('Slides')) as HTMLButtonElement;
    expect(slides.disabled).toBe(true);
    expect(slides.title).toContain('slides');
    fireEvent.click(Array.from(container.querySelectorAll('[role="menuitem"]')).find(b => b.textContent?.includes('Atelier'))!);
    expect(choisies).toEqual(['atelier']);
  });
});

describe('le fil (SPEC §13.10)', () => {
  const relecture = (problemes: any[]) => JSON.stringify({ verdict: 'À retoucher', lecture_naive: { sujet: 'le contrôle' }, problemes });
  const fil = (generations: any[]) => composerLeFil({ sorte: 'carrousel', atelierValide: false, coach: [], generations });

  it('une relecture propose ses corrections, qu’on applique ou qu’on ignore', () => {
    const appliquees: string[] = [];
    const elements = fil([{ id: 'c1', kind: 'cold_read', target: null, instruction: null, createdAt: now,
      payload: relecture([{ probleme: 'trop long', correction_proposee: 'raccourcir' }, { probleme: 'flou', correction_proposee: 'préciser' }]) }]);
    const { container, getByText, queryByText } = render(<Fil elements={elements} zone={null} onAppliquer={(c) => appliquees.push(c)} />);
    expect(container.textContent).toContain('À retoucher, 2 points.');
    fireEvent.click(getByText('Appliquer les deux'));
    expect(appliquees).toEqual(['raccourcir\npréciser']);
    fireEvent.click(getByText('Ignorer'));
    expect(queryByText('Appliquer les deux')).toBeNull();
  });

  it('une relecture sans correction proposée n’offre pas d’appliquer ; appliquée, elle dit quand', () => {
    const sans = render(<Fil elements={fil([{ id: 'c1', kind: 'cold_read', target: null, instruction: null, createdAt: now, payload: relecture([{ probleme: 'flou' }]) }])} zone={null} onAppliquer={noop} />);
    expect(sans.queryByText('Appliquer les corrections')).toBeNull();
    cleanup();
    const apres = render(<Fil zone={null} onAppliquer={noop} elements={fil([
      { id: 'c1', kind: 'cold_read', target: null, instruction: null, createdAt: Date.parse('2026-10-15T10:00:00Z'), payload: relecture([{ probleme: 'x', correction_proposee: 'y' }]) },
      { id: 'a1', kind: 'adjustment', target: 'draft', instruction: buildColdReadApplyInstruction('y'), createdAt: Date.parse('2026-10-16T10:00:00Z'), payload: '{}' },
    ])} />);
    expect(apres.container.textContent).toContain('Appliquées le 16 oct.');
  });

  it('le composeur parle au Coach, et « Go » est une réponse rapide', () => {
    const envoyes: string[] = [];
    let go = 0;
    const { getByLabelText, getByText, container } = render(<Fil elements={[]} attente="Coach" zone={{
      type: 'composeur', destinataire: 'coach', onEnvoyer: (t) => envoyes.push(t),
      reponses: [{ libelle: 'Go, passe à l’Éditeur', onChoisir: () => { go += 1; } }],
    }} />);
    expect(container.textContent).toContain('réfléchit…');
    fireEvent.change(getByLabelText('Message au Coach'), { target: { value: 'Le sac, en slide 2.' } });
    fireEvent.submit(container.querySelector('form')!);
    fireEvent.click(getByText('Go, passe à l’Éditeur'));
    expect(envoyes).toEqual(['Le sac, en slide 2.']);
    expect(go).toBe(1);
  });

  /**
   * Le 09/11/2026, le composeur était un champ d'une ligne : impossible d'aller
   * à la ligne dans une réponse au Coach. Entrée envoie, Maj+Entrée non, et le
   * retour à la ligne arrive tel quel.
   */
  it('le composeur va à la ligne avec Maj+Entrée et envoie avec Entrée', () => {
    const envoyes: string[] = [];
    const { getByLabelText } = render(<Fil elements={[]} zone={{
      type: 'composeur', destinataire: 'coach', onEnvoyer: (t) => envoyes.push(t),
    }} />);
    const champ = getByLabelText('Message au Coach');
    expect(champ.tagName).toBe('TEXTAREA');
    fireEvent.change(champ, { target: { value: 'Le sac.\nEn slide 2.' } });
    fireEvent.keyDown(champ, { key: 'Enter', shiftKey: true });
    expect(envoyes).toEqual([]);
    fireEvent.keyDown(champ, { key: 'Enter' });
    expect(envoyes).toEqual(['Le sac.\nEn slide 2.']);
  });

  /**
   * La carte de la métaphore (28/10/2026) : le Coach la pose en tableau, le
   * brief la garde, le Lecteur froid en dresse une à l'aveugle. Sans rendu,
   * le tableau du Coach s'affichait en barres verticales.
   */
  const BRIEF = JSON.stringify({
    metaphore: { carte: [{ element: 'La digue', realite: 'La retenue' }, { element: 'La vanne', realite: 'Laisser venir, à son rythme' }], hors_image: ['L’armure'] },
    interdits: ['« La digue cède »'], questions_ouvertes: ['La phrase exacte entendue en séance.'],
  });

  it('le tableau du Coach s’affiche en tableau, et un atelier validé se relit par « Lire la trame »', () => {
    const elements = composerLeFil({ sorte: 'video', atelierValide: true, generations: [], coach: [
      { role: 'assistant', createdAt: now, content: '**Une seule image : la digue.**\n\n| Dans l’image | Ce que c’est, en vrai |\n| --- | --- |\n| La digue | La retenue |\n\n1. Humour.\n2. Pédagogie.' },
    ] });
    const { container, getByText } = render(<Fil elements={elements} zone={null} />);
    fireEvent.click(getByText('Lire la trame'));
    expect(container.querySelector('table')?.textContent).toContain('La retenue');
    expect(container.textContent).not.toContain('| La digue |');
    expect(container.textContent).toContain('2.Pédagogie.');
  });

  it('le brief se déplie sur sa carte et ses questions ouvertes ; la relecture compare la sienne', () => {
    const elements = fil([
      { id: 'b1', kind: 'brief', target: null, instruction: null, createdAt: now - 10, payload: BRIEF },
      { id: 'c1', kind: 'cold_read', target: null, instruction: null, createdAt: now, payload: JSON.stringify({
        verdict: 'Publiable', lecture_naive: { sujet: 'retenir', carte_percue: [{ element: 'la digue', represente: 'tout retenir' }] }, problemes: [],
      }) },
    ]);
    const { container, getByText } = render(<Fil elements={elements} zone={null} />);
    expect(container.textContent).toContain('Brief verrouillé : 1 interdit, 1 question ouverte.');
    fireEvent.click(getByText('Lire le brief'));
    expect(container.textContent).toContain('Hors de l’image : L’armure');
    expect(container.textContent).toContain('La phrase exacte entendue en séance.');
    fireEvent.click(getByText('Comparer la carte'));
    const lignes = [...container.querySelectorAll('table')].pop()!.querySelectorAll('tbody tr');
    expect(lignes[0].textContent).toBe('La digueLa retenuetout retenir');
    expect(lignes[1].textContent).toContain('non relevé');
  });

  it('« Go » laissé sans réponse : les questions du Coach sont rappelées avant de passer la main', () => {
    let passe = 0;
    let repondu = 0;
    const { container, getByText } = render(<Fil elements={[]} zone={{
      type: 'composeur', destinataire: 'coach', onEnvoyer: noop,
      reponses: [{ libelle: 'Go, passe à l’Éditeur', onChoisir: noop }],
      rappel: { questions: ['Quelle phrase entendez-vous en séance ?'], onRepondre: () => { repondu += 1; }, onPasser: () => { passe += 1; } },
    }} />);
    expect(container.textContent).toContain('Le Coach attend encore votre réponse');
    expect(container.textContent).not.toContain('Go, passe à l’Éditeur');
    fireEvent.click(getByText('Passer au Rédacteur sans répondre'));
    fireEvent.click(getByText('Répondre d’abord'));
    expect([passe, repondu]).toEqual([1, 1]);
  });
});

/**
 * Le bandeau d'environnement a un retour anticipé — rien en production —, et
 * la ligne « Base des clients » trois états lus. Tous se montent (SPEC §14.8).
 */
/**
 * Le haut d'un écran (§1.4, option A du 17/12/2026) : le fil dans la barre fine, par portail ;
 * le titre entier, la ligne d'infos, les actions et les onglets dans le contenu.
 */
describe('le haut d’un écran (§1.4)', () => {
  it('le fil part dans la barre fine ; titre entier, infos, onglets et actions restent en place', () => {
    const barre = document.createElement('div');
    document.body.appendChild(barre);
    const { container } = render(
      <SlotsBandeauContext.Provider value={{ fil: barre, titreParDefaut: 'Stages' }}>
        <Bandeau fil={{ libelle: 'Stages', href: '#stages' }} titre="Un très long nom de stage qui ne doit jamais être tronqué"
          sousTitre="14 mars · Lyon · 180 € par personne"
          onglets={<OngletsBarre libelle="Vues" actif="a" onChange={() => {}} onglets={[{ id: 'a', libelle: 'Inscrits' }, { id: 'b', libelle: 'Le stage' }]} />}
          actions={<button type="button">Inscrire une personne</button>} />
      </SlotsBandeauContext.Provider>,
    );
    expect(barre.querySelector('[data-fil-ariane]')?.textContent).toContain('Stages');
    expect(barre.querySelector('[aria-current="page"]')?.textContent).toBe('Un très long nom de stage qui ne doit jamais être tronqué');
    const titre = container.querySelector('h1');
    expect(titre?.textContent).toBe('Un très long nom de stage qui ne doit jamais être tronqué');
    expect(titre?.className).not.toContain('truncate');
    expect(container.textContent).toContain('14 mars · Lyon');
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(2);
    expect(container.querySelector('[data-fil-ariane]')).toBeNull();
    cleanup();
    barre.remove();
  });

  it('sans titre, celui de la section ; sans coque, le fil s’écrit en place', () => {
    const avec = render(<SlotsBandeauContext.Provider value={{ fil: null, titreParDefaut: 'Agenda' }}><Bandeau /></SlotsBandeauContext.Provider>);
    expect(avec.container.querySelector('h1')?.textContent).toBe('Agenda');
    cleanup();
    const seul = render(<Bandeau fil={{ libelle: 'Clients', href: '#clients' }} titre="Nouvelle fiche" />);
    expect(seul.container.querySelector('[data-fil-ariane]')?.textContent).toContain('Clients');
  });
});

describe('où l’on est (SPEC §14.8)', () => {
  it('le bandeau : rien en production ni avant lecture ; « Recette » et « Local » sinon', () => {
    for (const nom of ['production', null] as const) {
      const { container } = render(<BandeauEnvironnement nom={nom} />);
      expect(container.innerHTML).toBe('');
      cleanup();
    }
    const recette = render(<BandeauEnvironnement nom="recette" />);
    expect(recette.container.textContent).toContain('Recette');
    expect(recette.container.textContent).toContain('données fictives');
    cleanup();
    expect(render(<BandeauEnvironnement nom="local" />).container.textContent).toContain('Local');
  });

  it('le liseré annonce le détail ; la pastille dit le nom, et le détail en title (17/12/2026)', () => {
    const lisere = render(<BandeauEnvironnement nom="recette" />);
    expect(lisere.getByRole('status').textContent).toContain('n’atteint la production');
    cleanup();
    for (const nom of ['production', null] as const) {
      expect(render(<PastilleEnvironnement nom={nom} />).container.innerHTML).toBe('');
      cleanup();
    }
    const pastille = render(<PastilleEnvironnement nom="recette" />);
    expect(pastille.container.textContent).toBe('Recette');
    expect(pastille.container.firstElementChild?.getAttribute('title')).toContain('données fictives');
    cleanup();
    // Repliée : la fiole seule, le nom dans son étiquette.
    const icone = render(<PastilleEnvironnement nom="local" icone />);
    expect(icone.container.textContent).toBe('');
    expect(icone.getByRole('img').getAttribute('aria-label')).toContain('Local');
  });

  /** Une réponse par route : la ligne n'en appelle que deux. */
  const repondre = (environnement: unknown, etat?: unknown) => {
    const appels: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      appels.push(String(url));
      if (String(url).endsWith('/api/environnement')) return new Response(JSON.stringify(environnement), { status: 200 });
      if (String(url).endsWith('/api/clients/etat')) return new Response(JSON.stringify(etat), { status: 200 });
      return new Response('{}', { status: 200 });
    });
    return appels;
  };

  it('Réglages : « Non reliée » sans liaison — et sans provoquer le 409', async () => {
    const appels = repondre({ nom: 'production', clientsReliee: false });
    const { findByText, container } = render(<BaseClients />);
    await findByText('Non reliée');
    expect(container.textContent).not.toContain('données fictives');
    expect(appels.some(a => a.endsWith('/api/clients/etat'))).toBe(false);
  });

  it('Réglages : « Reliée », les trois effectifs, et « données fictives » hors production', async () => {
    repondre({ nom: 'recette', clientsReliee: true }, { fiches: 8, seances: 12, evenements: 3 });
    const { findByText, container } = render(<BaseClients />);
    await findByText('Reliée');
    expect(container.textContent).toContain('8 fiches · 12 séances · 3 évènements');
    expect(container.textContent).toContain('données fictives');
  });

  it('Réglages : reliée en production, sans la mention des données fictives', async () => {
    repondre({ nom: 'production', clientsReliee: true }, { fiches: 1, seances: 0, evenements: 0 });
    const { findByText, container } = render(<BaseClients />);
    await findByText('Reliée');
    expect(container.textContent).toContain('1 fiche · 0 séance · 0 évènement');
    expect(container.textContent).not.toContain('données fictives');
  });

  it('Réglages : une erreur se dit, sans casser la section', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'Erreur interne' }), { status: 500 }));
    const { findByText } = render(<BaseClients />);
    await findByText(/Erreur 500/);
  });
});

/**
 * La ligne « Porte publique » (SPEC §14.5) : ouverte, coupée, illisible ; couper
 * se confirme, rouvrir non. Montée seule, et sous « Base des clients » quand la
 * base est reliée — jamais sans.
 */
describe('la porte publique, dans Réglages (SPEC §14.5)', () => {
  const ETAT = { ouverte: true, envoisOuverts: true, messagesEnAttente: 0, commandesDuJour: 3, ordres: { prevu: 2, enCours: 1, echec: 0 }, alertesOuvertes: 4 };
  /** Les appels, et une réponse par route. L'interrupteur rend l'état qu'on lui a demandé. */
  const brancher = (etat: unknown = ETAT) => {
    const appels: { url: string; methode: string; corps?: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      appels.push({ url: String(url), methode: init.method ?? 'GET', corps: init.body as string | undefined });
      if (String(url).endsWith('/api/portes/interrupteur')) {
        return new Response(JSON.stringify({ ...ETAT, ouverte: JSON.parse(String(init.body)).ouverte }), { status: 200 });
      }
      if (String(url).endsWith('/api/portes/envois')) {
        return new Response(JSON.stringify({ ...(etat as object), envoisOuverts: JSON.parse(String(init.body)).ouverts }), { status: 200 });
      }
      if (String(url).endsWith('/api/portes')) return new Response(JSON.stringify(etat), { status: 200 });
      if (String(url).endsWith('/api/environnement')) return new Response(JSON.stringify({ nom: 'recette', clientsReliee: true }), { status: 200 });
      if (String(url).endsWith('/api/clients/etat')) return new Response(JSON.stringify({ fiches: 1, seances: 0, evenements: 0 }), { status: 200 });
      return new Response('{}', { status: 200 });
    });
    return appels;
  };

  // Le rangement du 17/12/2026 : les interrupteurs en tête du Flux, l'activité sous Réservation en ligne.
  it('en deux parties : les interrupteurs seuls, puis l’activité seule', async () => {
    brancher();
    const haut = render(<PortePublique partie="interrupteurs" />);
    await haut.findByText('Réception du site : ouverte');
    expect(haut.container.textContent).toContain('Messages aux clients');
    expect(haut.container.textContent).not.toContain('Ces dernières 24 heures');
    cleanup();
    const bas = render(<PortePublique partie="activite" environnement="recette" />);
    await bas.findByText('Ces dernières 24 heures');
    expect(bas.container.textContent).not.toContain('Messages aux clients');
    expect(bas.container.textContent).toContain('Tester la réception');
  });

  it('ouverte : les compteurs ; couper demande une confirmation, puis coupe', async () => {
    const appels = brancher();
    const { findByText, getByText, container } = render(<PortePublique />);
    await findByText('Réception du site : ouverte');
    // Les cinq tuiles des dernières 24 heures (retours du 28/11, §2.5).
    for (const t of ['3commandes reçues', '2ordres prévus', '1en cours de remise', '0en échec', '4alertes ouvertes']) expect(container.textContent).toContain(t);
    fireEvent.click(getByText('Coupée'));
    expect(appels.some((a) => a.methode === 'PUT')).toBe(false);
    fireEvent.click(getByText('Couper la réception'));
    await findByText('Réception du site : coupée');
    expect(appels.filter((a) => a.methode === 'PUT')).toEqual([
      { url: expect.stringMatching(/\/api\/portes\/interrupteur$/), methode: 'PUT', corps: '{"ouverte":false}' },
    ]);
    expect(container.textContent).toContain('affiche votre téléphone');
  });

  it('coupée : rouvrir sans confirmation', async () => {
    const appels = brancher({ ...ETAT, ouverte: false });
    const { findByText, getByText } = render(<PortePublique />);
    await findByText('Réception du site : coupée');
    fireEvent.click(getByText('Ouverte'));
    await findByText('Réception du site : ouverte');
    expect(appels.find((a) => a.methode === 'PUT')?.corps).toBe('{"ouverte":true}');
  });

  it('les messages aux clients retenus : le nombre en attente ; les laisser partir se confirme (lot 2, 13/12/2026)', async () => {
    const appels = brancher({ ...ETAT, envoisOuverts: false, messagesEnAttente: 7 });
    const { findByText, getByText, container } = render(<PortePublique />);
    await findByText('Messages aux clients : retenus');
    expect(container.textContent).toContain('7 messages attendent');
    fireEvent.click(getByText('Ils partent'));
    expect(appels.some((a) => a.methode === 'PUT')).toBe(false);
    fireEvent.click(getByText('Laisser partir'));
    await findByText('Messages aux clients : ils partent');
    expect(appels.find((a) => a.methode === 'PUT')).toEqual({ url: expect.stringMatching(/\/api\/portes\/envois$/), methode: 'PUT', corps: '{"ouverts":true}' });
  });

  it('illisible : une erreur se dit, sans casser la section', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'Erreur interne' }), { status: 500 }));
    const { findByText } = render(<PortePublique />);
    await findByText(/État des portes illisible \(Erreur 500\)/);
  });

  it('une réponse sans la forme attendue : la même erreur, pas une page blanche', async () => {
    brancher({});
    const { findByText } = render(<PortePublique />);
    await findByText(/État des portes illisible/);
  });

  it('sous « Base des clients » quand la base est reliée ; absente sinon', async () => {
    const appels = brancher();
    const reliee = render(<BaseClients />);
    await reliee.findByText('Réception du site : ouverte');
    cleanup();
    appels.length = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      appels.push({ url: String(url), methode: 'GET' });
      return new Response(JSON.stringify({ nom: 'production', clientsReliee: false }), { status: 200 });
    });
    const non = render(<BaseClients />);
    await non.findByText('Non reliée');
    expect(non.container.textContent).not.toContain('Réception du site');
    expect(appels.some((a) => a.url.endsWith('/api/portes'))).toBe(false);
  });

  /*
   * Le lien d'essai (phase S2b) : hors production seulement. Monté dans ses
   * états — absent, vide, lien fabriqué, révoqué, refusé.
   */
  const LIEN = 'https://essai-recette.luminose.fr/#r=abc.def';
  const brancherLiens = (refus?: string) => {
    const appels = brancher();
    const repondre = vi.mocked(globalThis.fetch);
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (String(url).includes('/lien-questionnaire') || String(url).includes('/revoquer-liens')) {
        appels.push({ url: String(url), methode: init.method ?? 'GET' });
        if (refus) return new Response(JSON.stringify({ error: refus }), { status: 409 });
        return new Response(JSON.stringify(String(url).includes('/lien-questionnaire') ? { lien: LIEN } : { revoques: true }), { status: 200 });
      }
      return repondre(url, init);
    });
    return appels;
  };

  it('en production : pas de lien d’essai', async () => {
    brancher();
    const { findByText, container } = render(<PortePublique environnement="production" />);
    await findByText('Réception du site : ouverte');
    expect(container.textContent).not.toContain('Identifiant de séance');
    expect(container.querySelector('[data-lien-essai]')).toBeNull();
  });

  it('sans environnement dit : comme la production, pas de lien d’essai', async () => {
    brancher();
    const { findByText, container } = render(<PortePublique />);
    await findByText('Réception du site : ouverte');
    expect(container.querySelector('[data-lien-essai]')).toBeNull();
  });

  it('en recette : un identifiant, « Lien d’essai » affiche le lien et « Ouvrir » ; « Révoquer » le dit', async () => {
    const appels = brancherLiens();
    const ouvrir = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { findByText, getByText, getByLabelText, container } = render(<PortePublique environnement="recette" />);
    await findByText('Réception du site : ouverte');
    expect(container.querySelector('[data-lien-essai="vide"]')).not.toBeNull();
    expect((getByText('Lien d’essai').closest('button') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(getByLabelText('Identifiant de séance'), { target: { value: 'essai-seance-01' } });
    fireEvent.click(getByText('Lien d’essai'));
    await findByText(LIEN);
    fireEvent.click(getByText('Ouvrir'));
    expect(ouvrir).toHaveBeenCalledWith(LIEN, '_blank', 'noopener,noreferrer');
    fireEvent.click(getByText('Révoquer'));
    await findByText(/Liens révoqués/);
    // Le lien révoqué reste à portée, pour l'essai de B5 : le rouvrir doit dire qu'il ne vaut plus.
    fireEvent.click(getByText('Rouvrir le lien révoqué'));
    expect(ouvrir).toHaveBeenLastCalledWith(LIEN, '_blank', 'noopener,noreferrer');
    expect(appels.filter((a) => a.methode === 'POST').map((a) => a.url.replace(/^.*\/api/, ''))).toEqual([
      '/seances/essai-seance-01/lien-questionnaire', '/seances/essai-seance-01/revoquer-liens',
    ]);
  });

  it('un refus de l’API se dit, sans casser la carte', async () => {
    brancherLiens('Le secret des portes n’est pas posé dans cet environnement.');
    const { findByText, getByText, getByLabelText } = render(<PortePublique environnement="local" />);
    await findByText('Réception du site : ouverte');
    fireEvent.change(getByLabelText('Identifiant de séance'), { target: { value: 's1' } });
    fireEvent.click(getByText('Lien d’essai'));
    await findByText('Le secret des portes n’est pas posé dans cet environnement.');
  });
});

describe('écrans autonomes', () => {
  it('LoginPage se monte', () => {
    expect(() => render(<LoginPage onLoginSuccess={noop} />)).not.toThrow();
  });

  // La clé seule (13/12/2026) : le bouton d'abord, le mot de passe à un geste ; sans clé, le mot de passe d'emblée.
  it('LoginPage propose la clé seule quand une clé existe, le mot de passe sinon', async () => {
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
    try {
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ options: { challenge: 'abc', rpId: 'gestion.luminose.fr' } }), { status: 200 }));
      const avec = render(<LoginPage onLoginSuccess={noop} />);
      expect(avec.container.textContent).toContain('Se connecter avec la clé d’accès');
      expect(avec.container.querySelector('#login-username')).toBeNull();
      fireEvent.click(avec.getByText('Utiliser le mot de passe'));
      expect(avec.container.querySelector('#login-password')).not.toBeNull();
      await waitFor(() => expect(avec.container.textContent).toContain('Revenir à la clé d’accès'));
      cleanup();
      vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ aucune: true }), { status: 200 }));
      const sans = render(<LoginPage onLoginSuccess={noop} />);
      await waitFor(() => expect(sans.container.querySelector('#login-username')).not.toBeNull());
      expect(sans.container.textContent).not.toContain('Revenir à la clé d’accès');
    } finally { vi.unstubAllGlobals(); }
  });

  it('une session expirée : un 401 le dit, et la connexion se pose par-dessus', () => {
    const dit = vi.fn();
    window.addEventListener(SESSION_EXPIREE, dit);
    signalerSession(new Response('{}', { status: 500 }));
    expect(dit).not.toHaveBeenCalled();
    signalerSession(new Response('{}', { status: 401 }));
    expect(dit).toHaveBeenCalledTimes(1);
    window.removeEventListener(SESSION_EXPIREE, dit);
    const vue = render(<SessionExpiree><LoginPage expiree onLoginSuccess={noop} /></SessionExpiree>);
    expect(vue.container.querySelector('dialog')?.textContent).toContain('Votre session a expiré');
  });

  // Retour anticipé : monté sans demande (l'erreur) et avec une demande (l'attente, puis la connexion).
  it('PontAppMac se monte, sans demande et avec', async () => {
    expect(() => render(<PontAppMac />)).not.toThrow();
    cleanup();
    window.history.replaceState(null, '', `/app-mac?defi=${'a'.repeat(43)}&etat=${'b'.repeat(22)}`);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    const vue = render(<PontAppMac />);
    await waitFor(() => expect(vue.container.querySelector('input')).not.toBeNull());
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('CalendarView se monte, y compris sans contenu', () => {
    expect(() => render(<CalendarView items={[]} onItemClick={noop} />)).not.toThrow();
  });

  it('PsychedelicsCalculator se monte', () => {
    expect(() => render(<PsychedelicsCalculator />)).not.toThrow();
  });
});

/*
 * Réglages › Services (passation 08, 10/12/2026) : une fiche par service, un état
 * calculé selon l'environnement. Un retour anticipé (la lecture) : les deux états.
 */
describe('Réglages › Services', () => {
  const cle = (id: string, pose = false) => ({ id, label: id, configured: pose, hint: pose ? '…7c2e' : null, source: pose ? 'base' : null, updatedAt: pose ? 1796342400000 : null });
  const reglage = (nom: string, valeur: string | null = null) => ({ nom, groupe: '', libelle: nom, aide: '', forme: 'texte', connexion: null, valeur, requis: true, updatedAt: null });
  const servir = (o: { nom: string; base: boolean; cles: string[]; reglages?: Record<string, string> }) => {
    const appels: { url: string; methode: string; corps?: string }[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const u = String(url);
      appels.push({ url: u, methode: init?.method ?? 'GET', corps: init?.body as string | undefined });
      const corps = u.endsWith('/environnement') ? { nom: o.nom, clientsReliee: o.base }
        : u.includes('/settings/providers') ? (init?.method === 'PUT' ? { error: 'En recette, Gestion n’accepte qu’une clé d’essai, qui commence par stest_.' } : { providers: ['openrouter', 'openrouter_gestion', 'anthropic', 'onemin', 'openai', 'github', 'cloudflare', 'stancer', 'qonto', 'qonto_staging', 'brevo'].map((id) => cle(id, o.cles.includes(id))) })
          : u.includes('/settings/reglages') ? { reglages: ['CLOUDFLARE_ACCOUNT_ID', 'ORIGINE_SITE', 'SITE_BRANCHE', 'DETOURNEMENT_EMAIL', 'DETOURNEMENT_SMS'].map((n) => reglage(n, o.reglages?.[n] ?? null)) }
            : u.endsWith('/reservation') ? { types: [], semaine: [], dates: [], reglages: { newsletter_liste_brevo: 4, conversion_valeur_centimes: 13000 } }
              : u.endsWith('/agenda') ? { clientPose: true, relie: true, compte: 'agenda@example.org', gmail: true } : {};
      return new Response(JSON.stringify(corps), { status: u.includes('/settings/providers') && init?.method === 'PUT' ? 400 : 200 });
    });
    return appels;
  };

  it('la lecture en cours : le retour anticipé, sans hook après lui', async () => {
    servir({ nom: 'production', base: false, cles: [] });
    const vue = render(<ServicesReglages service={null} onOuvrir={() => {}} />);
    expect(vue.container.textContent).toContain('Lecture des services');
    await vue.findByText('GitHub');
  });

  it('production sans base : six services repliés, seul GitHub est réclamé', async () => {
    servir({ nom: 'production', base: false, cles: ['openrouter', 'cloudflare'], reglages: { CLOUDFLARE_ACCOUNT_ID: 'abc' } });
    const vue = render(<ServicesReglages service={null} onOuvrir={() => {}} />);
    await vue.findByText('GitHub');
    expect(vue.container.textContent).toContain('Attendent la base des clients · 6 services');
    expect(vue.container.textContent).toContain('1 service à compléter');
    expect(vue.getByRole('status').textContent).toContain('GitHub › Jeton');
    expect(vue.getByRole('status').textContent).not.toContain('Stancer');
  });

  it('recette : la fiche Stancer dit le compte d’essai, une clé sprod_ est refusée', async () => {
    const appels = servir({ nom: 'recette', base: true, cles: [] });
    const vue = render(<ServicesReglages service="stancer" onOuvrir={() => {}} />);
    await vue.findByText('Clé secrète');
    expect(vue.container.textContent).toContain('Recette : le compte d’essai de Stancer');
    fireEvent.change(vue.getByLabelText('Clé secrète'), { target: { value: 'sprod_abc' } });
    fireEvent.click(vue.getByText('Enregistrer'));
    expect(await vue.findByText('En recette, Gestion n’accepte qu’une clé d’essai, qui commence par stest_.')).toBeTruthy();
    expect(appels.some((a) => a.methode === 'PUT' && a.url.includes('/settings/providers/stancer'))).toBe(true);
  });

  it('Qonto : le jeton du bac à sable en recette, absent du DOM en production', async () => {
    servir({ nom: 'production', base: true, cles: ['qonto'] });
    const prod = render(<ServicesReglages service="qonto" onOuvrir={() => {}} />);
    await prod.findByText('IBAN porté par les factures');
    expect(prod.queryByText('Jeton du bac à sable')).toBeNull();
    expect(prod.container.textContent).toContain('•••• 7c2e');
    prod.unmount();
    servir({ nom: 'recette', base: true, cles: ['qonto'] });
    const recette = render(<ServicesReglages service="qonto" onOuvrir={() => {}} />);
    await recette.findByText('Jeton du bac à sable');
    expect(recette.getByText('Clé du bac à sable')).toBeTruthy();
  });

  it('Recette : les détournements, réclamés tant qu’ils sont vides', async () => {
    servir({ nom: 'recette', base: true, cles: [] });
    const vue = render(<RecetteReglages />);
    await vue.findByText('Adresse qui reçoit tous les e-mails');
    expect(vue.getAllByText('! À saisir')).toHaveLength(2);
  });
});

describe('Réglages › Alertes, dans chaque état de l’appareil', () => {
  const CLE = 'B'.repeat(87);
  const PRET: Capacites = { serviceWorker: true, pushManager: true, notification: true, permission: 'default', ios: false, installee: false };
  const monter = async (cap: Capacites, corps: unknown = { clePublique: CLE, appareils: [] }, empreinte: string | null = null) => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(corps), { status: 200 }));
    // L'abonnement de cet appareil, tel que le navigateur le rendrait.
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), {
      serviceWorker: { getRegistration: async () => (empreinte ? { pushManager: { getSubscription: async () => ({ endpoint: empreinte }) } } : undefined) },
    }));
    const vue = render(<AlertesReglages capacites={cap} />);
    await vue.findByText('Cet appareil');
    return vue;
  };
  afterEach(() => { vi.unstubAllGlobals(); });

  it('la lecture en cours : le retour anticipé, sans hook après lui', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    expect(() => render(<AlertesReglages capacites={PRET} />)).not.toThrow();
  });

  it('les clés VAPID absentes : en attente, dit sans erreur', async () => {
    const vue = await monter(PRET, { clePublique: null, appareils: [] });
    expect(vue.container.textContent).toContain('Gestion n’a pas pu créer sa clé');
  });

  it('non pris en charge', async () => {
    const vue = await monter({ ...PRET, pushManager: false });
    expect(vue.container.textContent).toContain('ne sait pas recevoir de notification web');
  });

  it('à installer : un iPhone dans Safari', async () => {
    const vue = await monter({ ...PRET, ios: true, pushManager: false });
    expect(vue.container.textContent).toContain('ajoutez d’abord Gestion à l’écran d’accueil');
  });

  it('refusé', async () => {
    const vue = await monter({ ...PRET, permission: 'denied' });
    expect(vue.container.textContent).toContain('Les notifications ont été refusées');
  });

  it('à proposer : le bouton', async () => {
    const vue = await monter(PRET);
    await vue.findByText('Recevoir les alertes sur cet appareil');
  });

  it('abonné : l’essai, « Ne plus recevoir », et l’appareil reconnu dans la liste', async () => {
    const adresse = 'https://web.push.apple.com/abonne';
    const { empreinteAdresse } = await import('../lib/notificationsWeb');
    const id = await empreinteAdresse(adresse);
    const vue = await monter({ ...PRET, installee: true, ios: true }, { clePublique: CLE, appareils: [{ id, nom: 'iPhone', depuis: now }] }, adresse);
    await vue.findByText('Ne plus recevoir sur cet appareil');
    expect(vue.container.textContent).toContain('Envoyer une notification d’essai');
    expect(vue.container.textContent).toContain('· cet appareil');
  });
});


describe('les listes de Contenus (SPEC §13)', () => {
  const etapesDe = (items: ContentItem[]) =>
    Object.fromEntries(items.map(i => [i.id, etapeCourante({ contenu: i })]));
  const conversations = (items: ContentItem[], over: Record<string, unknown> = {}) => (
    <ConversationsView items={items} tous={items} series={[]} etapes={etapesDe(items)} derniers={{}}
      searchQuery="" onSearchChange={noop} filtre="tout" onFiltre={noop}
      onOuvrir={noop} onOuvrirPlan={noop} onNouvelleIdee={noop}
      onCreerSerie={asyncNoop} onCreerVideoDirecte={asyncNoop} {...over} />
  );

  it('Conversations se monte vide et peuplée, avec l’étape de chaque contenu', () => {
    const vide = render(conversations([]));
    expect(vide.container.textContent).toContain('Aucune conversation en cours');
    cleanup();
    const { container } = render(conversations([{ ...ITEM, coachStatus: 'in_progress' }]));
    expect(container.textContent).toContain('Le piège chinois');
    expect(container.textContent).toContain('Hors série');
    expect(container.textContent).toContain('Atelier en cours');
  });

  it('range une publication de série dans la carte de sa série, avec son rang', () => {
    const pub = { ...ITEM, id: 'p2', serieId: SERIE.id, seriePosition: 2, title: 'Deuxième publication' };
    const { container } = render(conversations([pub], { series: [SERIE], tous: [pub, { ...pub, id: 'p1', seriePosition: 1, status: ContentStatus.PUBLISHED }] }));
    expect(container.textContent).toContain(`Série · ${SERIE.titre}`);
    expect(container.textContent).toContain('2 publications · 1 publiée');
    expect(container.textContent).toContain('2/2');
    expect(container.textContent).not.toContain('Hors série');
  });

  it('filtre par geste, avec un compte par filtre', () => {
    const pret = { ...ITEM, id: 'pret', status: ContentStatus.READY, draft: '{"format":"Post Texte"}', targetFormat: 'Post Texte (Court)' as any, title: 'Un post prêt' };
    const items = [ITEM, pret];
    const choisis: string[] = [];
    const { container } = render(conversations(items, { onFiltre: (f: string) => choisis.push(f) }));
    const publier = Array.from(container.querySelectorAll('[role="radio"]')).find(b => b.textContent?.startsWith('Publier'))!;
    expect(publier.textContent).toBe('Publier1');
    fireEvent.click(publier);
    expect(choisis).toEqual(['publier']);
    cleanup();
    const filtree = render(conversations(items, { filtre: 'publier' }));
    expect(filtree.container.textContent).toContain('Un post prêt');
    expect(filtree.container.textContent).not.toContain('Le piège chinois');
  });

  it('« Nouveau » propose idée, série et vidéo directe, et crée une vidéo directe', async () => {
    const crees: string[] = [];
    const { container, getByText } = render(conversations([], { onCreerVideoDirecte: async (t: string) => { crees.push(t); } }));
    fireEvent.click(Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('Nouveau'))!);
    expect(container.textContent).toContain('Une ligne dans Idées');
    fireEvent.click(getByText('Vidéo directe'));
    fireEvent.change(container.querySelector('#nouveau-titre')!, { target: { value: 'Pourquoi consulter ?' } });
    fireEvent.submit(container.querySelector('form')!);
    await waitFor(() => expect(crees).toEqual(['Pourquoi consulter ?']));
  });

  it('Idées se monte vide et peuplée, sans verdict, et exige un format', () => {
    const vide = render(<IdeesView items={[]} searchQuery="" onSearchChange={noop} onOuvrir={noop} onAjouter={asyncNoop} onPreparer={noop} />);
    expect(vide.container.textContent).toContain('Aucune idée en réserve');
    cleanup();
    const idee = { ...ITEM, status: ContentStatus.IDEA, verdict: 'Valide' as const, analyzedAt: now };
    const { container } = render(<IdeesView items={[idee, { ...ITEM, id: 'i2', status: ContentStatus.IDEA }]} searchQuery="" onSearchChange={noop} onOuvrir={noop} onAjouter={asyncNoop} onPreparer={noop} />);
    expect(container.textContent).toContain('Préparée');
    expect(container.textContent).toContain('À préparer');
    expect(container.textContent).not.toContain('Valide');
    fireEvent.change(container.querySelector('input')!, { target: { value: 'Une idée' } });
    const ajouter = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('Ajouter'))!;
    expect(ajouter.disabled).toBe(true);
  });

  it('Publiés se monte en liste et en calendrier', () => {
    const publie = { ...ITEM, status: ContentStatus.PUBLISHED, scheduledDate: '2026-10-12' };
    const props = { items: [publie], etapes: etapesDe([publie]), onVue: noop, searchQuery: '', onSearchChange: noop, onOuvrir: noop };
    const liste = render(<PubliesView {...props} vue="liste" />);
    expect(liste.container.textContent).toContain('Publié le 12 oct.');
    cleanup();
    expect(() => render(<PubliesView {...props} vue="calendrier" />)).not.toThrow();
    cleanup();
    expect(render(<PubliesView {...props} items={[]} vue="liste" />).container.textContent).toContain('Rien de publié');
  });
});

describe('séries', () => {
  /**
   * La modale de suppression : retour anticipé, donc montée dans les DEUX
   * états. Et surtout, elle doit rendre au choix ce qu'il vaut — c'était toute
   * la raison de la remplacer.
   */
  describe('supprimer une série', () => {
    const props = {
      titre: 'Le transpersonnel, sans folklore',
      nbPublications: 3,
      onClose: noop,
      onConfirm: noop,
    };

    it('ne rend rien tant qu’elle est fermée', () => {
      const { container } = render(<ConfirmSuppressionSerie {...props} isOpen={false} />);
      expect(container.textContent).toBe('');
    });

    it('annonce le nombre de publications et offre les deux gestes', () => {
      const { container } = render(<ConfirmSuppressionSerie {...props} isOpen />);
      expect(container.textContent).toContain('3 publications');
      expect(container.textContent).toContain('Supprimer, garder les publications');
      expect(container.textContent).toContain('Tout supprimer');
    });

    /**
     * Deux rendus distincts, pas un `rerender` : pendant qu'une suppression
     * tourne, les DEUX boutons sont désactivés — c'est voulu, et ça rendrait le
     * second clic muet sur la même instance.
     */
    it('rend le mode choisi, et pas l’autre', () => {
      const choix: string[] = [];

      const garder = render(<ConfirmSuppressionSerie {...props} isOpen onConfirm={m => { choix.push(m); }} />);
      fireEvent.click(garder.getByText('Supprimer, garder les publications'));
      expect(choix).toEqual(['detacher']);
      cleanup();

      const tout = render(<ConfirmSuppressionSerie {...props} isOpen onConfirm={m => { choix.push(m); }} />);
      fireEvent.click(tout.getByText(/Tout supprimer/));
      expect(choix).toEqual(['detacher', 'supprimer']);
    });

    /** Une série vide n'a rien à cascader : le choix n'a pas lieu d'être posé. */
    it('sur une série vide, un seul geste est proposé', () => {
      const { container } = render(<ConfirmSuppressionSerie {...props} isOpen nbPublications={0} />);
      expect(container.textContent).toContain('aucune publication');
      expect(container.textContent).toContain('Supprimer la série');
      expect(container.textContent).not.toContain('Tout supprimer');
    });

    /** Le pilier préexiste à la série : sans cette phrase, « tout supprimer » fait peur à raison. */
    it('dit que le contenu pilier ne part pas avec la série', () => {
      const { container } = render(
        <ConfirmSuppressionSerie {...props} isOpen titrePilier="Article sur le stress" />
      );
      expect(container.textContent).toContain('Article sur le stress');
      expect(container.textContent).toContain('ne sera pas supprimé');
    });
  });

  const planProps = {
    contents: [] as ContentItem[],
    sourceContent: null,
    etapes: {},
    suppressionDemandee: false,
    onFermerSuppression: noop,
    onUpdate: asyncNoop,
    onDelete: asyncNoop,
    onCreateContents: asyncNoop,
    onOpenContent: noop,
    onGeneratePlan: async () => [],
  };

  it('le panneau Série : le plan, puis chaque publication avec son étape, qui s’ouvre d’un clic (SPEC §13.12)', () => {
    const pubs = [
      { ...ITEM, id: 'p1', title: 'Première', serieId: SERIE.id, seriePosition: 1, status: ContentStatus.PUBLISHED },
      { ...ITEM, id: 'p2', title: 'Deuxième', serieId: SERIE.id, seriePosition: 2, coachStatus: 'in_progress' as const },
    ];
    const etapes = Object.fromEntries(pubs.map(p => [p.id, etapeCourante({ contenu: p })]));
    const ouvertes: string[] = [];
    let plan = 0;
    const { container, getByText } = render(<PanneauSerie serie={SERIE} publications={pubs} etapes={etapes} active="p2"
      onPlan={() => { plan += 1; }} onOuvrir={(i) => ouvertes.push(i.id)} />);
    expect(container.textContent).toContain('Atelier en cours');
    expect(container.querySelector('[aria-current="page"]')?.textContent).toContain('Deuxième');
    fireEvent.click(getByText('Première'));
    fireEvent.click(getByText('Plan de la série'));
    expect(ouvertes).toEqual(['p1']);
    expect(plan).toBe(1);
    cleanup();
    const avancement = render(<AvancementSerie publications={pubs} etapes={etapes} />);
    expect(avancement.container.textContent).toContain('1 sur 2 publiée');
  });

  it('le plan n’a qu’une action principale : une publication de plus, demandée à l’Éclateur', async () => {
    const demandes: number[] = [];
    const { getByText } = render(<SeriePlanView {...(planProps as any)} serie={SERIE}
      onGeneratePlan={async (n: number) => { demandes.push(n); return []; }} />);
    fireEvent.click(getByText('Générer une publication de plus'));
    await waitFor(() => expect(demandes).toEqual([1]));
  });

  it('SeriePlanView se monte avec un plan vide', () => {
    const { container } = render(<SeriePlanView {...(planProps as any)} serie={SERIE} />);
    expect(container.textContent).toContain('Plan de publication');
    expect(container.textContent).toContain('Le plan est vide');
  });

  /** Le pilier et les contenus rattachés sont deux rendus distincts du même écran. */
  it('SeriePlanView se monte avec un contenu pilier et des contenus rattachés', () => {
    const serieWithSource: Serie = { ...SERIE, sourceContentId: ITEM.id };
    const { container } = render(
      <SeriePlanView
        {...(planProps as any)}
        serie={serieWithSource}
        sourceContent={ITEM}
        contents={[{ ...ITEM, serieId: SERIE.id, angle: 'La mécanique du piège' }]}
      />
    );
    expect(container.textContent).toContain('Contenu pilier');
    expect(container.textContent).toContain('La mécanique du piège');
  });

  /**
   * Le plan se replie quand la série a déjà des publications, et ne disparaît
   * jamais : régénérer est le seul chemin pour allonger une série existante.
   */
  describe('le plan de publication se replie', () => {
    const rattache = (id: string, titre: string): ContentItem =>
      ({ ...ITEM, id, title: titre, serieId: SERIE.id, seriePosition: 1 });

    it('reste ouvert tant que la série est vide — il n’y a rien d’autre à regarder', () => {
      const { container } = render(<SeriePlanView {...(planProps as any)} serie={SERIE} contents={[]} />);
      expect(container.textContent).toContain('Le plan est vide');
    });

    it('se replie dès qu’une publication existe', () => {
      const { container } = render(
        <SeriePlanView {...(planProps as any)} serie={SERIE} contents={[rattache('c1', 'Première')]} />
      );
      expect(container.textContent).not.toContain('Le plan est vide');
      // Le bloc reste là, et dit à quoi il sert.
      expect(container.textContent).toContain('Plan de publication');
      expect(container.textContent).toContain('allonger la série');
      // Replié, le bloc n'offre AUCUNE action : la barre n'est pas seulement
      // masquée, elle n'est pas rendue.
      expect(container.textContent).not.toContain('Générer un plan');
      // Ce qu'on vient voir est visible.
      expect(container.textContent).toContain('Première');
    });

    it('se déplie au clic, et se replie au second', () => {
      const { container, getByTitle } = render(
        <SeriePlanView {...(planProps as any)} serie={SERIE} contents={[rattache('c1', 'Première')]} />
      );
      fireEvent.click(getByTitle('Déplier le plan pour allonger la série'));
      expect(container.textContent).toContain('Le plan est vide');
      expect(container.textContent).toContain('Générer un plan');

      fireEvent.click(getByTitle('Replier le plan'));
      expect(container.textContent).not.toContain('Le plan est vide');
    });
  });

  /**
   * Une série se relit dans l'ordre où elle a été pensée — y compris quand les
   * contenus arrivent dans le désordre depuis le cache.
   */
  it('SeriePlanView rend les publications dans l’ordre de la progression', () => {
    const publication = (id: string, titre: string, rang: number | null): ContentItem =>
      ({ ...ITEM, id, title: titre, serieId: SERIE.id, seriePosition: rang });

    const { container } = render(
      <SeriePlanView
        {...(planProps as any)}
        serie={SERIE}
        contents={[
          publication('c3', 'Troisième', 3),
          publication('c1', 'Premier', 1),
          publication('c9', 'Sans rang', null),
          publication('c2', 'Deuxième', 2),
        ]}
      />
    );
    const titres = Array.from(container.querySelectorAll('li'))
      .map(li => li.textContent ?? '')
      .map(t => t.replace(/\s+/g, ' ').trim());
    expect(titres[0]).toContain('Premier');
    expect(titres[1]).toContain('Deuxième');
    expect(titres[2]).toContain('Troisième');
    expect(titres[3]).toContain('Sans rang');
  });
});

/**
 * Les témoins d'attente.
 *
 * `FiletActivite` et `BandeauActivite` ont un retour anticipé : ils sont montés
 * dans les DEUX états, au repos et pendant une tâche — c'est la règle née de la
 * page blanche du 16/08/2026 (voir l'en-tête de ce fichier).
 */
describe('témoins d’attente', () => {
  it('Barre se rend remplie ET balayante', () => {
    const { container: rempli } = render(<Barre part={0.42} libelle="Rédaction" />);
    expect(rempli.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('42');

    const { container: balaie } = render(<Barre part={null} libelle="Rédaction" />);
    // Sans échéance connue, pas de valeur annoncée : la barre ne prétend rien.
    expect(balaie.querySelector('[role="progressbar"]')?.hasAttribute('aria-valuenow')).toBe(false);
  });

  it('Patience nomme la tâche, avec et sans détail', () => {
    const { container } = render(<Patience titre="Analyse de 3 idées" detail="Enregistrement (2/3)…" part={0.7} />);
    expect(container.textContent).toContain('Analyse de 3 idées');
    expect(container.textContent).toContain('Enregistrement (2/3)…');
    cleanup();
    expect(() => render(<Patience titre="Lecture du catalogue" />)).not.toThrow();
  });

  it('EnCours dit ce qui travaille, jamais « ... »', () => {
    const { container } = render(<EnCours label="Rédaction…" />);
    expect(container.textContent).toBe('Rédaction…');
  });

  it('le bandeau reste muet au repos, et nomme l’appel dès qu’il y en a un', async () => {
    const { container, rerender } = render(<BandeauActivite />);
    expect(container.textContent).toBe('');

    Activite.enregistrerModeles(MODELS);
    const suivi = Activite.ouvrir({
      nature: 'ia', label: 'Rédaction', persona: 'Rédacteur', modele: Activite.nomDuModele('m1'),
    });
    rerender(<BandeauActivite />);
    await waitFor(() => {
      expect(container.textContent).toContain('Rédaction');
      expect(container.textContent).toContain('Rédacteur');
      // Le modèle EST l'information : « il se passe quelque chose » ne suffit pas.
      expect(container.textContent).toContain('GPT-5.2 Pro');
    });

    suivi.fermer();
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('la carte flotte, détaille la première tâche et résume les autres (17/12/2026)', async () => {
    const { container } = render(<BandeauActivite />);
    const a = Activite.ouvrir({ nature: 'ia', label: 'Rédaction', persona: 'Rédacteur' });
    const b = Activite.ouvrir({ label: 'Export' });
    await waitFor(() => expect(container.textContent).toContain('+ 1 autre : Export'));
    // Une seule carte, posée par-dessus : rien ne pousse la page.
    expect(container.querySelectorAll('[data-carte-activite]')).toHaveLength(1);
    expect(container.querySelector('[data-carte-activite]')?.parentElement?.className).toContain('fixed');
    const c = Activite.ouvrir({ label: 'Synchronisation' });
    await waitFor(() => expect(container.textContent).toContain('+ 2 autres'));
    a.fermer(); b.fermer(); c.fermer();
    await waitFor(() => expect(container.querySelector('[data-carte-activite]')).toBeNull());
  });

  it('le filet s’allume puis s’éteint, sans clignoter sur une requête éclair', async () => {
    const { container } = render(<FiletActivite />);
    expect(container.querySelector('[role="progressbar"]')).toBeNull();

    const suivi = Activite.ouvrir({ label: '' });
    // Rien pendant les 150 premières millisecondes : une requête plus courte
    // que ça ne doit pas faire sauter l'écran.
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    await waitFor(() => expect(container.querySelector('[role="progressbar"]')).not.toBeNull());

    suivi.fermer();
    await waitFor(() => expect(container.querySelector('[role="progressbar"]')).toBeNull());
  });
});

/**
 * CorpusSpace a TROIS retours anticipés — chargement, panne, corpus lu. La
 * règle §10.3 impose de le monter dans chacun : c'est précisément un `useEffect`
 * placé après un retour anticipé qui a produit la page blanche du 16/08.
 */
describe('CorpusSpace', () => {
  const ETAT: Api.EtatCorpus = {
    date: '2026-08-26',
    documents: 26,
    blocs: ['canaux', 'outils', 'repertoire', 'socle', 'strategie', 'voix'],
    profils: [
      { profil: 'noyau', titre: 'Contexte Luminose — noyau', intention: 'x',
        hash: 'aaaaaaaa', taille: 5999, documents: 2, plafond: 7500, depasse: false },
      { profil: 'complet', titre: 'Contexte Luminose', intention: 'y',
        hash: 'bbbbbbbb', taille: 27591, documents: 20, plafond: null, depasse: false },
      { profil: 'strategie', titre: 'Contexte Luminose — stratégie', intention: 'z',
        hash: 'cccccccc', taille: 14153, documents: 5, plafond: null, depasse: false },
    ],
    offres: [
      { chemin: 'socle/offres/le-seuil', titre: 'Le Seuil', statut: 'suspendu' },
      { chemin: 'socle/offres/seance-individuelle', titre: 'Séance individuelle', statut: 'actif' },
    ],
    aRevoir: [{ chemin: 'strategie/decisions/x', titre: 'Une décision', review_at: '2026-01' }],
    absencesDeliberees: [{ chemin: 'voix/direction-artistique', revu: '2026-08' }],
  };

  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('se monte pendant le chargement', () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockReturnValue(new Promise(() => {}) as any);
    vi.spyOn(Api, 'fetchPoses').mockReturnValue(new Promise(() => {}) as any);
    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    expect(container.textContent).toContain('Lecture du corpus');
  });

  it('se monte en panne, sans page blanche', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockRejectedValue(new Error('Worker injoignable'));
    vi.spyOn(Api, 'fetchPoses').mockRejectedValue(new Error('Worker injoignable'));
    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('Worker injoignable'));
  });

  it('se monte corpus lu, et marque les offres non proposables', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT);
    vi.spyOn(Api, 'fetchPoses').mockResolvedValue({ poses: {} } as any);
    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('26 documents'));
    expect(container.textContent).toContain('Le Seuil');
    expect(container.textContent).toContain('suspendu');
    // Aucune surface posée : tout ce qui n'est pas automatique attend un collage.
    expect(container.textContent).toContain('Copier');
  });

  /**
   * NORMATIF — « je ne sais pas » ne se rend jamais comme « tout va bien ».
   *
   * L'écran affichait « Aucun écart connu » dès qu'il lui manquait un point de
   * comparaison, c'est-à-dire toujours : il comparait la date du dernier commit
   * à celle du dernier run GitHub Actions, que `npm run deploy` ne produit pas.
   * Une fiche corrigée depuis la console restait invisible, et l'écran s'en
   * portait garant.
   */
  it('dit son ignorance plutôt que de rassurer — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT);
    vi.spyOn(Api, 'fetchPoses').mockResolvedValue({ poses: {} } as any);
    vi.spyOn(Api, 'fetchDeploiement').mockResolvedValue({
      configure: true, etat: null, source: null,
      ecart: { comparable: false, raison: 'Le dépôt est injoignable.', differents: [] },
    } as any);

    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('Impossible de savoir'));
    expect(container.textContent).toContain('Le dépôt est injoignable.');
    expect(container.textContent).not.toContain('correspond au dépôt');
  });

  it('nomme les fiches commitées qui ne sont pas encore servies', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT);
    vi.spyOn(Api, 'fetchPoses').mockResolvedValue({ poses: {} } as any);
    vi.spyOn(Api, 'fetchDeploiement').mockResolvedValue({
      configure: true, etat: null, source: null,
      ecart: {
        comparable: true, raison: null,
        differents: [{ chemin: 'socle/offres/le-seuil', etat: 'modifie' }],
      },
    } as any);

    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('n’est pas encore servie'));
    // Un booléen ne dirait pas laquelle rouvrir.
    expect(container.textContent).toContain('socle/offres/le-seuil');
  });

  it('une surface dont le hash correspond est dite à jour', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT);
    vi.spyOn(Api, 'fetchPoses').mockResolvedValue({
      poses: { gpt: { profil: 'noyau', hash: 'aaaaaaaa', poseeLe: 1 } },
    } as any);
    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('à jour'));
  });

  /**
   * NORMATIF — « à jour » est un état, pas une raison de retirer le geste.
   *
   * L'écran affichait « à jour » À LA PLACE du bouton : une surface posée
   * n'avait plus aucun moyen d'être reprise. Signalé le 14/09 — le collage
   * dans le Gem avait échoué alors que la pose était déjà enregistrée, et il
   * n'y avait plus de bouton pour recommencer. On redépose aussi pour
   * vérifier, ou pour un deuxième Gem.
   */
  it('une surface à jour garde son bouton — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT);
    vi.spyOn(Api, 'fetchPoses').mockResolvedValue({
      poses: { gpt: { profil: 'noyau', hash: 'aaaaaaaa', poseeLe: 1 } },
    } as any);
    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('à jour'));

    const lignes = [...container.querySelectorAll('tr')];
    const ligneGpt = lignes.find(l => l.textContent?.includes('Projet ChatGPT — instructions'));
    expect(ligneGpt, 'la ligne du projet ChatGPT est introuvable').toBeTruthy();
    expect(ligneGpt!.textContent).toContain('à jour');
    expect(ligneGpt!.querySelector('button'), 'plus aucun geste possible').toBeTruthy();
  });

  /**
   * Un espace de connaissance ne se colle pas : il s'alimente en fichiers. Le
   * profil complet fait 35 000 caractères et n'entre dans aucun champ
   * d'instructions — c'est ce qui a échoué le 14/09.
   */
  it('un dépôt en fichier propose de télécharger, pas de copier', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT);
    vi.spyOn(Api, 'fetchPoses').mockResolvedValue({ poses: {} } as any);
    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('Gem Gemini'));

    const lignes = [...container.querySelectorAll('tr')];
    const fichier = lignes.find(l => l.textContent?.includes('Gem Gemini — fichier de connaissance'));
    const instructions = lignes.find(l => l.textContent?.includes('Gem Gemini — instructions'));
    expect(fichier!.querySelector('button')!.textContent).toContain('Télécharger');
    expect(instructions!.querySelector('button')!.textContent).toContain('Copier');
  });

  it('télécharger enregistre la pose sans passer par le presse-papier', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT);
    vi.spyOn(Api, 'fetchPoses').mockResolvedValue({ poses: {} } as any);
    const contexte = vi.spyOn(Api, 'fetchContexte').mockResolvedValue({
      profil: 'complet', texte: '# Contexte Luminose', hash: 'bbbbbbbb', taille: 19, documents: [],
    } as any);
    const pose = vi.spyOn(Api, 'setPose').mockResolvedValue({
      surface: 'gem-fichier', pose: { profil: 'complet', hash: 'bbbbbbbb', poseeLe: 2 },
    } as any);

    // jsdom n'a ni URL d'objet ni navigation : on remplace les deux.
    const creerURL = vi.fn(() => 'blob:test');
    (URL as any).createObjectURL = creerURL;
    (URL as any).revokeObjectURL = vi.fn();
    const clic = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const { container } = render(<CorpusSpace section="etat" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('Gem Gemini'));

    const ligne = [...container.querySelectorAll('tr')]
      .find(l => l.textContent?.includes('Gem Gemini — fichier de connaissance'))!;
    fireEvent.click(ligne.querySelector('button')!);

    await waitFor(() => expect(pose).toHaveBeenCalledWith('gem-fichier', 'complet', 'bbbbbbbb'));
    expect(contexte).toHaveBeenCalledWith('complet');
    expect(creerURL).toHaveBeenCalled();
    // Le nom porte le hash : deux fichiers dans un dossier se ressemblent.
    const lien = clic.mock.instances[0] as HTMLAnchorElement;
    expect(lien.download).toBe('luminose-complet-bbbbbbbb.txt');
  });
});

/**
 * La carte — la documentation interne du corpus.
 *
 * CE QUE CES TESTS PROTÈGENT, ET C'EST TOUT LEUR OBJET. Cet écran a été écrit
 * le 13/09/2026, le jour même où on retirait des README du corpus cinq
 * annonces « Vide aujourd'hui » qui dataient d'un corpus vide. Une
 * documentation qui recopie des chiffres les fige, et rien ne la contredit
 * quand ils bougent.
 *
 * D'où la règle de `CarteView` : aucun effectif n'est écrit dans le composant.
 * Le test le plus important ci-dessous est celui qui le vérifie — il sert un
 * corpus inventé et exige que l'écran affiche CES chiffres-là.
 */
describe('Corpus — la carte', () => {
  const ETAT_CARTE: Api.EtatCorpus = {
    date: '2026-09-13',
    documents: 4,
    blocs: ['socle', 'voix'],
    statuts: ['actif', 'candidat', 'statut-inconnu-de-l-ecran'],
    profils: [
      { profil: 'noyau', titre: 'n', intention: 'x', hash: 'aaaaaaaa', taille: 1234, documents: 1, plafond: 7500, depasse: false },
      { profil: 'complet', titre: 'c', intention: 'y', hash: 'bbbbbbbb', taille: 5678, documents: 4, plafond: null, depasse: false },
      { profil: 'strategie', titre: 's', intention: 'z', hash: 'cccccccc', taille: 91011, documents: 0, plafond: null, depasse: false },
    ],
    offres: [],
    aRevoir: [],
    absencesDeliberees: [],
  };

  const DOCS = {
    documents: [
      { chemin: 'socle/identite', bloc: 'socle', titre: 'Identité', statut: 'actif', type: 'fact', revu: '2026-08', review_at: null, expose: 'public', taille: 10 },
      { chemin: 'socle/audiences', bloc: 'socle', titre: 'Audiences', statut: 'actif', type: 'fact', revu: '2026-08', review_at: null, expose: 'prive', taille: 10 },
      { chemin: 'socle/offres/oracle', bloc: 'socle', titre: 'Oracle', statut: 'actif', type: 'fact', revu: '2026-08', review_at: null, expose: 'public', taille: 10 },
      { chemin: 'voix/regles-de-voix', bloc: 'voix', titre: 'Regles de voix', statut: 'actif', type: 'instruction', revu: '2026-09', review_at: null, expose: 'prive', taille: 10 },
    ],
  } as any;

  const FEUILLES = {
    feuilles: [
      { action: 'DRAFT_CONTENT', chemins: ['socle'], neRecoitRien: false, taille: 42424, documents: 3 },
      { action: 'COLD_READ', chemins: null, neRecoitRien: true, taille: 0, documents: 0 },
    ],
  } as any;

  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('se monte pendant le chargement', () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockReturnValue(new Promise(() => {}) as any);
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockReturnValue(new Promise(() => {}) as any);
    vi.spyOn(Api, 'fetchFeuilles').mockReturnValue(new Promise(() => {}) as any);
    vi.spyOn(Api, 'fetchFeuilleAction').mockReturnValue(new Promise(() => {}) as any);
    const { container } = render(<CorpusSpace section="carte" bloc={null} />);
    expect(container.textContent).toContain('Lecture du corpus');
    // Les rôles IA, venus de Réglages (refonte, lot 9) : sous la Carte, le premier ouvert.
    expect(container.textContent).toContain('Les rôles IA');
    expect(container.textContent).toContain(PERSONAS_NAV[0].persona);
  });

  it('se monte en panne, sans page blanche', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockRejectedValue(new Error('Worker injoignable'));
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockRejectedValue(new Error('Worker injoignable'));
    vi.spyOn(Api, 'fetchFeuilles').mockRejectedValue(new Error('Worker injoignable'));
    const { container } = render(<CorpusSpace section="carte" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('Worker injoignable'));
  });

  /**
   * NORMATIF — la carte compte, elle ne récite pas.
   *
   * Le corpus servi ici est inventé : 4 fiches, 3 dans `socle`, 1 dans `voix`,
   * un profil `strategie` à 91 011 caractères. Si l'écran affichait les vrais
   * chiffres du jour où il a été écrit, ce test le dirait.
   */
  it('affiche les chiffres du corpus servi, jamais les siens — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT_CARTE);
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue(DOCS);
    vi.spyOn(Api, 'fetchFeuilles').mockResolvedValue(FEUILLES);

    const { container } = render(<CorpusSpace section="carte" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('4 fiches'));

    const texte = container.textContent ?? '';
    expect(texte).toContain('socle/ \u00b7 3');
    expect(texte).toContain('voix/ \u00b7 1');
    expect(texte).toContain('canaux/ \u00b7 0');
    expect(texte).toMatch(/91.011/);
    expect(texte).toMatch(/42.424/);
  });

  /**
   * Cette route est plus récente que le reste de l'API : un Worker déployé
   * avant elle ne doit pas vider la page, seulement laisser les poids en
   * attente.
   */
  it('survit à un Worker qui ne sert pas encore les feuilles', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT_CARTE);
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue(DOCS);
    vi.spyOn(Api, 'fetchFeuilles').mockRejectedValue(new Error('404'));

    const { container } = render(<CorpusSpace section="carte" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('4 fiches'));
    expect(container.textContent).toContain('Le flux \u00e9ditorial');
  });

  /**
   * Le Lecteur froid ne reçoit rien, et la carte doit le DIRE. Un tableau qui
   * laisse la case vide se lit comme un oubli — c'est exactement la confusion
   * que la décision du 26/08 cherche à empêcher.
   */
  it('dit qu\u2019un r\u00f4le ne re\u00e7oit rien par d\u00e9cision — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT_CARTE);
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue(DOCS);
    vi.spyOn(Api, 'fetchFeuilles').mockResolvedValue(FEUILLES);

    const { container } = render(<CorpusSpace section="carte" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('4 fiches'));
    expect(container.textContent).toContain('rien \u2014 d\u00e9cision');
    expect(container.textContent).toContain("et c'est voulu");
  });

  /**
   * Les rôles et leurs feuilles viennent de `@luminose/editorial`. Ajouter une
   * action au catalogue sans qu'elle apparaisse ici rendrait la carte muette
   * sur un pan du flux, sans que rien ne le signale.
   */
  /**
   * NORMATIF — le vocabulaire des statuts vient du Worker.
   *
   * La garde qui refuse un statut inconnu au commit et la documentation qui
   * l'explique doivent nommer la même liste. Si l'écran tenait sa propre
   * liste, un septième statut entrerait dans le corpus sans jamais apparaître
   * ici — et personne ne saurait ce qu'il veut dire.
   */
  it('sert la liste de statuts du Worker, et signale celui qu’il ne sait pas décrire', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT_CARTE);
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue(DOCS);
    vi.spyOn(Api, 'fetchFeuilles').mockResolvedValue(FEUILLES);

    const { container } = render(<CorpusSpace section="carte" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('4 fiches'));

    const texte = container.textContent ?? '';
    expect(texte).toContain('statut-inconnu-de-l-ecran');
    expect(texte).toContain('ajouter sa d\u00e9finition');
    // Un statut que le Worker ne sert pas n'est pas inventé par l'écran.
    expect(texte).not.toContain('volontairement-absent');
  });

  /**
   * La première version de ce schéma rangeait la relecture à froid et
   * l'ajustement en file, comme si on relisait une fois avant de passer à la
   * suite. Le Lecteur froid JUGE et ne produit aucun texte : avec l'Ajustement
   * il forme une boucle qui tourne tant que le verdict n'est pas « publiable ».
   */
  it('montre la boucle de relecture, pas une file — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT_CARTE);
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue(DOCS);
    vi.spyOn(Api, 'fetchFeuilles').mockResolvedValue(FEUILLES);

    const { container } = render(<CorpusSpace section="carte" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('4 fiches'));
    expect(container.textContent).toContain('puis on relit');
    expect(container.textContent).toContain('une branche,');
  });

  it('nomme toutes les actions du catalogue', async () => {
    vi.spyOn(Api, 'fetchEtatCorpus').mockResolvedValue(ETAT_CARTE);
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue(DOCS);
    vi.spyOn(Api, 'fetchFeuilles').mockResolvedValue(FEUILLES);

    const { container } = render(<CorpusSpace section="carte" bloc={null} />);
    await waitFor(() => expect(container.textContent).toContain('4 fiches'));
    for (const a of AI_ACTION_CATALOG) {
      expect(container.textContent, `${a.id} manque \u00e0 la carte`).toContain(a.id);
    }
  });
});

describe('Corpus — lecture des documents', () => {
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('se monte pendant le chargement de la liste', () => {
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockReturnValue(new Promise(() => {}) as any);
    const { container } = render(<DocumentsView bloc="socle" />);
    expect(container.textContent).toContain('Lecture des documents');
  });

  it('se monte en panne', async () => {
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockRejectedValue(new Error('Liste injoignable'));
    const { container } = render(<DocumentsView bloc="socle" />);
    await waitFor(() => expect(container.textContent).toContain('Liste injoignable'));
  });

  it('liste par bloc, et ouvre un document', async () => {
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue({
      documents: [{
        chemin: 'socle/offres/le-seuil', bloc: 'socle', titre: 'Le Seuil',
        statut: 'suspendu', type: 'fact', revu: '2026-08', review_at: '2027-08',
        expose: 'prive', taille: 900,
      }],
    } as any);
    vi.spyOn(Api, 'fetchDocumentCorpus').mockResolvedValue({
      chemin: 'socle/offres/le-seuil', bloc: 'socle', titre: 'Le Seuil',
      meta: { statut: 'suspendu' },
      corps: '# Le Seuil\n\nStatut **suspendu** depuis août.',
    } as any);

    const { container, getByRole } = render(<DocumentsView bloc="socle" />);
    await waitFor(() => expect(container.textContent).toContain('Le Seuil'));
    fireEvent.click(getByRole('button', { name: /Le Seuil/ }));
    await waitFor(() => expect(container.textContent).toContain('depuis août'));
  });

  /**
   * Le lien d'édition doit viser LE fichier ouvert.
   *
   * Il pointait sur l'organisation GitHub : il annonçait « modifier » et
   * déposait sur une liste de dépôts. Un lien mort ne fait échouer aucun
   * test et ne lève aucune erreur — il déçoit en silence, une fois par clic.
   * D'où ce garde-fou : le chemin du document, la racine du corpus et
   * l'extension, reconstitués tels que GitHub les attend.
   */
  /**
   * L'édition dans la console.
   *
   * Trois garanties, et la troisième est la raison d'être de tout le
   * chantier : après un commit, l'écran doit DIRE que les prompts reçoivent
   * encore l'ancienne version. Sans ça, on corrige, on croit que c'est fait,
   * et le corpus servi diverge de la source sans que rien ne l'annonce — soit
   * exactement le problème qu'on cherchait à supprimer.
   */
  const ouvrirUneFiche = async () => {
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue({
      documents: [{
        chemin: 'socle/offres/le-seuil', bloc: 'socle', titre: 'Le Seuil',
        statut: 'suspendu', type: 'fact', revu: null, review_at: null, expose: 'prive', taille: 900,
      }],
    } as any);
    vi.spyOn(Api, 'fetchDocumentCorpus').mockResolvedValue({
      chemin: 'socle/offres/le-seuil', bloc: 'socle', titre: 'Le Seuil',
      meta: { statut: 'suspendu' }, corps: '# Le Seuil\n\nCorps du bundle.',
    } as any);
    const vue = render(<DocumentsView bloc="socle" />);
    await waitFor(() => expect(vue.container.textContent).toContain('Le Seuil'));
    fireEvent.click(vue.getByRole('button', { name: /Le Seuil/ }));
    await waitFor(() => expect(vue.container.textContent).toContain('Corps du bundle'));
    return vue;
  };

  /**
   * NORMATIF — une fiche périmée le dit, en lecture, après rechargement.
   *
   * L'encart vert « commité, pas déployé » ne connaît que le commit qu'on vient
   * de faire : il ne survit pas à un F5. Le 01/09/2026, Florent a corrigé une
   * fiche depuis la console, rafraîchi, et relu l'ancienne version sans qu'aucun
   * écran ne le signale. Ce que l'on lit ici EST ce que reçoivent les prompts,
   * et c'est ça qu'il faut dire.
   */
  it('une fiche en retard sur le dépôt le dit en lecture — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchDeploiement').mockResolvedValue({
      configure: true, etat: null, source: null,
      ecart: {
        comparable: true, raison: null,
        differents: [{ chemin: 'socle/offres/le-seuil', etat: 'modifie' }],
      },
    } as any);

    const { container } = await ouvrirUneFiche();
    await waitFor(() => expect(container.textContent).toContain('version plus récente'));
    expect(container.textContent).toContain('celle que reçoivent les prompts');
    // Et le geste est là où le constat se fait.
    expect([...container.querySelectorAll('button')].some(b => b.textContent?.includes('Déployer maintenant'))).toBe(true);
  });

  /** Une fiche à jour ne porte aucun avertissement — seulement le rappel général. */
  it('une fiche à jour ne s’alarme pas', async () => {
    vi.spyOn(Api, 'fetchDeploiement').mockResolvedValue({
      configure: true, etat: null, source: null,
      ecart: { comparable: true, raison: null, differents: [] },
    } as any);

    const { container } = await ouvrirUneFiche();
    await waitFor(() => expect(container.textContent).toContain("n'entre dans les prompts qu'au déploiement"));
    expect(container.textContent).not.toContain('version plus récente');
  });

  /**
   * Comparaison impossible : on n'invente rien, dans un sens comme dans l'autre.
   * Pas d'alarme, et pas non plus d'acquittement.
   */
  it('ne s’alarme pas quand l’écart n’est pas calculable', async () => {
    vi.spyOn(Api, 'fetchDeploiement').mockResolvedValue({
      configure: true, etat: null, source: null,
      ecart: { comparable: false, raison: 'Le dépôt est injoignable.', differents: [] },
    } as any);

    const { container } = await ouvrirUneFiche();
    await waitFor(() => expect(container.textContent).toContain('Le Seuil'));
    expect(container.textContent).not.toContain('version plus récente');
  });

  it('sans jeton GitHub, la fiche se lit et le bouton Modifier ne s’affiche pas', async () => {
    vi.spyOn(Api, 'fetchDeploiement').mockResolvedValue({ configure: false, etat: null, source: null } as any);
    const { container } = await ouvrirUneFiche();
    await waitFor(() => expect(container.textContent).toContain('Modifier sur GitHub'));
    expect([...container.querySelectorAll('button')].some(b => b.textContent?.trim() === 'Modifier')).toBe(false);
  });

  it('« Modifier » charge la source du dépôt, pas la fiche du bundle — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchDeploiement').mockResolvedValue({ configure: true, etat: null, source: null } as any);
    const source = vi.spyOn(Api, 'fetchSourceCorpus').mockResolvedValue({
      chemin: 'socle/offres/le-seuil',
      contenu: '---\nstatut: suspendu\n---\n\n# Le Seuil\n\nCorps du DÉPÔT.',
      sha: 'sha-1', lien: 'https://github.com/…',
    } as any);

    const { container, findByText } = await ouvrirUneFiche();
    fireEvent.click(await findByText('Modifier'));

    const zone = await waitFor(() => {
      const t = container.querySelector('textarea') as HTMLTextAreaElement | null;
      expect(t).not.toBeNull();
      return t!;
    });
    expect(source).toHaveBeenCalledWith('socle/offres/le-seuil');
    // Le fichier ENTIER : c'est dans le frontmatter que vit `statut`.
    expect(zone.value).toContain('statut: suspendu');
    expect(zone.value).toContain('Corps du DÉPÔT');
    expect(zone.value).not.toContain('Corps du bundle');
  });

  it('après le commit, l’écran dit que ce n’est pas encore déployé — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchDeploiement').mockResolvedValue({ configure: true, etat: null, source: null } as any);
    vi.spyOn(Api, 'fetchSourceCorpus').mockResolvedValue({
      chemin: 'socle/offres/le-seuil',
      contenu: '---\nstatut: suspendu\n---\n\n# Le Seuil\n\nCorps.',
      sha: 'sha-1', lien: 'https://github.com/…',
    } as any);
    const ecrire = vi.spyOn(Api, 'enregistrerSourceCorpus').mockResolvedValue({
      sha: 'sha-2', commit: 'abcdef1234567890', deploiementRequis: true,
    } as any);

    const { container, findByText } = await ouvrirUneFiche();
    fireEvent.click(await findByText('Modifier'));
    // L'assertion DANS le waitFor : sans elle, il rend `null` du premier coup
    // au lieu de réessayer, et l'échec se lit « fournissez un élément du DOM ».
    const zone = await waitFor(() => {
      const t = container.querySelector('textarea') as HTMLTextAreaElement | null;
      expect(t).not.toBeNull();
      return t!;
    });

    // Sans modification, on ne peut pas enregistrer : rien à commiter.
    const bouton = () => [...container.querySelectorAll('button')].find(b => b.textContent?.includes('Enregistrer')) as HTMLButtonElement;
    expect(bouton().disabled).toBe(true);

    fireEvent.change(zone, { target: { value: '---\nstatut: actif\n---\n\n# Le Seuil\n\nCorps.' } });
    expect(bouton().disabled).toBe(false);
    fireEvent.click(bouton());

    await findByText(/reçoivent encore l’ancienne version|reçoivent encore l'ancienne version/);
    expect(container.textContent).toContain('abcdef1');
    expect(ecrire).toHaveBeenCalledWith('socle/offres/le-seuil', expect.stringContaining('statut: actif'), 'sha-1', '');
    expect([...container.querySelectorAll('button')].some(b => b.textContent?.includes('Déployer maintenant'))).toBe(true);
  });

  it('le lien d’édition vise le fichier ouvert, pas le dépôt — NORMATIF', async () => {
    vi.spyOn(Api, 'fetchDocumentsCorpus').mockResolvedValue({
      documents: [{
        chemin: 'canaux/google-ads', bloc: 'canaux', titre: 'Google Ads',
        statut: 'actif', type: 'fact', revu: null, review_at: null, expose: 'prive', taille: 10,
      }],
    } as any);
    vi.spyOn(Api, 'fetchDocumentCorpus').mockResolvedValue({
      chemin: 'canaux/google-ads', bloc: 'canaux', titre: 'Google Ads',
      meta: {}, corps: '# Google Ads',
    } as any);

    const { container, getByRole } = render(<DocumentsView bloc="canaux" />);
    await waitFor(() => expect(container.textContent).toContain('Google Ads'));
    fireEvent.click(getByRole('button', { name: /Google Ads/ }));

    const lien = await waitFor(() => {
      const a = container.querySelector('article a') as HTMLAnchorElement | null;
      expect(a).not.toBeNull();
      return a!;
    });
    expect(lien.href).toBe(
      'https://github.com/luminose-fr/gestion/edit/main/packages/corpus/content/canaux/google-ads.md',
    );
    // Et l'écran doit dire que la correction ne se verra qu'au déploiement :
    // sans ça, on corrige, on revient, on ne voit rien, on croit que c'est cassé.
    expect(container.textContent).toContain('déploiement');
  });
});

describe('Corpus — inbox', () => {
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('se monte vide, et dit que rien n’attend', async () => {
    vi.spyOn(Api, 'fetchInbox').mockResolvedValue({ captures: [], enAttente: 0 } as any);
    const { container } = render(<InboxView />);
    await waitFor(() => expect(container.textContent).toContain('Rien en attente'));
  });

  it('se monte en panne', async () => {
    vi.spyOn(Api, 'fetchInbox').mockRejectedValue(new Error('Inbox injoignable'));
    const { container } = render(<InboxView />);
    await waitFor(() => expect(container.textContent).toContain('Inbox injoignable'));
  });

  it('un « remplace » vide se lit « je ne sais pas », jamais « rien »', async () => {
    vi.spyOn(Api, 'fetchInbox').mockResolvedValue({
      captures: [{
        id: 'a', decide: 'On arrête Le Seuil.', remplace: null, source: 'Console',
        createdAt: 1756080000000, integratedAt: null, integration: null,
      }],
      enAttente: 1,
    } as any);
    const { container } = render(<InboxView />);
    await waitFor(() => expect(container.textContent).toContain('je ne sais pas'));
    expect(container.textContent).not.toContain('Remplace : rien');
  });
});

describe('Markdown', () => {
  it('un message garde ses retours à la ligne et ses numéros ; un document rejoint ses lignes', () => {
    const texte = 'Accroche face caméra\n« Je veux mieux contrôler mes émotions. »\n\n1. Humour.\n2. Pédagogie.';
    const message = render(<Markdown texte={texte} variante="message" />);
    expect(message.container.querySelectorAll('br')).toHaveLength(1);
    expect(message.container.textContent).toContain('1.Humour.');
    cleanup();
    const document = render(<Markdown texte={texte} />);
    expect(document.container.querySelectorAll('br')).toHaveLength(0);
    expect(document.container.textContent).toContain('·Humour.');
  });

  it('rend titres, gras, code, listes et tableaux', () => {
    const { container } = render(
      <Markdown texte={'# Titre\n\nUn **gras** et du `code`.\n\n- un\n- deux\n\n| A | B |\n| --- | --- |\n| 1 | 2 |'} />,
    );
    expect(container.querySelector('strong')?.textContent).toBe('gras');
    expect(container.querySelector('code')?.textContent).toBe('code');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('table')).not.toBeNull();
  });

  it('ne perd rien sur un texte vide', () => {
    const { container } = render(<Markdown texte="" />);
    expect(container.textContent).toBe('');
  });
});

/**
 * La navigation du Corpus passe au cadre de la refonte (lot 2) : ses sections
 * en onglets, ses blocs dans l'écran — test/cadre.test.tsx. Reste ici la coque.
 */
describe('Corpus — la coque', () => {
  afterEach(cleanup);

  it('la coque route vers la vue demandée', () => {
    vi.spyOn(Api, 'fetchInbox').mockResolvedValue({ captures: [], enAttente: 0 } as any);
    const { container } = render(<CorpusSpace section="inbox" bloc={null} />);
    expect(container.textContent).toContain('inbox');
    vi.restoreAllMocks();
  });
});

describe('Article — la publication sous le brouillon', () => {
  afterEach(cleanup);

  const article = (champs: Record<string, unknown>) => JSON.stringify({
    format: 'Article',
    titre_h1: 'Le stress : visite guidée',
    introduction: 'Vous êtes stressé.',
    sections: [{ sous_titre_h2: 'Le courant normal', contenu: 'Le stress n\u2019est pas une panne.' }],
    ...champs,
  });

  it('livre le fichier du site, les prompts et les posts', () => {
    const { container } = render(<BodyRenderer datePublication="2026-10-01" body={article({
      slug: 'stress-installation-electrique', categorie: 'stress', meta_description: 'Stress aigu ou chronique.',
      resume: ['Un.', 'Deux.'], cta: { titre: 'Alors ?', texte: 'Écrivez-moi.', chute: 'Fin.' },
      illustrations: [{ emplacement: 'banniere', prompt: 'Un tableau électrique. Format carré 1:1.' }],
      post_reseaux: { texte: 'Je suis stressé.', cta: 'L\u2019article fait le tour des pannes.', hashtags: ['#stress'] },
    })} />);
    expect(container.textContent).toContain('_posts/2026-10-01-stress-installation-electrique.html');
    expect(container.textContent).toContain('Un tableau électrique');
    expect(container.textContent).toContain('https://www.luminose.fr/blog/stress/stress-installation-electrique.html');
    expect(container.textContent).toContain('Lien en bio');
  });

  it('montre le brouillon mis en forme, pas son balisage', () => {
    const { container } = render(<BodyRenderer body={article({
      introduction: 'Le **stress** est *partout*.\n\n- une puce\n- une autre',
    })} />);
    expect(container.querySelector('strong')?.textContent).toBe('stress');
    expect(container.querySelector('em')?.textContent).toBe('partout');
    expect(container.querySelectorAll('li').length).toBeGreaterThanOrEqual(2);
    expect(container.textContent).not.toContain('**');
  });

  it('livre aussi un article de l\u2019ancienne grille, en disant ce qui manque', () => {
    const { container } = render(<BodyRenderer body={article({ cta: 'Prenez rendez-vous.' })} />);
    expect(container.textContent).toContain('Fichier du site');
    expect(container.textContent).toContain('Catégorie absente');
  });
});

/**
 * Le Reel expliqué (SPEC §12) : le storyboard est le document de tournage. Il
 * se monte sain, et il se monte À CORRIGER — c'est l'état où l'écran doit
 * parler, puisqu'un script dont le contrôle sait déjà qu'il ne tiendra pas ne
 * doit pas partir au tournage.
 */
describe('Reel expliqué — storyboard', () => {
  const reel = (modifier: (d: any) => void = () => {}) => {
    const d: any = {
      format: 'Reel expliqué',
      sequences: [
        { plan: 'camera', role: 'Accroche', voix: "Vous relisez trois fois un message avant de l'envoyer ?" },
        { plan: 'camera', role: 'Ancrage', voix: "En séance, je l'entends presque chaque semaine. Et ce n'est pas de la politesse : c'est un système d'alarme qui s'est réglé trop fort." },
        {
          plan: 'scene', role: 'Mécanique', registre: 'pedagogie',
          voix: "Le perfectionnisme fonctionne comme une alarme incendie. Elle était utile quand vous étiez enfant et qu'une erreur coûtait cher. Aujourd'hui, elle sonne pour une virgule. Et chaque fois qu'elle sonne, vous payez en fatigue.",
          titre: 'Une alarme [trop sensible]',
          elements: [
            { type: 'carte', taille: 'petite', ton: 'ombre', texte: 'Enfant : erreur = danger', apparait_sur: 'quand vous étiez enfant' },
            { type: 'carte', taille: 'petite', ton: 'ombre', texte: 'Adulte : une [virgule]', apparait_sur: 'elle sonne pour une virgule' },
            { type: 'carte', taille: 'grande', ton: 'ombre', texte: 'Le prix : la [fatigue]', visuel: { nature: 'schema', description: "Une jauge d'alarme bloquée dans le rouge." }, apparait_sur: 'vous payez en fatigue' },
          ],
        },
        {
          plan: 'scene', role: 'Bascule', registre: 'humour',
          voix: "Imaginez un détecteur de fumée qui se déclenche dès que vous allumez une bougie. Vous ne le jetez pas : vous le réglez.",
          titre: 'On ne le jette [pas]',
          elements: [
            { type: 'carte', taille: 'grande', ton: 'neutre', texte: null, visuel: { nature: 'illustration', description: 'Un détecteur de fumée paniqué au-dessus d\u2019une bougie.' }, apparait_sur: 'dès que vous allumez une bougie' },
            { type: 'pastille', ton: 'lumière', texte: 'On le [règle]', apparait_sur: 'vous le réglez' },
          ],
        },
        { plan: 'camera', role: "Appel à l'action", voix: "C'est ce travail-là qu'on fait en séance : baisser le volume, sans couper le son. Si ça vous parle, tout est sur luminose.fr, lien en bio." },
      ],
      accroche_pub: { voix: "Relire trois fois un message avant de l'envoyer : on croit que c'est de la politesse." },
      legende: { texte: 'Trois relectures pour deux lignes.', cta: 'Lien en bio → luminose.fr', hashtags: ['#perfectionnisme'] },
    };
    modifier(d);
    return JSON.stringify(d);
  };

  /** Des visuels sans dépôt : la carte se lit, rien n'est encore déposé. */
  const VISUELS = { visuel: () => undefined, deLaScene: () => ({}), desIllustrations: () => ({}), deposer: asyncNoop, retirer: asyncNoop, indisponible: false } as any;

  it('les visuels à fournir : une image décrite écran par écran se nomme par son écran (v2.32)', () => {
    const data = JSON.parse(reel());
    const { container } = render(<VisuelsAFournir reel={data} visuels={VISUELS} deposable />);
    expect(container.textContent).toMatch(/Écran 3\.\d · Schéma — Une jauge d'alarme bloquée dans le rouge\./);
    expect(Array.from(container.querySelectorAll('button')).filter(b => b.textContent?.trim() === 'Déposer').length).toBeGreaterThan(0);
    cleanup();
    // Sans rien à fournir, rien ne s'affiche : le composant a un retour anticipé.
    const vide = render(<VisuelsAFournir reel={{ format: 'Reel expliqué', sequences: [] } as any} visuels={VISUELS} deposable />);
    expect(vide.container.innerHTML).toBe('');
  });

  it('un écran à la fois (v2.26) : schémas dessinés par l\u2019outil, illustration du Reel décrite une fois', () => {
    const data: any = {
      format: 'Reel expliqué',
      illustrations: [{ id: 'digue', description: 'En haut, une digue fissurée ; en bas, un petit personnage qui court.' }],
      sequences: [
        { plan: 'camera', role: 'Accroche', voix: 'Je veux mieux contrôler mes émotions.' },
        {
          plan: 'scene', role: 'Constat', registre: 'humour',
          voix: 'Imaginez une digue. Derrière, tout ce que vous ressentez, qui monte et qui pousse.',
          elements: [
            { texte: null, ton: 'neutre', visuel: { illustration: 'digue', cadrage: 'haut' }, apparait_sur: 'Imaginez une digue' },
            { texte: 'Ça [monte]', ton: 'ombre', visuel: { schema: 'niveau', de: 30, a: 95 }, apparait_sur: 'tout ce que vous ressentez' },
            { texte: null, ton: 'ombre', visuel: { schema: 'liste', items: ['Colère', 'Larmes'], barres: true }, apparait_sur: 'qui monte et qui pousse' },
          ],
        },
        { plan: 'camera', role: 'Appel', voix: 'Tout est sur luminose.fr.' },
      ],
    };
    const deposes: any[] = [];
    const visuels = { ...VISUELS, deposer: async (...a: any[]) => { deposes.push(a); } };
    const bloc = render(<VisuelsAFournir reel={data} visuels={visuels} deposable />);
    expect(bloc.container.textContent).toContain('Illustration « digue », écran 2 — En haut, une digue fissurée');
    // Rien à produire écran par écran : l'illustration se dépose une fois, pour tout le Reel.
    expect(bloc.container.textContent).not.toContain('Écran 2.');
    cleanup();
    // Sans image, l'écran montre la commande ; les schémas, l'outil les dessine.
    const illustrations = { digue: { url: undefined, description: data.illustrations[0].description } };
    const ecran = (j: number) => {
      const { container } = render(<SceneLuminose sequence={data.sequences[1]} ecran={j} largeur={120} illustrations={illustrations as any} />);
      const texte = container.textContent ?? '';
      cleanup();
      return texte;
    };
    expect(ecran(0)).toContain('Illustration « digue » · haut');
    expect(ecran(1)).toContain('Ça monte');
    expect(ecran(2)).toContain('Colère');
    expect(ecran(2)).toContain('Larmes');
  });

  it('une illustration se génère dans le style du site, se montre, puis se garde (v2.28)', async () => {
    const appels: Array<{ url: string; corps: any }> = [];
    vi.stubGlobal('fetch', async (url: string, init?: any) => {
      appels.push({ url: String(url), corps: init?.body ? JSON.parse(init.body) : null });
      if (String(url).endsWith('/api/ai/image')) {
        return new Response(JSON.stringify({ image: 'data:image/png;base64,iVBORw0KGgo=', modelLabel: 'Nano Banana Pro', usage: { entree: 1, sortie: 1, coutUsd: 0.134 } }), { status: 200 });
      }
      // L'étalon, puis l'image proposée qu'on range : des octets, quelle que soit l'URL.
      // Pas de `new Response(blob)` : la Response de Node ne connaît pas le Blob de jsdom.
      // Sous Node 22 elle le refuse (« object.stream is not a function »), et le Blob qu'elle
      // rend, le FileReader de jsdom le refuse à son tour ; seul Node 25 s'en accommodait.
      return { ok: true, status: 200, blob: async () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }) };
    });
    const deposes: any[] = [];
    const data: any = {
      format: 'Reel expliqué',
      illustrations: [
        { id: 'digue', description: 'En haut, une digue fissurée ; en bas, un petit personnage qui court.' },
        { id: 'vanne', depuis: 'digue', description: 'La même digue ; au centre, une vanne entrouverte.' },
      ],
      sequences: [],
    };
    const visuels = { ...VISUELS, deposer: async (...a: any[]) => { deposes.push(a); } };
    // Les modèles d'image viennent du catalogue (migration 0014), enregistré par App ; la famille Illustrer donne le défaut.
    enregistrerCatalogue([
      { ...MODELS[0], id: 'image-gpt-image-2', name: 'GPT Image 2', apiCode: 'openai/gpt-image-2', provider: 'openrouter', sortie: 'image' },
      { ...MODELS[0], id: 'image-nano-banana-pro', name: 'Nano Banana Pro', apiCode: 'google/gemini-3-pro-image', provider: 'openrouter', sortie: 'image' },
    ], 'image-nano-banana-pro');
    const { container, findByText } = render(<VisuelsAFournir reel={data} visuels={visuels} deposable />);
    expect((container.querySelector('#modele-illustration') as HTMLSelectElement).value).toBe('image-nano-banana-pro');
    const boutons = () => Array.from(container.querySelectorAll('button'));
    // La suite attend la première : elle se génère à partir d'elle.
    expect(container.textContent).toContain('Après « digue », dont elle est la suite.');
    expect(boutons().filter(b => b.textContent?.trim() === 'Générer').map(b => b.disabled)).toEqual([false, true]);
    fireEvent.click(boutons().find(b => b.textContent?.trim() === 'Générer')!);
    await findByText(/Nano Banana Pro · \$0[.,]134|Nano Banana Pro · 0,134/);
    const demande = appels.find(a => a.url.endsWith('/api/ai/image'))!.corps;
    expect(demande.modelId).toBe('image-nano-banana-pro');
    expect(demande.prompt).toContain("Nouvelle image indépendante — l'image jointe sert uniquement de référence de style, de palette et de grain : En haut, une digue fissurée");
    expect(demande.references).toHaveLength(1);
    expect(demande.references[0]).toMatch(/^data:image\//);
    fireEvent.click(boutons().find(b => b.textContent?.trim() === 'Garder')!);
    await waitFor(() => expect(deposes).toHaveLength(1));
    expect(deposes[0].slice(0, 2)).toEqual([-1, 0]);
    expect(deposes[0][2]).toBeInstanceOf(File);
    vi.unstubAllGlobals();
  });

  it('le script se lit séquence par séquence, minuté au débit estimé', () => {
    const { container } = render(<LectureScript draft={reel()} format="Reel expliqué (scènes animées)" />);
    expect(container.textContent).toContain('1 · Accroche');
    expect(container.textContent).toContain('Face caméra · 0 à');
    expect(container.textContent).toContain('3 · Mécanique');
    expect(container.textContent).toContain('Seconde accroche · publicité');
  });

  it('un Script Reel se lit aussi, section par section', () => {
    const { container } = render(<LectureScript draft={JSON.stringify({
      format: 'Script Reel', sections: [{ timing: '[0-3s]', role: 'Accroche', texte: 'Bonjour.' }],
    })} format="Script Vidéo (Reel/Short)" />);
    expect(container.textContent).toContain('1 · Accroche');
    expect(container.textContent).toContain('Bonjour.');
  });

  it('monte une scène dont aucun élément n\u2019est encore apparu', () => {
    const sequence = JSON.parse(reel()).sequences[2];
    expect(() => render(<SceneLuminose sequence={sequence} largeur={216} anime={{ ecran: 0, entree: 0, ecoule: 0, duree: 3 }} />)).not.toThrow();
  });
});

/**
 * Étape V2 (SPEC §12.4) : la scène se pilote de l'extérieur, porte les visuels
 * déposés, et le storyboard d'un contenu enregistré se monte — y compris quand
 * le navigateur refuse ce dont le montage a besoin, ce qui est le cas de jsdom
 * comme d'une navigation privée : ni IndexedDB, ni WebCodecs.
 */
describe('Reel expliqué — montage', () => {
  // Les simulations d'environnement ne doivent pas déborder sur l'écran suivant.
  afterEach(() => vi.unstubAllGlobals());

  const reel = () => ({
    format: 'Reel expliqué',
    sequences: [
      { plan: 'camera', role: 'Accroche', voix: 'Vous relisez trois fois un message avant de l\u2019envoyer ?' },
      {
        plan: 'scene', role: 'Mécanique', registre: 'pedagogie',
        voix: 'Elle sonne pour une virgule, et vous payez en fatigue.',
        titre: 'Une alarme [trop sensible]',
        elements: [
          { type: 'carte', taille: 'moyenne', ton: 'ombre', texte: 'Une [virgule]', apparait_sur: 'pour une virgule' },
          { type: 'carte', taille: 'grande', ton: 'ombre', texte: 'La [fatigue]', visuel: { nature: 'schema', description: 'Une jauge bloquée dans le rouge.' }, apparait_sur: 'vous payez en fatigue' },
        ],
      },
      {
        plan: 'scene', role: 'Bascule', registre: 'humour',
        voix: 'Vous ne le jetez pas : vous le réglez.',
        titre: 'On le [règle]',
        elements: [{ type: 'pastille', ton: 'lumiere', texte: 'On le [règle]', apparait_sur: 'vous le réglez' }],
      },
      { plan: 'camera', role: 'Appel', voix: 'Tout est sur luminose.fr, lien en bio.' },
    ],
  }) as any;

  it('une scène pilotée montre l\u2019écran en cours, qui entre, et le visuel déposé à la place du gabarit', () => {
    const { container } = render(
      <SceneLuminose sequence={reel().sequences[1]} largeur={216} anime={{ ecran: 1, entree: 0, ecoule: 0, duree: 3 }} visuels={{ 1: 'blob:visuel-depose' }} />
    );
    const image = container.querySelector('img[src="blob:visuel-depose"]');
    expect(image).not.toBeNull();
    // Le gabarit pointillé disparaît quand l'image est là.
    expect(container.textContent).not.toContain('Une jauge bloquée dans le rouge.');
    // Un écran à la fois : le premier a laissé la place.
    expect(container.textContent).not.toContain('virgule');
    // L'écran qui entre part de la transparence.
    const enAttente = image!.closest('div[style*="opacity"]') as HTMLElement | null;
    expect(enAttente?.style.opacity).toBe('0');
  });

  it('la vidéo ne montre jamais la description d’un visuel absent : la carte garde son texte (28/10/2026)', () => {
    const storyboard = render(<SceneLuminose sequence={reel().sequences[1]} ecran={1} largeur={216} />);
    expect(storyboard.container.textContent).toContain('Une jauge bloquée dans le rouge.');
    cleanup();
    const video = render(<SceneLuminose sequence={reel().sequences[1]} ecran={1} largeur={216} gabarits={false} />);
    expect(video.container.textContent).not.toContain('Une jauge bloquée dans le rouge.');
    expect(video.container.textContent).toContain('fatigue');
  });

  it('la signature : le nom et le titre sur l\u2019accroche, l\u2019adresse à la fin — posés par le code (v2.27)', () => {
    const bandeau = render(<BandeauSignature largeur={216} />);
    expect(bandeau.container.textContent).toBe('Florent JaoualiThérapeute');
    cleanup();
    const carton = render(<CartonFinal largeur={216} />);
    expect(carton.container.textContent).toContain('luminose.fr');
    expect(carton.container.textContent).not.toContain('www');
  });

  it('le panneau se monte, et nomme les navigateurs qu\u2019il faut quand WebCodecs manque', () => {
    // jsdom passe pour une page sécurisée : c'est l'absence de WebCodecs qu'on voit.
    vi.stubGlobal('isSecureContext', true);
    const { container, getByTestId } = render(<PanneauMontage data={reel()} contentId="c1" montage={MONTAGE_SANS_R2} />);
    expect(getByTestId('lecteur-remotion')).toBeTruthy();
    expect(container.textContent).toContain('150 mots par minute');
    expect(container.textContent).toContain("L'export demande WebCodecs");
    expect(container.textContent).toContain('Chrome 94, Firefox 130 ou Safari 26');
    // Les scènes seules se demandent : elles ne sont plus une étape, Final Cut n'en est plus une.
    fireEvent.click(Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Exporter les scènes seules')!);
    const exports = Array.from(container.querySelectorAll('button')).filter(b => /^Exporter( la vidéo)?$/.test(b.textContent?.trim() ?? ''));
    // Deux scènes, et la vidéo entière — qui attend une prise.
    expect(exports).toHaveLength(3);
    expect(exports.every(b => b.disabled)).toBe(true);
    expect(container.textContent).toContain('Il faut une prise calée pour exporter.');
    // Le schéma de la jauge n'a pas d'image : l'export le dit avant de partir.
    expect(container.textContent).toContain('1 image manque : sans elle, l’écran garde son texte, ou reste vide s’il n’avait qu’elle.');
  });

  it('dit la vraie raison quand la page n\u2019est pas sécurisée, même dans Chrome', () => {
    vi.stubGlobal('isSecureContext', false);
    vi.stubGlobal('VideoEncoder', class {});
    const { container } = render(<PanneauMontage data={reel()} contentId="c1" montage={MONTAGE_SANS_R2} />);
    expect(container.textContent).toContain("L'export demande une page sécurisée (https)");
    expect(container.textContent).not.toContain("L'export demande WebCodecs");
  });

  it('le débit change la durée de l\u2019aperçu', () => {
    const { container, getByTestId } = render(<PanneauMontage data={reel()} contentId="c1" montage={MONTAGE_SANS_R2} />);
    const avant = Number(getByTestId('lecteur-remotion').dataset.images);
    fireEvent.change(container.querySelector('#debit-reel')!, { target: { value: '200' } });
    expect(Number(getByTestId('lecteur-remotion').dataset.images)).toBeLessThan(avant);
  });

  it('le studio se monte sans R2, en le disant, et ne propose aucun dépôt', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(MONTAGE_SANS_R2.etat), { status: 200 }));
    const { findByTestId, findByText, container } = render(<Studio contentId="c1" draft={JSON.stringify(reel())} format="Reel expliqué (scènes animées)" />);
    expect(await findByTestId('lecteur-remotion')).toBeTruthy();
    expect(await findByText("Le stockage Cloudflare (R2) n'est pas configuré sur le Worker : aucune prise ne peut être déposée.")).toBeTruthy();
    // Plus d'onglets (v2.32) : avant la prise, le studio la fait déposer, et les visuels se fournissent déjà.
    expect(container.querySelector('[role="tab"]')).toBeNull();
    expect(container.textContent).toContain('Avant le tournage');
    expect(container.textContent).toContain("les visuels ne peuvent pas être déposés");
    // Sans R2, on ne propose pas un dépôt qui serait refusé.
    expect(Array.from(container.querySelectorAll('button')).some(b => b.textContent?.includes('Déposer'))).toBe(false);
  });
});

/**
 * Étapes V3 et V4 (SPEC §12.5, §12.6) : la prise se dépose, se transcrit, se
 * cale ; les repères se corrigent à la main. Les écrans se montent dans leurs
 * états — vide, au travail, calée, s'écartant du script, en échec.
 */
describe('Reel expliqué — prise et rendu', () => {
  afterEach(() => vi.unstubAllGlobals());

  const reel = () => ({
    format: 'Reel expliqué',
    sequences: [
      { plan: 'camera', role: 'Accroche', voix: 'Vous relisez trois fois un message ?' },
      {
        plan: 'scene', role: 'Mécanique', registre: 'pedagogie', voix: 'Une alarme qui sonne pour une virgule.',
        titre: 'Une [alarme]',
        elements: [
          { type: 'carte', texte: 'Une [alarme]', apparait_sur: 'une alarme' },
          { type: 'pastille', texte: 'Une [virgule]', apparait_sur: 'une virgule' },
        ],
      },
      { plan: 'camera', role: 'Appel', voix: 'Lien en bio.' },
    ],
    accroche_pub: { voix: 'Relire trois fois un message.' },
  }) as any;
  const lire = (texte: string, pas = 0.4) => texte.split(/\s+/).map((mot, i) => ({ mot, debut: 1 + i * pas, fin: 1 + i * pas + 0.3 }));
  const priseCalee = (couverture?: number) => {
    const data = reel();
    const calage = calerSurLaPrise(voixEntiere(data), lire(voixEntiere(data)));
    return {
      prise: { id: 'p1', contentId: 'c1', role: 'principale', nom: 'prise.mov', type: 'video/quicktime', taille: 312_000_000, duree: 12.5, largeur: 1080, hauteur: 1920, r2Cle: 'prises/c1/principale-1', pretLe: 1, transcription: { mots: [], texte: '', duree: 12.5 }, transcriteLe: 1, reperes: {}, createdAt: 1, updatedAt: 1 },
      url: 'blob:prise',
      calage: couverture === undefined ? calage : { ...calage, couverture },
    } as any;
  };

  it('le panneau sans stockage le dit, et n\u2019offre ni dépôt ni export de la vidéo', () => {
    vi.stubGlobal('isSecureContext', true);
    const { container } = render(<PanneauMontage data={reel()} contentId="c1" montage={MONTAGE_SANS_R2} />);
    expect(container.textContent).toContain('Il faut une prise calée pour exporter.');
    const pub = Array.from(container.querySelectorAll('button')).find(b => b.textContent === 'Publicité');
    expect(pub?.disabled).toBe(true);
  });

  it('une prise vide dit ce qu\u2019on attend d\u2019elle', () => {
    const { container } = render(<DepotPrise titre="La prise" consigne="Déposez la prise." deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(container.textContent).toContain('Déposez la prise.');
    expect(container.textContent).toContain('Déposer la prise');
  });

  it('une prise au travail dit l\u2019étape et porte une barre', () => {
    const { container } = render(<DepotPrise titre="La prise" consigne="" prise={priseCalee()} enCours={{ etape: 'son', part: 0.4 }} deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(container.textContent).toContain('Extraction du son…');
    expect(container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('40');
  });

  it('une prise calée dit la part du script retrouvée, et n\u2019alerte que sur les écrans dont les mots n\u2019ont pas été dits (v2.30)', () => {
    const sure = render(<DepotPrise titre="La prise" consigne="" prise={priseCalee()} deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(sure.container.textContent).toContain('Calée : 100 % des mots du script retrouvés');
    expect(sure.container.textContent).toContain('prise.mov — 12,5 s, 1080 × 1920, 312 Mo');
    cleanup();
    // Un script adapté à la parole : 60 % retrouvés, rien à vérifier pour autant.
    const adaptee = render(<DepotPrise titre="La prise" consigne="" prise={priseCalee(0.6)} deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(adaptee.container.textContent).not.toContain('Vérifiez');
    expect(adaptee.container.querySelector('.text-alerte')).toBeNull();
    cleanup();
    const estimes = render(<DepotPrise titre="La prise" consigne="" prise={priseCalee(0.6)} ecransEstimes={2} deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(estimes.container.textContent).toContain('2 écrans tombent à une place estimée');
    expect(estimes.container.textContent).toContain('Vérifiez les repères avant d\u2019exporter.');
    cleanup();
    const autre = render(<DepotPrise titre="La prise" consigne="" prise={priseCalee(0.3)} deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(autre.container.textContent).toContain('est-ce bien la prise de ce script ?');
  });

  it('une prise se retranscrit avec le moteur voulu, et dit lequel l\u2019a transcrite (SPEC §12.5.6)', () => {
    const moteurs: string[] = [];
    const calee = priseCalee();
    const { container } = render(<DepotPrise titre="La prise" consigne="" prise={calee} deposable onDeposer={noop} onTranscrire={(m) => moteurs.push(m)} onRetirer={noop} />);
    expect(container.textContent).toContain('(transcrite par Whisper)');
    expect(container.textContent).toContain('Transcrire à nouveau');
    fireEvent.click(Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Nova-3')!);
    expect(moteurs).toEqual(['nova-3']);
    cleanup();
    const parNova = priseCalee();
    parNova.prise.transcription = { ...parNova.prise.transcription, moteur: 'nova-3' };
    const nova = render(<DepotPrise titre="La prise" consigne="" prise={parNova} deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(nova.container.textContent).toContain('(transcrite par Nova-3)');
  });

  it('une vidéo directe sans script dit que la transcription servira de texte, et n\u2019a ni scène ni repère (SPEC §12.7)', async () => {
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ prises: [], visuels: [], stockage: { octets: 0, plafond: 10e9, disponible: true } }), { status: 200 }));
    const { container, findByText } = render(<Studio contentId="d1" draft={JSON.stringify({ format: 'Script Reel', sections: [] })} format="Script Vidéo (Reel/Short)" />);
    await findByText(/sa transcription servira de texte/);
    expect(container.textContent).toContain('L’aperçu apparaîtra avec la prise.');
    expect(container.textContent).not.toContain('Exporter les scènes seules');
    expect(container.textContent).not.toContain('Scènes');
  });

  it('une vidéo directe avec script attend sa prise, sans scène à exporter ni débit', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ prises: [], visuels: [], stockage: { octets: 0, plafond: 10e9, disponible: true } }), { status: 200 }));
    const { container, findByText } = render(<Studio contentId="d2" format="Script Vidéo (Reel/Short)"
      draft={JSON.stringify({ format: 'Script Reel', sections: [{ role: 'Accroche', texte: 'Suis-je le bon thérapeute pour vous ?' }, { role: 'Ouverture', texte: 'Ça dépend de vous.' }] })} />);
    await findByText(/ses silences et ses phrases reprises se coupent ici/);
    expect(container.textContent).not.toContain('Exporter les scènes seules');
    expect(container.textContent).not.toContain('mots par minute');
  });

  it('les réglages d\u2019une prise pivotent l\u2019image et recalent le son d\u2019une image à la fois (SPEC §12.5.7)', () => {
    const reglages: any[] = [];
    const brut = render(<ReglagesPrise decalageSon={0} rotation={0} onRegler={(r) => reglages.push(r)} />);
    expect(brut.container.textContent).toContain('son d\u2019origine');
    expect(brut.container.textContent).toContain('droite');
    const bouton = (texte: string) => Array.from(brut.container.querySelectorAll('button')).find(b => b.textContent?.trim() === texte)!;
    fireEvent.click(bouton('Pivoter'));
    fireEvent.click(bouton('Son en retard'));
    expect(reglages).toEqual([{ rotation: 90 }, { decalageSon: 0.033 }]);
    expect(Array.from(brut.container.querySelectorAll('button')).some(b => b.textContent?.trim() === 'Rétablir')).toBe(false);
    cleanup();

    const recale = render(<ReglagesPrise decalageSon={0.2} rotation={270} onRegler={(r) => reglages.push(r)} />);
    expect(recale.container.textContent).toContain('il arrivait 200 ms après les lèvres');
    expect(recale.container.textContent).toContain('tournée de 270°');
    fireEvent.click(Array.from(recale.container.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Pivoter')!);
    fireEvent.click(Array.from(recale.container.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Rétablir')!);
    expect(reglages.slice(-2)).toEqual([{ rotation: 0 }, { decalageSon: 0 }]);
    // On compte en images : à 200 ms (six images), un clic de plus fait 233 ms, pas 233,3 ni 231.
    fireEvent.click(Array.from(recale.container.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Son en retard')!);
    expect(reglages[reglages.length - 1]).toEqual({ decalageSon: 0.233 });
    cleanup();

    // Une prise horizontale le dit (28/10/2026) ; une prise couchée qu'on a pivotée, non.
    const webcam = render(<ReglagesPrise decalageSon={0} rotation={0} largeur={1920} hauteur={1080} onRegler={noop} />);
    expect(webcam.container.textContent).toContain('Prise horizontale : en 9:16, la vidéo n\'en garde que le tiers central, agrandi 1,8 fois.');
    cleanup();
    const couchee = render(<ReglagesPrise decalageSon={0} rotation={90} largeur={3840} hauteur={2160} onRegler={noop} />);
    expect(couchee.container.textContent).not.toContain('Prise horizontale');
  });

  it('un envoi interrompu, sur ce poste ou un autre, se dit, et ne propose pas de transcrire', () => {
    const interrompue = priseCalee();
    interrompue.prise.pretLe = null;
    interrompue.calage = null;
    interrompue.url = undefined;
    const { container } = render(<DepotPrise titre="La prise" consigne="" prise={interrompue} deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(container.textContent).toContain('Envoi interrompu');
    expect(container.textContent).not.toContain('Transcrire à nouveau');
  });

  it('une prise en échec garde le message', () => {
    const { container } = render(<DepotPrise titre="La prise" consigne="" erreur="ce fichier n'a pas de son." deposable onDeposer={noop} onTranscrire={noop} onRetirer={noop} />);
    expect(container.textContent).toContain("ce fichier n'a pas de son.");
  });

  /** Les séquences du fixture, comme le studio les passe au montage par le texte. */
  const sequencesDe = (data: any) => data.sequences.map((s: any, i: number) => ({ repere: `${i + 1} · ${s.role}`, mots: compterMots(s.voix) }));

  it('le montage par le texte dit qu’une transcription vide n’a rien à monter', () => {
    const calage = calerSurLaPrise(voixEntiere(reel()), []);
    const { container } = render(<MontageTexte sequences={sequencesDe(reel())} calage={calage} coupes={[]} appliquees={[]} gardes={null} choix={{}}
      situer={() => 0} onAller={noop} onTrancher={noop} onTrancherPassage={noop} onChoisirVersion={noop} />);
    expect(container.textContent).toContain('La transcription est vide');
  });

  it('le montage par le texte recolle les élisions que Whisper détache (29/10/2026)', () => {
    const data: any = { format: 'Reel expliqué', sequences: [{ plan: 'camera', role: 'Accroche', voix: "Ce n'est pas vous, c'est le cadre." }] };
    const dits = ['Ce', 'n', "'est", 'pas', 'vous,', 'c', "'est", 'le', 'cadre.'].map((mot, i) => ({ mot, debut: 1 + i * 0.3, fin: 1.25 + i * 0.3 }));
    const calage = calerSurLaPrise(voixEntiere(data), dits);
    const { container } = render(<MontageTexte sequences={sequencesDe(data)} calage={calage} coupes={[]} appliquees={[]} gardes={null} choix={{}}
      situer={(x: number) => x} onAller={noop} onTrancher={noop} onTrancherPassage={noop} onChoisirVersion={noop} />);
    expect(container.textContent).toContain("Ce n'est pas vous, c'est le cadre.");
    expect(container.textContent).not.toContain(" 'est");
  });

  it('le montage par le texte : ce qui est coupé se replie sous un ✂, une phrase se clique, sa version se choisit (SPEC §12.5.5, v2.32)', () => {
    const data = reel();
    const texte = voixEntiere(data);
    // Deux versions de la phrase de la scène, une improvisation, un long silence.
    const dits: Array<{ mot: string; debut: number; fin: number }> = [];
    let t = 1;
    const dire = (bout: string) => bout.split(' ').forEach(mot => { dits.push({ mot, debut: t, fin: t + 0.3 }); t += 0.4; });
    dire('Vous relisez trois fois un message ?'); t += 0.3;
    dire('Une alarme qui sonne pour'); t += 1;
    dire('Une alarme qui sonne pour une virgule.'); t += 0.3;
    dire('comme je dis souvent'); t += 2;
    dire('Lien en bio.');
    const calage = calerSurLaPrise(texte, dits);
    const coupes = coupesProposees(calage);
    const appliquees = coupesAppliquees(coupes, {});
    const plan = planDeMontage(data, { calage, duree: 30 }, { coupes: appliquees });

    const gestes: any[] = [];
    const proprietes = {
      sequences: sequencesDe(data), calage, coupes, choix: {},
      situer: (x: number) => instantDansLaVideo(plan, 'principale', x),
      sequenceDansLaVideo: (x: number) => {
        const i = plan.minutage.sequences.findIndex(s => s.fin > s.debut && x < s.fin);
        return i < 0 ? null : i;
      },
      onAller: (x: number) => gestes.push(['aller', x]),
      onTrancher: (d: any[]) => gestes.push(['trancher', d[0].coupe.motif, d[0].coupee]),
      onTrancherPassage: (p: any, c: boolean) => gestes.push(['passage', p, c]),
      onChoisirVersion: (ph: number, d: number) => gestes.push(['version', ph, d]),
    };
    const { container, rerender } = render(<MontageTexte {...proprietes} appliquees={appliquees}
      gardes={plan.segments.map(x => ({ debut: x.depuis, fin: x.jusqua }))} />);
    const mot = (i: number) => container.querySelector(`[data-mot="${i}"]`)!;
    const bloc = (e: Element) => e.closest('.grid');
    const bouton = (texte: string) => Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === texte)!;
    const dernier = () => gestes[gestes.length - 1];

    // Un bloc par séquence. Le « ? » de Whisper n'est pas un mot affiché : « Une » est le 7ᵉ mot dit, le 8ᵉ de la liste.
    expect(container.textContent).toContain('2 · Mécanique');
    // La première version est coupée : elle ne se lit plus, un ✂ en marque la place, avec sa phrase.
    expect(container.querySelector('[data-mot="6"]')).toBeNull();
    const ciseau = container.querySelector('[data-coupe="6"]')!;
    expect(ciseau.getAttribute('aria-label')).toBe('5 mots coupés');
    expect(bloc(ciseau)).toBe(bloc(mot(11)));
    expect(bloc(mot(11))).not.toBe(bloc(mot(0)));
    // L'improvisation se lit avec la phrase qu'elle prolonge, là où la vidéo la montre.
    expect(bloc(mot(18))).toBe(bloc(mot(11)));
    expect(bloc(mot(22))).not.toBe(bloc(mot(11)));

    // La phrase dite deux fois porte sa pastille ; les versions se choisissent, dans l'ordre où elles ont été dites.
    fireEvent.click(bouton('dite 2 fois'));
    expect(container.textContent).toContain('Dite deux fois — choisissez la version');
    fireEvent.click(container.querySelectorAll('input[type="radio"]')[0]);
    expect(dernier()).toEqual(['version', 1, dits[7].debut]);
    // Le ✂ montre ce qui est coupé ; une version écartée s'y reprend.
    fireEvent.click(ciseau);
    expect(container.textContent).toContain('Une alarme qui sonne pour');
    fireEvent.click(bouton('Prendre cette version'));
    expect(dernier()).toEqual(['version', 1, dits[7].debut]);

    // Un clic choisit le passage et y mène l'aperçu ; « Couper » le coupe, en entier.
    fireEvent.click(mot(19));
    expect(dernier()[0]).toBe('aller');
    fireEvent.click(bouton('Couper'));
    expect(dernier()[2]).toBe(true);
    expect(dernier()[1].debut).toBeLessThanOrEqual(dits[19].debut);
    expect(dernier()[1].fin).toBeGreaterThanOrEqual(dits[22].fin);

    // Maj + clic en choisit le détail.
    fireEvent.click(mot(18));
    fireEvent.click(mot(20), { shiftKey: true });
    fireEvent.click(bouton('Couper'));
    expect(dernier()[1].fin).toBeGreaterThanOrEqual(dits[21].fin);
    expect(dernier()[1].fin).toBeLessThan(dits[22].debut);

    // Le long silence se règle depuis la phrase qui le suit.
    fireEvent.click(mot(22));
    expect(container.textContent).toContain('La pause avant est raccourcie');
    fireEvent.click(bouton('La garder entière'));
    expect(dernier()).toEqual(['trancher', 'silence', false]);

    // Un passage coupé se rétablit depuis son ✂.
    rerender(<MontageTexte {...proprietes} appliquees={[{ debut: dits[19].debut - 0.1, fin: dits[22].fin + 0.1 }]} gardes={null} />);
    expect(container.querySelector('[data-mot="19"]')).toBeNull();
    fireEvent.click(container.querySelector('[data-coupe="18"]')!);
    fireEvent.click(bouton('Rétablir'));
    expect(dernier()[2]).toBe(false);
    expect(dernier()[1].debut).toBeLessThanOrEqual(dits[19].debut);
    expect(dernier()[1].fin).toBeGreaterThanOrEqual(dits[22].fin);
  });

  it('un écran se déplace : son étiquette, puis le mot où il doit apparaître (v2.32)', () => {
    const data = reel();
    const dits = lire(voixEntiere(data));
    const calage = calerSurLaPrise(voixEntiere(data), dits);
    const instant = (mot: string) => dits.find(d => d.mot === mot)!.debut;
    const placements: Array<[number, number, number | null]> = [];
    const { container } = render(<MontageTexte sequences={sequencesDe(data)} calage={calage} coupes={[]} appliquees={[]} gardes={null} choix={{}}
      situer={(x: number) => x} onAller={noop} onTrancher={noop} onTrancherPassage={noop} onChoisirVersion={noop}
      onPlacerEcran={(i, j, s) => placements.push([i, j, s])}
      ecrans={[
        { sequence: 1, element: 0, libelle: 'Une alarme', instant: instant('Une'), sombre: true, corrige: true },
        { sequence: 1, element: 1, libelle: 'Une virgule', instant: instant('virgule.'), sombre: true, manque: true },
        { sequence: 0, element: -1, libelle: 'Trois fois', instant: instant('trois'), sombre: true, coup: true },
      ]} />);
    const motDit = (texte: string) => Array.from(container.querySelectorAll('[data-mot]')).find(e => e.textContent === texte)!;
    const etiquette = (libelle: string) => Array.from(container.querySelectorAll('button')).find(b => b.textContent === libelle);
    const avant = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

    // Chaque écran se lit devant le mot où il apparaît.
    expect(avant(motDit('une'), etiquette('Une virgule')!)).toBe(true);
    expect(avant(etiquette('Une virgule')!, motDit('virgule.'))).toBe(true);
    expect(etiquette('Une virgule')!.title).toContain('image à fournir');
    // Le coup de poing se voit, mais suit ses mots : il ne se déplace pas.
    expect(container.textContent).toContain('Trois fois');
    expect(etiquette('Trois fois')).toBeUndefined();

    fireEvent.click(etiquette('Une virgule')!);
    expect(container.textContent).toContain('Cliquez le mot où « Une virgule » doit apparaître.');
    fireEvent.click(motDit('sonne'));
    expect(placements).toEqual([[1, 1, instant('sonne')]]);
    expect(container.textContent).not.toContain('Cliquez le mot où');

    // Un écran déplacé à la main revient au calage.
    fireEvent.click(etiquette('Une alarme')!);
    fireEvent.click(Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('Revenir au calage'))!);
    expect(placements[1]).toEqual([1, 0, null]);
  });

  it('avant d’exporter : ce qui manque, ce qui reste figé, et y mène (SPEC §12.5.3, v2.32)', () => {
    const data = reel();
    // Rien à signaler, aucun visuel : rien ne s'affiche — le composant a un retour anticipé.
    const rien = render(<AvantDExporter data={data} animations visuels={null} manquent={0} figes={[]} estimes={0} onAller={noop} />);
    expect(rien.container.innerHTML).toBe('');
    cleanup();
    const vus: number[] = [];
    const { container } = render(<AvantDExporter data={data} animations visuels={null} manquent={0}
      figes={[{ debut: 3.2, fin: 12.4, sequence: 1 }]} estimes={2} onAller={(s) => vus.push(s)} />);
    expect(container.textContent).toContain('Avant d’exporter');
    expect(container.textContent).toContain('Rien ne bouge pendant 9,2 s, à 0:03 — séquence 2 · Mécanique.');
    expect(container.textContent).toContain('2 écrans à vérifier');
    fireEvent.click(container.querySelector('button[title="Voir ce moment dans l’aperçu"]')!);
    expect(vus).toEqual([3.2]);
  });

  it('les écrans se dessinent en Brume : fond d’atmosphère, liste sans pastilles, eau sur tout le cadre (v2.31)', () => {
    const liste = { plan: 'scene', role: 'Fuites', voix: 'Et elle fuit', elements: [{ texte: null, ton: 'ombre', visuel: { schema: 'liste', items: ['Colère : un [détail]', 'Larmes : une [pub]'] }, apparait_sur: 'Et elle fuit' }] } as any;
    const { container } = render(<SceneLuminose sequence={liste} largeur={108} />);
    expect(container.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
    expect(container.textContent).toContain('Colère');
    expect(container.textContent).toContain('un détail');
    expect(container.textContent).not.toContain('[');
    cleanup();
    const niveau = { ...liste, elements: [{ texte: 'L\'eau [s\'accumule]', ton: 'ombre', visuel: { schema: 'niveau', de: 35, a: 80 }, apparait_sur: 'Et elle fuit' }] };
    const eau = render(<SceneLuminose sequence={niveau} largeur={108} />);
    // Le fond, le trait du niveau de départ, la crête de l'eau : plus de jauge au centre.
    expect(eau.container.querySelectorAll('img')).toHaveLength(3);
  });

  it('le coup de poing suit les deux temps : violet nuit avant la bascule, ivoire après (v2.30)', () => {
    const fond = (clair: boolean) => {
      const { container } = render(<CoupDePoingLuminose texte="Pas un [défaut]" largeur={108} clair={clair} />);
      const couleur = (container.querySelector('[aria-label^="Coup de poing"] > div') as HTMLElement).style.backgroundColor;
      cleanup();
      return couleur;
    };
    expect(fond(false)).toBe('rgb(60, 48, 97)');
    expect(fond(true)).toBe('rgb(253, 238, 225)');
  });

  it('le coup de poing se dessine', () => {
    const { container } = render(<CoupDePoingLuminose texte="Pas un [défaut]" largeur={108} />);
    expect(container.querySelector('[aria-label="Coup de poing : Pas un défaut"]')).not.toBeNull();
  });
});

/**
 * Déplacer un contenu entre séries, et réordonner une série (SPEC §3.3, v2.36).
 * Depuis la fiche — l'Ouverture — et depuis le plan de la série.
 */
describe('déplacer et réordonner (SPEC §3.3, v2.36)', () => {
  const SERIES: SerieAuChoix[] = [
    { id: 's1', titre: 'Série A', terminee: false, publications: [{ id: 'a1', titre: 'A1' }, { id: 'i1', titre: 'Le piège chinois' }, { id: 'a3', titre: 'A3' }] },
    { id: 's2', titre: 'Série B', terminee: true, publications: [{ id: 'b1', titre: 'B1' }] },
  ];
  const DANS_A: ContentItem = { ...ITEM, serieId: 's1', seriePosition: 2, angle: 'Le piège' };
  const valeur = (el: HTMLElement) => (el as HTMLSelectElement | HTMLTextAreaElement).value;

  it('la fiche : vers une autre série, en tête, avec un nouvel angle — la phrase du geste répond', async () => {
    const deplacer = vi.fn(async () => 'Déplacé de « Série A » n° 2 vers « Série B » n° 1.');
    const { getByLabelText, getByText, findByRole } = render(
      <ChoixSerie contenu={{ id: 'i1', serieId: 's1', angle: 'Le piège', publie: false }} series={SERIES} onDeplacer={deplacer} />);
    expect(valeur(getByLabelText('Série'))).toBe('s1');
    expect(valeur(getByLabelText('Position'))).toBe('2');
    // Rien n'a changé : rien à faire.
    expect((getByText('Enregistrer l’angle').closest('button') as HTMLButtonElement).disabled).toBe(true);
    expect(getByText('Série B (terminée)')).toBeTruthy();

    fireEvent.change(getByLabelText('Série'), { target: { value: 's2' } });
    // Une autre série l'accueille en dernier.
    expect(valeur(getByLabelText('Position'))).toBe('2');
    expect(getByText('n° 2 · en dernier')).toBeTruthy();
    expect(getByText('n° 1 · avant « B1 »')).toBeTruthy();
    fireEvent.change(getByLabelText('Position'), { target: { value: '1' } });
    fireEvent.change(getByLabelText('Angle dans la série'), { target: { value: 'Le piège du sommeil' } });
    fireEvent.click(getByText('Déplacer'));

    await waitFor(() => expect(deplacer).toHaveBeenCalledWith({ serieId: 's2', position: 1, angle: 'Le piège du sommeil' }));
    expect((await findByRole('status')).textContent).toContain('Déplacé de « Série A » n° 2 vers « Série B » n° 1.');
  });

  it('la fiche : sortir de la série garde l’angle ; un refus s’affiche à côté du bouton', async () => {
    const deplacer = vi.fn(async () => { throw new Error('Erreur 409 — refusé'); });
    const { getByLabelText, getByText, queryByLabelText, findByRole } = render(
      <ChoixSerie contenu={{ id: 'i1', serieId: 's1', angle: 'Le piège', publie: false }} series={SERIES} onDeplacer={deplacer} />);
    fireEvent.change(getByLabelText('Série'), { target: { value: '' } });
    expect(queryByLabelText('Position')).toBeNull();
    fireEvent.click(getByText('Sortir de la série'));
    await waitFor(() => expect(deplacer).toHaveBeenCalledWith({ serieId: null }));
    expect((await findByRole('alert')).textContent).toBe('Erreur 409 — refusé');
  });

  it('la fiche : un contenu publié ne se déplace pas, et le dit', () => {
    const { getByLabelText, container, queryByText } = render(
      <ChoixSerie contenu={{ id: 'i1', serieId: 's1', angle: null, publie: true }} series={SERIES} onDeplacer={vi.fn()} />);
    expect((getByLabelText('Série') as HTMLSelectElement).disabled).toBe(true);
    expect(container.textContent).toContain('Publié : sa série fait partie de l’historique de publication, il ne se déplace plus.');
    expect(queryByText('Déplacer')).toBeNull();
  });

  it('l’Ouverture porte le choix de la série quand l’application le fournit — et pas autrement', async () => {
    const deplacer = vi.fn(async () => 'Sorti de la série « Série A » (n° 2).');
    const editeur = (over: Record<string, unknown> = {}) => (
      <ContentEditor item={DANS_A} aiModels={MODELS} activeModelId="m1" modelFor={() => 'm1'}
        onClose={noop} libelleRetour="Conversations" onSave={asyncNoop} onDelete={asyncNoop}
        activeStep="ouverture" onStepChange={noop} {...over} />
    );
    const sans = render(editeur());
    await sans.findByLabelText('Titre du contenu');
    expect(sans.queryByLabelText('Série')).toBeNull();
    sans.unmount();

    const { findByLabelText, getByText } = render(editeur({ series: SERIES, onDeplacer: deplacer }));
    fireEvent.change(await findByLabelText('Série'), { target: { value: '' } });
    fireEvent.click(getByText('Sortir de la série'));
    await waitFor(() => expect(deplacer).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }), { serieId: null }));
  });

  const PUBS: ContentItem[] = ['A', 'B', 'C'].map((t, i) => ({ ...ITEM, id: `p${t}`, title: t, serieId: SERIE.id, seriePosition: i + 1 }));
  const plan = (over: Record<string, unknown> = {}) => (
    <SeriePlanView serie={SERIE} contents={PUBS} sourceContent={null} etapes={{}} suppressionDemandee={false}
      onFermerSuppression={noop} onUpdate={asyncNoop} onDelete={asyncNoop} onCreateContents={asyncNoop}
      onOpenContent={noop} onGeneratePlan={async () => []} {...over} />
  );

  it('le plan : monter ou descendre envoie l’ordre complet ; en tête et en queue, la flèche s’éteint', async () => {
    const reordonner = vi.fn(async () => {});
    const { getByLabelText } = render(plan({ onReordonner: reordonner }));
    expect((getByLabelText('Monter « A »') as HTMLButtonElement).disabled).toBe(true);
    expect((getByLabelText('Descendre « C »') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(getByLabelText('Descendre « A »'));
    await waitFor(() => expect(reordonner).toHaveBeenCalledWith(['pB', 'pA', 'pC']));
    fireEvent.click(getByLabelText('Monter « C »'));
    await waitFor(() => expect(reordonner).toHaveBeenLastCalledWith(['pA', 'pC', 'pB']));
  });

  it('le plan : un refus s’affiche au-dessus de la liste ; sans réordonnancement, pas de flèches', async () => {
    const { getByLabelText, findByRole, unmount } = render(plan({ onReordonner: async () => { throw new Error('Erreur 409 — liste incomplète'); } }));
    fireEvent.click(getByLabelText('Descendre « B »'));
    expect((await findByRole('alert')).textContent).toContain('Erreur 409 — liste incomplète');
    unmount();
    const { queryByLabelText } = render(plan());
    expect(queryByLabelText('Monter « B »')).toBeNull();
  });
});

/**
 * Le visuel d'un post ou d'une slide, depuis son prompt d'image (SPEC v2.37) :
 * le prompt se copie pour ChatGPT, ou s'illustre ici tel quel — sans étalon,
 * aux proportions du format. Un brouillon d'avant le 16/11/2026, qui portait le
 * prompt sous l'ancien nom, se relit sans rien casser.
 */
describe('le prompt d’image et Illustrer (v2.37)', () => {
  const ANCIEN = 'prompt_dzine';
  const IMAGES: AIModel[] = [
    { ...MODELS[0], id: 'image-gpt-image-2', name: 'GPT Image 2', apiCode: 'openai/gpt-image-2', provider: 'openrouter', sortie: 'image', isDefault: false },
    { ...MODELS[0], id: 'image-nano-banana-pro', name: 'Nano Banana Pro', apiCode: 'google/gemini-3-pro-image', provider: 'openrouter', sortie: 'image', isDefault: false },
  ];
  const PROMPT = 'A lighthouse at dusk, its beam cutting through thick fog over a calm sea, muted violet tones.';
  const appels: Array<{ url: string; corps: any }> = [];
  const demandeImage = () => appels.find(a => a.url.endsWith('/api/ai/image'))?.corps;
  const boutonsIllustrer = (c: HTMLElement) => Array.from(c.querySelectorAll('button')).filter(b => b.textContent?.trim() === 'Illustrer');

  beforeEach(() => {
    appels.length = 0;
    vi.stubGlobal('fetch', async (url: string, init?: any) => {
      appels.push({ url: String(url), corps: init?.body ? JSON.parse(init.body) : null });
      return new Response(JSON.stringify({ image: 'data:image/png;base64,iVBORw0KGgo=', modelLabel: 'Nano Banana Pro', usage: { entree: 1, sortie: 1, coutUsd: 0.134 } }), { status: 200 });
    });
  });
  // Le catalogue est un registre du module : le laisser rempli fuirait dans les tests suivants.
  afterEach(() => { enregistrerCatalogue([], null); vi.unstubAllGlobals(); });

  it('le Post Texte : le prompt se copie, ou s’illustre tel quel, aux proportions choisies', async () => {
    enregistrerCatalogue(IMAGES, 'image-nano-banana-pro');
    const draft = JSON.stringify({ format: 'Post Texte', accroche: 'Une accroche.', corps: 'Un corps.', prompt_image: PROMPT });
    const { container, getByRole, findByText } = render(<CeQuiSeraPublie sorte="ecrit" draft={draft} slides={null} format="Post Texte (Court)" copiable />);
    expect(container.textContent).toContain('Prompt d’image');
    expect(container.textContent).toContain(PROMPT);
    expect((container.querySelector('#modele-visuel-post') as HTMLSelectElement).value).toBe('image-nano-banana-pro');
    fireEvent.click(getByRole('radio', { name: '4:5' }));
    fireEvent.click(boutonsIllustrer(container)[0]);
    await findByText(/Nano Banana Pro · 4:5/);
    expect(demandeImage()).toEqual({
      modelId: 'image-nano-banana-pro', prompt: PROMPT, references: [], proportions: '4:5', format: 'Post Texte (Court)',
    });
    expect(container.textContent).toContain('Télécharger');
    fireEvent.click(getByRole('button', { name: 'Laisser' }));
    expect(container.textContent).not.toContain('Télécharger');
  });

  it('un Post Texte d’avant se relit ; sans modèle d’image, on dit où en ajouter un', () => {
    const draft = JSON.stringify({ format: 'Post Texte', accroche: 'Une accroche.', [ANCIEN]: PROMPT });
    const { container } = render(<CeQuiSeraPublie sorte="ecrit" draft={draft} slides={null} format="Post Texte (Court)" copiable />);
    expect(container.textContent).toContain(PROMPT);
    expect(container.textContent).toContain('Aucun modèle d’image au catalogue');
    expect(boutonsIllustrer(container)).toHaveLength(0);
  });

  it('les slides : chacune s’illustre depuis son prompt, en carré, avec le modèle choisi pour toutes', async () => {
    enregistrerCatalogue(IMAGES, 'image-nano-banana-pro');
    const slides = JSON.stringify({ format: 'Carrousel', slides: [
      { numero: 1, type: 'TYPO', titre: 'Accroche', texte: 'a', prompt_image: null },
      { numero: 2, type: 'ILLUSTRÉE', titre: 'Le phare', texte: 'b', prompt_image: PROMPT },
      { numero: 3, type: 'ILLUSTRÉE', titre: 'La brume', texte: 'c', [ANCIEN]: 'An old foggy harbour at dawn, a single boat waiting, soft pastel light.' },
    ] });
    const { container, findByText } = render(
      <SlidesRenderer slidesRaw={slides} onAdjustPrompts={noop} illustrer={{ proportions: ['1:1'], format: 'Carrousel (Slide par Slide)' }} />,
    );
    // La slide d'avant se relit, et s'illustre comme les autres.
    expect(container.textContent).toContain('An old foggy harbour');
    expect(boutonsIllustrer(container)).toHaveLength(2);
    // Un seul choix de proportions : rien à choisir.
    expect(container.querySelector('[role="radiogroup"]')).toBeNull();
    fireEvent.change(container.querySelector('#modele-visuels-slides')!, { target: { value: 'image-gpt-image-2' } });
    fireEvent.click(boutonsIllustrer(container)[0]);
    await findByText(/Nano Banana Pro · 1:1/);
    expect(demandeImage()).toEqual({
      modelId: 'image-gpt-image-2', prompt: PROMPT, references: [], proportions: '1:1', format: 'Carrousel (Slide par Slide)',
    });
  });

  it('l’éditeur, à l’étape Slides, donne au carrousel ses proportions et son format', async () => {
    enregistrerCatalogue(IMAGES, 'image-nano-banana-pro');
    const item: ContentItem = {
      ...ITEM, targetFormat: 'Carrousel (Slide par Slide)' as any,
      draft: JSON.stringify({ format: 'Carrousel', slides: [{ numero: 2, type: 'ILLUSTRÉE', titre: 'Le phare', texte: 'b', intention_visuelle: 'Un phare.' }] }),
      slides: JSON.stringify({ format: 'Carrousel', slides: [{ numero: 2, type: 'ILLUSTRÉE', titre: 'Le phare', texte: 'b', prompt_image: PROMPT }] }),
    };
    const { container, findByText } = render(
      <ContentEditor item={item} aiModels={MODELS} activeModelId="m1" modelFor={() => 'm1'}
        onClose={noop} libelleRetour="Conversations" onSave={asyncNoop} onDelete={asyncNoop}
        activeStep={'slides' as any} onStepChange={noop} />,
    );
    await findByText(PROMPT);
    fireEvent.click(boutonsIllustrer(container)[0]);
    await findByText(/Nano Banana Pro · 1:1/);
    expect(demandeImage()).toMatchObject({ prompt: PROMPT, references: [], proportions: '1:1', format: 'Carrousel (Slide par Slide)' });
  });

  it('sans illustration demandée, ni bouton ni menu ; des slides illisibles se montrent brutes', () => {
    enregistrerCatalogue(IMAGES, 'image-nano-banana-pro');
    const { container } = render(<SlidesRenderer slidesRaw={JSON.stringify({ slides: [{ numero: 2, type: 'ILLUSTRÉE', titre: 't', prompt_image: PROMPT }] })} />);
    expect(container.textContent).toContain(PROMPT);
    expect(boutonsIllustrer(container)).toHaveLength(0);
    expect(container.querySelector('#modele-visuels-slides')).toBeNull();
    cleanup();
    expect(render(<SlidesRenderer slidesRaw="pas du json" />).container.textContent).toContain('pas du json');
  });
});

// ─── La console des clients (SPEC §15.4 ; navigation du 27/11/2026) ─────────

import { FichesView } from '../components/Clients/FichesView';
import { NouvelleFicheView } from '../components/Clients/NouvelleFicheView';
import { FicheView } from '../components/Clients/FicheView';
import { SeanceView, NotesDeSeance } from '../components/Clients/SeanceView';
import { PlanningView } from '../components/Clients/PlanningView';
import { PoserRendezVous } from '../components/Clients/PoserRendezVous';
import { ChoixFiche } from '../components/Clients/ChoixFiche';
import { EspaceClients, EspaceSeances } from '../components/Clients/Espaces';
import * as ClientsService from '../services/clientsService';
import { routesChargees, routesNonReliees, RECENTS_VIDES } from './helpers/clients';

const NON_RELIEE_TEXTE = 'La base des clients n’est pas reliée à cet environnement.';

describe('la console des clients — chaque écran chargé, vide, base non reliée', () => {
  beforeEach(() => { window.location.hash = ''; });

  const ECRANS: Array<[string, () => React.ReactElement, string]> = [
    ['Fiches', () => <FichesView />, 'Émilie Martin'],
    ['Nouvelle fiche', () => <NouvelleFicheView />, 'Nouvelle fiche'],
    ['Une fiche', () => <FicheView id="fiche-1" />, 'Coordonnées et identité'],
    ['Une séance', () => <SeanceView id="seance-1" />, 'Histoire du rendez-vous'],
    ['Jour', () => <PlanningView vue="jour" date="2027-01-11" />, 'Émilie Martin'],
    ['Semaine', () => <PlanningView vue="semaine" date="2027-01-11" />, 'Émilie Martin'],
    ['Mois', () => <PlanningView vue="mois" date="2027-01-01" />, 'Émilie'],
  ];

  it.each(ECRANS)('%s : chargé', async (_, ecranRendu, attendu) => {
    routesChargees();
    const { container } = render(ecranRendu());
    await waitFor(() => expect(container.textContent).toContain(attendu));
  });

  it.each(ECRANS.filter(([nom]) => nom !== 'Nouvelle fiche'))('%s : base non reliée', async (_, ecranRendu) => {
    routesNonReliees();
    const { container } = render(ecranRendu());
    await waitFor(() => expect(container.textContent).toContain(NON_RELIEE_TEXTE));
  });

  it('Fiches et Semaine : vides', async () => {
    routesChargees();
    vi.spyOn(ClientsService, 'lireRecents').mockResolvedValue(RECENTS_VIDES);
    vi.spyOn(ClientsService, 'seancesDeLaPeriode').mockResolvedValue({ seances: [] });
    const fiches = render(<FichesView />);
    await waitFor(() => expect(fiches.container.textContent).toContain('Personne pour l’instant'));
    cleanup();
    const semaine = render(<PlanningView vue="semaine" date="2027-01-11" />);
    await waitFor(() => expect(semaine.container.textContent).toContain('Aucune séance cette semaine'));
  });

  // Brief du 09/12/2026 : Safari proposait « mot de passe enregistré » dans la
  // recherche de Clients. La console saisit les données des autres ; seule la
  // connexion demande une suggestion au navigateur.
  it('aucune suggestion du navigateur : la recherche de Clients, un champ de fiche ; la connexion garde les siennes', async () => {
    routesChargees();
    const sansSuggestion = (champ: Element | null) => {
      expect(champ).not.toBeNull();
      expect(champ!.getAttribute('autocomplete')).toBe('off');
      expect(champ!.hasAttribute('data-1p-ignore')).toBe(true);
      expect(champ!.getAttribute('data-lpignore')).toBe('true');
    };
    const fiches = render(<FichesView />);
    await waitFor(() => expect(fiches.container.querySelector('#chercher-fiche')).not.toBeNull());
    sansSuggestion(fiches.container.querySelector('#chercher-fiche'));
    cleanup();
    const nouvelle = render(<NouvelleFicheView />);
    await waitFor(() => expect(nouvelle.container.querySelector('#nouvelle-ville')).not.toBeNull());
    for (const id of ['prenom', 'email', 'telephone', 'adresse', 'ville']) sansSuggestion(nouvelle.container.querySelector(`#nouvelle-${id}`));
    cleanup();
    const connexion = render(<LoginPage onLoginSuccess={() => {}} />);
    const valeurs = [...connexion.container.querySelectorAll('input')].map((c) => c.getAttribute('autocomplete'));
    expect(valeurs).toEqual(expect.arrayContaining(['username', 'current-password']));
  });

  // Lot 10 (20/12/2026) : la fiche d'une personne venue par l'Oracle.
  it('une fiche venue par l’Oracle : ses commandes en tête, « Accompagnement », l’origine en lien, deux adresses', async () => {
    routesChargees();
    const fiche = await ClientsService.lireFiche('fiche-1');
    vi.spyOn(ClientsService, 'lireFiche').mockResolvedValue({
      ...fiche, origine: 'oracle', seances: [], inscriptions: [], listeQuestionnaires: [],
      adresse: '16 rue des Jardiniers', codePostal: '75012', ville: 'Paris',
      commandesOracle: [{ id: 'o1', statut: 'expediee', quantite: 1, ville: 'Lyon', montantCentimes: 3500, creeeLe: '2026-12-11T10:00:00+01:00',
        livraison: { adresse: '4 rue Mercière', complement: null, codePostal: '69002', ville: 'Lyon', pays: 'FR' } }],
    });
    const { container } = render(<FicheView id="fiche-1" />);
    await waitFor(() => expect(container.textContent).toContain('Commandes de l’Oracle'));
    expect(container.textContent).toMatch(/1 commande · 35\s€/);
    expect(container.textContent).toContain('Pas encore de séance, de stage ni de questionnaire de santé.');
    expect(container.textContent).not.toContain('Aucune séance.');
    expect(container.textContent).toContain('16 rue des Jardiniers, 75012 Paris');
    expect(container.textContent).toContain('Livraison4 rue Mercière');
    expect(container.textContent).toContain('reprise de la commande');
    const origine = [...container.querySelectorAll('a')].find((a) => a.textContent === 'L’Oracle · commande du 11 décembre');
    expect(origine?.getAttribute('href')).toBe('#oracle/o1');
    // Un achat n'est pas un accompagnement : rien ne demande de compléter la fiche.
    expect(container.textContent).not.toContain('Fiche à compléter');
  });

  it('un refus de la route s’affiche tel qu’elle l’écrit', async () => {
    routesChargees();
    vi.spyOn(ClientsService, 'lireFiche').mockRejectedValue(new ClientsService.ErreurClients('Cette fiche n’existe pas.', 404));
    const { container } = render(<FicheView id="absente" />);
    await waitFor(() => expect(container.textContent).toContain('Cette fiche n’existe pas.'));
  });

  it('les composants à retour anticipé, dans leurs deux états', async () => {
    routesChargees();
    // ChoixFiche : une fiche choisie, puis aucune.
    const choisie = render(<ChoixFiche id="t" label="Personne" valeur={{ id: 'fiche-1', prenom: 'Émilie', nom: 'Martin' }} onChange={() => {}} />);
    expect(choisie.container.textContent).toContain('Émilie Martin');
    cleanup();
    const vide = render(<ChoixFiche id="t" label="Personne" valeur={null} onChange={() => {}} />);
    expect(vide.container.querySelector('input')).not.toBeNull();
    cleanup();
    // NotesDeSeance et SeanceView : en lecture, puis lues.
    const notes = render(<NotesDeSeance id="seance-1" />);
    expect(notes.container.textContent).toContain('Lecture des notes');
    await waitFor(() => expect(notes.container.textContent).toContain('Réponse SMS'));
    cleanup();
    const fenetre = render(<PoserRendezVous fiche={{ id: 'fiche-1', prenom: 'Émilie', nom: 'Martin' }} onFermer={() => {}} onPose={() => {}} />);
    await waitFor(() => expect(fenetre.container.textContent).toContain('Il s’écrit dans l’agenda Google'));
  });

  it('les espaces lisent leur adresse', async () => {
    routesChargees();
    window.location.hash = '#clients/fiche-1';
    const fiche = render(<EspaceClients />);
    await waitFor(() => expect(fiche.container.textContent).toContain('Coordonnées et identité'));
    cleanup();
    window.location.hash = '#seances/seance-1';
    const seance = render(<EspaceSeances />);
    await waitFor(() => expect(seance.container.textContent).toContain('Histoire du rendez-vous'));
  });
});

// ─── Tranche C2b : évènements, professionnels, réglages de la réservation ──

import { EspaceEvenements, EvenementView, ListeEvenements, NouvelEvenement } from '../components/Clients/EvenementsView';
import { ProfessionnelsView } from '../components/Clients/ProfessionnelsView';
import { FenetreProfessionnel } from '../components/Clients/FenetreProfessionnel';
import { ReservationReglages } from '../components/Settings/ReservationReglages';
import { EVENEMENT, PROFESSIONNEL, routesChargeesC2b } from './helpers/clients';

// ─── Réglages › Flux (15/12/2026) : chargé, et base non reliée ──────────────
// L'écran a un retour anticipé (la lecture) : il se monte dans les deux états (CLAUDE.md).

import { FluxReglages } from '../components/Settings/FluxReglages';
import { MISE_EN_PAGE_DEFAUT } from '@luminose/pratique';

describe('Réglages › Flux', () => {
  beforeEach(() => { window.location.hash = '#reglages/flux'; });

  it('chargé : les quatre onglets, la frise, le panneau', async () => {
    routesChargeesC2b();
    vi.spyOn(ClientsService, 'lireMessages').mockResolvedValue({ messages: [], champs: {}, textes: [], etats: [], types: [], formats: [], reglages: {},
      miseEnPage: { valeurs: MISE_EN_PAGE_DEFAUT, version: 1, modifieLe: 1 } });
    vi.spyOn(ClientsService, 'lireFlux').mockResolvedValue({ envoisOuverts: false, canaux: { email: 'google_non_relie', sms: null }, iban: false,
      limites: { email: false, sms: false }, textesAbsents: [], enAttente: { email: 0, sms: 0 }, signalements: [] });
    const { container } = render(<FluxReglages />);
    await waitFor(() => expect(container.textContent).toContain('Une personne réserve sur le site'));
    expect(container.textContent).toContain('Ce qui vaut pour tout');
    expect(container.textContent).toContain('Les messages aux clients sont retenus');
    expect(container.textContent).toContain('Lire les modules');
  });

  it('base non reliée', async () => {
    routesNonReliees();
    for (const nom of ['lireMessages', 'lireFlux'] as const) {
      vi.spyOn(ClientsService, nom).mockRejectedValue(new ClientsService.ErreurClients("La base des clients n'est pas reliée à cet environnement.", 409));
    }
    const { container } = render(<FluxReglages />);
    await waitFor(() => expect(container.textContent).toContain(NON_RELIEE_TEXTE));
  });
});

describe('la console des clients — tranche C2b', () => {
  beforeEach(() => { window.location.hash = ''; });

  const ECRANS: Array<[string, () => React.ReactElement, string]> = [
    ['Évènements', () => <ListeEvenements />, 'Journée d’essai'],
    ['Un évènement', () => <EvenementView id="ev-1" />, 'Inscrits'],
    ['Professionnels', () => <ProfessionnelsView />, 'Cabinet d’essai'],
    ['Réglages → Types', () => <ReservationReglages partie="types" />, 'Modifier'],
    ['Réglages → Horaires', () => <ReservationReglages partie="horaires" />, 'La semaine type'],
    ['Réglages → Limites', () => <ReservationReglages partie="gardefous" />, 'Acceptés par 24 heures'],
  ];

  it.each(ECRANS)('%s : chargé', async (_, ecranRendu, attendu) => {
    routesChargeesC2b();
    const { container } = render(ecranRendu());
    await waitFor(() => expect(container.textContent).toContain(attendu));
  });

  it.each(ECRANS)('%s : base non reliée', async (_, ecranRendu) => {
    routesNonReliees();
    for (const nom of ['lireEvenement', 'listeEvenements', 'listeProfessionnels', 'lireReservation'] as const) {
      vi.spyOn(ClientsService, nom).mockRejectedValue(new ClientsService.ErreurClients("La base des clients n'est pas reliée à cet environnement.", 409));
    }
    const { container } = render(ecranRendu());
    await waitFor(() => expect(container.textContent).toContain(NON_RELIEE_TEXTE));
  });

  it('vides', async () => {
    routesChargeesC2b();
    vi.spyOn(ClientsService, 'listeEvenements').mockResolvedValue({ evenements: [] });
    vi.spyOn(ClientsService, 'listeProfessionnels').mockResolvedValue({ professionnels: [] });
    const ev = render(<ListeEvenements />);
    await waitFor(() => expect(ev.container.textContent).toContain('Aucun stage'));
    cleanup();
    const pros = render(<ProfessionnelsView />);
    await waitFor(() => expect(pros.container.textContent).toContain('Aucun professionnel'));
  });

  it('nouvel évènement, fenêtre d’un professionnel, et l’adresse de l’espace', async () => {
    routesChargeesC2b();
    expect(render(<NouvelEvenement />).container.textContent).toContain('Créer le stage');
    cleanup();
    expect(render(<FenetreProfessionnel pro={PROFESSIONNEL} tous={[PROFESSIONNEL]} onFermer={() => {}} onEnregistre={() => {}} />).container.textContent).toContain('Courriers envoyés');
    cleanup();
    expect(render(<FenetreProfessionnel onFermer={() => {}} onEnregistre={() => {}} />).container.textContent).toContain('Nouveau professionnel');
    cleanup();
    window.location.hash = `#evenements/${EVENEMENT.id}`;
    const espace = render(<EspaceEvenements />);
    await waitFor(() => expect(espace.container.textContent).toContain('Inscrits'));
  });
});

/**
 * Lot 07 : l'onglet Messages d'un stage a un retour anticipé (la lecture) :
 * monté pendant le chargement, puis chargé, fenêtre « Écrire aux inscrits »
 * ouverte — ses hooks précèdent le retour.
 */
import { MessagesDuStage } from '../components/Clients/MessagesDuStage';

describe('Un stage › Messages (lot 07)', () => {
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('en chargement, puis chargé : ce qui part seul, le journal, le brouillon des infos pratiques', async () => {
    vi.spyOn(ClientsService, 'lireMessagesEvenement').mockReturnValue(new Promise(() => {}) as any);
    expect(() => render(<MessagesDuStage evenementId="ev1" libelleType="Breathwork holotropique" inscrits={2} ecrire={false} onFermerEcrire={() => {}} />)).not.toThrow();
    cleanup();
    vi.spyOn(ClientsService, 'lireMessagesEvenement').mockResolvedValue({
      automatiques: [{ cle: 'inscription_confirmation', source: 'evenement', envois: 3 }, { cle: 'inscription_annulation', source: 'commun', envois: 0 }],
      envois: [{ id: 'o1', cle: 'inscription_confirmation', etat: 'echec', motif: 'sans_destinataire', quand: 1, personne: { inscriptionId: 'i1', clientId: 'c1', prenom: 'Paul', nom: 'Mercier' } }],
      infos: { objet: 'Infos pratiques', corps: 'Bonjour {{prenom}}', depuisUnAutre: true, version: 0 },
    });
    const envoyer = vi.spyOn(ClientsService, 'ecrireAuxInscrits').mockResolvedValue({ version: 1, inscrits: 2 });
    const { container, getByText } = render(<MessagesDuStage evenementId="ev1" libelleType="Breathwork holotropique" inscrits={2} ecrire onFermerEcrire={() => {}} />);
    await waitFor(() => expect(container.textContent).toContain('Texte adapté à ce stage'));
    expect(container.textContent).toContain('3 envoyés');
    expect(container.textContent).toContain('Pas d’adresse');
    expect(document.body.textContent).toContain('Repris du dernier envoi');
    fireEvent.click(getByText('Envoyer à 2 inscrits'));
    await waitFor(() => expect(envoyer).toHaveBeenCalledWith('ev1', 'Infos pratiques', 'Bonjour {{prenom}}', 0));
  });
});

/* L'Oracle (lot 10, 20/12/2026) : la liste, la page d'une commande dans ses deux états, la fiche. */
describe('L’Oracle', () => {
  beforeEach(() => { window.location.hash = '#oracle'; });
  afterEach(() => { vi.unstubAllGlobals(); window.location.hash = ''; });
  const LISTE = {
    page: 'pret', onglet: 'a_expedier', tri: 'date', sens: 'desc',
    comptes: { aExpedier: 1, expediees: 49, toutes: 58 },
    chiffres: { exemplairesDuMois: 6, montantDuMoisCentimes: 21000, commandesPayees: 58 },
    total: 58, suite: true,
    commandes: [{ id: 'o1', statut: 'payee', prenom: 'Camille', nom: 'Exemple', ville: 'Bordeaux', quantite: 1, montantCentimes: 3500,
      test: true, creeeLe: Date.UTC(2027, 0, 4), clientId: 'f1', ficheCreee: true }],
  };
  const COMMANDE = {
    id: 'o1', statut: 'payee', test: true, prenom: 'Camille', nom: 'Exemple', email: 'camille@example.org', telephone: null,
    quantite: 1, prixCentimes: 3500, portCentimes: 800, montantCentimes: 3500,
    livraison: ['Camille Exemple', '1 rue des Lilas', '33000 Bordeaux'], facturation: ['Atelier Exemple', '8 avenue des Tilleuls', '75011 Paris'],
    creeeLe: Date.UTC(2027, 0, 4, 17, 2), payeeLe: Date.UTC(2027, 0, 4, 17, 3), expedieeLe: null, annuleeLe: null,
    numeroSuivi: null, stancerPaiementId: 'paym_abcdef8f2a', confirmationEnvoyee: true,
    facture: { id: 'qi', numero: 'F-1', creeeLe: Date.UTC(2027, 0, 4, 17, 4), qonto: { etat: 'brouillon', url: null } },
    fiche: { id: 'f1', prenom: 'Camille', nom: 'Exemple', civilite: 'Mme', email: 'camille@example.org', telephone: null,
      creeeLe: Date.UTC(2027, 0, 4, 17, 3), creeeParLaCommande: true, seances: 0 },
    journal: [],
  };
  const repondre = (corps: unknown) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify(corps), { status: 200 }));

  it('la lecture en cours', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    expect(() => render(<OracleView />)).not.toThrow();
  });

  it('la liste : onglets comptés, chiffres du mois, « nouvelle fiche », la suite', async () => {
    repondre(LISTE);
    const vue = render(<OracleView />);
    await vue.findByText('Camille Exemple');
    expect(vue.container.textContent).toContain('· nouvelle fiche');
    expect(vue.container.textContent).toContain('6 exemplaires');
    expect(vue.container.textContent).toContain('depuis le lancement : 58 commandes');
    expect(vue.getByRole('tab', { name: /Expédiées/ }).textContent).toContain('49');
    expect(vue.getByText('Afficher les 50 suivantes')).toBeTruthy();
    expect(vue.container.textContent).toContain('Essai');
  });

  it('sans page de commande : en attente, dit sans erreur', async () => {
    repondre({ ...LISTE, page: 'sans_page', comptes: { aExpedier: 0, expediees: 0, toutes: 0 }, total: 0, suite: false, commandes: [] });
    const vue = render(<OracleView />);
    await vue.findByText('La commande sur le site est en attente.');
    expect(vue.container.textContent).toContain('Aucune commande pour l’instant.');
  });

  it('une commande à expédier : les deux adresses, le suivi, « Marquer expédiée »', async () => {
    window.location.hash = '#oracle/o1';
    repondre(COMMANDE);
    const vue = render(<OracleView />);
    await vue.findByText('Marquer expédiée');
    expect(vue.container.textContent).toContain('Commande du 4 janvier');
    expect(vue.container.textContent).toContain('8 avenue des Tilleuls');
    expect(vue.container.textContent).toContain('Fiche cliente créée');
    expect(vue.container.textContent).toContain('Fiche créée par cette commande. Aucune séance.');
    expect(vue.container.textContent).toContain('Brouillon');
    expect(vue.container.textContent).toContain('Payée par carte');
    expect(vue.queryByText('Remettre « à expédier »')).toBeNull();
  });

  it('une commande expédiée : « Remettre à expédier », le bandeau, la facturation identique', async () => {
    window.location.hash = '#oracle/o1';
    repondre({ ...COMMANDE, statut: 'expediee', expedieeLe: COMMANDE.payeeLe + 3_600_000, facturation: null, numeroSuivi: '6A1',
      journal: [{ geste: 'expediee', numeroSuivi: '6A1', le: COMMANDE.payeeLe + 3_600_000 }] });
    const vue = render(<OracleView />);
    await vue.findByText('Remettre « à expédier »');
    expect(vue.container.textContent).toContain('Rien n’a été envoyé à la personne.');
    expect(vue.container.textContent).toContain('Identique à la livraison.');
    expect(vue.queryByText('Marquer expédiée')).toBeNull();
  });

  it('« Prix et livraison » : la fenêtre, fermée puis ouverte, avec le prix du livre seul', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(String(url).includes('/oracle/liste') ? LISTE
      : { reglages: { oracle_prix_centimes: 3500, oracle_port_centimes: 800 } }), { status: 200 }));
    const vue = render(<OracleView />);
    await vue.findByText('Camille Exemple');
    fireEvent.click(vue.getByText('Prix et livraison'));
    await waitFor(() => expect(document.body.textContent).toMatch(/Le livre seul : 27\s€\./));
  });
});
