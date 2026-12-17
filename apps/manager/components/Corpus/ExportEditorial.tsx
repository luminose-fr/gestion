/**
 * L'export éditorial (ex-Réglages › Export éditorial, dans Corpus › État depuis le 17/12/2026) :
 * un fichier JSON des contenus, des séries, du corpus. Il ne réglait rien : c'était une sauvegarde
 * de la rédaction, rangée parmi les réglages faute d'autre place.
 */
import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { Bouton } from '../ui';
import { EnCours } from '../Feedback';
import * as Api from '../../services/apiService';

export const ExportEditorial: React.FC = () => {
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  // Le navigateur ne sait pas poser d'en-tête sur un clic de lien : on récupère la sauvegarde,
  // puis on la fait descendre depuis un blob.
  const exporter = async () => {
    if (enCours) return;
    setEnCours(true);
    setErreur(null);
    try {
      const { blob, filename } = await Api.fetchExport();
      const url = URL.createObjectURL(blob);
      const lien = document.createElement('a');
      lien.href = url;
      lien.download = filename;
      lien.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErreur(e instanceof Error && e.message ? e.message : 'La sauvegarde n’a pas pu être téléchargée.');
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm leading-relaxed text-second">
        Un fichier JSON de toutes vos données — contenus, séries, modèles, conversations et productions IA,
        captures de l’Inbox et mesures, suppressions comprises. Le filet de Cloudflare ne remonte qu’à sept
        jours ; celui-ci ne s’efface pas.
      </p>
      {erreur && <p className="text-xs font-semibold text-erreur">{erreur}</p>}
      <Bouton onClick={exporter} disabled={enCours} taille="petit">
        {enCours ? <EnCours label="Préparation…" /> : <><Download className="w-3.5 h-3.5" /> Télécharger une sauvegarde</>}
      </Bouton>
      <p className="text-micro text-second">
        Les clés des fournisseurs et les fichiers vidéo/image de R2 en sont exclus. Conservez une copie de vos médias.
      </p>
    </div>
  );
};

export default ExportEditorial;
