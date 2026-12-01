/**
 * Ce qui a changé, dit à l'app Mac dès que ça change (SPEC §17.5).
 *
 * L'app garde une copie de tout ce qu'elle a lu et l'affiche sans appel ; elle
 * n'a donc besoin que d'une chose du serveur : savoir quelle famille de
 * données a bougé (`seances`, `clients`, `contents`…), pour relire celle-là et
 * pas les autres. Un Durable Object unique par environnement tient un numéro de
 * version par famille et le pousse, par websocket, à chaque app ouverte.
 *
 * Il ne porte AUCUNE donnée : un nom de famille et un numéro. Ni personne, ni
 * séance, ni contenu ne passe par ici ; la donnée se relit par sa route.
 *
 * FACULTATIF comme les autres liaisons : sans `CHANGEMENTS`, rien n'est
 * signalé, et l'app retombe sur sa relecture au réseau.
 */
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';

/** La famille d'une adresse de l'API : `/api/seances/x/notes` → `seances`. */
export const familleDe = (chemin: string): string | null => {
  const morceaux = chemin.split('?')[0].split('/').filter(Boolean);
  if ((morceaux[0] === 'api' || morceaux[0] === 'v1') && morceaux[1]) return morceaux[1];
  return null;
};

/**
 * Ce que touche une écriture venue du site, ou le passage planifié : une
 * réservation crée une séance, complète une fiche, peut inscrire à un stage.
 */
export const FAMILLES_DU_SITE = ['seances', 'clients', 'evenements', 'inscriptions', 'portes'] as const;

type AvecContexte = { waitUntil(promesse: Promise<unknown>): void };

/** Signale, sans retarder la réponse ni la faire échouer : un signal perdu ne coûte qu'une relecture. */
export const signaler = (env: Pick<Env, 'CHANGEMENTS'>, ctx: AvecContexte | undefined, familles: readonly string[]) => {
  if (!env.CHANGEMENTS || familles.length === 0) return;
  const tenu = env.CHANGEMENTS.get(env.CHANGEMENTS.idFromName('gestion'));
  const envoi = (tenu as unknown as { noter(f: string[]): Promise<unknown> }).noter([...familles]).catch(() => undefined);
  if (ctx) ctx.waitUntil(envoi);
};

type Versions = Record<string, number>;

export class Changements extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // L'app garde la connexion vivante par « ping » : la plateforme répond seule,
    // sans réveiller l'objet — il dort entre deux changements (hibernation).
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  private async versions(): Promise<Versions> {
    return (await this.ctx.storage.get<Versions>('versions')) ?? {};
  }

  /** L'abonnement de l'app (websocket), ou les versions en JSON pour se remettre à niveau. */
  async fetch(requete: Request): Promise<Response> {
    const versions = await this.versions();
    if (requete.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return Response.json({ versions }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const [client, serveur] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(serveur);
    // À l'ouverture, l'état complet : l'app rattrape ce qu'elle a manqué pendant la coupure.
    serveur.send(JSON.stringify({ versions }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async noter(familles: string[]): Promise<void> {
    const versions = await this.versions();
    for (const f of familles) versions[f] = (versions[f] ?? 0) + 1;
    await this.ctx.storage.put('versions', versions);
    const message = JSON.stringify({ versions, familles });
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(message); } catch { /* une app partie : la plateforme la retirera */ }
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try { ws.close(code, 'fin'); } catch { /* déjà fermée */ }
  }
}
