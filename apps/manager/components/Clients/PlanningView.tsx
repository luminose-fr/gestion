/**
 * L'Agenda (refonte de la console, lot 5 ; maquettes Agenda, AgendaMois,
 * FermerJours, TelAgenda). Jour et Semaine montrent la journée de 8 h à 20 h, les
 * moments indisponibles en gris (Florent, 24/12/2026 ; les colonnes de cartes du
 * 28/11/2026 et leurs « N libres » ont disparu).
 *
 * Jour, Semaine et Mois ; le mois dit encore combien de créneaux de séance
 * restent libres dans les horaires. Aucun bouton en tête depuis le 25/12/2026 (Florent) :
 * « Fermer des jours… » est dans Réglages, avec les dates d'exception ; un rendez-vous se pose
 * depuis la fiche, le « + » de l'iPhone ou la recherche (⌘K). Les vues et le sélecteur de
 * période restent en vue au défilement.
 *
 * Une séance annulée n'y paraît pas (Florent, 24/12/2026) : elle ne se lit que dans la
 * fiche de la personne. La lecture de la période ne la rend pas.
 *
 * L'adresse porte la vue et le lundi affiché : `#agenda/semaine/2026-12-14`,
 * `#agenda/mois/2026-12-01` (ou, sur l'iPhone, le jour touché), ou le jour lui-même : `#agenda/jour/2026-12-16`
 * (Florent, 23/12/2026 : pour l'iPhone, et partout pour rester homogène). Des dates, jamais une personne. L'écran
 * Calendly a été retiré le 28/11/2026 (décision de Florent : la réservation
 * passe par le site et gestion) ; `#agenda/calendly` mène à la semaine.
 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bouton, Carte, Etiquette, FOCUS, Pastille, Secondaire } from '../charte';
import { Bandeau, OngletsBarre } from '../charte/bandeau';
import * as Clients from '../../services/clientsService';
import type { JourAgenda, Seance } from '../../types-clients';
import { aller, aujourdhui, EtatLecture, heureTexte, jourDe, lireDAvance, lundiDe, messageDe, nomComplet, plusJours, useLecture } from './commun';
import { dateLue, heurePleine, isoDeParis } from '@luminose/pratique';
import { PoserRendezVous } from './PoserRendezVous';
import { Glissiere, type Sens } from './Glissiere';
import { souvenir } from '../../lib/memoire';


export type VuePlanning = 'jour' | 'semaine' | 'mois';

const JOURS_COURTS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const MOIS = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const JOUR_MOIS = dateLue({ day: 'numeric', month: 'long', timeZone: 'UTC' });
const JOUR_LONG = dateLue({ weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const JOUR_COURT = dateLue({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const enLettres = (date: string, f: Pick<Intl.DateTimeFormat, 'format'>) => f.format(new Date(`${date}T12:00:00Z`));

/** Le premier du mois, et les bornes de la grille : du lundi d'avant au dimanche d'après. */
const grilleDuMois = (premier: string) => {
  const d = new Date(`${premier}T12:00:00Z`);
  const dernier = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)).toISOString().slice(0, 10);
  return { debut: lundiDe(premier), fin: plusJours(lundiDe(dernier), 6) };
};
const moisVoisin = (premier: string, n: number) => {
  const d = new Date(`${premier}T12:00:00Z`);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, 12)).toISOString().slice(0, 10);
};

const parJour = (seances: Seance[]) => {
  const jours = new Map<string, Seance[]>();
  for (const s of seances) jours.set(jourDe(s.debut), [...(jours.get(jourDe(s.debut)) ?? []), s]);
  return jours;
};

const libresEnClair = (j: JourAgenda | undefined) =>
  !j || j.ferme || j.libres === null ? null : j.libres === 0 ? 'complet' : `${j.libres} libre${j.libres > 1 ? 's' : ''}`;

// ─── Une séance dans une colonne ────────────────────────────────────────────

const PastilleStatut: React.FC<{ s: Seance }> = ({ s }) =>
  s.statut === 'realisee' ? <Pastille ton="succes">Réalisée</Pastille>
    : s.statut === 'absent' ? <Pastille ton="erreur">Absente</Pastille>
      : <Pastille>Prévue</Pastille>;

const PastillePaiement: React.FC<{ s: Seance }> = ({ s }) =>
  s.etatPaiement === 'payee' ? <Pastille ton="succes">Payé</Pastille>
    : s.etatPaiement === 'offerte' ? <Pastille signe="">Offert</Pastille>
      : s.etatPaiement === 'annulee' ? null
        // À venir, rien n'est encore dû : « à encaisser » ne se dit qu'après la séance.
        : s.statut === 'prevue' || !(s.montantCentimes > 0) ? null
          : <Pastille ton={s.statut === 'absent' ? 'erreur' : 'alerte'}>À encaisser</Pastille>;

const CarteSeance: React.FC<{ s: Seance }> = ({ s }) => (
  <a href={`#agenda/${encodeURIComponent(s.id)}`} className={`block rounded-carte border border-bord bg-surface px-3 py-2 shadow-carte hover:bg-survole ${FOCUS}`}>
    {/* L'heure, puis la personne en entier : dans une colonne de jour, un nom coupé ne se lit plus. */}
    <span className="block">
      <span className="font-semibold tabular-nums">{heureTexte(s.debut)}</span> {nomComplet(s.personne)}
    </span>
    <span className="block text-secondaire text-second">{s.type?.libelle ?? s.libelleImporte ?? 'Type inconnu'}</span>
    <span className="mt-1.5 flex flex-wrap gap-1"><PastilleStatut s={s} /><PastillePaiement s={s} /></span>
  </a>
);

const JourFerme: React.FC<{ j: JourAgenda; onOuvrir: (date: string) => void }> = ({ j, onOuvrir }) => (
  <div className="flex flex-wrap items-center gap-2">
    <Pastille ton="neutre" signe="×">Jour fermé</Pastille>
    {j.exception && <Bouton taille="petit" intention="souligne" onClick={() => onOuvrir(j.date)}>Ouvrir ce jour</Bouton>}
  </div>
);

/** Le cadre du jour ouvert sous le mois : aujourd'hui en violet, fermé en gris. */
const cadreDuJour = (date: string, j: JourAgenda | undefined) =>
  `flex min-w-0 flex-col gap-2 rounded-carte border p-2 ${date === aujourdhui() ? 'border-marque bg-survole' : j?.ferme ? 'border-bord bg-bas' : 'border-bord'}`;

// ─── La journée, heure par heure ────────────────────────────────────────────

/** De 8 h à 20 h (Florent, 24/12/2026) ; plus tôt ou plus tard seulement si une séance y tombe : elle ne doit jamais manquer. */
type Plage = { de: number; a: number };
const heureDecimale = (h: string) => Number(h.slice(0, 2)) + Number(h.slice(3, 5)) / 60;
const debutDe = (s: Seance) => heureDecimale(s.debut.slice(11, 16));
const finDe = (s: Seance) => debutDe(s) + s.dureeMin / 60;
const plageDe = (seances: Seance[]): Plage => ({
  de: Math.min(8, ...seances.map((s) => Math.floor(debutDe(s)))),
  a: Math.min(24, Math.max(20, ...seances.map((s) => Math.ceil(finDe(s))))),
});
/** Une heure fait 56 px sur l'iPhone, 72 px sur le Mac : `--heure`, posée une fois sur le cadre. */
const HAUTEUR_HEURE = '[--heure:56px] md:[--heure:72px]';
const place = (de: number, a: number, p: Plage): React.CSSProperties => ({
  top: `calc(var(--heure) * ${Math.max(de, p.de) - p.de})`,
  height: `calc(var(--heure) * ${Math.min(a, p.a) - Math.max(de, p.de)})`,
});

/** Deux séances en même temps (un historique repris) se rangent côte à côte, sans se couvrir. */
const enColonnes = (seances: Seance[]) => {
  const rangees: { s: Seance; col: number; sur: number }[] = [];
  let groupe: typeof rangees = [];
  let fins: number[] = [];
  const clore = () => { for (const g of groupe) g.sur = fins.length; groupe = []; fins = []; };
  for (const s of [...seances].sort((x, y) => debutDe(x) - debutDe(y))) {
    if (fins.length && fins.every((f) => f <= debutDe(s))) clore();
    const libre = fins.findIndex((f) => f <= debutDe(s));
    const col = libre === -1 ? fins.length : libre;
    fins[col] = finDe(s);
    const r = { s, col, sur: 1 };
    groupe.push(r); rangees.push(r);
  }
  clore();
  return rangees;
};

const Heures: React.FC<{ p: Plage; className?: string }> = ({ p, className = '' }) => (
  <div aria-hidden="true" className={`relative w-14 flex-none ${className}`} style={{ height: `calc(var(--heure) * ${p.a - p.de})` }}>
    {Array.from({ length: p.a - p.de }, (_, i) => (
      <span key={i} className="absolute right-2 text-secondaire tabular-nums text-second" style={{ top: `calc(var(--heure) * ${i})` }}>{heurePleine(p.de + i)}</span>
    ))}
  </div>
);

/**
 * Une séance à sa place dans la journée. `etroite` : une colonne de la semaine, sur le Mac —
 * Jamais moins de 24 px de haut : un appel de vingt minutes garde son heure et son nom lisibles.
 * « Prévue », qui va de soi, y laisse sa place ; le reste se lit au survol et dans la séance.
 * Une absence se voit toujours : trop court pour une pastille, le bloc la dit après l'heure (Florent, 26/12/2026).
 */
const SeancePlacee: React.FC<{ s: Seance; p: Plage; col: number; sur: number; etroite: boolean }> = ({ s, p, col, sur, etroite }) => {
  const type = s.type?.libelle ?? s.libelleImporte ?? 'Type inconnu';
  const absenteEnLigne = s.statut === 'absent' && s.dureeMin < 60;
  const entier = `${heureTexte(s.debut)} ${nomComplet(s.personne)} — ${type}${s.statut === 'absent' ? ' — Absente' : ''}`;
  return (
    <a href={`#agenda/${encodeURIComponent(s.id)}`} title={entier}
      style={{ ...place(debutDe(s), finDe(s), p), left: `${(100 / sur) * col}%`, width: `${100 / sur}%` }}
      className={`absolute flex min-h-6 flex-wrap content-start items-center gap-x-2 gap-y-0.5 overflow-hidden rounded-controle border border-marque bg-actif px-2 ${s.dureeMin < 30 ? '' : 'py-0.5'} ${etroite ? 'md:px-1.5' : ''} ${FOCUS}`}>
      <span className={etroite ? `md:w-full md:text-secondaire ${s.dureeMin < 30 ? 'md:truncate' : s.dureeMin < 75 ? 'md:line-clamp-2' : 'md:line-clamp-3'}` : ''}>
        <span className="font-semibold tabular-nums">{heureTexte(s.debut)}</span>{absenteEnLigne && <span className="font-semibold text-sens-erreur"> Absente</span>} {nomComplet(s.personne)}
      </span>
      <span className={`text-secondaire text-second ${etroite ? (s.dureeMin < 60 ? 'md:hidden' : 'md:order-1 md:w-full md:truncate') : ''}`}>{type}</span>
      <span className={`flex flex-wrap gap-1 ${etroite && s.dureeMin < 60 ? 'md:hidden' : ''}`}>
        {!absenteEnLigne && <span className={etroite && s.statut === 'prevue' ? 'md:hidden' : ''}><PastilleStatut s={s} /></span>}<PastillePaiement s={s} />
      </span>
    </a>
  );
};

/** Où l'on en est, dans la journée d'aujourd'hui : un trait, avancé chaque minute. */
const TraitMaintenant: React.FC<{ p: Plage }> = ({ p }) => {
  const [maintenant, setMaintenant] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setMaintenant(Date.now()), 60_000); return () => clearInterval(t); }, []);
  const h = heureDecimale(isoDeParis(maintenant).slice(11, 16));
  if (h < p.de || h >= p.a) return null;
  return (
    <div data-maintenant="" aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t-2 border-sens-erreur" style={{ top: `calc(var(--heure) * ${h - p.de})` }} />
  );
};

/** La journée : blanc, on peut y poser une séance ; gris, non — hors des horaires, ou déjà pris. */
const Journee: React.FC<{ seances: Seance[]; j: JourAgenda | undefined; p: Plage; etroite?: boolean; auj: boolean; onOuvrir: (date: string) => void }> = ({ seances, j, p, etroite = false, auj, onOuvrir }) => (
  <div className="relative min-w-0 flex-1 overflow-hidden rounded-controle border border-bord bg-surface dark:bg-survole" style={{ height: `calc(var(--heure) * ${p.a - p.de})` }}>
    {(j?.indisponibles ?? []).map((i) => ({ de: heureDecimale(i.debut), a: heureDecimale(i.fin) })).filter((i) => i.a > p.de && i.de < p.a).map((i) => (
      <div key={i.de} data-indisponible="" className="absolute inset-x-0 bg-bas dark:bg-fond" style={place(i.de, i.a, p)} />
    ))}
    {Array.from({ length: p.a - p.de - 1 }, (_, i) => (
      <div key={i} aria-hidden="true" className="absolute inset-x-0 border-t border-bord" style={{ top: `calc(var(--heure) * ${i + 1})` }} />
    ))}
    {j?.ferme && <div className="absolute inset-x-0 top-0 p-2"><JourFerme j={j} onOuvrir={onOuvrir} /></div>}
    {enColonnes(seances).map((r) => <SeancePlacee key={r.s.id} s={r.s} p={p} col={r.col} sur={r.sur} etroite={etroite} />)}
    {auj && <TraitMaintenant p={p} />}
  </div>
);

// ─── Le jour ────────────────────────────────────────────────────────────────

/** Un seul jour, sur toute la largeur. Sa date est le titre de l'écran, elle ne se répète pas ici. */
const Jour: React.FC<{ date: string; seances: Seance[]; j: JourAgenda | undefined; onOuvrir: (date: string) => void }> = ({ date, seances, j, onOuvrir }) => {
  const duJour = parJour(seances).get(date) ?? [];
  const p = plageDe(duJour);
  return (
    <section aria-label={enLettres(date, JOUR_LONG)} className={`flex ${HAUTEUR_HEURE}`}>
      <Heures p={p} />
      <Journee seances={duJour} j={j} p={p} auj={date === aujourdhui()} onOuvrir={onOuvrir} />
    </section>
  );
};

/** Le jour ouvert sous le mois de l'iPhone : ses séances en liste, le mois au-dessus reste à portée. */
const ListeDuJour: typeof Jour = ({ date, seances, j, onOuvrir }) => {
  const duJour = parJour(seances).get(date) ?? [];
  const etat = [date === aujourdhui() ? 'aujourd’hui' : null, libresEnClair(j)].filter(Boolean).join(' · ');
  return (
    <section aria-label={enLettres(date, JOUR_LONG)} className={cadreDuJour(date, j)}>
      {etat && <p className="px-1 text-secondaire text-second first-letter:uppercase">{etat}</p>}
      {duJour.map((s) => <CarteSeance key={s.id} s={s} />)}
      {j?.ferme && <JourFerme j={j} onOuvrir={onOuvrir} />}
      {duJour.length === 0 && !j?.ferme && <p className="px-1 pb-1">Aucune séance ce jour.</p>}
    </section>
  );
};

// ─── Un jour à toucher, sur l'iPhone ────────────────────────────────────────

/** Le numéro et un point par séance (trois au plus) : le même dans le mois et dans la bande de la semaine. */
const CaseJour: React.FC<{ date: string; n: number; ferme: boolean; ouvert: boolean; onChoisir: (date: string) => void }> = ({ date, n, ferme, ouvert, onChoisir }) => (
  <button type="button" aria-pressed={ouvert} onClick={() => onChoisir(date)}
    aria-label={`${enLettres(date, JOUR_LONG)}, ${n === 0 ? (ferme ? 'fermé' : 'aucune séance') : `${n} séance${n > 1 ? 's' : ''}`}`}
    className={`flex h-12 flex-col items-center justify-center gap-1 rounded-controle border ${ouvert ? 'border-marque bg-survole' : 'border-transparent'} ${FOCUS}`}>
    <span className={`tabular-nums ${date === aujourdhui() ? 'rounded-full bg-marque px-1.5 font-semibold text-sur-marque' : ferme && n === 0 ? 'text-second' : 'font-semibold'}`}>{Number(date.slice(8))}</span>
    <span className="flex h-1.5 gap-0.5">
      {Array.from({ length: Math.min(n, 3) }, (_, i) => <span key={i} className="size-1.5 rounded-full bg-marque" />)}
    </span>
  </button>
);

// ─── La semaine ─────────────────────────────────────────────────────────────

const Semaine: React.FC<{ lundi: string; seances: Seance[]; jours: Map<string, JourAgenda>; onOuvrir: (date: string) => void }> = ({ lundi, seances, jours, onOuvrir }) => {
  const parDate = parJour(seances);
  const auj = aujourdhui();
  // La même plage pour les sept jours : leurs heures s'alignent.
  const p = plageDe(seances);
  return (
    <div className={`hidden gap-1 md:grid md:grid-cols-[auto_repeat(7,minmax(0,1fr))] ${HAUTEUR_HEURE}`}>
      <div className="flex flex-col gap-2"><span aria-hidden="true">&nbsp;</span><Heures p={p} /></div>
      {JOURS_COURTS.map((nom, i) => {
        const date = plusJours(lundi, i);
        return (
          <section key={date} aria-label={enLettres(date, JOUR_COURT)} className="flex min-w-0 flex-col gap-2">
            <span className="self-center font-semibold">
              {nom} <span className={date === auj ? 'rounded-full bg-marque px-1.5 text-sur-marque' : ''}>{Number(date.slice(8))}</span>
            </span>
            <div className="flex">
              <Journee seances={parDate.get(date) ?? []} j={jours.get(date)} p={p} etroite auj={date === auj} onOuvrir={onOuvrir} />
            </div>
          </section>
        );
      })}
    </div>
  );
};

/** Ce qui est déjà lu pour un jour ou un mois voisin ; `null` : pas encore, la page glisse vide. */
type Lu = { seances: Seance[]; jours: Map<string, JourAgenda> } | null;

/**
 * La semaine sur l'iPhone, sur le principe de l'agenda d'Apple (Florent, 24/12/2026) : les sept
 * jours en haut, un seul dessous, heure par heure. On touche un jour, ou l'on glisse : la journée
 * change de jour (passé le dimanche, c'est le lundi d'après), la bande change de semaine. La bande
 * reste en vue.
 */
const SemaineTelephone: React.FC<{
  lundi: string; lu: (date: string) => Lu;
  choisi: string | null; onChoisir: (date: string) => void; onOuvrir: (date: string) => void;
}> = ({ lundi, lu, choisi, onChoisir, onOuvrir }) => {
  const semaine = JOURS_COURTS.map((_, i) => plusJours(lundi, i));
  const auj = aujourdhui();
  const ici = lu(lundi);
  const parDate = parJour(ici?.seances ?? []);
  // Rien de touché : aujourd'hui, sinon le premier jour où il y a une séance, sinon le premier ouvert.
  const ouvert = choisi && semaine.includes(choisi) ? choisi
    : semaine.includes(auj) ? auj
      : semaine.find((d) => parDate.has(d)) ?? semaine.find((d) => ici?.jours.has(d) && !ici.jours.get(d)!.ferme) ?? lundi;
  const bande = (sens: Sens | 0) => {
    const l = lu(plusJours(lundi, 7 * sens));
    const dates = parJour(l?.seances ?? []);
    return (
      <div className="grid grid-cols-7 text-center">
        {semaine.map((s) => plusJours(s, 7 * sens)).map((d) => (
          <CaseJour key={d} date={d} n={dates.get(d)?.length ?? 0} ferme={!!l?.jours.get(d)?.ferme} ouvert={d === plusJours(ouvert, 7 * sens)} onChoisir={onChoisir} />
        ))}
      </div>
    );
  };
  const journee = (sens: Sens | 0) => {
    const d = plusJours(ouvert, sens);
    const l = lu(d);
    return (
      <div className="flex flex-col gap-3">
        <h2 className="font-semibold first-letter:uppercase">{enLettres(d, JOUR_LONG)}</h2>
        {l && <Jour date={d} seances={l.seances} j={l.jours.get(d)} onOuvrir={onOuvrir} />}
      </div>
    );
  };
  return (
    <div className="flex flex-col gap-3 md:hidden">
      <div className="sticky top-26 z-10 border-b border-bord bg-fond pb-2 text-center">
        <div className="grid grid-cols-7">{JOURS_COURTS.map((j) => <span key={j} className="py-1 text-etiquette text-second">{j}</span>)}</div>
        <Glissiere cle={lundi} rendre={bande} onGlisser={(sens) => onChoisir(plusJours(ouvert, 7 * sens))} />
      </div>
      <Glissiere cle={ouvert} rendre={journee} onGlisser={(sens) => onChoisir(plusJours(ouvert, sens))} />
    </div>
  );
};

// ─── Le mois ────────────────────────────────────────────────────────────────

const Mois: React.FC<{ premier: string; debut: string; fin: string; seances: Seance[]; jours: Map<string, JourAgenda> }> = ({ premier, debut, fin, seances, jours }) => {
  const parDate = parJour(seances);
  const moisAffiche = premier.slice(0, 7);
  const auj = aujourdhui();
  const cases: string[] = [];
  for (let d = debut; d <= fin; d = plusJours(d, 1)) cases.push(d);
  return (
    <Carte as="div" className="hidden overflow-hidden md:block">
      <div className="grid grid-cols-7 border-b border-bord">
        {JOURS_COURTS.map((j) => <Etiquette key={j} className="px-2 py-2">{j}</Etiquette>)}
      </div>
      <div className="grid grid-cols-7">
        {cases.map((date) => {
          const j = jours.get(date);
          const hors = date.slice(0, 7) !== moisAffiche;
          return (
            <div key={date} className={`min-h-24 border-b border-r border-bord p-1.5 ${j?.ferme || hors ? 'bg-bas' : ''}`}>
              <p className="flex items-baseline justify-between gap-1">
                <span className={`text-secondaire font-semibold tabular-nums ${date === auj ? 'rounded-full bg-marque px-1.5 text-sur-marque' : hors ? 'text-second' : ''}`}>{Number(date.slice(8))}</span>
                {j?.ferme ? <span className="text-etiquette text-second">fermé</span>
                  : !hors && libresEnClair(j) ? <span className="text-etiquette text-second">{libresEnClair(j)}</span> : null}
              </p>
              <ul className="mt-1 flex flex-col gap-0.5">
                {(parDate.get(date) ?? []).map((s) => (
                  <li key={s.id}>
                    <a href={`#agenda/${encodeURIComponent(s.id)}`} title={`${nomComplet(s.personne)} — ${s.type?.libelle ?? ''}`}
                      className={`block truncate rounded-controle px-1 text-secondaire hover:bg-survole ${FOCUS}`}>
                      <span className="tabular-nums">{heureTexte(s.debut)}</span> {s.personne.prenom ?? '—'}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Carte>
  );
};

/**
 * Le mois sur l'iPhone (Florent, 24/12/2026) : à sept colonnes, ni une heure ni un prénom ne
 * tiennent dans une case. La grille ne garde que le jour et un point par séance (trois au plus),
 * et le jour touché s'ouvre dessous, avec les mêmes cartes que la vue Jour. Il glisse d'un mois à l'autre.
 */
const MoisTelephone: React.FC<{
  premier: string; debut: string; fin: string; seances: Seance[]; jours: Map<string, JourAgenda>;
  choisi: string | null; onChoisir: (date: string) => void; onOuvrir: (date: string) => void;
}> = ({ premier, debut, fin, seances, jours, choisi, onChoisir, onOuvrir }) => {
  const parDate = parJour(seances);
  const moisAffiche = premier.slice(0, 7);
  const auj = aujourdhui();
  const cases: string[] = [];
  for (let d = debut; d <= fin; d = plusJours(d, 1)) cases.push(d);
  const duMois = cases.filter((d) => d.slice(0, 7) === moisAffiche);
  // Rien de touché : aujourd'hui, sinon le premier jour où il y a quelque chose.
  const ouvert = choisi && duMois.includes(choisi) ? choisi
    : duMois.includes(auj) ? auj : duMois.find((d) => parDate.has(d)) ?? premier;
  return (
    <div className="flex flex-col gap-4">
      <Carte as="div" className="p-2">
        <div className="grid grid-cols-7 text-center">
          {JOURS_COURTS.map((j) => <span key={j} className="py-1 text-etiquette text-second">{j}</span>)}
          {cases.map((date) => {
            if (date.slice(0, 7) !== moisAffiche) return <span key={date} aria-hidden="true" />;
            return (
              <CaseJour key={date} date={date} n={parDate.get(date)?.length ?? 0} ferme={!!jours.get(date)?.ferme} ouvert={date === ouvert} onChoisir={onChoisir} />
            );
          })}
        </div>
      </Carte>
      <div className="flex flex-col gap-2">
        <h2 className="font-semibold first-letter:uppercase">{enLettres(ouvert, JOUR_LONG)}</h2>
        <ListeDuJour date={ouvert} seances={seances} j={jours.get(ouvert)} onOuvrir={onOuvrir} />
      </div>
    </div>
  );
};

// ─── La période retenue ─────────────────────────────────────────────────────

/**
 * La période affichée en dernier, pour que revenir à l'Agenda depuis une
 * séance rende la même semaine (Florent, 01/12/2026). En mémoire seulement :
 * un rechargement repart d'aujourd'hui. Elle s'oublie au bout de trois heures,
 * parce que la console (et l'app Mac) reste ouverte des jours entiers : le
 * lendemain, « Agenda » doit redevenir la semaine en cours.
 */
const OUBLI_MS = 3 * 60 * 60 * 1000;
let retenu: { vue: VuePlanning; date: string; a: number } | null = null;

/** Le dernier jour touché sur l'iPhone, gardé le temps d'ouvrir une séance et d'en revenir. */
let dernierTouche: string | null = null;

export const retenirAgenda = (vue: VuePlanning, date: string) => { retenu = { vue, date, a: Date.now() }; };

export const agendaRetenu = (): { vue: VuePlanning; date: string } | null =>
  retenu && Date.now() - retenu.a < OUBLI_MS ? { vue: retenu.vue, date: retenu.date } : null;

// ─── La lecture d'une période ───────────────────────────────────────────────

type Bornes = { debut: string; fin: string };
const semaineDe = (lundi: string): Bornes => ({ debut: lundi, fin: plusJours(lundi, 6) });
const clePeriode = (b: Bornes) => `agenda:${b.debut}:${b.fin}`;
const lirePeriode = (b: Bornes) => Promise.all([Clients.seancesDeLaPeriode(b.debut, b.fin), Clients.disponibilites(b.debut, b.fin)])
  .then(([s, d]) => ({ seances: s.seances, jours: d.jours, agendaLu: d.agendaLu }));

// ─── L'écran ────────────────────────────────────────────────────────────────

/**
 * `poser` : l'adresse `#agenda/poser`, où mène le « + » de l'iPhone (refonte,
 * lot 2) — la semaine en cours, la fenêtre déjà ouverte. La fermer rend
 * l'adresse de l'agenda, pour qu'un « retour » ne la rouvre pas.
 */
export const PlanningView: React.FC<{ vue: VuePlanning; date?: string; poser?: boolean }> = ({ vue, date, poser = false }) => {
  const [rdv, setRdv] = useState(poser);
  const [refus, setRefus] = useState<string | null>(null);
  useEffect(() => { if (poser) setRdv(true); }, [poser]);
  const fermerRdv = () => { setRdv(false); if (poser) aller('agenda'); };
  const reference = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : aujourdhui();
  const lundi = lundiDe(reference);
  const premier = `${reference.slice(0, 7)}-01`;
  useEffect(() => { retenirAgenda(vue, reference); }, [vue, reference]);
  // Le jour touché dans le mois ou la semaine de l'iPhone. L'adresse le porte, sans pas de plus dans
  // l'historique : revenir d'une séance rend le même jour.
  const [touche, setTouche] = useState<string | null>(null);
  // Le 1er du mois et le lundi sont aussi l'adresse de la période entière : ils ne sont « le jour
  // choisi » que si c'est bien eux que Florent a touchés en dernier.
  const debutDePeriode = reference === (vue === 'mois' ? premier : lundi);
  const choisi = touche ?? (!debutDePeriode || dernierTouche === reference ? reference : null);
  useLayoutEffect(() => { setTouche(null); }, [vue, reference]);
  // La vue Jour lit sa semaine entière : d'un jour au suivant, rien n'est à attendre.
  const bornes = useMemo(() => (vue === 'mois' ? grilleDuMois(premier) : semaineDe(lundi)), [vue, premier, lundi]);
  const lecture = useLecture(() => lirePeriode(bornes), [vue, bornes.debut, bornes.fin], clePeriode(bornes));
  // Une fois la période lue, ses voisines se lisent d'avance : la semaine (ou le mois) d'avant
  // et d'après, et l'autre vue. Changer de période ou de vue s'affiche alors sans attendre.
  const prete = lecture.phase === 'prete';
  useEffect(() => {
    if (!prete) return;
    const voisines = vue === 'mois'
      ? [grilleDuMois(moisVoisin(premier, -1)), grilleDuMois(moisVoisin(premier, 1)), semaineDe(lundiDe(plusJours(premier, 3)))]
      : [semaineDe(plusJours(lundi, -7)), semaineDe(plusJours(lundi, 7)), grilleDuMois(`${plusJours(lundi, 3).slice(0, 7)}-01`)];
    for (const b of voisines) lireDAvance(clePeriode(b), () => lirePeriode(b));
  }, [prete, vue, premier, lundi]);
  const jours = useMemo(() => new Map((lecture.phase === 'prete' ? lecture.donnees.jours : []).map((j) => [j.date, j])), [lecture]);

  // Ce que la page voisine montre pendant qu'on glisse : la période affichée, ou une voisine lue d'avance.
  const luDans = (b: Bornes): Lu => {
    if (b.debut === bornes.debut && b.fin === bornes.fin) return lecture.phase === 'prete' ? { seances: lecture.donnees.seances, jours } : null;
    const d = souvenir<Awaited<ReturnType<typeof lirePeriode>>>(clePeriode(b));
    return d ? { seances: d.seances, jours: new Map(d.jours.map((j) => [j.date, j])) } : null;
  };
  const luLeJour = (d: string) => luDans(semaineDe(lundiDe(d)));

  const ouvrirJour = async (d: string) => {
    setRefus(null);
    try { await Clients.rendreDateALaSemaine(d); await lecture.recharger(); } catch (e) { setRefus(messageDe(e)); }
  };

  // Le jour quitté, retenu de même : Jour, Semaine ou Mois, puis Jour rend le même jour.
  const jourQuitte = useRef<string | null>(null);
  const versLeJour = (du: string, au: string) => {
    const dedans = (d: string | null): d is string => d !== null && d >= du && d <= au;
    const auj = aujourdhui();
    return aller(`agenda/jour/${dedans(jourQuitte.current) ? jourQuitte.current : dedans(auj) ? auj : du}`);
  };
  // Passer de la semaine au mois et retour ramène à la MÊME semaine : la
  // semaine quittée est retenue tant que le mois affiché la contient. Sans elle,
  // « le 1er du mois » puis « son lundi » reculaient d'une semaine à chaque aller-retour.
  const semaineQuittee = useRef<string | null>(null);
  const changerVue = (v: VuePlanning) => {
    if (v === vue) return;
    if (v === 'jour') return vue === 'mois' ? versLeJour(premier, plusJours(moisVoisin(premier, 1), -1)) : versLeJour(lundi, plusJours(lundi, 6));
    if (vue === 'jour') {
      jourQuitte.current = reference;
      semaineQuittee.current = lundi;
      return aller(v === 'mois' ? `agenda/mois/${premier}` : `agenda/semaine/${lundi}`);
    }
    if (v === 'mois') {
      semaineQuittee.current = lundi;
      // Le mois de la semaine : celui d'aujourd'hui s'il est dedans, sinon celui de son jeudi.
      const auj = aujourdhui();
      const jour = auj >= lundi && auj <= plusJours(lundi, 6) ? auj : plusJours(lundi, 3);
      return aller(`agenda/mois/${jour.slice(0, 7)}-01`);
    }
    const mois = premier.slice(0, 7);
    const retenue = semaineQuittee.current;
    const auj = aujourdhui();
    const cible = retenue && (retenue.slice(0, 7) === mois || plusJours(retenue, 6).slice(0, 7) === mois) ? retenue
      : auj.slice(0, 7) === mois ? lundiDe(auj)
        // Sinon, la première semaine qui commence dans le mois.
        : lundiDe(premier) < premier ? plusJours(lundiDe(premier), 7) : lundiDe(premier);
    return aller(`agenda/semaine/${cible}`);
  };
  const voisine = (sens: 1 | -1) => aller(`agenda/${vue}/${vue === 'jour' ? plusJours(reference, sens) : vue === 'mois' ? moisVoisin(premier, sens) : plusJours(lundi, 7 * sens)}`);
  const toucher = (d: string) => {
    dernierTouche = d;
    jourQuitte.current = d;
    // Glisser au-delà du dimanche ou du lundi : la semaine voisine, ouverte sur ce jour.
    if (vue === 'semaine' && lundiDe(d) !== lundi) { aller(`agenda/semaine/${d}`); return; }
    setTouche(d);
    retenirAgenda(vue, d);
    window.history.replaceState(null, '', `#agenda/${vue}/${d}`);
  };
  const auPresent = () => {
    const auj = aujourdhui();
    setTouche(null);
    dernierTouche = null;
    aller(`agenda/${vue}/${vue === 'jour' ? auj : vue === 'mois' ? `${auj.slice(0, 7)}-01` : lundiDe(auj)}`);
  };
  const [avant, apres] = { jour: ['Jour précédent', 'Jour suivant'], semaine: ['Semaine précédente', 'Semaine suivante'], mois: ['Mois précédent', 'Mois suivant'] }[vue];
  const titre = vue === 'jour' ? enLettres(reference, JOUR_LONG) : vue === 'mois'
    ? enLettres(premier, MOIS)
    : `Du ${enLettres(lundi, JOUR_MOIS)} au ${enLettres(plusJours(lundi, 6), JOUR_MOIS)}`;

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-4 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      <Bandeau />

      {/* Les vues et la période restent en vue au défilement (Florent, 25/12/2026). La hauteur est
          fixe : sur l'iPhone, la bande des sept jours se cale juste dessous (`top-26`). */}
      <div data-nav-agenda className="sticky top-0 z-20 -mx-4 flex h-26 flex-col justify-between bg-fond px-4 pb-2 md:-mx-8 md:px-8">
        <div className="border-b border-bord">
          <OngletsBarre<VuePlanning> libelle="Vue de l’agenda" actif={vue} onChange={changerVue}
            onglets={[{ id: 'jour', libelle: 'Jour' }, { id: 'semaine', libelle: 'Semaine' }, { id: 'mois', libelle: 'Mois' }]} />
        </div>

        {/* Le titre à gauche, les flèches calées à droite, partout (Florent, 24/12/2026) : la longueur du
            titre ne les pousse pas, on avance de plusieurs périodes sans bouger. Sur l'iPhone, la place
            de deux lignes est toujours tenue : un titre qui se replie ne les descend pas non plus. */}
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span className="min-w-0 text-balance font-semibold first-letter:uppercase">{titre}</span>
          <div className="flex flex-none items-center gap-2">
            <Bouton taille="petit" intention="borde" onClick={() => voisine(-1)} aria-label={avant}>‹</Bouton>
            <Bouton taille="petit" intention="borde" onClick={auPresent}>Aujourd’hui</Bouton>
            <Bouton taille="petit" intention="borde" onClick={() => voisine(1)} aria-label={apres}>›</Bouton>
          </div>
        </div>
      </div>

      {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}

      {lecture.phase !== 'prete' ? <EtatLecture lecture={lecture} /> : (
        <>
          {vue === 'jour'
            ? (
              <Glissiere cle={reference} onGlisser={voisine} rendre={(sens) => {
                const d = plusJours(reference, sens);
                const l = luLeJour(d);
                return l && <Jour date={d} seances={l.seances} j={l.jours.get(d)} onOuvrir={(x) => void ouvrirJour(x)} />;
              }} />
            )
            : vue === 'mois'
              ? (
                <>
                  <Mois premier={premier} debut={bornes.debut} fin={bornes.fin} seances={lecture.donnees.seances} jours={jours} />
                  <div className="md:hidden">
                    <Glissiere cle={premier} onGlisser={voisine} rendre={(sens) => {
                      const m = sens ? moisVoisin(premier, sens) : premier;
                      const b = grilleDuMois(m);
                      const l = luDans(b);
                      return l && <MoisTelephone premier={m} debut={b.debut} fin={b.fin} seances={l.seances} jours={l.jours}
                        choisi={choisi} onChoisir={toucher} onOuvrir={(d) => void ouvrirJour(d)} />;
                    }} />
                  </div>
                </>
              )
              : (
                <>
                  <Semaine lundi={lundi} seances={lecture.donnees.seances} jours={jours} onOuvrir={(d) => void ouvrirJour(d)} />
                  <SemaineTelephone lundi={lundi} lu={luLeJour}
                    choisi={choisi} onChoisir={toucher} onOuvrir={(d) => void ouvrirJour(d)} />
                </>
              )}
          {vue === 'semaine' && lecture.donnees.seances.length === 0 && <Secondaire>Aucune séance cette semaine.</Secondaire>}
          {vue === 'mois'
            ? <Secondaire>« N libres » compte les créneaux de séance encore libres dans vos horaires.</Secondaire>
            : <Secondaire>En gris, les moments indisponibles : hors de vos horaires, ou déjà pris.</Secondaire>}
          {!lecture.donnees.agendaLu && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× Votre agenda Google n’a pas pu être lu : ses rendez-vous manquent dans les moments gris.</p>}
        </>
      )}

      {rdv && (
        <PoserRendezVous
          date={vue === 'jour' && reference > aujourdhui() ? reference : vue === 'semaine' && lundi > aujourdhui() ? lundi : aujourdhui()}
          onFermer={fermerRdv}
          onPose={(id) => { setRdv(false); aller(`agenda/${encodeURIComponent(id)}`); }}
        />
      )}
    </div>
  );
};

export default PlanningView;
