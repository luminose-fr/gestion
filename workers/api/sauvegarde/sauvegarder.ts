#!/usr/bin/env node
/**
 * Sauvegarder la base des clients, chiffrée (SPEC §14.13.2).
 *
 *   npm run sauvegarde -w workers/api -- --recette
 *   npm run sauvegarde -w workers/api -- --production     # quand la liaison y sera posée (S4)
 *
 * Exporte la base distante (`wrangler d1 export`, schéma et données), la
 * compresse et la chiffre, range le fichier dans le dossier des sauvegardes,
 * et retire celles de plus de trente jours de la même cible. Le texte en clair
 * ne vit que dans un dossier temporaire, effacé en sortant, réussite ou échec.
 *
 * Lit la base, n'y écrit rien. Sur la VM seulement, `source ~/.cf-luminose`
 * d'abord. La base n'a pas de fichiers : rien à sauvegarder hors de D1.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resoudre } from '../scripts/configuration.ts';
import { lireConfiguration, verifierSurLeCompte, wrangler } from '../essai/cible.ts';
import { chiffrer, empreinteCle, JOURS_GARDES, lireCle, preparerDossier } from './commun.ts';

const args = process.argv.slice(2);
try {
  const recette = args.includes('--recette');
  const production = args.includes('--production');
  if (recette === production) throw new Error('Préciser la cible, et une seule : --recette ou --production.');
  const cible = recette ? 'recette' : 'production';

  const source = lireConfiguration();
  const base = resoudre(source, recette ? 'recette' : null).d1.find((b) => b.binding === 'CLIENTS');
  if (!base) throw new Error(`La ${cible} ne déclare pas de base des clients (CLIENTS) : rien à sauvegarder.`);
  verifierSurLeCompte({ nom: base.databaseName, id: base.databaseId });

  const cle = lireCle(cible, true);
  const temp = mkdtempSync(join(tmpdir(), 'sauvegarde-clients-'));
  try {
    // Le schéma d'abord, les données ensuite : l'export d'un seul tenant range chaque table avec
    // ses lignes, et une ligne qui désigne une table pas encore créée (une personne de confiance
    // et son questionnaire) fait échouer la restauration.
    const exporter = (option: '--no-data' | '--no-schema', nom: string) => {
      const f = join(temp, nom);
      const r = wrangler(['d1', 'export', base.databaseName, ...(recette ? ['--env', 'recette'] : []), '--remote', option, '--output', f]);
      if (!r.ok) throw new Error(`L’export a échoué :\n${r.sortie}`);
      return readFileSync(f);
    };
    const contenu = Buffer.concat([exporter('--no-data', 'schema.sql'), Buffer.from('\n'), exporter('--no-schema', 'donnees.sql')]);
    const horodatage = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    const dossier = preparerDossier();
    const fichier = join(dossier, `luminose-clients-${cible}-${horodatage}.sql.gz.chiffre`);
    writeFileSync(fichier, chiffrer(cle, contenu), { mode: 0o600 });
    console.log(`Sauvegarde : ${fichier}`);
    console.log(`  ${(contenu.length / 1024).toFixed(0)} Kio de SQL, chiffrés avec la clé ${empreinteCle(cle)}.`);

    // Trente jours, pas plus : ce que la fenêtre d'effacement promet (§14.13.3).
    const limite = Date.now() - JOURS_GARDES * 86_400_000;
    for (const f of readdirSync(dossier)) {
      if (!f.startsWith(`luminose-clients-${cible}-`)) continue;
      const chemin = join(dossier, f);
      if (statSync(chemin).mtimeMs < limite) { rmSync(chemin); console.log(`  retirée (plus de ${JOURS_GARDES} jours) : ${f}`); }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
