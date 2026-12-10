/**
 * Réglages › Site et adresses (« code ou console », règle de Florent du
 * 10/12/2026) : ce qui vivait dans le wrangler.toml sans décrire
 * l'installation — les pages du site, la branche des stages, l'IBAN, les
 * numéros Google Ads, les détournements de recette, les plafonds du serveur
 * MCP. Des valeurs lisibles : les clés, elles, vont dans Connexions.
 *
 * La console seule fait foi : un réglage vide est absent, rien ne le remplace.
 * Ceux qui manquent sont signalés en tête et sur leur ligne (« À saisir »).
 * Aucun hook après un retour anticipé.
 */
import React, { useState } from 'react';
import { Bouton, CLASSES_CHAMP, Etiquette } from '../ui';
import * as Api from '../../services/apiService';
import { Avis, EtatLecture, messageDe, useLecture } from '../Clients/commun';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';

const TYPE_DE_CHAMP: Record<Api.ReglageTexte['forme'], string> = {
  url: 'url', email: 'email', telephone: 'tel', nombre: 'text', texte: 'text',
};

const Ligne: React.FC<{ r: Api.ReglageTexte; apres: () => Promise<void> }> = ({ r, apres }) => {
  const [saisie, setSaisie] = useState(r.valeur ?? '');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const change = saisie.trim() !== (r.valeur ?? '');

  const agir = async (geste: () => Promise<unknown>) => {
    setEnCours(true); setRefus(null);
    try { await geste(); await apres(); } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  return (
    <li className="flex flex-col gap-2 p-4">
      <span className="flex flex-wrap items-center gap-2">
        <label htmlFor={`reglage-${r.nom}`} className="font-semibold text-sm text-texte">{r.libelle}</label>
        {r.requis && !r.valeur && <Etiquette forme="pastille" ton="alerte">À saisir</Etiquette>}
      </span>
      <p className="text-micro text-second">{r.aide}</p>
      <form
        className="flex flex-col gap-2 md:flex-row md:items-center"
        onSubmit={(e) => { e.preventDefault(); if (change && saisie.trim()) void agir(() => Api.poserReglageTexte(r.nom, saisie)); }}
      >
        <input {...SANS_SUGGESTION}
          id={`reglage-${r.nom}`}
          type={TYPE_DE_CHAMP[r.forme]}
          inputMode={r.forme === 'nombre' ? 'decimal' : undefined}
          value={saisie}
          onChange={(e) => setSaisie(e.target.value)}
          className={`${CLASSES_CHAMP} min-w-0 flex-1`}
        />
        <span className="flex shrink-0 gap-2">
          {r.valeur && (
            <Bouton type="button" intention="discrete" disabled={enCours} onClick={() => void agir(() => Api.effacerReglageTexte(r.nom))}>
              Effacer
            </Bouton>
          )}
          <Bouton type="submit" intention="principale" disabled={enCours || !change || !saisie.trim()}>
            Enregistrer
          </Bouton>
        </span>
      </form>
      {refus && <Avis ton="erreur">{refus}</Avis>}
    </li>
  );
};

export const AdressesReglages: React.FC = () => {
  const lecture = useLecture(() => Api.lireReglagesTexte(), []);
  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} titre="Lecture des réglages" />;
  const groupes = Array.from(new Set(lecture.donnees.reglages.map((r) => r.groupe)));
  const manquent = lecture.donnees.reglages.filter((r) => r.requis && !r.valeur);
  return (
    <div className="space-y-6 animate-fade-in">
      {manquent.length > 0 && (
        <Avis ton="alerte">
          {manquent.length === 1 ? 'Un réglage est à saisir' : `${manquent.length} réglages sont à saisir`} : {manquent.map((r) => r.libelle).join(', ')}.
          {' '}Tant qu’il manque, ce qui en dépend attend.
        </Avis>
      )}
      {groupes.map((g) => (
        <section key={g} className="space-y-2">
          <h3 className="text-sm font-semibold text-texte">{g}</h3>
          <ul className="rounded-xl border border-bord bg-surface divide-y divide-bord">
            {lecture.donnees.reglages.filter((r) => r.groupe === g).map((r) => (
              <Ligne key={`${r.nom}:${r.updatedAt ?? ''}`} r={r} apres={lecture.recharger} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
