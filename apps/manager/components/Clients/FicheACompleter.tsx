/**
 * Ce qui manque à une fiche, et la fenêtre qui le demande (25/12/2026).
 *
 * L'entretien gratuit est le moment où Florent complète : la fenêtre ne montre que les champs
 * vides, sans l'emmener ailleurs — il reste sur la séance, ou sur la fiche. Chaque réponse
 * s'enregistre dès qu'on passe à la suivante ; il n'y a rien à valider à la fin.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bouton, Champ, Fenetre, Secondaire, TitreCarte } from '../charte';
import * as Clients from '../../services/clientsService';
import type { Confiance, Fiche } from '../../types-clients';
import { deQui } from './blocs';
import { ChampCivilite, ChampNaissance, ChampTexte, depuisFiche, versRoute, type SaisieFiche } from './champsFiche';
import { messageDe, useGardeSaisie } from './commun';

export type Manque = 'telephone' | 'email' | 'civilite' | 'naissance' | 'adresse' | 'profession' | 'confiance';
const LIBELLES: Record<Manque, string> = {
  telephone: 'téléphone', email: 'e-mail', civilite: 'civilité', naissance: 'naissance',
  adresse: 'adresse', profession: 'profession', confiance: 'personne de confiance',
};

/** Les champs vides, dans l'ordre où l'on les demande. */
export const manqueDe = (f: Fiche, confiance: Confiance | null): Manque[] => [
  !f.telephone && 'telephone' as const, !f.email && 'email' as const, !f.civilite && 'civilite' as const,
  f.age === null && 'naissance' as const, !(f.adresse && f.codePostal && f.ville) && 'adresse' as const,
  !f.profession && 'profession' as const,
  !(confiance && (confiance.prenom || confiance.nom || confiance.telephone)) && 'confiance' as const,
].filter((m): m is Manque => !!m);

/** « Naissance, adresse, profession ». */
export const manqueEnClair = (m: Manque[]) => {
  const t = m.map((x) => LIBELLES[x]).join(', ');
  return t ? t[0].toUpperCase() + t.slice(1) : '';
};

/** La fiche et la personne de confiance (sa route à elle, §15.2, règle 4), pour l'écran d'un entretien. `null` : rien à lire. */
export const useFicheACompleter = (clientId: string | null) => {
  const [lu, setLu] = useState<{ fiche: Fiche; confiance: Confiance | null } | null>(null);
  const relire = useCallback(async () => {
    if (!clientId) { setLu(null); return; }
    try {
      const [fiche, { confiance }] = await Promise.all([Clients.lireFiche(clientId), Clients.lireConfiance(clientId)]);
      setLu({ fiche, confiance });
    } catch { setLu(null); }
  }, [clientId]);
  useEffect(() => { void relire(); }, [relire]);
  return { lu, relire };
};

type SaisieConfiance = { prenom: string; nom: string; telephone: string };
type Tout = { fiche: SaisieFiche; confiance: SaisieConfiance };

export const FenetreCompleter: React.FC<{ fiche: Fiche; confiance: Confiance | null; onFermer: () => void }> = ({ fiche, confiance, onFermer }) => {
  // Figée à l'ouverture : un champ rempli ne disparaît pas sous les doigts.
  const [manque] = useState(() => manqueDe(fiche, confiance));
  const depart: Tout = { fiche: depuisFiche(fiche), confiance: { prenom: confiance?.prenom ?? '', nom: confiance?.nom ?? '', telephone: confiance?.telephone ?? '' } };
  const [saisie, setSaisie] = useState<Tout>(depart);
  const [etat, setEtat] = useState<'repos' | 'enregistrement' | 'enregistre' | 'echec'>('repos');
  const [refus, setRefus] = useState<string | null>(null);
  const courant = useRef({ saisie: depart, enregistre: depart, enVol: null as Promise<boolean> | null });
  const a = (m: Manque) => manque.includes(m);

  const poser = (t: Tout) => { courant.current.saisie = t; setSaisie(t); };
  const changer = (champ: keyof SaisieFiche, valeur: string) => poser({ ...courant.current.saisie, fiche: { ...courant.current.saisie.fiche, [champ]: valeur } });
  const changerConfiance = (champ: keyof SaisieConfiance, valeur: string) => poser({ ...courant.current.saisie, confiance: { ...courant.current.saisie.confiance, [champ]: valeur } });

  /** Envoie ce qui a changé, et cela seulement. Un envoi à la fois : le suivant repart de ce que le premier a laissé. */
  const enregistrer = useCallback(async (): Promise<boolean> => {
    const c = courant.current;
    if (c.enVol) { await c.enVol; return enregistrer(); }
    const { saisie: s, enregistre: e } = c;
    const champs = (Object.keys(s.fiche) as (keyof SaisieFiche)[]).filter((k) => s.fiche[k] !== e.fiche[k]);
    const confianceChange = JSON.stringify(s.confiance) !== JSON.stringify(e.confiance);
    if (champs.length === 0 && !confianceChange) return true;
    const envoi = (async () => {
      setEtat('enregistrement'); setRefus(null);
      try {
        if (champs.length > 0) {
          await Clients.modifierFiche(fiche.id, versRoute(Object.fromEntries(champs.map((k) => [k, s.fiche[k]])) as Partial<SaisieFiche>) as never);
          c.enregistre = { ...c.enregistre, fiche: s.fiche };
        }
        if (confianceChange) {
          await Clients.ecrireConfiance(fiche.id, {
            civilite: confiance?.civilite ?? null, email: confiance?.email ?? null,
            prenom: s.confiance.prenom.trim() || null, nom: s.confiance.nom.trim() || null, telephone: s.confiance.telephone.trim() || null,
          });
          c.enregistre = { ...c.enregistre, confiance: s.confiance };
        }
        setEtat('enregistre');
        return true;
      } catch (err) {
        setEtat('echec'); setRefus(messageDe(err));
        return false;
      }
    })();
    c.enVol = envoi;
    const ok = await envoi;
    c.enVol = null;
    return ok;
  }, [fiche.id, confiance]);

  // Le téléphone se verrouille, l'application passe derrière : ce qui est tapé part.
  useEffect(() => {
    const cache = () => { if (document.visibilityState === 'hidden') void enregistrer(); };
    document.addEventListener('visibilitychange', cache);
    return () => document.removeEventListener('visibilitychange', cache);
  }, [enregistrer]);
  useGardeSaisie(etat === 'echec');

  // Fermer enregistre d'abord ; un refus garde la fenêtre ouverte, avec ce qui est à corriger.
  const fermer = async () => { if (await enregistrer()) onFermer(); };
  const p = { saisie: saisie.fiche, changer, prefixe: 'completer' };

  return (
    <Fenetre ouverte titre={`Compléter la fiche${deQui(fiche.prenom)}`} onFermer={() => void fermer()}
      actions={<>
        <span role="status" aria-live="polite" className="mr-auto self-center text-secondaire text-second">
          {etat === 'enregistrement' ? 'Enregistrement…' : etat === 'enregistre' ? '✓ Enregistré' : ''}
        </span>
        <Bouton onClick={() => void fermer()}>Terminé</Bouton>
      </>}>
      <div className="flex flex-col gap-3" onBlur={() => void enregistrer()}>
        <Secondaire>Seulement ce qui manque. Chaque réponse s’enregistre quand vous passez à la suivante.</Secondaire>
        {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
        <div className="grid items-start gap-3 sm:grid-cols-2">
          {a('telephone') && <ChampTexte {...p} champ="telephone" label="Téléphone" type="tel" />}
          {a('email') && <ChampTexte {...p} champ="email" label="E-mail" type="email" />}
          {a('civilite') && <ChampCivilite {...p} />}
          {a('naissance') && <ChampNaissance {...p} />}
          {a('profession') && <ChampTexte {...p} champ="profession" label="Profession" />}
        </div>
        {a('adresse') && (
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
            <ChampTexte {...p} champ="adresse" label="Adresse" className="col-span-2" />
            <ChampTexte {...p} champ="codePostal" label="Code postal" />
            <ChampTexte {...p} champ="ville" label="Ville" />
          </div>
        )}
        {a('confiance') && (
          <div className="flex flex-col gap-3 border-t border-bord pt-3">
            <TitreCarte as="h3">Personne de confiance</TitreCarte>
            <div className="grid grid-cols-2 gap-3">
              <Champ id="completer-confiance-prenom" label="Prénom" value={saisie.confiance.prenom} onChange={(e) => changerConfiance('prenom', e.target.value)} />
              <Champ id="completer-confiance-nom" label="Nom" value={saisie.confiance.nom} onChange={(e) => changerConfiance('nom', e.target.value)} />
              <Champ id="completer-confiance-telephone" label="Téléphone" type="tel" className="col-span-2" value={saisie.confiance.telephone} onChange={(e) => changerConfiance('telephone', e.target.value)} />
            </div>
          </div>
        )}
      </div>
    </Fenetre>
  );
};
