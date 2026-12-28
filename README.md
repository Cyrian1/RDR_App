# Chat de réduction des risques

Site web (mobile et PC) où une personne qui consomme des drogues discute par écrit avec un ou une spécialiste de la réduction des risques (RDR).

> **Pas prêt pour le public.** Les textes, les consignes d'urgence, le cadre juridique et la sécurité doivent d'abord être relus par des professionnels. Voir « Avant l'ouverture ».

## Lancer en local

Il faut Node 22 et PostgreSQL.

```sh
npm install
createdb rdr && createdb rdr_keys
cp .env.example .env          # puis remplir MASTER_KEY : openssl rand -base64 32
npm run staff admin toi@exemple.fr "Ton Nom"   # affiche un mot de passe
npm run dev
```

- Usagers : http://localhost:3000
- Spécialistes et administrateur : http://localhost:3000/specialistes (une application d'authentification est nécessaire)

En dehors des heures d'ouverture, mettre `OPEN_HOURS=0-24` dans `.env`.

| Commande | Rôle |
|---|---|
| `npm test` | tests du serveur (bases `rdr_test` et `rdr_test_keys`) |
| `npm run build && npm run e2e` | parcours complet dans un navigateur, mobile et PC (bases `rdr_e2e` et `rdr_e2e_keys`) |
| `npm run staff reset <e-mail>` | mot de passe ou téléphone perdu d'un spécialiste |

## Fonctionnement

Une seule application TypeScript : Next.js pour les pages et l'API, un serveur Node (`server.ts`) pour les WebSockets et l'effacement automatique, PostgreSQL pour les données.

- `src/server/api.ts` : toutes les routes et leurs droits.
- `src/server/chats.ts` : vie d'un chat, de la file à l'effacement.
- `src/server/gateway.ts` : temps réel. Il ne transporte que des signaux, jamais de message.
- `src/server/maintenance.ts` : durées de conservation.
- `src/components` : écrans usager, spécialiste et administrateur.

### Protection des échanges

- **Une clé par chat**, dans une base séparée et protégée par `MASTER_KEY`. Effacer un chat détruit d'abord sa clé.
- **Ne sauvegardez pas la base des clés avec la base principale** : c'est ce qui rend une vieille sauvegarde illisible. En contrepartie, perdre la base des clés perd les historiques.
- **Sans compte** : le chat s'efface quand l'usager le demande, 15 minutes après la fin, ou une heure après le dernier message si la séance est coupée.
- **Avec compte** : rien n'est gardé sans un choix explicite. Un compte inactif 12 mois est supprimé.
- **Spécialistes** : approuvés par un administrateur, code à usage unique obligatoire, une séance à la fois, plus aucun accès après la clôture. L'administrateur ne lit un chat que si l'usager l'a joint à un signalement, et chaque lecture est tracée.
- **Signalements** : sans compte, avec un numéro de suivi. La copie du chat est détruite dès la réponse (90 jours au plus), le reste 30 jours après.
- **Journaux** : ni message, ni pseudo, ni adresse IP dans ceux de l'application. Ceux de l'hébergeur et de PostgreSQL sont à régler à part.
- Le chiffrement a lieu sur le serveur : ce n'est pas du bout en bout.

## Mise en ligne

`npm run build` puis `npm start`, avec les variables de `.env.example`. Les bases se mettent à jour au démarrage. `TRUSTED_PROXIES` doit correspondre à l'hébergeur, sinon les freins contre les abus visent la mauvaise adresse.

## Avant l'ouverture

- Relecture des textes d'urgence, suicide et mineurs par des professionnels.
- Avis juridique, DPO et analyse d'impact.
- Compléter les pages légales : `grep -rn "<Todo>" src/app`. Si une durée de conservation change dans le code, la changer aussi dans `src/app/confidentialite/page.tsx`.
- Hébergeur certifié pour les données de santé (HDS).
- Test de sécurité par un tiers.
- Retirer l'en-tête `X-Robots-Tag` de `next.config.ts` pour être référencé.
