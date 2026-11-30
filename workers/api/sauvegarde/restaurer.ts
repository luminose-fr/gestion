#!/usr/bin/env node
/**
 * Restaurer une sauvegarde chiffrée de la base des clients (SPEC §14.13.2).
 *
 *   npm run restauration -w workers/api -- <fichier.chiffre>
 *   npm run restauration -w workers/api -- <fichier.chiffre> --rejouer recette
 *   npm run restauration -w workers/api -- <fichier.chiffre> --rejouer production --vers-sql ~/restauree.sql
 *
 * Déchiffre la sauvegarde et la charge dans une base D1 LOCALE, neuve et
 * jetable : c'est l'essai de restauration, qui ne touche aucune base distante.
 *
 * `--rejouer <cible>` lit la trace des effacements de la base vivante, et
 * rejoue sur la restauration ceux qu'elle ne porte pas encore — ceux faits
 * depuis la sauvegarde — avec les instructions mêmes du Worker
 * (`planEffacement`) : une personne effacée ne revient pas. Puis compare,
 * table par table, la restauration et la base vivante.
 *
 * `--vers-sql <fichier>` écrit le SQL restauré et rejoué, en clair, pour le
 * charger dans une base neuve (la procédure de la production, §14.13.2) ;
 * à effacer sitôt chargé. Sans cette option, rien en clair ne reste.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resoudre } from '../scripts/configuration.ts';
import { lireConfiguration, wrangler } from '../essai/cible.ts';
import { planEffacement, type Retires } from '../src/clients/effacement.ts';
import { cibleDuFichier, dechiffrer, empreinteCle, enTexte, lireCle, litteral } from './commun.ts';

const args = process.argv.slice(2);
const option = (nom: string) => { const i = args.indexOf(nom); return i >= 0 ? args[i + 1] : undefined; };

type Ligne = Record<string, unknown>;
/** Le JSON de `wrangler … --json`, parmi ce que wrangler écrit autour (bannière, avertissements). */
const lignes = (sortie: string): Ligne[] => {
  const debut = sortie.indexOf('[');
  for (let fin = sortie.lastIndexOf(']'); fin > debut; fin = sortie.lastIndexOf(']', fin - 1)) {
    try {
      return (JSON.parse(sortie.slice(debut, fin + 1)) as { results?: Ligne[] }[]).flatMap((r) => r.results ?? []);
    } catch { /* une fin plus tôt */ }
  }
  throw new Error(`Réponse de wrangler illisible :\n${sortie.slice(0, 500)}`);
};

try {
  const fichier = args.find((a) => !a.startsWith('--') && a !== option('--rejouer') && a !== option('--vers-sql'));
  if (!fichier) throw new Error('Donner le fichier de sauvegarde à restaurer.');
  const rejouer = option('--rejouer');
  if (rejouer && rejouer !== 'recette' && rejouer !== 'production') throw new Error('--rejouer recette ou --rejouer production.');

  const cle = lireCle(cibleDuFichier(fichier), false);
  console.log(`Clé ${empreinteCle(cle)}.`);
  const sql = dechiffrer(cle, readFileSync(fichier)).toString('utf8');

  const temp = mkdtempSync(join(tmpdir(), 'restauration-clients-'));
  try {
    const local = (extra: string[]) => wrangler(['d1', 'execute', 'CLIENTS', '--env', 'local', '--local', '--persist-to', join(temp, 'd1'), ...extra]);
    const charger = (texte: string, nom: string) => {
      const f = join(temp, nom);
      writeFileSync(f, texte);
      const r = local(['--file', f, '--yes']);
      rmSync(f);
      if (!r.ok) throw new Error(`Le chargement a échoué (${nom}) :\n${r.sortie}`);
    };
    const lireLocal = (commande: string) => { const r = local(['--command', commande, '--json']); if (!r.ok) throw new Error(r.sortie); return lignes(r.sortie); };

    charger(sql, 'sauvegarde.sql');
    console.log('Sauvegarde déchiffrée et chargée dans une base locale neuve.');

    let rejoue = '';
    let base: { databaseName: string } | undefined;
    const lireVivante = (commande: string) => {
      const r = wrangler(['d1', 'execute', base!.databaseName, ...(rejouer === 'recette' ? ['--env', 'recette'] : []), '--remote', '--command', commande, '--json']);
      if (!r.ok) throw new Error(`Lecture de la base vivante impossible :\n${r.sortie}`);
      return lignes(r.sortie);
    };
    if (rejouer) {
      base = resoudre(lireConfiguration(), rejouer === 'recette' ? 'recette' : null).d1.find((b) => b.binding === 'CLIENTS');
      if (!base) throw new Error(`La ${rejouer} ne déclare pas de base des clients.`);
      const deja = new Set(lireLocal('SELECT id FROM effacements').map((l) => String(l.id)));
      const aRejouer = lireVivante('SELECT id, client_id, retires, created_at FROM effacements ORDER BY created_at').filter((l) => !deja.has(String(l.id)));
      rejoue = aRejouer.map((e) => [
        ...planEffacement(String(e.client_id), JSON.parse(String(e.retires)) as Retires).map(enTexte),
        `INSERT INTO effacements (id, client_id, retires, created_at, updated_at) VALUES (${[e.id, e.client_id, e.retires, e.created_at, e.created_at].map(litteral).join(', ')});`,
      ].join('\n')).join('\n');
      if (rejoue) charger(`PRAGMA foreign_keys = ON;\n${rejoue}`, 'effacements.sql');
      console.log(`Effacements faits depuis la sauvegarde, rejoués : ${aRejouer.length}.`);
    }

    // Le compte, table par table ; et l'écart avec la base vivante, si on la lit.
    const tables = lireLocal("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations' ORDER BY name").map((l) => String(l.name));
    // Une ligne, une colonne par table : D1 refuse les UNION de plus de quelques termes.
    const compte = (lire: (c: string) => Ligne[]) => {
      const [l] = lire(`SELECT ${tables.map((t) => `(SELECT COUNT(*) FROM "${t}") AS "${t}"`).join(', ')}`);
      return Object.fromEntries(tables.map((t) => [t, Number(l?.[t] ?? NaN)]));
    };
    const restauree = compte(lireLocal);
    const vivante = rejouer ? compte(lireVivante) : null;
    let ecarts = 0;
    for (const t of tables) {
      const ecart = vivante && vivante[t] !== restauree[t];
      if (ecart) ecarts++;
      console.log(`  ${t.padEnd(22)} ${String(restauree[t]).padStart(6)}${vivante ? `   vivante ${String(vivante[t]).padStart(6)}${ecart ? '   ← écart (écrit depuis la sauvegarde ?)' : ''}` : ''}`);
    }
    if (vivante) console.log(ecarts ? `${ecarts} table(s) diffèrent de la base vivante.` : 'Identique à la base vivante, table par table.');

    const versSql = option('--vers-sql');
    if (versSql) {
      writeFileSync(versSql, `${sql}\n${rejoue ? `PRAGMA foreign_keys = ON;\n${rejoue}\n` : ''}`, { mode: 0o600 });
      console.log(`SQL restauré, EN CLAIR : ${versSql}. À charger dans une base neuve, puis à effacer.`);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
