/**
 * L'Oracle (SPEC §14.6.9 ; lot 10 du 20/12/2026, docs/refonte/10-oracle-et-fiche.md) —
 * `#oracle` et `#oracle/<id>`.
 *
 * Les retours de Florent du 20/12 : une liste avec peu d'informations et le détail au clic ;
 * on revient en arrière après « Expédiée » ; le prix n'est plus en bas de page ; la commande
 * mène à sa fiche ; et cent ventes doivent rester lisibles.
 *
 *   - La liste : une ligne par commande, des onglets (À expédier · Expédiées · Toutes), une
 *     recherche sur le nom, l'e-mail et la ville, le tri par colonne, cinquante lignes à la
 *     fois. L'onglet et le tri vivent dans l'adresse ; la recherche, qui nomme quelqu'un,
 *     jamais (§15.2, règle 3) — elle se garde en mémoire le temps d'ouvrir une commande.
 *   - La page d'une commande : livraison et facturation, la commande, son suivi, la
 *     personne, le paiement et la facture. C'est le seul endroit où l'on marque l'expédition,
 *     et où on la défait.
 *   - « Prix et livraison » : une fenêtre ouverte depuis la liste.
 *
 * La facture brouillon se crée seule dans Qonto au paiement ; Florent la finalise là-bas.
 */
import React, { useEffect, useRef, useState } from 'react';
import { dateLue, heureLue } from '@luminose/pratique';
import { Bouton, Carte, Champ, Etiquette, Fenetre, FOCUS, Pastille, Secondaire, CLASSES_ENTETE_COLONNE, CLASSES_LIBELLE } from '../charte';
import { ChampSuffixe } from '../charte/reglage';
import { Bandeau, OngletsBarre } from '../charte/bandeau';
import { Menu } from '../ui';
import { useGardeQuitter } from '../../lib/garde';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';
import * as Clients from '../../services/clientsService';
import { aller, centimesDepuis, euros, EtatLecture, lectureEchouee, messageDe, useAdresse, useLecture, type Lecture } from '../Clients/commun';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const PARIS = 'Europe/Paris';
const ATTENTE_FRAPPE_MS = 250;
const LIEN = `rounded-controle font-semibold text-marque hover:underline ${FOCUS}`;

/** « 20 déc. » : la date d'une ligne. */
const dateCourte = (t: number) => dateLue({ timeZone: PARIS, day: 'numeric', month: 'short' }).format(t);
/** « 20 décembre » : le titre d'une commande. */
const dateLongue = (t: number) => dateLue({ timeZone: PARIS, day: 'numeric', month: 'long' }).format(t);
/** « 20 déc., 18 h 03 » : une étape du suivi. */
const quand = (t: number) => `${dateCourte(t)}, ${heureLue(t)}`;
const exemplaires = (n: number) => `${n} exemplaire${n > 1 ? 's' : ''}`;

/** Les gestes de l'écran changent la pastille de la navigation : la coque relit le nombre. */
const annoncerGeste = () => window.dispatchEvent(new Event('oracle:geste'));

// ─── Les états ──────────────────────────────────────────────────────────────

const ETATS: Record<Clients.StatutCommande, { ton: 'succes' | 'alerte' | 'neutre'; libelle: string; signe?: string }> = {
  payee: { ton: 'alerte', libelle: 'À expédier' },
  expediee: { ton: 'succes', libelle: 'Expédiée' },
  // Un paiement commencé, jamais abouti ; une commande annulée : sans signe, rien à faire.
  en_attente: { ton: 'neutre', libelle: 'Non payée', signe: '' },
  annulee: { ton: 'neutre', libelle: 'Annulée', signe: '' },
};
const PastilleEtat: React.FC<{ statut: Clients.StatutCommande }> = ({ statut }) => (
  <Pastille ton={ETATS[statut].ton} signe={ETATS[statut].signe}>{ETATS[statut].libelle}</Pastille>
);
const PastilleEssai: React.FC = () => <Pastille signe="○">Essai</Pastille>;

// ─── Prix et livraison ──────────────────────────────────────────────────────

const enSaisie = (centimes: number) => String(centimes / 100).replace('.', ',');

/**
 * Le prix de l'Oracle (17/12/2026) : celui que le site demande, port compris, et la part du
 * port que la facture distingue. Depuis le 20/12, dans une fenêtre ouverte depuis la liste.
 * Les valeurs restent celles des réglages (`oracle_prix_centimes`, `oracle_port_centimes`) ;
 * une commande déjà passée garde son prix.
 */
const FenetrePrix: React.FC<{ ouverte: boolean; onFermer: () => void }> = ({ ouverte, onFermer }) => {
  const [lus, setLus] = useState<{ prix: string; port: string } | null>(null);
  const [s, setS] = useState<{ prix: string; port: string } | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  useEffect(() => {
    if (!ouverte) { setS(null); setRefus(null); return; }
    let vivant = true;
    Clients.lireReservation()
      .then((r) => { if (vivant) setLus({ prix: enSaisie(r.reglages.oracle_prix_centimes ?? 0), port: enSaisie(r.reglages.oracle_port_centimes ?? 0) }); })
      .catch((e) => { if (vivant) setRefus(messageDe(e)); });
    return () => { vivant = false; };
  }, [ouverte]);
  const v = s ?? lus ?? { prix: '', port: '' };
  const modifie = !!s && !!lus && (s.prix !== lus.prix || s.port !== lus.port);
  useGardeQuitter(ouverte && modifie);

  const prix = centimesDepuis(v.prix);
  const port = centimesDepuis(v.port);
  const livre = prix !== null && port !== null && port <= prix ? prix - port : null;
  const poser = (k: 'prix' | 'port') => (e: React.ChangeEvent<HTMLInputElement>) => { setRefus(null); setS({ ...v, [k]: e.target.value }); };
  const enregistrer = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (prix === null || port === null) { setRefus('Un montant ne se lit pas : un nombre, en euros.'); return; }
    if (port > prix) { setRefus('Le port ne peut pas dépasser le prix.'); return; }
    setEnCours(true);
    try {
      await Clients.modifierReglages({ oracle_prix_centimes: prix, oracle_port_centimes: port });
      setLus({ prix: enSaisie(prix), port: enSaisie(port) });
      setS(null);
      onFermer();
    } catch (err) { setRefus(messageDe(err)); } finally { setEnCours(false); }
  };
  return (
    <Fenetre ouverte={ouverte} titre="Prix et livraison" onFermer={onFermer}
      actions={<>
        <Bouton intention="borde" onClick={onFermer}>Annuler</Bouton>
        <Bouton disabled={!modifie || enCours} onClick={() => void enregistrer()}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Bouton>
      </>}>
      <form onSubmit={enregistrer} className="flex flex-col gap-4">
        <Secondaire>Ce que paie une personne qui commande l’Oracle sur le site.</Secondaire>
        {!lus && !refus ? <Secondaire>Lecture des réglages…</Secondaire> : (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col items-start gap-1"><span className={CLASSES_LIBELLE}>Un exemplaire, port compris</span>
              <ChampSuffixe suffixe="€" inputMode="decimal" aria-label="Prix d’un exemplaire, port compris" value={v.prix} onChange={poser('prix')} modifie={!!s && !!lus && v.prix !== lus.prix} /></label>
            <label className="flex flex-col items-start gap-1"><span className={CLASSES_LIBELLE}>Dont le port</span>
              <ChampSuffixe suffixe="€" inputMode="decimal" aria-label="Part du port" value={v.port} onChange={poser('port')} modifie={!!s && !!lus && v.port !== lus.port} /></label>
          </div>
        )}
        {refus
          ? <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>
          : <Secondaire>Multiplié par la quantité commandée. Les commandes déjà passées gardent leur prix.{livre !== null && lus ? ` Le livre seul : ${euros(livre)}.` : ''}</Secondaire>}
        {/* La touche Entrée enregistre, comme le bouton du pied. */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Fenetre>
  );
};

// ─── La liste ───────────────────────────────────────────────────────────────

/** La recherche, gardée en mémoire le temps d'ouvrir une commande et d'en revenir : jamais dans l'adresse. */
let rechercheGardee = '';

type Reglage = Pick<Clients.FiltreCommandes, 'onglet' | 'tri' | 'sens'>;
const reglageDeLAdresse = (): Reglage => {
  const p = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const r: Reglage = {};
  const onglet = p.get('onglet');
  if (onglet === 'a_expedier' || onglet === 'expediees' || onglet === 'toutes') r.onglet = onglet;
  const tri = p.get('tri');
  if (tri && ['date', 'personne', 'ville', 'qte', 'montant', 'etat'].includes(tri)) r.tri = tri as Clients.TriCommandes;
  const sens = p.get('sens');
  if (sens === 'asc' || sens === 'desc') r.sens = sens;
  return r;
};
const versLAdresse = (r: Reglage) => {
  const p = new URLSearchParams();
  for (const [cle, v] of Object.entries(r)) if (v) p.set(cle, v);
  const adresse = `#oracle${p.toString() ? `?${p}` : ''}`;
  if (window.location.hash !== adresse) window.history.pushState(null, '', adresse);
};

const COLONNES: { id: Clients.TriCommandes; nom: string; droite?: boolean; classe?: string }[] = [
  { id: 'date', nom: 'Date', classe: 'hidden sm:table-cell' },
  { id: 'personne', nom: 'Personne' },
  { id: 'ville', nom: 'Ville', classe: 'hidden md:table-cell' },
  { id: 'qte', nom: 'Qté', droite: true, classe: 'hidden sm:table-cell' },
  { id: 'montant', nom: 'Montant', droite: true },
  { id: 'etat', nom: 'État', classe: 'hidden sm:table-cell' },
];
const SENS_NATUREL: Record<Clients.TriCommandes, 'asc' | 'desc'> = { date: 'desc', personne: 'asc', ville: 'asc', qte: 'desc', montant: 'desc', etat: 'asc' };

const MOIS = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, month: 'long' });
const moisEnCours = () => { const m = MOIS.format(Date.now()); return m.charAt(0).toUpperCase() + m.slice(1); };

const ListeCommandes: React.FC = () => {
  const [reglage, setReglage] = useState<Reglage>(reglageDeLAdresse);
  const [q, setQ] = useState(rechercheGardee);
  const [lecture, setLecture] = useState<Lecture<Clients.ListeCommandes>>({ phase: 'chargement' });
  const [page, setPage] = useState(0);
  const [suiteEnCours, setSuiteEnCours] = useState(false);
  const [prixOuvert, setPrixOuvert] = useState(false);
  const demande = useRef(0);

  useEffect(() => { rechercheGardee = q; }, [q]);
  useEffect(() => {
    const suivre = () => setReglage(reglageDeLAdresse());
    window.addEventListener('popstate', suivre);
    window.addEventListener('hashchange', suivre);
    return () => { window.removeEventListener('popstate', suivre); window.removeEventListener('hashchange', suivre); };
  }, []);
  useEffect(() => {
    const numero = ++demande.current;
    const minuterie = setTimeout(() => {
      Clients.lireCommandesOracle({ ...reglage, q: q.trim() || undefined, page: 0 })
        .then((r) => { if (numero === demande.current) { setLecture({ phase: 'prete', donnees: r }); setPage(0); } })
        .catch((e) => { if (numero === demande.current) setLecture(lectureEchouee(e)); });
    }, q ? ATTENTE_FRAPPE_MS : 0);
    return () => clearTimeout(minuterie);
  }, [q, reglage.onglet, reglage.tri, reglage.sens]);

  const poser = (r: Partial<Reglage>) => { const suivant = { ...reglage, ...r }; setReglage(suivant); versLAdresse(suivant); };
  const donnees = lecture.phase === 'prete' ? lecture.donnees : null;
  const onglet = reglage.onglet ?? donnees?.onglet ?? 'a_expedier';
  const tri = reglage.tri ?? 'date';
  const sens = reglage.sens ?? SENS_NATUREL[tri];
  // Le second clic inverse ; un premier clic part dans le sens naturel de la colonne.
  const trier = (col: Clients.TriCommandes) => poser(tri === col
    ? { tri: col, sens: sens === 'asc' ? 'desc' : 'asc' }
    : { tri: col, sens: SENS_NATUREL[col] });
  const suite = async () => {
    if (!donnees) return;
    setSuiteEnCours(true);
    try {
      const r = await Clients.lireCommandesOracle({ ...reglage, onglet, q: q.trim() || undefined, page: page + 1 });
      setLecture({ phase: 'prete', donnees: { ...r, commandes: [...donnees.commandes, ...r.commandes] } });
      setPage(page + 1);
    } catch (e) { setLecture(lectureEchouee(e)); } finally { setSuiteEnCours(false); }
  };
  const restantes = donnees ? Math.min(50, donnees.total - donnees.commandes.length) : 0;

  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      <Bandeau titre="L’Oracle"
        actions={<Bouton intention="borde" onClick={() => setPrixOuvert(true)}>Prix et livraison</Bouton>}
        onglets={<OngletsBarre libelle="Commandes" actif={onglet} onChange={(o) => poser({ onglet: o })} onglets={[
          { id: 'a_expedier', libelle: 'À expédier', compte: donnees?.comptes.aExpedier },
          { id: 'expediees', libelle: 'Expédiées', compte: donnees?.comptes.expediees },
          { id: 'toutes', libelle: 'Toutes', compte: donnees?.comptes.toutes },
        ]} />} />

      {donnees?.page === 'sans_page' && (
        <Carte className="px-4 py-3">
          <p className="font-semibold">La commande sur le site est en attente.</p>
          {/* L'adresse du site se saisit dans la console depuis le 10/12/2026 (règle « Code ou console ») ; la page, elle, est fixe. */}
          <Secondaire>Il manque l’adresse du site : les commandes de l’Oracle ne peuvent pas être payées en ligne. <a href="#reglages/services/site" className={LIEN}>La saisir dans Système et services › Site luminose.fr</a></Secondaire>
        </Carte>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input {...SANS_SUGGESTION} type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher une commande" placeholder="Nom, adresse, ville"
          className={cx('h-11 w-full rounded-controle border border-champ-bord bg-champ-fond px-3 font-charte text-champ-tel text-texte placeholder:text-second hover:border-champ focus:border-marque focus:bg-surface sm:w-72 md:h-10 md:text-courant', FOCUS)} />
        <span className="flex-1" />
        {donnees && (
          <Secondaire>
            {moisEnCours()} : <span className="font-semibold text-texte">{exemplaires(donnees.chiffres.exemplairesDuMois)}</span> · {euros(donnees.chiffres.montantDuMoisCentimes)}
            {' '}· depuis le lancement : {donnees.chiffres.commandesPayees} commande{donnees.chiffres.commandesPayees > 1 ? 's' : ''}
          </Secondaire>
        )}
      </div>

      {lecture.phase !== 'prete' || !donnees ? <EtatLecture lecture={lecture} titre="Lecture des commandes" /> : (
        <Carte className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-left">
            <thead>
              <tr>
                {COLONNES.map((c) => {
                  const choisie = c.id === tri;
                  return (
                    <th key={c.id} scope="col" aria-sort={choisie ? (sens === 'asc' ? 'ascending' : 'descending') : 'none'} className={cx('p-0', c.classe)}>
                      <button type="button" onClick={() => trier(c.id)}
                        className={cx(`h-10 w-full px-4 ${CLASSES_ENTETE_COLONNE}`, c.droite ? 'text-right' : 'text-left', choisie ? 'text-texte' : 'text-second', FOCUS)}>
                        {c.nom} <span aria-hidden="true">{choisie ? (sens === 'asc' ? '↑' : '↓') : ''}</span>
                      </button>
                    </th>
                  );
                })}
                <th scope="col" className="w-7 p-0"><span className="sr-only">Ouvrir</span></th>
              </tr>
            </thead>
            <tbody>
              {donnees.commandes.length === 0 && (
                <tr><td colSpan={COLONNES.length + 1} className="border-t border-bord px-4 py-4">
                  {q.trim() ? 'Aucune commande ne répond à cette recherche.' : donnees.comptes.toutes === 0 ? 'Aucune commande pour l’instant.' : 'Aucune commande dans cet onglet.'}
                </td></tr>
              )}
              {donnees.commandes.map((c) => {
                const adresse = `#oracle/${encodeURIComponent(c.id)}`;
                return (
                  // Toute la ligne ouvre la commande ; le nom est le lien, pour le clavier et le lecteur d'écran.
                  <tr key={c.id} onClick={() => aller(adresse.slice(1))}
                    className={cx('cursor-pointer *:border-t *:border-bord hover:bg-survole', c.statut === 'payee' && 'bg-fil')}>
                    <td className="hidden px-4 py-2.5 text-second tabular-nums sm:table-cell">{dateCourte(c.creeeLe)}</td>
                    <td className="whitespace-normal px-4 py-2.5">
                      <a href={adresse} onClick={(e) => e.stopPropagation()} className={cx('font-semibold text-texte hover:text-marque', FOCUS)}>{`${c.prenom} ${c.nom}`.trim()}</a>
                      {c.ficheCreee && <span className="hidden text-secondaire text-second sm:inline"> · nouvelle fiche</span>}
                      {/* Sur l'iPhone, la date et la ville passent sous le nom : la ligne tient sans défiler. */}
                      <span className="block text-secondaire text-second sm:hidden">{dateCourte(c.creeeLe)} · {c.ville}</span>
                      <span className="mt-1 flex flex-wrap gap-1.5 sm:hidden"><PastilleEtat statut={c.statut} />{c.test && <PastilleEssai />}</span>
                    </td>
                    <td className="hidden px-4 py-2.5 md:table-cell">{c.ville}</td>
                    <td className="hidden px-4 py-2.5 text-right tabular-nums sm:table-cell">{c.quantite}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{euros(c.montantCentimes)}</td>
                    <td className="hidden px-4 py-2.5 sm:table-cell"><span className="flex flex-wrap gap-1.5"><PastilleEtat statut={c.statut} />{c.test && <PastilleEssai />}</span></td>
                    <td aria-hidden="true" className="pr-3 text-second">›</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {donnees.total > 0 && (
            <div className="flex flex-wrap items-center gap-3 border-t border-bord px-4 py-2.5">
              <Secondaire className="flex-1">1 – {donnees.commandes.length} sur {donnees.total}{tri === 'date' && sens === 'desc' ? ' · les plus récentes en haut' : ''}</Secondaire>
              {donnees.suite && <Bouton taille="petit" intention="borde" disabled={suiteEnCours} onClick={() => void suite()}>{suiteEnCours ? 'Lecture…' : `Afficher les ${restantes} suivantes`}</Bouton>}
            </div>
          )}
        </Carte>
      )}
      <Secondaire>La facture brouillon se crée dans Qonto au paiement : finalisez-la là-bas avant l’envoi du colis.</Secondaire>
      <FenetrePrix ouverte={prixOuvert} onFermer={() => setPrixOuvert(false)} />
    </div>
  );
};

// ─── Une commande ───────────────────────────────────────────────────────────

type Etape = { titre: string; detail?: string; le: number | null; attente?: boolean; fin?: boolean };

/** Le suivi : ce qui s'est passé, dans l'ordre, puis ce qui reste à faire. */
const etapesDe = (c: Clients.Commande): Etape[] => {
  const e: Etape[] = [{ titre: 'Commandée sur le site', detail: exemplaires(c.quantite), le: c.creeeLe }];
  // Annulée pendant que la personne payait : la commande est revenue, l'annulation reste lisible.
  if (c.statut !== 'annulee' && c.annuleeLe !== null) e.push({ titre: 'Annulée', detail: 'avant l’arrivée du paiement', le: c.annuleeLe });
  if (c.payeeLe !== null) {
    e.push({
      titre: 'Payée par carte', le: c.payeeLe,
      detail: [c.confirmationEnvoyee ? 'confirmation envoyée' : 'confirmation en attente d’envoi',
        c.facture ? 'facture brouillon créée' : 'facture pas encore créée'].join(' · '),
    });
    if (c.fiche) {
      e.push({
        titre: c.fiche.creeeParLaCommande ? 'Fiche cliente créée' : 'Fiche retrouvée',
        detail: 'ajoutée à la lettre d’information', le: c.payeeLe,
      });
    }
  }
  for (const m of c.journal) {
    e.push(m.geste === 'expediee'
      ? { titre: 'Expédiée', detail: [m.numeroSuivi && `suivi ${m.numeroSuivi}`, 'rien n’est envoyé à la personne'].filter(Boolean).join(' · '), le: m.le }
      : { titre: 'Remise « à expédier »', detail: 'rien n’est envoyé à la personne', le: m.le });
  }
  if (c.statut === 'payee') e.push({ titre: 'À expédier', le: null, attente: true });
  if (c.statut === 'annulee' && c.annuleeLe !== null) e.push({ titre: 'Annulée', le: c.annuleeLe, fin: true });
  if (c.statut === 'expediee') e[e.length - 1].fin = true;
  return e;
};

/** « Cliente depuis mars 2025 · 6 séances », ou « Fiche créée par cette commande. Aucune séance. » */
const phraseFiche = (f: NonNullable<Clients.Commande['fiche']>) => {
  const seances = f.seances === 0 ? 'Aucune séance.' : `${f.seances} séance${f.seances > 1 ? 's' : ''}`;
  if (f.creeeParLaCommande) return `Fiche créée par cette commande. ${seances}`;
  const depuis = new Intl.DateTimeFormat('fr-FR', { timeZone: PARIS, month: 'long', year: 'numeric' }).format(f.creeeLe);
  const qui = f.civilite === 'Mme' ? 'Cliente' : f.civilite === 'M.' ? 'Client' : 'Fiche ouverte';
  return `${qui} depuis ${depuis} · ${f.seances === 0 ? 'aucune séance' : seances}`;
};

const ETATS_FACTURE: Record<'brouillon' | 'finalisee' | 'annulee', { ton: 'succes' | 'alerte' | 'neutre'; libelle: string; aide: string; signe?: string }> = {
  brouillon: { ton: 'alerte', libelle: 'Brouillon', aide: 'À finaliser dans Qonto avant l’envoi.' },
  finalisee: { ton: 'succes', libelle: 'Finalisée', aide: 'Rien à faire dans Qonto.' },
  annulee: { ton: 'neutre', libelle: 'Annulée', aide: 'Annulée dans Qonto.', signe: '' },
};

const CommandeView: React.FC<{ id: string }> = ({ id }) => {
  const lecture = useLecture(() => Clients.lireCommandeOracle(id), [id]);
  const [suivi, setSuivi] = useState('');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [copiee, setCopiee] = useState(false);
  useEffect(() => { setSuivi(''); setRefus(null); setCopiee(false); }, [id]);

  const c = lecture.phase === 'prete' ? lecture.donnees : null;
  const fil = { libelle: 'Oracle', href: '#oracle' };
  if (!c) {
    return (
      <div className="mx-auto flex max-w-[1100px] flex-col gap-4 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
        <Bandeau fil={fil} titre="Commande" />
        <EtatLecture lecture={lecture} titre="Lecture de la commande" />
      </div>
    );
  }

  const agir = async (geste: () => Promise<unknown>) => {
    setEnCours(true);
    setRefus(null);
    try {
      await geste();
      await lecture.recharger();
      annoncerGeste();
    } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };
  const copier = async () => {
    try {
      await navigator.clipboard.writeText(c.livraison.join('\n'));
      setCopiee(true);
      setTimeout(() => setCopiee(false), 2500);
    } catch { setRefus('Le presse-papiers refuse la copie : sélectionnez l’adresse à la main.'); }
  };
  const nom = `${c.prenom} ${c.nom}`.trim();
  const titre = `Commande du ${dateLongue(c.creeeLe)}`;
  const etapes = etapesDe(c);
  const livre = c.prixCentimes - c.portCentimes;

  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      <Bandeau fil={fil} titre={<span className="inline-flex flex-wrap items-center gap-3">{titre}<PastilleEtat statut={c.statut} />{c.test && <PastilleEssai />}</span>}
        nomDansLeFil={titre}
        sousTitre={`${nom} · ${exemplaires(c.quantite)} · ${euros(c.montantCentimes)}`}
        actions={(c.statut === 'expediee' || c.statut === 'en_attente') && <div className="flex gap-2">
          {c.statut === 'expediee' && <Bouton intention="borde" disabled={enCours} onClick={() => void agir(() => Clients.remettreCommandeAExpedier(c.id))}>Remettre « à expédier »</Bouton>}
          {/* Le menu n'a qu'une entrée, et seulement pour une commande jamais payée. */}
          {c.statut === 'en_attente' && (
            <Menu ouvert={menu} onFermer={() => setMenu(false)} largeur={260} alignement="droite"
              entrees={[{ id: 'annuler', libelle: 'Annuler la commande', ton: 'erreur', onChoisir: () => { setMenu(false); void agir(() => Clients.annulerCommandeOracle(c.id)); } }]}>
              <Bouton intention="borde" aria-label="Autres actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>···</Bouton>
            </Menu>
          )}
        </div>} />

      {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          {c.statut === 'expediee' && (
            <Carte as="div" role="status" className="!border-sens-succes !bg-sens-succes-fond px-4 py-3">
              <p><span className="font-semibold text-sens-succes">✓ Expédiée{c.expedieeLe !== null ? ` le ${dateLongue(c.expedieeLe)}` : ''}.</span>{' '}
                Erreur ? « Remettre à expédier » la replace dans la liste. Rien n’a été envoyé à la personne.</p>
            </Carte>
          )}

          <Carte className="grid gap-5 px-5 py-4 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex min-h-8 items-center gap-2">
                <Etiquette as="h2" className="flex-1">Livraison</Etiquette>
                <Bouton taille="petit" intention="souligne" onClick={() => void copier()}>{copiee ? 'Adresse copiée' : 'Copier l’adresse'}</Bouton>
              </div>
              <address className="not-italic">{c.livraison.map((l, i) => <span key={i} className="block">{l}</span>)}</address>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex min-h-8 items-center"><Etiquette as="h2">Facturation</Etiquette></div>
              {c.facturation
                ? <address className="not-italic">{c.facturation.map((l, i) => <span key={i} className="block">{l}</span>)}</address>
                : <p>Identique à la livraison.</p>}
            </div>
          </Carte>

          <Carte className="overflow-hidden">
            <div className="px-5 pb-1.5 pt-3.5"><Etiquette as="h2">Commande</Etiquette></div>
            <div className="flex gap-3 border-t border-bord px-5 py-2"><span className="flex-1">L’Oracle × {c.quantite}</span><span className="tabular-nums">{euros(livre * c.quantite)}</span></div>
            <div className="flex gap-3 border-t border-bord px-5 py-2"><span className="flex-1">Livraison</span><span className="tabular-nums">{euros(c.portCentimes * c.quantite)}</span></div>
            <div className="flex gap-3 border-t border-bord px-5 py-2.5 font-semibold"><span className="flex-1">{c.payeeLe !== null ? 'Total payé' : 'Total'}</span><span className="tabular-nums">{euros(c.montantCentimes)}</span></div>
          </Carte>

          <Carte className="overflow-hidden">
            <div className="px-5 pb-1.5 pt-3.5"><Etiquette as="h2">Suivi</Etiquette></div>
            <ol className="flex flex-col px-5 pb-3.5">
              {etapes.map((e, i) => (
                <li key={i} className="grid grid-cols-[18px_1fr_auto] items-start gap-2.5 py-1.5">
                  <span aria-hidden="true" className={cx('mt-1 size-2.5 justify-self-center rounded-full border-2',
                    e.attente ? 'border-sens-alerte' : 'border-marque bg-marque')} />
                  <span className="flex min-w-0 flex-col">
                    <span className={cx(e.attente ? 'font-semibold text-sens-alerte' : e.fin ? 'font-semibold' : '')}>{e.titre}</span>
                    {e.detail && <Secondaire>{e.detail}</Secondaire>}
                  </span>
                  <Secondaire className="tabular-nums">{e.le !== null ? quand(e.le) : ''}</Secondaire>
                </li>
              ))}
            </ol>
            {c.statut === 'payee' && (
              <form className="flex flex-wrap items-end gap-2 border-t border-bord px-5 py-3"
                onSubmit={(e) => { e.preventDefault(); void agir(() => Clients.marquerCommandeExpediee(c.id, suivi.trim() || null)); }}>
                <div className="min-w-48 flex-1">
                  <Champ id="numero-suivi" label="Numéro de suivi · facultatif" placeholder="Colissimo, lettre suivie…" value={suivi}
                    onChange={(e) => setSuivi(e.target.value)} />
                </div>
                <Bouton type="submit" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Marquer expédiée'}</Bouton>
              </form>
            )}
            {c.statut !== 'payee' && c.numeroSuivi && (
              <p className="border-t border-bord px-5 py-2.5 text-secondaire"><span className="text-second">Numéro de suivi :</span> {c.numeroSuivi}</p>
            )}
          </Carte>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Carte className="flex flex-col gap-2 px-5 py-4">
            <Etiquette as="h2">{c.fiche?.civilite === 'M.' ? 'Client' : c.fiche?.civilite === 'Mme' ? 'Cliente' : 'Personne'}</Etiquette>
            {c.fiche ? (
              <>
                <a href={`#clients/${encodeURIComponent(c.fiche.id)}`} className={LIEN}>{`${c.fiche.prenom} ${c.fiche.nom}`.trim()} ›</a>
                <p>{phraseFiche(c.fiche)}</p>
              </>
            ) : (
              <>
                <p className="font-semibold">{nom}</p>
                <Secondaire>{c.payeeLe === null ? 'La fiche se crée au paiement.' : 'Pas encore rattachée à une fiche : plusieurs fiches portent ce nom et cette adresse e-mail.'}</Secondaire>
              </>
            )}
            <a href={`mailto:${c.fiche?.email ?? c.email}`} className={LIEN}>{c.fiche?.email ?? c.email}</a>
            {(c.fiche?.telephone ?? c.telephone) && <a href={`tel:${(c.fiche?.telephone ?? c.telephone)!.replace(/\s/g, '')}`} className={LIEN}>{c.fiche?.telephone ?? c.telephone}</a>}
          </Carte>

          <Carte className="flex flex-col gap-2 px-5 py-4">
            <Etiquette as="h2">Paiement et facture</Etiquette>
            <div className="flex items-baseline gap-2">
              <span className="flex-1">Stancer</span>
              {c.payeeLe !== null ? <Pastille ton="succes">Payé</Pastille> : <PastilleEtat statut={c.statut} />}
            </div>
            <Secondaire>
              {c.payeeLe !== null ? `Par carte, le ${dateLongue(c.payeeLe)} à ${heureLue(c.payeeLe)}` : c.stancerPaiementId ? 'Paiement commencé, jamais abouti' : 'Aucun paiement commencé'}
              {c.stancerPaiementId ? ` · réf. ${c.stancerPaiementId.slice(0, 5)}••••${c.stancerPaiementId.slice(-4).toUpperCase()}` : ''}
            </Secondaire>
            <div className="mt-1 flex items-baseline gap-2 border-t border-bord pt-2.5">
              <span className="flex-1">Qonto</span>
              {c.facture && c.facture.qonto.etat !== 'illisible'
                ? <Pastille ton={ETATS_FACTURE[c.facture.qonto.etat].ton} signe={ETATS_FACTURE[c.facture.qonto.etat].signe}>{ETATS_FACTURE[c.facture.qonto.etat].libelle}</Pastille>
                : c.facture ? <Pastille>Facture {c.facture.numero ?? 'créée'}</Pastille> : null}
            </div>
            <Secondaire>
              {!c.facture ? (c.payeeLe !== null ? 'La facture brouillon n’est pas encore créée.' : 'La facture se crée au paiement.')
                : c.facture.qonto.etat === 'illisible' ? 'Qonto ne répond pas : l’état de la facture n’a pas pu être lu.'
                  : `${c.facture.numero ? `Facture ${c.facture.numero}. ` : ''}${ETATS_FACTURE[c.facture.qonto.etat].aide}`}
            </Secondaire>
            {c.facture && (
              <a href={c.facture.qonto.url ?? 'https://app.qonto.com/'} target="_blank" rel="noreferrer" className={cx(LIEN, 'text-secondaire')}>
                {c.facture.qonto.url ? 'Ouvrir la facture dans Qonto ↗' : 'Ouvrir Qonto ↗'}
              </a>
            )}
          </Carte>
        </div>
      </div>
    </div>
  );
};

// ─── L'écran ────────────────────────────────────────────────────────────────

export const OracleView: React.FC = () => {
  const segments = useAdresse();
  return segments[0] ? <CommandeView id={decodeURIComponent(segments[0])} /> : <ListeCommandes />;
};

export default OracleView;
