//! La connexion par la console (SPEC §17.2) : Safari ouvre `/app-mac` avec le
//! défi de l'app ; la console, connectée (mot de passe, Touch ID), rend un code
//! à `luminose-gestion://connexion` ; l'app l'échange avec son vérificateur.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::RngCore;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::{copie, Etat, ORIGINE};

// Une construction de développement a une autre signature : elle a son propre trousseau.
const SERVICE: &str = if cfg!(debug_assertions) { "fr.luminose.gestion.dev" } else { "fr.luminose.gestion" };
const COMPTE_JETON: &str = "jeton-recette";

#[derive(Clone)]
pub struct Pkce {
    pub verificateur: String,
    pub etat: String,
}

fn aleatoire(octets: usize) -> String {
    let mut o = vec![0u8; octets];
    rand::rngs::OsRng.fill_bytes(&mut o);
    URL_SAFE_NO_PAD.encode(o)
}

pub fn defi(verificateur: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verificateur.as_bytes()))
}

fn trousseau() -> Option<keyring::Entry> {
    keyring::Entry::new(SERVICE, COMPTE_JETON).ok()
}

/// Le jeton vit dans le trousseau du Mac, jamais dans un fichier (§17.2, point 5).
pub fn lire_jeton() -> Option<String> {
    trousseau()?.get_password().ok()
}

pub fn ouvrir_safari(app: &AppHandle) {
    let pkce = Pkce { verificateur: aleatoire(48), etat: aleatoire(24) };
    let adresse = format!("{ORIGINE}/app-mac?defi={}&etat={}", defi(&pkce.verificateur), pkce.etat);
    *app.state::<Etat>().pkce.lock().unwrap() = Some(pkce);
    let _ = open::that(adresse);
}

pub async fn terminer(app: &AppHandle, retour: url::Url) {
    if retour.host_str() != Some("connexion") {
        return;
    }
    let Some(pkce) = app.state::<Etat>().pkce.lock().unwrap().take() else { return };
    let valeur = |nom: &str| retour.query_pairs().find(|(k, _)| k == nom).map(|(_, v)| v.into_owned());
    if valeur("etat").as_deref() != Some(pkce.etat.as_str()) {
        return;
    }
    let Some(code) = valeur("code") else { return };

    let reponse = app
        .state::<Etat>()
        .client
        .post(format!("{ORIGINE}/auth/app/echange"))
        .json(&serde_json::json!({ "code": code, "verificateur": pkce.verificateur }))
        .send()
        .await;
    let Ok(reponse) = reponse else { return };
    let Ok(corps) = reponse.json::<serde_json::Value>().await else { return };
    let Some(jeton) = corps.get("jeton").and_then(|j| j.as_str()) else { return };

    if let Some(t) = trousseau() {
        let _ = t.set_password(jeton);
    }
    *app.state::<Etat>().jeton.lock().unwrap() = Some(jeton.to_string());
    recharger(app);
}

/// Le jeton a expiré : on le retire, la copie reste.
pub fn oublier_jeton(app: &AppHandle) {
    *app.state::<Etat>().jeton.lock().unwrap() = None;
    if let Some(t) = trousseau() {
        let _ = t.delete_credential();
    }
}

/// La déconnexion : le jeton, la copie et sa clé (§17.3, point 4).
pub fn oublier(app: &AppHandle) {
    oublier_jeton(app);
    copie::vider();
}

fn recharger(app: &AppHandle) {
    if let Some(f) = app.get_webview_window("principale") {
        let _ = f.eval("window.location.replace('/')");
        let _ = f.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Le défi doit être celui que le serveur recalcule (workers/api/src/pont-app.ts).
    #[test]
    fn le_defi_est_l_empreinte_base64url() {
        assert_eq!(defi("abc"), "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0");
        let d = defi(&aleatoire(48));
        assert_eq!(d.len(), 43);
    }
}
