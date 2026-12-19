/**
 * Le second facteur : les clés d'accès (SPEC §14.11, phase S4 ; Touch ID,
 * choix de Florent du 29/11/2026).
 *
 * Un authentificateur logiciel tient lieu de Touch ID : une vraie paire de
 * clés P-256, de vraies signatures, encodées comme un navigateur les rend. Ce
 * qui est éprouvé, c'est donc la vérification réelle, pas un simulacre :
 * l'inscription, la connexion en deux temps, le défi à usage unique, la clé
 * inconnue, et la porte fermée aux données des clients sans la clé.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import app from '../src/index';
import { createSessionToken } from '../src/auth';
import { makeEnv } from './helpers/d1';

const ORIGINE = 'https://gestion.luminose.fr';
let env: ReturnType<typeof makeEnv>;
beforeEach(() => { env = makeEnv({ clients: true }); });

// ─── Un authentificateur logiciel ───────────────────────────────────────────

const b64url = (o: Uint8Array) => btoa(String.fromCharCode(...o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64url = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4)), (c) => c.charCodeAt(0));
const concat = (...p: Uint8Array[]) => { const s = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { s.set(x, i); i += x.length; } return s; };
const sha256 = async (o: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', o));
const texte = (t: string) => new TextEncoder().encode(t);

/** Le CBOR qu'il faut, et pas plus : entiers, octets, texte, tables. */
const cbor = (v: unknown): Uint8Array => {
  const tete = (majeur: number, n: number) => n < 24 ? new Uint8Array([majeur << 5 | n])
    : n < 256 ? new Uint8Array([majeur << 5 | 24, n]) : new Uint8Array([majeur << 5 | 25, n >> 8, n & 255]);
  if (typeof v === 'number') return v >= 0 ? tete(0, v) : tete(1, -1 - v);
  if (v instanceof Uint8Array) return concat(tete(2, v.length), v);
  if (typeof v === 'string') { const t = texte(v); return concat(tete(3, t.length), t); }
  if (v instanceof Map) return concat(tete(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)]));
  throw new Error('cbor');
};

/** Une signature ECDSA brute (r‖s) mise en DER, comme la rend un authentificateur. */
const enDer = (brute: Uint8Array) => {
  const entier = (x: Uint8Array) => { let i = 0; while (i < x.length - 1 && x[i] === 0) i++; let y = x.slice(i); if (y[0] & 0x80) y = concat(new Uint8Array([0]), y); return concat(new Uint8Array([2, y.length]), y); };
  const corps = concat(entier(brute.slice(0, 32)), entier(brute.slice(32)));
  return concat(new Uint8Array([0x30, corps.length]), corps);
};

const authentificateur = async () => {
  const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey('jwk', paire.publicKey) as JsonWebKey;
  const id = crypto.getRandomValues(new Uint8Array(16));
  const rpHash = await sha256(texte('gestion.luminose.fr'));
  return {
    id: b64url(id),
    async creer(options: { challenge: string }, origine = ORIGINE) {
      const cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, deB64url(jwk.x!)], [-3, deB64url(jwk.y!)]]));
      const authData = concat(rpHash, new Uint8Array([0x45, 0, 0, 0, 0]), new Uint8Array(16), new Uint8Array([0, id.length]), id, cose);
      const clientData = texte(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin: origine, crossOrigin: false }));
      return {
        id: b64url(id), rawId: b64url(id), type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: b64url(clientData), attestationObject: b64url(cbor(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))), transports: ['internal'] },
      };
    },
    async signer(options: { challenge: string }, compteur = 0) {
      const authData = concat(rpHash, new Uint8Array([0x05, 0, 0, 0, compteur]));
      const clientData = texte(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin: ORIGINE, crossOrigin: false }));
      const brute = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, paire.privateKey, concat(authData, await sha256(clientData))));
      return {
        id: b64url(id), rawId: b64url(id), type: 'public-key', clientExtensionResults: {},
        response: { clientDataJSON: b64url(clientData), authenticatorData: b64url(authData), signature: b64url(enDer(brute)) },
      };
    },
  };
};

// ─── Les appels ─────────────────────────────────────────────────────────────

const appeler = (methode: string, chemin: string, jeton: string | null, corps?: unknown) => app.fetch(new Request(`${ORIGINE}${chemin}`, {
  method: methode,
  headers: { 'Content-Type': 'application/json', Origin: ORIGINE, ...(jeton ? { 'X-Session-Token': jeton } : {}) },
  body: corps === undefined ? undefined : JSON.stringify(corps),
}), env as any);
const jetonDe = (r: Response) => decodeURIComponent((r.headers.get('Set-Cookie') ?? '').match(/__Host-luminose-session=([^;]*)/)?.[1] ?? '') || null;
const motDePasse = () => appeler('POST', '/auth/login', null, { username: 'florent', password: 'mot-de-passe' });

describe('les clés d’accès (SPEC §14.11, S4)', () => {
  it('sans clé : le mot de passe ouvre l’éditorial, pas les données des clients', async () => {
    const jeton = jetonDe(await motDePasse());
    expect(jeton).toBeTruthy();
    expect((await appeler('GET', '/api/corpus', jeton)).status).toBe(200);
    const ferme = await appeler('GET', '/api/clients/recents', jeton);
    expect(ferme.status).toBe(403);
    expect((await ferme.json() as any).code).toBe('cle_acces');
    expect(await (await appeler('GET', '/auth/session', jeton)).json()).toEqual({ authenticated: true, deuxFacteurs: false, cles: 0 });
  });

  it('inscrire une clé, puis se connecter en deux temps ; la session ouvre alors les clients', async () => {
    const cle = await authentificateur();
    const sansCle = jetonDe(await motDePasse())!;
    const options = await (await appeler('POST', '/auth/cles/options', sansCle)).json() as any;
    expect(options.rp.id).toBe('gestion.luminose.fr');
    const inscrite = await appeler('POST', '/auth/cles', sansCle, { reponse: await cle.creer(options), appareil: 'Mac' });
    expect(inscrite.status).toBe(201);
    // La session qui vient de prouver la clé vaut deux facteurs ; l'ancienne est révoquée.
    expect((await appeler('GET', '/api/clients/recents', jetonDe(inscrite))).status).toBe(200);
    expect((await appeler('GET', '/auth/session', sansCle)).status).toBe(401);

    // Désormais, le mot de passe seul ne donne pas de session, seulement le défi.
    const etape = await motDePasse();
    expect(jetonDe(etape)).toBeNull();
    const { etape: nom, options: defi } = await etape.json() as any;
    expect(nom).toBe('cle');
    expect(defi.allowCredentials.map((c: any) => c.id)).toEqual([cle.id]);
    const ouverte = await appeler('POST', '/auth/cle/connexion', null, await cle.signer(defi, 1));
    expect(ouverte.status).toBe(200);
    expect((await appeler('GET', '/api/clients/recents', jetonDe(ouverte))).status).toBe(200);
    expect((await (await appeler('GET', '/auth/cles', jetonDe(ouverte))).json() as any).cles.map((c: any) => [c.appareil, Boolean(c.utiliseeLe)])).toEqual([['Mac', true]]);
  });

  it('un défi ne sert qu’une fois ; une clé inconnue, une signature fausse : refusées', async () => {
    const cle = await authentificateur();
    const sansCle = jetonDe(await motDePasse())!;
    await appeler('POST', '/auth/cles', sansCle, { reponse: await cle.creer(await (await appeler('POST', '/auth/cles/options', sansCle)).json() as any) });

    const { options } = await (await motDePasse()).json() as any;
    const reponse = await cle.signer(options, 1);
    expect((await appeler('POST', '/auth/cle/connexion', null, reponse)).status).toBe(200);
    expect((await appeler('POST', '/auth/cle/connexion', null, reponse)).status).toBe(401);

    const autre = await authentificateur();
    const { options: o2 } = await (await motDePasse()).json() as any;
    expect((await appeler('POST', '/auth/cle/connexion', null, await autre.signer(o2))).status).toBe(401);

    // Un défi inventé, jamais posé par un mot de passe juste.
    expect((await appeler('POST', '/auth/cle/connexion', null, await cle.signer({ challenge: b64url(crypto.getRandomValues(new Uint8Array(32))) }, 2))).status).toBe(401);
  });

  it('une clé créée pour une autre origine est refusée', async () => {
    const cle = await authentificateur();
    const sansCle = jetonDe(await motDePasse())!;
    const options = await (await appeler('POST', '/auth/cles/options', sansCle)).json() as any;
    expect((await appeler('POST', '/auth/cles', sansCle, { reponse: await cle.creer(options, 'https://ailleurs.example') })).status).toBe(400);
  });

  it('la deuxième clé demande une session à deux facteurs ; la dernière ne se retire pas', async () => {
    const cle = await authentificateur();
    const sansCle = jetonDe(await motDePasse())!;
    const inscrite = await appeler('POST', '/auth/cles', sansCle, { reponse: await cle.creer(await (await appeler('POST', '/auth/cles/options', sansCle)).json() as any) });
    const deux = jetonDe(inscrite)!;

    // Une session au mot de passe seul (fabriquée ici : la connexion n'en donne plus) n'ajoute pas de clé.
    const simple = await createSessionToken(env, false);
    expect((await appeler('POST', '/auth/cles/options', simple)).status).toBe(403);
    expect((await appeler('DELETE', `/auth/cles/${cle.id}`, deux)).status).toBe(409);

    const seconde = await authentificateur();
    expect((await appeler('POST', '/auth/cles', deux, { reponse: await seconde.creer(await (await appeler('POST', '/auth/cles/options', deux)).json() as any), appareil: 'iPhone' })).status).toBe(201);
    const apres = jetonDe(await appeler('POST', '/auth/cle/connexion', null, await seconde.signer((await (await motDePasse()).json() as any).options, 1)))!;
    // Revue du 19/12/2026 : une clé retirée ferme les sessions déjà ouvertes — l'iPhone perdu
    // aussi — ; celle de l'écran qui retire se rouvre aussitôt, par un nouveau cookie.
    const autre = jetonDe(await appeler('POST', '/auth/cle/connexion', null, await seconde.signer((await (await motDePasse()).json() as any).options, 2)))!;
    await new Promise((r) => setTimeout(r, 5));
    const retrait = await appeler('DELETE', `/auth/cles/${cle.id}`, apres);
    expect(retrait.status).toBe(200);
    expect((await appeler('GET', '/auth/session', autre)).status).toBe(401);
    expect((await appeler('GET', '/auth/session', apres)).status).toBe(401);
    const rouverte = jetonDe(retrait)!;
    expect(rouverte).not.toBe(apres);
    expect((await appeler('GET', '/auth/session', rouverte)).status).toBe(200);
  });

  describe('la clé seule, sans identifiant (Florent, 13/12/2026)', () => {
    const inscrireUne = async () => {
      const cle = await authentificateur();
      const sansCle = jetonDe(await motDePasse())!;
      await appeler('POST', '/auth/cles', sansCle, { reponse: await cle.creer(await (await appeler('POST', '/auth/cles/options', sansCle)).json() as any) });
      return cle;
    };
    const optionsSeule = async () => (await (await appeler('POST', '/auth/cle/options', null)).json() as any).options;

    it('aucune clé : la page est envoyée au mot de passe', async () => {
      expect(await (await appeler('POST', '/auth/cle/options', null)).json()).toEqual({ aucune: true });
    });

    it('la clé seule ouvre une session à deux facteurs, sans liste de clés ni écriture avant la signature', async () => {
      const cle = await inscrireUne();
      const options = await optionsSeule();
      expect(options.allowCredentials ?? []).toEqual([]);
      expect(options.userVerification).toBe('required');
      const ouverte = await appeler('POST', '/auth/cle/connexion', null, await cle.signer(options, 1));
      expect(ouverte.status).toBe(200);
      expect((await appeler('GET', '/api/clients/recents', jetonDe(ouverte))).status).toBe(200);
    });

    it('un défi signé ne sert qu’une fois, ne se falsifie pas et expire', async () => {
      const cle = await inscrireUne();
      const options = await optionsSeule();
      const reponse = await cle.signer(options, 1);
      expect((await appeler('POST', '/auth/cle/connexion', null, reponse)).status).toBe(200);
      expect((await appeler('POST', '/auth/cle/connexion', null, reponse)).status).toBe(401);

      // Un octet du hasard changé : la signature du serveur ne tient plus.
      const octets = deB64url((await optionsSeule()).challenge);
      octets[0] ^= 1;
      expect((await appeler('POST', '/auth/cle/connexion', null, await cle.signer({ challenge: b64url(octets) }, 2))).status).toBe(401);

      // Une autre clé, inconnue de la base : refusée.
      const autre = await authentificateur();
      expect((await appeler('POST', '/auth/cle/connexion', null, await autre.signer(await optionsSeule()))).status).toBe(401);

      // Six minutes plus tard, le défi a expiré.
      const vieux = await optionsSeule();
      const maintenant = Date.now();
      const horloge = vi.spyOn(Date, 'now').mockReturnValue(maintenant + 6 * 60 * 1000);
      try {
        expect((await appeler('POST', '/auth/cle/connexion', null, await cle.signer(vieux, 3))).status).toBe(401);
      } finally { horloge.mockRestore(); }
    });
  });
});
