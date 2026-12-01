//! L'app Mac (SPEC §17) : la console elle-même, embarquée.
//!
//! La fenêtre charge la console depuis `luminose://localhost/`, un protocole
//! servi ici. Deux choses y passent :
//!   - l'interface, embarquée dans l'app : rien à télécharger à l'ouverture ;
//!   - l'API (`/api`, `/auth`, `/v1`), relayée vers le serveur avec le jeton de
//!     l'app, et dont les lectures sont gardées dans une copie chiffrée qui
//!     répond quand le réseau manque (§17.3).
//!
//! La console n'en sait presque rien : elle appelle `/api/...` en relatif,
//! comme sur le web. Seule la connexion diffère (§17.2) : elle passe par
//! Safari, où vivent la session et la clé d'accès, puis revient ici par
//! `luminose-gestion://connexion`.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod copie;
mod pont;

/// En développement seulement : ce que l'app sert, dans /tmp/luminose.log.
macro_rules! journal {
    ($($t:tt)*) => {{
        #[cfg(debug_assertions)]
        {
            use std::io::Write;
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open("/tmp/luminose.log") {
                let _ = writeln!(f, $($t)*);
            }
        }
    }};
}

use std::sync::Mutex;
use std::time::Duration;

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_deep_link::DeepLinkExt;

/// La recette seule, jusqu'à l'étape M5 (§17.4) : la production attend la phase S4.
pub const ORIGINE: &str = "https://gestion-recette.luminose.fr";
const ADRESSE_APP: &str = "luminose://localhost/";

/// Au-delà, le serveur est jugé injoignable et la copie répond : mieux vaut une
/// donnée de tout à l'heure qu'un écran qui attend. Il ne borne que la prise de
/// contact ; une lecture lente (une prise vidéo) a ensuite son propre délai.
const DELAI_RESEAU: Duration = Duration::from_secs(4);

pub struct Etat {
    pub jeton: Mutex<Option<String>>,
    pub pkce: Mutex<Option<pont::Pkce>>,
    pub client: reqwest::Client,
}

fn reponse(statut: StatusCode, type_: &str, corps: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(statut)
        .header(header::CONTENT_TYPE, type_)
        .header(header::CACHE_CONTROL, "no-store")
        // Une origine `luminose://` est opaque pour WebKit : sans cet en-tête, les
        // scripts en module de la console sont refusés et la fenêtre reste blanche.
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(corps)
        .unwrap()
}

fn json(statut: StatusCode, valeur: serde_json::Value) -> Response<Vec<u8>> {
    reponse(statut, "application/json", valeur.to_string().into_bytes())
}

fn est_api(chemin: &str) -> bool {
    ["/api/", "/auth/", "/v1/"].iter().any(|p| chemin.starts_with(p))
}

async fn traiter(app: AppHandle, requete: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let chemin = requete.uri().path().to_string();
    journal!("{} {}", requete.method(), requete.uri());
    let requete_complete = requete
        .uri()
        .path_and_query()
        .map(|p| p.as_str().to_string())
        .unwrap_or_else(|| chemin.clone());

    // Le bouton « Se connecter » de la console, dans l'app (§17.2).
    if chemin == "/__luminose/connexion" {
        pont::ouvrir_safari(&app);
        return json(StatusCode::ACCEPTED, serde_json::json!({ "ouvert": true }));
    }

    if est_api(&chemin) {
        return relayer(&app, requete, &chemin, &requete_complete).await;
    }

    servir_interface(&app, &chemin)
}

/// L'interface embarquée. Une adresse inconnue rend la page de la console,
/// comme Pages le fait pour une application d'une seule page.
fn servir_interface(app: &AppHandle, chemin: &str) -> Response<Vec<u8>> {
    let resolveur = app.asset_resolver();
    let cle = chemin.trim_start_matches('/');
    let trouve = if cle.is_empty() { None } else { resolveur.get(cle.to_string()) };
    match trouve.or_else(|| resolveur.get("index.html".to_string())) {
        Some(a) => reponse(StatusCode::OK, &a.mime_type, a.bytes),
        None => reponse(StatusCode::NOT_FOUND, "text/plain", b"introuvable".to_vec()),
    }
}

async fn relayer(app: &AppHandle, requete: Request<Vec<u8>>, chemin: &str, complet: &str) -> Response<Vec<u8>> {
    let etat = app.state::<Etat>();
    let jeton = etat.jeton.lock().unwrap().clone();
    let lecture = requete.method() == "GET";

    // Sans jeton, l'app n'est pas connectée : la console montre sa page de
    // connexion, dont le bouton ouvre Safari.
    let Some(jeton) = jeton else {
        return json(StatusCode::UNAUTHORIZED, serde_json::json!({ "error": "Non authentifié - Token manquant" }));
    };

    // La déconnexion efface tout, même hors ligne : le jeton et la copie (§17.3, point 4).
    let deconnexion = chemin == "/auth/logout";

    let mut envoi = etat
        .client
        .request(requete.method().clone(), format!("{ORIGINE}{complet}"))
        .header("X-Session-Token", &jeton)
        .timeout(Duration::from_secs(if lecture { 60 } else { 300 }));
    for nom in [header::CONTENT_TYPE, header::ACCEPT] {
        if let Some(v) = requete.headers().get(&nom) {
            envoi = envoi.header(nom, v);
        }
    }
    // Les en-têtes propres à l'API (X-Visuel-Description, …) suivent ; ni cookie ni origine :
    // l'app est un client natif (§17.2, point 4).
    for (nom, v) in requete.headers() {
        if nom.as_str().starts_with("x-") && nom.as_str() != "x-session-token" {
            envoi = envoi.header(nom, v);
        }
    }
    let corps = requete.into_body();
    if !corps.is_empty() {
        envoi = envoi.body(corps);
    }

    let resultat = envoi.send().await;

    if deconnexion {
        pont::oublier(app);
        return json(StatusCode::OK, serde_json::json!({ "success": true }));
    }

    match resultat {
        Ok(r) => {
            let statut = r.status();
            let type_ = r
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/octet-stream")
                .to_string();
            let octets = match r.bytes().await {
                Ok(o) => o.to_vec(),
                Err(_) => return depuis_la_copie(complet, lecture),
            };
            if statut == StatusCode::UNAUTHORIZED {
                // Jeton expiré ou révoqué : on reconnecte, la copie reste.
                pont::oublier_jeton(app);
            } else if lecture && statut.is_success() && type_.starts_with("application/json") {
                copie::ranger(complet, &octets);
            } else if !lecture && statut.is_success() {
                // Une écriture rend périmé ce qui a été lu de la même famille.
                copie::oublier_famille(complet);
            }
            reponse(statut, &type_, octets)
        }
        Err(_) => depuis_la_copie(complet, lecture),
    }
}

/// Sans réseau : la copie pour une lecture, un refus lisible pour une écriture.
fn depuis_la_copie(complet: &str, lecture: bool) -> Response<Vec<u8>> {
    if lecture {
        if let Some(octets) = copie::lire(complet) {
            let mut r = reponse(StatusCode::OK, "application/json", octets);
            r.headers_mut().insert("x-luminose-copie", "1".parse().unwrap());
            return r;
        }
    }
    json(
        StatusCode::SERVICE_UNAVAILABLE,
        serde_json::json!({ "error": if lecture {
            "Pas de réseau, et rien n’a encore été gardé pour cet écran."
        } else {
            "Pas de réseau : la modification n’est pas partie. Réessayez quand le Mac est en ligne."
        } }),
    )
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .register_asynchronous_uri_scheme_protocol("luminose", |contexte, requete, repondre| {
            let app = contexte.app_handle().clone();
            tauri::async_runtime::spawn(async move {
                repondre.respond(traiter(app, requete).await);
            });
        })
        .setup(|app| {
            app.manage(Etat {
                jeton: Mutex::new(pont::lire_jeton()),
                pkce: Mutex::new(None),
                client: reqwest::Client::builder().user_agent("Luminose-Mac").connect_timeout(DELAI_RESEAU).build()?,
            });

            let poignee = app.handle().clone();
            app.deep_link().on_open_url(move |evenement| {
                for adresse in evenement.urls() {
                    let poignee = poignee.clone();
                    tauri::async_runtime::spawn(async move { pont::terminer(&poignee, adresse).await });
                }
            });

            WebviewWindowBuilder::new(app, "principale", WebviewUrl::CustomProtocol(ADRESSE_APP.parse().unwrap()))
                .title("Luminose")
                .inner_size(1280.0, 820.0)
                .min_inner_size(900.0, 600.0)
                // La console sait qu'elle est dans l'app : sa page de connexion devient un bouton.
                .initialization_script("window.__LUMINOSE_APP__ = true;")
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("l'app n'a pas pu démarrer");
}
