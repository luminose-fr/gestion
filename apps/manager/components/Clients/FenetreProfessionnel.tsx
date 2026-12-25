/**
 * La fenêtre d'un professionnel : créer et modifier (SPEC §15.4 ; lot 06, §4 —
 * maquette Professionnel).
 *
 * Catégories et courriers envoyés sont des champs à tags, au sens de Notion :
 * on choisit une valeur déjà utilisée — son compte à droite — ou on en crée
 * une. Un courrier est un envoi groupé (« Présentation 2025 ») : le même tag
 * sert à tous les destinataires, et le suivi ligne à ligne disparaît. La
 * relation est une position, Connue ou À rencontrer.
 *
 * Ouverte depuis une fiche avec un nom déjà saisi (« Nouveau professionnel
 * « dum… » »), elle rend l'identifiant créé : la fiche le sélectionne.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { dateLue } from '@luminose/pratique';
import { Bouton, Champ, Fenetre, Pastille, Repliable, Secondaire, ZoneTexte, CLASSES_LIBELLE } from '../charte';
import { Positions } from '../charte/reglage';
import { ChampTags, type ValeurComptee } from '../charte/tags';
import * as Clients from '../../services/clientsService';
import type { ChampsProfessionnel, Professionnel } from '../../types-clients';
import { messageDe } from './commun';
import { sansInchanges } from './champsFiche';

type Saisie = Record<'nom' | 'specialisation' | 'adresse' | 'codePostal' | 'ville' | 'telephone' | 'email' | 'siteWeb' | 'note', string>
  & { categories: string[]; courriers: string[]; connu: boolean };

const depuis = (p?: Professionnel, nom = ''): Saisie => ({
  nom: p?.nom ?? nom, categories: p?.categories ?? [], specialisation: p?.specialisation ?? '', adresse: p?.adresse ?? '',
  codePostal: p?.codePostal ?? '', ville: p?.ville ?? '', telephone: p?.telephone ?? '', email: p?.email ?? '', siteWeb: p?.siteWeb ?? '',
  note: p?.note ?? '', courriers: p?.courriers ?? [], connu: p?.connu ?? false,
});

const versRoute = (s: Saisie): ChampsProfessionnel & { nom: string } => {
  const texte = (v: string) => (v.trim() ? v.trim() : null);
  return {
    nom: s.nom.trim(), categories: s.categories, specialisation: texte(s.specialisation), adresse: texte(s.adresse),
    codePostal: texte(s.codePostal), ville: texte(s.ville), telephone: texte(s.telephone), email: texte(s.email),
    siteWeb: texte(s.siteWeb), note: texte(s.note), connu: s.connu, courriers: s.courriers,
  };
};

/** Les valeurs d'une colonne de tags, avec le nombre de professionnels qui les portent. */
export const compter = (pros: Professionnel[], cle: 'categories' | 'courriers'): ValeurComptee[] => {
  const n = new Map<string, number>();
  for (const p of pros) for (const v of p[cle]) n.set(v, (n.get(v) ?? 0) + 1);
  return [...n].map(([valeur, nb]) => ({ valeur, n: nb })).sort((a, b) => b.n - a.n || a.valeur.localeCompare(b.valeur, 'fr'));
};

const DATE = dateLue({ day: 'numeric', month: 'long' });

export const FenetreProfessionnel: React.FC<{
  pro?: Professionnel;
  /** Tous les professionnels : les valeurs des tags et leurs comptes. Lus ici s'ils manquent. */
  tous?: Professionnel[];
  /** Le nom déjà saisi, à la création depuis une fiche. */
  nomInitial?: string;
  onFermer: () => void;
  /** Après l'enregistrement : l'identifiant (créé ou modifié). */
  onEnregistre: (id: string) => void;
  /** Présent : « Supprimer » en bas à gauche. */
  onSupprimer?: () => void;
}> = ({ pro, tous, nomInitial, onFermer, onEnregistre, onSupprimer }) => {
  const [s, setS] = useState<Saisie>(depuis(pro, nomInitial));
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [liste, setListe] = useState<Professionnel[]>(tous ?? []);
  const [personnes, setPersonnes] = useState<{ id: string; prenom: string; nom: string; creeeLe: string }[] | null>(null);

  useEffect(() => { if (!tous) Clients.listeProfessionnels().then((r) => setListe(r.professionnels)).catch(() => {}); }, [tous]);
  const categories = useMemo(() => compter(liste, 'categories'), [liste]);
  const courriers = useMemo(() => compter(liste, 'courriers'), [liste]);

  const champ = (cle: Exclude<keyof Saisie, 'connu' | 'categories' | 'courriers'>, label: string, extra: Record<string, unknown> = {}) => (
    <Champ id={`pro-${cle}`} label={label} value={s[cle]} {...extra}
      onChange={(e) => setS((x) => ({ ...x, [cle]: e.target.value }))} />
  );
  const valider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!s.nom.trim()) { setRefus('Le nom est obligatoire.'); return; }
    setEnCours(true);
    setRefus(null);
    try {
      if (pro) { await Clients.modifierProfessionnel(pro.id, sansInchanges(versRoute(s), pro)); onEnregistre(pro.id); }
      else onEnregistre((await Clients.creerProfessionnel(versRoute(s))).id);
    } catch (err) {
      setRefus(messageDe(err));
      setEnCours(false);
    }
  };
  const sousTitre = pro && [
    pro.categories[0],
    pro.personnesRecues ? `${pro.personnesRecues} personne${pro.personnesRecues > 1 ? 's' : ''} adressée${pro.personnesRecues > 1 ? 's' : ''}` : 'personne adressée pour l’instant',
    pro.derniereAdresseeLe ? `dernière le ${DATE.format(Date.parse(pro.derniereAdresseeLe))}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <Fenetre ouverte titre={pro ? pro.nom : 'Nouveau professionnel'} onFermer={() => { if (!enCours) onFermer(); }}
      actions={<>
        {onSupprimer && <Bouton intention="souligne" className="mr-auto !text-sens-erreur" onClick={onSupprimer} disabled={enCours}>Supprimer</Bouton>}
        <Bouton intention="souligne" onClick={onFermer} disabled={enCours}>Fermer sans enregistrer</Bouton>
        <Bouton type="submit" form="fenetre-pro" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Bouton>
      </>}>
      <form id="fenetre-pro" onSubmit={valider} className="flex flex-col gap-4 font-charte text-courant">
        {pro && (
          <div className="-mt-1 flex items-start gap-3">
            <Secondaire className="flex-1">{sousTitre}</Secondaire>
            {pro.connu ? <Pastille ton="succes">Connue</Pastille> : <Pastille signe="">À rencontrer</Pastille>}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {champ('nom', 'Nom', { autoFocus: !pro })}
          {champ('ville', 'Ville')}
          {champ('telephone', 'Téléphone', { type: 'tel' })}
          {champ('email', 'E-mail', { type: 'email' })}
        </div>
        <div>
          <label htmlFor="pro-categories" className={`mb-1 block ${CLASSES_LIBELLE}`}>Catégories</label>
          <ChampTags id="pro-categories" libelle="Catégories" multiple valeurs={s.categories} options={categories} nom="catégorie"
            onChange={(v) => setS((x) => ({ ...x, categories: v }))} placeholder="Choisir ou créer une catégorie" />
        </div>
        <div className="flex items-center gap-3">
          <span className="flex-1">
            <span id="pro-relation" className="block ${CLASSES_LIBELLE}">Relation</span>
            <Secondaire>« Connue » : vous vous êtes déjà parlé.</Secondaire>
          </span>
          <Positions libelleId="pro-relation" valeur={s.connu ? 'connue' : 'a_rencontrer'} onChange={(v) => setS((x) => ({ ...x, connu: v === 'connue' }))}
            options={[{ valeur: 'connue', libelle: 'Connue' }, { valeur: 'a_rencontrer', libelle: 'À rencontrer' }]} />
        </div>
        <div>
          <label htmlFor="pro-courriers" className={`mb-1 block ${CLASSES_LIBELLE}`}>Courriers envoyés</label>
          <ChampTags id="pro-courriers" libelle="Courriers envoyés" multiple valeurs={s.courriers} options={courriers} nom="courrier"
            onChange={(v) => setS((x) => ({ ...x, courriers: v }))} placeholder="Choisir un courrier ou en créer un" />
          <Secondaire className="mt-1">Un courrier = un envoi groupé. Le même tag sert à tous les destinataires, d’où le compte à droite.</Secondaire>
        </div>
        {pro && pro.personnesRecues > 0 && (
          <details className="rounded-carte border border-bord px-4 py-3" onToggle={(e) => {
            if ((e.currentTarget as HTMLDetailsElement).open && personnes === null) Clients.personnesAdressees(pro.id).then((r) => setPersonnes(r.personnes)).catch(() => setPersonnes([]));
          }}>
            <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
              <span className="flex-1">Personnes adressées</span><Secondaire className="font-normal">{pro.personnesRecues} · ouvre leurs fiches</Secondaire>
            </summary>
            <ul className="mt-2 flex flex-col gap-1">
              {personnes === null ? <Secondaire>Lecture…</Secondaire> : personnes.map((p) => (
                <li key={p.id} className="flex items-baseline gap-2">
                  <a href={`#clients/${encodeURIComponent(p.id)}`} onClick={onFermer} className="font-semibold text-marque">{p.prenom} {p.nom}</a>
                  <Secondaire>fiche le {DATE.format(Date.parse(p.creeeLe))}</Secondaire>
                </li>
              ))}
            </ul>
          </details>
        )}
        <ZoneTexte id="pro-note" label="Notes" rows={2} value={s.note} onChange={(e) => setS((x) => ({ ...x, note: e.target.value }))} />
        <Repliable titre="Adresse, spécialisation et site" resume={[s.adresse, s.specialisation, s.siteWeb].filter(Boolean).join(' · ') || undefined}>
          <div className="grid gap-3 sm:grid-cols-2">
            {champ('specialisation', 'Spécialisation')}
            {champ('siteWeb', 'Site web')}
            {champ('adresse', 'Adresse')}
            {champ('codePostal', 'Code postal')}
          </div>
        </Repliable>
        {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      </form>
    </Fenetre>
  );
};

export default FenetreProfessionnel;
