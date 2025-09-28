# ARCHIPEL v1.0

Application FULLWEB de gestion des archives physiques (architecture 3-tiers).

- Navigateur Web: IE, Chrome, Firefox, Safari
- Serveur applicatif: Node.js (Express + EJS)
- Base de données: MySQL

## Démarrage rapide

1) Créez un fichier `.env` (voir exemple ci-dessous).
2) Installez les dépendances: `npm install`
3) Lancez en développement: `npm run dev`
4) Ouvrez `http://localhost:3000`.

Le schéma `entites` est créé automatiquement si inexistant au démarrage.

## Variables d'environnement (.env)

```
PORT=3000
SESSION_SECRET=change-me
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=
DB_NAME=archipel
```

## Scripts
- `npm start` - production
- `npm run dev` - développement (nodemon)
- `npm run lint` - lint

## Authentification

- Un utilisateur administrateur est créé au premier démarrage si absent.
- Identifiants par défaut: `admin` / `admin123` (surchargez via `DEFAULT_ADMIN_PASSWORD`).
- Connexion: `/login`, Déconnexion: POST `/logout`.
- Rôles:
  - Administrateur: accès à `Entités`.
  - Archiviste: accès aux écrans `archiviste/*` (placeholders à compléter).
