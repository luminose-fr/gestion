/**
 * Une seule écriture d'une heure (« 11 h 00 ») et d'une adresse (« 75011 Paris » sur une
 * ligne), dans tout gestion (Florent, 19/12/2026, règle 6 de CLAUDE.md).
 *
 * Les deux écritures vivent dans `packages/pratique/src/ecriture.ts` : `heureLue`,
 * `heurePleine`, `lignesAdresse`. Ce test lit les SOURCES — console,
 * Workers, paquets — et refuse toute autre façon de fabriquer une heure ou une adresse,
 * parce qu'un essai d'écran ne verrait que les écrans qu'il ouvre.
 *
 * Une durée (« dans 2 h 05 », « 1 h ») n'est pas une heure du jour : la ligne qui en
 * écrit une porte le mot `durée` en commentaire, et passe.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const RACINE = resolve(import.meta.dirname, '..', '..', '..');
const CODE = /\.(ts|tsx|js|mjs)$/;
const ECARTES = new Set(['node_modules', 'dist', 'test', 'tests', '__tests__', 'fixtures', 'coverage', 'genere', 'essai']);

/** Le seul module qui écrit une heure ou une adresse, et celui du temps de Paris qu'il lit. */
const MODULE = new Set(['packages/pratique/src/ecriture.ts', 'packages/pratique/src/temps.ts']);

/**
 * Les écarts, chacun avec sa raison. Un écart s'ajoute ici, pas dans le code : c'est ici
 * que la revue le voit.
 */
const ECARTS: Record<string, string> = {
  // La valeur d'un champ d'heure (`<input type="time">`) s'écrit « 09:30 » : c'est le format
  // du navigateur, pas une heure lue. L'affichage passe par heureTexte → heureLue.
  'apps/manager/components/Clients/commun.tsx': 'valeur des champs d’heure',
  // `packages/editorial` n'importe rien (règle 2 de CLAUDE.md) : momentDuFait refait l'écriture
  // « 10 h 42 », et packages/editorial/test/fil.test.ts la vérifie.
  'packages/editorial/src/fil.ts': 'paquet sans dépendance',
};

/** Ceux qui écrivent « 1er » eux-mêmes : le paquet sans dépendance, et le libellé de Stancer. */
const DATES_A_PART = new Set([
  'packages/editorial/src/etape.ts', 'packages/editorial/src/fil.ts', 'workers/api/src/stancer-libelle.ts',
]);

const fichiers = (dossier: string): string[] =>
  readdirSync(dossier).flatMap((nom) => {
    if (ECARTES.has(nom)) return [];
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return fichiers(chemin);
    return CODE.test(nom) && !/\.(test|spec)\./.test(nom) ? [chemin] : [];
  });

const SOURCES = [
  join(RACINE, 'apps', 'manager'),
  ...readdirSync(join(RACINE, 'workers')).map((w) => join(RACINE, 'workers', w, 'src')),
  ...readdirSync(join(RACINE, 'packages')).map((p) => join(RACINE, 'packages', p, 'src')),
].filter((d) => { try { return statSync(d).isDirectory(); } catch { return false; } })
  .flatMap(fichiers)
  .map((f) => relative(RACINE, f).split('\\').join('/'))
  .filter((f) => !MODULE.has(f));

/** Les lignes de code, sans les commentaires (qui citent souvent l'écriture refusée pour l'expliquer). */
const lignes = (f: string): { n: number; code: string; brut: string }[] => {
  let dansBloc = false;
  return readFileSync(join(RACINE, f), 'utf8').split('\n').map((brut, i) => {
    let code = brut;
    if (dansBloc) {
      const fin = code.indexOf('*/');
      if (fin < 0) return { n: i + 1, code: '', brut };
      code = code.slice(fin + 2); dansBloc = false;
    }
    code = code.replace(/\/\*.*?\*\//g, '');
    const debut = code.indexOf('/*');
    if (debut >= 0) { dansBloc = true; code = code.slice(0, debut); }
    code = code.replace(/(^|[^:'"`\\])\/\/.*$/, '$1');
    return { n: i + 1, code, brut };
  });
};

type Regle = { nom: string; motif: RegExp; sauf?: (ligne: string) => boolean };

const DUREE = (brut: string) => /\bdurée\b/i.test(brut);

const HEURES: Regle[] = [
  { nom: 'remplacer « : » par « h »', motif: /\.replace\(\s*(['"`]:['"`]|\/:\/)\s*,\s*['"`] ?h ?['"`]/ },
  { nom: 'une heure fabriquée dans un gabarit', motif: /\}\s?h(\s\$\{|\s?00\b|\$\{)/, sauf: DUREE },
  { nom: 'une heure mise en forme par Intl', motif: /\bhour\s*:\s*['"](2-digit|numeric)['"]|toLocaleTimeString\s*\(/ },
  { nom: 'une heure écrite « 9h30 »', motif: /['"`>][^'"`<]*\b\d{1,2}h\d{2}\b/, sauf: (l) => /['"`]M[\d.]/.test(l) /* un tracé SVG */ },
  { nom: 'une heure écrite « à 9 h », sans minutes', motif: /['"`>][^'"`<]*(?<![\p{L}\d])à \d{1,2} h(?![\p{L}\d])(?! \d{2})/u, sauf: DUREE },
];

const ADRESSES: Regle[] = [
  { nom: 'un code postal assemblé hors de lignesAdresse', motif: /\$\{[^}]*(code_postal|codePostal)[^}]*\}|\[[^\]]*(code_postal|codePostal)[^\]]*\bville\b[^\]]*\]\s*\.\s*(filter|join)/ },
];

const fautes = (regles: Regle[]) =>
  SOURCES.flatMap((f) => (ECARTS[f] && regles === HEURES ? [] : lignes(f).flatMap(({ n, code, brut }) =>
    regles.filter((r) => r.motif.test(code) && !(r.sauf?.(brut))).map((r) => `${f}:${n} — ${r.nom} : ${brut.trim().slice(0, 140)}`))));

describe('une seule écriture, partout dans gestion', () => {
  it('parcourt bien les sources (le test ne passe pas à vide)', () => {
    expect(SOURCES.length).toBeGreaterThan(100);
    expect(SOURCES).toContain('workers/api/src/clients/messages-seances.ts');
  });

  it('une heure s’écrit « 11 h 00 », par heureLue ou heurePleine — nulle part ailleurs', () => {
    expect(fautes(HEURES)).toEqual([]);
  });

  it('une adresse met le code postal et la ville sur une ligne, par lignesAdresse — nulle part ailleurs', () => {
    expect(fautes(ADRESSES)).toEqual([]);
  });

  it('le premier du mois s’écrit « 1er » : une date en lettres passe par dateLue — nulle part ailleurs', () => {
    expect(SOURCES.filter((f) => !DATES_A_PART.has(f)).flatMap((f) => lignes(f)
      .filter(({ code }) => /(DateTimeFormat|toLocaleDateString)\('fr-FR',.*day: 'numeric'/.test(code))
      .map(({ n, brut }) => `${f}:${n} ${brut.trim()}`))).toEqual([]);
  });

  it('les motifs attrapent bien ce qu’ils refusent (le test ne passe pas à vide)', () => {
    const attrape = (regles: Regle[], l: string) => regles.some((r) => r.motif.test(l) && !r.sauf?.(l));
    for (const l of ["x.replace(':', ' h ')", 'return `${h} h ${m}`;', "{ hour: '2-digit' }", "<p>à 9h30</p>", "'Rendez-vous à 9 h'"]) {
      expect(attrape(HEURES, l), l).toBe(true);
    }
    for (const l of ['heureLue(t)', "'9 h 30'", 'return `dans ${h} h`; // une durée, pas une heure du jour']) {
      expect(attrape(HEURES, l), l).toBe(false);
    }
    expect(attrape(ADRESSES, '`${c.code_postal} ${c.ville}`')).toBe(true);
    expect(attrape(ADRESSES, '[f.codePostal, f.ville].filter(Boolean)')).toBe(true);
  });

  it('les écarts nommés existent encore (un écart sans fichier s’enlève)', () => {
    for (const f of Object.keys(ECARTS)) expect(SOURCES).toContain(f);
  });
});
