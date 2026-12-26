/**
 * Le vocabulaire de l'espace Réglages, partagé par le rail, les onglets
 * mobiles et l'écran lui-même — pour qu'une section ajoutée le soit à un
 * seul endroit.
 */
import { Bell, CalendarClock, Workflow, Palette, Sparkles, Plug } from 'lucide-react';
import type { AIModel } from '../../types';
import type { ProviderKeyState } from '../../services/apiService';

/**
 * Une page de Réglages : un onglet d'une rubrique, ou la rubrique entière
 * quand elle n'en a qu'un. L'adresse nomme la page (`#reglages/horaires`),
 * pour qu'un lien d'ailleurs — Aujourd'hui, le Flux, un favori — mène droit
 * au geste.
 */
export type SettingsSection =
    | 'types' | 'horaires' | 'en-ligne' | 'flux' | 'coordonnees' | 'alertes'
    | 'presets' | 'models' | 'mesures' | 'personas'
    | 'services' | 'limites' | 'securite' | 'etat' | 'recette';

export type Rubrique = 'reservations' | 'flux' | 'coordonnees' | 'alertes' | 'redaction' | 'systeme';

export type PageReglages = {
    id: SettingsSection;
    /** Le nom de l'onglet ; une rubrique d'une seule page n'en montre pas. */
    label: string;
    /** Ce que la page donne à voir, sous le titre de l'écran. */
    sousTitre: string;
    /** La page lit la base des clients : sans elle, elle n'existe pas. */
    base?: boolean;
    /** La page n'existe pas en production. */
    horsProduction?: boolean;
};

/**
 * Six rubriques en deux groupes (17/12/2026, décision de Florent : « Oui, en
 * gardant Flux ») : ce qui sert la pratique au quotidien, puis les outils.
 * Avant, quinze entrées côte à côte mêlaient un réglage de tous les jours
 * (les horaires) et un garde-fou qu'on ne touche jamais (les reçus gardés) ;
 * on cherchait la bonne porte. Une rubrique a ses onglets ; une page garde
 * son adresse, et les adresses d'avant sont reprises par `sectionDAvant`.
 */
export const RUBRIQUES: Array<{
    id: Rubrique;
    label: string;
    groupe: 'Pratique' | 'Outils';
    icon: React.ComponentType<{ className?: string }>;
    pages: PageReglages[];
}> = [
    { id: 'reservations', groupe: 'Pratique', label: 'Agenda et réservations', icon: CalendarClock, pages: [
        { id: 'types', base: true, label: 'Types', sousTitre: 'Ce que la réservation propose, dans cet ordre. Glissez une ligne pour la déplacer.' },
        { id: 'horaires', base: true, label: 'Horaires', sousTitre: 'La semaine type, et les dates d’exception à venir.' },
        { id: 'en-ligne', base: true, label: 'Réservation en ligne', sousTitre: 'Ce que luminose.fr a reçu ces dernières 24 heures. La réception se coupe en tête du Flux.' },
    ] },
    // « Flux » (15/12/2026, docs/refonte/09-vue-flux.md) : Règles et Messages fondus en une vue de ce
    // qui part seul. Depuis le 17/12/2026, les deux interrupteurs y sont en tête.
    { id: 'flux', groupe: 'Pratique', label: 'Flux', icon: Workflow, pages: [
        { id: 'flux', base: true, label: 'Flux', sousTitre: 'Chaque type de rendez-vous, de stage et de vente, du premier clic à l’après. En tête, les deux interrupteurs ; dans chaque diagramme, les textes, les délais, les canaux et ce qui est coupé. La logique, elle, ne change pas d’ici.' },
    ] },
    { id: 'coordonnees', groupe: 'Pratique', label: 'Coordonnées et habillage', icon: Palette, pages: [
        { id: 'coordonnees', base: true, label: 'Coordonnées et habillage', sousTitre: 'Ce que vos messages reprennent — IBAN, téléphone, nom des SMS, signature — et l’habillage des e-mails, avec l’aperçu.' },
    ] },
    { id: 'alertes', groupe: 'Pratique', label: 'Mes alertes', icon: Bell, pages: [
        { id: 'alertes', base: true, label: 'Mes alertes', sousTitre: 'Où vous arrivent vos alertes : votre adresse e-mail, et les appareils qui reçoivent les notifications.' },
    ] },
    { id: 'redaction', groupe: 'Outils', label: 'Rédaction IA', icon: Sparkles, pages: [
        { id: 'presets', label: 'Modèle par usage', sousTitre: 'Quel modèle sert quel travail.' },
        { id: 'models', label: 'Catalogue', sousTitre: 'Les modèles, rangés par adaptateur.' },
        { id: 'mesures', label: 'Coûts et durées', sousTitre: 'Le crédit OpenRouter, et ce que chaque action consomme, en combien de temps.' },
    ] },
    // « Services » (passation 08, 10/12/2026) : une fiche par service ; la consommation de Cloudflare
    // est dans sa fiche depuis le 17/12/2026.
    { id: 'systeme', groupe: 'Outils', label: 'Système et services', icon: Plug, pages: [
        { id: 'services', label: 'Services', sousTitre: 'Les services extérieurs dont Gestion se sert, et ce qu’il leur faut pour fonctionner : leurs accès, les références de votre compte chez eux, et leurs réglages.' },
        { id: 'limites', base: true, label: 'Limites', sousTitre: 'Les garde-fous techniques : envois par jour, abus du site, reçus gardés, essais avant l’échec. À ne toucher qu’en cas d’abus.' },
        { id: 'securite', label: 'Accès', sousTitre: 'Les clés d’accès : Touch ID à la connexion.' },
        { id: 'etat', label: 'État', sousTitre: 'La base des clients, reliée ou non.' },
        { id: 'recette', horsProduction: true, label: 'Recette', sousTitre: 'Où partent les e-mails et les SMS de la recette.' },
    ] },
];

/** Toutes les pages, dans l'ordre des rubriques. */
export const PAGES_REGLAGES: Array<PageReglages & { rubrique: Rubrique }> =
    RUBRIQUES.flatMap((r) => r.pages.map((p) => ({ ...p, rubrique: r.id })));

/** La rubrique d'une page ; les rôles d'avant (`personas`) restent rangés sous la rédaction. */
export const rubriqueDe = (section: SettingsSection): Rubrique =>
    PAGES_REGLAGES.find((p) => p.id === section)?.rubrique ?? 'redaction';

/** La page où s'ouvrent les Réglages (17/12/2026) ; sans la base des clients, la rédaction. */
export const PAGE_D_OUVERTURE: SettingsSection = 'types';
export const PAGE_SANS_BASE: SettingsSection = 'presets';

/**
 * Les pages qu'on montre ici : sans la base, celles qui la lisent n'existent
 * pas ; en production (ou tant qu'on ne sait pas), la recette non plus.
 */
export const pageVisible = (p: PageReglages, baseReliee: boolean | null, environnement: string | null) =>
    !(p.base && baseReliee === false) && !(p.horsProduction && (environnement === 'production' || environnement === null));

/**
 * Les adresses d'avant. `#reglages/reservation` mène aux types de rendez-vous ;
 * `regles` et `messages`, au Flux ; `reception` aussi, depuis que ses
 * interrupteurs y sont (17/12/2026). `personas` reste une page que l'écran sait
 * montrer, mais elle a quitté la liste : les rôles IA vivent dans Corpus → Carte.
 */
export const sectionDAvant = (valeur: string): SettingsSection | null =>
    valeur === 'reservation' ? 'types'
    : valeur === 'regles' || valeur === 'messages' || valeur === 'reception' ? 'flux'
    : valeur === 'providers' || valeur === 'adresses' || valeur === 'agenda' || valeur === 'quotas' ? 'services'
    : null;

/** La fiche qu'ouvre une adresse d'avant : `#reglages/agenda` mène à Google, `quotas` à Cloudflare. */
export const serviceDAvant = (valeur: string): string | null =>
    valeur === 'agenda' ? 'google' : valeur === 'quotas' ? 'cloudflare' : null;

export const isSettingsSection = (value: string): value is SettingsSection =>
    value === 'personas' || PAGES_REGLAGES.some(s => s.id === value);

export const settingsSectionLabel = (section: SettingsSection) =>
    RUBRIQUES.find(r => r.id === rubriqueDe(section))?.label ?? 'Réglages';

export const settingsSectionSousTitre = (section: SettingsSection) =>
    PAGES_REGLAGES.find(s => s.id === section)?.sousTitre ?? '';

/**
 * Les modèles rangés sous leur adaptateur.
 *
 * Un même modèle peut être joignable par deux chemins — Claude via 1min.ai et
 * via OpenRouter — avec un code, un prix et une disponibilité différents. Sans
 * ce regroupement, un menu affiche deux lignes identiques et le choix devient
 * un pari (SPEC §5.3).
 *
 * L'ordre suit celui des adaptateurs connus ; un `provider` orphelin (modèle
 * importé, adaptateur retiré) ferme la marche plutôt que de disparaître.
 */
export const grouperParAdaptateur = (
    models: AIModel[],
    providers: ProviderKeyState[]
): Array<{ id: string; label: string; models: AIModel[] }> => {
    const connus = providers.filter(p => !p.service).map(p => p.id);
    const presents = Array.from(new Set(models.map(m => m.provider)));
    const orphelins = presents.filter(id => !connus.includes(id));

    return [...connus, ...orphelins].map(id => ({
        id,
        label: providers.find(p => p.id === id)?.label ?? id,
        models: models.filter(m => m.provider === id),
    }));
};
