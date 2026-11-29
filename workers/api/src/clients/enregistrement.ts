/**
 * Le résumé d'une séance enregistrée (SPEC §16) — le seul chemin par lequel
 * une donnée de client passe par l'IA, et ses limites.
 *
 * Tout chez Cloudflare (choix de Florent du 29/11/2026, option A) : Whisper
 * transcrit, un modèle hébergé par Workers AI résume ; rien n'est conservé
 * ni n'entraîne de modèle. L'audio vit le temps d'un appel, la transcription
 * le temps du résumé : seul le résumé est rangé, proposé à Florent.
 *
 * Avant le modèle de langue, la transcription perd ce que la fiche permet de
 * reconnaître (§16.3, point 3). Le récit peut encore identifier la personne :
 * le texte reste une donnée de santé, d'où le même fournisseur, sans conservation.
 *
 * Ce module n'importe aucun module IA de l'éditorial, et aucun module de
 * l'éditorial ne l'importe (§14.2, règle 1) : il parle à la liaison `AI`.
 */

export const MODELE_TRANSCRIPTION = '@cf/openai/whisper-large-v3-turbo';
export const MODELE_RESUME = '@cf/mistralai/mistral-small-3.1-24b-instruct';
export const MOTEUR = `workers-ai:${MODELE_TRANSCRIPTION.split('/').pop()} + ${MODELE_RESUME.split('/').pop()}`;

// ─── Retirer les identifiants ───────────────────────────────────────────────

export type Identifiants = Record<string, string | null | undefined>;

const echapper = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Une lettre et ses variantes accentuées : « Émilie » se trouve aussi écrit « Emilie ». */
const souple = (mot: string) => echapper(mot.normalize('NFD').replace(/[̀-ͯ]/g, ''))
  .replace(/[aeiouyc]/gi, (l) => ({ a: '[aàâä]', e: '[eéèêë]', i: '[iîï]', o: '[oôö]', u: '[uùûü]', y: '[yÿ]', c: '[cç]' }[l.toLowerCase()] ?? l));

const TELEPHONE = /(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const ADRESSE = /\b\d{1,4}\s?(?:bis|ter)?,?\s+(?:rue|avenue|av\.|boulevard|bd|chemin|impasse|allée|place|route|quai|cours)\b[^,.\n]{0,60}/gi;
const CODE_POSTAL = /\b\d{5}\b/g;

/**
 * La transcription sans ce qui identifie : les mots de la fiche et de la
 * personne de confiance (sans accents ni casse), puis, par motif, tout
 * téléphone, e-mail, adresse et code postal.
 */
export const masquer = (texte: string, ids: Identifiants): string => {
  // Les motifs d'abord : un e-mail contient souvent le prénom et le nom, qui le casseraient.
  let t = texte.replace(EMAIL, '[e-mail]').replace(TELEPHONE, '[téléphone]').replace(ADRESSE, '[adresse]');
  const remplacer = (valeur: string | null | undefined, marque: string) => {
    const v = (valeur ?? '').trim();
    if (v.length < 2) return;
    // Un nom composé se retire aussi mot par mot (« Marie-Claire » → « Marie », « Claire »).
    for (const mot of [v, ...v.split(/[\s-]+/).filter((m) => m.length >= 3)]) {
      t = t.replace(new RegExp(`(?<![\\p{L}])${souple(mot)}(?![\\p{L}])`, 'giu'), marque);
    }
  };
  remplacer(ids.prenom, '[prénom]');
  remplacer(ids.nom, '[nom]');
  remplacer(ids.confiance_prenom, '[prénom d’un proche]');
  remplacer(ids.confiance_nom, '[nom d’un proche]');
  remplacer(ids.adresse, '[adresse]');
  remplacer(ids.ville, '[ville]');
  t = t.replace(CODE_POSTAL, '[code postal]');
  return t;
};

/** Le prénom remis en place dans le résumé, chez gestion, après la réponse du modèle. */
// Le modèle met parfois une capitale à la marque (« [Prénom] ») : on la reconnaît sans casse.
export const remettre = (resume: string, ids: Identifiants): string =>
  ids.prenom ? resume.replace(/\[prénom\]/gi, ids.prenom) : resume;

// ─── Les prompts ────────────────────────────────────────────────────────────

const COMMUN = `Tu aides Florent Jaouali, psychopraticien, à tenir ses notes de séance. Tu reçois la transcription automatique d'un enregistrement. Les noms, téléphones, e-mails et adresses en ont été retirés et remplacés par des marques entre crochets : garde ces marques telles quelles, n'invente rien à leur place.

Règles :
- Écris en français, de façon sobre et factuelle, à la troisième personne (« la personne », ou [prénom]). Ne devine pas son genre : accorde avec « la personne ».
- Ne pose aucun diagnostic, n'interprète pas au-delà de ce qui est dit ; rapporte les mots de la personne quand ils comptent, entre guillemets.
- La transcription peut contenir des erreurs de reconnaissance : si un passage est incompréhensible, ignore-le plutôt que de deviner.
- N'ajoute ni introduction ni conclusion : seulement les rubriques demandées, en Markdown, chacune sous un titre « ## ». Une rubrique sans matière se dit « Rien de dit. ».`;

/** L'entretien préalable (une rencontre) : la structure du §16.5, validée par Florent le 29/11/2026. */
export const PROMPT_ENTRETIEN = `${COMMUN}

Cet enregistrement est l'entretien préalable, d'une vingtaine de minutes, avant un accompagnement. Rubriques, dans cet ordre :
## La demande
Ce que la personne vient chercher, dans ses mots.
## Le contexte
Ce qui se passe pour elle, depuis quand.
## Ce qui a déjà été tenté
Accompagnements, thérapies, démarches antérieures.
## Les ressources
Ce qui tient, ce qui la soutient.
## Points d'attention
Santé, traitements, contre-indications évoquées — sans diagnostic.
## Ce qui a été convenu
Le type de séance proposé, le prochain rendez-vous.`;

/** Les autres séances : pas de structure imposée par le type, un résumé de suivi qui vaut pour toutes (§16, 29/11/2026). */
export const PROMPT_SEANCE = `${COMMUN}

Cet enregistrement vient d'une séance d'accompagnement (séance individuelle, breathwork, suivi d'intégration…). Rubriques, dans cet ordre :
## Ce qui a été apporté
L'état de la personne en arrivant, ce qu'elle a voulu travailler.
## Ce qui s'est passé
Le déroulé, les moments marquants, ce qui a émergé.
## Ce qui en ressort
Prises de conscience, changements, ce que la personne en dit.
## Points d'attention
Ce qui demande de la vigilance — sans diagnostic.
## Pour la suite
Ce qui a été convenu, les pistes pour la prochaine fois.`;

export const promptPour = (nature: string) => (nature === 'rencontre' ? PROMPT_ENTRETIEN : PROMPT_SEANCE);

// ─── Les appels ─────────────────────────────────────────────────────────────

/** Une tranche de son (WAV mono 16 kHz en base64) → son texte. */
export const transcrire = async (ai: Ai, audio: string): Promise<{ texte: string; duree: number | null }> => {
  const sortie = await ai.run(MODELE_TRANSCRIPTION as Parameters<Ai['run']>[0], { audio, task: 'transcribe', language: 'fr' } as never) as { text?: string; transcription_info?: { duration?: number } };
  return { texte: (sortie?.text ?? '').trim(), duree: typeof sortie?.transcription_info?.duration === 'number' ? sortie.transcription_info.duration : null };
};

/** La transcription masquée → le résumé, selon la nature de la séance. */
export const resumer = async (ai: Ai, transcriptionMasquee: string, nature: string): Promise<string> => {
  const sortie = await ai.run(MODELE_RESUME as Parameters<Ai['run']>[0], {
    messages: [{ role: 'system', content: promptPour(nature) }, { role: 'user', content: transcriptionMasquee }],
    max_tokens: 1500,
    temperature: 0.2,
  } as never) as { response?: string };
  const texte = (sortie?.response ?? '').trim();
  if (!texte) throw new Error('résumé vide');
  return texte;
};
