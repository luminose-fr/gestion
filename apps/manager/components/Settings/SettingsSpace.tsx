/**
 * L'espace Réglages.
 *
 * C'était un tiroir de 400 px empilant quatre onglets ; c'est devenu un espace
 * comme Contenus — les sections dans le panneau de gauche (rendu par la barre
 * latérale), leur contenu ici. Le gain n'est pas cosmétique : les neuf actions
 * du flux tenaient derrière un accordéon, le catalogue s'étirait en une
 * colonne, et la moitié des réglages ne se voyait qu'en faisant défiler.
 */
import React, { useEffect, useState } from 'react';
import {
    Cpu, Plus, Trash2, Save, ChevronLeft, User, CheckCircle2,
    FlaskConical, AlertCircle, Download, KeyRound, Compass, Search, RefreshCw, Sparkles,
} from 'lucide-react';
import { AIModel, MesureSynthese, QuotasReponse, QuotaPoste, SoldeOpenRouter } from '../../types';
import { ChoixTheme } from '../charte/ChoixTheme';
import { CLASSES_TITRE_ZONE } from '../charte/index';
import { BaseClients } from './BaseClients';
import { RoleIA } from './RoleIA';
import { ReservationReglages } from './ReservationReglages';
import { SecuriteReglages } from './SecuriteReglages';
import { MessagesReglages } from './MessagesReglages';
import { AgendaReglages } from './AgendaReglages';
import { AlertesReglages } from './AlertesReglages';
import { AdressesReglages } from './AdressesReglages';
import { Avis } from '../Clients/commun';
import { LigneClientGoogle } from './ClientGoogle';
import * as Api from '../../services/apiService';
import * as AiService from '../../services/aiService';
import { ConfirmModal } from '../CommonModals';
import { EnCours, Patience } from '../Feedback';
import {
    AI_ACTION_CATALOG, ATTENDU_FAMILLES, FAMILLES_MODELE, sortieDeFamille,
    profilerModele, normaliserNomModele,
} from '@luminose/editorial';
import { SettingsSection, grouperParAdaptateur, SETTINGS_SECTIONS, settingsSectionLabel, settingsSectionSousTitre } from './sections';

/** Les sections qui se lisent comme un formulaire : la pratique et la console. */
// Messages a ses tableaux par type et l'éditeur à côté de son aperçu (lot 07) : le gabarit « liste ».
const ETROITES: SettingsSection[] = SETTINGS_SECTIONS.filter((s) => s.groupe !== 'Rédaction IA' && s.id !== 'messages').map((s) => s.id);
import { propositionsAVoir } from '../../services/catalogueModeles';
import { Bouton, Carte, CLASSES_CHAMP, ControleSegmente, ecran, Etiquette, CLASSES_SURTITRE } from '../ui';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';

/** Les clés de services sans lesquelles une fonction de la console attend (les modèles d'IA : une suffit, aucune n'est exigée). */
const CLES_ATTENDUES = ['qonto', 'stancer', 'brevo', 'github', 'google_ads_client_id', 'google_ads_client_secret',
    'google_ads_refresh_token', 'google_ads_developer_token', 'cloudflare'];

interface SettingsSpaceProps {
    section: SettingsSection;
    /** Le rôle ouvert sous Personas — il vient de la route, comme le bloc du Corpus. */
    persona: string | null;
    aiModels: AIModel[];
    onModelsChange: (models: AIModel[]) => void;
    /** Modèle IA actif global — un identifiant du catalogue, jamais un code d'API. */
    activeModelId: string;
    onActiveModelChange: (modelId: string) => void;
    actionModels: Record<string, string>;
    onActionModelsChange: (map: Record<string, string>) => void;
    /** Le modèle de chaque famille (03/11/2026) : Juger, Recopier, Synthétiser, Porter la voix, Illustrer. */
    familleModels: Record<string, string>;
    onFamilleModelsChange: (map: Record<string, string>) => void;
    /** Adaptateurs et état de leur clé, chargés par l'application. */
    providers: Api.ProviderKeyState[];
    onProvidersChange: (providers: Api.ProviderKeyState[]) => void;
    /** La veille des modèles (SPEC §5.7), lue par l'application pour sa pastille. */
    veille?: Api.VeilleReponse | null;
    onVeilleChange?: (veille: Api.VeilleReponse) => void;
}


/**
 * Une durée en clair. La bascule à la minute n'est pas cosmétique : « 594 s »
 * ne dit rien, « 9,9 min » dit qu'on a attendu.
 */
const decimal = (n: number, chiffres = 1) =>
    n.toLocaleString('fr-FR', { minimumFractionDigits: chiffres, maximumFractionDigits: chiffres });

const duree = (ms: number | null) => {
    if (ms === null) return '—';
    const s = ms / 1000;
    return s >= 60 ? `${decimal(s / 60)} min` : `${Math.round(s)} s`;
};

/** `null` s'affiche « — » et jamais « 0 » : le fournisseur n'a rien déclaré. */
const entier = (n: number | null) =>
    n === null ? '—' : Math.round(n).toLocaleString('fr-FR');

const dollars = (n: number | null) =>
    n === null ? '—' : `${decimal(n, n < 1 ? 3 : 2)} $`;

interface EtatCatalogue {
    benchmarks: boolean; raison: string | null;
    ecriture: boolean; ecritureRaison: string | null;
    /** Hors OpenRouter : la référence (prix, notes) a-t-elle répondu ? */
    reference: boolean;
}

const ETAT_CATALOGUE_VIDE: EtatCatalogue = {
    benchmarks: false, raison: null, ecriture: false, ecritureRaison: null, reference: true,
};

/** Un onglet par adaptateur qui sait lister ses modèles ; OpenAI n'en a pas l'usage ici. */
const SOURCES_EXPLORATEUR: Array<{ valeur: Api.SourceCatalogue; libelle: string; lecture: string }> = [
    { valeur: 'openrouter', libelle: 'OpenRouter', lecture: "OpenRouter, puis les notes d'écriture" },
    { valeur: 'anthropic', libelle: 'Anthropic en direct', lecture: 'Votre compte Anthropic, puis la référence OpenRouter' },
    { valeur: 'onemin', libelle: '1min.ai', lecture: '1min.ai, puis la référence OpenRouter' },
];

/** Des octets en unité lisible. Base 1000, comme les plafonds annoncés. */
const taille = (octets: number) => {
    if (octets < 1_000_000) return `${decimal(octets / 1000, 0)} ko`;
    if (octets < 1_000_000_000) return `${decimal(octets / 1_000_000)} Mo`;
    return `${decimal(octets / 1_000_000_000, 2)} Go`;
};

const quantite = (n: number, unite: QuotaPoste['unite']) =>
    unite === 'octets' ? taille(n) : Math.round(n).toLocaleString('fr-FR');

/**
 * Les dates de relevé des plafonds, regroupées par date : tous les services
 * n'ont pas été relevés le même jour, et chacun doit porter la sienne.
 */
const relevesParService = (quotas: QuotasReponse): Array<{ services: string[]; date: string }> => {
    const parDate = new Map<string, string[]>();
    for (const poste of quotas.postes) {
        const date = poste.releveLe ?? quotas.seuilsReleves;
        const services = parDate.get(date) ?? [];
        if (!services.includes(poste.service)) services.push(poste.service);
        parDate.set(date, services);
    }
    return [...parDate.entries()].map(([date, services]) => ({ date, services }));
};

/**
 * L'état d'un poste, en trois paliers.
 *
 * Le mot compte autant que la couleur, et c'est délibéré : un écran qui ne
 * signale un dépassement imminent que par une teinte le cache à qui ne
 * distingue pas cette teinte. La couleur accompagne l'état, elle ne le porte
 * jamais seule.
 */
/** Une part sous le millième s'écrit « < 0,1 % » : « 0,0 % » se lit comme zéro. */
const pourcent = (part: number | null) => {
    if (part === null) return '—';
    if (part > 0 && part < 0.001) return '< 0,1 %';
    return `${decimal(part * 100, part < 0.1 ? 1 : 0)} %`;
};

/**
 * La couleur du remplissage suit l'état, et le TRACK reste le même pour les
 * quatre postes : une jauge se lit par sa longueur, pas par sa teinte.
 */
const TON_TEXTE: Record<string, string> = {
    calme: 'text-second',
    attention: 'text-alerte',
    critique: 'text-erreur',
    inconnu: 'text-second',
};

const TON_REMPLISSAGE: Record<string, string> = {
    calme: 'bg-marque/60',
    attention: 'bg-alerte',
    critique: 'bg-erreur',
    inconnu: 'bg-transparent',
};

const etatDuPoste = (part: number | null) => {
    if (part === null) return { mot: 'non communiqué', ton: 'inconnu' as const };
    if (part >= 0.9) return { mot: 'proche du plafond', ton: 'critique' as const };
    if (part >= 0.75) return { mot: 'à surveiller', ton: 'attention' as const };
    return { mot: 'dans le plan gratuit', ton: 'calme' as const };
};

/** Des dollars, tels qu'OpenRouter les compte : deux décimales, quatre sous un centime. */
const usd = (n: number) =>
    `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: n !== 0 && Math.abs(n) < 0.01 ? 4 : 2 })} $`;

const REINITIALISATION: Record<string, string> = { daily: 'chaque jour', weekly: 'chaque semaine', monthly: 'chaque mois' };

/**
 * Le crédit OpenRouter (02/12/2026). Deux lignes, parce qu'OpenRouter rend deux
 * choses à deux clés différentes : le SOLDE du compte, à une clé de gestion
 * seulement ; la consommation de la clé des modèles, à elle-même. Sans clé de
 * gestion, la ligne du solde dit où la poser plutôt que de se taire.
 */
const CreditOpenRouter: React.FC<{ solde: SoldeOpenRouter | null; erreur: string | null }> = ({ solde, erreur }) => {
    if (erreur) {
        return (
            <div className="rounded-xl border border-bord bg-surface p-5">
                <p className="text-xs font-semibold text-erreur flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{erreur}</span>
                </p>
            </div>
        );
    }
    if (!solde) return <div className="px-1"><EnCours label="Lecture du crédit OpenRouter…" /></div>;

    const { compte, cle } = solde;
    const part = cle && cle.limite !== null && cle.reste !== null && cle.limite > 0 ? 1 - cle.reste / cle.limite : null;
    const etat = etatDuPoste(part);
    return (
        <div className="rounded-xl border border-bord bg-surface divide-y divide-bord/50">
            <div className="p-5">
                <div className="flex items-baseline justify-between gap-4">
                    <div>
                        <span className="text-sm font-semibold text-texte">Solde du compte</span>
                        <span className="ml-2 text-micro text-second">OpenRouter</span>
                    </div>
                    {compte && <span className="text-lg font-bold tabular-nums text-texte shrink-0">{usd(compte.solde)}</span>}
                </div>
                {compte && (
                    <p className="mt-1 text-xs tabular-nums text-second">
                        {usd(compte.credite)} crédités depuis l'ouverture, {usd(compte.consomme)} consommés.
                    </p>
                )}
                {solde.compteErreur && (
                    <p className="mt-2 text-xs font-semibold text-erreur flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{solde.compteErreur}</span>
                    </p>
                )}
                {!solde.gestionPosee && (
                    <p className="mt-1 text-xs text-second">
                        OpenRouter ne donne le solde du compte qu'à une clé de gestion (« Management key », dans ses
                        réglages). Posez-la dans Connexions, ligne « OpenRouter (clé de gestion, pour le solde) » :
                        elle ne sert à rien d'autre, et ne ressort pas.
                    </p>
                )}
            </div>

            <div className="p-5">
                <div className="flex items-baseline justify-between gap-4 mb-1">
                    <div>
                        <span className="text-sm font-semibold text-texte">Clé des modèles</span>
                        <span className="ml-2 text-micro text-second">
                            OpenRouter{cle?.libelle ? ` · ${cle.libelle}` : ''}
                        </span>
                    </div>
                    {cle && cle.limite !== null && (
                        <div className="text-xs tabular-nums text-second shrink-0">
                            {cle.reste === null ? '—' : usd(cle.reste)} restants{' / '}{usd(cle.limite)}
                        </div>
                    )}
                </div>
                {cle && (
                    <>
                        <p className="text-xs tabular-nums text-second">
                            Consommé : {usd(cle.jour)} aujourd'hui, {usd(cle.semaine)} cette semaine, {usd(cle.mois)} ce mois-ci (UTC).
                        </p>
                        {part !== null && (
                            <>
                                <div className="mt-2 h-1.5 rounded-full bg-fond overflow-hidden">
                                    <div
                                        className={`h-full rounded-full ${TON_REMPLISSAGE[etat.ton]}`}
                                        style={{ width: `${Math.max(Math.min(part, 1) * 100, part > 0 ? 1 : 0)}%` }}
                                    />
                                </div>
                                <p className={`mt-2 text-micro ${TON_TEXTE[etat.ton]}`}>
                                    Limite de la clé{cle.reinitialisation ? `, remise à zéro ${REINITIALISATION[cle.reinitialisation] ?? cle.reinitialisation}` : ''}.
                                </p>
                            </>
                        )}
                        {cle.limite === null && (
                            <p className="mt-1 text-micro text-second">Aucune limite fixée à cette clé : seul le solde du compte l'arrête.</p>
                        )}
                    </>
                )}
                {solde.cleErreur && (
                    <p className="mt-2 text-xs font-semibold text-erreur flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{solde.cleErreur}</span>
                    </p>
                )}
                {!solde.clePosee && (
                    <p className="text-xs text-second">Aucune clé OpenRouter dans Connexions : les modèles d'OpenRouter ne répondent pas.</p>
                )}
            </div>
        </div>
    );
};

/*
  Le champ de l'application, repris de `ui/`. Les champs de cet écran ne lui
  ajoutent plus ni padding vertical, ni taille de texte, ni fond : deux
  utilitaires sur la même propriété se départagent dans l'ordre de la feuille,
  pas dans celui de l'attribut, et c'était la source des hauteurs divergentes.
*/
const CHAMP = CLASSES_CHAMP;

// ─── Atomes ───────────────────────────────────────────────────────────────

/** En-tête de groupe : un titre, ce qu'il regroupe, et un filet. */
const EnTeteGroupe: React.FC<{ titre: string; detail?: string; droite?: React.ReactNode }> = ({ titre, detail, droite }) => (
    <div className="flex items-baseline justify-between gap-3 border-b border-bord pb-1.5 mb-3">
        <span className="flex items-baseline gap-2 min-w-0">
            <span className="text-sm font-bold text-texte">{titre}</span>
            {detail && <span className="text-micro text-second truncate">{detail}</span>}
        </span>
        {droite}
    </div>
);

// ─── Composant ────────────────────────────────────────────────────────────

const LIBELLES_SOURCE: Record<Api.SourceCatalogue, string> = {
    openrouter: 'OpenRouter', anthropic: 'Anthropic', onemin: '1min.ai',
};

const quand = (ms: number) => new Date(ms).toLocaleString('fr-FR', {
    day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
});

/**
 * La veille des modèles, en tête du catalogue (SPEC §5.7). Une carte quand
 * elle a trouvé quelque chose ; une ligne quand elle n'a rien à dire — mais
 * elle dit toujours QUAND elle a regardé, et ce qu'elle n'a pas pu lire : une
 * veille muette ressemble à une veille qui n'a rien trouvé.
 */
const VeilleModeles: React.FC<{
    propositions: Api.PropositionVeille[];
    etat: Api.EtatVeille | null;
    providers: Api.ProviderKeyState[];
    enCours: boolean;
    erreur: string | null;
    /** La fiche que la proposition remplacerait, si elle est encore au catalogue. */
    ficheDe: (p: Api.PropositionVeille) => AIModel | undefined;
    onMettreAJour: (p: Api.PropositionVeille) => void;
    onIgnorer: (p: Api.PropositionVeille) => void;
    onVerifier: () => void;
}> = ({ propositions, etat, providers, enCours, erreur, ficheDe, onMettreAJour, onIgnorer, onVerifier }) => {
    const muettes = Object.entries(etat?.sources ?? {})
        .filter(([, e]) => e && !e.lue)
        .map(([source, e]) => `${LIBELLES_SOURCE[source as Api.SourceCatalogue] ?? source} : ${e!.raison ?? 'illisible'}`);
    const verifier = (
        <Bouton onClick={onVerifier} disabled={enCours} taille="petit" intention="discrete">
            {enCours ? <EnCours label="Vérification…" taille="xs" /> : <><RefreshCw className="w-3 h-3" /> Vérifier maintenant</>}
        </Bouton>
    );
    const pied = (
        <>
            {muettes.length > 0 && (
                <p className="text-micro leading-relaxed text-alerte">Non lu — {muettes.join(' · ')}.</p>
            )}
            {erreur && (
                <p className="text-micro font-semibold text-erreur flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {erreur}
                </p>
            )}
        </>
    );

    if (!propositions.length) {
        return (
            <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <p className="text-xs text-second">
                        <strong className="font-semibold">Veille des modèles</strong> —{' '}
                        {etat
                            ? `rien de nouveau au ${quand(etat.le)}.`
                            : 'aucun passage encore ; elle regarde chaque matin.'}
                    </p>
                    {verifier}
                </div>
                {pied}
            </div>
        );
    }

    return (
        <Carte>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <Etiquette forme="entete" avecIcone>
                    <Sparkles className="w-3 h-3" />
                    Nouvelles versions · {propositions.length}
                </Etiquette>
                {verifier}
            </div>
            <p className="text-micro leading-relaxed text-second mb-2">
                Une version plus récente d'un modèle de votre catalogue, sur le même adaptateur
                {etat ? ` — vu le ${quand(etat.le)}` : ''}.
                {propositions.some(p => ficheDe(p)) && (
                    <> « Mettre à jour » ouvre la fiche de la version d'avant avec le nom et le code de la nouvelle :
                    enregistrée, elle la remplace partout où elle servait — familles, actions, défaut. Les mesures
                    déjà prises gardent l'ancien nom.</>
                )}
                {propositions.some(p => !ficheDe(p)) && (
                    <> Une version dont la fiche d'avant a quitté le catalogue s'ajoute comme un modèle neuf, à
                    choisir ensuite dans Modèles par famille.</>
                )}
            </p>
            <ul className="divide-y divide-bord">
                {propositions.map(p => (
                    <li key={p.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                            <p className="text-sm font-semibold text-texte">{p.nom}</p>
                            <p className="text-micro text-second">
                                <span className="font-mono">{p.apiCode}</span>
                                {' · '}{providers.find(x => x.id === p.provider)?.label ?? p.provider}
                                {p.remplaceNom ? ` · après ${p.remplaceNom}` : ''}
                                {p.publieLe ? ` · publié le ${new Date(p.publieLe).toLocaleDateString('fr-FR')}` : ''}
                            </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            {/* La version d'avant a quitté le catalogue : il n'y a plus rien à
                                mettre à jour, seulement un modèle à ajouter. */}
                            <Bouton onClick={() => onMettreAJour(p)} taille="petit">
                                {ficheDe(p)
                                    ? <><RefreshCw className="w-3 h-3" /> Mettre à jour</>
                                    : <><Plus className="w-3 h-3" /> Ajouter au catalogue</>}
                            </Bouton>
                            <Bouton onClick={() => onIgnorer(p)} taille="petit" intention="discrete">
                                Ignorer
                            </Bouton>
                        </div>
                    </li>
                ))}
            </ul>
            <div className="mt-2 space-y-1">{pied}</div>
        </Carte>
    );
};

export const SettingsSpace: React.FC<SettingsSpaceProps> = ({
    section, persona,
    aiModels, onModelsChange, activeModelId, onActiveModelChange,
    actionModels, onActionModelsChange, familleModels, onFamilleModelsChange, providers, onProvidersChange,
    veille = null, onVeilleChange,
}) => {
    const [editingId, setEditingId] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);

    const [isSaving, setIsSaving] = useState(false);
    const [deleteId, setDeleteId] = useState<string | null>(null);
    const [isDeleting, setIsDeleting] = useState(false);
    // Sans ça, un refus du Worker ne laissait qu'un console.error : le bouton
    // semblait ne rien faire et Florent croyait le modèle enregistré.
    const [saveError, setSaveError] = useState<string | null>(null);
    const [saveSuccess, setSaveSuccess] = useState(false);

    /** Ce que Florent est en train de taper. Se vide dès que c'est envoyé — une clé ne traîne pas. */
    const [saisies, setSaisies] = useState<Record<string, string>>({});
    /** Les fournisseurs dont la clé posée est en train d'être remplacée : leur champ est ouvert. */
    const [enEdition, setEnEdition] = useState<Record<string, boolean>>({});
    const [providerBusy, setProviderBusy] = useState<string | null>(null);
    const [providerError, setProviderError] = useState<string | null>(null);

    const [presetBusy, setPresetBusy] = useState<string | null>(null);

    const [isExporting, setIsExporting] = useState(false);
    const [exportError, setExportError] = useState<string | null>(null);

    // `null` = pas encore lu ; `[]` = lu, et il n'y a rien. Les deux états
    // n'appellent pas le même écran.
    const [mesures, setMesures] = useState<MesureSynthese[] | null>(null);
    const [mesuresErreur, setMesuresErreur] = useState<string | null>(null);
    const [demandesMcp, setDemandesMcp] = useState<Api.DemandesMcp | null>(null);

    const [quotas, setQuotas] = useState<QuotasReponse | null>(null);
    const [quotasErreur, setQuotasErreur] = useState<string | null>(null);
    const [solde, setSolde] = useState<SoldeOpenRouter | null>(null);
    const [soldeErreur, setSoldeErreur] = useState<string | null>(null);

    const [editModel, setEditModel] = useState<Partial<AIModel>>({
        name: '', apiCode: '', cost: 'medium', provider: 'onemin', vendor: '', strengths: '', bestUseCases: '', textQuality: 3, sortie: 'texte',
    });

    /**
     * L'explorateur du catalogue. Il sert à RÉDUIRE le champ — quatre cents
     * modèles, vingt candidats — jamais à décider. Il s'ouvre sur la courte
     * liste, parce qu'une liste qu'on ne lit pas ne réduit rien.
     */
    const [exploring, setExploring] = useState(false);
    /**
     * Une liste par adaptateur : OpenRouter, Anthropic, 1min.ai. Chacune est
     * gardée une fois lue — passer d'un onglet à l'autre ne relit rien.
     */
    const [sourceCatalogue, setSourceCatalogue] = useState<Api.SourceCatalogue>('openrouter');
    const [catalogues, setCatalogues] = useState<Partial<Record<Api.SourceCatalogue, {
        models: Api.CatalogueModel[];
        etat: EtatCatalogue;
    }>>>({});
    /** Rattachée à son onglet : l'échec d'une source ne s'affiche pas sous une autre. */
    const [erreurExplorateur, setErreurExplorateur] = useState<{ source: Api.SourceCatalogue; message: string } | null>(null);
    const [enLecture, setEnLecture] = useState<Partial<Record<Api.SourceCatalogue, boolean>>>({});
    const [recherche, setRecherche] = useState('');
    const [vueCatalogue, setVueCatalogue] = useState<'selection' | 'tout'>('selection');
    /** L'identifiant du modèle en cours de rafraîchissement, pour ne pas doubler le clic. */
    const [majEnCours, setMajEnCours] = useState<string | null>(null);
    const [tri, setTri] = useState<'prix' | 'ecriture' | 'slop' | 'intelligence' | 'recent' | 'nom'>('prix');
    const catalogue = catalogues[sourceCatalogue]?.models ?? null;
    const catalogueEtat = catalogues[sourceCatalogue]?.etat ?? ETAT_CATALOGUE_VIDE;
    const catalogueCharge = enLecture[sourceCatalogue] === true;
    const catalogueErreur = erreurExplorateur?.source === sourceCatalogue ? erreurExplorateur.message : null;

    const [testApiCode, setTestApiCode] = useState('');
    /** Le testeur sonde un adaptateur précis : « claude-opus-4-7 » chez 1min.ai
     *  et « anthropic/claude-opus-4.7 » chez OpenRouter ne sont pas le même code. */
    const [testProvider, setTestProvider] = useState('onemin');
    const [testStatus, setTestStatus] = useState<'idle' | 'testing' | 'success' | 'error'>('idle');
    const [testResult, setTestResult] = useState<AiService.ModelTestResult | null>(null);

    // Changer de section referme les vues de détail : rester dans l'éditeur
    // d'un modèle en arrivant sur les Personas n'aurait aucun sens.
    useEffect(() => {
        setEditingId(null);
        setIsCreating(false);
        setExploring(false);
        setSaveError(null);
        setSaveSuccess(false);
    }, [section]);

    // Échap quitte la vue de détail — il n'y a plus de tiroir à fermer.
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (isSaving || isDeleting || deleteId) return;
            if (editingId || isCreating || exploring) backToList();
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [editingId, isCreating, exploring, isSaving, isDeleting, deleteId]);


    /**
     * Les mesures se relisent à CHAQUE entrée dans la section, sans cache :
     * c'est un tableau de bord, et une rédaction lancée entre deux visites
     * doit s'y voir. Le coût est d'une requête agrégée, pas d'un balayage.
     */
    useEffect(() => {
        if (section !== 'mesures') return;
        let vivant = true;
        setMesuresErreur(null);
        Api.fetchMesures()
            .then(m => { if (vivant) setMesures(m); })
            .catch(e => { if (vivant) setMesuresErreur(describeError(e)); });
        // Un renseignement : s'il ne vient pas, la table des mesures reste.
        Api.fetchDemandesMcp()
            .then(d => { if (vivant) setDemandesMcp(d); })
            .catch(() => { if (vivant) setDemandesMcp(null); });
        return () => { vivant = false; };
    }, [section]);

    /**
     * Les quotas se relisent à chaque entrée, comme les mesures. Ici la raison
     * est plus forte encore : les compteurs se remettent à zéro à 00:00 UTC, et
     * un chiffre gardé en cache traverserait cette frontière sans le dire.
     */
    useEffect(() => {
        if (section !== 'quotas') return;
        let vivant = true;
        setQuotasErreur(null);
        setSoldeErreur(null);
        Api.fetchQuotas()
            .then(q => { if (vivant) setQuotas(q); })
            .catch(e => { if (vivant) setQuotasErreur(describeError(e)); });
        // À part : OpenRouter qui ne répond pas n'efface pas les plafonds de Cloudflare, ni l'inverse.
        Api.fetchSoldeOpenRouter()
            .then(r => { if (vivant) setSolde(r); })
            .catch(e => { if (vivant) setSoldeErreur(describeError(e)); });
        return () => { vivant = false; };
    }, [section]);

    // Le badge « Enregistré » s'efface tout seul.
    useEffect(() => {
        if (!saveSuccess) return;
        const timer = setTimeout(() => setSaveSuccess(false), 2500);
        return () => clearTimeout(timer);
    }, [saveSuccess]);

    // ── Handlers ──────────────────────────────────────────────────────────

    const describeError = (e: unknown) =>
        e instanceof Error ? e.message : typeof e === 'string' ? e : 'Erreur inconnue';

    const backToList = () => {
        setEditingId(null);
        setIsCreating(false);
        setExploring(false);
        setSaveError(null);
        setSaveSuccess(false);
    };

    const handleSaveKey = async (id: string) => {
        const cle = (saisies[id] ?? '').trim();
        if (!cle || providerBusy) return;
        setProviderBusy(id);
        setProviderError(null);
        try {
            const etat = await Api.setProviderKey(id, cle);
            onProvidersChange(providers.map(p => (p.id === etat.id ? { ...p, ...etat } : p)));
            setSaisies(prev => ({ ...prev, [id]: '' }));
            setEnEdition(prev => ({ ...prev, [id]: false }));
        } catch (e: any) {
            setProviderError(e?.message || "La clé n'a pas pu être enregistrée.");
        } finally {
            setProviderBusy(null);
        }
    };

    const handleDeleteKey = async (id: string) => {
        if (providerBusy) return;
        setProviderBusy(id);
        setProviderError(null);
        try {
            await Api.deleteProviderKey(id);
            // On relit plutôt que de deviner : effacer la clé de base peut
            // faire réapparaître celle de l'environnement, avec son empreinte.
            const { providers: frais } = await Api.fetchProviders();
            onProvidersChange(frais ?? []);
        } catch (e: any) {
            setProviderError(e?.message || "La clé n'a pas pu être effacée.");
        } finally {
            setProviderBusy(null);
        }
    };

    const handleFamilleModel = async (famille: string, modelId: string) => {
        setPresetBusy(`famille:${famille}`);
        setSaveError(null);
        try {
            await Api.setFamilleModel(famille, modelId || null);
            const suite = { ...familleModels };
            if (modelId) suite[famille] = modelId; else delete suite[famille];
            onFamilleModelsChange(suite);
        } catch (e) {
            setSaveError(describeError(e));
        } finally {
            setPresetBusy(null);
        }
    };

    const handleActionModel = async (action: string, modelId: string) => {
        setPresetBusy(action);
        setSaveError(null);
        try {
            await Api.setActionModel(action, modelId || null);
            const suite = { ...actionModels };
            if (modelId) suite[action] = modelId; else delete suite[action];
            onActionModelsChange(suite);
        } catch (e) {
            setSaveError(describeError(e));
        } finally {
            setPresetBusy(null);
        }
    };

    /**
     * Le navigateur ne sait pas poser d'en-tête sur un clic de lien : on
     * récupère la sauvegarde, puis on la fait descendre depuis un blob.
     */
    const handleExport = async () => {
        if (isExporting) return;
        setIsExporting(true);
        setExportError(null);
        try {
            const { blob, filename } = await Api.fetchExport();
            const url = URL.createObjectURL(blob);
            const lien = document.createElement('a');
            lien.href = url;
            lien.download = filename;
            lien.click();
            URL.revokeObjectURL(url);
        } catch (e: any) {
            setExportError(e?.message || "La sauvegarde n'a pas pu être téléchargée.");
        } finally {
            setIsExporting(false);
        }
    };

    const chargerCatalogue = async (source: Api.SourceCatalogue) => {
        // Un échec ne se garde pas : revenir sur l'onglet relance la lecture.
        if (catalogues[source] || enLecture[source]) return;
        setEnLecture(prev => ({ ...prev, [source]: true }));
        setErreurExplorateur(null);
        try {
            const r = await Api.fetchCatalogue(source);
            setCatalogues(prev => ({
                ...prev,
                [source]: {
                    models: r.models ?? [],
                    etat: {
                        benchmarks: r.benchmarksAvailable, raison: r.benchmarksReason,
                        ecriture: r.ecritureAvailable, ecritureRaison: r.ecritureReason,
                        // Une réponse d'avant les onglets n'a pas le champ : elle VENAIT de la référence.
                        reference: r.referenceAvailable ?? true,
                    },
                },
            }));
            // Sans notes d'écriture, la courte liste est vide : montrer un écran
            // vide serait une panne muette. On bascule sur le catalogue entier.
            if (!r.ecritureAvailable) setVueCatalogue('tout');
        } catch (e: any) {
            setErreurExplorateur({ source, message: e?.message || "Le catalogue n'a pas pu être lu." });
        } finally {
            setEnLecture(prev => ({ ...prev, [source]: false }));
        }
    };

    const ouvrirExplorateur = () => {
        setExploring(true);
        void chargerCatalogue(sourceCatalogue);
    };

    /**
     * OpenRouter s'ouvre sur la courte liste : quatre cents lignes ne se lisent
     * pas. Anthropic en compte une dizaine, 1min.ai quelques dizaines — la
     * liste entière y EST la réponse à « qu'est-ce qui est disponible ? ».
     */
    const changerSource = (source: Api.SourceCatalogue) => {
        if (source === sourceCatalogue) return;
        setSourceCatalogue(source);
        setVueCatalogue(source === 'openrouter' ? 'selection' : 'tout');
        void chargerCatalogue(source);
    };

    /** Le fabricant se lit dans le préfixe du code OpenRouter : `anthropic/claude-…`. */
    const VENDEURS: Record<string, string> = {
        'anthropic': 'Anthropic', 'openai': 'OpenAI', 'google': 'Google', 'meta-llama': 'Meta',
        'mistralai': 'Mistral', 'deepseek': 'DeepSeek', 'x-ai': 'xAI', 'qwen': 'Alibaba',
        'z-ai': 'Z.ai', 'moonshotai': 'Moonshot', 'cohere': 'Cohere', 'nvidia': 'NVIDIA',
        'microsoft': 'Microsoft', 'amazon': 'Amazon', 'perplexity': 'Perplexity',
    };
    const vendeurDepuisCode = (code: string): string => {
        // Sans préfixe (`gpt-9` chez 1min.ai), aucun fabricant ne se lit : mieux
        // vaut un champ vide qu'un « Gpt-9 » qu'il faudrait corriger.
        if (!code.includes('/')) return '';
        const prefixe = code.split('/')[0] ?? '';
        return VENDEURS[prefixe] ?? (prefixe ? prefixe.charAt(0).toUpperCase() + prefixe.slice(1) : '');
    };

    /**
     * Le coût, la qualité de rédaction et les forces ne se tapent plus de
     * mémoire : les mesures existent, elles écrivent ces trois champs. La
     * doctrine vit dans @luminose/editorial, testée à part.
     */
    const profilDepuisCatalogue = (m: Api.CatalogueModel, avecPrix = true) => profilerModele(
        {
            slug: m.id,
            prixSortie: m.completionPrice,
            prixIn: m.promptPrice,
            elo: m.elo,
            ecriture: m.ecriture,
            slop: m.slop,
            suivi: m.suivi,
            forces: m.forces ?? [],
        },
        {
            // La date compte : ces chiffres vieillissent, et un champ rempli
            // sans date se lit comme une vérité intemporelle.
            releveLe: new Date().toLocaleDateString('fr-FR'),
            familles: ATTENDU_FAMILLES,
            actions: AI_ACTION_CATALOG,
            avecPrix,
        },
    );

    /**
     * Le même modèle porte deux codes selon l'adaptateur : `claude-fable-5` chez
     * 1min.ai, `anthropic/claude-fable-5` chez OpenRouter. Sans normalisation,
     * « Actualiser » n'apparaîtrait que sur les modèles OpenRouter — c'est-à-dire
     * presque aucun de ceux déjà posés. Les mesures sont celles du MODÈLE : elles
     * réécrivent chaque entrée qui le porte, quel que soit son adaptateur.
     */
    const modelesCorrespondants = (slug: string): AIModel[] => {
        const cle = normaliserNomModele(slug);
        return aiModels.filter(x => normaliserNomModele(x.apiCode) === cle);
    };

    const ajouterDepuisCatalogue = (m: Api.CatalogueModel) => {
        const profil = profilDepuisCatalogue(m);
        setEditModel({
            name: m.name,
            apiCode: m.id,
            // L'onglet EST l'adaptateur : le code affiché est celui qu'il attend.
            provider: sourceCatalogue,
            vendor: sourceCatalogue === 'anthropic' ? 'Anthropic' : vendeurDepuisCode(m.reference ?? m.id),
            cost: profil.cost,
            textQuality: profil.textQuality ?? 3,
            strengths: profil.strengths,
            bestUseCases: '',
            sortie: m.sortie ?? 'texte',
        });
        setExploring(false);
        setIsCreating(true);
        setEditingId(null);
    };

    /**
     * Rafraîchit un modèle DÉJÀ au catalogue. Sans ça, la fonctionnalité ne
     * servirait qu'aux modèles à venir : les sept déjà posés garderaient leurs
     * valeurs saisies de mémoire.
     *
     * Ne touche que les trois champs mesurés — le nom, le code et l'adaptateur
     * appartiennent à Florent.
     */
    const rafraichirDepuisCatalogue = async (m: Api.CatalogueModel) => {
        const existants = modelesCorrespondants(m.id);
        if (!existants.length || majEnCours === m.id) return;
        setMajEnCours(m.id);
        const majs = new Map<string, AIModel>();
        try {
            // Un par un : deux ou trois entrées au plus. Un échec arrête la série,
            // et ce qui a déjà été écrit s'affiche quand même — l'écran ne doit
            // pas montrer d'anciennes valeurs pour des entrées déjà réécrites.
            for (const existant of existants) {
                // Le prix ne suit que si le modèle est appelé PAR OpenRouter : les
                // prix affichés sont les siens. Ailleurs, « Coût / Crédits » reste
                // ce que Florent a posé : c'est sa facture.
                const memeFournisseur = existant.provider === 'openrouter';
                const profil = profilDepuisCatalogue(m, memeFournisseur);
                const { model } = await Api.updateModel(existant.id, {
                    ...(profil.cost !== null ? { cost: profil.cost } : {}),
                    textQuality: profil.textQuality ?? existant.textQuality,
                    strengths: profil.strengths,
                });
                majs.set(model.id, model);
            }
        } catch (e: any) {
            setErreurExplorateur({ source: sourceCatalogue, message: e?.message || "Le modèle n'a pas pu être mis à jour." });
        } finally {
            if (majs.size) onModelsChange(aiModels.map(x => majs.get(x.id) ?? x));
            setMajEnCours(null);
        }
    };

    const handleEditModel = (model: AIModel) => {
        setEditingId(model.id);
        setEditModel(model);
        setIsCreating(false);
    };

    const handleCreateModel = (provider?: string) => {
        setEditingId(null);
        setIsCreating(true);
        setEditModel({
            name: '', apiCode: '', cost: 'medium', provider: provider ?? 'onemin',
            vendor: '', strengths: '', bestUseCases: '', textQuality: 3,
        });
    };

    /**
     * La veille (SPEC §5.7). « Mettre à jour » ouvre l'éditeur prérempli plutôt
     * que d'enregistrer d'office : le nom se relit, et un code qu'on n'a jamais
     * appelé se teste avant de servir.
     *
     * Il ouvre la fiche de la version d'avant, pas une fiche neuve : les familles,
     * les actions et le défaut désignent un IDENTIFIANT, si bien qu'une nouvelle
     * fiche ne servait nulle part tant qu'on n'allait pas la choisir partout. Les
     * mesures, elles, regroupent par le nom figé à l'appel : l'historique de
     * l'ancienne version ne passe pas sous la nouvelle.
     */
    const [veilleEnCours, setVeilleEnCours] = useState(false);
    const [veilleErreur, setVeilleErreur] = useState<string | null>(null);
    const propositions = propositionsAVoir(veille, aiModels);
    const ficheDe = (p: Api.PropositionVeille) =>
        aiModels.find(m => m.id === p.remplaceModelId && !m.deletedAt);

    const mettreAJourDepuisVeille = (p: Api.PropositionVeille) => {
        const fiche = ficheDe(p);
        if (!fiche) {
            ajouterDepuisVeille(p);
            return;
        }
        // Tout le reste de la fiche — adaptateur, fabricant, coût, sortie,
        // forces — se garde : c'est la même place dans le flux, tenue par une
        // version plus récente. « Actualiser », dans l'explorateur, réécrit les
        // mesures quand on le souhaite.
        setIsCreating(false);
        setEditingId(fiche.id);
        setEditModel({ ...fiche, name: p.nom, apiCode: p.apiCode });
    };

    const ajouterDepuisVeille = (p: Api.PropositionVeille) => {
        const ancien = aiModels.find(m => m.id === p.remplaceModelId);
        setEditingId(null);
        setIsCreating(true);
        setEditModel({
            name: p.nom,
            apiCode: p.apiCode,
            provider: p.provider,
            // Ce qui tient à l'usage se reprend de la version d'avant ; les
            // forces, mesurées sur ELLE, ne se recopient pas sur une autre.
            vendor: ancien?.vendor ?? '',
            cost: ancien?.cost ?? 'medium',
            textQuality: ancien?.textQuality ?? 3,
            bestUseCases: ancien?.bestUseCases ?? '',
            strengths: '',
            sortie: ancien?.sortie ?? 'texte',
        });
    };

    const ignorerProposition = async (p: Api.PropositionVeille) => {
        setVeilleErreur(null);
        try {
            await Api.ignorerVeille(p.id);
        } catch (e: any) {
            // Déjà disparue côté serveur : l'écarter ici aussi est la bonne issue.
            if (!String(e?.message ?? '').startsWith('Erreur 404')) {
                setVeilleErreur(e?.message || "La proposition n'a pas pu être écartée.");
                return;
            }
        }
        if (veille) onVeilleChange?.({ ...veille, propositions: veille.propositions.filter(x => x.id !== p.id) });
    };

    const verifierMaintenant = async () => {
        if (veilleEnCours) return;
        setVeilleEnCours(true);
        setVeilleErreur(null);
        try {
            onVeilleChange?.(await Api.lancerVeille());
        } catch (e: any) {
            setVeilleErreur(e?.message || "La vérification n'a pas abouti.");
        } finally {
            setVeilleEnCours(false);
        }
    };

    // Devine le FABRICANT à partir du préfixe du code API — jamais l'adaptateur.
    const guessProvider = (apiCode: string): string => {
        const c = apiCode.toLowerCase();
        if (c.startsWith('claude') || c.includes('anthropic')) return 'Anthropic';
        if (c.startsWith('gpt-') || c.startsWith('o1') || c.startsWith('o3') || c.startsWith('o4')) return 'OpenAI';
        if (c.startsWith('gemini') || c.includes('google')) return 'Google';
        if (c.startsWith('mistral') || c.startsWith('codestral')) return 'Mistral';
        if (c.startsWith('deepseek')) return 'DeepSeek';
        if (c.startsWith('grok')) return 'xAI';
        if (c.startsWith('llama')) return 'Meta';
        if (c.startsWith('command') || c.includes('cohere')) return 'Cohere';
        if (c.startsWith('qwen')) return 'Alibaba';
        if (c.startsWith('glm') || c.includes('z-ai')) return 'Z.ai';
        return '';
    };

    const handleTestModel = async () => {
        const code = testApiCode.trim();
        if (!code || testStatus === 'testing') return;
        setTestStatus('testing');
        setTestResult(null);
        const result = await AiService.testModel(code, testProvider);
        setTestResult(result);
        setTestStatus(result.available ? 'success' : 'error');
    };

    const handlePrefillFromTest = () => {
        const code = testApiCode.trim();
        if (!code) return;
        setEditModel({
            name: code,
            apiCode: code,
            provider: testProvider,
            vendor: guessProvider(code),
            cost: 'medium',
            textQuality: 3,
            strengths: '',
            bestUseCases: '',
        });
        setIsCreating(true);
        setEditingId(null);
        setTestApiCode('');
        setTestStatus('idle');
        setTestResult(null);
    };

    const handleSaveModel = async () => {
        if (!(editModel.apiCode || '').trim()) {
            setSaveError("Le code API est obligatoire (sans lui le modèle est inutilisable).");
            return;
        }

        setIsSaving(true);
        setSaveError(null);
        setSaveSuccess(false);
        try {
            if (isCreating) {
                const { model: newModel } = await Api.createModel(editModel);
                onModelsChange([...aiModels, newModel]);
                setEditingId(newModel.id);
                setIsCreating(false);
            } else if (editingId) {
                const updatedModel = { ...editModel, id: editingId } as AIModel;
                await Api.updateModel(editingId, editModel);
                onModelsChange(aiModels.map(m => (m.id === editingId ? updatedModel : m)));
            }
            setSaveSuccess(true);
        } catch (e) {
            console.error(e);
            setSaveError(describeError(e));
        } finally { setIsSaving(false); }
    };

    const handleConfirmDelete = async () => {
        if (!deleteId) return;
        setIsDeleting(true);
        setSaveError(null);
        try {
            await Api.deleteModel(deleteId);
            onModelsChange(aiModels.filter(m => m.id !== deleteId));
            if (editingId === deleteId) backToList();
        } catch (e) {
            console.error(e);
            setSaveError(describeError(e));
        } finally { setIsDeleting(false); setDeleteId(null); }
    };

    // ── Vues de détail ────────────────────────────────────────────────────

    const isInModelEditor = section === 'models' && (isCreating || !!editingId);
    const isInExplorer = section === 'models' && exploring && !isInModelEditor;

    const groupes = grouperParAdaptateur(aiModels, providers);

    const FilAriane: React.FC<{ label: string }> = ({ label }) => (
        <button
            onClick={backToList}
            className="flex items-center gap-1 text-xs font-semibold text-second hover:text-texte transition-colors mb-4"
        >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Retour</span>
            <span className="text-second mx-1">/</span>
            <span className="text-texte font-semibold truncate">{label}</span>
        </button>
    );

    /** Le menu d'un modèle, rangé sous son adaptateur (SPEC §5.3). */
    /** Un menu de modèles : ceux de texte pour écrire, ceux d'image pour illustrer — jamais les deux. */
    const SelecteurModele: React.FC<{
        value: string;
        onChange: (id: string) => void;
        disabled?: boolean;
        vide: string;
        sortie?: 'texte' | 'image';
    }> = ({ value, onChange, disabled, vide, sortie = 'texte' }) => (
        <select
            value={value}
            disabled={disabled}
            onChange={e => onChange(e.target.value)}
            className={`${CHAMP} cursor-pointer`}
        >
            <option value="">{vide}</option>
            {groupes.map(g => ({ ...g, models: g.models.filter(m => (m.sortie ?? 'texte') === sortie) }))
                .filter(g => g.models.length > 0).map(g => (
                <optgroup key={g.id} label={g.label}>
                    {g.models.map(m => (
                        <option key={m.id} value={m.id}>{m.name} · {m.apiCode}</option>
                    ))}
                </optgroup>
            ))}
        </select>
    );

    return (
        <div className="flex-1 overflow-y-auto">
            {/* Pratique et Console : une zone de travail de 770 px au plus, alignée sur la liste
                (retours du 28/11, §2.2). La rédaction IA garde la largeur de ses catalogues. */}
            <div className={ETROITES.includes(section) ? 'flex max-w-[770px] flex-col gap-5 px-4 py-5 md:px-10 md:py-6' : ecran('liste')}>
                {section !== 'personas' && (
                    <header className={ETROITES.includes(section) ? '' : 'mb-5'}>
                        <h2 className={`${CLASSES_TITRE_ZONE}`}>{settingsSectionLabel(section)}</h2>
                        <p className="font-charte text-secondaire text-second">{settingsSectionSousTitre(section)}</p>
                    </header>
                )}

                {/* ─── MODÈLES IA — catalogue ─── */}
                {section === 'models' && !isInModelEditor && !isInExplorer && (
                    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-6 items-start animate-fade-in">
                        <div className="space-y-6">
                            <VeilleModeles
                                propositions={propositions}
                                etat={veille?.etat ?? null}
                                providers={providers}
                                enCours={veilleEnCours}
                                erreur={veilleErreur}
                                ficheDe={ficheDe}
                                onMettreAJour={mettreAJourDepuisVeille}
                                onIgnorer={p => void ignorerProposition(p)}
                                onVerifier={() => void verifierMaintenant()}
                            />

                            <p className="text-sm leading-relaxed text-second max-w-3xl">
                                Rangés par adaptateur — celui qui reçoit l'appel. Un même modèle peut être joignable
                                chez plusieurs d'entre eux, avec un code différent et un prix différent.
                            </p>

                            {groupes.map(groupe => {
                                const cle = providers.find(p => p.id === groupe.id);
                                // Un adaptateur sans clé ET sans modèle n'est pas un choix
                                // qu'on hésite à faire : c'est du bruit. Il reste dans
                                // Console › Connexions, qui est sa place.
                                if (!cle?.configured && groupe.models.length === 0) return null;
                                return (
                                    <div key={groupe.id}>
                                        <EnTeteGroupe
                                            titre={groupe.label}
                                            detail={groupe.models.length === 0
                                                ? 'aucun modèle'
                                                : `${groupe.models.length} modèle${groupe.models.length > 1 ? 's' : ''}`}
                                            droite={
                                                <span className={`shrink-0 px-1.5 py-0.5 rounded-full text-micro font-semibold border ${
                                                    cle?.configured
                                                        ? 'bg-succes/10 text-succes border-succes/30'
                                                        : 'bg-fond text-texte border-bord   '
                                                }`}>
                                                    {cle?.configured ? cle.hint : 'Aucune clé'}
                                                </span>
                                            }
                                        />

                                        {groupe.models.length === 0 ? (
                                            <p className="text-xs italic text-second leading-relaxed">
                                                Aucun modèle sur cet adaptateur. Posez sa clé, puis testez un code avant de l'enregistrer.
                                            </p>
                                        ) : (
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                {groupe.models.map(m => {
                                                    // L'actif se reconnaît à son IDENTIFIANT : comparer le code
                                                    // d'API laissait le badge éteint et écrivait un code là où
                                                    // l'application attend un id.
                                                    const isActive = m.id === activeModelId;
                                                    return (
                                                        <div
                                                            key={m.id}
                                                            className={`p-4 rounded-xl border transition-all ${
                                                                isActive
                                                                    ? 'bg-fond border-marque'
                                                                    : 'bg-surface border-bord'
                                                            }`}
                                                        >
                                                            <div className="flex items-center justify-between gap-2 mb-1">
                                                                <h3 className="font-semibold text-sm text-texte truncate">{m.name}</h3>
                                                                {m.sortie === 'image' && <Etiquette as="span" forme="pastille" className="ml-auto">Image</Etiquette>}
                                                                {m.vendor && (
                                                                    <span className="shrink-0 text-micro bg-bas text-second border border-bord px-1.5 py-0.5 rounded-full font-bold whitespace-nowrap">
                                                                        {m.vendor}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <p className="text-xs text-second font-mono truncate opacity-70 mb-2">{m.apiCode}</p>
                                                            <div className="flex items-center gap-2">
                                                                {/* Un modèle d'image n'est pas le modèle actif : son défaut se règle dans la famille Illustrer. */}
                                                                {m.sortie === 'image' ? null : isActive ? (
                                                                    <span className="flex items-center gap-1 text-micro font-bold px-2 py-1 rounded-lg bg-marque text-sur-marque">
                                                                        <CheckCircle2 className="w-3 h-3" />
                                                                        Défaut
                                                                    </span>
                                                                ) : (
                                                                    <Bouton
                                                                        onClick={() => onActiveModelChange(m.id)}
                                                                        taille="petit">
                                                                        Définir par défaut
                                                                    </Bouton>
                                                                )}
                                                                <Bouton
                                                                    onClick={() => handleEditModel(m)}
                                                                    className="ml-auto" taille="petit">
                                                                    Modifier
                                                                </Bouton>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <button
                                    onClick={() => handleCreateModel()}
                                    className="flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-bord text-second hover:border-marque hover:text-texte text-sm font-bold transition-colors"
                                >
                                    <Plus className="w-3.5 h-3.5" />
                                    Ajouter un modèle
                                </button>
                                <button
                                    onClick={ouvrirExplorateur}
                                    className="flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-bord text-second hover:border-marque hover:text-texte text-sm font-bold transition-colors"
                                >
                                    <Compass className="w-3.5 h-3.5" />
                                    Explorer les catalogues
                                </button>
                            </div>

                            <p className="text-micro text-second leading-relaxed px-1">
                                Le modèle marqué <strong>« Défaut »</strong> sert aux actions qui n'ont pas de réglage
                                propre. Modifiable aussi depuis le sélecteur en haut de l'application.
                            </p>
                        </div>

                        {/* Testeur */}
                        <div className="rounded-xl border border-bord bg-fond/40 p-4 space-y-3">
                            <Etiquette forme="entete" avecIcone>
                                <FlaskConical className="w-3 h-3" />
                                Tester un code API
                            </Etiquette>
                            <p className="text-micro text-second leading-relaxed">
                                Vérifie si un modèle répond, chez l'adaptateur choisi. Requête mini, ~1 token de coût.
                            </p>
                            <select
                                value={testProvider}
                                onChange={e => { setTestProvider(e.target.value); setTestStatus('idle'); setTestResult(null); }}
                                className={`${CHAMP} font-semibold cursor-pointer`}
                            >
                                {providers.filter(p => !p.service).map(p => (
                                    <option key={p.id} value={p.id}>{p.label}</option>
                                ))}
                            </select>
                            <div className="flex items-stretch gap-1.5">
                                <input {...SANS_SUGGESTION}
                                    type="text"
                                    value={testApiCode}
                                    onChange={e => {
                                        setTestApiCode(e.target.value);
                                        if (testStatus !== 'idle' && testStatus !== 'testing') {
                                            setTestStatus('idle');
                                            setTestResult(null);
                                        }
                                    }}
                                    onKeyDown={e => { if (e.key === 'Enter' && testApiCode.trim()) handleTestModel(); }}
                                    placeholder="ex : anthropic/claude-opus-4.7"
                                    disabled={testStatus === 'testing'}
                                    className={`${CHAMP} flex-1 min-w-0 font-mono placeholder:text-second`}
                                />
                                <Bouton
                                    onClick={handleTestModel}
                                    disabled={!testApiCode.trim() || testStatus === 'testing'}
                                    intention="principale">
                                    {testStatus === 'testing'
                                        ? <EnCours label="Test…" />
                                        : <><FlaskConical className="w-3.5 h-3.5" /> Tester</>}
                                </Bouton>
                            </div>

                            {testStatus === 'success' && testResult && (
                                <div className="rounded-lg border border-succes/30 bg-succes/10 p-3 space-y-2">
                                    <p className="text-xs font-bold text-succes">
                                        Disponible
                                        {typeof testResult.latencyMs === 'number' && (
                                            <span className="ml-1.5 font-normal opacity-70">· {testResult.latencyMs} ms</span>
                                        )}
                                    </p>
                                    {testResult.sample && (
                                        <p className="text-micro text-succes/80 break-words">« {testResult.sample} »</p>
                                    )}
                                    <Bouton
                                        onClick={handlePrefillFromTest}
                                        className="w-full" taille="petit" intention="principale" ton="succes">
                                        Pré-remplir et créer le modèle
                                    </Bouton>
                                </div>
                            )}

                            {testStatus === 'error' && testResult && (
                                <div className="rounded-lg border border-erreur/30 bg-erreur/10 p-3 flex items-start gap-2">
                                    <AlertCircle className="w-3.5 h-3.5 text-erreur shrink-0 mt-0.5" />
                                    <div className="min-w-0">
                                        <p className="text-xs font-bold text-erreur">
                                            Indisponible
                                            {typeof testResult.latencyMs === 'number' && (
                                                <span className="ml-1.5 font-normal opacity-70">· {testResult.latencyMs} ms</span>
                                            )}
                                        </p>
                                        {testResult.error && (
                                            <p className="text-micro text-erreur/80 mt-0.5 break-words">{testResult.error}</p>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* ─── MODÈLES IA — explorateur du catalogue ─── */}
                {isInExplorer && (() => {
                    const terme = recherche.trim().toLowerCase();
                    const tous = catalogue ?? [];
                    // Tolérant à une réponse d'une version antérieure (cache, proxy) :
                    // un champ manquant vide la sélection, il ne casse pas l'écran.
                    const courteListe = tous.filter(m => m.selection === true);
                    const base = vueCatalogue === 'selection' && courteListe.length ? courteListe : tous;
                    const filtres = base.filter(m =>
                        !terme || m.id.toLowerCase().includes(terme) || m.name.toLowerCase().includes(terme)
                    );
                    const trie = [...filtres].sort((a, b) => {
                        if (tri === 'nom') return a.name.localeCompare(b.name, 'fr');
                        // Le plus récent d'abord : c'est là que se lisent les nouvelles versions.
                        if (tri === 'recent') return (b.creeLe ?? 0) - (a.creeLe ?? 0);
                        if (tri === 'prix') return (a.completionPrice ?? 1e9) - (b.completionPrice ?? 1e9);
                        if (tri === 'ecriture') return (b.ecriture ?? -1) - (a.ecriture ?? -1);
                        // Le slop est le seul axe où le plus bas gagne ; les non mesurés en fin de liste.
                        if (tri === 'slop') return (a.slop ?? 1e9) - (b.slop ?? 1e9);
                        return (b.intelligence ?? -1) - (a.intelligence ?? -1);
                    });
                    // La courte liste tient à l'écran ; le catalogue entier, non.
                    const PLAFOND = vueCatalogue === 'selection' ? trie.length : 60;
                    const visibles = trie.slice(0, PLAFOND);
                    const prix = (v: number | null) => (v === null ? '—' : v === 0 ? 'gratuit' : `${v.toFixed(2)}`);
                    const note = (v: number | null, chiffres = 1) =>
                        v === null ? null : v.toFixed(chiffres);

                    const ONGLET = (actif: boolean) =>
                        `px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                            actif
                                ? 'bg-marque text-sur-marque'
                                : 'text-second hover:bg-survole'
                        }`;
                    const TH = `${CLASSES_SURTITRE} px-3 py-2 whitespace-nowrap`;

                    return (
                        <div className="animate-fade-in">
                            <FilAriane label="Catalogue des modèles" />

                            <ControleSegmente
                                valeur={sourceCatalogue}
                                onChange={changerSource}
                                libelle="Adaptateur dont lire la liste"
                                className="mb-4"
                                options={SOURCES_EXPLORATEUR.map(o => ({ valeur: o.valeur, libelle: o.libelle }))}
                            />

                            {sourceCatalogue === 'openrouter' && (
                                <p className="text-sm leading-relaxed text-second max-w-3xl mb-1">
                                    Deux sources croisées : OpenRouter pour le prix, le contexte et les indices
                                    d'Artificial Analysis ; EQ-Bench pour la qualité d'écriture.
                                </p>
                            )}
                            {sourceCatalogue === 'anthropic' && (
                                <p className="text-sm leading-relaxed text-second max-w-3xl mb-1">
                                    Les modèles que votre compte Anthropic peut appeler, lus avec votre clé. Le code
                                    affiché est celui que l'adaptateur Anthropic attend ; prix et notes sont ceux du
                                    même modèle chez OpenRouter, à titre indicatif — votre facture est celle
                                    d'Anthropic.
                                </p>
                            )}
                            {sourceCatalogue === 'onemin' && (
                                <p className="text-sm leading-relaxed text-second max-w-3xl mb-1">
                                    La liste que 1min.ai sert à son propre site. Elle n'est pas documentée : lue au
                                    mieux, elle peut cesser de répondre sans préavis. 1min.ai facture en crédits ;
                                    les prix affichés sont ceux du même modèle chez OpenRouter, pour comparer, pas
                                    pour compter.
                                </p>
                            )}
                            <p className="text-xs leading-relaxed text-second max-w-3xl mb-4">
                                Les indices d'Artificial Analysis mesurent le raisonnement, le code et la capacité
                                d'agent — aucune tâche de votre flux. EQ-Bench juge de la prose, en anglais et sur
                                de la fiction : c'est un indice de votre voix, pas une mesure. Ils réduisent le
                                champ ; le modèle qui écrit le mieux votre français se décide en le lisant.
                            </p>

                            {catalogue && !catalogueEtat.reference && (
                                <p className="text-xs text-second mb-3">
                                    La référence OpenRouter n'a pas répondu : la liste est complète, mais sans prix
                                    ni notes.
                                </p>
                            )}

                            {catalogueErreur && (
                                <p className="text-xs font-semibold text-erreur flex items-center gap-1.5 mb-3">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {catalogueErreur}
                                </p>
                            )}

                            {catalogue && catalogueEtat.reference && !catalogueEtat.ecriture && (
                                <p className="text-xs text-second mb-3">
                                    Notes d'écriture indisponibles ({catalogueEtat.ecritureRaison ?? 'raison inconnue'}) :
                                    EQ-Bench n'est pas une API publiée, sa forme peut changer sans préavis. La sélection
                                    en dépend — le catalogue entier reste lisible.
                                </p>
                            )}
                            {catalogue && catalogueEtat.reference && !catalogueEtat.benchmarks && (
                                <p className="text-xs text-second mb-3">
                                    {catalogueEtat.raison === 'clé absente'
                                        ? "Indices d'Artificial Analysis indisponibles : aucune clé OpenRouter posée."
                                        : "Indices d'Artificial Analysis indisponibles : OpenRouter a refusé la requête (quota, sans doute)."}
                                </p>
                            )}

                            {catalogue && courteListe.length > 0 && (
                                <div className="flex items-center gap-1 p-1 mb-3 rounded-xl bg-fond w-fit">
                                    <button onClick={() => { setVueCatalogue('selection'); setTri('prix'); }} className={ONGLET(vueCatalogue === 'selection')}>
                                        La sélection · {courteListe.length}
                                    </button>
                                    <button onClick={() => setVueCatalogue('tout')} className={ONGLET(vueCatalogue === 'tout')}>
                                        Tout le catalogue · {tous.length}
                                    </button>
                                </div>
                            )}

                            {vueCatalogue === 'selection' && courteListe.length > 0 && (
                                <p className="text-xs leading-relaxed text-second max-w-3xl mb-3 pl-3 border-l-2 border-bord">
                                    Vous n'utiliserez jamais quarante modèles. Cette liste garde, par palier de prix,
                                    ceux qui écrivent le mieux — au plus trois par fabricant, une seule variante par
                                    modèle, et rien qui soit battu sur tous les tableaux par moins cher que lui.
                                    Chaque ligne répond donc à une question que les autres ne posent pas.
                                </p>
                            )}

                            <div className="flex flex-col sm:flex-row gap-2 mb-3">
                                <div className="relative flex-1 min-w-0">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-second" />
                                    <input {...SANS_SUGGESTION}
                                        type="text"
                                        value={recherche}
                                        onChange={e => setRecherche(e.target.value)}
                                        placeholder="Chercher un modèle ou un fabricant…"
                                        className={`${CHAMP} pl-8`}
                                    />
                                </div>
                                <select
                                    value={tri}
                                    onChange={e => setTri(e.target.value as any)}
                                    className={`${CHAMP} sm:w-60 cursor-pointer`}
                                >
                                    <option value="prix">Trier par prix de sortie</option>
                                    <option value="ecriture">Trier par note d'écriture</option>
                                    <option value="slop">Trier par tournures d'IA</option>
                                    <option value="intelligence">Trier par indice d'intelligence</option>
                                    <option value="recent">Trier par date de sortie</option>
                                    <option value="nom">Trier par nom</option>
                                </select>
                            </div>

                            {catalogueCharge && (
                                <Patience
                                    titre="Lecture du catalogue"
                                    detail={SOURCES_EXPLORATEUR.find(o => o.valeur === sourceCatalogue)?.lecture}
                                />
                            )}

                            {catalogue && (
                                <>
                                    <div className="rounded-xl border border-bord bg-surface overflow-hidden">
                                        <div className="overflow-x-auto">
                                            <table className="min-w-full text-sm">
                                                <thead className="bg-fond border-b border-bord">
                                                    <tr>
                                                        <th className={`${TH} text-left min-w-[17rem]`}>Modèle</th>
                                                        <th className={`${TH} text-right`}>
                                                            {sourceCatalogue === 'openrouter' ? 'Entrée → sortie $/M' : 'Prix OpenRouter $/M'}
                                                        </th>
                                                        <th className={`${TH} text-right`}>Contexte</th>
                                                        <th className={`${TH} text-right`}>Écriture</th>
                                                        <th className={`${TH} text-right`}>Tournures d'IA</th>
                                                        <th className={`${TH} text-right`}>Consignes</th>
                                                        <th className={`${TH} text-right`}>Intelligence</th>
                                                        <th className="w-24 px-3 py-2" aria-hidden="true" />
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-bord">
                                                    {visibles.map(m => {
                                                        const correspondants = modelesCorrespondants(m.id);
                                                        // Déjà là, c'est déjà là SUR CET ADAPTATEUR : le même
                                                        // modèle chez 1min.ai n'empêche pas de l'ajouter en direct.
                                                        const ici = correspondants.some(x => x.provider === sourceCatalogue);
                                                        // Sans mesures (aucun correspondant dans la référence),
                                                        // « Actualiser » effacerait les forces au lieu de les réécrire.
                                                        const mesure = sourceCatalogue === 'openrouter' || !!m.reference;
                                                        return (
                                                        <tr key={m.id} className="hover:bg-survole/40 transition-colors">
                                                            <td className="px-3 py-2">
                                                                <div className="flex items-center gap-2 flex-wrap">
                                                                    <p className="font-semibold text-sm text-texte">{m.name}</p>
                                                                    {m.palierLibelle && vueCatalogue === 'tout' && (
                                                                        <Etiquette as="span" forme="pastille">
                                                                            sélection · {m.palierLibelle}
                                                                        </Etiquette>
                                                                    )}
                                                                    {m.sortie === 'image' && (
                                                                        <Etiquette as="span" forme="pastille">Image</Etiquette>
                                                                    )}
                                                                </div>
                                                                <p className="font-mono text-micro text-second">{m.id}</p>
                                                                {m.reference && (
                                                                    <p className="text-micro text-second">
                                                                        Mesures de <span className="font-mono">{m.reference}</span>
                                                                    </p>
                                                                )}
                                                                {(m.forces ?? []).length > 0 && (
                                                                    <p className="text-micro text-second mt-0.5">
                                                                        Fort en : {(m.forces ?? []).join(', ')}
                                                                    </p>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2 text-right whitespace-nowrap text-xs text-second">
                                                                {m.completionPrice === 0 && m.promptPrice === 0
                                                                    ? 'gratuit'
                                                                    : m.completionPrice === null && m.promptPrice === null
                                                                        ? '—'
                                                                        : `${prix(m.promptPrice)} → ${prix(m.completionPrice)}`}
                                                            </td>
                                                            <td className="px-3 py-2 text-right whitespace-nowrap text-xs text-second">
                                                                {m.contextLength ? `${Math.round(m.contextLength / 1000)}k` : '—'}
                                                            </td>
                                                            <td className="px-3 py-2 text-right whitespace-nowrap">
                                                                {note(m.ecriture, 2) === null ? (
                                                                    <span className="text-xs text-second">—</span>
                                                                ) : (
                                                                    <span className="text-xs font-bold text-texte">{note(m.ecriture, 2)}</span>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2 text-right whitespace-nowrap">
                                                                {m.slop === null ? (
                                                                    <span className="text-xs text-second">—</span>
                                                                ) : (
                                                                    <span className={`text-xs font-bold ${
                                                                        m.slop <= 13 ? 'text-succes'
                                                                            : m.slop <= 22 ? 'text-texte'
                                                                            : 'text-alerte'
                                                                    }`}>
                                                                        {note(m.slop)}
                                                                    </span>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2 text-right whitespace-nowrap text-xs text-second">
                                                                {note(m.suivi, 1) ?? '—'}
                                                            </td>
                                                            <td className="px-3 py-2 text-right whitespace-nowrap">
                                                                {m.intelligence === null ? (
                                                                    <span className="text-xs text-second">—</span>
                                                                ) : (
                                                                    <span className="text-xs text-second">{m.intelligence.toFixed(1)}</span>
                                                                )}
                                                            </td>
                                                            <td className="px-3 py-2 text-right">
                                                                <div className="flex flex-col items-end gap-1">
                                                                    {correspondants.length > 0 && mesure && (
                                                                        <Bouton
                                                                            onClick={() => void rafraichirDepuisCatalogue(m)}
                                                                            disabled={majEnCours === m.id}
                                                                            title="Réécrire coût, qualité de rédaction et forces d'après les mesures"
                                                                            taille="petit">
                                                                            {majEnCours === m.id
                                                                                ? <EnCours label="Mise à jour…" taille="xs" />
                                                                                : <><RefreshCw className="w-3 h-3" /> Actualiser</>}
                                                                        </Bouton>
                                                                    )}
                                                                    {!ici && (
                                                                        <Bouton
                                                                            onClick={() => ajouterDepuisCatalogue(m)}
                                                                            taille="petit">
                                                                            Ajouter
                                                                        </Bouton>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>

                                    {/* Une colonne dont on ignore le sens ne sert à rien. */}
                                    <p className="mt-3 px-1 text-micro leading-relaxed text-second max-w-3xl">
                                        <strong className="font-semibold">Écriture</strong> et <strong className="font-semibold">Consignes</strong> : sur 20, plus haut est meilleur.{' '}
                                        <strong className="font-semibold">Tournures d'IA</strong> : densité des formules toutes faites — <em>plus bas est meilleur</em>, et c'est
                                        la colonne la plus parlante pour la voix.
                                    </p>

                                    {/* Aucun plafond silencieux : ce qui n'est pas montré est annoncé. */}
                                    <p className="mt-1 px-1 text-micro text-second">
                                        {trie.length > PLAFOND
                                            ? `${PLAFOND} modèles affichés sur ${trie.length} correspondants — affinez la recherche.`
                                            : `${trie.length} modèle${trie.length > 1 ? 's' : ''} affiché${trie.length > 1 ? 's' : ''}.`}
                                    </p>
                                </>
                            )}
                        </div>
                    );
                })()}

                {/* ─── MODÈLES IA — éditeur ─── */}
                {isInModelEditor && (
                    <div className="max-w-3xl animate-fade-in">
                        <FilAriane label={isCreating ? 'Nouveau modèle' : 'Modifier le modèle'} />

                        <div className="space-y-4">
                            {editingId && (
                                <div className="flex justify-end">
                                    <Bouton
                                        onClick={() => setDeleteId(editingId)}
                                        taille="petit" intention="discrete" ton="erreur">
                                        <Trash2 className="w-3.5 h-3.5" />
                                        Supprimer
                                    </Bouton>
                                </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <Etiquette as="label" className="mb-1">Nom commercial</Etiquette>
                                    <input {...SANS_SUGGESTION}
                                        type="text"
                                        value={editModel.name || ''}
                                        onChange={e => setEditModel({ ...editModel, name: e.target.value })}
                                        className={`${CHAMP} font-semibold placeholder:text-second`}
                                        placeholder="Ex : GPT-5.2 Pro"
                                    />
                                </div>

                                <div>
                                    <Etiquette as="label" className="mb-1">Code API</Etiquette>
                                    <input {...SANS_SUGGESTION}
                                        type="text"
                                        value={editModel.apiCode || ''}
                                        onChange={e => setEditModel({ ...editModel, apiCode: e.target.value })}
                                        className={`${CHAMP} font-mono`}
                                        placeholder="ex : anthropic/claude-opus-4.7"
                                    />
                                </div>

                                {/*
                                    Deux notions distinctes (SPEC §5.3), longtemps confondues dans ce
                                    formulaire : l'ADAPTATEUR décide par où passe l'appel, le FABRICANT
                                    ne sert qu'à l'affichage.
                                */}
                                <div>
                                    <Etiquette as="label" className="mb-1">Adaptateur</Etiquette>
                                    <select
                                        value={editModel.provider || 'onemin'}
                                        onChange={e => setEditModel({ ...editModel, provider: e.target.value })}
                                        className={`${CHAMP} cursor-pointer`}
                                    >
                                        {providers.filter(p => !p.service).map(p => (
                                            <option key={p.id} value={p.id}>{p.label}</option>
                                        ))}
                                        {/* Une valeur héritée qui ne correspond à aucun adaptateur connu
                                            reste visible plutôt que d'être remplacée en silence. */}
                                        {editModel.provider && !providers.some(p => p.id === editModel.provider) && (
                                            <option value={editModel.provider}>{editModel.provider} (inconnu)</option>
                                        )}
                                    </select>
                                    <p className="mt-1.5 text-micro text-second">
                                        Par où passe l'appel. Sa clé se pose dans Console › Connexions.
                                    </p>
                                </div>

                                <div>
                                    <Etiquette as="span" className="mb-1">Sortie</Etiquette>
                                    <ControleSegmente<'texte' | 'image'>
                                        libelle="Sortie du modèle"
                                        valeur={editModel.sortie ?? 'texte'}
                                        onChange={sortie => setEditModel({ ...editModel, sortie })}
                                        options={[{ valeur: 'texte', libelle: 'Texte' }, { valeur: 'image', libelle: 'Image' }]}
                                    />
                                    <p className="mt-1.5 text-micro text-second">
                                        {editModel.sortie === 'image'
                                            ? 'Il illustre les Reels expliqués, et ne passe que par OpenRouter.'
                                            : 'Il écrit : les actions du flux éditorial le proposent.'}
                                    </p>
                                </div>

                                <div>
                                    <Etiquette as="label" className="mb-1">Fabricant</Etiquette>
                                    <input {...SANS_SUGGESTION}
                                        type="text"
                                        value={editModel.vendor || ''}
                                        onChange={e => setEditModel({ ...editModel, vendor: e.target.value })}
                                        className={CHAMP}
                                        placeholder="ex : Anthropic"
                                    />
                                </div>

                                <div>
                                    <Etiquette as="label" className="mb-1">Coût / Crédits</Etiquette>
                                    <select
                                        value={editModel.cost || 'medium'}
                                        onChange={e => setEditModel({ ...editModel, cost: e.target.value as any })}
                                        className={`${CHAMP} cursor-pointer`}
                                    >
                                        <option value="low">Faible</option>
                                        <option value="low_medium">Moyen-faible</option>
                                        <option value="medium">Moyen</option>
                                        <option value="high">Élevé</option>
                                        <option value="very_high">Très élevé (Premium)</option>
                                    </select>
                                </div>

                                <div>
                                    <Etiquette as="label" className="mb-1">Qualité rédaction (1-5)</Etiquette>
                                    <div className="flex gap-1.5 p-2 bg-fond border border-bord rounded-lg">
                                        {[1, 2, 3, 4, 5].map(v => (
                                            <button
                                                key={v}
                                                onClick={() => setEditModel({ ...editModel, textQuality: v })}
                                                className={`flex-1 h-8 rounded-md text-sm font-bold transition-colors ${
                                                    editModel.textQuality === v
                                                        ? 'bg-marque text-sur-marque shadow-xs'
                                                        : 'hover:bg-actif text-texte'
                                                }`}
                                            >
                                                {v}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div>
                                <Etiquette as="label" className="mb-1">Forces &amp; cas d'usage</Etiquette>
                                <textarea {...SANS_SUGGESTION}
                                    value={editModel.strengths || ''}
                                    onChange={e => setEditModel({ ...editModel, strengths: e.target.value })}
                                    /* Assez haut pour le profil rempli depuis le catalogue : mesures,
                                       prix, familles et date tiennent sans qu'on ait à faire défiler. */
                                    className={`${CHAMP} resize-y min-h-[200px] leading-relaxed`}
                                    placeholder="Ex : Excelle dans la structure longue et l'analyse…"
                                />
                            </div>

                            <div className="flex items-center justify-end gap-3 pt-2">
                                {saveError && (
                                    <div className="flex items-start gap-2 flex-1 min-w-0 text-xs text-erreur bg-erreur/10 border border-erreur/30 rounded-lg px-3 py-2">
                                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                        <span className="min-w-0 break-words">
                                            <strong className="font-bold">Échec de l'enregistrement.</strong> {saveError}
                                        </span>
                                    </div>
                                )}
                                {!saveError && saveSuccess && (
                                    <div className="flex items-center gap-2 flex-1 min-w-0 text-xs text-succes">
                                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                        <span>Enregistré.</span>
                                    </div>
                                )}
                                <Bouton
                                    onClick={handleSaveModel}
                                    disabled={isSaving || !(editModel.name || '').trim()}
                                    intention="principale" posee>
                                    {isSaving
                                        ? <EnCours label={isCreating ? 'Création…' : 'Enregistrement…'} />
                                        : <><Save className="w-3.5 h-3.5" /> {isCreating ? 'Créer' : 'Enregistrer'}</>}
                                </Bouton>
                            </div>
                        </div>
                    </div>
                )}

                {/* ─── MODÈLE PAR ACTION ─── */}
                {section === 'presets' && (() => {
                    const nomDe = (id: string) => aiModels.find(m => m.id === id)?.name ?? 'un modèle retiré du catalogue';
                    const aPart = AI_ACTION_CATALOG.filter(a => actionModels[a.id]);
                    return (
                    <div className="space-y-6 animate-fade-in">
                        <p className="text-sm leading-relaxed text-second max-w-3xl">
                            Un modèle par famille de travail. Sans réglage, une famille qui écrit prend le modèle
                            choisi en haut de l'application, et Illustrer le premier modèle d'image du catalogue.
                            Les familles sont rangées par ce qu'elles demandent — les classements publics, eux,
                            mesurent la capacité à coder et à raisonner, ce qu'aucune de ces tâches ne réclame.
                        </p>

                        {saveError && (
                            <p className="text-xs font-semibold text-erreur flex items-center gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {saveError}
                            </p>
                        )}

                        {/*
                            Le conseil reste sous les yeux au moment où le menu s'ouvre : sur la
                            carte de la famille, pas en préambule, où il ne servirait qu'une fois.
                        */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                            {FAMILLES_MODELE.map(id => {
                                const famille = ATTENDU_FAMILLES[id];
                                if (!famille) return null;
                                const actions = AI_ACTION_CATALOG.filter(a => a.attendu === id);
                                const exceptions = actions.filter(a => actionModels[a.id]);
                                return (
                                    <Carte key={id} rythme>
                                        <div className="flex items-baseline justify-between gap-3">
                                            <span className="text-sm font-bold text-texte">{famille.titre}</span>
                                            <span className="text-micro text-right text-second">
                                                {actions.length > 0 ? actions.map(a => a.label).join(' · ') : 'Les illustrations du Reel expliqué'}
                                            </span>
                                        </div>
                                        <p className="text-xs leading-relaxed text-second">{famille.demande}</p>
                                        <p className="text-xs leading-relaxed font-semibold text-texte">→ {famille.choix}</p>
                                        <SelecteurModele
                                            sortie={sortieDeFamille(id)}
                                            value={familleModels[id] ?? ''}
                                            disabled={presetBusy === `famille:${id}`}
                                            onChange={modelId => handleFamilleModel(id, modelId)}
                                            vide={sortieDeFamille(id) === 'image' ? '— Le premier modèle d’image —' : '— Modèle de l’en-tête —'}
                                        />
                                        {exceptions.map(a => (
                                            <p key={a.id} className="flex flex-wrap items-center gap-2 text-xs text-second">
                                                <span><span className="font-semibold">{a.label}</span> suit son propre réglage : {nomDe(actionModels[a.id])}.</span>
                                                <Bouton taille="petit" intention="discrete" disabled={presetBusy === a.id}
                                                    onClick={() => void handleActionModel(a.id, '')}>
                                                    Suivre la famille
                                                </Bouton>
                                            </p>
                                        ))}
                                    </Carte>
                                );
                            })}
                        </div>

                        {/* Le réglage fin reste possible, replié : il l'emporte sur la famille, et se dit sur sa carte. */}
                        <details className="rounded-xl border border-bord bg-surface">
                            <summary className="px-4 py-3 text-sm font-semibold text-texte cursor-pointer">
                                Régler une action à part
                                {aPart.length > 0 && <span className="font-normal"> — {aPart.length} réglée{aPart.length > 1 ? 's' : ''} à part</span>}
                            </summary>
                            <div className="px-4 pb-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                                {AI_ACTION_CATALOG.map(action => (
                                    <div
                                        key={action.id}
                                        className="p-4 rounded-xl border border-bord bg-surface flex flex-col gap-3"
                                    >
                                        <div className="flex items-baseline justify-between gap-2">
                                            <span className="text-sm font-bold text-texte">{action.label}</span>
                                            <span className="text-micro text-second whitespace-nowrap">{ATTENDU_FAMILLES[action.attendu]?.titre}</span>
                                        </div>
                                        <p className="text-micro leading-relaxed text-second flex-1">
                                            {action.pourChoisir}
                                        </p>
                                        <SelecteurModele
                                            value={actionModels[action.id] ?? ''}
                                            disabled={presetBusy === action.id}
                                            onChange={id => handleActionModel(action.id, id)}
                                            vide="— Celui de sa famille —"
                                        />
                                    </div>
                                ))}
                            </div>
                        </details>
                    </div>
                    );
                })()}

                {/* ─── CONNEXIONS : les clés des fournisseurs, et le client OAuth de Google ─── */}
                {section === 'providers' && (
                    <div className="space-y-4 animate-fade-in">
                        <p className="text-sm leading-relaxed text-second max-w-3xl">
                            Une clé posée ici part au Worker et n'en revient jamais : l'application n'en affiche que
                            les quatre derniers caractères. Pour la remplacer, « Modifier la clé » : il n'y a rien à
                            relire, on en saisit une nouvelle.
                        </p>

                        {providerError && (
                            <p className="text-xs font-semibold text-erreur flex items-center gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" /> {providerError}
                            </p>
                        )}

                        {providers.length === 0 && !providerError && (
                            <Patience titre="Lecture des adaptateurs" />
                        )}

                        {/* Les clés des services, sans repli (« code ou console », 10/12/2026) : une
                            clé absente d'ici est absente, ce qui en dépend attend. */}
                        {(() => {
                            const manquent = providers.filter(p => CLES_ATTENDUES.includes(p.id) && !p.configured);
                            return manquent.length > 0 && (
                                <Avis ton="alerte">
                                    {manquent.length === 1 ? 'Une clé est à saisir' : `${manquent.length} clés sont à saisir`} : {manquent.map(p => p.label).join(', ')}.
                                    {' '}Tant qu’elle manque, ce qui en dépend attend.
                                </Avis>
                            );
                        })()}

                        {/* Une ligne par fournisseur (29/11/2026). Une clé posée ne
                            montre pas de champ : « Modifier la clé » l'ouvre. */}
                        {providers.length > 0 && (
                            <ul className="rounded-xl border border-bord bg-surface divide-y divide-bord">
                                {providers.map(p => {
                                    const ouvert = !p.configured || !!enEdition[p.id];
                                    return (
                                        <li key={p.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
                                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
                                                <h3 className="font-semibold text-sm text-texte">{p.label}</h3>
                                                {p.configured ? (
                                                    <span className="flex items-center gap-1.5 text-micro font-bold px-2 py-1 rounded-full bg-succes/10 text-succes border border-succes/30">
                                                        <CheckCircle2 className="w-3 h-3" />
                                                        {p.hint}
                                                    </span>
                                                ) : (
                                                    <span className="text-micro font-bold px-2 py-1 rounded-full bg-fond text-texte border border-bord">
                                                        Aucune clé
                                                    </span>
                                                )}
                                                {p.source === 'environnement' && (
                                                    <span className="text-micro text-second">Héritée des secrets du Worker.</span>
                                                )}
                                            </div>

                                            {ouvert ? (
                                                <form
                                                    className="flex items-center gap-2 md:w-[440px]"
                                                    onSubmit={e => { e.preventDefault(); void handleSaveKey(p.id); }}
                                                >
                                                    <input {...SANS_SUGGESTION}
                                                        type="password"
                                                        spellCheck={false}
                                                        autoFocus={!!enEdition[p.id]}
                                                        aria-label={`Clé de ${p.label}`}
                                                        value={saisies[p.id] ?? ''}
                                                        onChange={e => setSaisies(prev => ({ ...prev, [p.id]: e.target.value }))}
                                                        placeholder={p.id === 'qonto' ? 'identifiant:clé-secrète' : p.configured ? 'Nouvelle clé…' : "Clé d'API…"}
                                                        className={`${CHAMP} flex-1 min-w-0 font-mono`}
                                                    />
                                                    {p.configured && (
                                                        <Bouton
                                                            type="button" intention="discrete" className="shrink-0"
                                                            onClick={() => { setEnEdition(prev => ({ ...prev, [p.id]: false })); setSaisies(prev => ({ ...prev, [p.id]: '' })); }}>
                                                            Annuler
                                                        </Bouton>
                                                    )}
                                                    <Bouton
                                                        type="submit"
                                                        disabled={!(saisies[p.id] ?? '').trim() || providerBusy === p.id}
                                                        className="shrink-0" intention="principale">
                                                        {providerBusy === p.id
                                                            ? <EnCours label="Pose…" />
                                                            : <><Save className="w-3.5 h-3.5" /> Poser</>}
                                                    </Bouton>
                                                </form>
                                            ) : (
                                                <div className="flex items-center gap-2">
                                                    {p.source === 'base' && (
                                                        <Bouton
                                                            type="button" intention="discrete" ton="erreur"
                                                            onClick={() => handleDeleteKey(p.id)}
                                                            disabled={providerBusy === p.id}>
                                                            Effacer
                                                        </Bouton>
                                                    )}
                                                    <Bouton
                                                        type="button" intention="principale"
                                                        onClick={() => setEnEdition(prev => ({ ...prev, [p.id]: true }))}
                                                        disabled={providerBusy === p.id}>
                                                        Modifier la clé
                                                    </Bouton>
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                                <LigneClientGoogle />
                            </ul>
                        )}
                    </div>
                )}

                {/*
                    ─── PERSONAS ───

                    Plus de grille de cartes : la liste est passée dans le
                    panneau de troisième niveau. Ce qui reste ici est le détail
                    d'un rôle, dans l'ordre où le modèle le reçoit — la feuille
                    de salle d'abord, le prompt composé ensuite.
                */}
                {section === 'personas' && <RoleIA persona={persona} />}

                {/* ─── SAUVEGARDE ─── */}
                {section === 'mesures' && (
                    <div className="animate-fade-in space-y-4">
                        <div className="rounded-xl border border-bord bg-surface p-5">
                            <p className="text-sm leading-relaxed text-second">
                                Chaque appel au modèle laisse une ligne : jetons, durée, coût, issue. La colonne qui
                                décide est <strong className="font-semibold text-texte">jetons/s</strong> —
                                elle sépare un modèle qui produit trop d'un hébergeur qui produit lentement, et les deux
                                ne se corrigent pas au même endroit.
                            </p>
                            <p className="mt-2 text-micro text-second">
                                Les moyennes ne portent que sur les appels réussis. Les échecs sont comptés à part :
                                un refus rendu en trois secondes ferait passer un modèle lent pour un modèle rapide.
                            </p>
                        </div>

                        {mesuresErreur && (
                            <p className="text-xs font-semibold text-erreur">{mesuresErreur}</p>
                        )}

                        {!!demandesMcp?.lancees && (
                            <div className="rounded-xl border border-bord bg-surface p-5">
                                <div className="flex items-baseline justify-between gap-4">
                                    <span className="text-sm font-semibold text-texte">Demandes de Claude (MCP)</span>
                                    <span className="text-micro text-second">24 dernières heures</span>
                                </div>
                                <p className="mt-1 text-xs tabular-nums text-second">
                                    {demandesMcp.lancees} lancée{demandesMcp.lancees > 1 ? 's' : ''}, {demandesMcp.finies} finie{demandesMcp.finies > 1 ? 's' : ''},{' '}
                                    <span className={demandesMcp.echouees ? 'text-erreur font-semibold' : ''}>
                                        {demandesMcp.echouees} échouée{demandesMcp.echouees > 1 ? 's' : ''}
                                    </span>
                                    {demandesMcp.enCours ? `, ${demandesMcp.enCours} en cours` : ''}.
                                    {' '}Une demande échouée ou perdue n'a pas toujours de ligne dans la table ci-dessous : elle se compte ici.
                                </p>
                            </div>
                        )}

                        {!mesures && !mesuresErreur && (
                            <div className="px-1"><EnCours label="Lecture des mesures…" /></div>
                        )}

                        {mesures?.length === 0 && (
                            <div className="rounded-xl border border-dashed border-bord p-8 text-center">
                                <p className="text-sm text-second">
                                    Aucun appel mesuré pour l'instant.
                                </p>
                                <p className="mt-1 text-micro text-second">
                                    La mesure commence au premier appel suivant le déploiement — rien n'est reconstitué
                                    rétroactivement.
                                </p>
                            </div>
                        )}

                        {!!mesures?.length && (
                            <div className="rounded-xl border border-bord bg-surface overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead>
                                        <tr className="border-b border-bord text-left">
                                            <th className="px-4 py-3 font-semibold text-texte">Action</th>
                                            <th className="px-3 py-3 font-semibold text-right text-texte">Appels</th>
                                            <th className="px-3 py-3 font-semibold text-right text-texte">Entrée</th>
                                            <th className="px-3 py-3 font-semibold text-right text-texte">Sortie</th>
                                            <th className="px-3 py-3 font-semibold text-right text-texte">Durée</th>
                                            <th className="px-3 py-3 font-semibold text-right text-texte">Jetons/s</th>
                                            <th className="px-3 py-3 font-semibold text-right text-texte">Coût</th>
                                            <th className="px-4 py-3 font-semibold text-right text-texte">Échecs</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {mesures.map((m, i) => (
                                            <tr
                                                key={`${m.action}-${m.format}-${m.modelLabel}-${i}`}
                                                className="border-b border-bord/50 last:border-0"
                                            >
                                                <td className="px-4 py-3">
                                                    <div className="font-semibold text-texte">
                                                        {m.action ?? 'sans action'}
                                                    </div>
                                                    <div className="text-micro text-second">
                                                        {m.format ?? 'tous formats'} · {m.modelLabel}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums text-second">
                                                    {m.appels}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums text-second">
                                                    {entier(m.entreeMoy)}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums text-second">
                                                    {entier(m.sortieMoy)}
                                                    {m.sortieMax !== null && (
                                                        <span className="ml-1 text-micro text-second">
                                                            max {entier(m.sortieMax)}
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums text-second">
                                                    {duree(m.dureeMoyMs)}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums font-semibold text-texte">
                                                    {m.jetonsParSeconde === null ? '—' : decimal(m.jetonsParSeconde)}
                                                </td>
                                                <td className="px-3 py-3 text-right tabular-nums text-second">
                                                    {dollars(m.coutTotal)}
                                                </td>
                                                <td className="px-4 py-3 text-right tabular-nums">
                                                    {m.echecs === 0
                                                        ? <span className="text-second">0</span>
                                                        : <span className="font-semibold text-erreur">{m.echecs}</span>}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {section === 'quotas' && (
                    <div className="animate-fade-in space-y-4 max-w-3xl">
                        <CreditOpenRouter solde={solde} erreur={soldeErreur} />

                        <div className="rounded-xl border border-bord bg-surface p-5">
                            <p className="text-sm leading-relaxed text-second">
                                La consommation depuis <strong className="font-semibold text-texte">00:00 UTC</strong>,
                                face aux plafonds du plan gratuit. L'heure compte : les compteurs de Cloudflare se
                                remettent à zéro à minuit UTC, pas à minuit à Paris. R2, lui, compte ses opérations
                                au mois, depuis le 1<sup>er</sup> — et c'est le seul service qui facture au-delà.
                            </p>
                            <p className="mt-2 text-micro text-second">
                                Les constructions de Pages n'y figurent pas — l'API d'analytics ne les expose pas.
                                La dépense des modèles, action par action, se lit dans Coûts et durées.
                            </p>
                        </div>


                        {quotasErreur && (
                            <div className="rounded-xl border border-bord bg-surface p-5">
                                <p className="text-xs font-semibold text-erreur flex items-start gap-1.5">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                    <span>{quotasErreur}</span>
                                </p>
                            </div>
                        )}

                        {!quotas && !quotasErreur && (
                            <div className="px-1"><EnCours label="Lecture des quotas…" /></div>
                        )}

                        {quotas && (
                            <>
                                <div className="rounded-xl border border-bord bg-surface divide-y divide-bord/50">
                                    {quotas.postes.map(poste => {
                                        const part = poste.valeur === null ? null : poste.valeur / poste.seuil;
                                        const etat = etatDuPoste(part);
                                        return (
                                            <div key={poste.id} className="p-5">
                                                <div className="flex items-baseline justify-between gap-4 mb-2">
                                                    <div>
                                                        <span className="text-sm font-semibold text-texte">
                                                            {poste.libelle}
                                                        </span>
                                                        <span className="ml-2 text-micro text-second">
                                                            {poste.service} · {poste.periode === 'jour' ? 'par jour' : poste.periode === 'mois' ? 'par mois' : 'au total'}
                                                        </span>
                                                    </div>
                                                    <div className="text-xs tabular-nums text-second shrink-0">
                                                        {poste.valeur === null ? '—' : quantite(poste.valeur, poste.unite)}
                                                        <span className="text-second">
                                                            {' / '}{quantite(poste.seuil, poste.unite)}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="h-1.5 rounded-full bg-fond overflow-hidden">
                                                    {part !== null && (
                                                        <div
                                                            className={`h-full rounded-full ${TON_REMPLISSAGE[etat.ton]}`}
                                                            style={{ width: `${Math.max(Math.min(part, 1) * 100, part > 0 ? 1 : 0)}%` }}
                                                        />
                                                    )}
                                                </div>

                                                <div className={`mt-2 flex items-center gap-1.5 text-micro ${TON_TEXTE[etat.ton]}`}>
                                                    {(etat.ton === 'attention' || etat.ton === 'critique') && (
                                                        <AlertCircle className="w-3 h-3 shrink-0" />
                                                    )}
                                                    <span className="tabular-nums font-semibold">{pourcent(part)}</span>
                                                    <span>·</span>
                                                    <span>{etat.mot}</span>
                                                </div>

                                                {poste.note && (
                                                    <p className="mt-1 text-micro text-second">
                                                        {poste.note}
                                                    </p>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>

                                <p className="text-micro text-second px-1">
                                    Plafonds du plan gratuit relevés à la main dans la documentation Cloudflare
                                    {' — '}{relevesParService(quotas).map(({ services, date }) =>
                                        `${services.join(', ')} le ${new Date(date).toLocaleDateString('fr-FR')}`).join(' ; ')}
                                    {' — '}aucune API ne les expose, ils ne se mettent pas à jour tout seuls.
                                </p>
                            </>
                        )}
                    </div>
                )}

                {/* Réglages → Pratique (refonte, lot 9) : la réception du site et ses limites, puis la réservation en trois parties. */}
                {section === 'reception' && (
                    <BaseClients partie="reception"><ReservationReglages partie="gardefous" /></BaseClients>
                )}
                {section === 'types' && <ReservationReglages partie="types" />}
                {section === 'horaires' && <ReservationReglages partie="horaires" />}
                {section === 'regles' && <ReservationReglages partie="regles" />}
                {section === 'messages' && <MessagesReglages />}
                {/* Données et fonctionnement → État : la base des clients (SPEC §14.8). */}
                {section === 'etat' && <BaseClients partie="etat" />}
                {section === 'securite' && <SecuriteReglages />}
                {section === 'agenda' && <AgendaReglages />}
                {section === 'alertes' && <AlertesReglages />}

                {section === 'adresses' && <AdressesReglages />}

                {section === 'apparence' && <ChoixTheme />}

                {section === 'backup' && (
                    <div className="max-w-3xl animate-fade-in">
                        <div className="rounded-xl border border-bord bg-surface p-5 space-y-3">
                            <p className="text-sm leading-relaxed text-second">
                                Un fichier JSON de toutes vos données — contenus, séries, modèles, conversations et
                                productions IA, captures de l’Inbox et mesures, suppressions comprises. Le filet de Cloudflare ne remonte qu'à sept
                                jours ; celui-ci ne s'efface pas.
                            </p>
                            {exportError && (
                                <p className="text-xs font-semibold text-erreur">{exportError}</p>
                            )}
                            <Bouton
                                onClick={handleExport}
                                disabled={isExporting}
                                taille="petit">
                                {isExporting
                                    ? <EnCours label="Préparation…" />
                                    : <><Download className="w-3.5 h-3.5" /> Télécharger une sauvegarde</>}
                            </Bouton>
                            <p className="text-micro text-second">
                                Les clés des fournisseurs et les fichiers vidéo/image de R2 en sont exclus. Conservez une copie de vos médias.
                            </p>
                        </div>
                    </div>
                )}
            </div>

            <ConfirmModal
                isOpen={!!deleteId}
                onClose={() => setDeleteId(null)}
                onConfirm={handleConfirmDelete}
                title="Confirmer la suppression ?"
                message="Cette action est irréversible."
                isDestructive={true}
                isLoading={isDeleting}
            />
        </div>
    );
};

export default SettingsSpace;
