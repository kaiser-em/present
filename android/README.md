# Present — application Android

Application Android qui embarque l'app web du dépôt (aucune duplication : `app/build.gradle.kts`
copie `index.html`, `css/`, `js/`, `assets/` et `progress-data.json` dans les assets à chaque build).

- Une seule activité (`MainActivity`), WebView chargée depuis une origine https locale
  (`https://appassets.androidplatform.net/index.html`) : le stockage local persiste et les
  routes `#/…` fonctionnent.
- Bouton retour (y compris le retour prédictif d'Android 13+) : ferme la feuille ouverte,
  sinon recule dans l'historique de l'app.

## Le serveur et le coach sont dans l'app

Rien à installer à côté : `js/engine.js` remplace `server.py` + `coach.py` **dans l'application**.

| Ce que faisait le serveur | Dans l'app |
| --- | --- |
| `GET/PUT /api/db` | `js/engine.js`, base stockée dans l'app (avec `etag`, `rev`, conflits 409) |
| `/api/coach/*` (chat, sermons, examen, versets, mémoire, carnet d'idées, plan) | `js/engine.js` |
| Appel au fournisseur IA | pont natif (`MainActivity`) : requête HTTP sans CORS ni limite de navigateur |
| Voix (edge-tts) | synthèse vocale **de l'appareil**, gratuite et hors ligne, servie en local à la page |
| Voix OpenAI / ElevenLabs | téléchargement natif de l'audio, puis lecture locale |
| Planificateur autonome | minuteur dans l'app + notification Android |
| Web Push | notification locale Android |

Conséquences :
- la clé API et `db.json` restent sur le téléphone (stockage privé de l'app, `allowBackup="false"`) ;
- le mode manuel de secours n'est plus nécessaire : la base et le coach fonctionnent hors ligne
  (seuls les appels à l'IA et les voix distantes demandent Internet) ;
- le planificateur tourne quand l'app est ouverte (le message est créé au plus tard à la
  prochaine ouverture si l'heure est passée depuis moins de deux heures).

`js/native.js` : dans la coque, les exports (JSON, Markdown, HTML) passent par le sélecteur de
fichier Android au lieu du téléchargement navigateur, par morceaux pour les gros fichiers ;
l'import utilise le même sélecteur. Le service worker n'est pas enregistré dans l'APK
(les fichiers sont déjà embarqués, aucun cache périmé).

## Compiler

Prérequis : JDK 17, Android SDK (plateforme 36, build-tools 36.0.0).

```sh
cd android
echo "sdk.dir=$ANDROID_HOME" > local.properties   # ou définir ANDROID_HOME
./gradlew assembleDebug
# APK : app/build/outputs/apk/debug/app-debug.apk
```

`adb install -r app/build/outputs/apk/debug/app-debug.apk`

Une copie de l'APK de debug prêt à installer est versionnée dans `android/apk/`.
Pour une version signée, créer un keystore et un `signingConfig` de release
(`./gradlew assembleRelease` produit un APK non signé en l'absence de keystore).
