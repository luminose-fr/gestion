/**
 * Déposer l'enregistrement d'une séance, et relire son résumé (SPEC §16).
 *
 * Le fichier se dépose sur la séance — glissé sur le Mac, choisi sur l'iPhone.
 * Le son part par tranches, revient en texte ; le texte assemblé part une fois,
 * revient en résumé, proposé : « Garder », « Retoucher », « Écarter ». Rien ne
 * s'écrit sans ce geste, et ni le son ni la transcription ne sont gardés (choix
 * de Florent du 29/11/2026). Un résumé gardé se lit aussi sur la fiche.
 */
import React, { useEffect, useRef, useState } from 'react';
import { dateLue } from '@luminose/pratique';
import { Bouton, Carte, FOCUS, Pastille, Secondaire, TitreCarte, ZoneTexte } from '../charte';
import { Markdown } from '../ui';
import * as Clients from '../../services/clientsService';
import { dureeDuSon, trancheEnWav, TRANCHE_S, DUREE_MAX_S } from '../../lib/enregistrement';
import { useGardeQuitter } from '../../lib/garde';
import { duree } from '../../lib/format';
import { messageDe } from './commun';
import { ajouterAuxNotes } from '../../lib/notes';

type Phase =
  | { nom: 'repos' }
  | { nom: 'transcription'; tranche: number; tranches: number }
  | { nom: 'resume' }
  | { nom: 'erreur'; message: string };

const UnResume: React.FC<{ r: Clients.ResumeSeance; onChange: () => void; dansLesNotes?: string }> = ({ r, onChange, dansLesNotes }) => {
  const [retouche, setRetouche] = useState<string | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  useGardeQuitter(retouche !== null && retouche !== r.resume);
  const agir = async (geste: () => Promise<unknown>) => {
    setEnCours(true);
    setRefus(null);
    try { await geste(); setRetouche(null); onChange(); } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };
  // Gardé, le résumé d'un entretien entre aussi dans les notes, sous son titre (16/12/2026).
  const garder = (texte: string) => void agir(async () => {
    await Clients.garderResume(r.id, texte);
    if (dansLesNotes && r.etat === 'propose') ajouterAuxNotes({ seanceId: r.seanceId, texte, titre: dansLesNotes });
  });
  if (dansLesNotes && r.etat === 'garde' && retouche === null) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Pastille ton="succes">Gardé</Pastille>
        <Secondaire className="flex-1">Repris dans les notes, sous « {dansLesNotes} ».</Secondaire>
        {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
        <Bouton taille="petit" intention="souligne" className="!text-sens-erreur" disabled={enCours}
          onClick={() => { if (window.confirm('Effacer ce résumé gardé ? Le texte repris dans les notes y reste.')) void agir(() => Clients.ecarterResume(r.id)); }}>
          Effacer
        </Bouton>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        {r.etat === 'propose' ? <Pastille ton="alerte">Proposé</Pastille> : <Pastille ton="succes">Gardé</Pastille>}
        <Secondaire>{r.dureeS ? (r.dureeS < 60 ? 'Moins d’une minute d’enregistrement' : `${duree(Math.round(r.dureeS / 60))} d’enregistrement`) : 'Enregistrement'} · relu par Whisper et un modèle de Cloudflare</Secondaire>
      </div>
      {retouche === null
        ? <div className="rounded-carte border border-bord bg-fond px-4 py-3"><Markdown texte={r.resume} /></div>
        : <ZoneTexte id={`resume-${r.id}`} label="Le résumé" masquerLabel rows={14} value={retouche} onChange={(e) => setRetouche(e.target.value)} autoFocus />}
      {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
      <div className="flex flex-wrap gap-2">
        {retouche !== null ? <>
          <Bouton disabled={enCours || !retouche.trim()} onClick={() => garder(retouche)}>Garder ce texte</Bouton>
          <Bouton intention="souligne" onClick={() => setRetouche(null)} disabled={enCours}>Annuler</Bouton>
        </> : <>
          {r.etat === 'propose' && <Bouton disabled={enCours} onClick={() => garder(r.resume)}>{dansLesNotes ? `Garder dans les notes` : 'Garder'}</Bouton>}
          <Bouton intention="borde" disabled={enCours} onClick={() => setRetouche(r.resume)}>Retoucher</Bouton>
          <Bouton intention="souligne" className="!text-sens-erreur" disabled={enCours}
            onClick={() => { if (window.confirm(r.etat === 'propose' ? 'Écarter ce résumé ? Il est effacé.' : 'Effacer ce résumé gardé ?')) void agir(() => Clients.ecarterResume(r.id)); }}>
            {r.etat === 'propose' ? 'Écarter' : 'Effacer'}
          </Bouton>
        </>}
      </div>
    </div>
  );
};

export const CarteEnregistrement: React.FC<{ seanceId: string; dansLesNotes?: string }> = ({ seanceId, dansLesNotes }) => {
  const [resumes, setResumes] = useState<Clients.ResumeSeance[] | null>(null);
  const [phase, setPhase] = useState<Phase>({ nom: 'repos' });
  const [survol, setSurvol] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const occupe = phase.nom === 'transcription' || phase.nom === 'resume';
  // Quitter l'écran pendant le traitement perdrait le texte, qui ne vit qu'ici.
  useGardeQuitter(occupe);

  const relire = () => Clients.lireResumesSeance(seanceId).then((r) => setResumes(r.resumes)).catch(() => setResumes([]));
  useEffect(() => { void relire(); }, [seanceId]);

  const traiter = async (fichier: File) => {
    try {
      const total = await dureeDuSon(fichier);
      if (total > DUREE_MAX_S) throw new Error(`l’enregistrement dure ${duree(Math.round(total / 60))} : deux heures au plus.`);
      const tranches = Math.max(1, Math.ceil(total / TRANCHE_S));
      const textes: string[] = [];
      for (let i = 0; i < tranches; i++) {
        setPhase({ nom: 'transcription', tranche: i + 1, tranches });
        const audio = await trancheEnWav(fichier, i * TRANCHE_S, Math.min(total, (i + 1) * TRANCHE_S));
        textes.push((await Clients.transcrireTranche(seanceId, audio)).texte);
      }
      const texte = textes.filter(Boolean).join(' ');
      if (texte.trim().length < 20) throw new Error('rien d’audible dans cet enregistrement.');
      setPhase({ nom: 'resume' });
      await Clients.resumerEnregistrement(seanceId, texte, Math.round(total));
      setPhase({ nom: 'repos' });
      await relire();
    } catch (e) {
      setPhase({ nom: 'erreur', message: messageDe(e) });
    }
  };
  const recevoir = (fichiers: FileList | null) => {
    const f = fichiers?.[0];
    if (f && !occupe) void traiter(f);
  };

  const propose = resumes?.find((r) => r.etat === 'propose');
  const gardes = resumes?.filter((r) => r.etat === 'garde') ?? [];

  return (
    // Tout le bloc reçoit le fichier qu'on y glisse ; « Choisir » ouvre la liste des fichiers (25/12/2026).
    <Carte as="section" aria-labelledby={`enregistrement-${seanceId}`} className={`flex flex-col gap-3 px-4 py-3 ${survol ? '!border-marque !bg-doux' : ''}`}
      onDragOver={(e) => { if (occupe) return; e.preventDefault(); setSurvol(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSurvol(false); }}
      onDrop={(e) => { if (occupe) return; e.preventDefault(); setSurvol(false); recevoir(e.dataTransfer.files); }}>
      <div className="flex items-center gap-3">
        <TitreCarte id={`enregistrement-${seanceId}`} className="min-w-0 flex-1">Enregistrement</TitreCarte>
        {!occupe && (
          <label className="-mx-2 -my-3 inline-flex min-h-11 cursor-pointer items-center rounded-controle px-2 font-semibold text-marque outline-offset-2 outline-marque has-[:focus-visible]:outline-2 md:-my-1.5 md:min-h-8 md:hover:bg-survole">
            Choisir
            <input ref={champ} type="file" aria-label="Choisir un enregistrement" accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg" className="sr-only"
              onChange={(e) => { recevoir(e.target.files); e.target.value = ''; }} />
          </label>
        )}
      </div>
      {propose && <UnResume r={propose} onChange={() => void relire()} dansLesNotes={dansLesNotes} />}
      {gardes.map((r) => <UnResume key={r.id} r={r} onChange={() => void relire()} dansLesNotes={dansLesNotes} />)}

      {occupe ? (
        <p role="status" className="rounded-carte border border-bord bg-fond px-4 py-3">
          {phase.nom === 'transcription'
            ? <>Transcription… <span className="text-second">tranche {phase.tranche} sur {phase.tranches}</span></>
            : 'Résumé en cours…'}
          <Secondaire className="mt-1">Gardez cet écran ouvert : le texte ne vit qu’ici, le temps du résumé.</Secondaire>
        </p>
      ) : (
        <Secondaire className="-mt-2">{gardes.length || propose ? 'Déposer un autre fichier audio' : 'Déposer un fichier audio'} pour en tirer un résumé. Ni le son ni la transcription ne sont gardés.</Secondaire>
      )}
      {phase.nom === 'erreur' && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {phase.message}</p>}
    </Carte>
  );
};

/** Les résumés gardés d'une fiche, du plus récent au plus ancien (SPEC §16). */
export const ResumesDeLaFiche: React.FC<{ clientId: string; className?: string }> = ({ clientId, className = '' }) => {
  const [resumes, setResumes] = useState<Clients.ResumeSeance[] | null>(null);
  useEffect(() => { Clients.lireResumesFiche(clientId).then((r) => setResumes(r.resumes)).catch(() => setResumes([])); }, [clientId]);
  if (!resumes?.length) return null;
  const date = dateLue({ day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <Carte as="section" aria-labelledby="titre-resumes" className={`flex min-w-0 flex-col gap-1 px-4 py-3 ${className}`}>
      <TitreCarte id="titre-resumes">Résumés de séance</TitreCarte>
      {resumes.map((r, i) => (
        <details key={r.id} open={i === 0} className="group border-t border-bord py-2 first-of-type:border-t-0">
          <summary className={`flex cursor-pointer list-none items-baseline gap-2 [&::-webkit-details-marker]:hidden ${FOCUS}`}>
            <span className="font-semibold">{r.seanceDebut ? date.format(Date.parse(r.seanceDebut)) : ''}</span>
            <Secondaire className="flex-1">{r.typeLibelle ?? 'Séance'}</Secondaire>
            <a href={`#agenda/${encodeURIComponent(r.seanceId)}`} className={`rounded-controle text-secondaire font-semibold text-marque ${FOCUS}`}>La séance</a>
          </summary>
          <div className="pt-2"><Markdown texte={r.resume} /></div>
        </details>
      ))}
    </Carte>
  );
};
