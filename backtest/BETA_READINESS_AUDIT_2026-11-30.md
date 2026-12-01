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


## Suite — garde OHLC commune et scanner, 30 novembre 2026
- Retest du HTML initial, run 46556349930 job 142332293824 SUCCESS, 20/20, zéro exception avec locale fr-CA/Toronto. L'erreur en-US@posix ne se reproduit pas dans ce contexte; compatibilité autres locales non démontrée.
- B02/B04 : commit 56cab9e46985e930174c58125f69b4244817650a, extension 30m/1d de la garde existante, extraction commune cjPrepareHistoryForUse (ancre réelle et provenance inchangées), cjValidatedScannerHistory refuse fallback/non audité/bloqué et moins de 60 bougies fermées, appliquée au scanner et à la récupération des outcomes. Signaux scanner calculés sur bougies fermées seulement, ticker Bitunix uniquement, annulation des travaux obsolètes au changement UT. Historique local vérifié sous nouvelles clés, anciennes clés conservées sans import ni mélange.
- B03 : commit 3a3fafd52bb0c9649924f10b13c1e5b2f35cd821, ticker via proxy CryptoJuju existant, aucune ouverture de l'allowlist, source visible en mode 24h, signaux Bitunix uniquement, autres sources historiques non validées pour bêta affichées comme telles. API inchangée.
- Tests ciblés dcca533028072215026056fd96428f349231ef47, browser 8d6b97d578494f7a386fb69eabb0c5d71f75c260, CI exact 66f26a2a6ad43ffe1a3a9b618ac15f61787d92d9 [run 46560602968](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/46560602968), job 142346787764 SUCCESS, 47 tests unitaires/régression PASS, 0 fail/skip; Chromium 20/20 PASS, 0 pageErrors, 58 requêtes isolées; HTML SHA256 cb0cc7d3def2f78aab29f5806f2168474cfd9725736b0e4db376b6ab255c5a31. 500 chandelles sur 30m/1d CLEAN_RAW, scanner BTC/ETH inclus et SOL ticker fallback exclu sur desktop/mobile simulés. Fixtures uniquement, aucune preuve de flux réel ou de gestes Android.
- Statut B02/B03/B04 : correctifs validés en environnement isolé, NON clôturés en recette réelle. B01 Cipher, B05 charge des cartes, B06 identification version, B07 sécurité/charge/accès privé, B08 autres locales, ainsi que reconnexion et tests réels restent ouverts. Prochaine étape proposée : étendre l'audit réel existant uniquement à BTC/ETH/SOL 30m/Daily, puis vérifier scanner Bitunix réel sans charge excessive; intégrer Cipher depuis code existant. Pas de publication bêta ni changement main, dev/v1.26.0, Render ou DB.
