#!/usr/bin/env node
/**
 * Une paire de clés VAPID pour les notifications web (SPEC §14.6.9).
 *
 *   node workers/api/scripts/cles-vapid.mjs
 *
 * Rien n'est écrit : la paire s'affiche, et Florent la pose lui-même —
 * VAPID_CLE_PUBLIQUE en variable, VAPID_CLE_PRIVEE en secret (wrangler secret
 * put). Une paire par environnement ; en changer désabonne tous les appareils.
 * WebCrypto seul : aucune dépendance.
 */
const b64u = (octets) => Buffer.from(octets).toString('base64url');
const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publique = new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey));
const { d } = await crypto.subtle.exportKey('jwk', paire.privateKey);
console.log(`VAPID_CLE_PUBLIQUE=${b64u(publique)}`);
console.log(`VAPID_CLE_PRIVEE=${d}`);
