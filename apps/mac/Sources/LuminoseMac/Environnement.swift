import Foundation

/// Où l'app se branche (SPEC §14.8). La production n'arrive qu'à l'étape M5 (§17.4) :
/// jusque-là, l'app ne connaît que la recette, et le local pour le développement.
enum Environnement: String, CaseIterable, Identifiable, Sendable {
  case recette
  case local

  var id: String { rawValue }

  var origine: URL {
    switch self {
    case .recette: URL(string: "https://gestion-recette.luminose.fr")!
    case .local: URL(string: "http://localhost:7860")!
    }
  }

  var nom: String {
    switch self {
    case .recette: "Recette"
    case .local: "Local"
    }
  }

  /// Le choix est gardé d'un lancement à l'autre ; il n'a rien de secret.
  static var courant: Environnement {
    get { Environnement(rawValue: UserDefaults.standard.string(forKey: "environnement") ?? "") ?? .recette }
    set { UserDefaults.standard.set(newValue.rawValue, forKey: "environnement") }
  }
}
