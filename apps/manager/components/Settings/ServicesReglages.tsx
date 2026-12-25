/**
 * Réglages › Services et Réglages › Recette (passation 08, 10/12/2026) : la
 * configuration de Gestion rangée par service. Une liste par famille, puis la
 * fiche d'un service, en trois sections au plus — Accès, Compte,
 * Fonctionnement. Le catalogue et le calcul des états sont dans `services.ts`.
 *
 * Remplace Connexions, Site et adresses et Pratique › Agenda Google.
 * Aucun hook après un retour anticipé.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { dateLue } from '@luminose/pratique';
import { CalendarCheck, ChevronRight, KeyRound, Unlink } from 'lucide-react';
import { Bouton, Carte, CLASSES_CHAMP, Etiquette, TitreSection } from '../ui';
import { EnCours, Patience } from '../Feedback';
import * as Api from '../../services/apiService';
import * as Clients from '../../services/clientsService';
import { Avis, messageDe as messageBrut } from '../Clients/commun';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';
import { ChoixDesAgendas, ISSUES_AGENDA, issueAgendaDeLAdresse } from './AgendaReglages';
import { QuotasCloudflare } from './Quotas';
import {
  SERVICES, RECETTE, CHAMP_ALERTES, type Champ, type Donnees, type EtatService, type Service,
  aCompleter, champVisible, etatDe, libelleDe, manquentEnRecette,
} from './services';

/** Le refus du Worker tel qu'il est écrit : « Erreur 400 — » n'apprend rien à Florent. */
const messageDe = (e: unknown) => messageBrut(e).replace(/^Erreur \d{3} — /, '');

// ─── Lire ce qu'il faut ─────────────────────────────────────────────────────

/** Une lecture qui ne connaît pas la base des clients ne doit pas tomber avec elle. */
const sansBase = async <T,>(lire: () => Promise<T>): Promise<T | null> => { try { return await lire(); } catch { return null; } };

export const lireDonnees = async (): Promise<Donnees> => {
  const [env, cles, reglages] = await Promise.all([Api.fetchEnvironnement(), Api.fetchProviders(), Api.lireReglagesTexte()]);
  const [reservation, agenda] = env.clientsReliee
    ? await Promise.all([sansBase(Clients.lireReservation), sansBase(Clients.lireAgenda)])
    : [null, null];
  return { env, cles: cles.providers ?? [], reglages: reglages.reglages, pratique: reservation?.reglages ?? null, google: agenda };
};

type Etat = { phase: 'chargement' } | { phase: 'refus'; message: string } | { phase: 'prete'; d: Donnees };

/** Relit sans repasser par l'attente : un enregistrement ne fait pas clignoter la fiche. */
export const useDonnees = (surChange?: (d: Donnees) => void) => {
  const [etat, setEtat] = useState<Etat>({ phase: 'chargement' });
  const relire = useCallback(async () => {
    try { const d = await lireDonnees(); setEtat({ phase: 'prete', d }); surChange?.(d); }
    catch (e) { setEtat({ phase: 'refus', message: messageDe(e) }); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void relire(); }, [relire]);
  return { etat, relire };
};

/** La pastille de la navigation : les services à compléter, et la recette si ses détournements manquent. */
export const comptesDeNavigation = (d: Donnees) => ({
  services: aCompleter(d).length,
  recette: manquentEnRecette(d).length ? 1 : 0,
});

// ─── L'état d'un service ────────────────────────────────────────────────────

const ETATS: Record<EtatService, { texte: string; ton: 'succes' | 'alerte' | 'neutre' | null }> = {
  en_service: { texte: '✓ En service', ton: 'succes' },
  a_saisir: { texte: '! À saisir', ton: 'alerte' },
  pas_encore: { texte: 'Pas encore en service', ton: 'neutre' },
  aucune_cle: { texte: 'Aucune clé', ton: null },
};

const PastilleEtat: React.FC<{ etat: EtatService }> = ({ etat }) => {
  const e = ETATS[etat];
  return e.ton ? <Etiquette forme="pastille" ton={e.ton} as="span">{e.texte}</Etiquette> : <span className="text-xs text-second">{e.texte}</span>;
};

const nomEnv = (d: Donnees) =>
  d.env.nom === 'recette' ? 'Gestion en recette' : d.env.nom === 'local' ? 'Gestion en local' : 'Gestion en production';

// ─── La liste ───────────────────────────────────────────────────────────────

const FAMILLES: Service['famille'][] = ['Rédaction IA', 'Site et hébergement', 'Paiements et factures', 'Messages et agenda', 'Publicité'];

const LigneService: React.FC<{ s: Service; d: Donnees; ouvrir: (id: string) => void }> = ({ s, d, ouvrir }) => (
  <li>
    <button type="button" onClick={() => ouvrir(s.id)}
      className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-survole focus-visible:bg-survole">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-semibold text-texte">{s.nom}</span>
        <span className="text-xs text-second">{d.env.nom !== 'production' && s.roleRecette ? s.roleRecette : s.role}</span>
      </span>
      <PastilleEtat etat={etatDe(s, d)} />
      <ChevronRight aria-hidden className="size-4 shrink-0 text-second" />
    </button>
  </li>
);

const ListeServices: React.FC<{ d: Donnees; ouvrir: (id: string) => void }> = ({ d, ouvrir }) => {
  const attente = !d.env.clientsReliee;
  const detailles = SERVICES.filter((s) => !(attente && s.exigeBase));
  const enAttente = SERVICES.filter((s) => attente && s.exigeBase);
  const manquent = aCompleter(d);
  return (
    <div className="space-y-4 animate-fade-in">
      {manquent.length > 0 && (
        <div role="status" className="space-y-2 rounded-lg border border-alerte/30 bg-alerte/10 px-4 py-3">
          <p className="text-sm font-semibold text-alerte">
            {manquent.length === 1 ? '1 service à compléter' : `${manquent.length} services à compléter`} pour {nomEnv(d)}
          </p>
          <ul className="space-y-1">
            {manquent.map(({ service, manque }) => (
              <li key={service.id} className="text-sm text-texte">
                <button type="button" onClick={() => ouvrir(service.id)} className="font-semibold underline underline-offset-2">
                  {service.nom} › {manque.length > 2 ? `${manque.length} valeurs` : manque.join(', ')}
                </button>{' '}
                <span className="text-second">{service.effet}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {FAMILLES.map((f) => {
        const services = detailles.filter((s) => s.famille === f);
        if (!services.length) return null;
        return (
          <section key={f} aria-label={f} className="overflow-hidden rounded-xl border border-bord bg-surface">
            <Etiquette forme="surtitre" className="px-4 pt-4 pb-1">{f}</Etiquette>
            <ul className="divide-y divide-bord">{services.map((s) => <LigneService key={s.id} s={s} d={d} ouvrir={ouvrir} />)}</ul>
          </section>
        );
      })}
      {enAttente.length > 0 && (
        <details className="overflow-hidden rounded-xl border border-bord bg-surface">
          <summary className="flex cursor-pointer items-center gap-3 px-4 py-3">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm font-semibold text-texte">Attendent la base des clients · {enAttente.length} services</span>
              <span className="text-xs text-second">
                {enAttente.map((s) => s.nom).join(', ')}. Ils servent les personnes accompagnées ; Gestion en production n’a
                pas encore de base des clients. Rien ne leur manque tant qu’elle n’est pas reliée.
              </span>
            </span>
            <PastilleEtat etat="pas_encore" />
          </summary>
          <ul className="divide-y divide-bord border-t border-bord">{enAttente.map((s) => <LigneService key={s.id} s={s} d={d} ouvrir={ouvrir} />)}</ul>
        </details>
      )}
    </div>
  );
};

// ─── Les champs ─────────────────────────────────────────────────────────────

const dateCourte = (t: number) => dateLue({ day: 'numeric', month: 'long' }).format(new Date(t));

const EnTeteChamp: React.FC<{ id: string; libelle: string; facultatif?: boolean; manque: boolean }> = ({ id, libelle, facultatif, manque }) => (
  <span className="flex items-center gap-2">
    <label htmlFor={id} className="flex-1 text-sm font-semibold text-texte">
      {libelle}{facultatif && <span className="font-normal text-second"> · facultatif</span>}
    </label>
    {manque && <Etiquette forme="pastille" ton="alerte" as="span">! À saisir</Etiquette>}
  </span>
);

const ChampCle: React.FC<{ c: Extract<Champ, { type: 'cle' }>; s: Service; d: Donnees; reclame: boolean; apres: () => Promise<void> }> = ({ c, s, d, reclame, apres }) => {
  const etat = d.cles.find((k) => k.id === c.id);
  const [ouvert, setOuvert] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [saisie, setSaisie] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const libelle = libelleDe(c, d.env);
  const id = `cle-${c.id}`;
  const agir = async (geste: () => Promise<unknown>) => {
    setEnCours(true); setRefus(null);
    try { await geste(); setOuvert(false); setConfirmer(false); setSaisie(''); await apres(); }
    catch (e) { setRefus(messageDe(e)); }
    finally { setEnCours(false); }
  };
  const posee = !!etat?.configured;
  return (
    <div className="flex flex-col gap-1">
      <EnTeteChamp id={id} libelle={libelle} facultatif={c.facultatif} manque={reclame && !c.facultatif && !posee} />
      {posee && !ouvert ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg bg-bas px-3 py-2">
          <KeyRound aria-hidden className="size-4 text-second" />
          <span id={id} className="flex-1 text-sm text-texte">
            <span className="font-mono tracking-wider">•••• {etat!.hint?.replace('…', '')}</span>
            {etat!.updatedAt && <span className="text-second"> · posée le {dateCourte(etat!.updatedAt)}</span>}
          </span>
          {confirmer ? (
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-texte">Effacer la clé {s.nom} ? {s.effet}</span>
              <Bouton taille="petit" intention="discrete" onClick={() => setConfirmer(false)}>Annuler</Bouton>
              <Bouton taille="petit" intention="principale" ton="erreur" disabled={enCours} onClick={() => void agir(() => Api.deleteProviderKey(c.id))}>Effacer</Bouton>
            </span>
          ) : (
            <span className="flex gap-2">
              <Bouton taille="petit" intention="secondaire" onClick={() => setOuvert(true)}>Remplacer</Bouton>
              <Bouton taille="petit" intention="discrete" ton="erreur" onClick={() => setConfirmer(true)}>Effacer</Bouton>
            </span>
          )}
        </div>
      ) : (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (saisie.trim()) void agir(() => Api.setProviderKey(c.id, saisie.trim())); }}>
          <input {...SANS_SUGGESTION} id={id} type="password" spellCheck={false} autoFocus={ouvert}
            placeholder={c.ph ?? 'Collez la clé'} value={saisie} onChange={(e) => setSaisie(e.target.value)}
            className={`${CLASSES_CHAMP} min-w-0 flex-1 font-mono`} />
          {posee && <Bouton type="button" intention="discrete" onClick={() => { setOuvert(false); setSaisie(''); setRefus(null); }}>Annuler</Bouton>}
          <Bouton type="submit" intention="principale" disabled={enCours || !saisie.trim()}>
            {enCours ? <EnCours label="Enregistrement…" /> : 'Enregistrer'}
          </Bouton>
        </form>
      )}
      <span className="text-xs text-second">{c.aide}</span>
      {refus && <Avis ton="erreur">{refus}</Avis>}
    </div>
  );
};

const TYPE_DE_CHAMP = { url: 'url', email: 'email', telephone: 'tel', nombre: 'text', texte: 'text' } as const;

/** Un réglage lisible : de la base éditoriale (`reglage`) ou de la base des clients (`pratique`). */
const ChampTexte: React.FC<{ c: Extract<Champ, { type: 'reglage' | 'pratique' }>; d: Donnees; reclame: boolean; apres: () => Promise<void> }> = ({ c, d, reclame, apres }) => {
  const brute = c.type === 'reglage' ? d.reglages.find((r) => r.nom === c.nom)?.valeur ?? ''
    : d.pratique?.[c.cle] ? String(c.unite === 'euros' ? d.pratique[c.cle] / 100 : d.pratique[c.cle]) : '';
  const [saisie, setSaisie] = useState(brute);
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [fait, setFait] = useState(false);
  const id = c.type === 'reglage' ? `reglage-${c.nom}` : `pratique-${c.cle}`;
  // Sans base des clients, un réglage de la pratique n'a nulle part où s'écrire.
  const inerte = c.type === 'pratique' && !d.pratique;
  const change = saisie.trim() !== brute;
  const agir = async (geste: () => Promise<unknown>) => {
    setEnCours(true); setRefus(null); setFait(false);
    try { await geste(); await apres(); setFait(true); } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };
  const enregistrer = () => {
    const v = saisie.trim();
    if (c.type === 'reglage') return agir(() => (v ? Api.poserReglageTexte(c.nom, v) : Api.effacerReglageTexte(c.nom)));
    const n = Number(v.replace(',', '.').replace(/\s/g, ''));
    if (v && !(n >= 0)) { setRefus('Un nombre, sans autre signe.'); return; }
    return agir(() => Clients.modifierReglages({ [c.cle]: c.unite === 'euros' ? Math.round(n * 100) : Math.round(n) }));
  };
  return (
    <div className="flex flex-col gap-1">
      <EnTeteChamp id={id} libelle={c.libelle} facultatif={c.facultatif} manque={reclame && !c.facultatif && !brute} />
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (change) void enregistrer(); }}>
        <input {...SANS_SUGGESTION} id={id} disabled={inerte}
          type={c.type === 'reglage' ? TYPE_DE_CHAMP[c.forme ?? 'texte'] : 'text'}
          inputMode={c.type === 'pratique' || c.forme === 'nombre' ? 'decimal' : undefined}
          placeholder={c.ph} value={saisie} onChange={(e) => { setSaisie(e.target.value); setFait(false); }}
          className={`${CLASSES_CHAMP} min-w-0 flex-1`} />
        {change && <Bouton type="submit" intention="principale" disabled={enCours}>{enCours ? <EnCours label="Enregistrement…" /> : 'Enregistrer'}</Bouton>}
      </form>
      <span className="text-xs text-second">
        {inerte ? 'Se règle quand la base des clients est reliée.' : c.aide}{fait && !change ? ' Enregistré.' : ''}
      </span>
      {refus && <Avis ton="erreur">{refus}</Avis>}
    </div>
  );
};

// ─── Google : le client OAuth, le compte, les agendas ───────────────────────

const GoogleAcces: React.FC<{ d: Donnees; apres: () => Promise<void> }> = ({ d, apres }) => {
  const g = d.google;
  const [ouvert, setOuvert] = useState(false);
  const [clientId, setClientId] = useState('');
  const [secret, setSecret] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [issue] = useState(issueAgendaDeLAdresse);
  if (!g) return <p className="text-sm text-second">Se règle quand la base des clients est reliée.</p>;
  const agir = async (geste: () => Promise<unknown>) => {
    setEnCours(true); setRefus(null);
    try { await geste(); setOuvert(false); setClientId(''); setSecret(''); await apres(); }
    catch (e) { setRefus(messageDe(e)); }
    finally { setEnCours(false); }
  };
  return (
    <div className="flex flex-col gap-4">
      {issue && ISSUES_AGENDA[issue] && <Avis ton={ISSUES_AGENDA[issue].ton}>{ISSUES_AGENDA[issue].texte}</Avis>}
      <div className="flex flex-col gap-1">
        <EnTeteChamp id="google-client" libelle="Client OAuth" manque={!g.clientPose} />
        {g.clientPose && !ouvert ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-bas px-3 py-2">
            <KeyRound aria-hidden className="size-4 text-second" />
            <span id="google-client" className="flex-1 text-sm text-texte">Identifiant et secret posés</span>
            <Bouton taille="petit" intention="secondaire" onClick={() => setOuvert(true)}>Remplacer</Bouton>
          </div>
        ) : (
          <form className="flex flex-col gap-2 md:flex-row" onSubmit={(e) => { e.preventDefault(); void agir(() => Clients.poserClientAgenda(clientId.trim(), secret.trim())); }}>
            <input {...SANS_SUGGESTION} id="google-client" type="text" spellCheck={false} aria-label="Identifiant du client OAuth" placeholder="Identifiant du client OAuth"
              value={clientId} onChange={(e) => setClientId(e.target.value)} className={`${CLASSES_CHAMP} min-w-0 flex-1 font-mono`} />
            <input {...SANS_SUGGESTION} type="password" spellCheck={false} aria-label="Secret du client OAuth" placeholder="Secret du client OAuth"
              value={secret} onChange={(e) => setSecret(e.target.value)} className={`${CLASSES_CHAMP} min-w-0 flex-1 font-mono`} />
            {g.clientPose && <Bouton type="button" intention="discrete" onClick={() => setOuvert(false)}>Annuler</Bouton>}
            <Bouton type="submit" intention="principale" disabled={enCours || clientId.trim().length < 10 || secret.trim().length < 10}>Enregistrer</Bouton>
          </form>
        )}
        <span className="text-xs text-second">
          {g.clientPose && ouvert
            ? 'Le remplacer oublie l’autorisation : il faudra reconnecter le compte.'
            : 'Créé dans Google Cloud : Identifiants › ID client OAuth › Application Web.'}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <EnTeteChamp id="google-compte" libelle="Compte connecté" manque={g.clientPose && (!g.relie || !g.gmail)} />
        <div id="google-compte" className="flex flex-wrap items-center gap-3">
          <span className="flex-1 text-sm text-texte">
            {g.relie ? <>{g.compte ?? 'Compte Google'} <span className="text-second">· autorisé : agenda{g.gmail ? ', envoi d’e-mails' : ''}</span></> : <span className="text-second">Aucun compte connecté.</span>}
          </span>
          {g.clientPose && (
            <a href={Clients.adresseConnexionAgenda()} className="inline-flex">
              <Bouton taille="petit" intention={g.relie && g.gmail ? 'secondaire' : 'principale'}><CalendarCheck /> {g.relie ? 'Reconnecter' : 'Connecter le compte Google'}</Bouton>
            </a>
          )}
          {g.relie && <Bouton taille="petit" intention="discrete" ton="erreur" onClick={() => void agir(Clients.oublierAgenda)}><Unlink /> Déconnecter</Bouton>}
        </div>
        {g.relie && !g.gmail && (
          <span className="text-xs text-alerte">Le droit d’envoyer les e-mails manque : reconnectez le compte et acceptez l’envoi d’e-mails.</span>
        )}
      </div>
      {refus && <Avis ton="erreur">{refus}</Avis>}
    </div>
  );
};

const GoogleAgenda: React.FC<{ d: Donnees }> = ({ d }) =>
  d.google?.relie ? <ChoixDesAgendas nu /> : <p className="text-sm text-second">Les agendas se choisissent une fois le compte connecté.</p>;

// ─── La fiche ───────────────────────────────────────────────────────────────

const ChampDeFiche: React.FC<{ c: Champ; s: Service; d: Donnees; reclame: boolean; apres: () => Promise<void> }> = ({ c, s, d, reclame, apres }) => {
  if (c.type === 'cle') return <ChampCle c={c} s={s} d={d} reclame={reclame} apres={apres} />;
  if (c.type === 'reglage' || c.type === 'pratique') return <ChampTexte c={c} d={d} reclame={reclame} apres={apres} />;
  if (c.type === 'google_acces') return <GoogleAcces d={d} apres={apres} />;
  if (c.type === 'google_agenda') return <GoogleAgenda d={d} />;
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-semibold text-texte">{c.libelle}</span>
      <span className="text-sm text-texte">{c.texte}</span>
    </div>
  );
};

const FicheService: React.FC<{ s: Service; d: Donnees; apres: () => Promise<void>; retour: () => void }> = ({ s, d, apres, retour }) => {
  const etat = etatDe(s, d);
  const reclame = etat === 'a_saisir';
  return (
    <div className="max-w-3xl space-y-4 animate-fade-in">
      <div className="flex flex-wrap items-center gap-3">
        <Bouton taille="petit" intention="discrete" onClick={retour}>‹ Services</Bouton>
        <h3 className="text-lg font-bold text-texte">{s.nom}</h3>
        <PastilleEtat etat={etat} />
      </div>
      <p className="text-sm text-texte">{s.presentation}</p>
      {/* La consommation du jour (l'ancien écran Quotas, 17/12/2026) : là où l'on se demande de quoi Cloudflare a besoin. */}
      {s.id === 'cloudflare' && <QuotasCloudflare />}
      {etat === 'pas_encore' && (
        <Avis>
          <span className="font-semibold">Pas encore en service.</span> {s.vitDans ?? 'Ce service'} vit dans la base des clients, qui
          n’est pas encore reliée à {nomEnv(d)}. Vous pouvez préparer les valeurs dès maintenant : rien ne part avant que la base
          soit reliée, et rien ne vous est réclamé d’ici là.
        </Avis>
      )}
      {s.essai && d.env.nom !== 'production' && (
        <Avis><span className="font-semibold">{s.essai.titre}.</span> {s.essai.texte}</Avis>
      )}
      {s.sections.map((sec) => {
        const champs = sec.champs.filter((c) => champVisible(c, d.env));
        if (!champs.length) return null;
        return (
          <Carte key={sec.titre} densite="contenu" rythme>
            <TitreSection as="h4" titre={sec.titre} sousTitre={sec.aide} />
            <div className="divide-y divide-bord [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
              {champs.map((c, i) => <ChampDeFiche key={i} c={c} s={s} d={d} reclame={reclame} apres={apres} />)}
            </div>
          </Carte>
        );
      })}
    </div>
  );
};

// ─── Les écrans ─────────────────────────────────────────────────────────────

export const ServicesReglages: React.FC<{
  service: string | null;
  onOuvrir: (id: string | null) => void;
  onDonnees?: (d: Donnees) => void;
}> = ({ service, onOuvrir, onDonnees }) => {
  const { etat, relire } = useDonnees(onDonnees);
  if (etat.phase === 'chargement') return <Patience titre="Lecture des services" />;
  if (etat.phase === 'refus') return <Avis ton="erreur">{etat.message}</Avis>;
  const fiche = SERVICES.find((s) => s.id === service);
  return fiche
    ? <FicheService key={fiche.id} s={fiche} d={etat.d} apres={relire} retour={() => onOuvrir(null)} />
    : <ListeServices d={etat.d} ouvrir={onOuvrir} />;
};

/** L'adresse de vos alertes (Réglages › Mes alertes, 17/12/2026) : le même champ qu'une fiche. */
export const AdresseDesAlertes: React.FC = () => {
  const { etat, relire } = useDonnees();
  if (etat.phase === 'chargement') return <Patience titre="Lecture de votre adresse" />;
  if (etat.phase === 'refus') return <Avis ton="erreur">{etat.message}</Avis>;
  return <ChampTexte c={CHAMP_ALERTES} d={etat.d} reclame={false} apres={relire} />;
};

export const RecetteReglages: React.FC<{ onDonnees?: (d: Donnees) => void }> = ({ onDonnees }) => {
  const { etat, relire } = useDonnees(onDonnees);
  if (etat.phase === 'chargement') return <Patience titre="Lecture des réglages de la recette" />;
  if (etat.phase === 'refus') return <Avis ton="erreur">{etat.message}</Avis>;
  const d = etat.d;
  if (d.env.nom === 'production') return <Avis>Cette page n’existe pas dans Gestion en production.</Avis>;
  return (
    <div className="max-w-3xl space-y-4 animate-fade-in">
      <p className="text-sm text-texte">
        En recette, aucun e-mail ni SMS ne part vers une personne : tout est envoyé aux adresses ci-dessous. Cette page
        n’existe pas dans Gestion en production.
      </p>
      <Carte densite="contenu" rythme>
        <TitreSection as="h4" titre={RECETTE.titre} sousTitre={RECETTE.aide} />
        <div className="divide-y divide-bord [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
          {RECETTE.champs.map((c, i) => c.type === 'reglage' && <ChampTexte key={i} c={c} d={d} reclame apres={relire} />)}
        </div>
      </Carte>
      <Carte densite="contenu" rythme>
        <TitreSection as="h4" titre="Comptes d’essai" />
        <p className="text-sm text-texte">
          Stancer et Qonto sont branchés sur leurs comptes d’essai : leurs fiches, dans Services, ne demandent et n’acceptent que
          des accès d’essai.
        </p>
        <a href="#reglages/services" className="text-sm font-semibold text-marque underline underline-offset-2">Voir les services</a>
      </Carte>
    </div>
  );
};
