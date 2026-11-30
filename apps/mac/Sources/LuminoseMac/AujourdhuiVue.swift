import SwiftUI

/// Aujourd'hui (refonte, lot 3) : la journée, la prochaine séance, et ce qui
/// attend un geste. En M1, l'écran se lit ; les gestes arrivent en M2.
struct AujourdhuiVue: View {
  @Environment(Session.self) private var session
  @State private var lu: Api.Lu<Aujourdhui>?
  @State private var luA: Date?
  @State private var erreur: String?

  var body: some View {
    List {
      if let erreur { Text(erreur).foregroundStyle(.red) }
      if let a = lu?.valeur {
        Section {
          if a.journee.isEmpty { Text("Aucune séance.").foregroundStyle(.secondary) }
          ForEach(a.journee) { LigneSeance(seance: $0) }
        } header: {
          Text(Dates.lire(a.maintenant).map(Dates.jour) ?? a.jour)
        }
        if a.journee.isEmpty, let p = a.prochaine {
          Section("Prochaine séance") {
            LigneSeance(seance: p, detail: p.dateDebut.map(Dates.jour))
          }
        }
        Section("À traiter") {
          if a.aTraiter.isEmpty { Text("Rien n’attend.").foregroundStyle(.secondary) }
          ForEach(a.aTraiter, id: \.self) { t in
            LigneSeance(seance: t.seance, detail: t.geste)
          }
        }
      }
    }
    .navigationTitle("Aujourd’hui")
    .toolbar {
      ToolbarItem { Fraicheur(copieDu: lu?.copieDu, luA: luA) }
      ToolbarItem { Button { Task { await rafraichir() } } label: { Image(systemName: "arrow.clockwise") }.keyboardShortcut("r") }
    }
    .task { await rafraichir() }
  }

  private func rafraichir() async {
    let (r, e) = await charger("/api/seances/aujourdhui", comme: Aujourdhui.self, session: session)
    if let r { lu = r; if r.copieDu == nil { luA = .now } }
    erreur = e
  }
}
