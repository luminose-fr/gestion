/**
 * La page d'essai, ses deux parcours de paiement (SPEC §14.6.6) — recette
 * seulement. Elle tient lieu des pages du site : le site de recette est inerte
 * par construction et bloque Stripe et Stancer.
 *
 * - **Payer une séance** : ouverte par le lien de paiement
 *   (`#paiement=<jeton>`), elle demande le paiement à la porte, attend que
 *   Make l'ait créé chez Stancer, et y envoie. Au retour (`?retour=stancer`,
 *   jeton toujours après le `#`), elle demande l'état jusqu'à ce qu'il soit
 *   tranché.
 * - **S'inscrire à un stage** : un identifiant d'évènement, une identité
 *   fictive ; la porte rend le montant et le secret de Stripe, la page monte
 *   le formulaire de carte de Stripe (cartes de test) et demande l'état.
 *
 * Comme le questionnaire : le jeton quitte l'adresse avant tout appel, et rien
 * n'est gardé dans le stockage du navigateur.
 */

/** Le script. `__PORTE__` et `__STRIPE__` : l'origine de la porte et la clé publique de Stripe, encodées en JSON. */
export const SCRIPT_PAIEMENT = String.raw`
(() => {
  'use strict';
  const PORTE = __PORTE__;
  const CLE_STRIPE = __STRIPE__;

  // 1. Le jeton d'un lien de paiement, lu après le « # », puis retiré de l'adresse.
  const lu = /^#paiement=([A-Za-z0-9._-]{1,512})$/.exec(location.hash);
  const retour = new URLSearchParams(location.search).get('retour');
  if (lu) history.replaceState(null, '', location.pathname);
  const jeton = lu ? lu[1] : null;

  const $ = (id) => document.getElementById(id);
  const brut = (statut, texte) => { $('brut-paiement').textContent = 'HTTP ' + statut + (texte ? '\n' + texte : ' (corps vide)'); };
  const dire = (id, texte) => { $(id).textContent = texte; };
  const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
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

  // 2. Payer une séance.
  const seance = async () => {
    $('seance').hidden = false;
    if (retour === 'stancer') {
      dire('seance-etat', 'Retour de Stancer : vérification du paiement…');
      for (let i = 0; i < 20; i++) {
        const r = await appeler('/v1/paiement-seance/etat', { jeton });
        const p = r.json && r.json.ok ? r.json.paiement : null;
        if (p === 'recu') { dire('seance-etat', 'Paiement reçu : ' + euros(r.json.montant_centimes) + '. Merci.'); return; }
        if (p === 'echoue') { dire('seance-etat', 'Le paiement n’a pas abouti. Vous pouvez réessayer depuis le lien.'); return; }
        if (!r.json || r.json.ok !== true) { dire('seance-etat', 'Réponse inattendue : voir la réponse brute.'); return; }
        await attendre(3000);
      }
      dire('seance-etat', 'Toujours en attente : la confirmation arrivera par e-mail.');
      return;
    }
    dire('seance-etat', 'Préparation du paiement…');
    for (let i = 0; i < 20; i++) {
      const r = await appeler('/v1/paiement-seance', { jeton });
      if (!r.json || r.json.ok !== true) {
        dire('seance-etat', r.json && r.json.motif === 'lien_invalide' ? 'Ce lien n’est plus valable.' : 'Réponse inattendue : voir la réponse brute.');
        return;
      }
      dire('seance-libelle', r.json.libelle + ' — ' + euros(r.json.montant_centimes));
      if (r.json.paiement === 'recu') { dire('seance-etat', 'Cette séance est déjà réglée.'); return; }
      // La fiche n'a pas d'adresse : on la demande, et c'est son envoi qui lance le paiement.
      if (r.json.adresse_requise) {
        const a = await appeler('/v1/paiement-seance/adresse', {
          cle: nouvelleCle(), jeton, adresse: '1 rue de l’Essai', code_postal: '31290', ville: 'Villefranche-de-Lauragais', pays: 'FR',
        });
        if (!a.json || a.json.ok !== true) { dire('seance-etat', 'Adresse refusée : voir la réponse brute.'); return; }
        dire('seance-etat', 'Adresse d’essai envoyée ; préparation du paiement…');
      }
      if (r.json.paiement === 'pret') {
        dire('seance-etat', 'Prêt.');
        const a = $('seance-payer');
        a.href = r.json.url_paiement;
        a.hidden = false;
        return;
      }
      await attendre(3000);
    }
    dire('seance-etat', 'Le paiement n’est pas prêt : réessayez dans quelques minutes.');
  };

  // 3. S'inscrire à un stage, et payer par Stripe.
  let reference = null;
  const etatInscription = async () => {
    for (let i = 0; i < 20; i++) {
      const r = await appeler('/v1/inscriptions/etat', { inscription: reference });
      const p = r.json && r.json.ok ? r.json.paiement : null;
      if (p === 'recu') { dire('stage-etat', 'Inscription enregistrée : paiement reçu.'); return; }
      if (p === 'echoue') { dire('stage-etat', 'Le paiement n’a pas abouti, la place n’est plus gardée.'); return; }
      await attendre(3000);
    }
    dire('stage-etat', 'Paiement toujours en attente.');
  };

  $('stage-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('stage-envoyer').disabled = true;
    const r = await appeler('/v1/inscriptions', {
      cle: nouvelleCle(), evenement: $('stage-evenement').value.trim(),
      identite: { prenom: $('stage-prenom').value, nom: $('stage-nom').value, email: $('stage-email').value },
      paiement: 'carte', site_web: $('stage-site_web').value,
    });
    if (!r.json || r.json.ok !== true) { dire('stage-etat', 'Refus : ' + (r.json ? r.json.motif : 'panne')); $('stage-envoyer').disabled = false; return; }
    reference = r.json.inscription;
    if (r.json.paiement.mode === 'aucun') { dire('stage-etat', 'Stage gratuit : inscription confirmée.'); return; }
    dire('stage-etat', 'Place gardée jusqu’à ' + r.json.retenue_jusqua + ' — ' + euros(r.json.montant_centimes) + '. Carte de test : 4242 4242 4242 4242.');
    if (!CLE_STRIPE || typeof Stripe !== 'function') { dire('stage-etat', 'Stripe.js n’est pas chargé (clé publique absente ?).'); return; }
    const stripe = Stripe(CLE_STRIPE);
    const elements = stripe.elements({ clientSecret: r.json.paiement.secret_stripe, locale: 'fr' });
    elements.create('payment').mount('#stage-carte');
    $('stage-payer').hidden = false;
    $('stage-payer').onclick = async () => {
      $('stage-payer').disabled = true;
      const { error } = await stripe.confirmPayment({ elements, redirect: 'if_required' });
      if (error) { dire('stage-etat', 'Stripe : ' + error.message); $('stage-payer').disabled = false; return; }
      dire('stage-etat', 'Paiement envoyé : vérification…');
      etatInscription();
    };
  });

  if (jeton) seance();
})();
`;

/** Le morceau de page des deux parcours. */
export const SECTION_PAIEMENT = `
<h1>Paiement d’essai</h1>
<section id="seance" hidden>
  <h2>Payer une séance</h2>
  <p id="seance-libelle"></p>
  <p id="seance-etat"></p>
  <p><a id="seance-payer" hidden>Payer chez Stancer</a></p>
</section>
<section id="stage">
  <h2>S’inscrire à un stage</h2>
  <form id="stage-form" autocomplete="off">
    <label for="stage-evenement">Identifiant de l’évènement</label><input id="stage-evenement" required>
    <label for="stage-prenom">Prénom</label><input id="stage-prenom" value="Camille" required>
    <label for="stage-nom">Nom</label><input id="stage-nom" value="Essai">
    <label for="stage-email">Adresse e-mail</label><input id="stage-email" type="email" value="camille.essai@example.org" required>
    <div class="piege" aria-hidden="true"><label for="stage-site_web">Site web</label><input id="stage-site_web" tabindex="-1" autocomplete="off"></div>
    <button type="submit" id="stage-envoyer">S’inscrire</button>
  </form>
  <div id="stage-carte"></div>
  <button type="button" id="stage-payer" hidden>Payer</button>
  <p id="stage-etat"></p>
</section>
<h2>Réponse brute (paiement)</h2>
<pre id="brut-paiement">—</pre>
`;
