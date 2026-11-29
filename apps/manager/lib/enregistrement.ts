/**
 * Un enregistrement de séance, découpé en tranches dans le navigateur (SPEC §16).
 *
 * Chaque tranche — cinq minutes de son, en WAV mono 16 kHz, environ 13 Mo en
 * base64 — part seule à la route qui la transcrit et revient en texte. Le son
 * ne quitte le poste que tranche par tranche, et rien n'est gardé : ni ici (le
 * stockage du navigateur est interdit, §15.2, règle 5), ni au serveur. Le texte
 * assemblé ne vit qu'en mémoire, le temps de demander le résumé.
 *
 * Mediabunny lit le fichier par morceaux (m4a, mp3, wav, webm…) : c'est la
 * bibliothèque qui extrait déjà le son des vidéos.
 */
const FREQUENCE = 16_000;
export const TRANCHE_S = 300;
export const DUREE_MAX_S = 2 * 3600;

const enBase64 = (buffer: ArrayBuffer) => {
  const octets = new Uint8Array(buffer);
  let binaire = '';
  for (let i = 0; i < octets.length; i += 0x8000) binaire += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(binaire);
};

/** La durée d'un fichier son, en secondes ; une erreur claire s'il ne se lit pas. */
export const dureeDuSon = async (fichier: Blob): Promise<number> => {
  const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(fichier), formats: ALL_FORMATS });
  try {
    const piste = await input.getPrimaryAudioTrack();
    if (!piste) throw new Error('ce fichier n’a pas de piste son.');
    if (!(await piste.canDecode())) throw new Error(`ce navigateur ne sait pas lire ce son (${piste.codec ?? 'format inconnu'}) : exportez-le en m4a ou en mp3.`);
    return await input.computeDuration();
  } finally {
    input.dispose();
  }
};

/** Une tranche du fichier, `[debut, fin[` en secondes, en WAV mono 16 kHz encodé en base64. */
export const trancheEnWav = async (fichier: Blob, debut: number, fin: number): Promise<string> => {
  const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Output, WavOutputFormat } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(fichier), formats: ALL_FORMATS });
  try {
    const output = new Output({ format: new WavOutputFormat(), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input, output, video: { discard: true }, audio: { numberOfChannels: 1, sampleRate: FREQUENCE }, trim: { start: debut, end: fin },
    });
    if (!conversion.isValid) throw new Error('le son de ce fichier ne s’extrait pas.');
    await conversion.execute();
    if (!output.target.buffer) throw new Error('l’extraction du son n’a rien produit.');
    return enBase64(output.target.buffer);
  } finally {
    input.dispose();
  }
};
