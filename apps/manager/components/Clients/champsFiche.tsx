/**
 * Les champs d'une fiche, partagés par la nouvelle fiche et les cartes d'une
 * fiche ouverte. La liste est celle que la route accepte (§15.3), et rien
 * d'autre : ni la clé, ni le nom de recherche, ni un identifiant de paiement.
 */
import React, { useEffect, useState } from 'react';
import { Bouton, Champ, Choix, FOCUS, Secondaire, CLASSES_LIBELLE } from '../charte';
import { Compteur } from '../charte/reglage';
import { ChampTags, ChercheEntite, sansAccents, type ValeurComptee } from '../charte/tags';
import * as Clients from '../../services/clientsService';
import type { Fiche, FicheLiee, Professionnel } from '../../types-clients';
import { FenetreProfessionnel } from './FenetreProfessionnel';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';

/** Ce qu'un formulaire de fiche tient en mémoire : des textes, comme les champs. */
export type SaisieFiche = {
  civilite: string; prenom: string; nom: string; email: string; telephone: string; dateNaissance: string;
  profession: string; adresse: string; codePostal: string; ville: string; pays: string;
  origine: string; motCleGoogleAds: string;
  /** « Ne saisir que l'âge » (lot 06, §5.2) : '1' quand seule l'année estimée est connue. */
  naissanceApprox: string; anneeNaissanceEstimee: string;
};

export const SAISIE_VIDE: SaisieFiche = {
  civilite: '', prenom: '', nom: '', email: '', telephone: '', dateNaissance: '', profession: '',
  adresse: '', codePostal: '', ville: '', pays: '', origine: '', motCleGoogleAds: '',
  naissanceApprox: '', anneeNaissanceEstimee: '',
};

/** Une fiche lue, telle que ses champs la tiennent. */
export const depuisFiche = (f: Fiche): SaisieFiche => ({
  civilite: f.civilite ?? '', prenom: f.prenom, nom: f.nom, email: f.email ?? '', telephone: f.telephone ?? '',
  dateNaissance: f.dateNaissance ?? '', profession: f.profession ?? '', adresse: f.adresse ?? '', codePostal: f.codePostal ?? '',
  ville: f.ville ?? '', pays: f.pays ?? '', origine: f.origine ?? '', motCleGoogleAds: f.motCleGoogleAds ?? '',
  naissanceApprox: f.naissanceApprox ? '1' : '', anneeNaissanceEstimee: f.anneeNaissanceEstimee ? String(f.anneeNaissanceEstimee) : '',
});

/** Ce que la route reçoit : un champ vide devient `null`, le prénom reste tel quel. */
export const versRoute = (s: Partial<SaisieFiche>) =>
  Object.fromEntries(Object.entries(s).map(([cle, v]) => [cle,
    cle === 'prenom' ? (v ?? '').trim()
      : cle === 'naissanceApprox' ? v === '1'
        : cle === 'anneeNaissanceEstimee' ? (v ? Number(v) : null)
          : (v ?? '').trim() || null]));

/**
 * L'adresse et le numéro inchangés ne repartent pas : un ancien numéro, repris d'un
 * autre outil et refusé aujourd'hui, n'empêche pas de corriger le reste de la fiche.
 */
export const sansInchanges = <T extends { email?: unknown; telephone?: unknown }>(champs: T, avant: { email?: string | null; telephone?: string | null } | undefined): T => {
  const c = { ...champs };
  if (avant && c.email === (avant.email ?? null)) delete c.email;
  if (avant && c.telephone === (avant.telephone ?? null)) delete c.telephone;
  return c;
};

type Proprietes = {
  saisie: SaisieFiche;
  changer: (champ: keyof SaisieFiche, valeur: string) => void;
  /** Le préfixe des `id`, pour qu'une étiquette désigne son champ même si deux formulaires coexistent. */
  prefixe: string;
};

export const ChampTexte: React.FC<Proprietes & { champ: keyof SaisieFiche; label: string; type?: string; autoFocus?: boolean; autoComplete?: string; list?: string; className?: string }> = ({
  saisie, changer, prefixe, champ, label, type = 'text', autoFocus, autoComplete, list, className,
}) => (
  <Champ
    className={className}
    id={`${prefixe}-${champ}`}
    label={label}
    type={type}
    value={saisie[champ]}
    autoFocus={autoFocus}
    autoComplete={autoComplete}
    list={list}
    onChange={(e) => changer(champ, e.target.value)}
  />
);

/** Prénom, nom, e-mail, téléphone : ce qu'on saisit d'abord, pendant l'entretien. */
export const ChampsEssentiels: React.FC<Proprietes & { focus?: boolean }> = (p) => (
  <div className="grid gap-3 sm:grid-cols-2">
    <ChampTexte {...p} champ="prenom" label="Prénom" autoFocus={p.focus} autoComplete="off" />
    <ChampTexte {...p} champ="nom" label="Nom" autoComplete="off" />
    <ChampTexte {...p} champ="email" label="E-mail" type="email" autoComplete="off" />
    <ChampTexte {...p} champ="telephone" label="Téléphone" type="tel" autoComplete="off" />
  </div>
);

export const ChampCivilite: React.FC<Proprietes> = ({ saisie, changer, prefixe }) => (
  <Choix id={`${prefixe}-civilite`} label="Civilité" value={saisie.civilite} onChange={(e) => changer('civilite', e.target.value)}>
    <option value="">—</option>
    <option value="Mme">Mme</option>
    <option value="M.">M.</option>
  </Choix>
);

/** Civilité, naissance, profession, adresse. */
export const ChampsCoordonnees: React.FC<Proprietes> = (p) => (
  <div className="grid gap-3 sm:grid-cols-2">
    <ChampCivilite {...p} />
    <ChampNaissance {...p} />
    <ChampTexte {...p} champ="profession" label="Profession" />
    <ChampTexte {...p} champ="adresse" label="Adresse" />
    <ChampTexte {...p} champ="codePostal" label="Code postal" />
    <ChampTexte {...p} champ="ville" label="Ville" />
    <ChampTexte {...p} champ="pays" label="Pays (code, ex. FR)" />
  </div>
);

// ─── La naissance et l'âge (lot 06, §5.2) ───────────────────────────────────

/** L'âge, en années révolues, à partir d'une date `AAAA-MM-JJ`. */
export const ageDepuis = (iso: string, maintenant = new Date()): number => {
  const [a, m, j] = iso.split('-').map(Number);
  let ans = maintenant.getFullYear() - a;
  if (maintenant.getMonth() + 1 < m || (maintenant.getMonth() + 1 === m && maintenant.getDate() < j)) ans -= 1;
  return ans;
};

/** `jj/mm/aaaa` → `AAAA-MM-JJ`, ou null si la date n'existe pas (le 31 février). */
const isoDepuisSaisie = (t: string): string | null => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
};
/** Le masque : les « / » s'ajoutent seuls. */
const masquer = (t: string) => {
  const c = t.replace(/\D/g, '').slice(0, 8);
  return [c.slice(0, 2), c.slice(2, 4), c.slice(4)].filter(Boolean).join('/');
};

/**
 * La date de naissance en `jj/mm/aaaa`, l'âge recalculé à chaque frappe à
 * droite du champ. « Ne saisir que l'âge » la remplace par un compteur : la
 * fiche garde l'année estimée, et affiche « environ 34 ans ».
 */
export const ChampNaissance: React.FC<Proprietes> = ({ saisie, changer, prefixe }) => {
  const iso = saisie.dateNaissance;
  const [texte, setTexte] = useState(iso ? iso.split('-').reverse().join('/') : '');
  useEffect(() => { if (iso && isoDepuisSaisie(texte) !== iso) setTexte(iso.split('-').reverse().join('/')); }, [iso]);
  const id = `${prefixe}-dateNaissance`;
  const approx = saisie.naissanceApprox === '1';
  const anneeCourante = new Date().getFullYear();

  if (approx) {
    const age = saisie.anneeNaissanceEstimee ? anneeCourante - Number(saisie.anneeNaissanceEstimee) : 30;
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className={`${CLASSES_LIBELLE}`}>Âge, sans la date</label>
        <div className="flex items-center gap-3">
          <Compteur id={id} libelle="Âge" valeur={age} min={0} max={110} onChange={(a) => changer('anneeNaissanceEstimee', String(anneeCourante - a))} />
          <Secondaire>environ {age} ans</Secondaire>
        </div>
        <Bouton taille="petit" intention="souligne" className="self-start !px-0" onClick={() => { changer('naissanceApprox', ''); changer('anneeNaissanceEstimee', ''); }}>Saisir la date de naissance</Bouton>
      </div>
    );
  }

  const valide = isoDepuisSaisie(texte);
  const age = valide ? ageDepuis(valide) : null;
  const erreur = valide && (age! < 0 ? 'Cette date est dans le futur.' : age! > 110 ? 'Plus de 110 ans : vérifiez l’année.' : null);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={`${CLASSES_LIBELLE}`}>Date de naissance</label>
      <div className={`flex h-11 items-center rounded-controle border bg-champ-fond pr-3 focus-within:border-marque focus-within:bg-surface md:h-10 ${erreur ? 'border-sens-erreur' : 'border-champ-bord hover:border-champ'}`}>
        <input {...SANS_SUGGESTION} id={id} type="text" inputMode="numeric" placeholder="jj/mm/aaaa" value={texte} aria-invalid={erreur ? true : undefined}
          aria-describedby={`${id}-age${erreur ? ` ${id}-erreur` : ''}`}
          onChange={(e) => {
            const t = masquer(e.target.value);
            setTexte(t);
            const d = isoDepuisSaisie(t);
            changer('dateNaissance', d ?? (t ? '' : ''));
          }}
          className={`h-full min-w-0 flex-1 rounded-controle border-0 bg-transparent px-3 font-charte text-champ-tel text-texte outline-none placeholder:text-second md:text-courant ${FOCUS}`} />
        <span id={`${id}-age`} aria-live="polite" className="whitespace-nowrap font-semibold">{age !== null && !erreur ? `${age} ans` : ''}</span>
      </div>
      {erreur && <p id={`${id}-erreur`} className="text-secondaire text-sens-erreur">{erreur}</p>}
      <Bouton taille="petit" intention="souligne" className="self-start !px-0"
        onClick={() => { changer('dateNaissance', ''); changer('naissanceApprox', '1'); changer('anneeNaissanceEstimee', String(anneeCourante - (age && !erreur ? age : 30))); }}>
        Ne saisir que l’âge
      </Bouton>
    </div>
  );
};

// ─── La provenance et les liens (lot 06, §5.2) ──────────────────────────────

export type Choisi = { id: string; libelle: string } | null;

/** « Recommandée par », « Recommandé par » : l'accord suit la civilité ; sans elle, une tournure neutre. */
export const accord = (civilite: string | null | undefined, feminin: string, masculin: string, neutre: string) =>
  civilite === 'Mme' ? feminin : civilite === 'M.' ? masculin : neutre;

/** L'origine Google Ads, sous ses deux écritures : « Google Ads », et « Publicité - Google » des fiches reprises. */
const estGoogleAds = (origine: string) => {
  const o = sansAccents(origine).replace(/[\s-]+/g, ' ');
  return o === 'google ads' || o === 'publicite google';
};

/**
 * Origine (un tag, une seule valeur, choisie parmi celles déjà utilisées ou
 * créée), mot-clé (seulement pour Google Ads), « Adressée par un
 * professionnel » et « Recommandée par » (deux recherches), « A recommandé »
 * en lecture. Les libellés tiennent dans une colonne de 200 px.
 */
export const ChampsProvenanceLiens: React.FC<Proprietes & {
  viaPro: Choisi; setViaPro: (v: Choisi) => void;
  viaClient: Choisi; setViaClient: (v: Choisi) => void;
  /** La fiche ouverte : elle ne se recommande pas elle-même. */
  sauf?: string;
  aRecommande?: FicheLiee[];
  /** Les libellés au-dessus des champs : le bloc de la fiche est trop étroit pour deux colonnes. */
  empile?: boolean;
}> = ({ saisie, changer, prefixe, viaPro, setViaPro, viaClient, setViaClient, sauf, aRecommande, empile }) => {
  const [origines, setOrigines] = useState<ValeurComptee[]>([]);
  const [pros, setPros] = useState<Professionnel[]>([]);
  const [nouveauPro, setNouveauPro] = useState<string | null>(null);
  useEffect(() => {
    Clients.lireValeursFiches().then((v) => setOrigines(v.origines)).catch(() => {});
    Clients.listeProfessionnels().then((r) => setPros(r.professionnels)).catch(() => {});
  }, []);
  const civ = saisie.civilite;
  const ligne = `grid min-w-0 gap-1 ${empile ? '' : 'sm:grid-cols-[200px_1fr] sm:items-start sm:gap-3'}`;
  const libelle = `${CLASSES_LIBELLE} ${empile ? '' : 'sm:pt-2.5 sm:text-courant sm:font-normal'}`;

  const chercherPro = async (q: string) => {
    const t = sansAccents(q);
    const trouves = pros.filter((p) => sansAccents([p.nom, p.ville, ...p.categories].filter(Boolean).join(' ')).includes(t))
      .sort((a, b) => b.personnesRecues - a.personnesRecues);
    return {
      total: pros.length,
      resultats: trouves.map((p) => ({
        id: p.id, titre: p.nom, detail: [p.categories[0], p.ville].filter(Boolean).join(' · ') || undefined,
        aDroite: p.personnesRecues ? `${p.personnesRecues} adressée${p.personnesRecues > 1 ? 's' : ''}` : undefined,
      })),
    };
  };
  const chercherFiche = async (q: string) => {
    const r = await Clients.lireToutes({ q });
    const fiches = r.fiches.filter((f) => f.id !== sauf);
    return { total: r.total, resultats: fiches.map((f) => ({ id: f.id, titre: `${f.prenom} ${f.nom}`, detail: f.ville ?? undefined })) };
  };

  return (
    <div className="flex flex-col gap-3">
      <div className={ligne}>
        <label htmlFor={`${prefixe}-origine`} className={libelle}>Origine</label>
        <ChampTags id={`${prefixe}-origine`} libelle="Origine" valeurs={saisie.origine ? [saisie.origine] : []} options={origines} nom="origine"
          onChange={(v) => changer('origine', v[0] ?? '')} placeholder="Chercher ou créer une origine" />
      </div>
      {estGoogleAds(saisie.origine) && (
        <div className={ligne}>
          <label htmlFor={`${prefixe}-motCleGoogleAds`} className={libelle}>Mot-clé</label>
          <Champ id={`${prefixe}-motCleGoogleAds`} label="Mot-clé" masquerLabel value={saisie.motCleGoogleAds}
            onChange={(e) => changer('motCleGoogleAds', e.target.value)} aide="Ce champ n’existe que pour l’origine Google Ads." />
        </div>
      )}
      <div className={ligne}>
        <label htmlFor={`${prefixe}-via-pro`} className={libelle}>{accord(civ, 'Adressée', 'Adressé', 'Adressé·e')} par un professionnel</label>
        <ChercheEntite id={`${prefixe}-via-pro`} libelle="Adressée par un professionnel" valeur={viaPro} onChange={setViaPro}
          placeholder={`Chercher parmi les ${pros.length} professionnels`}
          chercher={chercherPro} entete={(n, total) => `${n} sur ${total} · nom, ville ou catégorie`}
          creer={{ libelle: (t) => `Nouveau professionnel « ${t} »`, onCreer: (t) => setNouveauPro(t) }} />
      </div>
      <div className={ligne}>
        <label htmlFor={`${prefixe}-via-client`} className={libelle}>{accord(civ, 'Recommandée par', 'Recommandé par', 'Recommandation de')}</label>
        <ChercheEntite id={`${prefixe}-via-client`} libelle="Chercher une personne parmi les fiches" valeur={viaClient} onChange={setViaClient}
          placeholder="Chercher une personne parmi les fiches" chercher={chercherFiche} entete={(n, total) => `${n} sur ${total} · nom, e-mail ou téléphone`} />
      </div>
      {aRecommande && (
        <div className={ligne}>
          <span className={libelle}>A recommandé</span>
          <Secondaire className={empile ? undefined : 'sm:pt-2.5'}>{aRecommande.length ? aRecommande.map((r) => `${r.prenom} ${r.nom}`).join(', ') : 'personne pour l’instant · se remplit depuis les autres fiches'}</Secondaire>
        </div>
      )}
      {nouveauPro !== null && (
        <FenetreProfessionnel nomInitial={nouveauPro} tous={pros} onFermer={() => setNouveauPro(null)}
          onEnregistre={(id) => {
            setViaPro({ id, libelle: nouveauPro });
            setNouveauPro(null);
            Clients.listeProfessionnels().then((r) => setPros(r.professionnels)).catch(() => {});
          }} />
      )}
    </div>
  );
};
