/**
 * Professionnels (SPEC §15.4 ; lot 06, §3 — maquettes Professionnels,
 * Professionnel). C'est aussi un fichier de prospection : on y prépare le
 * prochain envoi (« n'a pas reçu Présentation 2025 »).
 *
 * La liste entière est déjà là (quelques centaines de lignes) : filtres et tri
 * se font sur place, sans requête par frappe. Les filtres et le tri vivent
 * dans l'adresse — `#professionnels?categorie=Ostéopathe&tri=adresses` — et le
 * retour arrière les retrouve ; la saisie, non.
 */
import { Bandeau } from '../charte/bandeau';
import React, { useEffect, useMemo, useState } from 'react';
import { Bouton, Carte, Fenetre, FOCUS, Pastille, Secondaire, CLASSES_ENTETE_COLONNE } from '../charte';
import { TagsCourts, sansAccents } from '../charte/tags';
import { Menu } from '../ui';
import * as Clients from '../../services/clientsService';
import type { Professionnel } from '../../types-clients';
import { compter, FenetreProfessionnel } from './FenetreProfessionnel';
import { EtatLecture, messageDe, useLecture } from './commun';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const PAR_PAGE = 50;

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Le mois d'un courrier, lu dans son nom (« Présentation mai 2025 », « Vœux 2026 ») : l'instant du premier du mois, ou null. */
const dateDuCourrier = (nom: string): number | null => {
  const n = sansAccents(nom);
  const an = /(20\d{2})/.exec(n);
  if (!an) return null;
  const mois = MOIS.findIndex((m) => n.includes(sansAccents(m)));
  return Date.UTC(Number(an[1]), mois >= 0 ? mois : 0, 1);
};

/** Le dernier contact : le plus récent entre le dernier courrier et la dernière personne adressée (§3). */
const dernierContact = (p: Professionnel): number | null => {
  const dates = [...p.courriers.map(dateDuCourrier), p.derniereAdresseeLe ? Date.parse(p.derniereAdresseeLe) : null].filter((d): d is number => d !== null);
  return dates.length ? Math.max(...dates) : null;
};
const MOIS_COURT = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: 'numeric' });

type Tri = 'nom' | 'ville' | 'relation' | 'adresses' | 'contact';
type Filtres = { categorie?: string[]; ville?: string; relation?: 'connue' | 'a_rencontrer'; recu?: string; pasRecu?: string; aAdresse?: boolean; tri?: Tri; sens?: 'asc' | 'desc' };

const lireFiltres = (): Filtres => {
  const p = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
  const f: Filtres = {};
  const categories = p.getAll('categorie');
  if (categories.length) f.categorie = categories;
  for (const cle of ['ville', 'relation', 'recu', 'pasRecu', 'tri', 'sens'] as const) { const v = p.get(cle); if (v) (f as Record<string, string>)[cle] = v; }
  if (p.get('aAdresse') === '1') f.aAdresse = true;
  return f;
};
const ecrireFiltres = (f: Filtres) => {
  const p = new URLSearchParams();
  for (const c of f.categorie ?? []) p.append('categorie', c);
  for (const cle of ['ville', 'relation', 'recu', 'pasRecu', 'tri', 'sens'] as const) if (f[cle]) p.set(cle, String(f[cle]));
  if (f.aAdresse) p.set('aAdresse', '1');
  const adresse = `#professionnels${p.toString() ? `?${p}` : ''}`;
  if (window.location.hash !== adresse) window.history.pushState(null, '', adresse);
};

const COLONNES: { id: Tri | null; nom: string; droite?: boolean }[] = [
  { id: 'nom', nom: 'Nom' }, { id: null, nom: 'Catégories' }, { id: 'ville', nom: 'Ville' }, { id: 'relation', nom: 'Relation' },
  { id: 'adresses', nom: 'Adressés', droite: true }, { id: null, nom: 'Courriers' }, { id: 'contact', nom: 'Contact' },
];

export const ProfessionnelsView: React.FC = () => {
  const lecture = useLecture(() => Clients.listeProfessionnels(), []);
  const [texte, setTexte] = useState('');
  const [filtres, setFiltres] = useState<Filtres>(lireFiltres);
  const [menu, setMenu] = useState<string | null>(null);
  const [vus, setVus] = useState(PAR_PAGE);
  const [fenetre, setFenetre] = useState<{ pro?: Professionnel } | null>(null);
  const [aSupprimer, setASupprimer] = useState<Professionnel | null>(null);
  const [refus, setRefus] = useState<string | null>(null);

  useEffect(() => {
    const suivre = () => setFiltres(lireFiltres());
    window.addEventListener('popstate', suivre);
    return () => window.removeEventListener('popstate', suivre);
  }, []);

  const tous = lecture.phase === 'prete' ? lecture.donnees.professionnels : [];
  const categories = useMemo(() => compter(tous, 'categories'), [tous]);
  const courriers = useMemo(() => compter(tous, 'courriers'), [tous]);
  const villes = useMemo(() => {
    const n = new Map<string, number>();
    for (const p of tous) if (p.ville) n.set(p.ville, (n.get(p.ville) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 15);
  }, [tous]);

  const tri = filtres.tri ?? 'adresses';
  const sens = filtres.sens ?? (tri === 'adresses' || tri === 'contact' ? 'desc' : 'asc');
  const visibles = useMemo(() => {
    const t = sansAccents(texte);
    const chiffres = texte.replace(/\D/g, '');
    const liste = tous.filter((p) =>
      (!t || sansAccents([p.nom, p.ville].filter(Boolean).join(' ')).includes(t) || (chiffres.length >= 4 && (p.telephone ?? '').replace(/\D/g, '').includes(chiffres)))
      && (!filtres.categorie?.length || filtres.categorie.every((c) => p.categories.includes(c)))
      && (!filtres.ville || p.ville === filtres.ville)
      && (!filtres.relation || (filtres.relation === 'connue') === p.connu)
      && (!filtres.recu || p.courriers.includes(filtres.recu))
      && (!filtres.pasRecu || !p.courriers.includes(filtres.pasRecu))
      && (!filtres.aAdresse || p.personnesRecues > 0));
    const cle = (p: Professionnel): string | number => tri === 'nom' ? sansAccents(p.nom) : tri === 'ville' ? sansAccents(p.ville ?? '~')
      : tri === 'relation' ? (p.connu ? 0 : 1) : tri === 'adresses' ? p.personnesRecues : dernierContact(p) ?? 0;
    return liste.sort((a, b) => {
      const x = cle(a); const y = cle(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'fr');
      return (sens === 'asc' ? c : -c) || sansAccents(a.nom).localeCompare(sansAccents(b.nom), 'fr');
    });
  }, [tous, texte, filtres, tri, sens]);

  if (lecture.phase !== 'prete') return <div className="mx-auto max-w-[1150px] px-4 py-5 md:px-8"><EtatLecture lecture={lecture} /></div>;

  const poser = (f: Partial<Filtres>) => {
    const suivant: Filtres = { ...filtres, ...f };
    for (const k of Object.keys(suivant) as (keyof Filtres)[]) if (suivant[k] === undefined || (Array.isArray(suivant[k]) && !(suivant[k] as string[]).length)) delete suivant[k];
    setFiltres(suivant);
    setVus(PAR_PAGE);
    ecrireFiltres(suivant);
  };
  const trier = (col: Tri) => poser(tri === col ? { tri: col, sens: sens === 'asc' ? 'desc' : 'asc' } : { tri: col, sens: col === 'adresses' || col === 'contact' ? 'desc' : 'asc' });
  const actifs = Boolean(texte || filtres.categorie?.length || filtres.ville || filtres.relation || filtres.recu || filtres.pasRecu || filtres.aAdresse);
  const basculer = (m: string) => setMenu(menu === m ? null : m);
  const filtreActif = (libelle: string, retirer: () => void) => (
    <Bouton taille="petit" aria-pressed onClick={retirer} aria-label={`${libelle}, retirer ce filtre`}>{libelle} <span aria-hidden="true">×</span></Bouton>
  );

  return (
    <div className="mx-auto flex max-w-[1150px] flex-col gap-4 px-4 py-5 font-charte text-courant text-texte md:px-8 md:py-6">
      <Bandeau titre={<>Professionnels <span className="text-courant font-normal text-second">{tous.length}</span></>}
        actions={<Bouton onClick={() => setFenetre({})}>Nouveau professionnel</Bouton>} />

      <div className="flex flex-wrap items-center gap-2">
        <input {...SANS_SUGGESTION} type="search" value={texte} onChange={(e) => { setTexte(e.target.value); setVus(PAR_PAGE); }} aria-label="Filtrer les professionnels" placeholder="Nom, ville, téléphone"
          className={cx('h-11 w-full rounded-controle border border-champ-bord bg-champ-fond px-3 font-charte text-champ-tel text-texte placeholder:text-second hover:border-champ focus:border-marque focus:bg-surface sm:w-56 md:h-10 md:text-courant', FOCUS)} />
        {(filtres.categorie ?? []).map((c) => <React.Fragment key={c}>{filtreActif(`Catégorie : ${c}`, () => poser({ categorie: (filtres.categorie ?? []).filter((x) => x !== c) }))}</React.Fragment>)}
        <Menu ouvert={menu === 'categorie'} onFermer={() => setMenu(null)} largeur={280} alignement="gauche"
          entrees={categories.slice(0, 20).map((c) => ({ id: c.valeur, libelle: c.valeur, aDroite: String(c.n), courante: filtres.categorie?.includes(c.valeur),
            onChoisir: () => poser({ categorie: filtres.categorie?.includes(c.valeur) ? filtres.categorie.filter((x) => x !== c.valeur) : [...(filtres.categorie ?? []), c.valeur] }) }))}>
          <Bouton taille="petit" intention="borde" aria-haspopup="menu" aria-expanded={menu === 'categorie'} onClick={() => basculer('categorie')}>Catégorie ▾</Bouton>
        </Menu>
        {filtres.ville ? filtreActif(`Ville : ${filtres.ville}`, () => poser({ ville: undefined })) : (
          <Menu ouvert={menu === 'ville'} onFermer={() => setMenu(null)} largeur={260} alignement="gauche"
            entrees={villes.map(([v, n]) => ({ id: v, libelle: v, aDroite: String(n), onChoisir: () => { poser({ ville: v }); setMenu(null); } }))}>
            <Bouton taille="petit" intention="borde" aria-haspopup="menu" aria-expanded={menu === 'ville'} onClick={() => basculer('ville')}>Ville ▾</Bouton>
          </Menu>
        )}
        {filtres.relation ? filtreActif(filtres.relation === 'connue' ? 'Connue' : 'À rencontrer', () => poser({ relation: undefined })) : (
          <Menu ouvert={menu === 'relation'} onFermer={() => setMenu(null)} largeur={260} alignement="gauche"
            entrees={[{ id: 'connue', libelle: 'Connue' }, { id: 'a_rencontrer', libelle: 'À rencontrer' }].map((o) => ({ ...o, onChoisir: () => { poser({ relation: o.id as Filtres['relation'] }); setMenu(null); } }))}>
            <Bouton taille="petit" intention="borde" aria-haspopup="menu" aria-expanded={menu === 'relation'} onClick={() => basculer('relation')}>Relation ▾</Bouton>
          </Menu>
        )}
        {filtres.recu && filtreActif(`A reçu ${filtres.recu}`, () => poser({ recu: undefined }))}
        {filtres.pasRecu && filtreActif(`N’a pas reçu ${filtres.pasRecu}`, () => poser({ pasRecu: undefined }))}
        {!filtres.recu && !filtres.pasRecu && (
          <Menu ouvert={menu === 'courrier'} onFermer={() => setMenu(null)} largeur={320} alignement="gauche" titre="Pour préparer le prochain envoi"
            entrees={courriers.slice(0, 10).flatMap((c) => [
              { id: `r-${c.valeur}`, libelle: `A reçu « ${c.valeur} »`, aDroite: String(c.n), onChoisir: () => { poser({ recu: c.valeur }); setMenu(null); } },
              { id: `n-${c.valeur}`, libelle: `N’a pas reçu « ${c.valeur} »`, onChoisir: () => { poser({ pasRecu: c.valeur }); setMenu(null); } },
            ])}>
            <Bouton taille="petit" intention="borde" aria-haspopup="menu" aria-expanded={menu === 'courrier'} onClick={() => basculer('courrier')}>Courriers ▾</Bouton>
          </Menu>
        )}
        <Bouton taille="petit" intention={filtres.aAdresse ? 'plein' : 'borde'} aria-pressed={!!filtres.aAdresse} onClick={() => poser({ aAdresse: filtres.aAdresse ? undefined : true })}>
          A adressé quelqu’un
        </Bouton>
        {actifs && <Bouton taille="petit" intention="souligne" onClick={() => { setTexte(''); poser({ categorie: undefined, ville: undefined, relation: undefined, recu: undefined, pasRecu: undefined, aAdresse: undefined }); }}>Tout effacer</Bouton>}
        <span className="flex-1" />
        <Secondaire><span className="font-semibold text-texte">{visibles.length}</span> sur {tous.length}</Secondaire>
      </div>

      {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      {visibles.length === 0 ? <Carte className="px-4 py-4"><p>{actifs ? 'Aucun professionnel ne répond à ces filtres.' : 'Aucun professionnel pour l’instant.'}</p></Carte> : (
        <Carte className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-left">
            <thead>
              <tr>
                {COLONNES.map((c) => {
                  const choisie = c.id === tri;
                  const titre = cx(`h-10 w-full px-4 ${CLASSES_ENTETE_COLONNE}`, c.droite ? 'text-right' : 'text-left', choisie ? 'text-texte' : 'text-second');
                  return (
                    <th key={c.nom} scope="col" aria-sort={c.id ? (choisie ? (sens === 'asc' ? 'ascending' : 'descending') : 'none') : undefined} className="p-0">
                      {c.id ? (
                        <button type="button" onClick={() => trier(c.id as Tri)} className={cx(titre, FOCUS)}>{c.nom} <span aria-hidden="true">{choisie ? (sens === 'asc' ? '↑' : '↓') : ''}</span></button>
                      ) : <span className={cx(titre, 'flex items-center')}>{c.nom}</span>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibles.slice(0, vus).map((p) => {
                const contact = dernierContact(p);
                return (
                  <tr key={p.id} className="cursor-pointer border-t border-bord hover:bg-survole" onClick={() => setFenetre({ pro: p })}>
                    <td className="px-4 py-2.5">
                      <button type="button" className={cx('rounded-controle text-left font-semibold text-texte hover:text-marque', FOCUS)}
                        onClick={(e) => { e.stopPropagation(); setFenetre({ pro: p }); }}>{p.nom}</button>
                    </td>
                    <td className="px-4 py-2.5"><TagsCourts valeurs={p.categories} /></td>
                    <td className="px-4 py-2.5 text-second">{p.ville ?? '—'}</td>
                    <td className="px-4 py-2.5">{p.connu ? <Pastille ton="succes">Connue</Pastille> : <Pastille signe="">À rencontrer</Pastille>}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{p.personnesRecues}</td>
                    <td className="px-4 py-2.5"><TagsCourts valeurs={p.courriers} /></td>
                    <td className="px-4 py-2.5 text-second">{contact ? MOIS_COURT.format(contact) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visibles.length > vus && (
            <div className="flex items-center gap-3 border-t border-bord px-4 py-2.5">
              <Secondaire className="flex-1">1 – {vus} sur {visibles.length}</Secondaire>
              <Bouton taille="petit" intention="borde" onClick={() => setVus(vus + PAR_PAGE)}>Afficher les {Math.min(PAR_PAGE, visibles.length - vus)} suivants</Bouton>
            </div>
          )}
        </Carte>
      )}
      <Secondaire>« Contact » : le plus récent entre le dernier courrier et la dernière personne adressée.</Secondaire>

      {fenetre && (
        <FenetreProfessionnel pro={fenetre.pro} tous={tous} onFermer={() => setFenetre(null)}
          onEnregistre={() => { setFenetre(null); void lecture.recharger(); }}
          onSupprimer={fenetre.pro ? () => { setASupprimer(fenetre.pro ?? null); setFenetre(null); } : undefined} />
      )}
      <Fenetre ouverte={!!aSupprimer} titre="Supprimer ce professionnel ?" onFermer={() => setASupprimer(null)}
        actions={<>
          <Bouton intention="souligne" onClick={() => setASupprimer(null)}>Garder</Bouton>
          <Bouton onClick={() => { const p = aSupprimer; setASupprimer(null); if (p) void Clients.supprimerProfessionnel(p.id).then(() => lecture.recharger()).catch((e) => setRefus(messageDe(e))); }}>Supprimer</Bouton>
        </>}>
        <p>Il disparaît de la liste. Les fiches qui le désignaient gardent leur lien jusqu’à ce que vous le changiez.</p>
      </Fenetre>
    </div>
  );
};

export default ProfessionnelsView;
