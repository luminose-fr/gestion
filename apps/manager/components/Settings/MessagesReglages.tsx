/**
 * Réglages › Messages (lot 07 de la refonte, 01/12/2026 ; maquettes
 * ReglagesMessages, ReglagesMessage*, ReglagesMiseEnPage) : ce qui part seul,
 * et pour qui.
 *
 * - **Le tableau** : une ligne par message, une colonne par type de
 *   rendez-vous (ou par type de stage). Dans chaque case : ✓, ce type reçoit
 *   le texte commun ; « adapté », il reçoit un texte écrit pour lui ; « — », le
 *   message ne part pas pour lui. Chaque case ouvre l'éditeur sur ce type.
 * - **Un message** : seulement les textes qui existent — le commun, et les
 *   adaptés —, l'éditeur à tags du texte choisi, et ce que la personne reçoit.
 * - **La mise en page** : l'habillage commun, la fin des SMS, les coordonnées
 *   bancaires, saisies une fois ici et jamais dans un texte.
 *
 * L'adresse dit la vue : `#reglages/messages`, `#reglages/messages/<message>?cible=type:<id>`,
 * `#reglages/messages/mise-en-page`. Rien ne s'écrase : un enregistrement crée
 * une version, et une version périmée (enregistrée ailleurs) est refusée.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { composerCourriel, composerSms, coordonneesBancaires, familleDuMessage, segmentsSms, signesHorsSms, COULEURS_ACCENT, type MiseEnPage } from '@luminose/pratique';
import { Bouton, Carte, Champ, Choix, Etiquette, Fenetre, Secondaire, TitreCarte, FOCUS, CLASSES_TITRE_ZONE, CLASSES_LIBELLE, GRAISSE_MOYENNE } from '../charte';
import { BarreEnregistrer, Positions } from '../charte/reglage';
import { Tag } from '../charte/tags';
import * as Clients from '../../services/clientsService';
import { useGardeQuitter } from '../../lib/garde';
import { EtatLecture, messageDe, useLecture } from '../Clients/commun';
import { EditeurATags, type EditeurATagsPoignee } from './EditeurATags';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
const LIEN = cx('font-semibold text-marque underline-offset-[3px] hover:underline', FOCUS);

type Donnees = Clients.Messages;
type Message = Clients.MessageDefini;
type Canal = Clients.CanalMessage;

// ─── L'adresse ──────────────────────────────────────────────────────────────

type Vue = { page: 'liste' } | { page: 'mise-en-page' } | { page: 'message'; cle: string; cible: string | null };

const lireVue = (): Vue => {
  const [chemin, requete = ''] = window.location.hash.replace(/^#/, '').split('?');
  const p = chemin.split('/');
  if (p[2] === 'mise-en-page') return { page: 'mise-en-page' };
  if (p[2]) return { page: 'message', cle: decodeURIComponent(p[2]), cible: new URLSearchParams(requete).get('cible') };
  return { page: 'liste' };
};
export const adresseMessage = (cle: string, cible?: string) =>
  `#reglages/messages/${encodeURIComponent(cle)}${cible ? `?cible=${encodeURIComponent(cible)}` : ''}`;

const useVue = () => {
  const [vue, setVue] = useState<Vue>(lireVue);
  useEffect(() => {
    const suivre = () => setVue(lireVue());
    window.addEventListener('hashchange', suivre);
    return () => window.removeEventListener('hashchange', suivre);
  }, []);
  return vue;
};

// ─── Ce que l'écran déduit des données ──────────────────────────────────────

type Cible = { cible: string; libelle: string; type?: Clients.TypeMessage };

/**
 * Les colonnes d'un message : les types de rendez-vous ; pour les stages, une
 * seule colonne, le texte commun, quel que soit le type de stage (Florent,
 * 01/12/2026) — un stage précis peut avoir le sien, depuis son onglet Messages.
 */
const ciblesDe = (d: Donnees, m: Message): Cible[] => m.groupe === 'rdv'
  ? d.types.map((t) => ({ cible: `type:${t.id}`, libelle: t.libelle, type: t }))
  : [{ cible: 'commun', libelle: m.groupe === 'oracle' ? 'Commandes' : 'Stages' }];

const texteLu = (textes: Clients.TexteMessage[], cle: string, cible: string, canal: Canal) =>
  textes.find((t) => t.cle === cle && t.cible === cible && t.canal === canal);

/** L'état qu'une case affiche : « adapté » seulement s'il y a un texte à envoyer. */
const etatDe = (d: { etats: Clients.EtatMessageCible[]; textes: Clients.TexteMessage[] }, cle: string, cible: string): Clients.EtatMessage => {
  const e = d.etats.find((x) => x.cle === cle && x.cible === cible)?.etat ?? 'commun';
  if (e === 'adapte' && !d.textes.some((t) => t.cle === cle && t.cible === cible)) return 'commun';
  return e;
};

const enJours = (h: number | undefined) => {
  const j = Math.max(1, Math.round((h ?? 0) / 24));
  return `${j} jour${j > 1 ? 's' : ''}`;
};

const listeEnFrancais = (l: string[]) => (l.length <= 1 ? l.join('') : `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}`);

/** La phrase qui dit quand le message part, ses canaux compris (maquette ReglagesMessage, point 1). */
const Declencheur: React.FC<{ m: Message; r: Record<string, number> }> = ({ m, r }) => {
  const regles = <a href="#reglages/regles" className={cx(LIEN, 'text-secondaire')}>Changer le délai</a>;
  const g = (t: React.ReactNode) => <strong className="font-semibold">{t}</strong>;
  const phrases: Record<string, React.ReactNode> = {
    seance_confirmation: <>Un e-mail et un SMS partent {g('dès qu’un rendez-vous est réservé')}, sur le site ou dans la console, une fois l’agenda écrit.</>,
    seance_paiement_rappel: (r.rappel_paiement_avant_h ?? 0) > 0
      ? <>Un e-mail part {g(`${enJours(r.rappel_paiement_avant_h)} avant la séance`)}, à {r.rappel_heure ?? 8} h, seulement si elle n’est {g('ni payée, ni en attente d’un règlement en espèces')}. {regles}</>
      : <>Le rappel de paiement est coupé dans Règles. {regles}</>,
    seance_rappel: <>Un e-mail part {(r.rappel_email_avant_h ?? 0) > 0 ? g(`${enJours(r.rappel_email_avant_h)} avant la séance`) : 'jamais'}, un SMS {(r.rappel_sms_avant_h ?? 0) > 0 ? g(`${enJours(r.rappel_sms_avant_h)} avant`) : 'jamais'}, à {r.rappel_heure ?? 8} h. {regles}</>,
    questionnaire_rappel: (r.rappel_questionnaire_avant_h ?? 0) > 0
      ? <>Un e-mail part {g(`${enJours(r.rappel_questionnaire_avant_h)} avant la séance`)}, à {r.rappel_heure ?? 8} h, seulement si {g('le questionnaire de santé demandé n’est pas arrivé')}, et une seule fois. La veille, s’il manque encore, vous êtes prévenu. {regles}</>
      : <>Le rappel du questionnaire est coupé dans Règles. {regles}</>,
    questionnaire_accuse: <>Un e-mail part {g('dès que le questionnaire de santé arrive')}. Il ne reprend aucune réponse.</>,
    seance_deplacement: <>Un e-mail et un SMS partent {g('quand vous changez le jour ou l’heure')} d’un rendez-vous, si « Prévenir la personne » est cochée.</>,
    creneau_libere: <>Un e-mail part {g('quand un rendez-vous est annulé ou déplacé')}, à toutes les personnes qui ont coché la liste d’attente et dont le rendez-vous du même type et de la même durée est plus tard. La première qui confirme prend le créneau. {regles}</>,
    seance_avancee: <>Un e-mail et un SMS partent {g('quand une personne avance elle-même son rendez-vous')} sur un créneau libéré.</>,
    seance_annulation: <>Un e-mail et un SMS partent {g('quand vous annulez un rendez-vous')}, si « Prévenir la personne » est cochée.</>,
    inscription_confirmation: <>Un e-mail part {g('quand le paiement d’une inscription est reçu')}.</>,
    inscription_paiement_attente: <>Un e-mail part {g('quand une personne choisit le virement')}, sur le site ou dans la console : les coordonnées bancaires, et le lien pour payer par carte.</>,
    inscription_paiement_carte: <>Un e-mail part {g(`${(r.retenue_carte_h ?? 1) >= 24 ? enJours(r.retenue_carte_h) : `${r.retenue_carte_h ?? 1} h`} après un paiement par carte commencé et non abouti`)} sur le site : le lien de paiement, et les coordonnées bancaires. {regles}</>,
    inscription_relance: (r.relance_inscription_h ?? 0) > 0 || (r.relance_avant_stage_h ?? 0) > 0
      ? <>Un e-mail part {g(`${(r.relance_inscription_h ?? 0) > 0 ? `${enJours(r.relance_inscription_h)} après l’inscription` : ''}${(r.relance_inscription_h ?? 0) > 0 && (r.relance_avant_stage_h ?? 0) > 0 ? ', ou ' : ''}${(r.relance_avant_stage_h ?? 0) > 0 ? `${enJours(r.relance_avant_stage_h)} avant le stage si c’est plus tôt` : ''}`)}, si l’inscription n’est toujours pas payée. {regles}</>
      : <>Le rappel de paiement des stages est coupé dans Règles. {regles}</>,
    inscription_annulation: <>Un e-mail part {g('quand une inscription est annulée')}.</>,
    oracle_confirmation: <>Un e-mail part {g('quand le paiement d’une commande de l’Oracle est reçu')}, sur le site.</>,
  };
  return <p className="font-charte text-courant">{phrases[m.cle] ?? m.quand}</p>;
};

// ─── Les exemples de l'aperçu ───────────────────────────────────────────────

const ADRESSE = 'au 2 avenue de Verdun, Le Moulin de Barrelles, 31290 Villefranche-de-Lauragais';

/** Des valeurs d'exemple, selon le type affiché : une séance à distance n'a pas de règlement sur place. */
const exemples = (page: MiseEnPage, type?: Clients.TypeMessage): Record<string, string> => {
  const surPlace = !type || type.lieu === 'sur_place';
  const montant = type ? type.montantCentimes : 8000;
  return {
    prenom: 'Camille',
    seance: type?.libelle ?? 'Séance',
    jour: 'lundi 14 décembre',
    quand: 'lundi 14 décembre à 9 h 30',
    lieu: surPlace ? ADRESSE : 'en visio : https://meet.google.com/abc-defg-hij',
    visio: surPlace ? '' : 'https://meet.google.com/abc-defg-hij',
    montant: montant > 0 ? `${(montant / 100).toLocaleString('fr-FR')} €` : '',
    lien_paiement: montant > 0 ? 'https://www.luminose.fr/inscription/#paiement=exemple' : '',
    coordonnees_bancaires: coordonneesBancaires(page),
    objet_virement: 'Camille Martin, 14 décembre',
    reglement_sur_place: surPlace ? 'Pour une séance sur place, vous pouvez aussi régler en espèces le jour même, en me prévenant.' : '',
    mon_telephone: page.telephone,
    questionnaire: type?.questionnaire ? 'Avant la séance, merci de remplir le questionnaire de santé (moins de 5 minutes) : https://luminose.fr/#r=…' : '',
    enregistrement: type?.libelle.startsWith('Rencontre') ? 'Pour ma prise de notes, notre entretien pourra être enregistré ; l’enregistrement est effacé une fois mes notes prises.' : '',
    evenement: 'Stage de printemps',
    dates: 'du samedi 5 au dimanche 6 juin',
    reste_a_payer: '240 €',
    quand_propose: 'jeudi 10 décembre à 14 h',
    lien_deplacement: 'https://www.luminose.fr/rendez-vous/avancer.html#creneau=exemple',
    rendez_vous_actuel: 'lundi 14 décembre à 9 h 30',
    creneau_libere: 'jeudi 10 décembre à 14 h',
    adresse_livraison: '1 rue des Lilas\n31290 Villefranche-de-Lauragais',
    quantite: '1',
  };
};

/**
 * Un exemple long (garde-fou du 06/12/2026) : un prénom composé, un type au
 * nom long, une date longue. Un SMS qui tient avec Camille peut déborder avec
 * Marie-Bénédicte : c'est sur celui-ci que la console compte.
 */
const exemplesLongs = (page: MiseEnPage, type?: Clients.TypeMessage): Record<string, string> => ({
  ...exemples(page, type),
  prenom: 'Marie-Bénédicte',
  seance: type && type.libelle.length > 40 ? type.libelle : 'Séance de breathwork holotropique individuelle',
  jour: 'mercredi 30 décembre',
  quand: 'mercredi 30 décembre à 18 h 30',
  evenement: 'Journée de breathwork holotropique en groupe à Montesquieu',
  dates: 'du samedi 26 au dimanche 27 septembre',
});

/**
 * L'e-mail tel qu'il partira : le même gabarit que la remise à Gmail
 * (`composerCourriel`). Le cadre est isolé (`sandbox`, sans script), et sa
 * hauteur suit son contenu. Un e-mail reste clair, même dans le thème sombre.
 */
export const ApercuEmail: React.FC<{ cle: string; objet: string; corps: string; valeurs: Record<string, string>; page: MiseEnPage }> = ({ cle, objet, corps, valeurs, page }) => {
  const cadre = useRef<HTMLIFrameElement>(null);
  const compose = useMemo(() => composerCourriel({ objet, corps }, valeurs, page, familleDuMessage(cle)), [cle, objet, corps, valeurs, page]);
  const ajuster = () => {
    const doc = cadre.current?.contentDocument;
    if (cadre.current && doc?.documentElement) cadre.current.style.height = `${doc.documentElement.scrollHeight}px`;
  };
  return (
    <div className="flex flex-col gap-2">
      <p className="text-secondaire"><span className="font-semibold">Objet</span> · {compose.objet || <span className="text-second">sans objet</span>}</p>
      {compose.entree && <p className="text-secondaire text-second">Aperçu dans la boîte de réception · {compose.entree}</p>}
      <iframe ref={cadre} title="Aperçu de l’e-mail" sandbox="allow-same-origin" srcDoc={compose.html} onLoad={ajuster}
        className="h-96 w-full rounded-carte border border-bord" />
    </div>
  );
};

/**
 * Ce que le SMS donnera, et ce qu'il coûtera (garde-fou du 06/12/2026) : la
 * longueur se compte sur un exemple long, et la console prévient au-delà d'un
 * SMS — plus de 160 caractères, ou 70 dès qu'un signe sort de l'alphabet de
 * base des SMS. Elle prévient, elle n'empêche pas.
 */
export const ApercuSms: React.FC<{ corps: string; valeurs: Record<string, string>; valeursLongues?: Record<string, string>; page: MiseEnPage }> = ({ corps, valeurs, valeursLongues, page }) => {
  if (!corps.trim()) return <Secondaire>Texte vide : ce SMS ne part pas.</Secondaire>;
  const texte = composerSms(corps, valeurs, page.finSms);
  const long = composerSms(corps, valeursLongues ?? valeurs, page.finSms);
  const compte = segmentsSms(long);
  const signes = signesHorsSms(long);
  const limite = compte.unicode ? 70 : 160;
  return (
    <div className="flex flex-col gap-1">
      <p className="whitespace-pre-wrap rounded-carte border border-bord bg-surface px-3 py-2">{texte}</p>
      {compte.segments > 1 ? (
        <p role="status" className="rounded-carte border border-sens-alerte bg-sens-alerte-fond px-3 py-2 text-secondaire text-sens-alerte">
          <span className="font-semibold">Plus d’un SMS : {compte.segments} SMS facturés.</span>{' '}
          Avec un exemple long, {compte.caracteres} caractères pour {limite} par SMS
          {compte.unicode ? ` — à cause de ${signes.map((c) => `« ${c} »`).join(', ')}, hors de l’alphabet des SMS, la limite tombe de 160 à 70.` : '.'}
        </p>
      ) : (
        <Secondaire>
          Avec un exemple long : {compte.caracteres} caractères sur {limite}, 1 SMS
          {compte.unicode ? ` — ${signes.map((c) => `« ${c} »`).join(', ')} hors de l’alphabet des SMS : la limite est de 70.` : '.'}
        </Secondaire>
      )}
      <Secondaire>{page.smsExpediteur ? `Expéditeur : « ${page.smsExpediteur} ».` : 'Pas de nom d’expéditeur : les SMS attendent (Mise en page).'}</Secondaire>
    </div>
  );
};

// ─── Le tableau ─────────────────────────────────────────────────────────────

const Coche: React.FC = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="inline text-second">
    <path d="M3.5 8.5l3 3 6-7" />
  </svg>
);

const MOTS: Record<Clients.EtatMessage, string> = { commun: 'texte commun', adapte: 'texte adapté à ce type', off: 'ne part pas' };
const STAGE = 'stage';

const Case: React.FC<{ etat: Clients.EtatMessage; titre: string; href: string }> = ({ etat, titre, href }) => (
  <td className="p-0 text-center">
    <a href={href} title={titre} aria-label={titre} className={cx('flex h-16 items-center justify-center hover:bg-survole', FOCUS)}>
      {etat === 'commun' && <Coche />}
      {etat === 'adapte' && <span className="rounded-[5px] bg-doux px-2 text-secondaire font-semibold leading-5 text-marque">adapté</span>}
      {etat === 'off' && <span className="text-secondaire text-second">—</span>}
    </a>
  </td>
);

const LIBELLE_CANAL: Record<Canal, string> = { email: 'E-mail', sms: 'SMS' };

const Tableau: React.FC<{ d: Donnees; groupe: 'rdv' | 'stage' | 'oracle' }> = ({ d, groupe }) => {
  const messages = d.messages.filter((m) => m.groupe === groupe);
  if (!messages.length) return null;
  const colonnes = ciblesDe(d, messages[0]);
  const titre = groupe === 'rdv' ? 'Rendez-vous' : groupe === 'oracle' ? 'L’Oracle' : 'Stages et journées';
  const aide = groupe === 'rdv'
    ? `${colonnes.length} types · une case ouvre le texte de ce type`
    : groupe === 'oracle' ? 'un texte pour toutes les commandes passées sur le site'
      : 'un texte pour tous les stages · un stage peut avoir le sien, depuis son onglet Messages';
  return (
    <Carte as="section" aria-labelledby={`messages-${groupe}`} className="overflow-x-auto">
      <div className="flex flex-wrap items-baseline gap-2 px-5 pb-2.5 pt-3.5">
        <TitreCarte id={`messages-${groupe}`} className="flex-1">{titre}</TitreCarte>
        <Secondaire>{aide}</Secondaire>
      </div>
      <table className={cx('w-full border-collapse font-charte', groupe === 'rdv' && 'min-w-[860px]')}>
        <thead>
          <tr className="border-t border-bord">
            <th scope="col" className={`px-5 py-2 text-left text-etiquette text-second ${GRAISSE_MOYENNE}`}>Message</th>
            {colonnes.map((c) => (
              <th key={c.cible} scope="col" className={cx('px-1 py-2 text-center align-bottom text-etiquette leading-tight text-second', GRAISSE_MOYENNE, groupe === 'rdv' ? 'w-[76px]' : 'w-[110px]')}>{c.libelle}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {messages.map((m) => (
            <tr key={m.cle} className="border-t border-bord">
              <th scope="row" className="p-0 text-left font-normal">
                <a href={adresseMessage(m.cle)} className={cx('flex flex-col gap-0.5 px-5 py-2.5 hover:bg-survole', FOCUS)}>
                  <span className="font-semibold text-texte">{m.libelle}</span>
                  <span className="text-secondaire text-second">{m.quand}</span>
                  <span className="flex gap-1 pt-0.5">{m.canaux.map((k) => <Tag key={k}>{LIBELLE_CANAL[k]}</Tag>)}</span>
                </a>
              </th>
              {colonnes.map((c) => {
                const etat = etatDe(d, m.cle, c.cible);
                return <Case key={c.cible} etat={etat} titre={`${c.libelle} : ${MOTS[etat]}`} href={adresseMessage(m.cle, c.cible)} />;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Carte>
  );
};

/** Les alertes de Florent (§14.6.4) : un réglage par évènement, un masque (1 e-mail, 2 appareils abonnés — v3.19). */
const ALERTES = [
  { cle: 'alerte_reservation', libelle: 'Une réservation faite sur le site' },
  { cle: 'alerte_questionnaire', libelle: 'Un questionnaire de santé reçu' },
  { cle: 'alerte_echec', libelle: 'Un e-mail, un SMS, une conversion Google Ads ou une facture qui n’a pas pu partir' },
  { cle: 'alerte_paiement', libelle: 'Un paiement en ligne reçu (séance ou stage)' },
  { cle: 'alerte_avance', libelle: 'Un rendez-vous avancé par la personne (créneau libéré)' },
  { cle: 'alerte_commande', libelle: 'Une commande de l’Oracle payée' },
  { cle: 'alerte_paiement_refuse', libelle: 'Un paiement par carte que Stancer a refusé de créer' },
  { cle: 'alerte_questionnaire_manquant', libelle: 'La veille, un questionnaire de santé toujours manquant' },
  { cle: 'alerte_agenda', libelle: 'Un rendez-vous que l’agenda Google n’a pas pu suivre (écrit, déplacé, annulé)' },
  { cle: 'alerte_annulation', libelle: 'Une annulation par la personne (pas encore possible depuis le site)' },
] as const;
const CANAUX_ALERTE: [number, string][] = [[3, 'E-mail et notification'], [1, 'E-mail'], [2, 'Notification'], [0, 'Rien']];

/** « Mes alertes », réduit à une ligne ; « Modifier » l'ouvre (maquette ReglagesMessages). Son contenu ne change pas. */
const MesAlertes: React.FC = () => {
  const reservation = useLecture(() => Clients.lireReservation(), []);
  const [ouvert, setOuvert] = useState(false);
  const [saisie, setSaisie] = useState<Record<string, number> | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const lues: Record<string, number> = reservation.phase === 'prete'
    ? Object.fromEntries(ALERTES.map((a) => [a.cle, Number(reservation.donnees.reglages[a.cle] ?? 3)])) : {};
  const valeurs = saisie ?? lues;
  const changes = ALERTES.filter((a) => a.cle in lues && valeurs[a.cle] !== lues[a.cle]);
  useGardeQuitter(changes.length > 0);
  const resume = [...new Set(ALERTES.map((a) => CANAUX_ALERTE.find(([v]) => v === lues[a.cle])?.[1]).filter(Boolean))].join(', ');
  return (
    <Carte as="section" aria-labelledby="mes-alertes" className="flex flex-col gap-3 px-5 py-3.5">
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1">
          <TitreCarte id="mes-alertes">Mes alertes</TitreCarte>
          <Secondaire>Ce que vous recevez vous-même : réservation, questionnaire, message en échec, annulation. Jamais de donnée de santé. Les notifications arrivent sur les appareils abonnés dans <a href="#reglages/alertes" className="font-semibold underline">Alertes</a>.</Secondaire>
        </div>
        {!ouvert && <Secondaire>{resume}</Secondaire>}
        <Bouton taille="petit" intention="borde" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)}>{ouvert ? 'Fermer' : 'Modifier'}</Bouton>
      </div>
      {ouvert && reservation.phase !== 'prete' && <EtatLecture lecture={reservation} />}
      {ouvert && reservation.phase === 'prete' && (
        <div className="grid gap-3 md:grid-cols-2">
          {ALERTES.map((a) => (
            <Choix key={a.cle} id={`reglage-${a.cle}`} label={a.libelle} value={valeurs[a.cle] ?? 3}
              onChange={(e) => { setRefus(null); setSaisie({ ...valeurs, [a.cle]: Number(e.target.value) }); }}
              className={valeurs[a.cle] !== lues[a.cle] ? '[&_select]:!border-marque' : undefined}>
              {CANAUX_ALERTE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Choix>
          ))}
        </div>
      )}
      <BarreEnregistrer modifications={changes.length} enCours={enCours} refus={refus}
        onAnnuler={() => { setSaisie(null); setRefus(null); }}
        onEnregistrer={async () => {
          setEnCours(true);
          try {
            await Clients.modifierReglages(Object.fromEntries(changes.map((a) => [a.cle, valeurs[a.cle]])));
            await reservation.recharger();
            setSaisie(null);
          } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
        }} />
    </Carte>
  );
};

const Liste: React.FC<{ d: Donnees }> = ({ d }) => (
  <div className="flex flex-col gap-5">
    <div className="flex flex-wrap items-end gap-4">
      <p className="min-w-0 flex-1 font-charte text-secondaire text-second">
        Dans chaque case : <Coche /> ce type reçoit le texte commun du message ;{' '}
        <strong className="font-semibold text-marque">adapté</strong>, il reçoit un texte écrit pour lui ;{' '}
        <strong className="font-semibold text-texte">—</strong>, ce message ne part pas pour ce type.
      </p>
      <Bouton intention="borde" onClick={() => { window.location.hash = 'reglages/messages/mise-en-page'; }}>Mise en page des e-mails</Bouton>
    </div>
    <Tableau d={d} groupe="rdv" />
    <Tableau d={d} groupe="stage" />
    <Tableau d={d} groupe="oracle" />
    <Secondaire>
      Les délais se règlent dans <a href="#reglages/regles" className={LIEN}>Règles</a>, pour tous les types.
      {' '}Les infos pratiques d’un stage restent écrites à la main, une semaine avant : « Écrire aux inscrits », dans l’onglet Messages du stage.
    </Secondaire>
    <MesAlertes />
  </div>
);

// ─── Un message ─────────────────────────────────────────────────────────────

type Brouillon = { objet: string; corps: string };
const clef = (cible: string, canal: Canal) => `${cible}|${canal}`;

const EditeurMessage: React.FC<{ d: Donnees; m: Message; cibleVenue: string | null; recharger: () => Promise<void> }> = ({ d, m, cibleVenue, recharger }) => {
  const colonnes = ciblesDe(d, m);
  const evenement = cibleVenue?.startsWith('evenement:') ? cibleVenue : null;
  // Un évènement : ses textes et son état ne sont pas dans la lecture générale.
  const [propres, setPropres] = useState<{ textes: Clients.TexteMessage[]; etats: Clients.EtatMessageCible[] } | null>(null);
  useEffect(() => {
    if (!evenement) return;
    let vivant = true;
    Clients.lireMessagesCible(evenement).then((r) => { if (vivant) setPropres(r); }).catch(() => { if (vivant) setPropres({ textes: [], etats: [] }); });
    return () => { vivant = false; };
  }, [evenement]);
  const textes = useMemo(() => [...d.textes, ...(propres?.textes ?? [])], [d.textes, propres]);
  const etats = useMemo(() => [...d.etats, ...(propres?.etats ?? [])], [d.etats, propres]);

  const [brouillons, setBrouillons] = useState<Record<string, Brouillon>>({});
  /** Les types qu'on vient d'adapter, pas encore enregistrés. */
  const [nouveaux, setNouveaux] = useState<string[]>([]);
  const etat = (cible: string) => (nouveaux.includes(cible) ? 'adapte' : etatDe({ etats, textes }, m.cle, cible));

  // Les types qu'on peut adapter : aucun pour les stages, dont la seule colonne est le texte commun.
  const types = colonnes.filter((c) => c.cible !== 'commun');
  const adaptes = types.filter((c) => etat(c.cible) === 'adapte');
  const communs = types.filter((c) => etat(c.cible) === 'commun');
  const coupes = colonnes.filter((c) => etat(c.cible) === 'off');
  // Un seul texte, sans type à adapter : les stages, et les commandes de l'Oracle.
  const pourStages = m.groupe !== 'rdv';
  const quoi = m.groupe === STAGE ? 'stage' : 'commande';
  const evenementAdapte = evenement !== null && etat(evenement) === 'adapte';

  const depart = (): string => {
    if (evenement && evenementAdapte) return evenement;
    if (cibleVenue && etat(cibleVenue) === 'adapte') return cibleVenue;
    return 'commun';
  };
  const [choisi, setChoisi] = useState<string>(depart);
  // L'état d'un évènement arrive après le premier rendu : s'il a son texte, on l'ouvre.
  useEffect(() => { if (evenementAdapte) setChoisi(evenement!); }, [evenementAdapte, evenement]);
  const [canal, setCanal] = useState<Canal>('email');
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [fenetre, setFenetre] = useState<null | 'adapter' | 'coupes' | 'versions'>(null);
  const editeur = useRef<EditeurATagsPoignee>(null);

  // Le texte affiché : le brouillon, sinon le texte lu, sinon — pour un texte adapté
  // tout neuf — le texte commun, comme point de départ.
  const lu = (cible: string, k: Canal) => texteLu(textes, m.cle, cible, k);
  const valeur = (cible: string, k: Canal): Brouillon => {
    const b = brouillons[clef(cible, k)];
    if (b) return b;
    const t = lu(cible, k) ?? lu('commun', k);
    return { objet: t?.objet ?? '', corps: t?.corps ?? '' };
  };
  // Ce qui diffère de ce qui est en service — pour un texte adapté tout neuf, du texte
  // commun dont il part. Un type qu'on vient d'adapter sans rien changer garde au moins
  // son e-mail : l'avoir adapté, c'est vouloir son texte.
  const differe = (cible: string, c: Canal, b: Brouillon) => {
    const t = lu(cible, c) ?? lu('commun', c);
    return t ? t.objet !== b.objet || t.corps !== b.corps : !!(b.objet || b.corps);
  };
  const modifies = Object.entries(brouillons).filter(([k, b]) => {
    const [cible, c] = k.split('|') as [string, Canal];
    if (differe(cible, c, b)) return true;
    return nouveaux.includes(cible) && c === m.canaux[0]
      && !m.canaux.some((x) => brouillons[clef(cible, x)] && differe(cible, x, brouillons[clef(cible, x)]));
  });
  useGardeQuitter(modifies.length > 0);

  const courant = valeur(choisi, canal);
  const enService = lu(choisi, canal);
  const poser = (b: Brouillon) => { setRefus(null); setBrouillons((x) => ({ ...x, [clef(choisi, canal)]: b })); };
  const libelleCible = (cible: string) => (cible === 'commun' ? 'Texte commun'
    : cible === evenement ? 'Texte adapté à ce stage' : `Texte adapté à ${colonnes.find((c) => c.cible === cible)?.libelle ?? cible}`);
  // L'exemple de l'aperçu : le type d'où l'on vient, sinon un type payant qui reçoit le texte commun.
  const typeAffiche = colonnes.find((c) => c.cible === (choisi === 'commun'
    ? cibleVenue ?? (communs.find((x) => !x.type?.offert) ?? communs[0])?.cible : choisi))?.type;
  const page = d.miseEnPage.valeurs;
  const valeursExemple = useMemo(() => exemples(page, typeAffiche), [page, typeAffiche]);
  const valeursLongues = useMemo(() => exemplesLongs(page, typeAffiche), [page, typeAffiche]);

  const adapter = (cible: string) => {
    // Le texte commun comme point de départ, pour chaque canal.
    const copies = Object.fromEntries(m.canaux.map((k) => {
      const t = lu('commun', k);
      return [clef(cible, k), { objet: t?.objet ?? '', corps: t?.corps ?? '' }];
    }));
    setBrouillons((x) => ({ ...copies, ...x }));
    setNouveaux((x) => [...new Set([...x, cible])]);
    setChoisi(cible);
    setFenetre(null);
  };

  const relire = async () => {
    await recharger();
    if (evenement) setPropres(await Clients.lireMessagesCible(evenement));
  };

  const enregistrer = async () => {
    setEnCours(true);
    setRefus(null);
    try {
      for (const [k, b] of modifies) {
        const [cible, c] = k.split('|') as [string, Canal];
        if (c === 'email' && (!b.objet.trim() || !b.corps.trim())) throw new Error(`${libelleCible(cible)} : l’objet et le texte de l’e-mail sont obligatoires.`);
        await Clients.ecrireMessage(m.cle, { canal: c, cible, objet: c === 'sms' ? null : b.objet, corps: b.corps, version: lu(cible, c)?.version ?? 0 });
      }
      setBrouillons({});
      setNouveaux([]);
      await relire();
    } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  const oublier = (cible: string) => setBrouillons((x) => Object.fromEntries(Object.entries(x).filter(([k]) => !k.startsWith(`${cible}|`))));

  /** « Supprimer ce texte adapté » : le type reçoit de nouveau le texte commun ; l'ancien texte reste dans les versions. */
  const supprimer = async () => {
    const cible = choisi;
    if (nouveaux.includes(cible)) {
      oublier(cible);
      setNouveaux((x) => x.filter((c) => c !== cible));
      setChoisi('commun');
      return;
    }
    setEnCours(true);
    try {
      await Clients.changerEtatMessage(m.cle, cible, 'commun');
      oublier(cible);
      setChoisi('commun');
      await relire();
    } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  const cartes: { cible: string; pour: string }[] = [
    { cible: 'commun', pour: pourStages
      ? (etat('commun') === 'off' ? `ne part pour aucun${quoi === 'commande' ? 'e' : ''} ${quoi}` : m.groupe === STAGE ? 'reçu par tous les stages qui n’ont pas leur texte' : 'reçu pour toutes les commandes')
      : communs.length ? `reçu par ${listeEnFrancais(communs.map((c) => c.libelle))}` : 'reçu par aucun type pour l’instant' },
    ...adaptes.map((c) => ({ cible: c.cible, pour: `reçu par ${c.libelle} seulement` })),
    ...(evenementAdapte ? [{ cible: evenement!, pour: 'reçu par les inscrits de ce stage seulement' }] : []),
  ];
  const venu = cibleVenue && cibleVenue !== evenement ? types.find((c) => c.cible === cibleVenue) : undefined;
  const variables = canal === 'sms' ? m.variables.filter((v) => !['questionnaire', 'lieu', 'enregistrement'].includes(v)) : m.variables;
  const idObjet = `message-${m.cle}-objet`;
  const idCorps = `message-${m.cle}-corps`;
  const ciblesCoupes: Cible[] = [...colonnes, ...(evenement ? [{ cible: evenement, libelle: 'ce stage' }] : [])];

  return (
    <div className="flex flex-col gap-5 font-charte">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <a href="#reglages/messages" className={cx(LIEN, 'text-secondaire')}>‹ Messages</a>
          <h3 className={CLASSES_TITRE_ZONE}>{m.libelle}{m.groupe === 'stage' ? ' · stages' : m.groupe === 'oracle' ? ' · Oracle' : ''}</h3>
        </div>
        <Bouton intention="souligne" onClick={() => setFenetre('versions')}>Versions</Bouton>
      </div>

      <Declencheur m={m} r={d.reglages} />

      <section className="flex flex-col gap-2" aria-labelledby="textes-du-message">
        <Etiquette as="h2" id="textes-du-message">Ce message existe en {cartes.length} texte{cartes.length > 1 ? 's' : ''}</Etiquette>
        <div role="tablist" aria-label="Textes de ce message" className="flex flex-wrap items-stretch gap-3">
          {cartes.map((c) => {
            const sel = c.cible === choisi;
            return (
              <button key={c.cible} type="button" role="tab" aria-selected={sel} onClick={() => setChoisi(c.cible)}
                className={cx('flex min-w-0 flex-[1_1_280px] flex-col gap-0.5 rounded-carte border bg-surface px-4 py-3 text-left shadow-carte',
                  sel ? 'border-marque ring-1 ring-marque' : 'border-bord hover:border-champ', FOCUS)}>
                <span className={cx('font-semibold', sel ? 'text-marque' : 'text-texte')}>{libelleCible(c.cible)}{nouveaux.includes(c.cible) ? ' · pas encore enregistré' : ''}</span>
                <span className="text-secondaire text-second">{c.pour}</span>
              </button>
            );
          })}
          {evenement && !evenementAdapte
            ? <Bouton intention="borde" className="!h-auto min-h-16" onClick={() => adapter(evenement)}>Adapter pour ce stage</Bouton>
            : !evenement && communs.length > 0 && <Bouton intention="borde" className="!h-auto min-h-16" onClick={() => setFenetre('adapter')}>Adapter pour un autre type</Bouton>}
        </div>
        <Secondaire>
          {pourStages
            ? (etat('commun') === 'off' ? `Ne part pour aucun${quoi === 'commande' ? 'e' : ''} ${quoi}. ` : `Part pour tou${quoi === 'commande' ? 'tes les commandes' : 's les stages'}. `)
            : coupes.length ? `Ne part pas pour ${listeEnFrancais(coupes.map((c) => c.libelle))}. ` : 'Part pour tous les types. '}
          <button type="button" className={LIEN} onClick={() => setFenetre('coupes')}>Modifier</button>
        </Secondaire>
      </section>

      {venu && etat(venu.cible) === 'commun' && choisi === 'commun' && (
        <Carte className="flex flex-wrap items-center gap-3 bg-bas px-4 py-3">
          <span className="min-w-0 flex-1">{venu.libelle} reçoit le texte commun, affiché ci-dessous.</span>
          <Bouton taille="petit" intention="borde" onClick={() => adapter(venu.cible)}>Écrire un texte adapté pour {venu.libelle}</Bouton>
        </Carte>
      )}
      {venu && etat(venu.cible) === 'off' && (
        <Carte className="flex flex-wrap items-center gap-3 bg-bas px-4 py-3">
          <span className="min-w-0 flex-1">Ce message ne part pas pour {venu.libelle}.</span>
          <Bouton taille="petit" intention="borde" onClick={() => setFenetre('coupes')}>Modifier</Bouton>
        </Carte>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <Carte as="section" aria-labelledby="texte-choisi" className="flex min-w-0 flex-[1_1_480px] flex-col gap-3.5 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <TitreCarte id="texte-choisi" className="flex-1">{libelleCible(choisi)}</TitreCarte>
            {choisi !== 'commun' && <Bouton taille="petit" intention="souligne" disabled={enCours} onClick={() => void supprimer()}>Supprimer ce texte adapté</Bouton>}
          </div>
          {m.canaux.length > 1 && (
            <Positions libelle="Canal" valeur={canal} onChange={(k) => setCanal(k)}
              options={m.canaux.map((k) => ({ valeur: k, libelle: LIBELLE_CANAL[k] }))} />
          )}
          {canal === 'email' && (
            <div className="flex flex-col gap-1">
              <span id={`${idObjet}-label`} className={CLASSES_LIBELLE}>Objet</span>
              <EditeurATags key={`${choisi}|objet`} id={idObjet} labelledBy={`${idObjet}-label`} uneLigne valeur={courant.objet} libelles={d.champs}
                onChange={(objet) => poser({ ...courant, objet })} modifie={!!enService && courant.objet !== enService.objet} />
            </div>
          )}
          <div className="flex flex-col gap-1">
            <span id={`${idCorps}-label`} className={CLASSES_LIBELLE}>{canal === 'sms' ? 'Texte du SMS' : 'Texte'}</span>
            <EditeurATags key={`${choisi}|${canal}`} ref={editeur} id={idCorps} labelledBy={`${idCorps}-label`} valeur={courant.corps} libelles={d.champs}
              onChange={(corps) => poser({ ...courant, corps })} className={canal === 'sms' ? '!min-h-24' : undefined}
              modifie={!!enService && courant.corps !== enService.corps} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="pr-1 text-secondaire text-second">Insérer :</span>
            {variables.map((v) => (
              <Bouton key={v} taille="petit" intention="borde" onMouseDown={(e) => e.preventDefault()} onClick={() => editeur.current?.inserer(v)}>{d.champs[v] ?? v}</Bouton>
            ))}
          </div>
          {!enService && choisi === 'commun' && (
            <Secondaire>Pas encore écrit : {canal === 'sms' ? 'ce SMS ne part pas tant qu’il est vide.' : 'cet e-mail attend son texte pour partir.'}</Secondaire>
          )}
          <Secondaire>
            Les étiquettes violettes sont remplacées à l’envoi. Une étiquette sans valeur supprime sa ligne : « Règlement sur place » disparaît pour une séance à distance.
            {canal === 'email' ? ' Un paragraphe par bloc séparé d’une ligne vide.' : ' Un texte vide coupe ce SMS.'}
          </Secondaire>
        </Carte>

        <div className="flex min-w-[300px] flex-[0_1_420px] flex-col gap-2.5">
          <div className="flex items-center gap-2">
            <Etiquette as="h2" className="flex-1">Ce que la personne reçoit</Etiquette>
            <Secondaire>exemple : {typeAffiche?.libelle ?? (m.groupe === 'stage' ? 'Stage' : m.groupe === 'oracle' ? 'Commande' : 'Séance')} · Camille</Secondaire>
          </div>
          {canal === 'email'
            ? <ApercuEmail cle={m.cle} objet={courant.objet} corps={courant.corps} valeurs={valeursExemple} page={page} />
            : <ApercuSms corps={courant.corps} valeurs={valeursExemple} valeursLongues={valeursLongues} page={page} />}
        </div>
      </div>

      <BarreEnregistrer modifications={modifies.length} enCours={enCours} refus={refus}
        onAnnuler={() => { setBrouillons({}); setNouveaux([]); setRefus(null); setChoisi(depart()); }}
        onEnregistrer={() => void enregistrer()} />

      <Fenetre ouverte={fenetre === 'adapter'} titre="Adapter pour un autre type" onFermer={() => setFenetre(null)}>
        <div className="flex flex-col gap-2">
          <Secondaire>Le texte commun sert de point de départ. Lui ne change pas.</Secondaire>
          {communs.map((c) => (
            <Bouton key={c.cible} intention="borde" className="justify-start" onClick={() => adapter(c.cible)}>{c.libelle}</Bouton>
          ))}
        </div>
      </Fenetre>

      {fenetre === 'coupes' && (
        <FenetreCoupes m={m} cibles={ciblesCoupes} etat={etat}
          onFermer={() => setFenetre(null)}
          onFait={async () => { setFenetre(null); await relire(); }} />
      )}

      {fenetre === 'versions' && (
        <FenetreVersions cle={m.cle} canal={canal} cible={choisi} titre={`${libelleCible(choisi)} · ${LIBELLE_CANAL[canal]}`}
          onFermer={() => setFenetre(null)}
          onReprendre={(b) => { poser(b); setFenetre(null); }} />
      )}
    </div>
  );
};

/** « Ne part pas pour… Modifier » : une case par type ; décochée, le message ne part pas pour lui. */
const FenetreCoupes: React.FC<{
  m: Message; cibles: Cible[]; etat: (cible: string) => Clients.EtatMessage; onFermer: () => void; onFait: () => Promise<void>;
}> = ({ m, cibles, etat, onFermer, onFait }) => {
  const [part, setPart] = useState<Record<string, boolean>>(() => Object.fromEntries(cibles.map((c) => [c.cible, etat(c.cible) !== 'off'])));
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const changes = cibles.filter((c) => part[c.cible] !== (etat(c.cible) !== 'off'));
  return (
    <Fenetre ouverte titre={`${m.libelle} : pour qui`} onFermer={onFermer}
      actions={<>
        <Bouton intention="souligne" onClick={onFermer}>Annuler</Bouton>
        <Bouton disabled={enCours || !changes.length} onClick={async () => {
          setEnCours(true);
          try {
            // Rétabli, un type reprend le texte commun ; son ancien texte adapté reste dans les versions.
            for (const c of changes) await Clients.changerEtatMessage(m.cle, c.cible, part[c.cible] ? 'commun' : 'off');
            await onFait();
          } catch (e) { setRefus(messageDe(e)); setEnCours(false); }
        }}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Bouton>
      </>}>
      <div className="flex flex-col gap-1">
        <Secondaire>Coché : le message part. Décoché : il ne part pas pour ce type.</Secondaire>
        {cibles.map((c) => (
          <label key={c.cible} className="flex min-h-11 items-center gap-3 md:min-h-10">
            <input type="checkbox" className="size-[18px] accent-[var(--marque)]" checked={part[c.cible]} onChange={(e) => setPart({ ...part, [c.cible]: e.target.checked })} />
            <span className="first-letter:uppercase">{c.libelle}</span>
          </label>
        ))}
        {refus && <p className="text-sens-erreur">× {refus}</p>}
      </div>
    </Fenetre>
  );
};

const FenetreVersions: React.FC<{
  cle: string; canal: Canal; cible: string; titre: string; onFermer: () => void; onReprendre: (b: Brouillon) => void;
}> = ({ cle, canal, cible, titre, onFermer, onReprendre }) => {
  const lecture = useLecture(() => Clients.lireVersionsMessage(cle, canal, cible), [cle, canal, cible]);
  return (
    <Fenetre ouverte titre={`Versions · ${titre}`} onFermer={onFermer}>
      {lecture.phase !== 'prete' ? <EtatLecture lecture={lecture} /> : lecture.donnees.versions.length === 0
        ? <Secondaire>Ce texte n’a pas encore été enregistré.</Secondaire>
        : (
          <ul className="flex flex-col divide-y divide-bord">
            {lecture.donnees.versions.map((v, i) => (
              <li key={v.version} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Version {v.version}{i === 0 ? ' · en service' : ''}</p>
                  <Secondaire>{new Date(v.modifieLe).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}</Secondaire>
                  <p className="truncate text-secondaire text-second">{v.objet || v.corps.split('\n')[0]}</p>
                </div>
                {i > 0 && <Bouton taille="petit" intention="borde" onClick={() => onReprendre({ objet: v.objet, corps: v.corps })}>Reprendre ce texte</Bouton>}
              </li>
            ))}
          </ul>
        )}
    </Fenetre>
  );
};

// ─── La mise en page ────────────────────────────────────────────────────────

const memePage = (a: MiseEnPage, b: MiseEnPage) => (Object.keys(a) as (keyof MiseEnPage)[]).every((k) => a[k] === b[k]);

const EXEMPLES_MISE_EN_PAGE = [
  { cle: 'seance_confirmation', libelle: 'Confirmation · Séance' },
  { cle: 'seance_paiement_rappel', libelle: 'Rappel de paiement · Séance' },
  { cle: 'inscription_confirmation', libelle: 'Confirmation d’inscription · Stage' },
  { cle: 'inscription_paiement_attente', libelle: 'Paiement en attente · Stage' },
] as const;

const MiseEnPagePage: React.FC<{ d: Donnees; recharger: () => Promise<void> }> = ({ d, recharger }) => {
  const lue = d.miseEnPage.valeurs;
  const [saisie, setSaisie] = useState<MiseEnPage | null>(null);
  const [exemple, setExemple] = useState<string>(EXEMPLES_MISE_EN_PAGE[0].cle);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const page = saisie ?? lue;
  const modifiee = !memePage(page, lue);
  useGardeQuitter(modifiee);
  const type = d.types.find((t) => t.lieu === 'sur_place' && !t.offert);
  const valeurs = useMemo(() => exemples(page, type), [page, type]);
  const valeursLongues = useMemo(() => exemplesLongs(page, type), [page, type]);
  const poser = (k: keyof MiseEnPage, v: string) => { setRefus(null); setSaisie({ ...page, [k]: v }); };
  const champ = (k: keyof MiseEnPage, label: string, aide?: string, className?: string) => (
    <Champ id={`mise-en-page-${k}`} label={label} aide={aide} value={page[k]} onChange={(e) => poser(k, e.target.value)}
      className={cx(page[k] !== lue[k] && '[&_input]:!border-marque', className)} />
  );
  const texteExemple = texteLu(d.textes, exemple, 'commun', 'email');
  const smsExemple = texteLu(d.textes, 'seance_rappel', 'commun', 'sms');
  const couleurConnue = COULEURS_ACCENT.find((c) => c.valeur.toUpperCase() === page.couleur.toUpperCase());

  return (
    <div className="flex flex-col gap-5 font-charte">
      <div>
        <a href="#reglages/messages" className={cx(LIEN, 'text-secondaire')}>‹ Messages</a>
        <h3 className={CLASSES_TITRE_ZONE}>Mise en page</h3>
        <Secondaire>L’habillage commun à tous les messages. Le texte de chaque message vient au milieu.</Secondaire>
      </div>
      <div className="flex flex-wrap items-start gap-8">
        <div className="flex min-w-0 max-w-[560px] flex-[1_1_440px] flex-col gap-4">
          <Carte as="section" aria-labelledby="mep-entete" className="flex flex-col gap-3.5 px-5 py-4">
            <TitreCarte id="mep-entete">En-tête</TitreCarte>
            <Secondaire>Le logo de Luminose, en haut de chaque e-mail : il ne se change pas d’ici.</Secondaire>
            <div className="flex flex-col gap-1.5">
              <span id="mep-couleur" className={CLASSES_LIBELLE}>Couleur d’accent</span>
              <div role="radiogroup" aria-labelledby="mep-couleur" className="flex flex-wrap items-center gap-2">
                {COULEURS_ACCENT.map((c) => {
                  const on = c.valeur.toUpperCase() === page.couleur.toUpperCase();
                  return (
                    <button key={c.valeur} type="button" role="radio" aria-checked={on} aria-label={c.nom} title={c.nom}
                      onClick={() => poser('couleur', c.valeur)} style={{ background: c.valeur }}
                      className={cx('size-[30px] rounded-full', on ? 'ring-2 ring-texte ring-offset-2 ring-offset-surface' : 'ring-1 ring-bord', FOCUS)} />
                  );
                })}
                <span className="pl-1.5 text-secondaire text-second">{couleurConnue?.nom ?? page.couleur}</span>
              </div>
            </div>
          </Carte>
          <Carte as="section" aria-labelledby="mep-expediteur" className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
            <TitreCarte id="mep-expediteur" className="sm:col-span-2">Expéditeur</TitreCarte>
            <Secondaire className="sm:col-span-2">Les e-mails partent de votre compte Google, celui de Réglages › Agenda.</Secondaire>
            {champ('expediteurNom', 'Nom affiché', 'Vide : le nom de votre compte Google.')}
            {champ('repondreA', 'Adresse de réponse', 'Vide : on vous répond sur le compte Google.')}
          </Carte>
          <Carte as="section" aria-labelledby="mep-signature" className="grid grid-cols-1 gap-3.5 px-5 py-4 sm:grid-cols-2">
            <TitreCarte id="mep-signature" className="sm:col-span-2">Signature et pied</TitreCarte>
            {champ('signatureNom', 'Nom')}
            {champ('signatureTitre', 'Titre')}
            {champ('mention', 'Ligne de plus', 'Vide : rien ne s’affiche.', 'sm:col-span-2')}
            {champ('lienTexte', 'Lien du pied')}
            {champ('lienAdresse', 'Adresse du lien', 'Commence par https://')}
            {champ('email', 'E-mail du pied', 'Affiché sous la signature. Vide : rien.', 'sm:col-span-2')}
          </Carte>
          <Carte as="section" aria-labelledby="mep-valeurs" className="flex flex-col gap-3.5 px-5 py-4">
            <TitreCarte id="mep-valeurs">Ce que les textes reprennent</TitreCarte>
            {!page.iban && (
              <p role="status" className="rounded-carte border border-sens-alerte bg-sens-alerte-fond px-3 py-2 text-secondaire text-sens-alerte">
                <span className="font-semibold">Pas d’IBAN.</span> Le message « Paiement en attente » d’un stage ne part pas : il attend dans « À traiter ». Dans les autres messages, la ligne du virement disparaît.
              </p>
            )}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[1fr_12rem]">
              {champ('iban', 'IBAN', 'Vérifié à l’enregistrement.')}
              {champ('bic', 'BIC', '8 ou 11 signes.')}
            </div>
            <Secondaire>L’étiquette « Coordonnées bancaires » les reprend dans un encadré : l’IBAN, le BIC, et l’objet du virement (le nom de la personne et la date).</Secondaire>
            {!page.telephone && (
              <p role="status" className="rounded-carte border border-sens-alerte bg-sens-alerte-fond px-3 py-2 text-secondaire text-sens-alerte">
                <span className="font-semibold">Pas de téléphone.</span> L’étiquette « Mon téléphone » laisse sa ligne vide, et le pied des e-mails n’en a pas.
              </p>
            )}
            {champ('telephone', 'Mon téléphone', 'Repris par l’étiquette « Mon téléphone » et dans le pied des e-mails.')}
          </Carte>
          <Carte as="section" aria-labelledby="mep-sms" className="flex flex-col gap-3.5 px-5 py-4">
            <TitreCarte id="mep-sms">SMS</TitreCarte>
            {!page.smsExpediteur && (
              <p role="status" className="rounded-carte border border-sens-alerte bg-sens-alerte-fond px-3 py-2 text-secondaire text-sens-alerte">
                <span className="font-semibold">Pas de nom d’expéditeur.</span> Les SMS partent par Brevo sous ce nom : tant qu’il est vide, ils attendent.
              </p>
            )}
            {champ('smsExpediteur', 'Nom d’expéditeur', 'Onze lettres ou chiffres au plus, sans accent ni espace. Par exemple : Luminose.')}
            {!page.finSms && (
              <p role="status" className="rounded-carte border border-sens-alerte bg-sens-alerte-fond px-3 py-2 text-secondaire text-sens-alerte">
                <span className="font-semibold">Pas de fin de SMS.</span> Personne ne peut répondre à un SMS envoyé sous un nom : sans votre numéro ici, la personne n’a aucun moyen de vous joindre.
              </p>
            )}
            {champ('finSms', 'Fin de chaque SMS', 'On ne peut pas répondre à un SMS envoyé sous un nom : gardez-y votre numéro. Vide : rien n’est ajouté.')}
          </Carte>
          <BarreEnregistrer modifications={modifiee ? 1 : 0} enCours={enCours} refus={refus}
            onAnnuler={() => { setSaisie(null); setRefus(null); }}
            onEnregistrer={async () => {
              setEnCours(true);
              try { await Clients.ecrireMiseEnPage(page, d.miseEnPage.version); await recharger(); setSaisie(null); }
              catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
            }} />
        </div>

        <div className="sticky top-4 flex min-w-0 max-w-[520px] flex-[1_1_420px] flex-col gap-2.5">
          <div className="flex items-end gap-2">
            <Etiquette as="h2" className="flex-1 pb-2.5">Aperçu</Etiquette>
            <Choix id="mep-apercu" label="Message de l’aperçu" masquerLabel value={exemple} onChange={(e) => setExemple(e.target.value)} className="w-64">
              {EXEMPLES_MISE_EN_PAGE.map((x) => <option key={x.cle} value={x.cle}>{x.libelle}</option>)}
            </Choix>
          </div>
          {texteExemple
            ? <ApercuEmail cle={exemple} objet={texteExemple.objet} corps={texteExemple.corps} valeurs={valeurs} page={page} />
            : <Secondaire>Ce message n’a pas encore de texte commun.</Secondaire>}
          {smsExemple && (
            <Carte className="flex flex-col gap-1 px-3.5 py-3">
              <Etiquette as="span">SMS de rappel</Etiquette>
              <ApercuSms corps={smsExemple.corps} valeurs={valeurs} valeursLongues={valeursLongues} page={page} />
            </Carte>
          )}
        </div>
      </div>
    </div>
  );
};

// ─── L'écran ────────────────────────────────────────────────────────────────

export const MessagesReglages: React.FC = () => {
  const lecture = useLecture(() => Clients.lireMessages(), []);
  const vue = useVue();
  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} />;
  const d = lecture.donnees;
  if (vue.page === 'mise-en-page') return <MiseEnPagePage d={d} recharger={lecture.recharger} />;
  const m = vue.page === 'message' ? d.messages.find((x) => x.cle === vue.cle) : undefined;
  if (m && vue.page === 'message') return <EditeurMessage key={`${m.cle}|${vue.cible ?? ''}`} d={d} m={m} cibleVenue={vue.cible} recharger={lecture.recharger} />;
  return <Liste d={d} />;
};

export default MessagesReglages;
