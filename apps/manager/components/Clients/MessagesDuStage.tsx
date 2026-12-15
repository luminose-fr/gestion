/**
 * L'onglet Messages d'un stage (lot 07, maquette StageMessages) : ce qui part
 * seul pour ce stage et d'où vient son texte, le journal des envois, et
 * « Écrire aux inscrits » — les infos pratiques, écrites à la main une semaine
 * avant (décision du 25/11), préremplies du dernier envoi du même type de stage.
 *
 * Le journal ne montre que des faits d'envoi : quel message, à qui, quand, et
 * s'il est parti. Jamais le texte envoyé à une personne.
 */
import React, { useState } from 'react';
import { Bouton, Carte, Fenetre, FOCUS, Pastille, Secondaire, TitreCarte, CLASSES_LIBELLE, GRAISSE_MOYENNE, type TonPastille } from '../charte';
import * as Clients from '../../services/clientsService';
import { EtatLecture, messageDe, useLecture } from './commun';
import { EditeurATags, type EditeurATagsPoignee } from '../Settings/EditeurATags';
import { adresseMessage } from '../Settings/MessagesReglages';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

const MESSAGES: Record<string, { libelle: string; quand: string }> = {
  inscription_confirmation: { libelle: 'Confirmation d’inscription', quand: 'quand le paiement est reçu' },
  inscription_paiement_attente: { libelle: 'Paiement en attente', quand: 'inscription par virement' },
  inscription_paiement_carte: { libelle: 'Paiement par carte non abouti', quand: 'paiement par carte commencé, non abouti' },
  inscription_relance: { libelle: 'Rappel de paiement', quand: 'inscription toujours pas payée' },
  inscription_annulation: { libelle: 'Annulation', quand: 'si l’inscription est annulée' },
  evenement_infos: { libelle: 'Infos pratiques', quand: 'écrites par vous' },
};

const CHAMPS: Record<string, string> = { prenom: 'Prénom', evenement: 'Nom de l’évènement', dates: 'Dates', lieu: 'Lieu' };

const MOTIFS: Record<string, string> = {
  sans_destinataire: 'Pas d’adresse', sans_confirmation: 'Non confirmé', objet_absent: 'Inscription effacée',
};

const etatEnvoi = (e: Clients.MessagesEvenement['envois'][number]): { ton: TonPastille; signe: string; libelle: string } => {
  if (e.etat === 'fait') return { ton: 'succes', signe: '✓', libelle: 'Envoyé' };
  if (e.etat === 'echec') return { ton: 'erreur', signe: '!', libelle: MOTIFS[e.motif ?? ''] ?? 'Échec' };
  if (e.etat === 'en_cours') return { ton: 'neutre', signe: '○', libelle: 'En cours' };
  return { ton: 'neutre', signe: '○', libelle: 'Prévu' };
};

const quandCourt = (instant: number) => {
  const d = new Date(instant);
  const aujourdhui = new Date();
  if (d.toDateString() === aujourdhui.toDateString()) return `auj., ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
  return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
};

export const MessagesDuStage: React.FC<{
  evenementId: string; libelleType: string; inscrits: number; ecrire: boolean; onFermerEcrire: () => void;
}> = ({ evenementId, libelleType, inscrits, ecrire, onFermerEcrire }) => {
  const lecture = useLecture(() => Clients.lireMessagesEvenement(evenementId), [evenementId]);
  const [tout, setTout] = useState(false);
  const [brouillon, setBrouillon] = useState<{ objet: string; corps: string } | null>(null);
  const [refus, setRefus] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const editeur = React.useRef<EditeurATagsPoignee>(null);

  if (lecture.phase !== 'prete') return <EtatLecture lecture={lecture} />;
  const d = lecture.donnees;
  const envois = tout ? d.envois : d.envois.slice(0, 7);
  const texte = brouillon ?? { objet: d.infos.objet, corps: d.infos.corps };
  const source = (s: string) => ({
    evenement: { texte: 'Texte adapté à ce stage', marque: true },
    format: { texte: `Texte du type ${libelleType}`, marque: false },
    commun: { texte: 'Texte commun', marque: false },
    off: { texte: 'Ne part pas', marque: false },
  }[s] ?? { texte: s, marque: false });

  const fermer = () => { setBrouillon(null); setRefus(null); onFermerEcrire(); };
  const envoyer = async () => {
    if (!texte.objet.trim() || !texte.corps.trim()) { setRefus('L’objet et le texte sont obligatoires.'); return; }
    setEnCours(true);
    setRefus(null);
    try {
      await Clients.ecrireAuxInscrits(evenementId, texte.objet, texte.corps, d.infos.version);
      fermer();
      await lecture.recharger();
    } catch (e) { setRefus(messageDe(e)); } finally { setEnCours(false); }
  };

  return (
    <div className="flex max-w-[980px] flex-col gap-5">
      <Carte as="section" aria-labelledby="stage-automatiques">
        <div className="flex flex-wrap items-baseline gap-2 px-5 pb-2 pt-3.5">
          <TitreCarte id="stage-automatiques" className="flex-1">Ce qui part seul pour ce stage</TitreCarte>
          <a href="#reglages/flux/stages" className={cx('text-secondaire font-semibold text-marque underline-offset-[3px] hover:underline', FOCUS)}>Textes communs, dans Réglages › Flux</a>
        </div>
        <ul>
          {d.automatiques.map((a) => {
            const s = source(a.source);
            return (
              <li key={a.cle} className="flex flex-wrap items-center gap-4 border-t border-bord px-5 py-2.5">
                <span className="flex min-w-48 flex-1 flex-col">
                  <span className="font-semibold">{MESSAGES[a.cle]?.libelle ?? a.cle}</span>
                  <Secondaire>{MESSAGES[a.cle]?.quand}</Secondaire>
                </span>
                <span className={cx('w-56 text-secondaire', s.marque ? 'font-semibold text-marque' : 'text-second')}>{s.texte}</span>
                <span className="w-32 text-right text-secondaire text-second tabular-nums">{a.envois ? `${a.envois} envoyé${a.envois > 1 ? 's' : ''}` : '—'}</span>
                <a href={adresseMessage(a.cle, `evenement:${evenementId}`)}
                  className={cx('inline-flex h-8 w-28 items-center justify-end rounded-controle text-secondaire font-semibold text-marque underline-offset-[3px] hover:underline', FOCUS)}>
                  {a.source === 'evenement' ? 'Modifier' : 'Personnaliser'}
                </a>
              </li>
            );
          })}
        </ul>
      </Carte>

      <Carte as="section" aria-labelledby="stage-envoyes">
        <div className="flex flex-wrap items-baseline gap-2 px-5 pb-2 pt-3.5">
          <TitreCarte id="stage-envoyes" className="flex-1">Envoyés</TitreCarte>
          <Secondaire>{d.envois.length} message{d.envois.length > 1 ? 's' : ''} · du plus récent au plus ancien</Secondaire>
        </div>
        {d.envois.length === 0 ? <p className="border-t border-bord px-5 py-4 text-second">Rien n’est encore parti pour ce stage.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse whitespace-nowrap font-charte text-courant">
              <thead>
                <tr className={`border-t border-bord text-left text-etiquette text-second ${GRAISSE_MOYENNE}`}>
                  <th scope="col" className="px-5 py-2">Quand</th>
                  <th scope="col" className="px-3 py-2">Message</th>
                  <th scope="col" className="px-3 py-2">À</th>
                  <th scope="col" className="px-5 py-2 text-right">État</th>
                </tr>
              </thead>
              <tbody>
                {envois.map((e) => {
                  const etat = etatEnvoi(e);
                  const nom = `${e.personne.prenom} ${e.personne.nom}`.trim() || 'Sans nom';
                  return (
                    <tr key={e.id} className="border-t border-bord">
                      <td className="px-5 py-2 text-secondaire text-second">{quandCourt(e.quand)}</td>
                      <td className="px-3 py-2">{MESSAGES[e.cle]?.libelle ?? e.cle}</td>
                      <td className="px-3 py-2">
                        {e.personne.clientId
                          ? <a href={`#clients/${encodeURIComponent(e.personne.clientId)}`} className={cx('rounded-controle font-semibold hover:text-marque', FOCUS)}>{nom}</a>
                          : <span className="font-semibold">{nom}</span>}
                      </td>
                      <td className="px-5 py-2 text-right"><Pastille ton={etat.ton} signe={etat.signe}>{etat.libelle}</Pastille></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {d.envois.length > 7 && !tout && (
          <div className="border-t border-bord px-3 py-2">
            <Bouton taille="petit" intention="souligne" onClick={() => setTout(true)}>Voir les {d.envois.length - 7} plus anciens</Bouton>
          </div>
        )}
      </Carte>
      <Secondaire>« Écrire aux inscrits » part du dernier envoi de ce type de stage ; vous relisez, puis vous envoyez. Le message s’ajoute à cette liste.</Secondaire>

      <Fenetre ouverte={ecrire} large titre="Écrire aux inscrits" onFermer={fermer}
        actions={<>
          <Bouton intention="souligne" onClick={fermer} disabled={enCours}>Annuler</Bouton>
          <Bouton onClick={() => void envoyer()} disabled={enCours || inscrits === 0}>
            {enCours ? 'Envoi…' : `Envoyer à ${inscrits} inscrit${inscrits > 1 ? 's' : ''}`}
          </Bouton>
        </>}>
        <div className="flex flex-col gap-3.5">
          {d.infos.depuisUnAutre && <Secondaire>Repris du dernier envoi d’un stage du même type : relisez les dates et le lieu.</Secondaire>}
          {!d.infos.corps && <Secondaire>Premier envoi pour ce type de stage : le texte est à écrire.</Secondaire>}
          <div className="flex flex-col gap-1">
            <span id="infos-objet-label" className={CLASSES_LIBELLE}>Objet</span>
            <EditeurATags id="infos-objet" labelledBy="infos-objet-label" uneLigne valeur={texte.objet} libelles={CHAMPS}
              onChange={(objet) => { setRefus(null); setBrouillon({ ...texte, objet }); }} />
          </div>
          <div className="flex flex-col gap-1">
            <span id="infos-corps-label" className={CLASSES_LIBELLE}>Texte</span>
            <EditeurATags ref={editeur} id="infos-corps" labelledBy="infos-corps-label" valeur={texte.corps} libelles={CHAMPS}
              onChange={(corps) => { setRefus(null); setBrouillon({ ...texte, corps }); }} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="pr-1 text-secondaire text-second">Insérer :</span>
            {Object.entries(CHAMPS).map(([v, l]) => (
              <Bouton key={v} taille="petit" intention="borde" onMouseDown={(e) => e.preventDefault()} onClick={() => editeur.current?.inserer(v)}>{l}</Bouton>
            ))}
          </div>
          <Secondaire>Un e-mail par inscrit, dans la mise en page commune. Les places retenues reçoivent aussi le message.</Secondaire>
          {refus && <p role="alert" className="text-secondaire font-semibold text-sens-erreur">× {refus}</p>}
        </div>
      </Fenetre>
    </div>
  );
};
