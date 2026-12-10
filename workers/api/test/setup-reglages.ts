/**
 * Dans les essais, ce qu'un environnement de test déclare (`env.PAGE_ORACLE`,
 * `env.GITHUB_TOKEN`…) tient lieu de ce que la console porterait : les
 * centaines d'essais écrits avant la règle « code ou console » (10/12/2026)
 * n'ont pas à passer par Réglages pour poser une adresse. En production, la
 * console seule fait foi (reglages.ts) — et `reglages.test.ts`, qui retire
 * cette doublure, le vérifie.
 */
import { vi } from 'vitest';

vi.mock('../src/reglages', async (importOriginal) => {
  const vrai = await importOriginal<typeof import('../src/reglages')>();
  const noms = [...vrai.REGLAGES_TEXTE.map((r) => r.nom as string), ...Object.values(vrai.CLES_DU_WORKER)];
  return {
    ...vrai,
    avecReglages: async (env: any) => {
      const regle: any = await vrai.avecReglages(env);
      if (regle === env) return env;
      for (const nom of noms) if (regle[nom] === undefined && env[nom] !== undefined) regle[nom] = env[nom];
      return regle;
    },
  };
});
