/**
 * Flux › Par parcours (Florent, 26/12/2026) : le tableau de tous les parcours, puis le
 * diagramme « si… alors » de chacun, du premier clic à l'après.
 *
 * Rien n'est écrit ici de la logique : les étapes viennent de `tousLesParcours`
 * (`@luminose/pratique`), calculées d'après les réglages du type. Un envoi est un bouton : il
 * ouvre le module du Flux qui le porte, avec son texte, son délai et son canal.
 *
 * Les branches se posent côte à côte quand la place y est (`@3xl`, la largeur de la vue et non
 * celle de la fenêtre), l'une sous l'autre sinon. Les traits sont décoratifs : l'ordre et les
 * mots suffisent à un lecteur d'écran.
 */
import React from 'react';
import { ACTEURS, ETAPES_PARCOURS, FAMILLES_PARCOURS, type Acteur, type Branche, type Noeud, type Parcours, type Regle, type Suite } from '@luminose/pratique';
import { Carte, Choix, Etiquette, FOCUS, Secondaire, TitreCarte } from '../charte';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const LIEN = cx('font-semibold text-marque underline-offset-[3px] hover:underline', FOCUS);

export const adresseParcours = (id?: string) => `#reglages/flux${id ? `/parcours/${encodeURIComponent(id)}` : ''}`;

/** Ce qu'un module du Flux dit de lui-même, pour le parcours affiché. */
export type EtatSuite = { bloque: boolean; adapte: boolean; coupe: boolean };
type Lien = { etat: (effet: string) => EtatSuite; ouvrir: (effet: string) => void };

// ─── Qui agit ───────────────────────────────────────────────────────────────

const TONS: Record<Acteur, string> = {
  site: 'border-champ text-texte', email: 'border-transparent bg-doux text-texte', sms: 'border-transparent bg-doux text-texte',
  message: 'border-transparent bg-doux text-texte', alerte: 'border-transparent bg-marque text-sur-marque',
  vous: 'border-dashed border-marque text-marque', gestion: 'border-transparent bg-actif text-second', fin: 'border-champ text-second',
};
const Qui: React.FC<{ acteur: Acteur }> = ({ acteur }) => (
  <span className={cx('inline-flex flex-none whitespace-nowrap rounded-controle border px-2 py-px text-etiquette font-semibold', TONS[acteur])}>{ACTEURS[acteur]}</span>
);

/** Les mots d'un état : jamais une couleur seule. */
const Etat: React.FC<{ e: EtatSuite | null }> = ({ e }) => !e ? null : (
  <>
    {e.bloque && <span className="text-etiquette font-semibold text-sens-alerte">! En attente</span>}
    {e.coupe && <span className="text-etiquette font-semibold text-second">Coupé</span>}
    {e.adapte && !e.coupe && <span className="text-etiquette text-second">Texte adapté</span>}
  </>
);

const SURVOL = cx('w-full cursor-pointer text-left hover:bg-survole', FOCUS);

const LigneSuite: React.FC<{ x: Suite; lien: Lien }> = ({ x, lien }) => {
  const e = x.effet ? lien.etat(x.effet) : null;
  const dedans = (
    <>
      <span className="flex flex-wrap items-center gap-2 @xl:w-[112px] @xl:flex-none"><Qui acteur={x.acteur} /></span>
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        <span className={cx('text-secondaire text-texte', x.effet && 'underline decoration-champ underline-offset-[3px]')}>{x.texte}</span><Etat e={e} />
      </span>
    </>
  );
  const forme = 'flex min-h-11 flex-col justify-center gap-0.5 rounded-controle px-2 py-1.5 @xl:flex-row @xl:items-center @xl:justify-start @xl:gap-2 md:min-h-9';
  return x.effet
    ? <button type="button" className={cx(forme, SURVOL)} onClick={() => lien.ouvrir(x.effet!)}>{dedans}</button>
    : <div className={forme}>{dedans}</div>;
};

// ─── Les formes ─────────────────────────────────────────────────────────────

const TRAIT = 'bg-champ';

const Etape: React.FC<{ n: Extract<Noeud, { forme: 'etape' }>; lien: Lien }> = ({ n, lien }) => {
  const e = n.effet ? lien.etat(n.effet) : null;
  const dedans = (
    <>
      <span className="flex flex-wrap items-center gap-2"><Qui acteur={n.acteur} /><Etat e={e} /></span>
      <span className={cx('text-courant font-semibold text-texte', n.effet && 'underline decoration-champ underline-offset-[3px]')}>{n.titre}</span>
      {n.detail && <span className="text-secondaire text-second">{n.detail}</span>}
    </>
  );
  const forme = cx('flex w-full flex-col gap-1 rounded-carte border bg-surface px-3 py-2.5 @3xl:max-w-[400px]', n.acteur === 'vous' ? 'border-dashed border-champ' : 'border-bord');
  return n.effet
    ? <button type="button" className={cx(forme, SURVOL)} onClick={() => lien.ouvrir(n.effet!)}>{dedans}</button>
    : <div className={forme}>{dedans}</div>;
};

/** Le trait qui réunit des colonnes de même largeur : du centre de la première à celui de la dernière, par le milieu. */
const bords = (centres: number[]) => ({ left: `${Math.min(50, ...centres)}%`, right: `${100 - Math.max(50, ...centres)}%` });

/** `dernier` : rien ne suit la question, donc aucun trait ne part vers le bas. */
const Si: React.FC<{ question: string; branches: Branche[]; dernier: boolean; lien: Lien }> = ({ question, branches, dernier, lien }) => {
  const centre = (i: number) => ((i + 0.5) / branches.length) * 100;
  const suivent = branches.flatMap((b, i) => (b.fin || dernier ? [] : [centre(i)]));
  return (
    <div className="flex w-full flex-col gap-3 @3xl:items-center @3xl:gap-0">
      <p className="self-start rounded-carte bg-actif px-3.5 py-2 text-courant font-semibold text-texte @3xl:self-center @3xl:text-center">{question}</p>
      <span aria-hidden="true" className={cx('hidden h-4 w-px @3xl:block', TRAIT)} />
      <ul className="relative flex w-full flex-col gap-4 @3xl:flex-row @3xl:gap-0">
        <li aria-hidden="true" role="presentation" className={cx('absolute top-0 hidden h-px @3xl:block', TRAIT)} style={bords(branches.map((_, i) => centre(i)))} />
        {suivent.length > 0 && <li aria-hidden="true" role="presentation" className={cx('absolute bottom-0 hidden h-px @3xl:block', TRAIT)} style={bords(suivent)} />}
        {branches.map((b) => (
          <li key={b.libelle} className="flex min-w-0 flex-col border-l border-champ pl-3 @3xl:flex-1 @3xl:basis-0 @3xl:items-center @3xl:border-l-0 @3xl:px-1.5">
            <span aria-hidden="true" className={cx('hidden h-3 w-px flex-none @3xl:block', TRAIT)} />
            <span className="self-start rounded-carte border border-champ bg-surface px-3 py-1 text-secondaire font-semibold text-texte @3xl:self-center @3xl:text-center">{b.libelle}</span>
            {b.suite.length > 0 && <>
              <span aria-hidden="true" className={cx('ml-4 h-2 w-px flex-none @3xl:ml-0 @3xl:h-3', TRAIT)} />
              <Chemin noeuds={b.suite} suivi={!b.fin && !dernier} lien={lien} />
            </>}
            {!b.fin && !dernier && <span aria-hidden="true" className={cx('hidden min-h-4 w-px flex-1 @3xl:block', TRAIT)} />}
          </li>
        ))}
      </ul>
    </div>
  );
};

const Regles: React.FC<{ lignes: Regle[]; lien: Lien }> = ({ lignes, lien }) => (
  <ul className="flex w-full flex-col gap-4 @3xl:gap-2">
    {lignes.map((l, i) => (
      <li key={i} className={cx('flex flex-col gap-1.5 border-l border-champ pl-3 @3xl:flex-row @3xl:items-center @3xl:gap-0 @3xl:border-l-0 @3xl:pl-0', l.coupe && 'opacity-60')}>
        <span className="text-secondaire font-semibold text-texte @3xl:w-[124px] @3xl:flex-none @3xl:text-right">{l.quand}</span>
        <span aria-hidden="true" className={cx('hidden h-px w-4 flex-none @3xl:block', TRAIT)} />
        <span className={cx('rounded-carte px-3 py-1.5 text-secondaire @3xl:flex-1 @3xl:basis-0', l.si ? 'bg-actif text-texte' : 'border border-bord text-second')}>{l.si ?? 'Toujours'}</span>
        <span aria-hidden="true" className={cx('hidden h-px w-4 flex-none @3xl:block', TRAIT)} />
        <div className="flex min-w-0 flex-col rounded-carte border border-bord bg-surface p-1 @3xl:flex-[1.5] @3xl:basis-0">
          {l.alors.map((x) => <LigneSuite key={x.texte} x={x} lien={lien} />)}
        </div>
      </li>
    ))}
  </ul>
);

/** `suivi` : ce chemin est une branche, que la suite du tronc prolonge. */
const Chemin: React.FC<{ noeuds: Noeud[]; suivi?: boolean; lien: Lien }> = ({ noeuds, suivi = false, lien }) => (
  <div className="flex w-full flex-col @3xl:items-center">
    {noeuds.map((n, i) => (
      <React.Fragment key={i}>
        {i > 0 && <span aria-hidden="true" className={cx('ml-4 h-4 w-px flex-none @3xl:ml-0', TRAIT)} />}
        {n.forme === 'etape' && <Etape n={n} lien={lien} />}
        {n.forme === 'si' && <Si question={n.question} branches={n.branches} dernier={!suivi && i === noeuds.length - 1} lien={lien} />}
        {n.forme === 'regles' && <Regles lignes={n.lignes} lien={lien} />}
        {n.forme === 'liste' && (
          <div className="flex w-full flex-col gap-1 rounded-carte border border-bord bg-surface p-1.5 @3xl:max-w-[640px]">
            <p className="px-2 pt-1 text-courant font-semibold text-texte">{n.titre}</p>
            {n.lignes.map((x) => <LigneSuite key={x.texte} x={x} lien={lien} />)}
          </div>
        )}
      </React.Fragment>
    ))}
  </div>
);

// ─── Le tableau d'ensemble ──────────────────────────────────────────────────

export const GrilleParcours: React.FC<{ parcours: Parcours[] }> = ({ parcours }) => {
  const familles = (Object.keys(FAMILLES_PARCOURS) as Parcours['famille'][]).map((f) => ({ f, l: parcours.filter((p) => p.famille === f) })).filter((x) => x.l.length);
  const FIXE = 'sticky left-0 z-[1] bg-surface';
  return (
    <Carte as="section" aria-labelledby="flux-parcours" className="flex flex-col">
      <div className="flex flex-col gap-0.5 px-4 pb-3 pt-3.5 md:px-5">
        <TitreCarte id="flux-parcours">Tous les parcours</TitreCarte>
        <Secondaire>Les mêmes étapes, dans le même ordre. Un tiret : l’étape n’existe pas pour ce parcours. Un nom ouvre son diagramme.</Secondaire>
      </div>
      <div className="overflow-x-auto rounded-b-carte" tabIndex={0} role="region" aria-label="Tableau de tous les parcours">
        <table className="w-full min-w-[780px] border-collapse font-charte text-secondaire">
          <thead>
            <tr className="border-t border-bord text-left text-etiquette text-second">
              <th scope="col" className={cx(FIXE, 'w-[150px] px-4 py-2 font-semibold md:px-5')}>Parcours</th>
              {ETAPES_PARCOURS.map((e) => <th key={e} scope="col" className="px-1 py-2 font-semibold">{e}</th>)}
            </tr>
          </thead>
          {familles.map(({ f, l }) => (
            <tbody key={f}>
              <tr className="border-t border-bord bg-bas">
                <th scope="rowgroup" colSpan={ETAPES_PARCOURS.length + 1} className="px-4 py-2 text-left font-semibold text-texte md:px-5"><span className="sticky left-4">{FAMILLES_PARCOURS[f]}</span></th>
              </tr>
              {l.map((p) => (
                <tr key={p.id} className="border-t border-bord">
                  <th scope="row" className={cx(FIXE, 'p-0 text-left')}>
                    <a href={adresseParcours(p.id)} className={cx(LIEN, 'flex min-h-11 items-center px-4 py-2 leading-tight md:px-5')}>{p.nom}</a>
                  </th>
                  {p.cases.map((c, i) => <td key={ETAPES_PARCOURS[i]} className={cx('px-1 py-2 leading-tight', c ? 'text-texte' : 'text-second')}>{c ?? <span aria-label="non">–</span>}</td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Carte>
  );
};

// ─── Un parcours ────────────────────────────────────────────────────────────

export const DiagrammeParcours: React.FC<{ p: Parcours; tous: Parcours[] } & Lien> = ({ p, tous, ...lien }) => (
  <div className="flex flex-col gap-4">
    <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
      <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
        <a href={adresseParcours()} className={cx(LIEN, 'inline-flex min-h-11 items-center self-start text-secondaire md:min-h-0')}>‹ Tous les parcours</a>
        <TitreCarte as="h2">{p.nom}</TitreCarte>
        <Secondaire>{p.faits.join(' · ')}</Secondaire>
      </div>
      <Choix id="flux-parcours-choisi" label="Voir un autre parcours" value={p.id} className="w-full sm:w-72"
        onChange={(e) => { window.location.hash = adresseParcours(e.target.value).slice(1); }}>
        {tous.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
      </Choix>
    </div>
    <Secondaire>Un texte souligné s’ouvre : son message, son délai, son canal.</Secondaire>
    {p.phases.map((f) => (
      <section key={f.titre} aria-label={f.titre} className="flex flex-col gap-4 rounded-carte border border-bord bg-bas px-3 py-4 md:px-5 md:py-5">
        <div className="flex flex-col gap-0.5">
          <Etiquette as="h3">{f.titre}</Etiquette>
          {f.note && <Secondaire>{f.note}</Secondaire>}
        </div>
        <Chemin noeuds={f.noeuds} lien={lien} />
      </section>
    ))}
  </div>
);
