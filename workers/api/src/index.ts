/**
 * Worker API — gestion.luminose.fr
 *
 *   /auth/login   authentification (jeton signé, §7)
 *   /api/*        l'API sur D1, seule utilisée par le front
 *   /api/export   sauvegarde JSON complète (§9.4)
 *   /api/settings clés des fournisseurs — en écriture seule (§5.5)
 *   /api/models/catalogue  explorateur OpenRouter — filtre, ne décide pas (§5.6)
 *   /api/corpus   le corpus, EN LECTURE SEULE — embarqué au déploiement, 0 requête D1
 *   /api/inbox    les captures — le SEUL store en écriture de la console
 *   /api/environnement  où l'on est, et si la base des clients est reliée (§14.8)
 *   /api/clients  la base des clients — liaison CLIENTS facultative (§14) : les fiches,
 *                 leurs notes, leur personne de confiance (§15.3)
 *   /api/seances  les séances, leurs notes, l'agenda par ses décisions (§15.3)
 *   /api/evenements, /api/inscriptions  les journées et leurs places (§15.3)
 *   /api/professionnels  les professionnels (§15.3)
 *   /api/reservation  types, semaine type, dates d'exception, réglages (§15.3)
 *   /api/messages     les modèles des e-mails automatiques, et l’état du Flux (Réglages › Flux)
 *   /api/portes   l'état des portes et l'interrupteur de la porte publique (§14.5)
 *
 * Aucun CORS : le front partage l'origine de cette API (SPEC §1.2).
 */
import { Hono } from 'hono';
import { z, ZodError } from 'zod';
import { Refus } from './refus';
import type { Contexte, Env } from './env';
import { createSessionToken, verifySessionToken, getSessionSecret, sessionDe, cookieSession, empreinteSession, expirationSession, sessionRevoquee, fermerToutesLesSessions } from './auth';
import { routeOuverteAuMcp, verifierJetonMcp } from './acces-mcp';
import { clesEnSortie, inscrire, nombreDeCles, optionsConnexion, optionsConnexionSeule, optionsInscription, retirerCle, siteAttendu, verifierConnexion } from './cles-acces';
import { contents } from './routes/contents';
import { series } from './routes/series';
import { models } from './routes/models';
import { ai } from './routes/ai';
import { iaMcp, executerDemande, purgerIa } from './routes/ia-mcp';
import { exportRoute } from './routes/export';
import { settings } from './routes/settings';
import { avecReglages } from './reglages';
import { catalogue } from './routes/catalogue';
import { corpus } from './routes/corpus';
import { inbox } from './routes/inbox';
import { mesures } from './routes/mesures';
import { quotas } from './routes/quotas';
import { transcription } from './routes/transcription';
import { montage } from './routes/montage';
import { veille } from './routes/veille';
import { lancerVeille } from './veille';
import { originesAcceptees } from './environnement';
import { emettreCode, echangerCode } from './pont-app';
import { familleDe, signaler, FAMILLES_DU_SITE } from './changements';
import { environnement } from './routes/environnement';
import { clients } from './routes/clients';
import { portes } from './routes/portes';
import { DECLENCHEURS } from './declencheurs';
import { passer, passageAChange } from './clients/passage';
// Les entrées nommées de la porte (SPEC §14.3) : sans adresse, atteintes par la seule liaison de service.
export { PortePublique } from './clients/portes/entrees';
export { Changements } from './changements';
import { seances } from './routes/seances';
import { evenements, inscriptions } from './routes/evenements';
import { professionnels } from './routes/professionnels';
import { reservation } from './routes/reservation';
import { messages } from './routes/messages';
import { agenda } from './routes/agenda';
import { appareils } from './routes/appareils';
import { oracle } from './routes/oracle';
import { sante } from './routes/sante';

const app = new Hono<Contexte>();

// Aucun CORS : le front est servi sur la MÊME origine que cette API
// (gestion.luminose.fr, route /api/* de wrangler.toml — SPEC §1.2). Il n'y a
// donc plus de liste d'origines à tenir à jour, ni de préflight. En local, le
// proxy de Vite reproduit la même situation.

// ── Authentification ─────────────────────────────────────────────────────

// Les cookies exigent une vérification d'origine, y compris à la connexion (CSRF).
app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('Origin');
    // L'origine acceptée est celle de l'environnement, et elle seule (SPEC §14.5) :
    // la recette n'accepte pas la page de production, ni l'inverse.
    if (c.req.header('Sec-Fetch-Site') === 'cross-site' ||
        (origin && !originesAcceptees(c.env, c.req.url).includes(origin))) {
      return c.json({ error: 'Origine refusée' }, 403);
    }
  }
  await next();
  // Une écriture réussie se signale à l'app Mac (SPEC §17.5) : seulement le nom
  // de sa famille, jamais la donnée.
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) && c.res.status < 400) {
    const famille = familleDe(new URL(c.req.url).pathname);
    let ctx: { waitUntil(p: Promise<unknown>): void } | undefined;
    try { ctx = c.executionCtx; } catch { ctx = undefined; }
    if (famille && famille !== 'changements') signaler(c.env, ctx, [famille]);
  }
});

const LoginSchema = z.object({ username: z.string().min(1).max(200), password: z.string().min(1).max(1024) });
app.post('/auth/login', async (c) => {
  if (!c.env.AUTH_USERNAME || !c.env.AUTH_PASSWORD || !getSessionSecret(c.env)) {
    return c.json({ error: 'Authentification non configurée.' }, 503);
  }
  const fenetre = 15 * 60 * 1000;
  const debut = Math.floor(Date.now() / fenetre) * fenetre;
  const cle = await empreinteSession(`${c.req.header('CF-Connecting-IP') ?? 'local'}:${debut}`);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM login_attempts WHERE expires_at <= ?').bind(Date.now()),
    c.env.DB.prepare('INSERT INTO login_attempts (key, attempts, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1').bind(cle, debut + fenetre),
  ]);
  const compteur = await c.env.DB.prepare('SELECT attempts FROM login_attempts WHERE key = ?').bind(cle).first<{ attempts: number }>();
  if ((compteur?.attempts ?? 0) > 20) {
    c.header('Retry-After', String(Math.ceil((debut + fenetre - Date.now()) / 1000)));
    return c.json({ error: 'Trop de tentatives. Réessayez dans quelques minutes.' }, 429);
  }
  const input = LoginSchema.safeParse(await c.req.json());
  if (!input.success) return c.json({ error: 'Identifiants incorrects' }, 401);
  // Les deux condensats ont la même longueur ; la comparaison ne dépend pas du premier écart.
  const fourni = await empreinteSession(JSON.stringify([input.data.username, input.data.password]));
  const attendu = await empreinteSession(JSON.stringify([c.env.AUTH_USERNAME, c.env.AUTH_PASSWORD]));
  let ecart = 0;
  for (let i = 0; i < attendu.length; i++) ecart |= fourni.charCodeAt(i) ^ attendu.charCodeAt(i);
  if (ecart) return c.json({ error: 'Identifiants incorrects' }, 401);
  // Le second facteur (SPEC §14.11, S4) : s'il y a une clé d'accès, pas de session sans elle.
  if (await nombreDeCles(c.env.DB) > 0) {
    const site = siteAttendu(c.env, c.req.url, c.req.header('Origin'));
    return c.json({ etape: 'cle', options: await optionsConnexion(c.env.DB, site, Date.now()) });
  }
  const sessionToken = await createSessionToken(c.env, false);
  c.header('Set-Cookie', cookieSession(c.req.url, sessionToken));
  // Le champ est conservé pour les anciens clients pendant la bascule ; le nouveau front ne le stocke plus.
  return c.json({ success: true, sessionToken });
});

/**
 * La clé seule (Florent, 13/12/2026) : le défi que la page de connexion
 * présente au navigateur, sans identifiant. `{ aucune: true }` quand aucune clé
 * n'existe encore : la page passe alors au mot de passe.
 */
app.post('/auth/cle/options', async (c) => {
  if (!getSessionSecret(c.env)) return c.json({ error: 'Authentification non configurée.' }, 503);
  const site = siteAttendu(c.env, c.req.url, c.req.header('Origin'));
  const options = await optionsConnexionSeule(c.env.DB, getSessionSecret(c.env), site, Date.now());
  return c.json(options ? { options } : { aucune: true });
});

/** La clé d'accès répond à un défi : celui de la clé seule, ou celui posé après le mot de passe. */
const ReponseCle = z.object({ id: z.string().min(1).max(1024), response: z.object({ clientDataJSON: z.string().max(10_000) }).passthrough() }).passthrough();
app.post('/auth/cle/connexion', async (c) => {
  const lu = ReponseCle.safeParse(await c.req.json().catch(() => null));
  if (!lu.success) return c.json({ error: 'Clé d’accès refusée' }, 401);
  const site = siteAttendu(c.env, c.req.url, c.req.header('Origin'));
  if (!(await verifierConnexion(c.env.DB, getSessionSecret(c.env), site, lu.data as never, Date.now()))) {
    return c.json({ error: 'Clé d’accès refusée. Reprenez la connexion.' }, 401);
  }
  const sessionToken = await createSessionToken(c.env, true);
  c.header('Set-Cookie', cookieSession(c.req.url, sessionToken));
  return c.json({ success: true });
});

/**
 * Les familles de la base des clients : une session sans clé d'accès ne les
 * ouvre pas (SPEC §14.11, S4). L'éditorial reste ouvert au mot de passe.
 */
const FAMILLES_CLIENTS = ['/api/clients', '/api/portes', '/api/seances', '/api/evenements', '/api/inscriptions',
  '/api/professionnels', '/api/reservation', '/api/messages', '/api/agenda', '/api/appareils', '/api/oracle', '/api/sante', '/v1/'];
const ouvreLesClients = (chemin: string) => FAMILLES_CLIENTS.some((f) => chemin === f || chemin.startsWith(f.endsWith('/') ? f : `${f}/`));

/**
 * Toute route hors /auth/login exige un jeton valide : celui de la session —
 * cookie, ou en-tête pendant la bascule —, ou celui du serveur MCP, qui n'ouvre
 * que sa liste fermée de routes (acces-mcp.ts). Les routes savent ensuite qui
 * les appelle, et le serveur MCP n'y écrit que ce qui lui est accordé.
 */
const requireSession = async (c: any, next: () => Promise<void>) => {
  // Le retour de Google (routes/agenda.ts) n'a pas la session — cookie SameSite=Strict — :
  // son état signé l'authentifie, et il ne fait que poser l'autorisation de l'agenda.
  if (c.req.method === 'GET' && new URL(c.req.url).pathname === '/api/agenda/retour') return next();
  const porteur = c.req.header('Authorization');
  if (porteur?.startsWith('Bearer ')) {
    const verdict = await verifierJetonMcp(porteur.slice('Bearer '.length).trim(), c.env);
    if (!verdict.valide) return c.json({ error: `Non authentifié - ${verdict.erreur}` }, 401);
    if (!routeOuverteAuMcp(c.req.method, new URL(c.req.url).pathname)) {
      return c.json({ error: 'Route fermée au serveur MCP : il ne lit et n’écrit que les contenus et les séries, et n’interroge que les modèles par sa route.' }, 403);
    }
    c.set('appelant', 'mcp');
    return next();
  }

  const jeton = sessionDe(c.req.raw);
  const check = await verifySessionToken(jeton, c.env);
  if (!check.valid) return c.json({ error: `Non authentifié - ${check.error}` }, 401);
  if (await sessionRevoquee(c.env.DB, jeton!, Date.now())) return c.json({ error: 'Session révoquée' }, 401);
  if (!check.deuxFacteurs && ouvreLesClients(new URL(c.req.url).pathname)) {
    return c.json({ error: 'Les données des clients s’ouvrent avec une clé d’accès. Créez-en une dans Réglages › Sécurité.', code: 'cle_acces' }, 403);
  }
  c.set('deuxFacteurs', check.deuxFacteurs);
  c.set('appelant', 'console');
  await next();
};

app.use('/api/*', requireSession);
app.use('/v1/*', requireSession);
app.use('/auth/session', requireSession);
app.use('/auth/logout', requireSession);
app.use('/auth/cles', requireSession);
app.use('/auth/cles/*', requireSession);
app.get('/auth/session', async (c) => {
  c.header('Set-Cookie', cookieSession(c.req.url, sessionDe(c.req.raw)!));
  return c.json({ authenticated: true, deuxFacteurs: c.get('deuxFacteurs') === true, cles: await nombreDeCles(c.env.DB) });
});

// ── Les clés d'accès, dans Réglages › Sécurité ───────────────────────────
// La première clé s'ajoute au mot de passe seul ; les suivantes demandent une
// session ouverte avec une clé : un mot de passe volé n'ajoute pas la sienne.
const peutAjouter = async (c: any) => c.get('deuxFacteurs') === true || (await nombreDeCles(c.env.DB)) === 0;
app.get('/auth/cles', async (c) => c.json({ cles: await clesEnSortie(c.env.DB), deuxFacteurs: c.get('deuxFacteurs') === true }));
app.post('/auth/cles/options', async (c) => {
  if (!(await peutAjouter(c))) return c.json({ error: 'Reconnectez-vous avec une clé d’accès pour en ajouter une autre.' }, 403);
  const site = siteAttendu(c.env, c.req.url, c.req.header('Origin'));
  return c.json(await optionsInscription(c.env.DB, site, c.env.ENVIRONNEMENT ?? 'local', Date.now()));
});
const NouvelleCle = z.object({ reponse: ReponseCle, appareil: z.string().trim().max(60).nullable().optional() });
app.post('/auth/cles', async (c) => {
  if (!(await peutAjouter(c))) return c.json({ error: 'Reconnectez-vous avec une clé d’accès pour en ajouter une autre.' }, 403);
  const lu = NouvelleCle.safeParse(await c.req.json().catch(() => null));
  if (!lu.success) return c.json({ error: 'Réponse de la clé illisible.' }, 400);
  const site = siteAttendu(c.env, c.req.url, c.req.header('Origin'));
  if (!(await inscrire(c.env.DB, site, lu.data.reponse as never, lu.data.appareil || null, Date.now()))) {
    return c.json({ error: 'La clé n’a pas été enregistrée. Recommencez.' }, 400);
  }
  // La clé vient d'être prouvée : la session vaut désormais deux facteurs.
  const ancienne = sessionDe(c.req.raw)!;
  const sessionToken = await createSessionToken(c.env, true);
  await c.env.DB.prepare('INSERT OR IGNORE INTO auth_revocations (token_hash, expires_at) VALUES (?, ?)')
    .bind(await empreinteSession(ancienne), expirationSession(ancienne)).run();
  c.header('Set-Cookie', cookieSession(c.req.url, sessionToken));
  return c.json({ success: true }, 201);
});
app.delete('/auth/cles/:id', async (c) => {
  if (c.get('deuxFacteurs') !== true) return c.json({ error: 'Reconnectez-vous avec une clé d’accès pour en retirer une.' }, 403);
  if ((await nombreDeCles(c.env.DB)) <= 1) return c.json({ error: 'C’est la seule clé : ajoutez-en une autre avant de la retirer.' }, 409);
  if (!(await retirerCle(c.env.DB, c.req.param('id')))) return c.json({ error: 'Clé introuvable.' }, 404);
  // Une clé retirée, c'est souvent un appareil perdu : ses sessions se ferment avec elle
  // (revue du 19/12/2026). Toutes se ferment ; celle de cet écran se rouvre aussitôt.
  const maintenant = Date.now();
  await fermerToutesLesSessions(c.env.DB, maintenant).run();
  c.header('Set-Cookie', cookieSession(c.req.url, await createSessionToken(c.env, true)));
  return c.json({ success: true });
});
app.post('/auth/logout', async (c) => {
  const jeton = sessionDe(c.req.raw)!;
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM auth_revocations WHERE expires_at <= ?').bind(Date.now()),
    c.env.DB.prepare('INSERT OR IGNORE INTO auth_revocations (token_hash, expires_at) VALUES (?, ?)')
      .bind(await empreinteSession(jeton), expirationSession(jeton)),
  ]);
  c.header('Set-Cookie', cookieSession(c.req.url, '', 0));
  return c.json({ success: true });
});

// ── Le pont de l'app Mac (SPEC §17.2) ───────────────────────────────────
// La page de la console, déjà connectée, demande un code pour l'app ; l'app
// l'échange contre son propre jeton, qu'elle présente en `X-Session-Token`.
const DemandeCode = z.object({ defi: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
app.use('/auth/app/code', requireSession);
app.post('/auth/app/code', async (c) => {
  const lu = DemandeCode.safeParse(await c.req.json().catch(() => null));
  if (!lu.success) return c.json({ error: 'Demande de l’app illisible. Relancez la connexion depuis l’app.' }, 400);
  return c.json({ code: await emettreCode(c.env, lu.data.defi, c.get('deuxFacteurs') === true, Date.now()) });
});
const DemandeEchange = z.object({ code: z.string().min(1).max(2000), verificateur: z.string().min(43).max(128) });
app.post('/auth/app/echange', async (c) => {
  const lu = DemandeEchange.safeParse(await c.req.json().catch(() => null));
  const fait = lu.success ? await echangerCode(c.env, lu.data.code, lu.data.verificateur, Date.now()) : { ok: false as const };
  if (!fait.ok) return c.json({ error: 'Connexion de l’app refusée. Relancez-la depuis l’app.' }, 401);
  return c.json({ jeton: fait.jeton, expireLe: fait.expireLe, deuxFacteurs: fait.deuxFacteurs });
});

// ── Les changements, pour l'app Mac (SPEC §17.5) ──────────────────────────
// Les versions de chaque famille, pour se remettre à niveau ; l'abonnement par
// websocket passe par `abonnement`, plus bas, avant Hono.
app.get('/api/changements', async (c) => {
  if (!c.env.CHANGEMENTS) return c.json({ versions: {} });
  return c.env.CHANGEMENTS.get(c.env.CHANGEMENTS.idFromName('gestion')).fetch(new Request(c.req.url));
});

// ── Routes ───────────────────────────────────────────────────────────────

app.route('/api/contents', contents);
app.route('/api/series', series);
app.route('/api/models', models);
// Avant /api/models pour la lisibilité seulement : aucune route de `models`
// ne capte /catalogue, il n'y a pas de GET /:id.
app.route('/api/models/catalogue', catalogue);
// Même remarque : `models` n'a ni GET /:id ni POST /:id/… — rien ne capte /veille.
app.route('/api/models/veille', veille);
app.route('/api/ai/mcp', iaMcp);
app.route('/api/ai', ai);
app.route('/api/export', exportRoute);
app.route('/api/settings', settings);
app.route('/api/corpus', corpus);
app.route('/api/inbox', inbox);
app.route('/api/mesures', mesures);
app.route('/api/quotas', quotas);
app.route('/api/transcription', transcription);
app.route('/api/montage', montage);
app.route('/api/environnement', environnement);
// La base des clients (SPEC §14) : 409 tant que la liaison CLIENTS est absente.
app.route('/api/clients', clients);
app.route('/api/portes', portes);
// La console des clients (SPEC §15.3) : chaque famille a son gestionnaire
// d'erreurs (routes/clients-commun.ts), qui ne recopie ni un champ inconnu ni
// le message d'une panne.
app.route('/api/seances', seances);
app.route('/api/evenements', evenements);
app.route('/api/inscriptions', inscriptions);
app.route('/api/professionnels', professionnels);
app.route('/api/reservation', reservation);
app.route('/api/messages', messages);
app.route('/api/agenda', agenda);
app.route('/api/appareils', appareils);
app.route('/api/oracle', oracle);
app.route('/api/sante', sante);

app.notFound((c) => c.json({ error: 'Not found' }, 404));

/**
 * Trois familles, et une seule mérite d'être journalisée.
 *
 * Une entrée invalide est une erreur du client (400), pas une panne (500) :
 * on renvoie le détail zod pour que l'appelant sache quoi corriger.
 *
 * Un `Refus` porte son propre statut et son propre message : il passe dans
 * `error`, que le front affiche, et non dans `detail`, que personne ne lit.
 * Il ne s'écrit PAS dans les journaux — « aucune clé configurée » n'est pas
 * un incident, et une ligne d'erreur qui se déclenche pour tout ne réveille
 * plus personne. C'est le même raisonnement que le point de passage unique du
 * §3.5.1, pris par l'autre bout : ne signaler que ce qui mérite un regard.
 *
 * Le reste est une vraie panne : 500, et la trace part dans les journaux.
 */
app.onError((err, c) => {
  if (err instanceof SyntaxError) return c.json({ error: 'JSON invalide' }, 400);
  if (err instanceof ZodError) {
    return c.json({ error: 'Entrée invalide', detail: err.issues }, 400);
  }
  if (err instanceof Refus) {
    return c.json({ error: err.message }, err.status);
  }
  console.error('Erreur non gérée :', err);
  return c.json({ error: 'Erreur interne', }, 500);
});

/**
 * Le Worker : l'application, et ses passages planifiés (`[triggers]` dans
 * wrangler.toml), distingués par leur expression, nommée dans
 * declencheurs.ts : le passage des portes (§14.6), qui ne fait rien sans la
 * base des clients, et la veille des modèles (SPEC §5.7). `waitUntil` : la
 * veille lit trois sources lentes, et la plateforme ne doit pas couper avant
 * l'écriture.
 *
 * Toute autre expression lance la veille, comme avant la phase S2a : la
 * production ne déclare qu'elle, et un déclencheur ajouté sans être nommé ici
 * ne doit pas taire la veille en silence (un test vérifie que wrangler.toml
 * ne déclare que des expressions nommées).
 */
/**
 * L'abonnement de l'app Mac aux changements (SPEC §17.5) : une websocket, que
 * le Durable Object accepte lui-même. Hors de Hono, parce que ses intergiciels
 * réécrivent les en-têtes de la réponse, et qu'une réponse 101 doit passer
 * telle quelle. La session se vérifie comme partout : jeton signé, non révoqué.
 */
const CHEMIN_ABONNEMENT = '/api/changements/flux';
const abonnement = async (requete: Request, env: Env): Promise<Response> => {
  if (requete.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return Response.json({ error: 'Websocket attendue.' }, { status: 426 });
  const jeton = sessionDe(requete);
  const check = await verifySessionToken(jeton, env);
  if (!check.valid) return Response.json({ error: `Non authentifié - ${check.error}` }, { status: 401 });
  if (await sessionRevoquee(env.DB, jeton!, Date.now())) return Response.json({ error: 'Session révoquée' }, { status: 401 });
  if (!env.CHANGEMENTS) return Response.json({ error: 'Les changements ne sont pas reliés à cet environnement.' }, { status: 409 });
  return env.CHANGEMENTS.get(env.CHANGEMENTS.idFromName('gestion')).fetch(requete);
};

export default {
  // La console par-dessus l'environnement (reglages.ts) : à l'entrée de chaque invocation, une fois.
  fetch: async (requete: Request, env: Env, ctx?: ExecutionContext) =>
    new URL(requete.url).pathname === CHEMIN_ABONNEMENT ? abonnement(requete, env) : app.fetch(requete, await avecReglages(env), ctx),
  scheduled: (evenement: ScheduledController, envBrut: Env, ctx: ExecutionContext) => {
    // Tout sous `waitUntil`, la lecture des réglages comprise : le gestionnaire rend la main aussitôt.
    ctx.waitUntil(avecReglages(envBrut).then((env) =>
      // Le passage peut compléter une fiche, remettre un message : l'app relit la pratique, s'il a changé quelque chose.
      evenement.cron === DECLENCHEURS.passage
        ? passer(env, Date.now()).then((bilan) => { if (passageAChange(bilan)) signaler(env, ctx, FAMILLES_DU_SITE); })
        // Avec la veille, une fois par jour : le ménage des demandes du serveur MCP (§7.1), qui passe aussi à chaque demande.
        : Promise.all([lancerVeille(env), purgerIa(env, Date.now()).catch(() => undefined)]).then(() => undefined)));
  },
  /**
   * Les demandes du serveur MCP aux modèles (SPEC §7.1) : une par invocation
   * (`max_batch_size = 1`). `executerDemande` clôt la demande quoi qu'il
   * arrive ; le message s'acquitte donc toujours — une seconde livraison ne
   * rappellerait pas le fournisseur, mais elle coûterait une lecture de file.
   */
  queue: async (lot: MessageBatch<{ numero: number }>, envBrut: Env) => {
    const env = await avecReglages(envBrut);
    for (const message of lot.messages) {
      try {
        await executerDemande(env, Number(message.body?.numero));
      } catch (e) {
        // Un numéro et un nom d'erreur, jamais le contenu de la demande.
        console.error(`ia_demandes n° ${Number(message.body?.numero)} : exécution interrompue`, e instanceof Error ? e.name : 'erreur');
      }
      message.ack();
    }
  },
};
