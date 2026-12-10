/**
 * Réglages › Site et adresses (« code ou console », règle de Florent du
 * 10/12/2026) : ce qui vivait dans le wrangler.toml sans décrire
 * l'installation — les pages du site, la branche des stages, l'IBAN, les
 * numéros Google Ads, les détournements de recette, les plafonds du serveur
 * MCP. Des valeurs lisibles : les clés, elles, vont dans Connexions.
 *
 * Une valeur de la console l'emporte ; vide, l'ancien emplacement sert encore
 * de repli, et la ligne le dit. Aucun hook après un retour anticipé.
 */
import React, { useState } from 'react';
import { Bouton, CLASSES_CHAMP } from '../ui';
import * as Api from '../../services/apiService';
import { Avis, EtatLecture, messageDe, useLecture } from '../Clients/commun';
import { SANS_SUGGESTION } from '../../lib/sansSuggestion';

const TYPE_DE_CHAMP: Record<Api.ReglageTexte['forme'], string> = {
  url: 'url', email: 'email', telephone: 'tel', nombre: 'text', texte: 'text',
};

const Ligne: React.FC<{ r: Api.ReglageTexte; apres: () => Promise<void> }> = ({ r, apres }) => {
  const [saisie, setSaisie] = useState(r.source === 'console' ? r.valeur ?? '' : '');
  const [enCours, setEnCours] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const change = saisie.trim() !== (r.source === 'console' ? r.valeur ?? '' : '');

  const agir = async (geste: () => Promise<unknown>) => {
    setEnCours(true); setRefus(null);
    try { await geste(); await apres(); } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  return (
    <li className="flex flex-col gap-2 p-4">
      <label htmlFor={`reglage-${r.nom}`} className="font-semibold text-sm text-texte">{r.libelle}</label>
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
          placeholder={r.source === 'environnement' ? r.valeur ?? '' : ''}
          onChange={(e) => setSaisie(e.target.value)}
          className={`${CLASSES_CHAMP} min-w-0 flex-1`}
        />
        <span className="flex shrink-0 gap-2">
          {r.source === 'console' && (
            <Bouton type="button" intention="discrete" disabled={enCours} onClick={() => void agir(() => Api.effacerReglageTexte(r.nom))}>
              Effacer
            </Bouton>
          )}
          <Bouton type="submit" intention="principale" disabled={enCours || !change || !saisie.trim()}>
            Enregistrer
          </Bouton>
        </span>
      </form>
      {r.source === 'environnement' && (
        <p className="text-micro text-second">Repris pour l’instant de l’ancien emplacement (wrangler.toml). Enregistrez-le ici pour qu’il vive dans la console.</p>
      )}
      {refus && <Avis ton="erreur">{refus}</Avis>}
    </li>
  );
};

export const AdressesReglages: React.FC = () => {
  const lecture = useLecture(() => Api.lireReglagesTexte(), []);
  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} titre="Lecture des réglages" />;
  const groupes = Array.from(new Set(lecture.donnees.reglages.map((r) => r.groupe)));
  return (
    <div className="space-y-6 animate-fade-in">
      {groupes.map((g) => (
        <section key={g} className="space-y-2">
          <h3 className="text-sm font-semibold text-texte">{g}</h3>
          <ul className="rounded-xl border border-bord bg-surface divide-y divide-bord">
            {lecture.donnees.reglages.filter((r) => r.groupe === g).map((r) => (
              <Ligne key={`${r.nom}:${r.updatedAt ?? r.source ?? ''}`} r={r} apres={lecture.recharger} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
