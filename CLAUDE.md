# Cops (Patrol-X 2098) — notes pour Claude

Jeu Three.js empaqueté en APK Android via Capacitor 6. Pas de bundler : `www/` est servi tel quel.

## Ne PAS lire (vendored / binaire, coûte des milliers de tokens)
- `www/js/three.min.js`, `www/js/GLTFLoader.js`, `www/js/SkeletonUtils.js`, `www/js/capacitor.js`
- `www/models/*.glb` (robot, tank, heavy, car), `www/fonts/*`, `android/app/src/main/res/**`, `package-lock.json`

## Carte du code (objet global `G`)
- `www/js/core.js` : `G.loadModels` (robot + chars découpés caisse/tourelle : `TANK_T` petit, `HEAVY_T` gros = dread ; `prepCar` = forme voiture du robot), renderer, matériaux, ville, effets, robot (`G.buildRobot`, classe pilote), `G.perfTick`
- `www/js/assault.js` : Assaut (solo / écran partagé / LAN / en ligne) ; variantes `opts.game` = `assault`|`koth`|`race`|`surv` (`VAR` ; survie = joueurs alliés contre le gang, équipe 2) ; médailles, super (`sup`), largages (`drop`), carte vivante (`live` : barils, accélérateurs, téléporteurs, météo) ; `G.Assault.debug` pour les tests
- Robot et véhicules : `G.skinMat(modèle, équipe, peinture)` dans `core.js` ; textures du robot par `tools/robot`, modèles et textures des chars, hélico, zeppelin et bolide par `tools/units` (voir les README)
- `www/js/prog.js` : progression (XP, grades, déblocages visuels, défis du jour), sauvegarde `cops_prog` ; compteurs de partie par `stat(équipe, clé)` dans `assault.js`, tenus par l'hôte et envoyés aux invités (`st`)
- 3 et 4 joueurs (LAN / en ligne, chacun pour soi) dans `assault.js` : `TE` équipes, `ffa()`, `out`/`rank` éliminés, `eliminate`, `foeOrder` (boutons de voie = cible), `peerOf[équipe]` ; un invité coupé a 60 s pour revenir sans bloquer les autres
- `www/js/missions.js` : mode Missions · `maps.js` : cartes (secteur, port, collines ; `trois` / `quatre` = cartes à territoires pour 3 et 4 joueurs, `frontMap`, `G.mapFor(n)`, bases par `map.sides`), `G.mapPicker`, `G.gamePicker`
- `www/js/main.js` : menu + boucle `frame()` · `padui.js` : navigation manette
- `www/js/tutorial.js` : didacticiel `G.Tutorial` (étapes + conditions) ; Assaut solo Secteur 7 avec `opts.tuto` : bot figé jusqu'à `G.Assault.release()`
- `www/js/net.js` + `lobby.js` : LAN (plugin natif `LanPlugin.java`, BroadcastChannel en navigateur) et EN LIGNE (WebSocket vers `server/relay.js`, adresse intégrée et non affichée `G.Lobby.srv`, même interface G.Net ; `G.Net.useOnline()/useLan()`)
- `server/relay.js` : serveur relais Node (Raspberry Pi) : présence + défi, codes de partie, relais, reconnexion ; guide `server/README.md`
- Mise à jour via GitHub Releases (`build-N`) : `www/js/updater.js` (bandeau) + `UpdaterPlugin.java` (vérification, téléchargement, signature, surveillance du démarrage) + `WebBundle.java` (extraction dans `no_backup/www-N`, choix de version, retour arrière) + `www/js/sauvegarde.js` (premier script : erreurs de démarrage, copie des réglages). Seul le jeu est remplacé, sans réinstaller ; `bundle.json` est écrit par Gradle
- **`NATIVE`** (racine) : l'augmenter de 1 dès qu'on touche à `android/`, `capacitor.config.json` ou `package*.json` (la CI bloque sinon) ; les applis installées repassent alors par l'installation classique. Ne pas l'augmenter pour un changement de `www/` seul
- Tout changement du système de mise à jour : pousser une branche `essai-…` (essai complet sur Android 9, 11 et 14 émulés, `tools/essai-maj/`) avant `main`

## Lire efficacement
Lignes très longues (code compacté) : `grep -n` ciblé puis `sed -n A,Bp`, jamais le fichier entier.

## Tests
```
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i --prefix /tmp/pw --no-save playwright@1.49.1 ws@8
NODE_PATH=/tmp/pw/node_modules CHROME_PATH=/usr/bin/google-chrome node tests/smoke.cjs
```

## CI
`.github/workflows/build.yml` : tests sur toutes les branches, APK + Release seulement sur `main` (ou lancement manuel).
Signature : secrets `KEYSTORE_BASE64` (.p12 en base64) + `KEYSTORE_PASSWORD`. Ne jamais commiter de keystore.

## Workflow
Travailler directement sur `main` (demande du propriétaire) : tests locaux OK avant chaque push. Chaque push hors `.md` publie une Release.
