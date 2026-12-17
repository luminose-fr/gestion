/**
 * Ce que Gestion consomme chez ses fournisseurs : le crédit OpenRouter (Rédaction IA › Coûts et
 * durées) et la consommation du jour face au plan gratuit de Cloudflare (dans la fiche Cloudflare
 * de Services). Les deux étaient l'écran « Quotas » ; le rangement du 17/12/2026 les a portés là
 * où l'on se pose la question — combien coûte la rédaction, de quoi a besoin Cloudflare.
 *
 * Chaque bloc se relit à chaque entrée, sans cache : les compteurs de Cloudflare se remettent à
 * zéro à 00:00 UTC, et un chiffre gardé traverserait cette frontière sans le dire.
 */
import React, { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { QuotasReponse, QuotaPoste, SoldeOpenRouter } from '../../types';
import * as Api from '../../services/apiService';
import { EnCours } from '../Feedback';

const decimal = (n: number, chiffres = 1) =>
    n.toLocaleString('fr-FR', { minimumFractionDigits: chiffres, maximumFractionDigits: chiffres });

const messageDe = (e: unknown) => e instanceof Error ? e.message : typeof e === 'string' ? e : 'Erreur inconnue';

/** Des octets en unité lisible. Base 1000, comme les plafonds annoncés. */
const taille = (octets: number) => {
    if (octets < 1_000_000) return `${decimal(octets / 1000, 0)} ko`;
    if (octets < 1_000_000_000) return `${decimal(octets / 1_000_000)} Mo`;
    return `${decimal(octets / 1_000_000_000, 2)} Go`;
};

const quantite = (n: number, unite: QuotaPoste['unite']) =>
    unite === 'octets' ? taille(n) : Math.round(n).toLocaleString('fr-FR');

/**
 * Les dates de relevé des plafonds, regroupées par date : tous les services
 * n'ont pas été relevés le même jour, et chacun doit porter la sienne.
 */
const relevesParService = (quotas: QuotasReponse): Array<{ services: string[]; date: string }> => {
    const parDate = new Map<string, string[]>();
    for (const poste of quotas.postes) {
        const date = poste.releveLe ?? quotas.seuilsReleves;
        const services = parDate.get(date) ?? [];
        if (!services.includes(poste.service)) services.push(poste.service);
        parDate.set(date, services);
    }
    return [...parDate.entries()].map(([date, services]) => ({ date, services }));
};

/**
 * L'état d'un poste, en trois paliers.
 *
 * Le mot compte autant que la couleur, et c'est délibéré : un écran qui ne
 * signale un dépassement imminent que par une teinte le cache à qui ne
 * distingue pas cette teinte. La couleur accompagne l'état, elle ne le porte
 * jamais seule.
 */
/** Une part sous le millième s'écrit « < 0,1 % » : « 0,0 % » se lit comme zéro. */
const pourcent = (part: number | null) => {
    if (part === null) return '—';
    if (part > 0 && part < 0.001) return '< 0,1 %';
    return `${decimal(part * 100, part < 0.1 ? 1 : 0)} %`;
};

/**
 * La couleur du remplissage suit l'état, et le TRACK reste le même pour les
 * quatre postes : une jauge se lit par sa longueur, pas par sa teinte.
 */
const TON_TEXTE: Record<string, string> = {
    calme: 'text-second',
    attention: 'text-alerte',
    critique: 'text-erreur',
    inconnu: 'text-second',
};

const TON_REMPLISSAGE: Record<string, string> = {
    calme: 'bg-marque/60',
    attention: 'bg-alerte',
    critique: 'bg-erreur',
    inconnu: 'bg-transparent',
};

const etatDuPoste = (part: number | null) => {
    if (part === null) return { mot: 'non communiqué', ton: 'inconnu' as const };
    if (part >= 0.9) return { mot: 'proche du plafond', ton: 'critique' as const };
    if (part >= 0.75) return { mot: 'à surveiller', ton: 'attention' as const };
    return { mot: 'dans le plan gratuit', ton: 'calme' as const };
};

/** Des dollars, tels qu'OpenRouter les compte : deux décimales, quatre sous un centime. */
const usd = (n: number) =>
    `${n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: n !== 0 && Math.abs(n) < 0.01 ? 4 : 2 })} $`;

const REINITIALISATION: Record<string, string> = { daily: 'chaque jour', weekly: 'chaque semaine', monthly: 'chaque mois' };

/**
 * Le crédit OpenRouter (02/12/2026). Deux lignes, parce qu'OpenRouter rend deux
 * choses à deux clés différentes : le SOLDE du compte, à une clé de gestion
 * seulement ; la consommation de la clé des modèles, à elle-même. Sans clé de
 * gestion, la ligne du solde dit où la poser plutôt que de se taire.
 */
export const CreditOpenRouter: React.FC<{ solde: SoldeOpenRouter | null; erreur: string | null }> = ({ solde, erreur }) => {
    if (erreur) {
        return (
            <div className="rounded-xl border border-bord bg-surface p-5">
                <p className="text-xs font-semibold text-erreur flex items-start gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{erreur}</span>
                </p>
            </div>
        );
    }
    if (!solde) return <div className="px-1"><EnCours label="Lecture du crédit OpenRouter…" /></div>;

    const { compte, cle } = solde;
    const part = cle && cle.limite !== null && cle.reste !== null && cle.limite > 0 ? 1 - cle.reste / cle.limite : null;
    const etat = etatDuPoste(part);
    return (
        <div className="rounded-xl border border-bord bg-surface divide-y divide-bord/50">
            <div className="p-5">
                <div className="flex items-baseline justify-between gap-4">
                    <div>
                        <span className="text-sm font-semibold text-texte">Solde du compte</span>
                        <span className="ml-2 text-micro text-second">OpenRouter</span>
                    </div>
                    {compte && <span className="text-lg font-bold tabular-nums text-texte shrink-0">{usd(compte.solde)}</span>}
                </div>
                {compte && (
                    <p className="mt-1 text-xs tabular-nums text-second">
                        {usd(compte.credite)} crédités depuis l'ouverture, {usd(compte.consomme)} consommés.
                    </p>
                )}
                {solde.compteErreur && (
                    <p className="mt-2 text-xs font-semibold text-erreur flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{solde.compteErreur}</span>
                    </p>
                )}
                {!solde.gestionPosee && (
                    <p className="mt-1 text-xs text-second">
                        OpenRouter ne donne le solde du compte qu'à une clé de gestion (« Management key », dans ses
                        réglages). Posez-la dans Réglages › Système et services › OpenRouter, « Clé de lecture du solde » :
                        elle ne sert à rien d'autre, et ne ressort pas.
                    </p>
                )}
            </div>

            <div className="p-5">
                <div className="flex items-baseline justify-between gap-4 mb-1">
                    <div>
                        <span className="text-sm font-semibold text-texte">Clé des modèles</span>
                        <span className="ml-2 text-micro text-second">
                            OpenRouter{cle?.libelle ? ` · ${cle.libelle}` : ''}
                        </span>
                    </div>
                    {cle && cle.limite !== null && (
                        <div className="text-xs tabular-nums text-second shrink-0">
                            {cle.reste === null ? '—' : usd(cle.reste)} restants{' / '}{usd(cle.limite)}
                        </div>
                    )}
                </div>
                {cle && (
                    <>
                        <p className="text-xs tabular-nums text-second">
                            Consommé : {usd(cle.jour)} aujourd'hui, {usd(cle.semaine)} cette semaine, {usd(cle.mois)} ce mois-ci (UTC).
                        </p>
                        {part !== null && (
                            <>
                                <div className="mt-2 h-1.5 rounded-full bg-fond overflow-hidden">
                                    <div
                                        className={`h-full rounded-full ${TON_REMPLISSAGE[etat.ton]}`}
                                        style={{ width: `${Math.max(Math.min(part, 1) * 100, part > 0 ? 1 : 0)}%` }}
                                    />
                                </div>
                                <p className={`mt-2 text-micro ${TON_TEXTE[etat.ton]}`}>
                                    Limite de la clé{cle.reinitialisation ? `, remise à zéro ${REINITIALISATION[cle.reinitialisation] ?? cle.reinitialisation}` : ''}.
                                </p>
                            </>
                        )}
                        {cle.limite === null && (
                            <p className="mt-1 text-micro text-second">Aucune limite fixée à cette clé : seul le solde du compte l'arrête.</p>
                        )}
                    </>
                )}
                {solde.cleErreur && (
                    <p className="mt-2 text-xs font-semibold text-erreur flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{solde.cleErreur}</span>
                    </p>
                )}
                {!solde.clePosee && (
                    <p className="text-xs text-second">Aucune clé dans Réglages › Système et services › OpenRouter : les modèles d'OpenRouter ne répondent pas.</p>
                )}
            </div>
        </div>
    );
};


/** Le crédit OpenRouter, lu à l'ouverture : OpenRouter qui ne répond pas n'efface rien d'autre. */
export const CreditOpenRouterLu: React.FC = () => {
    const [solde, setSolde] = useState<SoldeOpenRouter | null>(null);
    const [erreur, setErreur] = useState<string | null>(null);
    useEffect(() => {
        let vivant = true;
        Api.fetchSoldeOpenRouter()
            .then(r => { if (vivant) setSolde(r); })
            .catch(e => { if (vivant) setErreur(messageDe(e)); });
        return () => { vivant = false; };
    }, []);
    return <CreditOpenRouter solde={solde} erreur={erreur} />;
};

/** La consommation du jour face aux plafonds du plan gratuit de Cloudflare. */
export const QuotasCloudflare: React.FC = () => {
    const [quotas, setQuotas] = useState<QuotasReponse | null>(null);
    const [quotasErreur, setQuotasErreur] = useState<string | null>(null);
    useEffect(() => {
        let vivant = true;
        Api.fetchQuotas()
            .then(q => { if (vivant) setQuotas(q); })
            .catch(e => { if (vivant) setQuotasErreur(messageDe(e)); });
        return () => { vivant = false; };
    }, []);
    return (
            <div className="animate-fade-in space-y-4">
                        <div className="rounded-xl border border-bord bg-surface p-5">
                    <p className="text-sm leading-relaxed text-second">
                        La consommation depuis <strong className="font-semibold text-texte">00:00 UTC</strong>,
                        face aux plafonds du plan gratuit. L'heure compte : les compteurs de Cloudflare se
                        remettent à zéro à minuit UTC, pas à minuit à Paris. R2, lui, compte ses opérations
                        au mois, depuis le 1<sup>er</sup> — et c'est le seul service qui facture au-delà.
                    </p>
                    <p className="mt-2 text-micro text-second">
                        Les constructions de Pages n'y figurent pas — l'API d'analytics ne les expose pas.
                        La dépense des modèles, action par action, se lit dans Rédaction IA › Coûts et durées.
                    </p>
                </div>


                {quotasErreur && (
                    <div className="rounded-xl border border-bord bg-surface p-5">
                        <p className="text-xs font-semibold text-erreur flex items-start gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{quotasErreur}</span>
                        </p>
                    </div>
                )}

                {!quotas && !quotasErreur && (
                    <div className="px-1"><EnCours label="Lecture des quotas…" /></div>
                )}

                {quotas && (
                    <>
                        <div className="rounded-xl border border-bord bg-surface divide-y divide-bord/50">
                            {quotas.postes.map(poste => {
                                const part = poste.valeur === null ? null : poste.valeur / poste.seuil;
                                const etat = etatDuPoste(part);
                                return (
                                    <div key={poste.id} className="p-5">
                                        <div className="flex items-baseline justify-between gap-4 mb-2">
                                            <div>
                                                <span className="text-sm font-semibold text-texte">
                                                    {poste.libelle}
                                                </span>
                                                <span className="ml-2 text-micro text-second">
                                                    {poste.service} · {poste.periode === 'jour' ? 'par jour' : poste.periode === 'mois' ? 'par mois' : 'au total'}
                                                </span>
                                            </div>
                                            <div className="text-xs tabular-nums text-second shrink-0">
                                                {poste.valeur === null ? '—' : quantite(poste.valeur, poste.unite)}
                                                <span className="text-second">
                                                    {' / '}{quantite(poste.seuil, poste.unite)}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="h-1.5 rounded-full bg-fond overflow-hidden">
                                            {part !== null && (
                                                <div
                                                    className={`h-full rounded-full ${TON_REMPLISSAGE[etat.ton]}`}
                                                    style={{ width: `${Math.max(Math.min(part, 1) * 100, part > 0 ? 1 : 0)}%` }}
                                                />
                                            )}
                                        </div>

                                        <div className={`mt-2 flex items-center gap-1.5 text-micro ${TON_TEXTE[etat.ton]}`}>
                                            {(etat.ton === 'attention' || etat.ton === 'critique') && (
                                                <AlertCircle className="w-3 h-3 shrink-0" />
                                            )}
                                            <span className="tabular-nums font-semibold">{pourcent(part)}</span>
                                            <span>·</span>
                                            <span>{etat.mot}</span>
                                        </div>

                                        {poste.note && (
                                            <p className="mt-1 text-micro text-second">
                                                {poste.note}
                                            </p>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        <p className="text-micro text-second px-1">
                            Plafonds du plan gratuit relevés à la main dans la documentation Cloudflare
                            {' — '}{relevesParService(quotas).map(({ services, date }) =>
                                `${services.join(', ')} le ${new Date(date).toLocaleDateString('fr-FR')}`).join(' ; ')}
                            {' — '}aucune API ne les expose, ils ne se mettent pas à jour tout seuls.
                        </p>
                    </>
                )}
            </div>
    );
};
