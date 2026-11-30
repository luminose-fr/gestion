import SwiftUI

/// L'agenda, à la semaine, en lecture (M1). Poser et déplacer arrivent avec
/// le réseau seulement (SPEC §17.3, point 5).
struct AgendaVue: View {
  @Environment(Session.self) private var session
  @State private var lundi = AgendaVue.lundi(de: .now)
  @State private var lu: Api.Lu<Periode>?
  @State private var luA: Date?
  @State private var erreur: String?

  static func lundi(de d: Date) -> Date {
    let c = Dates.calendrier
    return c.date(from: c.dateComponents([.yearForWeekOfYear, .weekOfYear], from: d)) ?? d
  }

  private var jours: [Date] {
    (0..<7).compactMap { Dates.calendrier.date(byAdding: .day, value: $0, to: lundi) }
  }

  var body: some View {
    List {
      if let erreur { Text(erreur).foregroundStyle(.red) }
      ForEach(jours, id: \.self) { jour in
        let duJour = (lu?.valeur.seances ?? []).filter { s in
          s.dateDebut.map { Dates.calendrier.isDate($0, inSameDayAs: jour) } ?? false
        }.sorted { $0.debut < $1.debut }
        Section(Dates.jour(jour)) {
          if duJour.isEmpty { Text("—").foregroundStyle(.tertiary) }
          ForEach(duJour) { LigneSeance(seance: $0) }
        }
      }
    }
    .navigationTitle("Agenda")
    .navigationSubtitle("Semaine du \(Dates.jour(lundi))")
    .toolbar {
      ToolbarItem { Fraicheur(copieDu: lu?.copieDu, luA: luA) }
      ToolbarItemGroup {
        Button { decaler(-7) } label: { Image(systemName: "chevron.left") }.keyboardShortcut(.leftArrow, modifiers: .command)
        Button("Cette semaine") { lundi = AgendaVue.lundi(de: .now) }
        Button { decaler(7) } label: { Image(systemName: "chevron.right") }.keyboardShortcut(.rightArrow, modifiers: .command)
      }
    }
    .task(id: lundi) { await rafraichir() }
  }

  private func decaler(_ n: Int) {
    lundi = Dates.calendrier.date(byAdding: .day, value: n, to: lundi) ?? lundi
  }

  private func rafraichir() async {
    let dimanche = Dates.calendrier.date(byAdding: .day, value: 6, to: lundi) ?? lundi
    lu = nil
    let (r, e) = await charger("/api/seances?du=\(Dates.simple(lundi))&au=\(Dates.simple(dimanche))", comme: Periode.self, session: session)
    if let r { lu = r; if r.copieDu == nil { luA = .now } }
    erreur = e
  }
}
