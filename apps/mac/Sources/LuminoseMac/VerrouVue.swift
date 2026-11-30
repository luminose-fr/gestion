import SwiftUI

/// L'écran verrouillé : rien n'est déchiffré avant Touch ID (SPEC §17.3, point 3).
struct VerrouVue: View {
  @Environment(Session.self) private var session

  var body: some View {
    VStack(spacing: 16) {
      Image(systemName: "lock.fill").font(.system(size: 36)).foregroundStyle(.secondary)
      Text("Luminose").font(.title2.weight(.semibold))
      Text(session.environnement.nom).font(.callout).foregroundStyle(.secondary)
      Button("Ouvrir avec Touch ID") { Task { await session.deverrouiller() } }
        .keyboardShortcut(.defaultAction)
        .controlSize(.large)
      if let e = session.erreur { Text(e).font(.callout).foregroundStyle(.red) }
    }
    .padding(40)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .task { await session.deverrouiller() }
  }
}
