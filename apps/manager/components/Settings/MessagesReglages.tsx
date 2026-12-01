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
import { composerCourriel, composerSms, segmentsSms, MISE_EN_PAGE_DEFAUT, type MiseEnPage } from '@luminose/pratique';
import { Bouton, Carte, Champ, Choix, Etiquette, Secondaire, TitreCarte, ZoneTexte } from '../charte';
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

/**
 * Les SMS (SPEC §14.6.3), ajoutés tels quels sous les e-mails (demande de
 * Florent du 01/12/2026 : voir les champs avant de penser l'écran). Sans
 * objet ; un texte vide coupe le SMS de ce moment. Le compte dit combien de
 * SMS la version d'exemple coûterait, et si un signe la fait passer en Unicode.
 */
const CarteSms: React.FC<{
  m: Clients.MessageSmsModele; saisie: string; onChange: (corps: string) => void;
}> = ({ m, saisie, onChange }) => {
  const zone = useRef<HTMLTextAreaElement>(null);
  const modifie = saisie !== m.corps;
  const exemple = composerSms(saisie, EXEMPLES);
  const compte = segmentsSms(exemple);
  const inserer = (nom: string) => {
    const t = zone.current;
    const jeton = `{{${nom}}}`;
    const debut = t?.selectionStart ?? saisie.length;
    const fin = t?.selectionEnd ?? debut;
    onChange(saisie.slice(0, debut) + jeton + saisie.slice(fin));
    requestAnimationFrame(() => { t?.focus(); t?.setSelectionRange(debut + jeton.length, debut + jeton.length); });
  };
  return (
    <Carte as="section" aria-labelledby={`sms-${m.cle}`} className={`flex flex-col gap-3 px-5 py-4 ${modifie ? '!border-marque' : ''}`}>
      <div>
        <TitreCarte id={`sms-${m.cle}`}>SMS · {m.libelle}</TitreCarte>
        <Secondaire>{m.quand} Expéditeur : « Luminose ». {saisie.trim() ? '' : 'Texte vide : ce SMS ne part pas.'}</Secondaire>
      </div>
      <ZoneTexte ref={zone} id={`sms-${m.cle}-corps`} label="Texte du SMS" rows={3} value={saisie} onChange={(e) => onChange(e.target.value)} />
      <div className="flex flex-wrap items-center gap-1.5">
        <Etiquette as="span" className="mr-1">Insérer</Etiquette>
        {m.variables.map((v) => (
          <Bouton key={v} taille="petit" intention="borde" onClick={() => inserer(v)} title={`{{${v}}}`}>{CHAMPS[v]?.libelle ?? v}</Bouton>
        ))}
      </div>
      {saisie.trim() && (
        <div className="flex flex-col gap-1">
          <p className="whitespace-pre-wrap rounded-carte border border-bord px-3 py-2">{exemple}</p>
          <Secondaire>
            Avec les valeurs d’exemple : {compte.caracteres} caractères, {compte.segments} SMS
            {compte.unicode ? ' — un signe hors de l’alphabet SMS (ê, ô, œ, apostrophe courbe…) fait passer tout le texte à 70 caractères par SMS.' : '.'}
          </Secondaire>
        </div>
      )}
    </Carte>
  );
};

/** Les alertes de Florent (§14.6.4) : un réglage par évènement, un masque (1 e-mail, 2 iPhone). */
const ALERTES = [
  { cle: 'alerte_reservation', libelle: 'Une réservation faite sur le site' },
  { cle: 'alerte_questionnaire', libelle: 'Un questionnaire de santé reçu' },
  { cle: 'alerte_echec', libelle: 'Un e-mail ou un SMS qui n’a pas pu partir' },
  { cle: 'alerte_annulation', libelle: 'Une annulation par la personne (pas encore possible depuis le site)' },
] as const;
const CANAUX_ALERTE: [number, string][] = [[3, 'E-mail et iPhone'], [1, 'E-mail'], [2, 'iPhone'], [0, 'Rien']];

const CarteAlertes: React.FC<{ lues: Record<string, number>; saisie: Record<string, number>; onChange: (cle: string, v: number) => void }> = ({ lues, saisie, onChange }) => {
  const modifie = ALERTES.some((a) => saisie[a.cle] !== lues[a.cle]);
  return (
    <Carte as="section" aria-labelledby="mes-alertes" className={`flex flex-col gap-3 px-5 py-4 ${modifie ? '!border-marque' : ''}`}>
      <div>
        <TitreCarte id="mes-alertes">Mes alertes</TitreCarte>
        <Secondaire>Ce que vous recevez vous-même : par e-mail sur florent@luminose.fr, par notification sur l’iPhone. Jamais de donnée de santé.</Secondaire>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {ALERTES.map((a) => (
          <Choix key={a.cle} id={`reglage-${a.cle}`} label={a.libelle} value={saisie[a.cle] ?? 3}
            onChange={(e) => onChange(a.cle, Number(e.target.value))}
            className={saisie[a.cle] !== lues[a.cle] ? '[&_select]:!border-marque' : undefined}>
            {CANAUX_ALERTE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Choix>
        ))}
      </div>
    </Carte>
  );
};

export const MessagesReglages: React.FC = () => {
  const lecture = useLecture(() => Clients.lireMessages(), []);
  const reservation = useLecture(() => Clients.lireReservation(), []);
  const lus = (): Saisie => (lecture.phase === 'prete' ? Object.fromEntries(lecture.donnees.messages.map((m) => [m.cle, { objet: m.objet, corps: m.corps }])) : {});
  const [saisie, setSaisie] = useState<Saisie>({});
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const pageLue = lecture.phase === 'prete' ? lecture.donnees.miseEnPage : null;
  // `null` : la mise en page lue, telle quelle. Pas de recopie par un effet :
  // un effet passe après le premier rendu, et écraserait une frappe déjà faite.
  const [pageSaisie, setPage] = useState<MiseEnPage | null>(null);
  const page = pageSaisie ?? pageLue?.valeurs ?? MISE_EN_PAGE_DEFAUT;
  const smsLus = (): Record<string, string> => (lecture.phase === 'prete' ? Object.fromEntries((lecture.donnees.sms ?? []).map((m) => [m.cle, m.corps])) : {});
  const [smsSaisie, setSms] = useState<Record<string, string>>({});
  const alertesLues: Record<string, number> = reservation.phase === 'prete'
    ? Object.fromEntries(ALERTES.map((a) => [a.cle, Number(reservation.donnees.reglages[a.cle] ?? 3)])) : {};
  const [alertesSaisie, setAlertes] = useState<Record<string, number> | null>(null);
  const alertes = alertesSaisie ?? alertesLues;
  useEffect(() => { setSaisie(lus()); setSms(smsLus()); }, [lecture.phase === 'prete' ? lecture.donnees : null]);
  const messages = lecture.phase === 'prete' ? lecture.donnees.messages : [];
  const sms = lecture.phase === 'prete' ? lecture.donnees.sms ?? [] : [];
  const changes = messages.filter((m) => saisie[m.cle] && (saisie[m.cle].objet !== m.objet || saisie[m.cle].corps !== m.corps));
  const changesSms = sms.filter((m) => smsSaisie[m.cle] !== undefined && smsSaisie[m.cle] !== m.corps);
  const changesAlertes = ALERTES.filter((a) => a.cle in alertesLues && alertes[a.cle] !== alertesLues[a.cle]);
  const pageModifiee = pageLue !== null && !memePage(page, pageLue.valeurs);
  useGardeQuitter(changes.length > 0 || changesSms.length > 0 || changesAlertes.length > 0 || pageModifiee);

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
      for (const m of changesSms) await Clients.ecrireSms(m.cle, smsSaisie[m.cle], m.version);
      if (changesAlertes.length) {
        await Clients.modifierReglages(Object.fromEntries(changesAlertes.map((a) => [a.cle, alertes[a.cle]])));
        await reservation.recharger();
        setAlertes(null);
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
      {sms.map((m) => smsSaisie[m.cle] !== undefined && (
        <CarteSms key={`sms-${m.cle}`} m={m} saisie={smsSaisie[m.cle]} onChange={(corps) => { setRefus(null); setSms((x) => ({ ...x, [m.cle]: corps })); }} />
      ))}
      {reservation.phase === 'prete' && (
        <CarteAlertes lues={alertesLues} saisie={alertes} onChange={(cle, v) => { setRefus(null); setAlertes({ ...alertes, [cle]: v }); }} />
      )}
      <BarreEnregistrer modifications={changes.length + changesSms.length + changesAlertes.length + (pageModifiee ? 1 : 0)} enCours={enCours} refus={refus}
        onAnnuler={() => { setSaisie(lus()); setSms(smsLus()); setAlertes(null); setPage(null); setRefus(null); }} onEnregistrer={() => void enregistrer()} />
    </div>
  );
};

export default MessagesReglages;
