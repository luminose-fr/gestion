/**
 * Dans les essais, ce qu'un environnement de test déclare (`env.PAGE_ORACLE`,
 * `env.GITHUB_TOKEN`…) tient lieu de ce que la console porterait : les
 * centaines d'essais écrits avant la règle « code ou console » (10/12/2026)
 * n'ont pas à passer par Réglages pour poser une adresse. En production, la
 * console seule fait foi (reglages.ts) — et `reglages.test.ts`, qui retire
 * cette doublure, le vérifie.
 */
import { vi } from 'vitest';

// Les clés des fournisseurs, de même : la console d'abord, puis le secret d'avant.
vi.mock('../src/keys', async (importOriginal) => {
  const vrai = await importOriginal<typeof import('../src/keys')>();
  return {
    ...vrai,
    resolveApiKey: async (env: any, id: string) => {
      const posee = env?.DB ? await vrai.readStoredKey(env, id) : null;
      const nom = vrai.SECRETS_D_AVANT[id];
      return posee ?? ((nom && typeof env[nom] === 'string' && env[nom].trim()) || null);
    },
  };
});

vi.mock('../src/reglages', async (importOriginal) => {
  const vrai = await importOriginal<typeof import('../src/reglages')>();
  // Les pages déduites de l'adresse du site : un essai peut encore poser l'une d'elles seule.
  const noms = [...vrai.REGLAGES_TEXTE.map((r) => r.nom as string), ...Object.values(vrai.CLES_DU_WORKER), 'PAGE_PAIEMENT', 'PAGE_INSCRIPTION', 'PAGE_CRENEAU', 'PAGE_ORACLE'];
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
