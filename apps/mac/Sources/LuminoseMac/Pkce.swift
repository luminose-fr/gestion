import CryptoKit
import Foundation

/// Le vérificateur et son défi (SPEC §17.2, point 2). Seul le défi quitte l'app
/// avant l'échange ; le vérificateur ne part qu'avec le code.
struct Pkce: Sendable {
  let verificateur: String
  let defi: String
  let etat: String

  init() {
    verificateur = Pkce.aleatoire(octets: 48)
    defi = Pkce.base64url(Data(SHA256.hash(data: Data(verificateur.utf8))))
    etat = Pkce.aleatoire(octets: 24)
  }

  static func base64url(_ d: Data) -> String {
    d.base64EncodedString().replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
  }

  private static func aleatoire(octets: Int) -> String {
    var o = [UInt8](repeating: 0, count: octets)
    _ = SecRandomCopyBytes(kSecRandomDefault, octets, &o)
    return base64url(Data(o))
  }
}
