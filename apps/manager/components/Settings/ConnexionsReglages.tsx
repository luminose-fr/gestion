/**
 * Réglages › Connexions, refait le 10/12/2026 (Florent : « sacrément
 * bordélique ») : une fiche par service, et dans chaque fiche tout ce qu'il
 * faut pour s'en servir — ses clés, à sens unique, et les réglages lisibles qui
 * les complètent (le compte Cloudflare à côté de son jeton, l'IBAN à côté de
 * Qonto). Rien ne se règle ailleurs pour un service.
 *
 * Les clés : une ligne chacune, l'empreinte seule quand elle est posée,
 * « Modifier » ouvre le champ. Les réglages : la ligne de Site et adresses.
 * Aucun hook après un retour anticipé.
 */
import React, { useState } from 'react';
import { CheckCircle2, Save } from 'lucide-react';
import { Bouton, CLASSES_CHAMP, Etiquette } from '../ui';
import { EnCours } from '../Feedback';
import * as Api from '../../services/apiService';
import { Avis, EtatLecture, messageDe, useLecture } from '../Clients/commun';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';
import { LigneClientGoogle } from './ClientGoogle';
import { LigneReglage } from './AdressesReglages';

type Cle = { id: string; libelle?: string; attendue?: boolean; indice?: string };
type Fiche = {
  titre: string;
  phrase: string;
  cles: Cle[];
  /** Les réglages lisibles du service (leur `connexion`). */
  connexion?: Api.ReglageTexte['connexion'];
  google?: boolean;
};

/** L'ordre de l'écran : ce qui fait tourner la pratique d'abord, l'outillage ensuite. */
export const FICHES: Fiche[] = [
  { titre: 'Paiements et factures', phrase: 'Stancer encaisse les séances, les stages et l’Oracle ; Qonto prépare les factures.',
    connexion: 'qonto',
    cles: [
      { id: 'stancer', libelle: 'Stancer', attendue: true },
      { id: 'qonto', libelle: 'Qonto', attendue: true, indice: 'identifiant:clé-secrète' },
      { id: 'qonto_staging', libelle: 'Qonto, bac à sable (recette)', attendue: true },
    ] },
  { titre: 'Messages et agenda', phrase: 'Brevo envoie les SMS et tient la lettre ; Google porte l’agenda et les e-mails.',
    google: true,
    cles: [{ id: 'brevo', libelle: 'Brevo', attendue: true }] },
  { titre: 'Site luminose.fr', phrase: 'GitHub : les stages publiés sur le site, et le corpus modifié depuis Gestion.',
    connexion: 'github',
    cles: [{ id: 'github', libelle: 'Jeton GitHub', attendue: true }] },
  { titre: 'Google Ads', phrase: 'Les conversions du premier rendez-vous, remontées à Google Ads.',
    connexion: 'google_ads',
    cles: [
      { id: 'google_ads_developer_token', libelle: 'Jeton développeur', attendue: true },
      { id: 'google_ads_client_id', libelle: 'Identifiant client OAuth', attendue: true },
      { id: 'google_ads_client_secret', libelle: 'Secret client OAuth', attendue: true },
      { id: 'google_ads_refresh_token', libelle: 'Jeton de renouvellement', attendue: true },
    ] },
  { titre: 'Cloudflare', phrase: 'La consommation de l’hébergement, lue par Réglages › Quotas.',
    connexion: 'cloudflare',
    cles: [{ id: 'cloudflare', libelle: 'Jeton Cloudflare', attendue: true, indice: 'Portée « Account Analytics: Read »' }] },
  { titre: 'Modèles d’IA', phrase: 'Une clé suffit pour commencer : chaque modèle passe par le fournisseur de sa fiche.',
    cles: [
      { id: 'onemin', libelle: '1min.ai' },
      { id: 'openrouter', libelle: 'OpenRouter' },
      { id: 'openai', libelle: 'OpenAI' },
      { id: 'anthropic', libelle: 'Anthropic (Claude en direct)' },
      { id: 'openrouter_gestion', libelle: 'OpenRouter, clé de gestion (le solde, pour Quotas)' },
    ] },
];

const LigneCle: React.FC<{ cle: Cle; etat: Api.ProviderKeyState; apres: () => Promise<void> }> = ({ cle, etat, apres }) => {
  const [ouvert, setOuvert] = useState(false);
  const [saisie, setSaisie] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const libelle = cle.libelle ?? etat.label;
  const champ = !etat.configured || ouvert;

  const agir = async (geste: () => Promise<unknown>) => {
    setEnCours(true); setRefus(null);
    try { await geste(); setOuvert(false); setSaisie(''); await apres(); } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  return (
    <li className="flex flex-col gap-2 p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="font-semibold text-sm text-texte">{libelle}</span>
          {etat.configured ? (
            <span className="flex items-center gap-1.5 text-micro font-bold px-2 py-1 rounded-full bg-succes/10 text-succes border border-succes/30">
              <CheckCircle2 className="w-3 h-3" /> {etat.hint}
            </span>
          ) : cle.attendue ? (
            <Etiquette forme="pastille" ton="alerte">À saisir</Etiquette>
          ) : (
            <span className="text-micro font-bold px-2 py-1 rounded-full bg-fond text-texte border border-bord">Aucune clé</span>
          )}
        </span>
        {champ ? (
          <form className="flex items-center gap-2 md:w-[440px]"
            onSubmit={(e) => { e.preventDefault(); if (saisie.trim()) void agir(() => Api.setProviderKey(etat.id, saisie.trim())); }}>
            <input {...SANS_SUGGESTION} type="password" spellCheck={false} autoFocus={ouvert}
              aria-label={`Clé : ${libelle}`} placeholder={cle.indice ?? (etat.configured ? 'Nouvelle clé…' : 'Clé…')}
              value={saisie} onChange={(e) => setSaisie(e.target.value)}
              className={`${CLASSES_CHAMP} flex-1 min-w-0 font-mono`} />
            {etat.configured && (
              <Bouton type="button" intention="discrete" className="shrink-0" onClick={() => { setOuvert(false); setSaisie(''); }}>Annuler</Bouton>
            )}
            <Bouton type="submit" intention="principale" className="shrink-0" disabled={enCours || !saisie.trim()}>
              {enCours ? <EnCours label="Pose…" /> : <><Save className="w-3.5 h-3.5" /> Poser</>}
            </Bouton>
          </form>
        ) : (
          <span className="flex shrink-0 items-center gap-2">
            <Bouton type="button" intention="discrete" ton="erreur" disabled={enCours}
              onClick={() => void agir(() => Api.deleteProviderKey(etat.id))}>Effacer</Bouton>
            <Bouton type="button" intention="principale" disabled={enCours} onClick={() => setOuvert(true)}>Modifier</Bouton>
          </span>
        )}
      </div>
      {refus && <Avis ton="erreur">{refus}</Avis>}
    </li>
  );
};

export const ConnexionsReglages: React.FC<{ onProvidersChange?: (p: Api.ProviderKeyState[]) => void }> = ({ onProvidersChange }) => {
  const cles = useLecture(() => Api.fetchProviders(), []);
  const reglages = useLecture(() => Api.lireReglagesTexte(), []);
  // Relues après chaque geste, sans repasser par l'attente : les autres lignes gardent leur saisie.
  const [clesFraiches, setClesFraiches] = useState<Api.ProviderKeyState[] | null>(null);
  const [reglagesFrais, setReglagesFrais] = useState<Api.ReglageTexte[] | null>(null);
  if (cles.phase !== 'prete') return <EtatLecture lecture={cles} titre="Lecture des connexions" />;
  const providers = clesFraiches ?? cles.donnees.providers;
  const etats = new Map(providers.map((p) => [p.id, p]));
  const lignesReglages = reglagesFrais ?? (reglages.phase === 'prete' ? reglages.donnees.reglages : []);
  const rechargerCles = async () => {
    const frais = (await Api.fetchProviders()).providers ?? [];
    setClesFraiches(frais);
    // Le reste de Réglages (les modèles, leurs fournisseurs) suit les clés.
    onProvidersChange?.(frais);
  };
  const rechargerReglages = async () => setReglagesFrais((await Api.lireReglagesTexte()).reglages);

  // Une clé que le serveur ne montre pas ici (le bac à sable, en production) n'a pas de ligne.
  const fiches = FICHES.map((f) => ({ ...f, cles: f.cles.filter((c) => etats.has(c.id)) }));
  const rangees = new Set(FICHES.flatMap((f) => f.cles.map((c) => c.id)));
  const autres = providers.filter((p) => !rangees.has(p.id));
  if (autres.length) fiches.push({ titre: 'Autres', phrase: 'Des accès que cet écran ne range pas encore.', cles: autres.map((p) => ({ id: p.id })) });

  const manquent = [
    ...fiches.flatMap((f) => f.cles.filter((c) => c.attendue && !etats.get(c.id)?.configured).map((c) => c.libelle ?? c.id)),
    ...lignesReglages.filter((r) => r.connexion && r.requis && !r.valeur).map((r) => r.libelle),
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      <p className="text-sm leading-relaxed text-second max-w-3xl">
        Une fiche par service, avec tout ce qu’il lui faut. Une clé posée part au Worker et n’en revient jamais :
        seuls ses quatre derniers caractères s’affichent. Rien ne la remplace ailleurs : absente d’ici, ce qui en dépend attend.
      </p>
      {manquent.length > 0 && (
        <Avis ton="alerte">À saisir : {manquent.join(', ')}.</Avis>
      )}
      {fiches.filter((f) => f.cles.length || f.google).map((f) => (
        <section key={f.titre} className="space-y-2">
          <div>
            <h3 className="text-sm font-semibold text-texte">{f.titre}</h3>
            <p className="text-micro text-second">{f.phrase}</p>
          </div>
          <ul className="rounded-xl border border-bord bg-surface divide-y divide-bord">
            {f.cles.map((c) => <LigneCle key={c.id} cle={c} etat={etats.get(c.id)!} apres={rechargerCles} />)}
            {f.google && <LigneClientGoogle />}
            {f.connexion && lignesReglages.filter((r) => r.connexion === f.connexion).map((r) => (
              <LigneReglage key={`${r.nom}:${r.updatedAt ?? ''}`} r={r} apres={rechargerReglages} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
