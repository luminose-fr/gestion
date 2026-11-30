/**
 * Réglages › Pratique › Messages (demande de Florent du 28/11/2026) : les
 * textes des e-mails qui partent seuls — confirmation, rappel, annulation,
 * accusé de réception du questionnaire.
 *
 * Chaque message : son objet, son texte, les champs qu'on y insère d'un clic
 * (`{{prenom}}`, `{{quand}}`…) et un aperçu avec des valeurs d'exemple. Le
 * texte se compose au départ, avec les vraies valeurs, dans le gabarit commun
 * (`@luminose/pratique`, `composerCourriel`) — celui-là même que montre l'aperçu ;
 * un paragraphe par bloc séparé d'une ligne vide.
 *
 * Rien ne s'écrase : un enregistrement crée une nouvelle version, et une
 * version périmée (enregistrée ailleurs entre-temps) est refusée.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { composerCourriel, MISE_EN_PAGE_DEFAUT, type MiseEnPage } from '@luminose/pratique';
import { Bouton, Carte, Champ, Etiquette, Secondaire, TitreCarte, ZoneTexte } from '../charte';
import { BarreEnregistrer } from '../charte/reglage';
import * as Clients from '../../services/clientsService';
import { useGardeQuitter } from '../../lib/garde';
import { EtatLecture, messageDe, useLecture } from '../Clients/commun';

/** Ce que chaque champ veut dire, et la valeur d'exemple de l'aperçu. */
const CHAMPS: Record<string, { libelle: string; exemple: string }> = {
  prenom: { libelle: 'Prénom', exemple: 'Camille' },
  seance: { libelle: 'Type de rendez-vous', exemple: 'Séance' },
  quand: { libelle: 'Jour et heure', exemple: 'lundi 7 décembre à 9 h 30' },
  lieu: { libelle: 'Lieu', exemple: 'au 2 avenue de Verdun, Le Moulin de Barrelles, 31290 Villefranche-de-Lauragais' },
  questionnaire: { libelle: 'Lien du questionnaire', exemple: 'Avant la séance, merci de remplir le questionnaire de santé (moins de 5 minutes) : https://luminose.fr/#r=…' },
  enregistrement: { libelle: 'Phrase sur l’enregistrement', exemple: 'Pour ma prise de notes, notre entretien pourra être enregistré ; l’enregistrement est effacé une fois mes notes prises.' },
};

const EXEMPLES = Object.fromEntries(Object.entries(CHAMPS).map(([k, c]) => [k, c.exemple]));

/**
 * L'e-mail tel qu'il partira : le même gabarit que la remise à Make
 * (`composerCourriel`), avec des valeurs d'exemple. Le cadre est isolé
 * (`sandbox`, sans script) : le HTML du message ne touche pas la console, et
 * sa hauteur suit son contenu pour qu'on le lise sans second défilement.
 */
const Apercu: React.FC<{ objet: string; corps: string; miseEnPage: MiseEnPage }> = ({ objet, corps, miseEnPage }) => {
  const cadre = useRef<HTMLIFrameElement>(null);
  const compose = useMemo(() => composerCourriel({ objet, corps }, EXEMPLES, miseEnPage), [objet, corps, miseEnPage]);
  const ajuster = () => {
    const doc = cadre.current?.contentDocument;
    if (cadre.current && doc?.documentElement) cadre.current.style.height = `${doc.documentElement.scrollHeight}px`;
  };
  return (
    <div className="flex flex-col gap-2">
      <p><Etiquette as="span" className="mr-2">Objet</Etiquette>{compose.objet || <span className="text-second">Sans objet</span>}</p>
      <iframe ref={cadre} title="Aperçu de l’e-mail" sandbox="allow-same-origin" srcDoc={compose.html} onLoad={ajuster}
        className="h-96 w-full rounded-carte border border-bord" />
      <Secondaire>Aperçu avec des valeurs d’exemple. Un champ vide au départ (pas de questionnaire à demander, par exemple) laisse sa ligne vide.</Secondaire>
    </div>
  );
};

/** Un message d'exemple, pour voir la mise en page sans ouvrir un message. */
const EXEMPLE_MISE_EN_PAGE = {
  objet: 'Votre rendez-vous du {{quand}}',
  corps: 'Bonjour {{prenom}},\n\nJe vous confirme notre rendez-vous {{quand}}, {{lieu}}.\n\n{{questionnaire}}\n\nÀ très bientôt,\nFlorent',
};

const memePage = (a: MiseEnPage, b: MiseEnPage) => (Object.keys(a) as (keyof MiseEnPage)[]).every((k) => a[k] === b[k]);

/**
 * Réglages › Pratique › Messages › Mise en page (demande de Florent du
 * 30/11/2026 : la voir et la modifier). L'habillage commun à tous les
 * messages : la couleur d'accent, la signature, le lien du pied. Le logo et la
 * structure restent fixes : c'est ce qui garde l'e-mail lisible partout.
 */
const CarteMiseEnPage: React.FC<{ lue: MiseEnPage; saisie: MiseEnPage; onChange: (m: MiseEnPage) => void }> = ({ lue, saisie, onChange }) => {
  const [apercu, setApercu] = useState(true);
  const modifie = !memePage(saisie, lue);
  const champ = (k: keyof MiseEnPage, label: string, aide?: string) => (
    <Champ id={`mise-en-page-${k}`} label={label} aide={aide} value={saisie[k]} onChange={(e) => onChange({ ...saisie, [k]: e.target.value })}
      className={saisie[k] !== lue[k] ? '[&_input]:!border-marque' : undefined} />
  );
  return (
    <Carte as="section" aria-labelledby="mise-en-page" className={`flex flex-col gap-3 px-5 py-4 ${modifie ? '!border-marque' : ''}`}>
      <div>
        <TitreCarte id="mise-en-page">Mise en page commune</TitreCarte>
        <Secondaire>L’habillage de tous les messages ci-dessous : le logo de Luminose en haut, votre texte dans une carte, la signature en bas.</Secondaire>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {champ('signatureNom', 'Signature : nom')}
        {champ('signatureTitre', 'Signature : titre')}
        {champ('mention', 'Ligne de plus sous la signature', 'Une adresse, un téléphone… Vide : rien ne s’affiche.')}
        <div className="flex items-end gap-3">
          <Champ id="mise-en-page-couleur" label="Couleur d’accent" type="color" value={saisie.couleur}
            onChange={(e) => onChange({ ...saisie, couleur: e.target.value.toUpperCase() })} className="w-24" />
          {saisie.couleur.toUpperCase() !== MISE_EN_PAGE_DEFAUT.couleur && (
            <Bouton taille="petit" intention="souligne" className="mb-1" onClick={() => onChange({ ...saisie, couleur: MISE_EN_PAGE_DEFAUT.couleur })}>
              Revenir au violet Luminose
            </Bouton>
          )}
        </div>
        {champ('lienTexte', 'Lien du pied : texte')}
        {champ('lienAdresse', 'Lien du pied : adresse', 'Commence par https://')}
      </div>
      <div className="flex">
        <span className="flex-1" />
        <Bouton taille="petit" intention="souligne" aria-expanded={apercu} onClick={() => setApercu(!apercu)}>{apercu ? 'Masquer l’aperçu' : 'Aperçu'}</Bouton>
      </div>
      {apercu && <Apercu objet={EXEMPLE_MISE_EN_PAGE.objet} corps={EXEMPLE_MISE_EN_PAGE.corps} miseEnPage={saisie} />}
    </Carte>
  );
};

type Saisie = Record<string, { objet: string; corps: string }>;

const CarteMessage: React.FC<{
  m: Clients.MessageModele; saisie: { objet: string; corps: string }; miseEnPage: MiseEnPage; onChange: (s: { objet: string; corps: string }) => void;
}> = ({ m, saisie, miseEnPage, onChange }) => {
  const zone = useRef<HTMLTextAreaElement>(null);
  const [apercu, setApercu] = useState(false);
  const modifie = saisie.objet !== m.objet || saisie.corps !== m.corps;
  /** Insère le champ là où est le curseur, et y laisse le curseur. */
  const inserer = (nom: string) => {
    const t = zone.current;
    const jeton = `{{${nom}}}`;
    const debut = t?.selectionStart ?? saisie.corps.length;
    const fin = t?.selectionEnd ?? debut;
    onChange({ ...saisie, corps: saisie.corps.slice(0, debut) + jeton + saisie.corps.slice(fin) });
    requestAnimationFrame(() => { t?.focus(); t?.setSelectionRange(debut + jeton.length, debut + jeton.length); });
  };
  return (
    <Carte as="section" aria-labelledby={`message-${m.cle}`} className={`flex flex-col gap-3 px-5 py-4 ${modifie ? '!border-marque' : ''}`}>
      <div>
        <TitreCarte id={`message-${m.cle}`}>{m.libelle}</TitreCarte>
        <Secondaire>{m.quand}{m.version === 0 && ' Pas encore écrit : rien ne part tant qu’il est vide.'}</Secondaire>
      </div>
      <Champ id={`message-${m.cle}-objet`} label="Objet" value={saisie.objet} onChange={(e) => onChange({ ...saisie, objet: e.target.value })}
        className={saisie.objet !== m.objet ? '[&_input]:!border-marque' : undefined} />
      <ZoneTexte ref={zone} id={`message-${m.cle}-corps`} label="Texte" rows={8} value={saisie.corps} onChange={(e) => onChange({ ...saisie, corps: e.target.value })} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Etiquette as="span" className="mr-1">Insérer</Etiquette>
        {m.variables.map((v) => (
          <Bouton key={v} taille="petit" intention="borde" onClick={() => inserer(v)} title={`{{${v}}}`}>{CHAMPS[v]?.libelle ?? v}</Bouton>
        ))}
        <span className="flex-1" />
        <Bouton taille="petit" intention="souligne" aria-expanded={apercu} onClick={() => setApercu(!apercu)}>{apercu ? 'Masquer l’aperçu' : 'Aperçu'}</Bouton>
      </div>
      {apercu && <Apercu objet={saisie.objet} corps={saisie.corps} miseEnPage={miseEnPage} />}
    </Carte>
  );
};

export const MessagesReglages: React.FC = () => {
  const lecture = useLecture(() => Clients.lireMessages(), []);
  const lus = (): Saisie => (lecture.phase === 'prete' ? Object.fromEntries(lecture.donnees.messages.map((m) => [m.cle, { objet: m.objet, corps: m.corps }])) : {});
  const [saisie, setSaisie] = useState<Saisie>({});
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const pageLue = lecture.phase === 'prete' ? lecture.donnees.miseEnPage : null;
  // `null` : la mise en page lue, telle quelle. Pas de recopie par un effet :
  // un effet passe après le premier rendu, et écraserait une frappe déjà faite.
  const [pageSaisie, setPage] = useState<MiseEnPage | null>(null);
  const page = pageSaisie ?? pageLue?.valeurs ?? MISE_EN_PAGE_DEFAUT;
  useEffect(() => { setSaisie(lus()); }, [lecture.phase === 'prete' ? lecture.donnees : null]);
  const messages = lecture.phase === 'prete' ? lecture.donnees.messages : [];
  const changes = messages.filter((m) => saisie[m.cle] && (saisie[m.cle].objet !== m.objet || saisie[m.cle].corps !== m.corps));
  const pageModifiee = pageLue !== null && !memePage(page, pageLue.valeurs);
  useGardeQuitter(changes.length > 0 || pageModifiee);

  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} />;

  const enregistrer = async () => {
    setEnCours(true);
    setRefus(null);
    try {
      if (pageLue && pageModifiee) await Clients.ecrireMiseEnPage(page, pageLue.version);
      // Un message après l'autre : quatre au plus, et un refus dit lequel.
      for (const m of changes) {
        const s = saisie[m.cle];
        if (!s.objet.trim() || !s.corps.trim()) throw new Error(`« ${m.libelle} » : l’objet et le texte sont obligatoires.`);
        await Clients.ecrireMessage(m.cle, s.objet, s.corps, m.version);
      }
      await lecture.recharger();
      setPage(null);
    } catch (e) {
      setRefus(messageDe(e));
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {pageLue && <CarteMiseEnPage lue={pageLue.valeurs} saisie={page} onChange={(m) => { setRefus(null); setPage(m); }} />}
      {messages.map((m) => saisie[m.cle] && (
        <CarteMessage key={m.cle} m={m} saisie={saisie[m.cle]} miseEnPage={page} onChange={(s) => { setRefus(null); setSaisie((x) => ({ ...x, [m.cle]: s })); }} />
      ))}
      <Secondaire>Chaque enregistrement garde la version d’avant. Chaque texte part dans la mise en page commune, tout en haut, en paragraphes séparés par une ligne vide.</Secondaire>
      <BarreEnregistrer modifications={changes.length + (pageModifiee ? 1 : 0)} enCours={enCours} refus={refus}
        onAnnuler={() => { setSaisie(lus()); setPage(null); setRefus(null); }} onEnregistrer={() => void enregistrer()} />
    </div>
  );
};

export default MessagesReglages;
