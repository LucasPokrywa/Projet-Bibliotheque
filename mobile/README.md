# Application mobile Ma Bibliothèque

Application Expo pour Android et iOS. Connexion obligatoire avec un compte créé sur le site, bibliothèque personnelle et ajout par ISBN saisi ou code-barres EAN-13 scanné. Le scan ou la saisie recherche et enregistre d'abord le livre dans le catalogue (`POST /v1/livres/isbn`), puis demande confirmation avant de l'ajouter à la bibliothèque (`POST /v1/bibliotheque`).

Dans **Ajouter un livre**, choisissez **Photographier une couverture** si vous
n’avez pas le code-barres. L’application vous montre le titre et les auteurs
reconnus et indique si Google Books les a vérifiés. Confirmez le résultat, ou
choisissez une fiche existante si l’application en affiche. Cette confirmation
enregistre le livre au catalogue si nécessaire et l’ajoute à votre bibliothèque.

## Démarrer

Le projet utilise Expo SDK 58. Le mode **Photographier une couverture** tente
d’abord de lire le texte sur le téléphone avec ML Kit sur Android ou Vision
sur iOS. Il faut une version de développement de l’application pour cette lecture
locale. Expo Go reste utilisable avec la reconnaissance de la photo par Gemini.

```bash
cd mobile
npm ci
npm start
```

Pour tester la lecture locale, connectez le téléphone Android en USB avec le
débogage USB activé, puis, depuis `mobile`, lancez `npm run android -- --device`.
Sur iOS, utilisez `npm run ios -- --device` depuis un Mac configuré pour le
développement iOS. Ouvrez ensuite l’application installée plutôt qu’Expo Go.

Dans la console Expo, cherchez `Lecture sur le téléphone`, puis la durée de
`POST /v1/livres/cover/text`. Si Google Books trouve une correspondance unique,
l’application affiche `OCR local`. Sinon, elle envoie la photo à Gemini, et
le journal affiche aussi `POST /v1/livres/cover`.

Pour ouvrir la version sans OCR local dans Expo Go, lancez `npm start -- --go`.
L’API HTTPS de production est configurée par défaut. Pour tester une API locale,
définissez `EXPO_PUBLIC_API_URL` sur une adresse accessible depuis le téléphone.

L'authentification utilise le cookie de session HttpOnly de l'API, transmis par les appels natifs avec `credentials: 'include'`. La session expire au bout d'une heure ; l'application demande une nouvelle connexion si l'API répond 401. Le comportement de conservation du cookie après fermeture dépend du système et du client natif ; une nouvelle connexion peut être nécessaire. La création de compte reste disponible sur le site web.

## Publier une version mobile

`app.json` est la source de la version publique au format `MAJOR.MINOR.PATCH`.
Une modification native ou une nouvelle version publique nécessite un APK.
Pour préparer cette version, modifiez `expo.version` dans `app.json`, puis lancez :

```bash
cd mobile
npm run version:sync
npm run version:check
npm test
npm run typecheck
```

Commitez `app.json`, `package.json` et `package-lock.json`. Le workflow
**Mobile release** tourne pour les changements dans `mobile/` sur `main` et
peut aussi être lancé manuellement depuis **Actions**. Il attend les tests
et le contrôle TypeScript avant de publier quoi que ce soit. Un push d’un tag
`vMAJOR.MINOR.PATCH` déclenche aussi la publication si le commit est déjà sur
`main` et que sa version correspond exactement à `app.json`. Un tag seul ne
change pas la version de l’application. Si la release existe déjà, le push
du tag ne reconstruit pas l’APK.

- **Version inchangée**. Le workflow publie sur EAS Update seulement si
  l’empreinte Android correspond à celle de l’APK publié. Si elle diffère,
  augmentez la version. Les OTA iOS sont publiées seulement lorsqu’un build
  iOS EAS compatible existe déjà sur le même canal.
- **Nouvelle version**. Le runner Android local produit un APK signé avec
  `eas build --local`, avec la signature configurée dans EAS. Le workflow
  attend la réussite, vérifie le paquet et la signature, puis publie le tag,
  la GitHub Release et `bibliotheque-vMAJOR.MINOR.PATCH.apk`. GitHub génère
  les notes depuis la version publique précédente. L’asset `mobile-runtime.json`
  fournit l’empreinte du binaire, son certificat et son `versionCode` au workflow.
- **Canal preview**. Lancez le workflow manuellement sur `main` avec
  `channel=preview`. Il publie une OTA de test pour les runtimes déjà construits
  sur `preview`. Il faut d’abord installer un build preview. Une nouvelle
  empreinte nécessite un nouveau build preview.

### Configuration à faire une fois

1. Dans Expo, créez un jeton de compte ou de robot autorisé à construire et à
   publier sur le projet EAS existant `ma-bibliotheque`. Ajoutez-le dans GitHub,
   **Settings → Secrets and variables → Actions → New repository secret**, sous
   le nom `EXPO_TOKEN`. GitHub fournit son propre `GITHUB_TOKEN` au workflow
   avec `contents: write`. Aucun jeton GitHub personnel n’est nécessaire.
2. Vérifiez le lien avec le projet existant et ses canaux. Exécutez `channel:create`
   seulement pour un canal absent. Utilisez des canaux reliés aux branches EAS
   de même nom pour simplifier les tests et le suivi.

   ```bash
   cd mobile
   npx eas-cli@28.3.1 login
   npx eas-cli@28.3.1 project:info
   npx eas-cli@28.3.1 channel:list
   npx eas-cli@28.3.1 channel:create preview
   npx eas-cli@28.3.1 channel:create production
   npx eas-cli@28.3.1 credentials --platform android
   ```

3. Configurez dans EAS **la clé de signature de l’APK Android déjà distribué**.
   Ne générez pas une nouvelle clé pour remplacer un APK installé. Vérifiez
   aussi que le prochain `versionCode` EAS sera supérieur au précédent. Si la
   version distante doit être initialisée, utilisez
   `npx eas-cli@28.3.1 build:version:set --platform android --profile production`
   et indiquez le code du dernier APK. EAS l’incrémente au build suivant. Le
   workflow refusera de publier un APK incompatible avec la version précédente.
4. Réservez les valeurs `EXPO_PUBLIC_*` aux données publiques. Pour changer
   l’adresse de l’API, configurez `EXPO_PUBLIC_API_URL` dans l’environnement EAS
   `preview` ou `production` concerné. Le projet utilise l’API HTTPS publique
   par défaut. Le dépôt GitHub configuré dans `app.json` doit rester public pour
   que l’application puisse consulter et télécharger les releases sans secret.
5. Dans GitHub, ouvrez **Settings → Actions → Runners → New self-hosted runner**,
   sélectionnez **Linux**, puis suivez les commandes d’installation dans un
   dossier dédié sur la machine de build. À la configuration, ajoutez le label
   **`mobile-android`** (par exemple avec `--labels mobile-android` dans la
   commande `./config.sh` proposée), puis démarrez le runner avec `./run.sh` ou
   son service. Installez `gh`, `jq`, `unzip` et le SDK Android (plateforme 37,
   Build Tools 37, NDK `27.1.12297006` et CMake) sur cette machine. Faites pointer
   `ANDROID_HOME` vers le SDK si celui-ci ne se trouve pas dans `~/Android/Sdk`.
   Le workflow installe Node 22 et Java 17 pour le job et limite les workers Gradle
   pour maîtriser la mémoire. Comme le dépôt est
   public, utilisez de préférence une VM ou un compte dédié et réservez ce
   runner aux workflows de publication de confiance. Les tests et les OTA
   s’exécutent sur les runners GitHub, même si le runner Android est hors ligne.

Quand une nouvelle version arrive sur `main`, GitHub attend que le runner
`mobile-android` soit en ligne avant de compiler. Si la version est déjà
publiée, le runner local n’est pas sollicité. La signature EAS et le secret
`EXPO_TOKEN` restent les mêmes que pour un build distant.

### Tester OTA et APK

```bash
# Depuis mobile. Produit un APK de test avec le canal preview.
npm ci
npm test
npm run typecheck
npx eas-cli@28.3.1 build --platform android --profile preview --wait

# Après un changement JavaScript compatible présent sur main.
gh workflow run mobile-release.yml --ref main -f channel=preview
npx eas-cli@28.3.1 update:list --branch preview --platform android
```

Installez l’APK preview, ouvrez-le en ligne, laissez la mise à jour se
télécharger, puis fermez et rouvrez l’application. Elle s’applique
automatiquement au prochain démarrage après son téléchargement. Le démarrage
utilise la version disponible sur l’appareil immédiatement, y compris hors
ligne. Expo Go et les builds de développement ne sont pas un test OTA.

Sur Linux ou macOS avec le SDK Android et un JDK configurés, l’APK preview
peut aussi être compilé sur votre machine. La connexion Expo reste nécessaire
pour retrouver le projet et sa signature EAS.

```bash
# Depuis mobile. Utilisez un checkout sans dossier android/ généré pour tester
# la même configuration native que GitHub Actions.
npx eas-cli@28.3.1 build --platform android --profile preview --local --output ./bibliotheque-preview.apk
```

Ce build local ne crée pas de build terminé dans l’historique EAS Build. Le
workflow `preview` exige cette référence distante pour vérifier la
compatibilité. Avec l’APK local, testez l’OTA en publiant manuellement sur
`preview` depuis le même état natif, avec `npx eas-cli@28.3.1 update --channel preview --environment preview --platform android`.
EAS ne servira la mise à jour qu’aux APK du même runtime.

Pour tester une mise à jour native, installez un APK **production** intégrant
ce système, puis publiez une version supérieure avec le workflow. L’application
propose le téléchargement de l’APK via le navigateur. Ouvrez ensuite le fichier
téléchargé et confirmez l’installation dans Android, qui peut demander une
autorisation d’installation au navigateur. OTA et installation d’APK sont deux
parcours distincts. L’ancien APK `1.0.0` ne possède pas encore la notification :
installez la première nouvelle version manuellement depuis GitHub Releases.
