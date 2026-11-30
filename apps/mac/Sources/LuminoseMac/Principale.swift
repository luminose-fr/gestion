import AppKit
import SwiftUI

/// La fenêtre ouverte : la pratique à gauche (SPEC §17.1). L'éditorial et
/// Réglages restent dans la console web, ouverte d'un clic.
struct Principale: View {
  enum Ecran: Hashable { case aujourdhui, agenda }

  @Environment(Session.self) private var session
  @State private var ecran: Ecran? = .aujourdhui

  var body: some View {
    NavigationSplitView {
      List(selection: $ecran) {
        Label("Aujourd’hui", systemImage: "sun.max").tag(Ecran.aujourdhui)
        Section("Pratique") {
          Label("Agenda", systemImage: "calendar").tag(Ecran.agenda)
        }
        Section("Console web") {
          Button { NSWorkspace.shared.open(session.environnement.origine) } label: {
            Label("Contenus, Corpus, Réglages", systemImage: "safari")
          }
          .buttonStyle(.plain)
        }
      }
      .navigationSplitViewColumnWidth(min: 190, ideal: 210)
      .safeAreaInset(edge: .bottom) { Pied() }
    } detail: {
      switch ecran ?? .aujourdhui {
      case .aujourdhui: AujourdhuiVue()
      case .agenda: AgendaVue()
      }
    }
  }
}

private struct Pied: View {
  @Environment(Session.self) private var session

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      if !session.deuxFacteurs {
        Text("Connecté sans clé d’accès : les clients restent fermés.").font(.caption).foregroundStyle(.orange)
      }
      HStack {
        Text(session.environnement.nom).font(.caption).foregroundStyle(.secondary)
        Spacer()
        Menu {
          Button("Verrouiller") { session.verrouiller() }
          Button("Se déconnecter et effacer la copie", role: .destructive) { Task { await session.deconnecter() } }
        } label: { Image(systemName: "person.crop.circle") }
          .menuStyle(.borderlessButton).fixedSize()
      }
    }
    .padding(12)
  }
}

/// Ce que chaque écran montre au-dessus de lui : la fraîcheur de ce qu'il affiche.
struct Fraicheur: View {
  let copieDu: Date?
  let luA: Date?

  var body: some View {
    if let copieDu {
      Label("Hors ligne · copie du \(copieDu.formatted(date: .abbreviated, time: .shortened))", systemImage: "wifi.slash")
        .font(.caption).foregroundStyle(.orange)
    } else if let luA {
      Text("À jour à \(Dates.heure(luA))").font(.caption).foregroundStyle(.secondary)
    }
  }
}

/// Une ligne de séance, la même partout.
struct LigneSeance: View {
  let seance: Seance
  var detail: String?

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      Text(seance.dateDebut.map(Dates.heure) ?? "—")
        .font(.body.monospacedDigit()).frame(width: 64, alignment: .leading)
      VStack(alignment: .leading, spacing: 2) {
        Text(seance.qui).font(.body.weight(.medium))
        Text([seance.libelle, detail].compactMap { $0 }.joined(separator: " · "))
          .font(.callout).foregroundStyle(.secondary)
        if let p = seance.provenance { Text(p).font(.callout).foregroundStyle(.secondary) }
      }
      Spacer()
      if seance.statut == "annulee" { Text("Annulée").font(.caption).foregroundStyle(.secondary) }
      if seance.mode == "visio" { Image(systemName: "video").foregroundStyle(.secondary) }
    }
    .padding(.vertical, 4)
  }
}

/// Le chargement commun : la session expirée renvoie à la connexion.
@MainActor
func charger<T: Decodable & Sendable>(_ chemin: String, comme: T.Type, session: Session) async -> (Api.Lu<T>?, String?) {
  guard let api = session.api else { return (nil, nil) }
  do {
    return (try await api.lire(chemin, comme: T.self), nil)
  } catch Api.Erreur.nonConnecte {
    session.sessionExpiree()
    return (nil, nil)
  } catch {
    return (nil, error.localizedDescription)
  }
}
