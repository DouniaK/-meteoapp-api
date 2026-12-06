# API MeteoAPP

API REST (Node.js / Express) : comptes, favoris et feedbacks dans **PostgreSQL** (SQL), historique de recherches dans **MongoDB** (NoSQL).

## Architecture en couches

```
Routes (HTTP)  ->  Services (règles métier)  ->  Repositories (SQL)  ->  PostgreSQL
 src/routes        src/services                   src/repositories
        \__ middleware : auth (JWT), errorHandler, rate limit, helmet __/
```

- **Routes** : reçoivent la requête HTTP, appellent la couche suivante, renvoient du JSON.
- **Services** : règles métier (validation, hash du mot de passe, création du jeton).
- **Repositories** : seul endroit qui contient du SQL, toujours paramétré (anti injection SQL).

## Endpoints

| Méthode | Route | Accès | Rôle |
|---|---|---|---|
| POST | /api/auth/register | public | Créer un compte -> 201 `{ mfaRequired, mfaToken, email }` + code envoyé par e-mail |
| POST | /api/auth/login | public | Étape 1 (mot de passe) -> 200 `{ mfaRequired, mfaToken, email }` + code envoyé par e-mail |
| POST | /api/auth/verify-code `{ mfaToken, code }` | public | Étape 2 (code à 6 chiffres) -> 200 `{ token, user }` |
| POST | /api/auth/resend-code `{ mfaToken }` | public | Renvoyer un code (1 par minute maximum) |
| GET | /api/favorites | connecté | Lister mes favoris |
| POST | /api/favorites `{ label }` | connecté | Ajouter un favori (409 si doublon) |
| DELETE | /api/favorites/:cityId | connecté | Supprimer un favori (404 si absent) |
| GET | /api/feedbacks/conditions | public | Les 9 conditions météo |
| POST | /api/feedbacks `{ city, conditionCode }` | connecté | Envoyer un retour |
| GET | /api/feedbacks/stats?city=... | public | Statistiques d'une ville |
| POST | /api/history `{ city }` | connecté | Enregistrer une ville consultée (MongoDB) |
| GET | /api/history?limit=5 | connecté | Dernières recherches |
| DELETE | /api/history | connecté | Effacer mon historique |
| DELETE | /api/account `{ password }` | connecté | Supprimer mon compte et toutes mes données (RGPD) -> 204 |
| GET | /health | public | Sonde de santé (teste PostgreSQL, et MongoDB si configuré) |

Authentification : en-tête `Authorization: Bearer <jeton>`.

## Sécurité mise en place

- Mots de passe hachés avec **bcrypt** (jamais stockés ni renvoyés en clair).
- Authentification par **jeton JWT** signé, durée de vie limitée (7 jours).
- **Vérification en deux étapes par e-mail** : après le mot de passe, un code à 6 chiffres
  (tiré avec un générateur cryptographique) est envoyé par e-mail (API Brevo). Le code est
  stocké sous forme d'empreinte HMAC-SHA256, valable 10 minutes, utilisable une seule fois,
  bloqué après 5 essais, comparé à temps constant ; renvoi limité à 1 par minute. Le jeton
  intermédiaire (`purpose: "mfa"`) ne donne accès à aucune donnée.
- Requêtes SQL **paramétrées** (protection contre l'injection SQL, testée).
- Message d'erreur identique pour « email inconnu » et « mauvais mot de passe ».
- **helmet** (en-têtes de sécurité), **limitation de débit** sur la connexion (anti force brute),
  taille des requêtes limitée, détails d'erreurs internes jamais renvoyés au client.
- **Droit à l'effacement (RGPD)** : `DELETE /api/account` redemande le mot de passe, efface l'historique MongoDB puis le compte
  (favoris et codes supprimés en cascade, avis rendus anonymes). Si MongoDB ne répond pas, rien n'est supprimé.
- Protection contre l'**injection NoSQL** : seules des chaînes de caractères sont acceptées.
- Secrets (`JWT_SECRET`, `DATABASE_URL`, `MONGODB_URI`, `BREVO_API_KEY`) uniquement dans des variables d'environnement.

## Lancer en local

```bash
cd backend
npm install
cp .env.example .env        # puis renseigner DATABASE_URL et JWT_SECRET
npm run db:init             # crée les tables + données de référence
npm start                   # API sur http://localhost:3000
```

## Tests

```bash
createdb meteoapp_test      # base dédiée aux tests
npm test                    # 63 tests (unitaires + intégration sur vraies bases)
```

Les tests d'historique ont besoin d'un serveur MongoDB (`TEST_MONGODB_URI`, par défaut
`mongodb://127.0.0.1:27017`). Variable optionnelle `TEST_DATABASE_URL` pour la base PostgreSQL de test.
Le TTL est désactivé en test par défaut ; avec un vrai MongoDB : `HISTORY_TTL_DAYS=90 npm test`.
