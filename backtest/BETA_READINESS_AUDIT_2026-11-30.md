# Recette bêta privée — V1.26.0 — 30 novembre 2026

## Périmètre et décision
Source frontend figée : 00c0072b3aea3e34cb23c4e336b73779a9fe74fc. Branche d'audit séparée dev/beta-audit-v1.26.0. Aucun changement index.html, main, Render, DB, permissions ou missions historiques. Bêta NON APPROUVÉE. Périmètre proposé BTC/ETH/SOL Bitunix, 15m/30m/1h/4h/1d, cinq indicateurs spécialisés, accès privé; décision finale utilisateur.

## Preuves réutilisées
- DATA_INTEGRITY_ACCEPTANCE_2026-11-18.md : 4320 chandelles fermées, 9 configurations BTC/ETH/SOL 15m/1h/4h, 62 anomalies brutes normalisées avec provenance, zéro écart prix ou donnée invalide après correction dans périmètre. Run 44314239552 succès rapporté.
- Second rollover run 44314658533 : statut GitHub success confirmé en lecture seule; head 9b9eff6ecf01c6be305768c9d041e8cfca59f8cf. Preuves historiques, pas état actuel.
- Aucun test TradingView, aucune comparaison de rentabilité.

## Constats statiques sur index.html exact
| ID | Priorité | Constat | Condition de fermeture |
|---|---|---|---|
| B01 | Haute | CJ Cipher absent du HTML et du menu (0 occurrence cipher); quatre autres indicateurs présents. | Réutiliser code Cipher existant, vérifier parité causale et affichage avant ajout. |
| B02 | Haute | cjPrepareBitunixHistoricalEnvelope limite audited à 15m/1h/4h; 30m et 1d retournent NOT_AUDITED. | Étendre avec tests de données réelles/provenance et rejet des défauts. |
| B03 | Haute | fetchMarket24 propose proxy.cors.sh absent de CJ_ALLOWED_HTTPS_ORIGINS; erreur absorbée, recours à d'autres marchés. | Utiliser voie Bitunix officielle/proxy contrôlé existant, afficher provenance, tester dégradation. Ne pas élargir aveuglément l'allowlist. |
| B04 | Haute | worker scannerSignal et cjRecoverSignalOutcomes appellent normalizeHistoryBuckets directement sans garde OHLC partagée (lignes 1872 et 1810). | Prouver rejet des données non validées, même provenance chart/scanner, gérer fallback explicitement. |
| B05 | Moyenne | 4 cartes créées avec load même en affichage 1, setL ne suspend pas le live des cartes masquées. | Mesurer charge, éviter connexions inutiles sans casser état. |
| B06 | Faible | title et bandeau affichent V1.25.2 sur dev/v1.26.0. | Identifier build bêta exact. |
| B07 | À vérifier | Accès privé, configuration sécurité/API, limites débit, charge multi-utilisateurs et procédure rollback non validés dans cet audit. | Recette sécurité et déploiement distinct; aucune publication avant accord. |

## Tests navigateur
Script beta-readiness-browser-audit.mjs (efcd1f7dfe39490c950b0758710da8f4a2164cb7), workflow 15737ed1e598f90bc7393d6ff1ab76e067f, [run 46556233459](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/46556233459). Chromium desktop/mobile simulé, HTML inchangé, REST et WebSocket isolés/fixtures, aucun appel à API production. Statut au lancement non terminé; vérifier résultat et rapport JSON avant de conclure. Ne teste pas réseau réel, geste physique, rentabilité, charge ni accès privé. 

## Ordre de recette proposé
1. Résultat du smoke UI et triage des échecs (distinguer défaut test / défaut produit).
2. Garde OHLC 30m/Daily puis scanner et récupération de résultats; tests ciblés, éviter de répéter les 9 configurations déjà validées hors régression nécessaire.
3. Intégration CJ Cipher depuis module existant, parité cinq indicateurs, pas de promotion automatique des variantes expérimentales.
4. Reconnexion, changement de marché/UT, zoom réel Android, persistance, charge et sécurité.
5. Version bêta privée distincte avec identifiant build, liste marchés supportés, avertissements, feedback, rollback et accord utilisateur.

## Résultat initial — 30 novembre 20:48 EST
Run 46556233459 job 142331894171 : 20/20 contrôles fonctionnels PASS (10 desktop, 10 mobile simulé), 500 chandelles par panneau, 1/2/4 panneaux, recherche watchlist, ouverture scanner, plein écran, activation des quatre indicateurs, sélection 30m/Daily. Les deux UT retournent NOT_AUDITED : sélection fonctionnelle, pas validation données. 44 requêtes interceptées, fixtures uniquement. SHA256 HTML 27d6d4cd77f62e5b58091f102c88266b87152e3250673811b52c097df16dd0ca. Statut global FAIL_OR_INCOMPLETE : exceptions RangeError Invalid language tag: en-US@posix. B08 à examiner, ne pas conclure défaut produit ni succès global. Correction du contexte de test (locale fr-CA et timezone America/Toronto, stack erreurs) commit 546cebea33b613106bde47e561aac5759a65073f, [run 46556349930](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/46556349930), résultat à vérifier. Aucun changement applicatif. Prochain dossier prioritaire B02/B04 données et scanner, puis B03/B01.
