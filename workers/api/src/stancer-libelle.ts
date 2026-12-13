/**
 * Le libellé d'un paiement chez Stancer (proposition du 13/12/2026, à relire
 * par Florent ; SPEC §14.6.6, « Le libellé »).
 *
 * Stancer refuse un `description` de plus de 64 caractères — et refuse alors
 * tout le paiement. Le 12/12/2026, le stage de deux jours de la recette est
 * tombé en 503 sur un libellé de 72 caractères, que gestion ne coupait qu'à
 * 200. Les séances et l'Oracle composaient le même genre de libellé, chacun
 * de son côté : une seule fonction les compose désormais, et garantit la
 * borne.
 *
 * Elle raccourcit avec sens, dans cet ordre :
 *   1. le nom du stage ou de la séance (jusqu'à un minimum lisible) ;
 *   2. le nom de la personne ;
 *   3. le nom de la personne disparaît, puis le nom du stage se raccourcit encore.
 * La date ne se raccourcit jamais. Une coupe tombe entre deux mots, suivie de
 * « … » ; un mot plus long que la place se coupe entre deux graphèmes, jamais
 * au milieu d'une lettre accentuée. Les émoticônes ne partent pas : c'est un
 * libellé de relevé bancaire, pas un message.
 *
 * Aucune dépendance : une chaîne entre, une chaîne sort.
 */

/** La borne de Stancer pour `description`. */
export const LIBELLE_MAX = 64;
/** La borne de Stancer pour le nom d'un client (documentation de Stancer, 4 à 64 caractères). */
export const NOM_CLIENT_MAX = 64;
/** La borne de Stancer pour l'adresse e-mail d'un client (5 à 64 caractères). */
export const EMAIL_CLIENT_MAX = 64;
/** La borne de Stancer pour `external_id` et `order_id` (422 au-delà, vu le 02/12/2026). */
export const IDENTIFIANT_MAX = 36;

const ELLIPSE = '…';
/** En deçà, un nom de stage raccourci ne dit plus rien : on raccourcit d'abord la personne. */
const OBJET_MIN = 18;
const NOM_MIN = 10;

const segmenteur = typeof Intl !== 'undefined' && 'Segmenter' in Intl
  ? new Intl.Segmenter('fr', { granularity: 'grapheme' }) : null;
const graphemes = (t: string): string[] => segmenteur ? [...segmenteur.segment(t)].map((s) => s.segment) : Array.from(t);

/**
 * Le texte tel qu'il part : forme composée (« é » d'un seul caractère), sans
 * émoticône ni guillemet double ni barre oblique inverse, espaces resserrés.
 */
export const nettoyer = (t: string): string => t.normalize('NFC')
  .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
  .replace(/["\\]/g, '')
  .replace(/\s+/g, ' ')
  .trim();

/**
 * Raccourcir à `max` unités (la longueur JavaScript, plus stricte que les
 * caractères : ce qui tient ici tient chez Stancer). Entre deux mots si un mot
 * au moins tient, sinon entre deux graphèmes.
 */
export const raccourcir = (texte: string, max: number): string => {
  const t = texte.trim();
  if (t.length <= max) return t;
  if (max <= ELLIPSE.length) return '';
  const place = max - ELLIPSE.length;
  const mots = t.split(' ');
  let pris = '';
  for (const m of mots) {
    const essai = pris ? `${pris} ${m}` : m;
    if (essai.length > place) break;
    pris = essai;
  }
  if (!pris) {
    for (const g of graphemes(t)) {
      if (pris.length + g.length > place) break;
      pris += g;
    }
  }
  // Une coupe ne laisse pas pendre une liaison : « Stage — … » devient « Stage… ».
  pris = pris.replace(/[\s,;:—–-]+$/u, '');
  return pris ? `${pris}${ELLIPSE}` : '';
};

const JOUR_MOIS_AN = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
const parties = (instant: number) => {
  const p = Object.fromEntries(JOUR_MOIS_AN.formatToParts(instant).map((x) => [x.type, x.value]));
  const jour = p.day === '1' ? '1er' : p.day;
  return { jour, mois: p.month, an: p.year };
};

/** « 1er février 2027 » : le premier du mois s'écrit « 1er » (relevé du 12/12/2026). */
export const dateLongue = (instant: number): string => {
  const d = parties(instant);
  return `${d.jour} ${d.mois} ${d.an}`;
};

/**
 * Les dates d'un stage : « 17 janvier 2027 », « 13–14 février 2027 »,
 * « 30 janvier–1er février 2027 », « 31 décembre 2026–1er janvier 2027 ».
 */
export const datesDeStage = (debut: number, fin: number | null): string => {
  const a = parties(debut);
  if (fin === null || dateLongue(fin) === dateLongue(debut)) return dateLongue(debut);
  const b = parties(fin);
  if (a.an !== b.an) return `${dateLongue(debut)}–${dateLongue(fin)}`;
  if (a.mois !== b.mois) return `${a.jour} ${a.mois}–${b.jour} ${b.mois} ${b.an}`;
  return `${a.jour}–${b.jour} ${b.mois} ${b.an}`;
};

/**
 * Composer : `<objet><liaison><date> — <nom>`, en 64 unités au plus.
 * `liaison` : « du » pour une séance, « — » pour un stage ; sans date, rien.
 */
const composer = (objetBrut: string, liaison: string, date: string | null, nomBrut: string, max = LIBELLE_MAX): string => {
  let objet = nettoyer(objetBrut) || 'Paiement';
  let nom = nettoyer(nomBrut);
  const milieu = date ? `${liaison}${date}` : '';
  const assembler = () => `${objet}${milieu}${nom ? ` — ${nom}` : ''}`;
  if (assembler().length <= max) return assembler();
  // 1. Le nom du stage ou de la séance, jusqu'à son minimum.
  const sansObjet = assembler().length - objet.length;
  objet = raccourcir(objet, Math.max(Math.min(objet.length, OBJET_MIN), max - sansObjet));
  if (assembler().length <= max) return assembler();
  // 2. Le nom de la personne, jusqu'au sien.
  const sansNom = assembler().length - nom.length;
  nom = raccourcir(nom, Math.max(Math.min(nom.length, NOM_MIN), max - sansNom));
  if (assembler().length <= max) return assembler();
  // 3. Sans la personne ; le stage prend ce qui reste. La date reste.
  nom = '';
  objet = raccourcir(nettoyer(objetBrut) || 'Paiement', Math.max(0, max - milieu.length));
  const fini = assembler();
  // Une date seule plus longue que la borne n'existe pas ; le filet coupe quand même proprement.
  return fini.length <= max ? fini : raccourcir(fini, max);
};

export type SortePaiement =
  | { sorte: 'seance'; type: string | null; debut: number; nom: string }
  | { sorte: 'inscription'; stage: string; debut: number; fin: number | null; nom: string }
  | { sorte: 'oracle'; quantite: number; nom: string };

/**
 * Le libellé de tout paiement. Séance : « Séance individuelle du 1er février
 * 2027 — Prénom Nom ». Stage : « Journée de breathwork — 13–14 février 2027 —
 * Prénom Nom ». L'Oracle : « L’Oracle de mes ressources × 2 — Prénom Nom »
 * (une commande n'a pas de date de prestation : choix du 13/12/2026).
 */
export const libelleDePaiement = (p: SortePaiement): string => {
  if (p.sorte === 'seance') return composer(p.type?.trim() || 'Séance', ' du ', dateLongue(p.debut), p.nom);
  if (p.sorte === 'inscription') return composer(p.stage, ' — ', datesDeStage(p.debut, p.fin), p.nom);
  return composer(`L’Oracle de mes ressources × ${p.quantite}`, '', null, p.nom);
};

/** Le nom d'un client chez Stancer : nettoyé, 64 au plus, coupé entre deux mots. */
export const nomClientStancer = (nom: string): string => raccourcir(nettoyer(nom), NOM_CLIENT_MAX);

/** Un identifiant pour Stancer : lettres et chiffres, 36 au plus. */
export const identifiantStancer = (id: string): string => id.replace(/[^A-Za-z0-9]/g, '').slice(0, IDENTIFIANT_MAX);
