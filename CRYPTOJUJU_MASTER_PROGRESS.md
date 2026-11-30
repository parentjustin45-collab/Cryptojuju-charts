# CryptoJuju — registre central d'avancement

Dernière vérification : 2026-11-30, 10:12 EST (15:12 UTC). Responsable de la mise à jour : toute intervention de développement.
Ce registre est un **index vivant des preuves**, pas un remplacement des rapports historiques immuables ni un statut temps réel. Lire les fichiers référencés et vérifier les journaux actuels avant toute affirmation de fonctionnement. Inventaire initial contrôlé sur l'arbre GitHub `64324cf54683b8d7a51de1def3ade3d697ed4833` (669 entrées, non tronqué) : plusieurs rapports et feuilles de route spécialisés existaient déjà, aucun registre central à ce nom. Les anciens README et plans datés décrivent leur époque, pas nécessairement le déploiement actuel.

## Règles obligatoires avant développement — anti-doublons

1. Lire ce registre, les README pertinents, le dernier état Git de la branche et les rapports liés; chercher les fonctionnalités équivalentes, y compris sous d'autres noms (streaming, replay, diagnostics, validation, mémoire).
2. Distinguer EXISTANT, TESTÉ CI, DÉPLOYÉ, VALIDÉ RÉEL, PARTIEL/BLOQUÉ. Un test écrit n'est pas un test réussi; un test synthétique n'est pas un backtest réel; un code sur GitHub n'est pas nécessairement sur Render.
3. Avant d'écrire, identifier précisément le composant réutilisable, sa version, sa couverture, sa preuve et l'écart restant. Réutiliser/adapter en priorité. Ne pas refaire les audits ou tests déjà validés sauf régression, changement de contrat, nouvelles données, preuve manquante ou demande explicite.
4. Garder les preuves négatives, les rapports historiques, les identités SHA256 et la séparation des sources. Aucun comblement synthétique des données réelles, aucune simulation présentée comme gain réel. Aucune comparaison directe TradingView.
5. Travailler sur les branches dev. Préserver main, API/proxy, collecte, ordonnanceur, plafond de ressources et budget; pas de changement de forfait, de promotion d'indicateur ou d'ordre financier automatique. Autorisation distincte avant élargissement des permissions/dépenses.
6. En fin d'étape, mettre à jour ce registre : fichiers et versions, commit, CI et résultats, preuve réelle horodatée, limites, prochaine action unique. En cas de divergence, la preuve primaire actuelle prévaut; signaler l'incertitude. Ne pas publier secrets, URL DB privées ni clés.

## Dépôts et exploitation

- Charts : `parentjustin45-collab/Cryptojuju-charts`, recherche `dev/ai-agents-phase1`; frontend de développement distinct de la recherche. Ne pas fusionner dans main sans accord.
- API : [cryptojuju-api / dev/render-ai-agents](https://github.com/parentjustin45-collab/cryptojuju-api/tree/dev/render-ai-agents). Le script `scripts/prepare-research.sh` épingle le commit Charts, indépendamment de la tête dev. Pin lu : `3823159113a1e923987f75c734f6b2eb0a57c7f1`.
- [Render API](https://dashboard.render.com/web/srv-da6ajk2jobas73bgodog) : déploiement `dep-dc6l2f9aekrs73e09nqg` LIVE (10:35:22 UTC), commit API `67695bed8e6b5886cd3fd6270e5481ac7281bddb`. Le code segmenté ajouté ensuite n'est pas activé.
- Budget conservé : 4 réservations d'appels IA/jour UTC, plafond mensuel 5 USD; ne pas confondre réservations et dépense réelle. Agents déterministes et appels LLM bornés, pas une autonomie illimitée.

## Inventaire des capacités — réutiliser avant de développer

Les chemins de modules ci-dessous sont relatifs à `backtest/agents/render/` sauf indication contraire.

| Capacité | Composants existants | Preuve / état / limites |
|---|---|---|
| Données Bitunix historiques | historical-library.mjs, historical-backfill-worker.mjs, historical-period.mjs, older-history-worker.mjs, level6-expansion-worker.mjs | Bibliothèque originale 617151 barres/25 couples auditée le 27 nov. Lecteur tableau 160–80000 barres, distinct du streaming. |
| Binance archives officielles | binance-library.mjs, binance-composite-integration.mjs, binance-gap-merge.mjs, binance-repair-schedule.mjs | 1775 archives/1280806 barres auditées; composites officiels, pas de données inventées. |
| Anomalies historiques | historical-anomaly-registry.mjs, older-pepe-partial.mjs, older-pepe-integrate.mjs | Quatre barres PEPE sous réserve, 2 fenêtres partiellement intégrées; ne pas franchir les holds. |
| Audit global | historical-integrity-audit.mjs | ACTIF, progression ci-dessous; Bitunix ordinaire : empreintes des lignes et provenance des reçus, pas encore relecture intégrale de chaque archive brute. |
| Backtest original continu | historical-multiyear-replay.mjs, historical-replay-worker.mjs | 125 analyses/360092 signaux archivés, 5 indicateurs/6 canaux. Ne pas refaire le socle. |
| **Streaming original** | streaming-originals.mjs, streaming-period.mjs, streaming-audit.mjs | **VALIDÉ CI ET RÉEL le 27 nov.** 175296 barres synthétiques, 2 paginations, CI 46037169695 (3/3); 617151 barres réelles, 360092 signaux et 150 comparaisons exactes. Plafond lecteur 2000000 = garde théorique, pas capacité testée. État conservé entre pages, pas entre redémarrages. |
| **Streaming candidats et simulations** | streaming-frozen.mjs, streaming-frozen-audit.mjs, prospective-validation.mjs | **VALIDÉ CI ET RÉEL.** CI 46040607773 (7/7), 175296 barres synthétiques; 13 variantes, 39 simulations par paire. Réel : 431998 barres training, 619484 événements, 325 comparaisons, 975 simulations, 75 contrôles warnings. Aucun résultat holdout exporté. |
| Pivots et classification | historical-pivot-diagnostics.mjs, state-pivot-observer.mjs | **VALIDÉ RÉEL** 27 nov. 360092 signaux, tôt/précis/tard/redondant/hors pivot/manqué. ATR14, proéminence 2 ATR sur ±12, extrême ±3, association ±3. Hors pivot ≠ faux signal. |
| États internes au signal | historical-state-diagnostics.mjs, state-vector-trace.mjs, state-frank-trace.mjs | **VALIDÉ RÉEL** 27 nov. Training 70%, offsets -2,-1,0; RSI/Stoch/EMA/volume/WT/etc. Labels rétrospectifs distincts des entrées causales. |
| Recherche ciblée et adaptative | historical-single-change-experiments.mjs, historical-targeted-experiments.mjs, historical-targeted-v3-experiments.mjs, autonomous-experiment-worker.mjs, adaptive-research.mjs | Déjà développée; propositions bornées, preuves et contre-preuves; adaptation V1 validée réelle 27 nov. |
| Mémoire et archivage | archive.mjs, knowledge.mjs, historical-replay-worker.mjs, llm-research.mjs | PostgreSQL persistant, SHA/gzip, clés uniques; cj_agent_runs, cj_archive_objects, cj_archive_manifest, cj_multiyear_replay_reports. Préserver anciens rapports. |
| LLM niveaux 4–5 | llm-research.mjs, level5-rule-contract.mjs, level5-structured-execution.mjs, level5-refinement.mjs | Bornes d'appels, grammaire structurée, expériences training uniquement. Ne pas présenter la proposition comme amélioration validée. |
| Niveau 6.1–6.5 | level6-expansion-plan.mjs, level6-cross-exchange.mjs, level6-advanced-features.mjs, level6-confluence.mjs, level6-validation-worker.mjs | Composants existants; expansion en cours; comparatif Daily et pilotes, confluences, validation limitée. Réévaluer portée exacte avant extension. |
| Contremaître 6.6 | level6-foreman.mjs, level6-foreman-ai.mjs, level6-foreman-dispatch*.mjs, level6-foreman-sequence.mjs, level6-foreman-renewal.mjs, level6-foreman-recurring.mjs, adaptive-dispatch-eligibility.mjs | Mémoire récurrente réelle vérifiée 30 nov. 10:35 UTC, SHA face282de49e853155755a287a690a1971ba5ecd6490b1e0c8bbc9d6c64c8fec, 1 mission réussie (480 barres), 1 expirée sans exécution. Nouveau cycle quotidien réel encore à démontrer; prochaine fenêtre 19:09 EST. Maximum 3 missions, 1 appel contremaître/jour; recherche déléguée 1H/4H/1D uniquement. |
| **Nouvelle couche segmentée** | historical-segmented-input.mjs, historical-segmented-replay.mjs, historical-segmented-pivots.mjs, historical-segmented-archive.mjs | DEV/CI 13/13, [run 46438286383](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/46438286383). Lecteur lie audit à segments continus, vérifie les SHA et exclut holds. Replay actuel par tableaux plafonné à 20000 (limite introduite le 30 nov, NE PAS reconstruire le streaming). Archivage testé codec, pas insertion PostgreSQL réelle. |

## Index des preuves existantes (rapports originaux à préserver)

- [Audit original 2 ans](backtest/HISTORICAL_LIBRARY_FINAL_AUDIT_2026-11-27.md)
- [Streaming original, dont test 175296](backtest/STREAMING_REPLAY_PARITY_2026-11-27.md)
- [Streaming des candidats et simulations](backtest/STREAMING_FROZEN_CANDIDATES_PARITY_2026-11-27.md)
- [Classification pivot](backtest/HISTORICAL_PIVOT_DIAGNOSTICS_V1_2026-11-27.md)
- [Diagnostics des états internes](backtest/HISTORICAL_STATE_DIAGNOSTICS_V1_2026-11-27.md)
- [Expériences individuelles V1](backtest/HISTORICAL_SINGLE_CHANGE_EXPERIMENTS_V1_2026-11-27.md), [V2](backtest/HISTORICAL_TARGETED_EXPERIMENTS_V2_2026-11-27.md), [V3](backtest/HISTORICAL_TARGETED_EXPERIMENTS_V3_2026-11-27.md)
- [Activation adaptative](backtest/ADAPTIVE_RESEARCH_V1_ACTIVATION_2026-11-27.md)
- [Validation prospective](backtest/PROSPECTIVE_VALIDATION_PROTOCOL_V1_2026-11-27.md)
- [Archives des agents](backtest/agents/render/ARCHIVE_PERSISTENCE.md)
- [Feuille de route initiale niveau 6 (historique)](backtest/LEVEL6_EXPANSION_ROADMAP.md)
- [Six rôles initiaux (historique)](backtest/agents/SIX_AGENTS_STATUS.md)
- [Binance activation](backtest/BINANCE_LIBRARY_ACTIVATION_2026-11-27.md), [comparaison Bitunix/Binance](backtest/BINANCE_BITUNIX_COMPARISON_2026-11-27.md)

## État observé — pas une promesse de disponibilité

Render 2026-11-30 14:32:36 UTC, CJ_HISTORICAL_INTEGRITY_AUDIT : 1946/2262 unités vérifiées, 316 restantes, 0 REVIEW_REQUIRED, 1768967 chandelles réauditées. Binance 1280806/1280806; Bitunix core 488161/617151; plus ancien 0/123517 au moment de ce rapport. Plan SHA c2119ad6500c28817d5d59635c95628f524eeb86b8c73bf9f32f82ba223595dd. Les cinq nouveaux tokens sont hors de cet audit figé. Dernier rapport d'observation du contremaître relu précédemment à 14:08 UTC : extension 227870/638750, individuel 146/150, adaptatif 143 complétés/146 (1 pending, autres non complétés), CPU 1.31%, RAM 29.42%, stockage 11.39%, 4/4 réservations, 0.70/5 USD réservés. Valeurs à rafraîchir avant utilisation. Aucun événement général fatal/cycle relevé sur la dernière fenêtre contrôlée 14:22–14:32 UTC.

## Prochain travail autorisé à préparer — intégration, pas réécriture

1. Raccordement initial DEV/CI réalisé (voir mise à jour ci-dessous). Raccorder les métriques/diagnostics à la couche segmentée utilisant **streaming-originals** existant, avec état conservé entre pages et réinitialisé uniquement à un vrai gap enregistré. Réutiliser les moteurs d'évaluation et diagnostics existants; vérifier les écarts spécifiques à la segmentation (warmup, limites de pivots et horizons). Ne pas augmenter simplement MAX_BARS, ni reconstruire les algorithmes.
2. Déterminer une stratégie mémoire bornée pour les labels/rapports (pages/objets compressés et preuves de couverture); préserver les identités source, moteur/paramètres et les règles de dédoublonnage. Checkpoint de redémarrage ou reprise idempotente d'un segment entier : à concevoir, non validé.
3. Garder les expérimentations segmentées désactivées jusqu'à l'audit global terminé et validation de l'intégration. Séparer les données d'entraînement des historiques réservés à l'évaluation; ne pas envoyer de résultats holdout aux agents de tuning. Vérifier les pas de prix propres aux sources avant étude de performance.
4. Valider le prochain cycle réel du contremaître; ne pas augmenter budget ni modifier cadence sans décision explicite.
5. Valider un premier rapport segmenté réel et sa relecture PostgreSQL avant toute planification autonome. Le lecteur/archivage de ce matin a été testé sur fixtures uniquement. Les 175296 barres streaming ont déjà été testées en CI : seuls les tests nouveaux de raccordement et de non-régression nécessaires sont à effectuer.

Ce registre n'active aucune tâche, ne déclenche aucune écriture de données de marché, et ne remplace pas la vérification du code ou des logs.


## Mise à jour 30 novembre 2026 — 09:50 EST : raccordement streaming segmenté

- DEV : `backtest/agents/render/historical-segmented-stream.mjs` (commit `a6b9cb5dc033784fb6ca76959c4e8b66b5dcb108`), tests `historical-segmented-stream.test.mjs` (commit `324eda5ab4f568af6ef0414faebd6d61ba3238fc`).
- Réutilise `streaming-period.mjs` et `streaming-originals.mjs` inchangés. Un moteur neuf par vrai segment, pas par page. L'identité du rapport est indépendante de la pagination; nombre de pages en métadonnée. Relecture de la séquence SHA du manifeste audité, vérification des gaps et holds avant/après, garde mémoire 240 Mio, refus si audit incomplet ou activation absente.
- CI isolée [46443431263](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/46443431263), job 141934312279, **3/3 PASS** à 14:50:37 UTC. Nouvelle intégration testée sur 20501 barres synthétiques dans un segment, pages 1000/2173, second segment indépendant après gap, Binance/Bitunix et refus de source modifiée/gap/hold/mémoire. Pas de répétition des tests historiques de 175296 barres déjà validés.
- Ce raccordement n'est PAS un nouveau moteur de performance ni un backtest réel complet. Il produit les comptes et SHA des signaux originaux uniquement; la limite 20000 du replay par tableaux demeure pour cette ancienne voie. La nouvelle voie ne la reprend pas. Le plafond 2000000 reste théorique; test d'intégration réel cinq ans, métriques/pivots streaming bornés, archivage réel et reprise persistante restent à valider. Aucun changement des moteurs existants, de Render, de main ou du budget.
- Audit réel dernier rapport 14:42:39 UTC : 1955/2262, 307 restantes, 0 review, 1791207 barres réauditées (Binance 1280806 + Bitunix core 510401; plus ancien 0/123517). Scope inchangé.
- Prochaine action : examiner les évaluateurs `streaming-frozen.mjs`, `state-pivot-observer.mjs`, `historical-state-diagnostics.mjs` et mécanismes d'archives existants; raccorder les métriques et diagnostics nécessaires en mémoire bornée à cette voie, avec séparation des périodes d'évaluation, sans recalculer inutilement les historiques déjà étudiés. Ensuite valider l'archivage et la reprise idempotente. Activation réelle uniquement après audit et approbation.


## Mise à jour 30 novembre 2026 — 10:00 EST : raccordement des simulations gelées et diagnostics

- Inventaire préalable : `streaming-frozen.mjs` (13 canaux/variantes, 39 simulations, déjà validés le 27 nov.), `prospective-validation.mjs` (coûts et warmup 480), `historical-segmented-pivots.mjs` (classificateur existant) et `historical-segmented-stream.mjs`. Aucun nouvel algorithme d'indicateur ou simulateur.
- DEV : `streaming-period.mjs` commit `5abf5b091ef67d12172207e13b9f8b17ee148c34`, ajout d'une fabrique interne facultative, défaut original inchangé. `historical-segmented-stream.mjs` commit `ab9fe20fb96dca0b6c499b145325119a6fea92f7`, mode frozen utilisant le moteur existant dans une seule lecture vérifiée, warmup 480, 13 flux et 39 simulations indépendantes par segment, coûts gelés zéro/base/stress. Vérification SHA de la séquence, holds avant/après, garde RSS, refus des valeurs non finies. Aucun agrégat de capital entre segments. Résultats rétrospectifs descriptifs uniquement, pas de tuning/export training/promotion.
- Diagnostics : réutilise le classificateur segmenté sur les événements originaux produits par le streaming, sans recalcul des indicateurs. Compteurs de pivots et réconciliation des signaux, warmup 480. Tampon conservateur 5000 barres pour ce diagnostic uniquement; segments plus longs explicitement DEFERRED_LARGE_SEGMENT (simulations toujours exécutables). Pas de faux découpage. Diagnostics internes des états et labels longs non encore raccordés.
- Tests `historical-segmented-frozen.test.mjs` commit `06135148320461d2d7862ed22a054d199339d880`. CI [46445237975](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/46445237975), job 141940787254, 6/6 PASS à 15:00:24 UTC (3 nouveaux tests + 3 régressions du raccordement modifié). Comparaison exacte à l'évaluateur et aux compteurs existants, invariance des pages, capital indépendant après gap, 5001 barres sans diagnostic long, garde SHA/hold/warmup/flags. Tests synthétiques, pas de résultat de marché. Ne pas répéter les tests 175296 déjà validés.
- Activation : aucun déploiement, aucun changement Render/main/budget. Mode frozen exige CJ_HISTORICAL_SEGMENT_STREAM_ENABLED + CJ_HISTORICAL_SEGMENT_FROZEN_ENABLED + CJ_HISTORICAL_SEGMENTED_INPUT_ENABLED et audit global complet; aucune activation demandée. Archivage réel et reprise idempotente non validés. Le pas de prix historique propre à chaque exchange reste à établir avant interprétation de performance.
- Audit réel 14:52:36 UTC : 1958/2262, 304 restantes, 0 review, 1800207 chandelles (Binance 1280806 + Bitunix core 519401, plus ancien 0/123517 à ce rapport).
- Prochaine action : réutiliser la mémoire PostgreSQL existante et le codec d'archive pour ces rapports streaming compacts, avec identité source/paramètres/version, contrôle avant écriture et dédoublonnage/reprise. Pour les diagnostics longs, étudier la préservation exacte du matching global un-à-un et l'accès borné aux labels/états avant toute implémentation; ne pas remplacer l'algorithme par un matching local approximatif. Les nouveaux résultats ne doivent jamais entrer dans le tuning si réservés à l'évaluation.


## Mise à jour 30 novembre 2026 — 10:12 EST : archive streaming et reprise idempotente

- Inventaire préalable : `historical-segmented-archive.mjs` (codec gzip/SHA et table segmentée existants), `archive.mjs` (archives horaires), `historical-replay-worker.mjs` (rapports historiques originaux), `historical-segmented-stream.mjs`. Réutilisation de la table cj_segmented_historical_reports et du codec existants, sans nouvelle table concurrente.
- DEV : `historical-segmented-archive.mjs` commit `18949d7bcea11a1afe3416ce299a866781a4e78c` extrait les primitives communes sans changer l'identité legacy. `historical-segmented-stream-archive.mjs` commit `184625c7ce36ed96d30ec2f130ee81cc9354b539` : identité indépendante de la pagination, lie manifeste/plan SHA, exchange, marché, TF, segment, paramètres, versions et contrat des simulations. Vérifie le cache avant replay; verrou transactionnel PostgreSQL par identité, rollback si échec, relecture gzip/SHA et validation de la portée avant commit. Rapport compact plafonné 1 Mio, garde stockage/RSS, réexamen des holds. Le point d'entrée public reconstruit et vérifie le manifeste audité avant accès au cache; ne confondre cette relecture avec un nouveau calcul des indicateurs.
- Tests `historical-segmented-stream-archive.test.mjs` commit `a68e8b5dd74186aca68ba9100a83b6ff2070448b`. CI [46447489808](https://github.com/parentjustin45-collab/Cryptojuju-charts/actions/runs/46447489808), job 141948691267, **7/7 PASS**, 0 skipped, 15:12:14 UTC. Trois nouveaux tests et quatre régressions du codec/diagnostic existant. PostgreSQL 18 isolé de CI : contention du verrou, insertion réelle d'un rapport synthétique, fermeture/réouverture du pool, récupération avec zéro lecture des chandelles par l'évaluateur, une seule ligne, refus archive corrompue. Pas de données de marché réelles, pas de validation sur PostgreSQL Render.
- Reprise idempotente au niveau du segment complet validée en CI; pas de checkpoint intra-segment. Une interruption avant commit nécessite le recalcul du seul segment non archivé. Pas de scheduler autonome ni de nouvelle expérimentation réelle. Les flags de stream, input, archive (et frozen pour ce mode) restent requis, audit complet avant lancement, aucun changement Render/main/budget.
- Dernier audit réel disponible à 15:02:40 UTC : 1961/2262, 301 restantes, 0 review, 1809207 chandelles (1280806 Binance + 528401 Bitunix core), plus ancien toujours 0/123517 à cet instant. Scope inchangé.
- Prochaine étape : examiner les files de missions persistantes, leases et dédoublonnage existants pour le raccordement des agents au runner; préparer un plan de missions borné, inactif par défaut, sans recalcul des résultats archivés. Les diagnostics détaillés sur >5000 barres, état interne par signal, pas de prix historique par source et validation réelle après audit restent des chantiers distincts; ne pas les déclarer terminés. Pas de tuning sur les périodes réservées à l'évaluation.
