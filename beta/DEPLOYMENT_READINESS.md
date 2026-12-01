# CryptoJuju — configuration candidate de la bêta privée

Ne pas déployer automatiquement. Ne pas relier à l'API, PostgreSQL, les agents ou les secrets OpenAI. Le code GitHub reste public; seule l'instance est authentifiée.

## Configuration Render (proposée, aucun service créé)
- Nouveau Web Service indépendant, branche dev/beta-audit-v1.26.0, auto-deploy OFF, un seul processus.
- Root directory: racine du dépôt. Build: npm ci --prefix beta --omit=dev. Start: node beta/gateway.mjs. Health check: /healthz (réponse minimale publique). Node 22.
- Env: CJ_BETA_EDGE_MODE=render, CJ_BETA_PUBLIC_HOST=nom exact du nouveau service .onrender.com (jamais cryptojuju-api.onrender.com), CJ_BETA_ACCOUNTS_JSON=objet des identifiants et SHA256 des jetons, à saisir comme secret. Ne pas commiter ou copier dans les logs. PORT géré par Render.
- Render termine TLS et redirige HTTP vers HTTPS (https://render.com/docs/web-services et https://render.com/docs/tls). Le mode edge exige le Host exact et X-Forwarded-Proto=https; cela n'est fiable que derrière l'edge de confiance. Avant accès testeurs vérifier la réécriture des en-têtes côté edge, empêcher les accès directs au port depuis des réseaux non fiables; isoler le service de services privés non fiables. /healthz est la seule exception non authentifiée.
- Choix coût à approuver : free pour recette ponctuelle (veille après inactivité, quotas), Starter pour disponibilité continue. Voir https://render.com/pricing et https://render.com/docs/free. Pas de nouvelle DB nécessaire. Aucun coût autorisé ici.

## Invitations
Générer les jetons localement via npm run invite --prefix beta; envoyer chaque jeton uniquement à son destinataire par canal privé. Configurer les hashes, pas les jetons. Révoquer un compte en retirant son entrée et en redémarrant le service; rotation en remplaçant le hash. Basic Auth peut garder les identifiants dans le navigateur; fermer la session du navigateur ne garantit pas la révocation, qui se fait côté serveur. Ne pas partager les comptes. Limites en mémoire, un seul processus. Pas de gestion de session distribuée.

## Recette avant ouverture
1. Vérifier HTTPS, redirection HTTP, Host exact, absence accès direct au port, refus sans identifiants sur HTML et assets. Vérifier /healthz seul public.
2. Créer un seul compte opérateur temporaire; vérifier refus routes recherche/DB, scope BTC/ETH/SOL et 5 UT, trois requêtes initiales, reconnexion. Aucun lien public diffusé.
3. Mesurer CPU/RAM, latence et 429 en charge progressive 1, 3, 5, puis 10 identités avec données réelles bornées; interrompre en cas de saturation. Validation sur téléphone réel et flux prolongé. Test de révocation après redéploiement.
4. Tester rollback, feedback et acceptation utilisateur. Inviter uniquement après validation. Aucun changement du service atelier. Revue indépendante et protection IP/edge restent requises; ne pas considérer les tests locaux comme audit d'intrusion complet.
