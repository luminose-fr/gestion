import Foundation
import Security

/// Le trousseau du Mac : le jeton de session et la clé de la copie hors ligne
/// (SPEC §17.2, §17.3). Rien de cela ne s'écrit dans un fichier.
///
/// Sans compte Apple Developer, l'app n'a pas le droit au trousseau protégé par
/// la biométrie : les éléments vont dans le trousseau de session, attachés à la
/// signature de l'app, et Touch ID se demande avant de les lire (Verrou).
enum Trousseau {
  private static let service = "fr.luminose.gestion.mac"

  static func lire(_ compte: String) -> Data? {
    let requete: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: compte,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var resultat: AnyObject?
    guard SecItemCopyMatching(requete as CFDictionary, &resultat) == errSecSuccess else { return nil }
    return resultat as? Data
  }

  @discardableResult
  static func ecrire(_ donnees: Data, pour compte: String) -> Bool {
    effacer(compte)
    let ajout: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: compte,
      kSecValueData as String: donnees,
      kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
    ]
    return SecItemAdd(ajout as CFDictionary, nil) == errSecSuccess
  }

  static func effacer(_ compte: String) {
    let requete: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: compte,
    ]
    SecItemDelete(requete as CFDictionary)
  }
}
