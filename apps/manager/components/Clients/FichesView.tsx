/**
 * Clients — deux vues au lieu d'une liste (lot 06, §2 —
 * docs/refonte/06-volumes-et-saisies.md ; maquettes Clients, ClientsToutes,
 * TelClients).
 *
 * Une liste alphabétique de 500 fiches ne sert à rien. « Récents » garde la
 * recherche — grande, le focus à l'arrivée, « / » y ramène — et une seule
 * liste : les dix fiches créées ou modifiées le plus récemment, la fiche ou une
 * de ses séances (demande de Florent du 29/11/2026, qui remplace les sections
 * « À venir », « Nouvelles », « Vues récemment », « Sans suite prévue »).
 * « Toutes les fiches » filtre et trie.
 *
 * Deux écarts au document, voulus : la saisie de recherche n'entre jamais dans
 * une adresse (§15.2, règle 3) et rien ne se garde dans le navigateur
 * (règle 5) ; les filtres et le tri, qui ne nomment personne, vivent dans
 * l'adresse — `#clients/toutes?statut=en_cours&tri=nom` — et le retour arrière
 * les retrouve.
 *
 * La liste ne montre ni notes, ni réponses de santé, ni personne de confiance.
 */
import { Bandeau, OngletsBarre } from '../charte/bandeau';
import React, { useEffect, useRef, useState } from 'react';
import { Bouton, Carte, Etiquette, FOCUS, Pastille, Secondaire, CLASSES_ENTETE_COLONNE, GRAISSE_MOYENNE } from '../charte';
import { Menu } from '../ui';
import * as Clients from '../../services/clientsService';
import type { FiltresFiches, LigneRecente, Recents, StatutFiche, TriFiches, ValeurComptee } from '../../types-clients';
import { heureListe, jourCourt } from '../../lib/format';
import { aller, EtatLecture, lectureEchouee, type Lecture } from './commun';
import { PoserRendezVous } from './PoserRendezVous';
import type { FicheChoisie } from './ChoixFiche';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const ATTENTE_FRAPPE_MS = 250;
const JOUR = 86_400_000;

/**
 * La saisie de « Récents » passée à « Toutes les fiches » par « Voir les N
 * résultats » : en mémoire, jamais dans l'adresse (§15.2, règle 3).
 */
let rechercheTransmise = '';

/** « auj., 11:00 », « demain, 09:30 », « lun. 30, 09:30 ». */
const quandProche = (iso: string) => {
  const t = Date.parse(iso);
  const jour = new Date(t).toDateString();
  const auj = new Date();
  const demain = new Date(auj.getTime() + JOUR);
  const debut = jour === auj.toDateString() ? 'auj.' : jour === demain.toDateString() ? 'demain'
    : new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric' }).format(t);
  return `${debut}, ${heureListe(iso)}`;
};
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/**
 * Ce que dit une ligne de Récents, selon ce qui compte pour la personne : le
 * prochain rendez-vous s'il y en a un, sinon la dernière séance, sinon la fiche.
 */
const detailRecent = (l: LigneRecente) => (l.prochaine
  ? `${l.typeProchaine ?? 'Séance'}${l.nbSeances ? ` · ${l.nbSeances + 1}e séance` : ''}`
  : l.derniere ? `${pluriel(l.nbSeances, 'séance')} · rien de prévu` : l.origine ?? 'Provenance inconnue');
const quandRecent = (l: LigneRecente) => (l.prochaine ? quandProche(l.prochaine)
  : l.derniere ? jourCourt(l.derniere)
    : `fiche le ${new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' }).format(Date.parse(l.creeeLe))}`);

/** Sur l'iPhone, les pastilles passent sous le nom : à côté, elles ne lui laissaient plus de place (Florent, 23/12/2026). */
const PastillesLigne: React.FC<{ l: LigneRecente; reprogrammer?: boolean }> = ({ l, reprogrammer }) => {
  const aReprogrammer = reprogrammer && l.aReprogrammer;
  if (!l.premiereFois && !aReprogrammer) return null;
  return (
    <span className="order-last flex basis-full flex-wrap gap-1 md:order-none md:basis-auto md:gap-3">
      {l.premiereFois && <Pastille signe="">Première fois</Pastille>}
      {aReprogrammer && <Pastille ton="alerte">À reprogrammer</Pastille>}
    </span>
  );
};

const LigneSection: React.FC<{ l: LigneRecente; detail: string; quand: string; premiere: boolean; reprogrammer?: boolean }> = ({ l, detail, quand, premiere, reprogrammer }) => (
  <a href={`#clients/${encodeURIComponent(l.id)}`}
    className={cx('flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-2 outline-none md:flex-nowrap hover:bg-survole focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-marque', !premiere && 'border-t border-bord')}>
    <span className="flex min-w-0 flex-1 flex-col">
      {/* Un nom long passe à la ligne sur l'iPhone : c'est lui qu'on cherche, il ne se coupe pas. */}
      <span className="break-words font-semibold md:truncate">{l.prenom} {l.nom}</span>
      <Secondaire className="truncate">{detail}</Secondaire>
    </span>
    <PastillesLigne l={l} reprogrammer={reprogrammer} />
    <span className={`flex-none whitespace-nowrap text-right text-secondaire ${GRAISSE_MOYENNE} text-texte md:w-28`}>{quand}</span>
  </a>
);

// ─── Récents ────────────────────────────────────────────────────────────────

const VueRecents: React.FC<{ recents: Recents; onPoser: (f: FicheChoisie) => void }> = ({ recents, onPoser }) => {
  const [q, setQ] = useState('');
  const [resultats, setResultats] = useState<Lecture<{ fiches: LigneRecente[]; total: number }> | null>(null);
  const champ = useRef<HTMLInputElement>(null);
  const demande = useRef(0);

  useEffect(() => { champ.current?.focus(); }, []);
  // « / » ramène à la recherche, sauf quand on écrit déjà quelque part.
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      champ.current?.focus();
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  }, []);
  useEffect(() => {
    if (!q.trim()) { setResultats(null); return; }
    const numero = ++demande.current;
    const minuterie = setTimeout(() => {
      Clients.lireToutes({ q })
        // Seule la réponse à la dernière frappe compte.
        .then((r) => { if (numero === demande.current) setResultats({ phase: 'prete', donnees: r }); })
        .catch((e) => { if (numero === demande.current) setResultats(lectureEchouee(e)); });
    }, ATTENTE_FRAPPE_MS);
    return () => clearTimeout(minuterie);
  }, [q]);

  return (
    <>
      <div className="relative max-w-[640px]">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="pointer-events-none absolute left-3.5 top-[15px] text-second">
          <path d="M7 12A5 5 0 107 2a5 5 0 000 10zM11 11l3 3" />
        </svg>
        {/* Pas le mot « e-mail » dans le texte indicatif : Safari y lit un identifiant et
            propose les mots de passe enregistrés malgré autocomplete=off (09/12/2026). */}
        <input {...SANS_SUGGESTION} ref={champ} id="chercher-fiche" type="search" value={q} onChange={(e) => setQ(e.target.value)}
          aria-label="Chercher une fiche" placeholder={`Chercher parmi les ${recents.fiches} fiches`}
          className={cx('h-12 w-full rounded-controle border border-champ-bord bg-surface pl-[42px] pr-12 font-charte text-champ-tel text-texte placeholder:text-second hover:border-champ focus:border-marque', FOCUS)} />
        <span aria-hidden="true" className="absolute right-3.5 top-3.5 hidden rounded border border-bord px-1.5 text-secondaire text-second md:inline">/</span>
      </div>

      {resultats ? (
        resultats.phase !== 'prete' ? <EtatLecture lecture={resultats} /> : (
          <Carte as="section" aria-label="Résultats" className="overflow-hidden">
            {resultats.donnees.fiches.length === 0 ? <p className="px-5 py-4">Aucune fiche ne répond à cette recherche.</p> : (
              <ul>
                {resultats.donnees.fiches.slice(0, 20).map((l, i) => (
                  <li key={l.id} className={cx('group relative flex flex-col md:flex-row md:items-center', i > 0 && 'border-t border-bord')}>
                    <div className="min-w-0 md:flex-1">
                      <LigneSection l={l} premiere detail={[l.ville, pluriel(l.nbSeances, 'séance')].filter(Boolean).join(' · ')}
                        quand={l.prochaine ? `Prochaine : ${jourCourt(l.prochaine)}` : l.derniere ? `Dernière : ${jourCourt(l.derniere)}` : ''} />
                    </div>
                    {/* Visible au survol et au focus sur le Mac ; toujours là au doigt, sous la ligne. */}
                    <Bouton taille="petit" intention="borde" className="mx-5 mb-3 self-start md:mx-0 md:mb-0 md:mr-3 md:self-auto md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 md:focus-visible:opacity-100"
                      onClick={() => onPoser({ id: l.id, prenom: l.prenom, nom: l.nom })} aria-label={`Poser un rendez-vous pour ${l.prenom} ${l.nom}`}>
                      Poser un rendez-vous
                    </Bouton>
                  </li>
                ))}
              </ul>
            )}
            {resultats.donnees.total > 20 && (
              <div className="border-t border-bord px-3 py-2">
                <Bouton taille="petit" intention="souligne" onClick={() => { rechercheTransmise = q; aller('clients/toutes'); }}>
                  Voir les {resultats.donnees.total} résultats dans Toutes les fiches
                </Bouton>
              </div>
            )}
          </Carte>
        )
      ) : (
        <>
          <Carte as="section" aria-labelledby="section-recents" className="overflow-hidden">
            <div className="flex items-baseline gap-2 px-5 pb-2 pt-3.5">
              <Etiquette as="h2" id="section-recents">Modifiées récemment</Etiquette>
              <Secondaire className="flex-1 truncate">· la fiche ou une de ses séances</Secondaire>
            </div>
            {recents.recents.length === 0 ? <Secondaire className="border-t border-bord px-5 py-3">Personne pour l’instant.</Secondaire> : (
              recents.recents.map((l) => (
                <LigneSection key={l.id} l={l} premiere={false} detail={detailRecent(l)} quand={quandRecent(l)} reprogrammer />
              ))
            )}
          </Carte>
          <a href="#clients/toutes" className={cx('flex min-h-12 items-center rounded-carte border border-bord bg-surface px-3.5 font-semibold text-marque md:hidden', FOCUS)}>
            <span className="flex-1">Toutes les fiches</span><Secondaire>{recents.fiches} ›</Secondaire>
          </a>
          <Secondaire>Les dix dernières fiches créées ou modifiées. Pour les autres : la recherche, ou « Toutes les fiches ».</Secondaire>
        </>
      )}
    </>
  );
};

// ─── Toutes les fiches ──────────────────────────────────────────────────────

const STATUTS: Record<StatutFiche, string> = { en_cours: 'en cours', en_pause: 'en pause', jamais: 'jamais venue' };
/** La lettre d'une fiche : la première du prénom, sans accent ; « # » pour le reste. */
const lettreDe = (prenom: string) => {
  // « Œnone » se range avec les O, comme dans la base (`nomRecherche`) : Œ et Æ ne se décomposent pas.
  const l = prenom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().charAt(0).toUpperCase().replace('Œ', 'O').replace('Æ', 'A');
  return /[A-Z]/.test(l) ? l : '#';
};
const CREEES: Record<string, string> = { '30j': 'ces 30 jours', '90j': 'ces 3 mois', an: 'cette année' };
const COLONNES: { id: TriFiches; nom: string; droite?: boolean; classe?: string }[] = [
  { id: 'nom', nom: 'Nom' },
  { id: 'ville', nom: 'Ville', classe: 'hidden md:table-cell' },
  { id: 'provenance', nom: 'Provenance', classe: 'hidden lg:table-cell' },
  { id: 'seances', nom: 'Séances', droite: true, classe: 'hidden sm:table-cell' },
  { id: 'derniere', nom: 'Dernière séance' },
  { id: 'prochaine', nom: 'Prochaine', classe: 'hidden sm:table-cell' },
];

/** Les filtres et le tri, lus dans l'adresse : `#clients/toutes?statut=…&tri=…`. */
const filtresDeLAdresse = (): FiltresFiches => {
  const p = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const f: FiltresFiches = {};
  for (const cle of ['statut', 'ville', 'provenance', 'creee', 'tri', 'sens'] as const) {
    const v = p.get(cle);
    if (v) (f as Record<string, string>)[cle] = v;
  }
  return f;
};
const versLAdresse = (f: FiltresFiches) => {
  const p = new URLSearchParams();
  for (const [cle, v] of Object.entries(f)) if (v && cle !== 'q' && cle !== 'page') p.set(cle, String(v));
  const adresse = `#clients/toutes${p.toString() ? `?${p}` : ''}`;
  // Une entrée d'historique par réglage : le retour arrière revient au filtre d'avant.
  if (window.location.hash !== adresse) window.history.pushState(null, '', adresse);
};

const FiltreMenu: React.FC<{
  nom: string; valeur?: string; libelleValeur?: string; options: { id: string; libelle: string; aide?: string }[];
  ouvert: boolean; onOuvrir: () => void; onFermer: () => void; onChoisir: (v: string | undefined) => void;
}> = ({ nom, valeur, libelleValeur, options, ouvert, onOuvrir, onFermer, onChoisir }) => (
  <Menu ouvert={ouvert} onFermer={onFermer} largeur={260} alignement="gauche"
    entrees={options.map((o) => ({ id: o.id, libelle: o.libelle, aDroite: o.aide, courante: o.id === valeur, onChoisir: () => { onChoisir(o.id); onFermer(); } }))}>
    {valeur ? (
      <Bouton taille="petit" aria-pressed aria-haspopup="menu" onClick={() => onChoisir(undefined)} aria-label={`${nom} : ${libelleValeur ?? valeur}, retirer ce filtre`}>
        {nom} : {libelleValeur ?? valeur} <span aria-hidden="true">×</span>
      </Bouton>
    ) : (
      <Bouton taille="petit" intention="borde" aria-haspopup="menu" aria-expanded={ouvert} onClick={() => (ouvert ? onFermer() : onOuvrir())}>{nom} ▾</Bouton>
    )}
  </Menu>
);

const VueToutes: React.FC<{ total: number | null }> = ({ total }) => {
  const [filtres, setFiltres] = useState<FiltresFiches>(filtresDeLAdresse);
  const [q, setQ] = useState(() => { const r = rechercheTransmise; rechercheTransmise = ''; return r; });
  const [lecture, setLecture] = useState<Lecture<{ fiches: LigneRecente[]; total: number; suite: boolean }>>({ phase: 'chargement' });
  const [page, setPage] = useState(0);
  const [valeurs, setValeurs] = useState<{ origines: ValeurComptee[]; villes: ValeurComptee[] }>({ origines: [], villes: [] });
  const [menu, setMenu] = useState<string | null>(null);
  const [suiteEnCours, setSuiteEnCours] = useState(false);
  const demande = useRef(0);

  useEffect(() => { Clients.lireValeursFiches().then(setValeurs).catch(() => {}); }, []);
  useEffect(() => {
    const suivre = () => setFiltres(filtresDeLAdresse());
    window.addEventListener('popstate', suivre);
    window.addEventListener('hashchange', suivre);
    return () => { window.removeEventListener('popstate', suivre); window.removeEventListener('hashchange', suivre); };
  }, []);
  useEffect(() => {
    const numero = ++demande.current;
    const minuterie = setTimeout(() => {
      Clients.lireToutes({ ...filtres, q: q || undefined, page: 0 })
        .then((r) => { if (numero === demande.current) { setLecture({ phase: 'prete', donnees: r }); setPage(0); } })
        .catch((e) => { if (numero === demande.current) setLecture(lectureEchouee(e)); });
    }, q ? ATTENTE_FRAPPE_MS : 0);
    return () => clearTimeout(minuterie);
  }, [q, JSON.stringify(filtres)]);

  const poser = (f: Partial<FiltresFiches>) => {
    const suivant = { ...filtres, ...f };
    for (const k of Object.keys(suivant) as (keyof FiltresFiches)[]) if (suivant[k] === undefined) delete suivant[k];
    setFiltres(suivant);
    versLAdresse(suivant);
  };
  const tri = filtres.tri ?? 'nom';
  const sens = filtres.sens ?? (tri === 'derniere' || tri === 'seances' ? 'desc' : 'asc');
  // Triée par prénom, la liste se range par lettre, comme Contacts (29/11/2026).
  const parLettre = tri === 'nom' && !q;
  // Le second clic inverse ; un premier clic part dans le sens naturel de la colonne.
  const trier = (col: TriFiches) => poser(tri === col
    ? { tri: col, sens: sens === 'asc' ? 'desc' : 'asc' }
    : { tri: col, sens: col === 'derniere' || col === 'seances' ? 'desc' : 'asc' });
  const suite = async () => {
    if (lecture.phase !== 'prete') return;
    setSuiteEnCours(true);
    try {
      const r = await Clients.lireToutes({ ...filtres, q: q || undefined, page: page + 1 });
      setLecture({ phase: 'prete', donnees: { ...r, fiches: [...lecture.donnees.fiches, ...r.fiches] } });
      setPage(page + 1);
    } catch (e) { setLecture(lectureEchouee(e)); } finally { setSuiteEnCours(false); }
  };
  // `overflow-x-clip` et non `auto` à partir du Mac : une boîte qui défile garderait l'en-tête de lettre pour elle.
  // Le tableau en `border-separate` : en `collapse`, Chrome peint les lignes suivantes PAR-DESSUS l'en-tête collé.
  // La liste se lit en défilant, comme Contacts : la suite se charge à l'approche du bas, quel que soit le tri
  // (« relou de devoir cliquer », 29/11/2026). Le bouton reste, pour le clavier et si l'observateur manque.
  const bas = useRef<HTMLDivElement>(null);
  const aSuivre = lecture.phase === 'prete' && lecture.donnees.suite && !suiteEnCours;
  useEffect(() => {
    if (!aSuivre || !bas.current || typeof IntersectionObserver === 'undefined') return;
    const veille = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) void suite(); }, { rootMargin: '600px' });
    veille.observe(bas.current);
    return () => veille.disconnect();
  }, [aSuivre, lecture]);
  const actifs = Boolean(q || filtres.statut || filtres.ville || filtres.provenance || filtres.creee);
  const ouvrir = (m: string) => () => setMenu(m);
  const fermer = () => setMenu(null);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <input {...SANS_SUGGESTION} type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filtrer les fiches" placeholder="Filtrer les fiches"
          className={cx('h-11 w-full rounded-controle border border-champ-bord bg-champ-fond px-3 font-charte text-champ-tel text-texte placeholder:text-second hover:border-champ focus:border-marque focus:bg-surface sm:w-64 md:h-10 md:text-courant', FOCUS)} />
        <FiltreMenu nom="Statut" valeur={filtres.statut} libelleValeur={filtres.statut && STATUTS[filtres.statut]}
          options={(Object.keys(STATUTS) as StatutFiche[]).map((s) => ({ id: s, libelle: STATUTS[s] }))}
          ouvert={menu === 'statut'} onOuvrir={ouvrir('statut')} onFermer={fermer} onChoisir={(v) => poser({ statut: v as StatutFiche | undefined })} />
        <FiltreMenu nom="Ville" valeur={filtres.ville}
          options={valeurs.villes.slice(0, 15).map((v) => ({ id: v.valeur, libelle: v.valeur, aide: String(v.n) }))}
          ouvert={menu === 'ville'} onOuvrir={ouvrir('ville')} onFermer={fermer} onChoisir={(v) => poser({ ville: v })} />
        <FiltreMenu nom="Provenance" valeur={filtres.provenance}
          options={valeurs.origines.slice(0, 15).map((v) => ({ id: v.valeur, libelle: v.valeur, aide: String(v.n) }))}
          ouvert={menu === 'provenance'} onOuvrir={ouvrir('provenance')} onFermer={fermer} onChoisir={(v) => poser({ provenance: v })} />
        <FiltreMenu nom="Fiche créée" valeur={filtres.creee} libelleValeur={filtres.creee && CREEES[filtres.creee]}
          options={Object.entries(CREEES).map(([id, libelle]) => ({ id, libelle }))}
          ouvert={menu === 'creee'} onOuvrir={ouvrir('creee')} onFermer={fermer} onChoisir={(v) => poser({ creee: v as FiltresFiches['creee'] })} />
        {actifs && <Bouton taille="petit" intention="souligne" onClick={() => { setQ(''); setFiltres({}); versLAdresse({}); }}>Tout effacer</Bouton>}
        <span className="flex-1" />
        {lecture.phase === 'prete' && (
          <Secondaire><span className="font-semibold text-texte">{lecture.donnees.total}</span> fiche{lecture.donnees.total > 1 ? 's' : ''}{total !== null && actifs ? ` sur ${total}` : ''}</Secondaire>
        )}
      </div>

      {lecture.phase !== 'prete' ? <EtatLecture lecture={lecture} /> : (
        <Carte className="overflow-x-auto md:overflow-x-clip">
          <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-left md:whitespace-normal">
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
              </tr>
            </thead>
            <tbody>
              {lecture.donnees.fiches.length === 0 && (
                <tr><td colSpan={COLONNES.length} className="border-t border-bord px-4 py-4">Aucune fiche ne répond à ces filtres.</td></tr>
              )}
              {lecture.donnees.fiches.map((f, i, toutes) => (
                <React.Fragment key={f.id}>
                {parLettre && (i === 0 || lettreDe(toutes[i - 1].prenom) !== lettreDe(f.prenom)) && (
                  <tr>
                    <th colSpan={COLONNES.length} scope="colgroup" id={`lettre-${lettreDe(f.prenom)}`}
                      className={`sticky top-0 z-10 border-t border-bord bg-fond px-4 py-1 text-left ${CLASSES_ENTETE_COLONNE} text-texte`}>
                      {lettreDe(f.prenom)}
                    </th>
                  </tr>
                )}
                <tr className="hover:bg-survole *:border-t *:border-bord">
                  <td className="p-0">
                    <a href={`#clients/${encodeURIComponent(f.id)}`} className={cx('block px-4 py-2.5 font-semibold text-texte hover:text-marque', FOCUS)}>{f.prenom} {f.nom}</a>
                  </td>
                  <td className="hidden px-4 py-2.5 md:table-cell">{f.ville ?? '—'}</td>
                  <td className="hidden px-4 py-2.5 text-second lg:table-cell">{f.origine ?? '—'}</td>
                  <td className="hidden px-4 py-2.5 text-right tabular-nums sm:table-cell">{f.nbSeances}</td>
                  <td className="px-4 py-2.5">{f.derniere ? jourCourt(f.derniere) : '—'}</td>
                  <td className="hidden px-4 py-2.5 sm:table-cell">{f.prochaine ? quandProche(f.prochaine) : '—'}</td>
                </tr>
                </React.Fragment>
              ))}
            </tbody>
          </table>
          {lecture.donnees.fiches.length > 0 && (
            <div ref={bas} className="flex items-center gap-3 border-t border-bord px-4 py-2.5">
              <Secondaire className="flex-1">1 – {lecture.donnees.fiches.length} sur {lecture.donnees.total}</Secondaire>
              {lecture.donnees.suite && (
                <Bouton taille="petit" intention="borde" onClick={() => void suite()} disabled={suiteEnCours}>
                  {suiteEnCours ? 'Lecture…' : `Afficher les ${Math.min(50, lecture.donnees.total - lecture.donnees.fiches.length)} suivantes`}
                </Bouton>
              )}
            </div>
          )}
        </Carte>
      )}
      <Secondaire>« En cours » : une séance dans les 60 derniers jours, ou un rendez-vous à venir. Les filtres et le tri restent dans l’adresse : le retour arrière les retrouve.</Secondaire>
    </>
  );
};

// ─── L'écran ────────────────────────────────────────────────────────────────

export const FichesView: React.FC<{ vue?: 'recents' | 'toutes' }> = ({ vue = 'recents' }) => {
  const [recents, setRecents] = useState<Lecture<Recents>>({ phase: 'chargement' });
  const [rdv, setRdv] = useState<FicheChoisie | null>(null);
  useEffect(() => {
    Clients.lireRecents().then((r) => setRecents({ phase: 'prete', donnees: r })).catch((e) => setRecents(lectureEchouee(e)));
  }, []);
  const total = recents.phase === 'prete' ? recents.donnees.fiches : null;

  return (
    <div className="mx-auto flex max-w-[1150px] flex-col gap-5 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      <Bandeau
        onglets={<OngletsBarre libelle="Vues des clients" actif={vue} onChange={(v) => aller(v === 'toutes' ? 'clients/toutes' : 'clients')}
          onglets={[{ id: 'recents', libelle: 'Récents' }, { id: 'toutes', libelle: 'Toutes les fiches', compte: total ?? undefined }]} />}
        actions={<Bouton onClick={() => aller('clients/nouvelle')}>Nouvelle fiche</Bouton>} />

      {vue === 'toutes' ? <VueToutes total={total} />
        : recents.phase !== 'prete' ? <EtatLecture lecture={recents} /> : <VueRecents recents={recents.donnees} onPoser={setRdv} />}

      {rdv && (
        <PoserRendezVous fiche={rdv} onFermer={() => setRdv(null)}
          onPose={(id) => { setRdv(null); aller(`agenda/${encodeURIComponent(id)}`); }} />
      )}
    </div>
  );
};

export default FichesView;
