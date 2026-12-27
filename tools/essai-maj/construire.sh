#!/bin/bash
# Fabrique les APK d'essai, signés avec une clé jetable : A de départ, B bon, C cassé (erreur), H muet (ne confirme jamais son
# démarrage), D partie Android plus récente, G bon, E autre clé, F fichier modifié, Z installation classique
set -e
cd "$(dirname "$0")/../.."
mkdir -p apk
npx cap sync android >/dev/null
W=android/app/src/main/assets/public/js/padui.js
N=$(cat NATIVE)
cp "$W" /tmp/padui.js
cle() { keytool -genkeypair -keystore "$1" -storetype PKCS12 -storepass motdepasse -alias cops -keyalg RSA -dname CN=essai -validity 100 2>/dev/null; }
cle /tmp/essai.p12
cle /tmp/autre.p12
export KEYSTORE_FILE=/tmp/essai.p12 KEYSTORE_PASSWORD=motdepasse KEY_PASSWORD=motdepasse KEY_ALIAS=cops
chmod +x android/gradlew
mk() { # nom, numéro, niveau Android, code ajouté au jeu
  echo "${3:-$N}" > NATIVE
  cp /tmp/padui.js "$W"
  if [ -n "$4" ]; then echo "$4" >> "$W"; fi
  (cd android && VERSION_CODE=$2 ./gradlew -q assembleRelease -PupdateApi=http://10.0.2.2:8000/latest.json -PtestBuild=1)
  cp android/app/build/outputs/apk/release/app-release.apk "apk/$1.apk"
}
mk A 10
mk B 11 "" "window.MARQUE='B';"
mk C 12 "" "erreur de syntaxe ("
mk D 13 $((N+1))
mk G 14 "" "window.MARQUE='G';"
mk H 15 "" "CopsBoot.booted=true;window.MARQUE='H';"
mk Z 20
echo "$N" > NATIVE
cp /tmp/padui.js "$W"
BT=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
"$BT/apksigner" sign --ks /tmp/autre.p12 --ks-pass pass:motdepasse --out apk/E.apk apk/B.apk
python3 - <<'PY'
# F : même APK que B, un octet changé dans la page du jeu
import zipfile
b = bytearray(open('apk/B.apk', 'rb').read())
i = zipfile.ZipFile('apk/B.apk').getinfo('assets/public/index.html')
b[i.header_offset + 30 + len(i.filename) + 60] ^= 1
open('apk/F.apk', 'wb').write(b)
PY
ls -l apk
