/**
 * Le vocabulaire de l'espace Réglages, partagé par le rail, les onglets
 * mobiles et l'écran lui-même — pour qu'une section ajoutée le soit à un
 * seul endroit.
 */
import { Bell, Cpu, Crosshair, Plug, FlaskConical, Download, Gauge, Cloud, CalendarClock, SunMoon, DoorOpen, Clock, Database, Fingerprint, Workflow } from 'lucide-react';
import type { AIModel } from '../../types';
import type { ProviderKeyState } from '../../services/apiService';

export type SettingsSection =
    | 'reception' | 'types' | 'horaires' | 'flux' | 'alertes'
    | 'models' | 'presets' | 'mesures' | 'personas'
    | 'services' | 'recette' | 'etat' | 'securite' | 'quotas' | 'backup'
    | 'apparence';

/**
 * Trois groupes (refonte, lot 9 — docs/refonte/01, §3, « Réglages ») : la
 * pratique d'abord, puis la rédaction IA, puis la console. « Données et
 * fonctionnement » passait sur deux lignes et « Console » n'avait qu'une
 * entrée : les deux ont fusionné (retours du 28/11, §2.1). « Console » devient « Gestion » le 10/12/2026
 * (règle de vocabulaire de Florent). Les anciennes adresses (`reservation`, `providers`, `adresses`,
 * `agenda`) sont reprises par `sectionDAvant`.
 */
export const SETTINGS_SECTIONS: Array<{
    id: SettingsSection;
    label: string;
    groupe: 'Pratique' | 'Rédaction IA' | 'Gestion';
    /** Ce que la section donne à voir, sous le titre de l'écran. */
    sousTitre: string;
    icon: React.ComponentType<{ className?: string }>;
}> = [
    { id: 'reception', groupe: 'Pratique', label: 'Réception du site',     sousTitre: 'Ce que luminose.fr enregistre : réservations, réponses de santé, inscriptions et paiements.', icon: DoorOpen },
    { id: 'types',     groupe: 'Pratique', label: 'Types de rendez-vous',  sousTitre: 'Ce que la réservation propose, dans cet ordre. Glissez une ligne pour la déplacer.', icon: CalendarClock },
    { id: 'horaires',  groupe: 'Pratique', label: 'Horaires habituels',    sousTitre: 'La semaine type, et les dates d’exception à venir', icon: Clock },
    // « Flux » (15/12/2026, docs/refonte/09-vue-flux.md) : Règles et Messages fondus en une vue de ce
    // qui part seul — les textes, les délais, les canaux des alertes ne se règlent plus qu'ici.
    { id: 'flux',      groupe: 'Pratique', label: 'Flux',                  sousTitre: 'Ce qui se passe seul, dans l’ordre : quand ceci arrive, voici ce qui part. Les textes, les délais, les canaux et ce qui est coupé se règlent ici ; la logique, elle, ne change pas d’ici.', icon: Workflow },
    { id: 'alertes',   groupe: 'Pratique', label: 'Alertes',               sousTitre: 'Recevoir les alertes de la console en notification, sur cet appareil', icon: Bell },
    { id: 'models',    groupe: 'Rédaction IA', label: 'Modèles',            sousTitre: 'Le catalogue, rangé par adaptateur',     icon: Cpu },
    { id: 'presets',   groupe: 'Rédaction IA', label: 'Modèle par usage',   sousTitre: 'Quel modèle sert quel travail',          icon: Crosshair },
    { id: 'mesures',   groupe: 'Rédaction IA', label: 'Coûts et durées',    sousTitre: 'Ce que chaque action consomme, et en combien de temps', icon: Gauge },
    // « Services » (passation 08, 10/12/2026) : Connexions, Site et adresses et Agenda Google fondus en
    // une fiche par service. « Recette » : les détournements, absente en production.
    { id: 'services', groupe: 'Gestion', label: 'Services', sousTitre: 'Les services extérieurs dont Gestion se sert, et ce qu’il leur faut pour fonctionner : leurs accès, les références de votre compte chez eux, et leurs réglages.', icon: Plug },
    { id: 'recette',  groupe: 'Gestion', label: 'Recette',  sousTitre: 'Où partent les e-mails et les SMS de la recette', icon: FlaskConical },
    { id: 'etat',      groupe: 'Gestion', label: 'État',   sousTitre: 'La base des clients, reliée ou non', icon: Database },
    { id: 'securite',  groupe: 'Gestion', label: 'Sécurité', sousTitre: 'Les clés d’accès : Touch ID à la connexion', icon: Fingerprint },
    // « Quotas » (02/12/2026, demande de Florent) : ex-« Hébergement », depuis que le
    // crédit OpenRouter s'y lit à côté des plafonds de Cloudflare.
    { id: 'quotas',    groupe: 'Gestion', label: 'Quotas', sousTitre: 'Le crédit OpenRouter, et la consommation du jour face au plan gratuit Cloudflare', icon: Cloud },
    { id: 'backup',    groupe: 'Gestion', label: 'Export éditorial', sousTitre: 'Les contenus, les séries, le corpus : un fichier JSON', icon: Download },
    { id: 'apparence', groupe: 'Gestion', label: 'Apparence',               sousTitre: 'Le thème : celui de l’appareil, clair ou sombre', icon: SunMoon },
];

/**
 * Les adresses d'avant le lot 9 : `#reglages/reservation` mène aux types de
 * rendez-vous ; `#reglages/regles` et `#reglages/messages`, au Flux. `personas` reste une section que l'écran sait montrer (l'adresse
 * d'avant), mais elle a quitté la liste : les rôles IA vivent dans Corpus → Carte.
 */
export const sectionDAvant = (valeur: string): SettingsSection | null =>
    valeur === 'reservation' ? 'types'
    // Règles et Messages sont devenus le Flux (15/12/2026) : un favori, un lien d'Aujourd'hui y mènent.
    : valeur === 'regles' || valeur === 'messages' ? 'flux'
    : valeur === 'providers' || valeur === 'adresses' || valeur === 'agenda' ? 'services'
    : null;

/** La fiche qu'ouvre une adresse d'avant : `#reglages/agenda` mène à la fiche Google. */
export const serviceDAvant = (valeur: string): string | null => (valeur === 'agenda' ? 'google' : null);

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
