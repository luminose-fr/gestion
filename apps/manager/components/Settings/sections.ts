/**
 * Le vocabulaire de l'espace Réglages, partagé par le rail, les onglets
 * mobiles et l'écran lui-même — pour qu'une section ajoutée le soit à un
 * seul endroit.
 */
import { Bell, Link2, Mail, Cpu, Crosshair, KeyRound, Download, Gauge, Cloud, CalendarClock, CalendarCheck, SunMoon, DoorOpen, Clock, ListChecks, Database, Fingerprint } from 'lucide-react';
import type { AIModel } from '../../types';
import type { ProviderKeyState } from '../../services/apiService';

export type SettingsSection =
    | 'reception' | 'types' | 'horaires' | 'regles' | 'messages' | 'alertes' | 'agenda'
    | 'models' | 'presets' | 'mesures' | 'providers' | 'personas'
    | 'adresses' | 'etat' | 'securite' | 'quotas' | 'backup'
    | 'apparence';

/**
 * Trois groupes (refonte, lot 9 — docs/refonte/01, §3, « Réglages ») : la
 * pratique d'abord, puis la rédaction IA, puis la console. « Données et
 * fonctionnement » passait sur deux lignes et « Console » n'avait qu'une
 * entrée : les deux ont fusionné (retours du 28/11, §2.1). Les anciennes adresses (`reservation`) sont reprises
 * par `sectionDAvant`.
 */
export const SETTINGS_SECTIONS: Array<{
    id: SettingsSection;
    label: string;
    groupe: 'Pratique' | 'Rédaction IA' | 'Console';
    /** Ce que la section donne à voir, sous le titre de l'écran. */
    sousTitre: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { id: 'reception', groupe: 'Pratique', label: 'Réception du site',     sousTitre: 'Ce que luminose.fr enregistre : réservations, réponses de santé, inscriptions et paiements.', icon: DoorOpen },
    { id: 'types',     groupe: 'Pratique', label: 'Types de rendez-vous',  sousTitre: 'Ce que la réservation propose, dans cet ordre. Glissez une ligne pour la déplacer.', icon: CalendarClock },
    { id: 'horaires',  groupe: 'Pratique', label: 'Horaires habituels',    sousTitre: 'La semaine type, et les dates d’exception à venir', icon: Clock },
    { id: 'regles',    groupe: 'Pratique', label: 'Règles',                sousTitre: 'Rappels, place retenue en attendant le paiement, liste d’attente.', icon: ListChecks },
    { id: 'messages',  groupe: 'Pratique', label: 'Messages',              sousTitre: 'Ce qui part seul, et pour qui : un texte commun, des textes adaptés à un type.', icon: Mail },
    { id: 'alertes',   groupe: 'Pratique', label: 'Alertes',               sousTitre: 'Recevoir les alertes de la console en notification, sur cet appareil', icon: Bell },
    { id: 'agenda',    groupe: 'Pratique', label: 'Agenda Google',         sousTitre: 'Ce que la réservation lit et écrit dans votre agenda', icon: CalendarCheck },
    { id: 'models',    groupe: 'Rédaction IA', label: 'Modèles',            sousTitre: 'Le catalogue, rangé par adaptateur',     icon: Cpu },
    { id: 'presets',   groupe: 'Rédaction IA', label: 'Modèle par usage',   sousTitre: 'Quel modèle sert quel travail',          icon: Crosshair },
    { id: 'mesures',   groupe: 'Rédaction IA', label: 'Coûts et durées',    sousTitre: 'Ce que chaque action consomme, et en combien de temps', icon: Gauge },
    // « Connexions » (30/11/2026, demande de Florent) : les clés des fournisseurs
    // ont quitté Rédaction IA quand Qonto les a rejointes, et le client OAuth de
    // Google y est venu d'Agenda Google. L'identifiant reste `providers` : les
    // adresses d'avant mènent toujours ici.
    { id: 'providers', groupe: 'Console', label: 'Connexions', sousTitre: 'Une fiche par service : paiements, messages, site, Google Ads, Cloudflare, modèles d’IA. Les clés ne reviennent jamais', icon: KeyRound },
    // « Code ou console » (10/12/2026, demande de Florent) : ce qui vivait dans le wrangler.toml.
    { id: 'adresses',  groupe: 'Console', label: 'Site et adresses', sousTitre: 'Les pages du site, les détournements de la recette, les plafonds du serveur MCP', icon: Link2 },
    { id: 'etat',      groupe: 'Console', label: 'État',   sousTitre: 'La base des clients, reliée ou non', icon: Database },
    { id: 'securite',  groupe: 'Console', label: 'Sécurité', sousTitre: 'Les clés d’accès : Touch ID à la connexion', icon: Fingerprint },
    // « Quotas » (02/12/2026, demande de Florent) : ex-« Hébergement », depuis que le
    // crédit OpenRouter s'y lit à côté des plafonds de Cloudflare.
    { id: 'quotas',    groupe: 'Console', label: 'Quotas', sousTitre: 'Le crédit OpenRouter, et la consommation du jour face au plan gratuit Cloudflare', icon: Cloud },
    { id: 'backup',    groupe: 'Console', label: 'Export éditorial', sousTitre: 'Les contenus, les séries, le corpus : un fichier JSON', icon: Download },
    { id: 'apparence', groupe: 'Console', label: 'Apparence',               sousTitre: 'Le thème : celui de l’appareil, clair ou sombre', icon: SunMoon },
];

/**
 * Les adresses d'avant le lot 9 : `#reglages/reservation` mène aux types de
 * rendez-vous. `personas` reste une section que l'écran sait montrer (l'adresse
 * d'avant), mais elle a quitté la liste : les rôles IA vivent dans Corpus → Carte.
 */
export const sectionDAvant = (valeur: string): SettingsSection | null =>
    valeur === 'reservation' ? 'types' : null;

export const isSettingsSection = (value: string): value is SettingsSection =>
    SETTINGS_SECTIONS.some(s => s.id === value);

export const settingsSectionLabel = (section: SettingsSection) =>
    SETTINGS_SECTIONS.find(s => s.id === section)?.label ?? 'Réglages';

export const settingsSectionSousTitre = (section: SettingsSection) =>
    SETTINGS_SECTIONS.find(s => s.id === section)?.sousTitre ?? '';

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
