import Foundation

/// Les réponses de l'API, telles que la console les reçoit (routes/seances.ts).
/// Les dates arrivent à l'heure de Paris, avec leur décalage.

struct Personne: Codable, Hashable, Sendable {
  var clientId: String?
  var prenom: String?
  var nom: String?

  var nomComplet: String {
    [prenom, nom].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
  }
}

struct TypeSeance: Codable, Hashable, Sendable {
  var id: String
  var cle: String?
  var libelle: String?
}

struct Seance: Codable, Hashable, Identifiable, Sendable {
  var id: String
  var debut: String
  var fin: String?
  var dureeMin: Int?
  var statut: String?
  var etatPaiement: String?
  var montantCentimes: Int?
  var mode: String?
  var type: TypeSeance?
  var libelleImporte: String?
  var personne: Personne
  // Propres à Aujourd'hui.
  var nature: String?
  var provenance: String?
  var questionnaire: String?
  var notesEcrites: Bool?

  var dateDebut: Date? { Dates.lire(debut) }
  var libelle: String { type?.libelle ?? libelleImporte ?? "Séance" }
  var qui: String { personne.nomComplet.isEmpty ? "Sans fiche" : personne.nomComplet }
}

struct Aujourdhui: Codable, Sendable {
  struct ATraiter: Codable, Hashable, Sendable {
    var sorte: String
    var seance: Seance

    /// Le geste, dit comme la console le dit.
    var geste: String {
      switch sorte {
      case "clore": "Marquer réalisée"
      case "notes": "Écrire les notes"
      case "questionnaire": "Relire le questionnaire"
      case "rattacher": "Rattacher à une fiche"
      default: sorte
      }
    }
  }

  var maintenant: String
  var jour: String
  var lendemainMatin: String?
  var journee: [Seance]
  var prochaine: Seance?
  var aTraiter: [ATraiter]
}

struct Periode: Codable, Sendable {
  var seances: [Seance]
}

struct Echange: Codable, Sendable {
  var jeton: String
  /// En millisecondes depuis 1970 : le serveur rend l'échéance du jeton telle qu'il la signe.
  /// Lue d'abord comme une date ISO, elle faisait échouer toute connexion (01/12/2026).
  var expireLe: Double?
  var deuxFacteurs: Bool
}

/// Les lecteurs ISO ne sont que lus après leur création : sûrs entre les fils.
enum Dates {
  nonisolated(unsafe) private static let lecteur: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime]
    return f
  }()
  nonisolated(unsafe) private static let lecteurFin: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
  }()

  static func lire(_ texte: String) -> Date? { lecteur.date(from: texte) ?? lecteurFin.date(from: texte) }

  static let paris = TimeZone(identifier: "Europe/Paris")!

  static var calendrier: Calendar {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = paris
    c.locale = Locale(identifier: "fr_FR")
    c.firstWeekday = 2
    return c
  }

  /// « 9 h », « 10 h 15 » : la console écrit les heures ainsi.
  static func heure(_ d: Date) -> String {
    let c = calendrier.dateComponents([.hour, .minute], from: d)
    let m = c.minute ?? 0
    return m == 0 ? "\(c.hour ?? 0) h" : String(format: "%d h %02d", c.hour ?? 0, m)
  }

  static func jour(_ d: Date) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "fr_FR")
    f.timeZone = paris
    f.dateFormat = "EEEE d MMMM"
    return f.string(from: d).capitalized(with: f.locale)
  }

  /// AAAA-MM-JJ, à Paris : la forme des périodes de l'API.
  static func simple(_ d: Date) -> String {
    let c = calendrier.dateComponents([.year, .month, .day], from: d)
    return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
  }
}
