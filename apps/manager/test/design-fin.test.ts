/**
 * « Comment on saura que c'est fini » (DESIGN.md) — les commandes `grep` de fin, devenues un
 * test (Florent, 19/12/2026). Mêmes motifs, mêmes exclusions que DESIGN.md : une exclusion
 * s'ajoute ici ET dans son tableau, jamais dans un seul des deux.
 *
 * Les premières doivent rendre zéro ligne ; les deux dernières, une liste courte et fermée :
 * ce qui n'est pas dans la liste ci-dessous est refusé, et l'ajouter se décide dans DESIGN.md.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative, resolve, sep } from 'node:path';

const APP = resolve(import.meta.dirname, '..');

const tousLesTsx = (dossier: string): string[] =>
  readdirSync(dossier).flatMap((nom) => {
    if (nom === 'node_modules' || nom === 'dist') return [];
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) return tousLesTsx(chemin);
    return nom.endsWith('.tsx') ? [chemin] : [];
  });

const TSX = tousLesTsx(APP);

type Filtre = { dossiers?: string[]; fichiers?: string[] };

/** `OPTS` de DESIGN.md : ni `ui/`, ni `charte/`, ni `Aujourdhui/`, ni `test/`. */
const OPTS: Filtre = { dossiers: ['ui', 'charte', 'Aujourdhui', 'test'] };
const MODALES = ['CommonModals.tsx', 'AnalysisModal.tsx', 'ConfirmSuppressionSerie.tsx', 'SubtitleConverter.tsx', 'PoserRendezVous.tsx', 'FenetreProfessionnel.tsx', 'LoginPage.tsx', 'Feedback.tsx'];
const LECTURE: Filtre = { dossiers: ['renderers'], fichiers: ['PsychedelicsCalculator.tsx'] };

const plus = (...f: Filtre[]): Filtre => ({
  dossiers: f.flatMap((x) => x.dossiers ?? []),
  fichiers: f.flatMap((x) => x.fichiers ?? []),
});

const garde = (f: Filtre) => (chemin: string) => {
  const dossiers = relative(APP, chemin).split(sep).slice(0, -1);
  return !dossiers.some((d) => f.dossiers?.includes(d)) && !f.fichiers?.includes(basename(chemin));
};

/** `grep -o` : chaque occurrence, avec son fichier, pour que l'échec dise où regarder. */
const occurrences = (motif: RegExp, f: Filtre) =>
  TSX.filter(garde(f)).flatMap((chemin) =>
    [...readFileSync(chemin, 'utf8').matchAll(new RegExp(motif.source, 'gm'))]
      .map((m) => `${relative(APP, chemin)} : ${m[0]}`));

const ZERO: [string, RegExp, Filtre][] = [
  ['taille de texte en pixels', /text-\[[0-9]+px\]/, OPTS],
  ['taille de texte hors échelle', /\btext-(base|xl|2xl|3xl)\b/, plus(OPTS, { fichiers: ['RichTextarea.tsx', 'PsychedelicsCalculator.tsx'] })],
  ['rayon hors échelle', /rounded-(sm|2xl|3xl)/, OPTS],
  ['largeur hors échelle', /max-w-(xs|sm|md|lg|2xl|4xl|5xl|64)\b/, plus(OPTS, { fichiers: MODALES })],
  ['bordure retirée de l’échelle', /border-brand-light|dark:border-dark-sec-bg/, OPTS],
  ['couleur de sens écrite à la main', /\b(green|emerald|amber|red|rose)-[0-9]+/, plus(OPTS, LECTURE)],
  ['graisse moyenne écrite à la main', /font-medium/, OPTS],
  ['sur-titre écrit à la main', /(^|[^:a-z-])uppercase\b/, plus(OPTS, { dossiers: ['renderers'], fichiers: ['SceneLuminose.tsx', 'ReelComposition.tsx'] })],
];

describe('DESIGN.md — les commandes de fin rendent zéro ligne', () => {
  it('le test lit bien les écrans', () => {
    expect(TSX.length).toBeGreaterThan(100);
  });
  for (const [nom, motif, filtre] of ZERO) {
    it(nom, () => {
      expect(occurrences(motif, filtre)).toEqual([]);
    });
  }
});

/**
 * Les deux listes « courtes et fermées » de DESIGN.md, relevées le 19/12/2026. Une nouvelle
 * valeur se décide dans DESIGN.md (son échelle), puis s'ajoute ici.
 */
const ESPACEMENTS = new Set<string>([
  'px-0.5 py-1', 'px-1 py-0.5', 'px-1 py-2', 'px-1.5 py-0.5', 'px-2 py-0.5', 'px-2 py-1',
  'px-2 py-1.5', 'px-2 py-2', 'px-2 py-3', 'px-2.5 py-1', 'px-2.5 py-1.5', 'px-3 py-1',
  'px-3 py-1.5', 'px-3 py-2', 'px-3 py-2.5', 'px-3 py-3', 'px-3 py-4', 'px-3.5 py-2',
  'px-3.5 py-3', 'px-4 py-1', 'px-4 py-2', 'px-4 py-2.5', 'px-4 py-3', 'px-4 py-3.5', 'px-4 py-4',
  'px-4 py-5', 'px-4 py-8', 'px-5 py-2', 'px-5 py-2.5', 'px-5 py-3', 'px-5 py-4', 'px-6 py-5',
  'px-6 py-6', 'px-7 py-2', 'px-8 py-3',
]);
const OMBRES = new Set<string>([
  'shadow-carte', 'shadow-fenetre', 'shadow-lg', 'shadow-marque', 'shadow-menu', 'shadow-xs',
]);

const valeurs = (motif: RegExp) =>
  [...new Set(TSX.flatMap((chemin) => [...readFileSync(chemin, 'utf8').matchAll(new RegExp(motif.source, 'g'))].map((m) => m[0])))].sort();

describe('DESIGN.md — les listes courtes et fermées', () => {
  it('les couples d’espacement intérieur (px-… py-…)', () => {
    expect(valeurs(/\bpx-[0-9.]+ py-[0-9.]+/).filter((v) => !ESPACEMENTS.has(v))).toEqual([]);
  });
  it('les ombres', () => {
    expect(valeurs(/shadow-[a-z0-9]+/).filter((v) => !OMBRES.has(v))).toEqual([]);
  });
});
