# Musical Quiz

Quiz musical en solo ou avec un hôte et des téléphones. Node.js 20 ou supérieur suffit pour le serveur ; aucune dépendance npm n’est nécessaire pour jouer.

## Lancer

```sh
npm start
# Un autre port :
PORT=3001 npm start
# Autoriser les téléphones du même réseau à rejoindre :
HOST=0.0.0.0 PORT=3000 npm start
```

Les adresses du réseau local sont affichées dans le terminal avec `HOST=0.0.0.0`. Sur téléphone, ouvrez cette adresse puis saisissez le code du salon à **6 caractères**. Le multijoueur utilise toujours Firebase et demande donc Internet, même sur le même Wi-Fi. Les anciens codes à quatre caractères ne sont plus utilisés.

Pour une soirée bruyante, choisissez **Validation hôte** : le premier buzz prend la main, la musique s’arrête, le joueur répond à voix haute et l’hôte clique Bonne/Mauvaise réponse. Aucun micro de téléphone n’est nécessaire. **Arcade** utilise les propositions à l’écran.

Le mode **Voix** examine jusqu’à cinq alternatives. La comparaison vocale est tolérante (phonétique, fautes de transcription, « euh », articles, un seul artiste d’un duo/featuring). Un résultat final correspondant est validé si la confiance est absente (cas d’iOS) ou d’au moins 0,3. Une confiance plus faible ou une réponse non reconnue demande une validation humaine, sans pénalité automatique. Les propositions Arcade restent comparées strictement. Le joueur touche « Répondre / réessayer » après avoir gagné le buzz pour conserver le geste utilisateur exigé par les mobiles. En solo, le micro part au buzz. Les alias sont dans `quiz-utils.js`; une chanson peut aussi déclarer `aliases: ['variante']`.

Les boutons avant partie testent le micro et produisent un bip. Vérifiez vous-même que le bip est audible. L’autorisation du micro ne garantit pas la disponibilité du service de reconnaissance du navigateur.

## HTTPS et téléphones

`http://192.168…` n’autorise généralement pas le micro du téléphone. Utilisez Validation hôte/Arcade, ou un certificat HTTPS couvrant le nom/adresse du serveur et approuvé sur chaque téléphone :

```sh
HOST=0.0.0.0 PORT=3443 TLS_CERT=/chemin/certificat.pem TLS_KEY=/chemin/cle.pem npm start
```

Le serveur prend en charge HTTPS mais ne crée ni n’installe de certificat. Les clés et certificats sont exclus de Git. Aucun QR code n’est généré ; utilisez l’adresse affichée au démarrage.

## Activer les salons Firebase protégés

Les fichiers locaux **ne modifient pas** les paramètres ni les règles du projet distant.

1. Dans le projet `quizzgame2026`, initialisez **Authentication**, puis activez le fournisseur **Anonyme**.
2. Dans **Realtime Database → Règles**, publiez le contenu de `database.rules.json`.
3. Publiez le site construit dans `dist/`, rechargez tous les appareils et recréez les salons.

Alternative de publication des règles, après connexion du propriétaire avec Firebase CLI :

```sh
firebase deploy --only database --project quizzgame2026
```

Ne conservez pas les anciennes règles ouvertes. Les règles livrées bloquent la lecture de la liste des salons. Un utilisateur authentifié qui connaît un code peut lire ce salon et choisir une équipe ; son équipe devient immuable pour ce salon et cette session. Seul l’hôte modifie les scores, chansons et statuts. Les joueurs ne peuvent écrire que leurs propres événements autorisés ; buzz et réponses vérifient la manche courante et la possession du buzz. Le premier buzz validé par le serveur gagne, sans garantie d’équité entre des réseaux de latences différentes.

Les salons expirent après huit heures : les règles refusent alors lectures et actions des joueurs, et l’interface quitte le salon. Le retour Accueil de l’hôte supprime son salon. Une fermeture brutale peut laisser un enregistrement expiré dans la base : l’expiration interdit l’accès, elle ne constitue pas une purge physique planifiée. Une tâche serveur de purge et App Check restent des options à configurer avant une ouverture au grand public. Un code partagé et une identité anonyme ne prouvent pas l’identité réelle d’un joueur.

Références : [authentification anonyme](https://firebase.google.com/docs/auth/web/anonymous-auth), [règles Realtime Database](https://firebase.google.com/docs/database/security), [transactions](https://firebase.google.com/docs/database/web/read-and-write#save_data_as_transactions).

## Audio et synchronisation

La case « Vérifier les extraits » prépare jusqu’à 15 titres avant la partie, avec deux vérifications simultanées et au maximum 20 candidats. Chaque URL retenue doit charger des données audio. Les adresses d’extraits et pochettes sont conservées sept jours dans le stockage local du navigateur. Le cache concerne les **adresses**, pas les fichiers audio : Internet reste nécessaire et un fournisseur peut rendre un extrait indisponible après la vérification. Les erreurs restent récupérables via le titre suivant. Décochez la case pour démarrer sans préparation.

Le chronomètre utilise `clock.startedAt` et `clock.duration`, avec le décalage de l’horloge Firebase. Une seule écriture est faite au démarrage ou à la reprise du chrono. L’audio distant tient aussi compte de la position de reprise et de la vitesse du mode Mystère.

## Vérifier et construire

```sh
npm test
npm run build
```

Les tests rapides couvrent les réponses, le chrono, la double attribution, la validation hôte, le serveur et les prédicats des règles. Les tests complets utilisent le véritable émulateur Firebase et un projet **demo** isolé. Installer les outils de test dans un dossier temporaire et disposer de Java 21 :

```sh
npm install --prefix /tmp/quiz-firebase-check firebase-tools @firebase/rules-unit-testing firebase
/tmp/quiz-firebase-check/node_modules/.bin/firebase emulators:start --only database --project demo-quiz-reliability
# Dans un autre terminal :
NODE_PATH=/tmp/quiz-firebase-check/node_modules node tests/firebase-emulator.cjs
```

Le build copie uniquement les fichiers publics dans `dist/`. La configuration Vercel utilise ce répertoire. Ne publiez plus la racine du dépôt, qui contient des outils anciens et des données de travail. Le serveur local utilise la même liste de fichiers publics et refuse les traversées de chemins, y compris les liens symboliques sortants.

`.gitignore` exclut les anciens payloads, outils de publication/correction, dépendances et fichiers système. Ces fichiers sont conservés sur disque. Les sources et images utiles restent visibles dans Git ; aucun commit ni push n’est effectué automatiquement.

## Vérification du 12 septembre 2026

- 12 tests automatisés rapides réussis.
- 30 contrôles réussis sur le véritable émulateur Realtime Database, incluant deux transactions de buzz simultanées, l’usurpation d’équipe, les scores interdits, les anciennes manches et l’expiration.
- Parcours navigateur solo Arcade : préparation audio, chronomètre, réponse, titre suivant et retour Accueil vérifiés.
- Création de salon contre la configuration actuelle : Firebase renvoie `auth/configuration-not-found`. L’activation Authentication/Anonyme et la publication des règles restent à effectuer dans le projet distant.
- La reconnaissance dans une pièce bruyante et le comportement iOS/Android sur plusieurs appareils physiques restent à éprouver en conditions réelles.
