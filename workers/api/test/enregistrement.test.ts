/**
 * SPEC §16 : le résumé d'une séance enregistrée. Le retrait des identifiants,
 * les prompts (leur texte EST la revue : CLAUDE.md, règle 5), les routes avec
 * un Workers AI simulé, et le seul chemin vers l'IA depuis `clients/`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv, type TestD1 } from './helpers/d1';
import { ajouterClient, TYPES, MINUTE } from './helpers/clients';
import { masquer, remettre, promptPour, PROMPT_ENTRETIEN, PROMPT_SEANCE } from '../src/clients/enregistrement';

const IDS = {
  prenom: 'Émilie', nom: 'Martin-Durand', email: 'emilie.martin@example.org', telephone: '+33 6 39 98 00 01',
  adresse: '12 rue des Lilas', ville: 'Revel', confiance_prenom: 'Paul', confiance_nom: 'Martin',
};

describe('le retrait des identifiants (§16.3, point 3)', () => {
  it('les mots de la fiche, sans accents ni casse, et les motifs', () => {
    const texte = 'Bonjour emilie. Mon mari Paul et moi habitons 12 rue des Lilas à Revel, 31250. '
      + 'Appelez-moi au 06 39 98 00 01 ou écrivez à emilie.martin@example.org. Durand est le nom de ma mère.';
    const masque = masquer(texte, IDS);
    for (const fuite of ['emilie', 'Emilie', 'Paul', 'Lilas', 'Revel', '31250', '06 39 98 00 01', 'example.org', 'Durand']) {
      expect(masque, fuite).not.toContain(fuite);
    }
    expect(masque).toContain('[prénom]');
    expect(masque).toContain('[téléphone]');
    expect(masque).toContain('[e-mail]');
  });

  it('le prénom revient dans le résumé, chez gestion', () => {
    expect(remettre('## La demande\n[prénom] veut dormir.', IDS)).toBe('## La demande\nÉmilie veut dormir.');
    // Vu en recette le 29/11 : le modèle écrit « [Prénom] ».
    expect(remettre('[Prénom] est arrivée.', IDS)).toBe('Émilie est arrivée.');
  });
});

describe('les prompts (golden fixture : la revue du texte est la revue du changement)', () => {
  it('une rencontre reçoit la structure de l’entretien, toute autre séance celle du suivi', () => {
    expect(promptPour('rencontre')).toBe(PROMPT_ENTRETIEN);
    expect(promptPour('seance')).toBe(PROMPT_SEANCE);
    expect(PROMPT_ENTRETIEN.match(/^## .+$/gm)).toEqual([
      '## La demande', '## Le contexte', '## Ce qui a déjà été tenté', '## Les ressources', '## Points d\'attention', '## Ce qui a été convenu',
    ]);
    expect(PROMPT_SEANCE.match(/^## .+$/gm)).toEqual([
      '## Ce qui a été apporté', '## Ce qui s\'est passé', '## Ce qui en ressort', '## Points d\'attention', '## Pour la suite',
    ]);
    for (const p of [PROMPT_ENTRETIEN, PROMPT_SEANCE]) {
      expect(p).toContain('Ne pose aucun diagnostic');
      expect(p).toContain('garde ces marques telles quelles');
      expect(p).toContain('Ne devine pas son genre');
    }
  });
});

describe('les routes, avec un Workers AI simulé', () => {
  let env: ReturnType<typeof makeEnv>;
  let base: TestD1;
  const recu: { modele: string; entree: any }[] = [];
  const appeler = async (methode: string, chemin: string, corps?: unknown) => app.fetch(new Request(`https://api.test${chemin}`, {
    method: methode, headers: { 'Content-Type': 'application/json', 'X-Session-Token': await createSessionToken(env, true) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  }), env as any);

  beforeEach(async () => {
    env = makeEnv({ clients: true });
    base = env.CLIENTS as unknown as TestD1;
    recu.length = 0;
    (env as any).AI = {
      run: async (modele: string, entree: any) => {
        recu.push({ modele, entree });
        return modele.includes('whisper')
          ? { text: 'Bonjour, je suis Émilie, j’habite Revel et je dors mal.', transcription_info: { duration: 300 } }
          : { response: '## La demande\n[prénom] veut retrouver le sommeil.' };
      },
    };
    await ajouterClient(base, 'client-a', 'Émilie', 'Martin', 'emilie.martin@example.org');
    await base.prepare("UPDATE clients SET ville = 'Revel' WHERE id = 'client-a'").run();
    const debut = Date.UTC(2026, 10, 20, 9, 0);
    await base.prepare(`INSERT INTO seances (id, client_id, type_seance_id, debut, duree_min, occupe_jusqua, statut, etat_paiement, origine, created_at, updated_at)
      VALUES ('s', 'client-a', ?, ?, 20, ?, 'realisee', 'offerte', 'console', 0, 0)`).bind(TYPES.rencontre, debut, debut + 20 * MINUTE).run();
  });

  it('une tranche se transcrit ; le texte assemblé, masqué, se résume ; seul le résumé est rangé, proposé', async () => {
    const tranche = await appeler('POST', '/api/seances/s/enregistrement/tranche', { audio: 'A'.repeat(200) });
    expect(await tranche.json()).toEqual({ texte: 'Bonjour, je suis Émilie, j’habite Revel et je dors mal.', duree: 300 });

    const r = await appeler('POST', '/api/seances/s/enregistrement/resume', { transcription: 'Bonjour, je suis Émilie, j’habite Revel et je dors mal.', dureeS: 300 });
    expect(r.status).toBe(201);
    const { resume, etat } = await r.json() as any;
    expect([resume, etat]).toEqual(['## La demande\nÉmilie veut retrouver le sommeil.', 'propose']);

    // Le modèle de langue n'a vu ni le prénom ni la ville, et a reçu le prompt de l'entretien.
    const appelResume = recu.find((x) => !x.modele.includes('whisper'))!;
    const envoye = JSON.stringify(appelResume.entree.messages);
    expect(envoye).not.toContain('Émilie');
    expect(envoye).not.toContain('Revel');
    expect(appelResume.entree.messages[0].content).toBe(PROMPT_ENTRETIEN);

    // Rien d'autre que le résumé : ni la transcription, ni le son.
    const lignes = base.query('SELECT * FROM seances_resumes');
    expect(lignes).toHaveLength(1);
    expect(JSON.stringify(lignes)).not.toContain('dors mal');
  });

  it('garder (retouché), puis le lire sur la fiche ; écarter efface', async () => {
    const { id } = await (await appeler('POST', '/api/seances/s/enregistrement/resume', { transcription: 'Un texte d’essai assez long pour passer.' })).json() as any;
    expect((await appeler('PATCH', `/api/seances/resumes/${id}`, { resume: 'Retouché.' })).status).toBe(200);
    const fiche = await (await appeler('GET', '/api/clients/client-a/resumes')).json() as any;
    expect(fiche.resumes.map((x: any) => [x.resume, x.etat, x.typeLibelle])).toEqual([['Retouché.', 'garde', 'Rencontre']]);
    expect((await appeler('DELETE', `/api/seances/resumes/${id}`)).status).toBe(200);
    expect(base.query('SELECT * FROM seances_resumes')).toHaveLength(0);
  });

  it('sans liaison AI : 409, et rien d’écrit', async () => {
    delete (env as any).AI;
    expect((await appeler('POST', '/api/seances/s/enregistrement/resume', { transcription: 'Un texte d’essai assez long pour passer.' })).status).toBe(409);
    expect(base.query('SELECT * FROM seances_resumes')).toHaveLength(0);
  });
});

describe('NORMATIF — un seul chemin de `clients/` vers l’IA (§16.4)', () => {
  it('seul clients/enregistrement.ts appelle `.run(`, et aucun module de clients/ n’importe packages/ai', () => {
    const racine = join(import.meta.dirname, '..', 'src', 'clients');
    const fichiers: string[] = [];
    const parcourir = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) parcourir(p); else if (f.endsWith('.ts')) fichiers.push(p); } };
    parcourir(racine);
    const appelants = fichiers.filter((f) => /\bai\.run\(|\.AI\b.*\.run\(/.test(readFileSync(f, 'utf8'))).map((f) => f.slice(racine.length + 1));
    expect(appelants).toEqual(['enregistrement.ts']);
    expect(fichiers.filter((f) => /@luminose\/ai|packages\/ai/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });
});
