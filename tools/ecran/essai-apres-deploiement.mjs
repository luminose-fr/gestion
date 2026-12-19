#!/usr/bin/env node
// Essai après une mise en recette : la page s'affiche, et aucune erreur n'apparaît.
//
//   node tools/ecran/essai-apres-deploiement.mjs gestion   https://gestion-recette.luminose.fr
//   node tools/ecran/essai-apres-deploiement.mjs site      https://recette.luminose.fr
//
// Gestion : la page de connexion doit apparaître (formulaire ou bouton de clé d'accès), sans
// erreur JavaScript ni script bloqué par la politique de sécurité (la page blanche du
// 09/12/2026). Site : l'accueil et la prise de rendez-vous s'affichent avec leur marque
// « Recette », sans erreur. Sortie 1 au premier défaut : le déploiement est à reprendre.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [projet, base] = process.argv.slice(2);
if (!['gestion', 'site'].includes(projet) || !base) {
  console.error('usage : essai-apres-deploiement.mjs <gestion|site> <origine>');
  process.exit(2);
}

const PAGES = projet === 'gestion'
  ? [{ chemin: '/', attendu: 'input[type="password"], button:has-text("clé")' }]
  : [{ chemin: '/', attendu: '#luminose-recette' }, { chemin: '/rendez-vous.html', attendu: '#luminose-recette' }];

const CONNEXION_ABSENTE = projet === 'gestion';
// Deux messages connus, qui ne sont pas des défauts :
// - le compteur de visites que Cloudflare injecte de lui-même (static.cloudflareinsights.com),
//   bloqué par la politique de sécurité, comme voulu (rien n'est mesuré en recette) ;
// - le 401 de la session vérifiée avant connexion (console de gestion, essai non connecté).
// - sur le site en recette, les services tiers que la recette bloque exprès, pour rester inerte
//   (_recette/RELEVE.md du site) : Tag Manager, mesure des polices, Make, Calendly, Stripe,
//   Brevo, Mixpanel, Google Ads. Seul le blocage par la politique de sécurité est toléré.
const BLOQUES_EXPRES = /(googletagmanager|google-analytics|googleadservices|doubleclick|fonts\.net|make\.com|calendly|stripe|brevo|sendinblue|mixpanel|cloudflareinsights)\b/;
const tolere = (texte) => /static\.cloudflareinsights\.com/.test(texte)
  || (/violates the following Content Security Policy/.test(texte) && BLOQUES_EXPRES.test(texte))
  // le 401 : seulement celui de la session (console sans URL, ou réponse d'/auth/ ou d'/api/).
  || (CONNEXION_ABSENTE && /status of 401/.test(texte) && (!/https?:\/\//.test(texte) || /status of 401 \S+\/(auth|api)\//.test(texte)));

const nav = await chromium.launch();
const opts = { viewport: { width: 1280, height: 900 }, locale: 'fr-FR' };
if (projet === 'site') {
  // Le mot de passe : passé par l'environnement par mettre-en-recette.sh (jamais en argument),
  // sinon lu dans ~/.recette-mdp.
  const mdp = process.env.RECETTE_MOT_DE_PASSE || fs.readFileSync(path.join(os.homedir(), '.recette-mdp'), 'utf8').trim();
  opts.httpCredentials = { username: 'recette', password: mdp };
}
const ctx = await nav.newContext(opts);
let echec = 0;
for (const { chemin, attendu } of PAGES) {
  const page = await ctx.newPage();
  const erreurs = [];
  page.on('pageerror', (e) => erreurs.push(`erreur JS : ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !tolere(m.text()) && !/^Failed to load resource/.test(m.text())) erreurs.push(`console : ${m.text()}`); });
  page.on('requestfailed', (r) => { if (!tolere(r.url()) && !BLOQUES_EXPRES.test(r.url())) erreurs.push(`échec réseau : ${r.url()} (${r.failure()?.errorText ?? '?'})`); });
  page.on('response', (r) => { if (r.status() >= 400 && !tolere(`status of ${r.status()} ${r.url()}`)) erreurs.push(`${r.status()} ${r.url()}`); });
  const rep = await page.goto(base + chemin, { waitUntil: 'load', timeout: 45000 }).catch((e) => { erreurs.push(`chargement : ${e.message}`); return null; });
  if (rep && rep.status() >= 400) erreurs.push(`statut ${rep.status()}`);
  const visible = await page.locator(attendu).first().waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false);
  if (!visible) erreurs.push(`rien d'attendu à l'écran (${attendu}) : page blanche ?`);
  if (erreurs.length) { echec = 1; console.log(`DÉFAUT ${base}${chemin}\n  ${erreurs.slice(0, 8).join('\n  ')}`); }
  else console.log(`ok     ${base}${chemin}`);
  await page.close();
}
await nav.close();
process.exit(echec);
