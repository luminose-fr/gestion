import Foundation

/// Le client de l'API (SPEC §17.2, point 4) : le jeton en `X-Session-Token`,
/// pas d'`Origin` (client natif). Chaque lecture réussie passe dans la copie
/// hors ligne ; sans réseau, la copie répond, et l'écran dit de quand elle date.
struct Api: Sendable {
  enum Erreur: LocalizedError {
    case nonConnecte
    case cleAcces
    case refus(String)
    case horsLigne

    var errorDescription: String? {
      switch self {
      case .nonConnecte: "La session a expiré. Reconnectez-vous."
      case .cleAcces: "Les données des clients s’ouvrent avec une clé d’accès. Reconnectez-vous avec Touch ID."
      case .refus(let m): m
      case .horsLigne: "Pas de réseau, et rien n’a encore été gardé pour cet écran."
      }
    }
  }

  struct Lu<T: Sendable>: Sendable {
    var valeur: T
    /// `nil` : tout juste lu sur le serveur. Sinon, la date de la copie.
    var copieDu: Date?
  }

  let environnement: Environnement
  let jeton: String
  let coffre: Coffre

  private static let session: URLSession = {
    let c = URLSessionConfiguration.ephemeral
    c.timeoutIntervalForRequest = 15
    c.requestCachePolicy = .reloadIgnoringLocalCacheData
    c.urlCache = nil
    return URLSession(configuration: c)
  }()

  func lire<T: Decodable & Sendable>(_ chemin: String, comme: T.Type) async throws -> Lu<T> {
    var requete = URLRequest(url: URL(string: chemin, relativeTo: environnement.origine)!)
    requete.setValue(jeton, forHTTPHeaderField: "X-Session-Token")
    do {
      let (donnees, reponse) = try await Self.session.data(for: requete)
      let statut = (reponse as? HTTPURLResponse)?.statusCode ?? 0
      try Self.verifier(statut, donnees)
      let valeur = try JSONDecoder().decode(T.self, from: donnees)
      await coffre.ranger(donnees, pour: chemin)
      return Lu(valeur: valeur, copieDu: nil)
    } catch let e as URLError where Self.estHorsLigne(e) {
      guard let entree = await coffre.lire(chemin) else { throw Erreur.horsLigne }
      return Lu(valeur: try JSONDecoder().decode(T.self, from: entree.donnees), copieDu: entree.luLe)
    }
  }

  func deconnecter() async {
    var requete = URLRequest(url: URL(string: "/auth/logout", relativeTo: environnement.origine)!)
    requete.httpMethod = "POST"
    requete.setValue(jeton, forHTTPHeaderField: "X-Session-Token")
    _ = try? await Self.session.data(for: requete)
  }

  static func echanger(code: String, verificateur: String, sur env: Environnement) async throws -> Echange {
    var requete = URLRequest(url: URL(string: "/auth/app/echange", relativeTo: env.origine)!)
    requete.httpMethod = "POST"
    requete.setValue("application/json", forHTTPHeaderField: "Content-Type")
    requete.httpBody = try JSONEncoder().encode(["code": code, "verificateur": verificateur])
    let (donnees, reponse) = try await session.data(for: requete)
    try verifier((reponse as? HTTPURLResponse)?.statusCode ?? 0, donnees)
    return try JSONDecoder().decode(Echange.self, from: donnees)
  }

  private static func verifier(_ statut: Int, _ donnees: Data) throws {
    guard !(200..<300).contains(statut) else { return }
    let corps = try? JSONSerialization.jsonObject(with: donnees) as? [String: Any]
    if statut == 401 { throw Erreur.nonConnecte }
    if statut == 403, corps?["code"] as? String == "cle_acces" { throw Erreur.cleAcces }
    throw Erreur.refus(corps?["error"] as? String ?? "Le serveur a répondu \(statut).")
  }

  private static func estHorsLigne(_ e: URLError) -> Bool {
    [.notConnectedToInternet, .networkConnectionLost, .timedOut, .cannotConnectToHost, .cannotFindHost, .dataNotAllowed]
      .contains(e.code)
  }
}
