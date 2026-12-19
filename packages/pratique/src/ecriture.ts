/**
 * Les deux écritures qui n'ont qu'une forme, partout — console, messages, site
 * (Florent, 19/12/2026) :
 *
 * - une heure du jour s'écrit « 9 h 30 », « 11 h 00 » : l'heure sans zéro devant,
 *   une espace, « h », une espace, les minutes toujours sur deux chiffres ;
 * - une adresse met le code postal et la ville sur une même ligne : « 75011 Paris ».
 *
 * Elles ne s'écrivent nulle part ailleurs : `apps/manager/test/ecriture-unique.test.ts`
 * parcourt les sources et refuse toute autre façon. Une durée (« dans 2 h 05 ») n'est
 * pas une heure du jour et garde sa propre écriture.
 */
import { champsDeParis } from './temps.ts';

const deux = (n: number) => String(n).padStart(2, '0');

/** « 9 h 30 », à l'heure de Paris. Accepte un instant ou un texte ISO avec décalage. */
export const heureLue = (instant: number | string): string => {
    const t = typeof instant === 'number' ? instant : Date.parse(instant);
    const c = champsDeParis(t);
    return `${c.heure} h ${deux(c.minute)}`;
};

/** « 8 h 00 » : une heure pleine, réglée en nombre (l'heure des rappels, d'une alerte). */
export const heurePleine = (heure: number): string => `${heure} h 00`;

/** « 9 h 30 » depuis la valeur d'un champ d'heure, « 09:30 ». */
export const heureDuChamp = (hhmm: string): string => {
    const [h, m] = hhmm.split(':');
    return `${Number(h)} h ${m}`;
};

export type Adresse = {
    adresse?: string | null;
    complement?: string | null;
    codePostal?: string | null;
    ville?: string | null;
    pays?: string | null;
};

const FRANCE = new Set(['', 'FR', 'FRANCE']);

/**
 * Les lignes d'une adresse : la rue, le complément, puis le code postal et la ville
 * ensemble — « 75011 Paris » ; hors de France, le pays entre parenthèses sur cette
 * même ligne, « 1000 Bruxelles (BE) ». Les lignes vides tombent.
 */
export const lignesAdresse = (a: Adresse): string[] => {
    const pays = (a.pays ?? '').trim();
    const localite = [a.codePostal, a.ville].map((x) => (x ?? '').trim()).filter(Boolean).join(' ');
    const derniere = localite && !FRANCE.has(pays.toUpperCase()) ? `${localite} (${pays})` : localite || (FRANCE.has(pays.toUpperCase()) ? '' : pays);
    return [a.adresse, a.complement, derniere].map((l) => (l ?? '').trim()).filter(Boolean);
};
