import Foundation
import Observation

/// L'état de l'app : au lancement, à connecter, ou ouverte (SPEC §17.2, §17.3).
@MainActor @Observable
final class Session {
  enum Etat: Equatable {
    /// Le lancement : le temps de lire le trousseau et la copie.
    case ouverture
    case aConnecter
    case ouverte
  }

  private(set) var etat: Etat = .ouverture
  private(set) var environnement = Environnement.courant
  private(set) var api: Api?
  private(set) var deuxFacteurs = false
  var erreur: String?

  private var coffre: Coffre

  init() {
    coffre = Coffre(environnement: Environnement.courant)
  }

  private var compteJeton: String { "jeton-\(environnement.rawValue)" }

  // MARK: Ouverture

  /// Florent, le 01/12/2026 : pas de Touch ID propre à l'app, le Mac s'ouvre déjà
  /// avec lui. La copie s'ouvre avec la session du Mac : sa clé est au trousseau,
  /// lisible seulement Mac déverrouillé (SPEC §17.3, point 3).
  func ouvrir() async {
    erreur = nil
    await coffre.ouvrir()
    if let brut = Trousseau.lire(compteJeton), let jeton = String(data: brut, encoding: .utf8) {
      api = Api(environnement: environnement, jeton: jeton, coffre: coffre)
      deuxFacteurs = Trousseau.lire("af-\(environnement.rawValue)") != nil
      etat = .ouverte
    } else {
      etat = .aConnecter
    }
  }

  // MARK: Connexion par le pont

  /// L'adresse que la feuille de Safari ouvre, et ce qu'il faudra pour finir.
  func preparerConnexion() -> (URL, Pkce) {
    let pkce = Pkce()
    var c = URLComponents(url: environnement.origine.appendingPathComponent("app-mac"), resolvingAgainstBaseURL: false)!
    c.queryItems = [URLQueryItem(name: "defi", value: pkce.defi), URLQueryItem(name: "etat", value: pkce.etat)]
    return (c.url!, pkce)
  }

  func terminerConnexion(retour: URL, pkce: Pkce) async {
    erreur = nil
    let elements = URLComponents(url: retour, resolvingAgainstBaseURL: false)?.queryItems ?? []
    let valeur = { (nom: String) in elements.first { $0.name == nom }?.value }
    guard valeur("etat") == pkce.etat, let code = valeur("code") else {
      erreur = "La connexion n’a pas abouti. Recommencez."
      return
    }
    do {
      let echange = try await Api.echanger(code: code, verificateur: pkce.verificateur, sur: environnement)
      Trousseau.ecrire(Data(echange.jeton.utf8), pour: compteJeton)
      if echange.deuxFacteurs { Trousseau.ecrire(Data([1]), pour: "af-\(environnement.rawValue)") }
      else { Trousseau.effacer("af-\(environnement.rawValue)") }
      deuxFacteurs = echange.deuxFacteurs
      api = Api(environnement: environnement, jeton: echange.jeton, coffre: coffre)
      etat = .ouverte
    } catch {
      erreur = error.localizedDescription
    }
  }

  /// Le jeton a expiré : on reconnecte, la copie reste.
  func sessionExpiree() {
    Trousseau.effacer(compteJeton)
    api = nil
    etat = .aConnecter
  }

  /// La déconnexion révoque le jeton et efface la copie, sa clé et le jeton (§17.3, point 4).
  func deconnecter() async {
    await api?.deconnecter()
    await coffre.vider()
    Trousseau.effacer(compteJeton)
    Trousseau.effacer("af-\(environnement.rawValue)")
    api = nil
    etat = .aConnecter
  }

  func changerEnvironnement(_ nouveau: Environnement) {
    guard nouveau != environnement else { return }
    Environnement.courant = nouveau
    environnement = nouveau
    coffre = Coffre(environnement: nouveau)
    api = nil
    etat = .ouverture
  }
}
