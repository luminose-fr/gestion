# Luminose pour Mac

L'app native de la pratique (SPEC §17) : Aujourd'hui, Agenda, et bientôt la séance, les
fiches, les paiements. Elle parle à la même API que la console.

```
./construire.sh        # construit, signe, installe ~/Applications/Luminose.app
swift test             # les tests de l'app
```

Sur le Mac seulement, avec Xcode : c'est l'exception à « la machine qui construit » de
CLAUDE.md. SwiftPM n'écrit rien dans `node_modules`.

La connexion passe par la console (`/app-mac`, §17.2) : il faut que l'environnement visé
porte la route `/auth/app/*`. La copie hors ligne est chiffrée, s'ouvre par Touch ID et
s'efface à la déconnexion (§17.3).
