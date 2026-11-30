import AppKit
import SwiftUI

@main
struct LuminoseApp: App {
  @State private var session = Session()
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup("Luminose") {
      Racine()
        .environment(session)
        .frame(minWidth: 760, minHeight: 520)
        .onChange(of: phase) { _, nouvelle in
          if nouvelle == .active { session.revientAuPremierPlan() } else { session.passeEnArrierePlan() }
        }
    }
    .commands {
      CommandGroup(after: .appInfo) {
        Button("Verrouiller") { session.verrouiller() }
          .keyboardShortcut("l", modifiers: [.command, .control])
      }
    }
  }
}

/// Une app lancée hors d'un paquet .app (`swift run`) ne prend pas la main :
/// on la lui donne, sans quoi la fenêtre s'ouvre derrière le Terminal.
private enum Activation {
  @MainActor static func activer() {
    NSApplication.shared.setActivationPolicy(.regular)
    NSApplication.shared.activate(ignoringOtherApps: true)
  }
}

struct Racine: View {
  @Environment(Session.self) private var session

  var body: some View {
    Group {
      switch session.etat {
      case .verrouillee: VerrouVue()
      case .aConnecter: ConnexionVue()
      case .ouverte: Principale()
      }
    }
    .onAppear { Activation.activer() }
  }
}
