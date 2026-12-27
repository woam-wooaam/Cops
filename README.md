# Cops — Patrol-X 2098

<p align="center"><a href="https://github.com/woam-wooaam/Cops/releases/latest/download/cops.apk"><img src="www/img/qr-apk.svg" width="180" alt="QR code : télécharger la dernière version"></a><br><b>Scanne pour installer la dernière version (Android)</b></p>


Jeu de robot policier en 3D au style cartoon (aplats, contours, ombres portées), inspiré de Future Cop: L.A.P.D. (PS1), pour Android.

- **Missions** (solo) : détruire les 4 générateurs du gang puis la méga-unité Goliath.
- **Assaut solo** : 1 contre 1 face au robot « Capitaine Orage » (facile, normal, difficile).
- **Trois cartes** pour l'Assaut : *Secteur 7* (règles classiques ; voie centrale surélevée, toit-terrasse, ascenseur vers un toit) et *Port de San Pedro* (règles du GDD Precinct Assault : QG à points de structure, 5 avant-postes capturés par présence, tourelles liées, revenu par seconde, surchauffe, missiles et mines limités, canal franchissable en hovercar, relief : ponts surélevés et rampes, quai surélevé, plateau desservi par un ascenseur). et *Collines* (mêmes règles ; colline centrale, mesa, crête à ascenseur).
- **À deux** : 1 contre 1 sur le même écran (écran partagé, joysticks tactiles par moitié, clavier ou 2 manettes).
- **Armement** au choix (mitrailleuse, lance-flammes, fusil éclair ; missiles, mortier, torpille), **bonus** sur la carte (réparation, bouclier anti-émeute, surpuissance, munitions), un seul Char Titan et un seul Zeppelin Blindé par équipe, Hélicos de garde (2 par base, 1 par avant-poste, hors limite d'unités).
- **Améliorations** (option) : base (tourelles blindées, atelier, maintenance, bouclier du QG) et avant-postes (niveau 2 puis Relais, Usine ou Bastion, perdus à la capture).
- **Assaut LAN** (2 à 4 joueurs en wifi local ; à 3 et 4, carte divisée en autant de territoires, chacun pour soi) : créer ou rejoindre un salon, capturer les tourelles, acheter des unités (Char Bélier, Char Titan, Hélico, Zeppelin Blindé) et faire entrer un tank dans la base adverse.

## Installation et mises à jour

Chaque envoi sur `main` compile un APK signé et publie une Release `build-N`.
Quand le menu s'affiche, l'application compare sa version à la dernière Release (au plus une fois par minute) :

- **seul le jeu a changé** (cas courant) : elle télécharge l'APK, vérifie sa signature et en extrait le jeu dans son stockage privé. Rien à installer : la nouvelle version sert au lancement suivant, ou tout de suite avec RELANCER. Sur données mobiles, elle demande avant de télécharger ;
- **la partie Android a changé** (nombre du fichier `NATIVE` augmenté) : installation classique de l'APK.

Si une version téléchargée ne démarre pas (erreur, pas de menu en 25 s, ou deux démarrages ratés), l'application revient au jeu d'origine et n'essaie plus cette version.
Essai complet sur Android émulé : `tools/essai-maj/`, lancé par une branche `essai-…`.

Première installation : télécharger l'APK de la dernière Release depuis le téléphone et l'ouvrir.

## Signature

La clé de signature (`cops.p12`) n'est plus dans le repo. Deux secrets GitHub Actions sont nécessaires :
`KEYSTORE_BASE64` (le fichier .p12 encodé en base64 : `base64 -w0 cops.p12`) et `KEYSTORE_PASSWORD`.
Sans eux, le build produit un APK non signé et ne publie pas de Release. Garder une copie du .p12 hors ligne.
**Ne jamais changer de clé** : Android refuserait d'installer les mises à jour par-dessus l'ancienne version.

## Structure

- `www/` : le jeu (HTML + JavaScript, Three.js r128)
  - `js/core.js` moteur, contrôles, robot · `js/missions.js` mode solo · `js/maps.js` cartes de l'Assaut · `js/assault.js` mode Assaut et IA
  - `js/net.js` réseau (plugin natif, ou simulation entre onglets dans un navigateur) · `js/lobby.js` salons · `js/updater.js` mises à jour
- `android/` : projet Capacitor ; plugins natifs `LanPlugin.java` (TCP + annonces UDP, ports 47800/47801) et `UpdaterPlugin.java` + `WebBundle.java` (mises à jour)
- `.github/workflows/build.yml` : compilation et publication

## Tests automatiques

`node tests/smoke.cjs` (Playwright requis) : syntaxe, partie solo accélérée sur chaque carte, relief, ascenseur,
sortie des unités une à une, écran partagé, Missions et Assaut LAN entre deux onglets.
GitHub Actions les lance à chaque envoi ; l'APK n'est compilé et publié que s'ils passent.

## Tester dans un navigateur

```
cd www && python3 -m http.server 8000
```
Ouvrir deux onglets sur http://localhost:8000 : le mode Assaut LAN fonctionne entre onglets.
