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
