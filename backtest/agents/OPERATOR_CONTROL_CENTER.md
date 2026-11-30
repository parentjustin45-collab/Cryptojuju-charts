# Tableau de bord opérateur privé — CryptoJuju

Le centre de contrôle synthétique historique reste inchangé. Cette extension lit les observations existantes du contremaître et de l'audit, sans recalcul de recherche, accès SQL, nouveau service, API publique, changement de permissions ou budget IA.

## Export hors ligne
Avec Node 22+, utiliser operator-control-center.mjs avec un fichier JSON privé qui contient foreman, foremanObservedAt, audit (facultatif), auditObservedAt. Le SHA du corps du rapport foreman est vérifié, les compteurs de l'audit réconciliés. L'origine du fichier importé reste une déclaration de l'opérateur, pas une signature. Ne pas committer les rapports ou le HTML produit.

## Actualisation locale facultative
La commande operator-control-refresh.mjs utilise uniquement GET https://api.render.com/v1/logs, deux requêtes ciblées par cycle sur un service donné, limite 30 lignes par requête, fenêtre d'une heure, timeout 10 secondes et réponse limitée à 512 Kio. Redirections refusées. Le jeton n'est pas envoyé au navigateur, ni écrit sur disque, ni journalisé.

Configurer localement les variables CJ_RENDER_LOG_TOKEN, CJ_RENDER_WORKSPACE_ID et CJ_RENDER_SERVICE_ID. Utiliser, si disponible, un jeton Render à portée minimale de lecture des logs, créé et conservé par l'opérateur; ne jamais le transmettre dans un chat ou le déposer dans Git. Aucun jeton n'est fourni ni créé par ce changement. Ne pas élargir des permissions existantes pour ce tableau.

Depuis la racine du dépôt, dans une session Node locale :
```sh
node backtest/agents/operator-control-refresh.mjs /chemin/prive/atelier.html
node backtest/agents/operator-control-refresh.mjs --watch /chemin/prive/atelier.html
```
La seconde commande est un processus local au premier plan, avec pause de cinq minutes après chaque cycle; Ctrl+C l'arrête. Le répertoire doit être privé et hors de tout dépôt ou hébergement public; sous Unix les permissions de groupe/autres sont refusées, sous Windows l'opérateur doit contrôler les ACL. Le fichier est remplacé atomiquement après vérification. Ouvrir le fichier dans le navigateur et rafraîchir la page pour voir la dernière version. Sur erreur, le fichier précédent est conservé et la console indique l'échec; les dates de l'observation et de génération demeurent visibles. Ce n'est pas un flux temps réel: plus de 20 minutes au moment de la génération donne une observation ancienne. La commande ne déploie ni n'active rien sur Render et ne modifie pas l'ordonnancement des agents.

## Limites
Le tableau affiche des files et observations agrégées, pas une preuve que chaque agent tourne à cet instant ni une mesure de gains. Le budget affiché représente les réservations. L'audit est celui du périmètre figé et exclut les nouvelles expansions. Pas de données de signaux, de résultats holdout ou de secrets. Tests de transport avec réponses simulées; authentification réelle du script depuis un ordinateur autorisé reste à effectuer.

Documentation de l'API Render : https://api-docs.render.com/reference/list-logs
