//! La copie hors ligne (SPEC §17.3) : chaque lecture réussie de l'API, chiffrée
//! en AES-256-GCM, un fichier par adresse. La clé vit dans le trousseau du
//! Mac ; elle ne se lit que Mac déverrouillé.

use std::fs;
use std::path::PathBuf;
use std::time::{Duration, SystemTime};

use aes_gcm::aead::{Aead, KeyInit, OsRng};
use aes_gcm::{AeadCore, Aes256Gcm, Key, Nonce};
use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha256};

// Une construction de développement a une autre signature : elle a son propre trousseau.
const SERVICE: &str = if cfg!(debug_assertions) { "fr.luminose.gestion.dev" } else { "fr.luminose.gestion" };
const COMPTE_CLE: &str = "copie-recette";
/// Une copie qui n'a pas été rafraîchie depuis trente jours est effacée (§17.3, point 4).
const AGE_MAXIMAL: Duration = Duration::from_secs(30 * 24 * 3600);

fn dossier() -> Option<PathBuf> {
    let d = dirs::data_dir()?.join("Luminose").join("copie-recette");
    fs::create_dir_all(&d).ok()?;
    Some(d)
}

fn empreinte(texte: &str) -> String {
    format!("{:x}", Sha256::digest(texte.as_bytes()))
}

/// La famille d'une adresse : `/api/seances/…` → `/api/seances`.
fn famille(adresse: &str) -> String {
    let chemin = adresse.split('?').next().unwrap_or(adresse);
    chemin.split('/').take(3).collect::<Vec<_>>().join("/")
}

/// Le nom d'un fichier ne dit rien de l'adresse : seules des empreintes sont écrites en clair.
fn fichier(adresse: &str) -> Option<PathBuf> {
    Some(dossier()?.join(empreinte(adresse)))
}

fn cle() -> Option<Aes256Gcm> {
    let entree = keyring::Entry::new(SERVICE, COMPTE_CLE).ok()?;
    let brute = match entree.get_password() {
        Ok(b64) => STANDARD.decode(b64).ok()?,
        Err(keyring::Error::NoEntry) => {
            let neuve = Aes256Gcm::generate_key(OsRng);
            entree.set_password(&STANDARD.encode(neuve)).ok()?;
            neuve.to_vec()
        }
        Err(_) => return None,
    };
    Some(Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&brute)))
}

pub fn ranger(adresse: &str, octets: &[u8]) {
    let (Some(chemin), Some(c)) = (fichier(adresse), cle()) else { return };
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    if let Ok(chiffre) = c.encrypt(&nonce, octets) {
        let mut tout = nonce.to_vec();
        tout.extend(chiffre);
        let provisoire = chemin.with_extension("tmp");
        if fs::write(&provisoire, tout).is_ok() {
            let _ = fs::rename(provisoire, &chemin);
            noter_famille(adresse);
        }
    }
}

pub fn lire(adresse: &str) -> Option<Vec<u8>> {
    let chemin = fichier(adresse)?;
    let age = fs::metadata(&chemin).ok()?.modified().ok()?;
    if SystemTime::now().duration_since(age).unwrap_or_default() > AGE_MAXIMAL {
        let _ = fs::remove_file(chemin);
        return None;
    }
    let tout = fs::read(&chemin).ok()?;
    if tout.len() < 12 {
        return None;
    }
    cle()?.decrypt(Nonce::from_slice(&tout[..12]), &tout[12..]).ok()
}

/// L'index des familles : une ligne par fichier, « empreinte de la famille ⇥ fichier ».
fn noter_famille(adresse: &str) {
    let Some(d) = dossier() else { return };
    let ligne = format!("{}\t{}", empreinte(&famille(adresse)), empreinte(adresse));
    let index = d.join("familles");
    let texte = fs::read_to_string(&index).unwrap_or_default();
    if !texte.lines().any(|l| l == ligne) {
        let _ = fs::write(index, format!("{texte}{ligne}\n"));
    }
}

/// Après une écriture, ce qui a été lu de la même famille n'est plus sûr :
/// l'écran le relira au serveur plutôt que d'afficher l'avant.
pub fn oublier_famille(adresse: &str) {
    let Some(d) = dossier() else { return };
    let cible = empreinte(&famille(adresse));
    let index = d.join("familles");
    let Ok(texte) = fs::read_to_string(&index) else { return };
    let mut gardees = String::new();
    for ligne in texte.lines() {
        match ligne.split_once('\t') {
            Some((fam, nom)) if fam == cible => { let _ = fs::remove_file(d.join(nom)); }
            _ => { gardees.push_str(ligne); gardees.push('\n'); }
        }
    }
    let _ = fs::write(index, gardees);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_famille_ignore_la_suite_et_la_requete() {
        assert_eq!(famille("/api/seances/abc/notes"), "/api/seances");
        assert_eq!(famille("/api/seances?du=2026-12-01&au=2026-12-07"), "/api/seances");
        assert_eq!(famille("/auth/session"), "/auth/session");
    }
}

/// La déconnexion : la copie et sa clé.
pub fn vider() {
    if let Some(d) = dossier() {
        let _ = fs::remove_dir_all(d);
    }
    if let Ok(e) = keyring::Entry::new(SERVICE, COMPTE_CLE) {
        let _ = e.delete_credential();
    }
}
