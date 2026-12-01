# Luminose pour Mac

La console elle-même, embarquée dans une app Mac (SPEC §17) : mêmes écrans, même code
(`apps/manager`), mais l'interface est dans l'app et les données déjà lues sont gardées sur le
Mac, chiffrées, pour s'afficher sans attendre et se lire sans réseau.

```
./construire.sh               # construit, signe, installe ~/Applications/Luminose.app
./construire.sh --interface   # reconstruit d'abord l'interface sur la VM
cd src-tauri && cargo test    # les tests de la coquille
```

Tauri 2 (moteur de Safari, ~14 Mo). Sur le Mac seulement : c'est l'exception à « la machine
qui construit » de CLAUDE.md.

- `src-tauri/src/main.rs` : le protocole `luminose://`, qui sert l'interface et relaie l'API.
- `src-tauri/src/pont.rs` : la connexion par Safari (`/app-mac`, §17.2).
- `src-tauri/src/copie.rs` : la copie chiffrée (§17.3).

En développement, `cargo build --features tauri/custom-protocol` puis lancer
`$CARGO_TARGET_DIR/debug/luminose` : ce qui passe par le protocole s'écrit dans
`/tmp/luminose.log`, et le trousseau est à part (`fr.luminose.gestion.dev`).
