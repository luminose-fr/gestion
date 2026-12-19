#!/usr/bin/env node
// Captures d'écran des écrans modifiés, à regarder AVANT d'annoncer « c'est fait ».
// 360, 390 et 1280 px, en clair et en sombre : 6 images par page. Tourne sur la VM
// (le navigateur de Playwright y est installé).
//
//   node tools/ecran/captures.mjs gestion /#clients /#agenda          console locale (npm run dev + dev:api)
//   node tools/ecran/captures.mjs site /rendez-vous.html /stages/      site en recette
//   options : --base <origine> (autre origine), --sortie <dossier> (défaut ~/captures/<projet>/<date-heure>)
//
// Connexion : la console locale reçoit une session signée avec le secret de développement de
// workers/api/.dev.vars, le site de recette avec ~/.recette-mdp. Le script les lit
// lui-même : ils ne passent jamais par la ligne de commande ni par Claude.
//
// Sortie 1 si une page renvoie une erreur (statut ≥ 400, erreur JavaScript, règle de
// sécurité qui bloque un script) : la capture est faite quand même, pour voir.
// Né de la rétro-analyse du 19/12/2026 (12 défauts visibles annoncés comme faits).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = path.dirname(fileURLToPath(import.meta.url));
const depot = path.resolve(ici, '../..');
const LARGEURS = [360, 390, 1280];
const THEMES = ['light', 'dark'];

const args = process.argv.slice(2);
const projet = args.shift();
if (!['gestion', 'site'].includes(projet)) {
  console.error('usage : captures.mjs <gestion|site> <chemin> [chemin…] [--base <origine>] [--sortie <dossier>]');
  process.exit(2);
}
const option = (nom) => { const i = args.indexOf(nom); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const base = option('--base') ?? (projet === 'gestion' ? 'http://localhost:7860' : 'https://recette.luminose.fr');
const horodatage = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
const sortie = option('--sortie') ?? path.join(os.homedir(), 'captures', projet, horodatage);
const chemins = args.length ? args : ['/'];
fs.mkdirSync(sortie, { recursive: true });

function lireVars(fichier) {
  const vars = {};
  for (const ligne of fs.readFileSync(fichier, 'utf8').split('\n')) {
    const m = ligne.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (m) vars[m[1]] = m[2];
  }
  return vars;
}

async function contexte(nav, largeur, theme) {
  const opts = {
    viewport: { width: largeur, height: largeur < 800 ? 800 : 900 },
    colorScheme: theme, locale: 'fr-FR', timezoneId: 'Europe/Paris',
    deviceScaleFactor: 1, isMobile: largeur < 800, hasTouch: largeur < 800,
    reducedMotion: 'reduce', // les apparitions en fondu sont finies au moment de la capture
  };
  if (projet === 'site' && base.includes('recette')) {
    const mdp = fs.readFileSync(path.join(os.homedir(), '.recette-mdp'), 'utf8').trim();
    opts.httpCredentials = { username: 'recette', password: mdp };
  }
  const ctx = await nav.newContext(opts);
  if (projet === 'gestion') {
    // Console LOCALE seulement : une session « mot de passe + clé d'accès » signée avec le secret
    // de développement de workers/api/.dev.vars, pour ouvrir aussi les écrans des clients (une
    // session au seul mot de passe y reçoit 403). Ces valeurs ne servent qu'au poste local.
    if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) {
      throw new Error('captures de gestion : la console locale seulement (http://localhost:7860)');
    }
    const vars = lireVars(path.join(depot, 'workers/api/.dev.vars'));
    const secret = vars.SESSION_SECRET || vars.AUTH_PASSWORD;
    const charge = btoa(JSON.stringify({ token: crypto.randomUUID(), expiresAt: Date.now() + 3600e3, af: 1 }));
    const cle = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const signature = Buffer.from(await crypto.subtle.sign('HMAC', cle, new TextEncoder().encode(charge))).toString('base64');
    await ctx.addCookies([{ name: 'luminose_dev_session', value: encodeURIComponent(`${charge}.${signature}`), url: base }]);
  }
  return ctx;
}

const CONNEXION_ABSENTE = false;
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
let defauts = 0;
const rapport = [];
for (const chemin of chemins) {
  for (const theme of THEMES) {
    for (const largeur of LARGEURS) {
      const ctx = await contexte(nav, largeur, theme);
      const page = await ctx.newPage();
      const erreurs = [];
      page.on('pageerror', (e) => erreurs.push(`erreur JS : ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error' && !tolere(m.text()) && !/^Failed to load resource/.test(m.text())) erreurs.push(`console : ${m.text()}`); });
      page.on('requestfailed', (r) => { if (!tolere(r.url()) && !BLOQUES_EXPRES.test(r.url())) erreurs.push(`échec réseau : ${r.url()} (${r.failure()?.errorText ?? '?'})`); });
      page.on('response', (r) => { if (r.status() >= 400 && !tolere(`status of ${r.status()} ${r.url()}`)) erreurs.push(`${r.status()} ${r.url()}`); });
      const rep = await page.goto(base + chemin, { waitUntil: 'load', timeout: 45000 }).catch((e) => { erreurs.push(`chargement : ${e.message}`); return null; });
      if (rep && rep.status() >= 400) erreurs.push(`statut ${rep.status()}`);
      // Sur le site, le bandeau des cookies cache le bas de l'écran : on le referme par « Refuser »
      // (le choix le plus discret ; rien n'est mesuré en recette de toute façon).
      if (projet === 'site') await page.getByRole('button', { name: 'Refuser' }).first().click({ timeout: 1500 }).catch(() => {});
      await page.waitForTimeout(1200);
      const nom = `${chemin.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'accueil'}-${largeur}-${theme === 'light' ? 'clair' : 'sombre'}.png`;
      await page.screenshot({ path: path.join(sortie, nom), fullPage: true });
      if (erreurs.length) defauts++;
      rapport.push(`${erreurs.length ? 'DÉFAUT' : 'ok    '} ${nom}${erreurs.length ? '\n         ' + erreurs.slice(0, 5).join('\n         ') : ''}`);
      await ctx.close();
    }
  }
}
await nav.close();
console.log(rapport.join('\n'));
console.log(`\n${rapport.length} captures dans ${sortie}${defauts ? ` — ${defauts} avec défaut` : ''}`);
console.log('À REGARDER, une par une, avant d’annoncer quoi que ce soit.');
process.exit(defauts ? 1 : 0);
