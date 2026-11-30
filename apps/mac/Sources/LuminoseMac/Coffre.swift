import CryptoKit
import Foundation

/// La copie hors ligne (SPEC §17.3) : un seul fichier par environnement,
/// chiffré en AES-256-GCM, dont la clé vit dans le trousseau. Elle garde ce que
/// l'app a lu, par adresse de route, et sa date ; jamais une réponse de
/// questionnaire ni un enregistrement, qui ne passent pas par ici.
actor Coffre {
  struct Entree: Codable, Sendable {
    var donnees: Data
    var luLe: Date
  }

  private struct Contenu: Codable {
    var entrees: [String: Entree] = [:]
    var rafraichiLe: Date = .distantPast
  }

  /// Au-delà, une copie jamais rafraîchie est effacée à l'ouverture (§17.3, point 4).
  static let ageMaximal: TimeInterval = 30 * 24 * 3600

  let environnement: Environnement
  private var contenu = Contenu()
  private var cle: SymmetricKey?

  init(environnement: Environnement) {
    self.environnement = environnement
  }

  private var compteCle: String { "coffre-\(environnement.rawValue)" }

  private var fichier: URL {
    let dossier = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("Luminose", isDirectory: true)
    try? FileManager.default.createDirectory(at: dossier, withIntermediateDirectories: true)
    return dossier.appendingPathComponent("copie-\(environnement.rawValue).chiffree")
  }

  /// Ouvre la copie : à appeler seulement après Touch ID (Verrou).
  func ouvrir(maintenant: Date = .now) {
    let cle: SymmetricKey
    if let brute = Trousseau.lire(compteCle) {
      cle = SymmetricKey(data: brute)
    } else {
      cle = SymmetricKey(size: .bits256)
      Trousseau.ecrire(cle.withUnsafeBytes { Data($0) }, pour: compteCle)
    }
    self.cle = cle
    guard let chiffre = try? Data(contentsOf: fichier),
          let boite = try? AES.GCM.SealedBox(combined: chiffre),
          let clair = try? AES.GCM.open(boite, using: cle),
          let lu = try? JSONDecoder().decode(Contenu.self, from: clair)
    else { contenu = Contenu(); return }
    contenu = lu
    if maintenant.timeIntervalSince(lu.rafraichiLe) > Self.ageMaximal { vider() }
  }

  func lire(_ adresse: String) -> Entree? { contenu.entrees[adresse] }

  func ranger(_ donnees: Data, pour adresse: String, maintenant: Date = .now) {
    contenu.entrees[adresse] = Entree(donnees: donnees, luLe: maintenant)
    contenu.rafraichiLe = maintenant
    enregistrer()
  }

  /// La déconnexion efface tout : la copie et sa clé (§17.3, point 4).
  func vider() {
    contenu = Contenu()
    try? FileManager.default.removeItem(at: fichier)
    Trousseau.effacer(compteCle)
    cle = nil
  }

  private func enregistrer() {
    guard let cle, let clair = try? JSONEncoder().encode(contenu),
          let boite = try? AES.GCM.seal(clair, using: cle), let combine = boite.combined
    else { return }
    try? combine.write(to: fichier, options: [.atomic, .completeFileProtection])
  }
}
