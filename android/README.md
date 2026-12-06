# Present — coque Android

Application Android qui embarque l'app web du dépôt (aucune duplication : `app/build.gradle.kts`
copie `index.html`, `css/`, `js/`, `assets/` et `progress-data.json` dans les assets à chaque build).

- Une seule activité (`MainActivity`), WebView chargée depuis une origine https locale
  (`https://appassets.androidplatform.net/www/index.html`) : le stockage local persiste et les
  routes `#/…` fonctionnent.
- Bouton retour : ferme la feuille ouverte, sinon recule dans l'historique de l'app.
- `js/native.js` : dans la coque, les exports (JSON, Markdown, HTML) passent par le sélecteur
  de fichier Android au lieu du téléchargement navigateur ; l'import utilise le même sélecteur.
- Sans `server.py`, l'app bascule en **mode manuel** (données dans l'app + export/import JSON) :
  le coach, la voix TTS et la synchro `db.json` ne sont pas disponibles dans l'APK.

## Compiler

Prérequis : JDK 17, Android SDK (plateforme 34, build-tools 34.0.0).

```sh
cd android
echo "sdk.dir=$ANDROID_HOME" > local.properties   # ou définir ANDROID_HOME
./gradlew assembleDebug
# APK : app/build/outputs/apk/debug/app-debug.apk
```

`adb install -r app/build/outputs/apk/debug/app-debug.apk`

Pour une version signée, créer un keystore et un `signingConfig` de release
(`./gradlew assembleRelease` produit un APK non signé en l'absence de keystore).
