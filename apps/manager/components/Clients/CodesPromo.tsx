/**
 * Les codes promo des stages (Florent, 02/12/2026 ; SPEC §14.6.6) — l'onglet
 * « Codes promo » de Stages. Les séances n'en ont pas.
 *
 * Un code : une réduction en pourcentage OU en euros, pour un stage ou pour
 * tous, avec une date de fin et un nombre d'utilisations facultatifs. Il ne
 * s'efface pas, il se désactive : une inscription garde le code qu'elle a
 * utilisé. Le montant se calcule dans gestion, jamais dans la page du site.
 */
import React, { useState } from 'react';
import { Bouton, Carte, Champ, Choix, Fenetre, Pastille, Secondaire } from '../charte';
import * as Clients from '../../services/clientsService';
import type { CodePromo, Evenement } from '../../types-clients';
import { montant as montantEnClair } from '../../lib/format';
import { aujourdhui, centimesDepuis, dateCourte, EtatLecture, isoDepuis, jourDe, messageDe, useLecture } from './commun';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** « −15 % », « −40,00 € ». */
export const reductionEnClair = (k: Pick<CodePromo, 'reductionPourcent' | 'reductionCentimes'>) =>
  k.reductionPourcent !== null ? `−${k.reductionPourcent} %` : `−${montantEnClair(k.reductionCentimes ?? 0)}`;

type Saisie = { code: string; sorte: 'pourcent' | 'euros'; valeur: string; evenementId: string; fin: string; max: string };

const VIDE: Saisie = { code: '', sorte: 'pourcent', valeur: '', evenementId: '', fin: '', max: '' };

const depuis = (k: CodePromo): Saisie => ({
  code: k.code,
  sorte: k.reductionPourcent !== null ? 'pourcent' : 'euros',
  valeur: k.reductionPourcent !== null ? String(k.reductionPourcent) : String((k.reductionCentimes ?? 0) / 100).replace('.', ','),
  evenementId: k.evenement?.id ?? '',
  fin: k.finLe ? jourDe(k.finLe) : '',
  max: k.utilisationsMax === null ? '' : String(k.utilisationsMax),
});

/** La saisie → ce que la route reçoit, ou ce qui ne va pas. La date de fin vaut jusqu'à 23 h 59, à Paris. */
const versRoute = (s: Saisie) => {
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(s.code.trim())) return 'Le code : de 2 à 40 lettres, chiffres, tirets ou soulignés, sans espace.';
  let reductionPourcent: number | null = null;
  let reductionCentimes: number | null = null;
  if (s.sorte === 'pourcent') {
    const p = Number(s.valeur.trim().replace(',', '.'));
    if (!Number.isInteger(p) || p < 1 || p > 99) return 'Le pourcentage : un nombre entier de 1 à 99. Pas de code à 100 %.';
    reductionPourcent = p;
  } else {
    const c = centimesDepuis(s.valeur);
    if (c === null || c < 1) return 'La réduction en euros ne se lit pas : un montant, par exemple 40 ou 40,50.';
    reductionCentimes = c;
  }
  const max = s.max.trim() ? Number(s.max.trim()) : null;
  if (max !== null && (!Number.isInteger(max) || max < 1)) return 'Le nombre d’utilisations : un nombre entier, au moins 1, ou rien.';
  return {
    code: s.code.trim().toUpperCase(), reductionPourcent, reductionCentimes,
    evenementId: s.evenementId || null, finLe: s.fin ? isoDepuis(s.fin, '23:59') : null, utilisationsMax: max,
  };
};

const FormulaireCode: React.FC<{ saisie: Saisie; poser: (s: Saisie) => void; stages: Evenement[] }> = ({ saisie: s, poser, stages }) => (
  <div className="flex flex-col gap-3">
    <Champ id="code-promo-code" label="Code" value={s.code} autoFocus maxLength={40} autoCapitalize="characters"
      aide="Ce que la personne tape à l’inscription. Majuscules ou minuscules, peu importe."
      onChange={(e) => poser({ ...s, code: e.target.value.toUpperCase() })} />
    <div className="grid grid-cols-2 gap-3">
      <Choix id="code-promo-sorte" label="Réduction" value={s.sorte} onChange={(e) => poser({ ...s, sorte: e.target.value as Saisie['sorte'] })}>
        <option value="pourcent">En pourcentage</option>
        <option value="euros">En euros</option>
      </Choix>
      <Champ id="code-promo-valeur" label={s.sorte === 'pourcent' ? 'Pourcentage' : 'Montant (€)'} inputMode="decimal" value={s.valeur}
        onChange={(e) => poser({ ...s, valeur: e.target.value })} />
    </div>
    <Choix id="code-promo-stage" label="Stage" value={s.evenementId} onChange={(e) => poser({ ...s, evenementId: e.target.value })}>
      <option value="">Tous les stages</option>
      {stages.map((e) => <option key={e.id} value={e.id}>{e.nom} · {dateCourte(e.debut)}</option>)}
    </Choix>
    <div className="grid grid-cols-2 gap-3">
      <Champ id="code-promo-fin" label="Valable jusqu’au" type="date" value={s.fin} aide="Facultatif : sans date, pas de fin."
        onChange={(e) => poser({ ...s, fin: e.target.value })} />
      <Champ id="code-promo-max" label="Utilisations au plus" inputMode="numeric" value={s.max} aide="Facultatif : vide, sans limite."
        onChange={(e) => poser({ ...s, max: e.target.value })} />
    </div>
  </div>
);

export const CodesPromo: React.FC<{ stages: Evenement[]; nouveau: boolean; onFermerNouveau: () => void }> = ({ stages, nouveau, onFermerNouveau }) => {
  const lecture = useLecture(() => Clients.listeCodesPromo(), []);
  const [edite, setEdite] = useState<CodePromo | null>(null);
  const [saisie, setSaisie] = useState<Saisie>(VIDE);
  const [refus, setRefus] = useState<string | null>(null);
  const [refusListe, setRefusListe] = useState<string | null>(null);
  const ouverte = nouveau || edite !== null;
  // Les stages à venir, et celui d'un code déjà posé sur un stage passé.
  const choix = stages.filter((e) => jourDe(e.debut) >= aujourdhui() || e.id === saisie.evenementId)
    .sort((a, b) => a.debut.localeCompare(b.debut));

  const ouvrir = (k: CodePromo | null) => { setRefus(null); setSaisie(k ? depuis(k) : VIDE); setEdite(k); };
  const fermer = () => { setEdite(null); setRefus(null); setSaisie(VIDE); onFermerNouveau(); };

  const enregistrer = async () => {
    const r = versRoute(saisie);
    if (typeof r === 'string') { setRefus(r); return; }
    try {
      if (edite) await Clients.modifierCodePromo(edite.id, r);
      else await Clients.creerCodePromo(r);
      fermer();
      await lecture.recharger();
    } catch (err) {
      setRefus(messageDe(err));
    }
  };

  const basculer = async (k: CodePromo) => {
    setRefusListe(null);
    try { await Clients.modifierCodePromo(k.id, { actif: !k.actif }); await lecture.recharger(); }
    catch (err) { setRefusListe(messageDe(err)); }
  };

  return (
    <>
      {lecture.phase !== 'prete' ? <EtatLecture lecture={lecture} /> : lecture.donnees.codes.length === 0
        ? <Carte className="px-4 py-4"><p>Aucun code promo. « Nouveau code » en crée un.</p></Carte>
        : (
          <Carte as="section" aria-label="Codes promo" className="overflow-hidden">
            <ul>
              {lecture.donnees.codes.map((k, rang) => (
                <li key={k.id} className={cx('flex flex-wrap items-center gap-4 py-2.5 pl-5 pr-3', rang > 0 && 'border-t border-bord')}>
                  <span className="flex min-w-60 flex-1 flex-col">
                    <span className="font-semibold">{k.code} <span className="font-normal">{reductionEnClair(k)}</span></span>
                    <Secondaire>
                      {k.evenement ? `${k.evenement.nom ?? 'Stage'}${k.evenement.debut ? ` · ${dateCourte(k.evenement.debut)}` : ''}` : 'Tous les stages'}
                      {k.finLe ? ` · jusqu’au ${dateCourte(k.finLe)}` : ''}
                    </Secondaire>
                  </span>
                  <Secondaire className="w-40">
                    {k.utilisations === 0 ? 'Pas encore utilisé' : `Utilisé ${k.utilisations} fois`}{k.utilisationsMax !== null ? ` sur ${k.utilisationsMax}` : ''}
                  </Secondaire>
                  <span className="w-24">{k.actif ? <Pastille ton="succes">Actif</Pastille> : <Pastille signe="">Désactivé</Pastille>}</span>
                  <span className="flex justify-end gap-1">
                    <Bouton taille="petit" intention="borde" onClick={() => ouvrir(k)}>Modifier</Bouton>
                    <Bouton taille="petit" intention="souligne" onClick={() => void basculer(k)}>{k.actif ? 'Désactiver' : 'Réactiver'}</Bouton>
                  </span>
                </li>
              ))}
            </ul>
          </Carte>
        )}
      {refusListe && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refusListe}</p>}
      <Secondaire>Une place gardée compte comme une utilisation ; une place rendue ou annulée ne compte plus. Un code qui ne laisserait rien à payer n’est pas accepté.</Secondaire>

      <Fenetre ouverte={ouverte} titre={edite ? `Modifier ${edite.code}` : 'Nouveau code promo'} onFermer={fermer}
        actions={<>
          <Bouton intention="souligne" onClick={fermer}>Annuler</Bouton>
          <Bouton onClick={() => void enregistrer()}>{edite ? 'Enregistrer' : 'Créer le code'}</Bouton>
        </>}>
        <FormulaireCode saisie={saisie} poser={setSaisie} stages={choix} />
        {refus && <p role="alert" className="mt-3 text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      </Fenetre>
    </>
  );
};
