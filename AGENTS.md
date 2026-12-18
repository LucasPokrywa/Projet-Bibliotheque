# Intervenir sur Ma Bibliothèque

Le catalogue de livres est partagé. Chaque compte possède une bibliothèque privée et suit ses lectures depuis le site Astro ou l’application Expo. Consulter le [README](README.md) pour l’installation et la configuration Docker Compose.

## Avant de modifier le dépôt

- Lire l’issue, ses critères d’acceptation, les consignes locales, le code concerné, ses appelants et ses tests. Reproduire le problème et en corriger la cause.
- Limiter les changements au périmètre demandé. Écarter les refactorisations annexes et les fonctionnalités supplémentaires.
- Reprendre le nommage et le style des fichiers voisins. Préférer des fonctions courtes, lisibles et typées. Réutiliser les services et composants avant de dupliquer du code ou d’ajouter une dépendance.
- Éviter `any`, les assertions de type injustifiées et les suppressions de diagnostics. Valider les données externes avant de les utiliser.

## API et données

- Dans `api/src`, enregistrer les contrôleurs et fournisseurs NestJS dans `app.module.ts`. Garder le traitement HTTP dans `v1/*.controller.ts` et la logique métier dans les `*.service.ts` du domaine. Conserver les extensions `.js` des imports locaux.
- Définir les contrats dans les dossiers `dto/` des domaines. Utiliser `class-validator` avec le `ValidationPipe` global. Documenter les opérations, l’authentification, les réponses et les erreurs avec les décorateurs Swagger.
- Préserver les routes `/v1`, les statuts, les formats de réponse et les erreurs Problem Details consommés par les deux clients. Pour l’ISBN et les couvertures, vérifier aussi les échanges avec `api/python_script/`.
- Utiliser `DatabaseService` et les modèles PostgreSQL de `api/prisma/schema.prisma`. Synchroniser le schéma Prisma avec les changements SQL.
- Pour faire évoluer la base, ajouter une migration numérotée dans `bdd/migrations/` et sa copie dans `bdd/Dockerfile` après les précédentes. Vérifier une installation neuve depuis `bdd/init.sql` et une mise à niveau sur une copie de test. Préserver les données et rendre chaque migration rejouable, car `scripts/migrate.sh` sauvegarde puis réapplique tous les fichiers SQL.

## Sécurité

- Déduire l’identité de la session et vérifier la propriété des ressources à chaque accès privé. Un pseudo dans une URL ne prouve aucun droit. Appliquer `AuthGuard` et, pour les opérations réservées, `AdminGuard`.
- Préserver les cookies HttpOnly, la protection CSRF et la limitation de débit. Tester aussi les refus d’accès.
- Ne jamais coder d’identifiants en dur ni exposer de secrets, de cookies ou de données personnelles dans les journaux, les tests ou les rapports. Utiliser les variables d’environnement décrites dans les fichiers d’exemple.
- Consulter `ops/` pour HTTPS, Caddy et systemd, et `scripts/` pour les sauvegardes, restaurations et migrations. Isoler les essais des données de production.

## Web et mobile

- Dans `front/`, suivre aussi [les consignes Astro](front/AGENTS.md). Conserver le routage par fichiers dans `src/pages/` et la compilation statique. Réutiliser `Layout.astro`, `Navbar.astro`, `src/styles/global.css` et `src/lib/auth.ts`.
- Dans `mobile/` (React Native et Expo), conserver les onglets `library`, `add` et `settings` et les styles de `App.tsx`. Centraliser les appels HTTP dans `api.ts` et réutiliser `librarySearch.ts` pour la recherche.
- Préserver Android et iOS. Pour la caméra ou la reconnaissance de texte, vérifier les permissions et tester sur les versions de développement natives concernées.

## Vérifications

Depuis la racine, installer les dépendances des projets concernés avec la commande de la ligne correspondante. Ajouter ou adapter les tests du comportement modifié, puis exécuter les contrôles pertinents.

| Projet | Installation | Contrôles |
| --- | --- | --- |
| API (Node 26 en CI) | `npm ci --prefix api` | `npm run lint --prefix api` (Oxlint), `npm run build --prefix api` (Prisma et compilation TypeScript), `npm test --prefix api` (Vitest) |
| Web | `npm ci --prefix front` | `npm run build --prefix front` puis vérifier les pages et la navigation touchées. Aucun script dédié au lint, au typage ou aux tests. |
| Mobile (Node 22 en CI) | `npm ci --prefix mobile` | `npm run version:check --prefix mobile`, `npm test --prefix mobile`, `npm run typecheck --prefix mobile` |

- Pour les routes et la persistance, lancer `npm run test:e2e --prefix api` avec Docker et OpenSSL. Ce script crée une base PostgreSQL temporaire. Réserver les tests d’intégration directs à une base de test dédiée selon le README.
- Ne jamais masquer une erreur ou désactiver un test pour faire passer la CI.

## Livraison

- Respecter les workflows GitHub Actions de `.github/workflows/`. Les modifier uniquement si l’issue l’exige. Ne jamais déployer sans demande explicite.
- Rédiger les commits en anglais selon Conventional Commits et les descriptions de pull requests en français.
- Actualiser la documentation concernée et ce guide si l’architecture, les commandes ou les conventions évoluent.
- Vérifier chaque critère d’acceptation. Résumer les modifications, les contrôles exécutés et leurs résultats. Signaler les contrôles omis et les limites restantes. Expliquer précisément dans la pull request tout critère non satisfait.
