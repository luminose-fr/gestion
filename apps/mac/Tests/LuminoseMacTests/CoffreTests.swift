import Foundation
import Testing
@testable import LuminoseMac

@Suite struct PkceTests {
  @Test func leDefiEstLEmpreinteDuVerificateur() {
    let p = Pkce()
    #expect(p.defi.count == 43)
    #expect(p.defi.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil)
    #expect(p.etat.range(of: "^[A-Za-z0-9_-]{16,64}$", options: .regularExpression) != nil)
    #expect(p.verificateur.count >= 43 && p.verificateur.count <= 128)
  }
}

@Suite struct DatesTests {
  @Test func lHeureSEcritCommeLaConsole() {
    #expect(Dates.lire("2026-11-30T09:00:00+01:00").map(Dates.heure) == "9 h")
    #expect(Dates.lire("2026-11-30T10:15:00+01:00").map(Dates.heure) == "10 h 15")
  }

  @Test func laSeanceSeDecodeTelleQueLApiLaRend() throws {
    let json = #"{"id":"s1","debut":"2026-11-30T09:00:00+01:00","fin":"2026-11-30T10:00:00+01:00","occupeJusqua":"2026-11-30T10:15:00+01:00","dureeMin":60,"revision":1,"statut":"prevue","etatPaiement":"a_payer","montantCentimes":8000,"mode":"cabinet","listeAttente":false,"agendaEtat":"ecrit","origine":"console","type":{"id":"t","cle":"suivi","libelle":"Séance de suivi"},"libelleImporte":null,"personne":{"clientId":"c","prenom":"Claire","nom":"Martin"}}"#
    let s = try JSONDecoder().decode(Seance.self, from: Data(json.utf8))
    #expect(s.qui == "Claire Martin")
    #expect(s.libelle == "Séance de suivi")
  }
}

@Suite struct EchangeTests {
  /// La réponse exacte de POST /auth/app/echange (workers/api/src/index.ts).
  @Test func lEchangeSeDecodeTelQueLeServeurLeRend() throws {
    let json = #"{"jeton":"abc.def","expireLe":1796100000000,"deuxFacteurs":true}"#
    let e = try JSONDecoder().decode(Echange.self, from: Data(json.utf8))
    #expect(e.jeton == "abc.def")
    #expect(e.deuxFacteurs)
  }
}
