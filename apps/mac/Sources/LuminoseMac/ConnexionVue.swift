import AuthenticationServices
import SwiftUI

/// La connexion par le pont de la console (SPEC §17.2) : une feuille de Safari,
/// la connexion habituelle, Touch ID compris, puis le retour à l'app.
struct ConnexionVue: View {
  @Environment(Session.self) private var session
  @Environment(\.webAuthenticationSession) private var feuille
  @State private var enCours = false

  var body: some View {
    @Bindable var session = session
    VStack(spacing: 16) {
      Text("Se connecter").font(.title2.weight(.semibold))
      Text("La connexion se fait sur la console, dans une feuille de Safari, avec votre mot de passe et Touch ID.")
        .multilineTextAlignment(.center).foregroundStyle(.secondary).frame(maxWidth: 380)
      Picker("Environnement", selection: Binding(get: { session.environnement }, set: { session.changerEnvironnement($0) })) {
        ForEach(Environnement.allCases) { Text($0.nom).tag($0) }
      }
      .pickerStyle(.segmented).frame(width: 220)
      Button(enCours ? "Connexion…" : "Se connecter") { Task { await connecter() } }
        .keyboardShortcut(.defaultAction).controlSize(.large).disabled(enCours)
      if let e = session.erreur { Text(e).font(.callout).foregroundStyle(.red).frame(maxWidth: 380) }
    }
    .padding(40)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func connecter() async {
    enCours = true
    defer { enCours = false }
    let (adresse, pkce) = session.preparerConnexion()
    do {
      // Session partagée avec Safari : déjà connecté à la console, le retour est immédiat.
      let retour = try await feuille.authenticate(using: adresse, callbackURLScheme: "luminose-gestion", preferredBrowserSession: .shared)
      await session.terminerConnexion(retour: retour, pkce: pkce)
    } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {
      // Florent a fermé la feuille : rien à dire.
    } catch {
      session.erreur = error.localizedDescription
    }
  }
}
