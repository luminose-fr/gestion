#!/usr/bin/env node
/**
 * Une paire de clés VAPID pour les notifications web (SPEC §14.6.9).
 *
 *   node workers/api/scripts/cles-vapid.mjs
 *
 * Rien n'est écrit : la clé s'affiche, et Florent la pose lui-même en secret
 * (wrangler secret put VAPID_CLE_PRIVEE). La publique s'affiche pour mémoire :
 * gestion la déduit de la privée. Une clé par environnement ; en changer
 * désabonne tous les appareils.
 * WebCrypto seul : aucune dépendance.
 */
const b64u = (octets) => Buffer.from(octets).toString('base64url');
const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const publique = new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey));
const { d } = await crypto.subtle.exportKey('jwk', paire.privateKey);
console.log(`VAPID_CLE_PRIVEE=${d}`);
console.log(`(publique, pour mémoire : ${b64u(publique)})`);
