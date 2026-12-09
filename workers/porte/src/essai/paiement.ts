/**
 * La page d'essai, ses deux parcours de paiement (SPEC §14.6.6) — recette
 * seulement. Elle tient lieu des pages du site : le site de recette est inerte
 * par construction et bloque Stancer.
 *
 * - **Payer une séance** : ouverte par le lien de paiement
 *   (`#paiement=<jeton>`), elle demande le paiement à la porte, attend que
 *   gestion l'ait créé chez Stancer, et y envoie. Au retour (`?retour=stancer`,
 *   jeton toujours après le `#`), elle demande l'état jusqu'à ce qu'il soit
 *   tranché.
 * - **S'inscrire à un stage** : un identifiant d'évènement, une identité
 *   fictive ; la porte rend le montant et l'adresse du paiement chez Stancer.
 *   Comme sur le site : un questionnaire de stage d'abord (adresse fictive),
 *   dont la clé rattache le questionnaire à l'inscription, et un code promo
 *   vérifié (`/v1/inscriptions/code-promo`) puis renvoyé avec l'inscription.
 *
 * Les deux parcours montrent la page de Stancer DANS la page (une fenêtre
 * intégrée, et ses messages), avec le lien en repli — l'essai du paiement dans
 * la page du site (v3.11).
 *
 * Comme le questionnaire : le jeton quitte l'adresse avant tout appel, et rien
 * n'est gardé dans le stockage du navigateur.
 */

/** Le script. `__PORTE__` : l'origine de la porte, encodée en JSON. */
export const SCRIPT_PAIEMENT = String.raw`
(() => {
  'use strict';
  const PORTE = __PORTE__;

  // 1. Le jeton d'un lien de paiement (#paiement=…) ou la référence d'une inscription
  //    (#inscription=…), lus après le « # », puis retirés de l'adresse.
  const lu = /^#paiement=([A-Za-z0-9._-]{1,512})$/.exec(location.hash);
  const luInscription = /^#inscription=([A-Za-z0-9_-]{16,64})$/.exec(location.hash);
  const retour = new URLSearchParams(location.search).get('retour');
  if (lu || luInscription) history.replaceState(null, '', location.pathname);
  const jeton = lu ? lu[1] : null;

  const $ = (id) => document.getElementById(id);
  const brut = (statut, texte) => { $('brut-paiement').textContent = 'HTTP ' + statut + (texte ? '\n' + texte : ' (corps vide)'); };
  const dire = (id, texte) => { $(id).textContent = texte; };
  const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
  // « jusqu’à 15 h 30 aujourd’hui », « jusqu’au 3 décembre à 15 h 30 » — à l'heure de Paris.
  const jusquA = (iso) => {
    const d = new Date(iso);
    const jour = (x) => x.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
    const heure = d.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit' }).replace(':', ' h ');
    return jour(d) === jour(new Date()) ? 'jusqu’à ' + heure + ' aujourd’hui'
      : 'jusqu’au ' + d.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'long' }) + ' à ' + heure;
  };
  const euros = (c) => (c / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

  const appeler = async (chemin, corps) => {
    try {
      const r = await fetch(PORTE + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
      const texte = await r.text();
      let json = null;
      try { json = texte ? JSON.parse(texte) : null; } catch { json = null; }
      brut(r.status, texte);
      return { statut: r.status, json };
    } catch {
      brut(0, 'réseau injoignable');
      return { statut: 0, json: null };
    }
  };

  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const nouvelleCle = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (o) => ALPHABET[o % 64]).join('');

  // 2. La page de Stancer, dans la page : une fenêtre intégrée, et le lien en repli. Stancer
  //    dit où il en est par des messages (statut, hauteur) — mais Safari sur iPhone ne les
  //    rend pas toujours (essai de Florent, 02/12/2026). La page ne compte donc pas sur eux :
  //    tant que la fenêtre est ouverte, elle demande l'état du paiement toutes les quatre
  //    secondes (sonder), et retire la fenêtre dès que c'est tranché. Les messages restent,
  //    en plus : « finished » fait vérifier sans attendre.
  const integrer = (url, cadre, lien, apres, sonder) => {
    lien.href = url;
    lien.hidden = false;
    // Un téléphone — écran étroit ou pointeur grossier, jamais le seul user-agent : la page
    // de Stancer en plein écran (choix de Florent, 02/12/2026), qui ramène ici après paiement.
    if (window.matchMedia('(max-width: 768px), (pointer: coarse)').matches) {
      location.assign(url);
      return;
    }
    const f = document.createElement('iframe');
    f.src = url;
    f.title = 'Paiement par carte (Stancer)';
    // Sans cadre, toute la largeur de la colonne, assez haute pour le formulaire et la
    // validation de la banque ; puis la hauteur que Stancer annonce.
    f.style.cssText = 'width:100%;height:820px;border:0;border-radius:12px;background:#fff;display:block';
    $(cadre).replaceChildren(f);
    let fini = false;
    const conclure = () => {
      if (fini) return;
      fini = true;
      f.remove();
      lien.hidden = true;
      apres();
      $(cadre).scrollIntoView({ block: 'center' });
    };
    const journal = $('stancer-messages');
    window.addEventListener('message', (e) => {
      if (e.origin !== 'https://payment.stancer.com' || e.source !== f.contentWindow || !e.data) return;
      journal.textContent += (e.data.status || '?') + (e.data.paymentStatus ? ' (' + e.data.paymentStatus + ')' : '') + '\n';
      if (e.data.height) f.style.height = Math.max(560, Math.min(1200, Number(e.data.height) + 24)) + 'px';
      if (e.data.status === 'finished' || e.data.status === 'error') conclure();
    });
    (async () => {
      for (let i = 0; i < 225 && !fini; i++) {
        await attendre(4000);
        if (fini) return;
        const p = await sonder();
        if (p === 'recu' || p === 'echoue') { journal.textContent += 'sondage : ' + p + '\n'; conclure(); }
      }
    })();
  };

  /** L'état d'un paiement, sans rien afficher : 'recu', 'echoue', 'en_cours', ou null. */
  const etatDe = async (chemin, corps) => {
    try {
      const r = await fetch(PORTE + chemin, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
      const j = r.status === 200 ? await r.json() : null;
      return j && j.ok === true ? j.paiement : null;
    } catch { return null; }
  };

  // 3. Payer une séance.
  const verifierSeance = async () => {
    dire('seance-etat', 'Vérification du paiement…');
    for (let i = 0; i < 20; i++) {
      const r = await appeler('/v1/paiement-seance/etat', { jeton });
      const p = r.json && r.json.ok ? r.json.paiement : null;
      if (p === 'recu') { dire('seance-etat', 'Paiement reçu : ' + euros(r.json.montant_centimes) + '. Merci.'); return; }
      if (p === 'echoue') { dire('seance-etat', 'Le paiement n’a pas abouti. Vous pouvez réessayer depuis le lien.'); return; }
      if (!r.json || r.json.ok !== true) { dire('seance-etat', 'Réponse inattendue : voir la réponse brute.'); return; }
      await attendre(3000);
    }
    dire('seance-etat', 'Toujours en attente : la confirmation arrivera par e-mail.');
  };

  const seance = async () => {
    $('seance').hidden = false;
    if (retour === 'stancer') { $('seance').scrollIntoView(); return verifierSeance(); }
    dire('seance-etat', 'Préparation du paiement…');
    for (let i = 0; i < 3; i++) {
      const r = await appeler('/v1/paiement-seance', { jeton });
      if (!r.json || r.json.ok !== true) {
        dire('seance-etat', r.json && r.json.motif === 'lien_invalide' ? 'Ce lien n’est plus valable.' : 'Réponse inattendue : voir la réponse brute.');
        return;
      }
      dire('seance-libelle', r.json.libelle + ' — ' + euros(r.json.montant_centimes));
      if (r.json.paiement === 'recu') { dire('seance-etat', 'Cette séance est déjà réglée.'); return; }
      // La fiche n'a pas d'adresse : une adresse d'essai, puis on rouvre le paiement.
      if (r.json.adresse_requise) {
        const a = await appeler('/v1/paiement-seance/adresse', {
          cle: nouvelleCle(), jeton, adresse: '1 rue de l’Essai', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR',
        });
        if (!a.json || a.json.ok !== true) { dire('seance-etat', 'Adresse refusée : voir la réponse brute.'); return; }
        continue;
      }
      if (r.json.paiement === 'pret') {
        dire('seance-etat', 'Prêt : payez dans la fenêtre, ou ouvrez la page de Stancer.');
        return integrer(r.json.url_paiement, 'seance-cadre', $('seance-payer'), verifierSeance,
          () => etatDe('/v1/paiement-seance/etat', { jeton }));
      }
      await attendre(2000);
    }
    dire('seance-etat', 'Le paiement n’est pas prêt : voir la réponse brute.');
  };

  // 4. S'inscrire à un stage, et payer chez Stancer.
  let reference = luInscription ? luInscription[1] : null;
  const verifierInscription = async () => {
    dire('stage-etat', 'Vérification du paiement…');
    for (let i = 0; i < 20; i++) {
      const r = await appeler('/v1/inscriptions/etat', { inscription: reference });
      const p = r.json && r.json.ok ? r.json.paiement : null;
      if (p === 'recu') { dire('stage-etat', 'Inscription enregistrée : paiement reçu.'); return; }
      if (p === 'echoue') { dire('stage-etat', 'Le paiement n’a pas abouti, la place n’est plus gardée.'); return; }
      await attendre(3000);
    }
    dire('stage-etat', 'Paiement toujours en attente.');
  };

  $('stage-code-verifier').addEventListener('click', async () => {
    const r = await appeler('/v1/inscriptions/code-promo', { evenement: $('stage-evenement').value.trim(), code: $('stage-code').value.trim() });
    dire('stage-code-etat', r.json && r.json.ok
      ? 'Code ' + r.json.code + ' : −' + euros(r.json.reduction_centimes) + ', reste ' + euros(r.json.montant_centimes)
      : 'Refus : ' + (r.json ? r.json.motif : 'panne'));
  });

  $('stage-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('stage-envoyer').disabled = true;
    const evenement = $('stage-evenement').value.trim();
    const identite = { prenom: $('stage-prenom').value, nom: $('stage-nom').value, email: $('stage-email').value };
    // L'étape 1 du site : le questionnaire du stage, puis sa clé rejoint l'inscription.
    let questionnaireEnvoi = null;
    if ($('stage-questionnaire').checked) {
      questionnaireEnvoi = nouvelleCle();
      const q = await appeler('/v1/questionnaires', {
        cle: questionnaireEnvoi, contexte: 'groupe', version: 'complet', version_formulaire: 'essai-1', evenement, identite,
        coordonnees: { adresse: '1 rue de l’Essai', code_postal: '31290', ville: 'Villefranche-de-Lauragais' },
        reponses: [{ cle: 'essai.question', libelle: 'Question d’essai', reponse: 'Réponse d’essai.' }],
        declaration: true, accord: { accepte: true, version: 1 },
      });
      if (!q.json || q.json.ok !== true) { dire('stage-etat', 'Questionnaire refusé : voir la réponse brute.'); $('stage-envoyer').disabled = false; return; }
    }
    const envoi = { cle: nouvelleCle(), evenement, identite, paiement: 'carte', site_web: $('stage-site_web').value };
    if (questionnaireEnvoi) envoi.questionnaire_envoi = questionnaireEnvoi;
    if ($('stage-code').value.trim()) envoi.code_promo = $('stage-code').value.trim();
    const r = await appeler('/v1/inscriptions', envoi);
    if (!r.json || r.json.ok !== true) { dire('stage-etat', 'Refus : ' + (r.json ? r.json.motif : 'panne')); $('stage-envoyer').disabled = false; return; }
    reference = r.json.inscription;
    if (r.json.paiement.mode === 'aucun') { dire('stage-etat', 'Rien à payer : inscription confirmée.'); return; }
    dire('stage-etat', 'Votre place est gardée ' + jusquA(r.json.retenue_jusqua) + ' — ' + euros(r.json.montant_centimes) + '. Payez ci-dessus, ou ouvrez la page de Stancer.');
    integrer(r.json.paiement.url_paiement, 'stage-cadre', $('stage-payer'), verifierInscription,
      () => etatDe('/v1/inscriptions/etat', { inscription: reference }));
  });

  // Le retour de Stancer chargé DANS la fenêtre intégrée (lien « cliquez ici ») : on en sort.
  if (retour === 'stancer' && window.top !== window.self) { window.top.location.href = location.href; return; }

  if (jeton) seance();
  else if (reference && retour === 'stancer') { $('stage').scrollIntoView(); verifierInscription(); }
})();
`;

/** Le morceau de page des deux parcours. */
export const SECTION_PAIEMENT = `
<h1>Paiement d’essai</h1>
<section id="seance" hidden>
  <h2>Payer une séance</h2>
  <p id="seance-libelle"></p>
  <p id="seance-etat"></p>
  <div id="seance-cadre"></div>
  <p><a id="seance-payer" hidden>Ouvrir la page de Stancer (repli)</a></p>
</section>
<section id="stage">
  <h2>S’inscrire à un stage</h2>
  <form id="stage-form" autocomplete="off">
    <label for="stage-evenement">Identifiant de l’évènement</label><input id="stage-evenement" required>
    <label for="stage-prenom">Prénom</label><input id="stage-prenom" value="Camille" required>
    <label for="stage-nom">Nom</label><input id="stage-nom" value="Essai">
    <label for="stage-email">Adresse e-mail</label><input id="stage-email" type="email" value="camille.essai@example.org" required>
    <label><input id="stage-questionnaire" type="checkbox" checked style="width:auto"> Envoyer d’abord le questionnaire du stage (adresse fictive)</label>
    <label for="stage-code">Code promo (facultatif)</label><input id="stage-code" autocomplete="off">
    <button type="button" id="stage-code-verifier">Vérifier le code</button> <span id="stage-code-etat"></span>
    <div class="piege" aria-hidden="true"><label for="stage-site_web">Site web</label><input id="stage-site_web" tabindex="-1" autocomplete="off"></div>
    <button type="submit" id="stage-envoyer">S’inscrire</button>
  </form>
  <p id="stage-etat"></p>
  <div id="stage-cadre"></div>
  <p><a id="stage-payer" hidden>Ouvrir la page de Stancer (repli)</a></p>
</section>
<h2>Messages de Stancer</h2>
<pre id="stancer-messages"></pre>
<h2>Réponse brute (paiement)</h2>
<pre id="brut-paiement">—</pre>
`;
