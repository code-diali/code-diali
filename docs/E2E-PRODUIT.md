# E2E-PRODUIT — Validation réelle de bout en bout des applications hébergées

> **Statut : JALON OBLIGATOIRE — NON EXÉCUTÉ.**
> Ce jalon est une **condition préalable à toute autorisation de lancement en production**.
> Déclaration propriétaire : **GO R8.1 du 14/11/2026** (inscription documentaire uniquement —
> aucune exécution technique à ce stade). Voir `DECISIONS.md` → **ADR-042** (APPROVED).
> Aucun **GO Production** n'est déduit de ce document : la production reste interdite tant que le
> jalon n'est pas déclaré **PASS** et qu'un **GO Production distinct** n'a pas été donné.

## 1. Objet et portée

Ce jalon vérifie que la plateforme CODE DIALI livre **réellement**, de bout en bout, une
application client hébergée : du compte client jusqu'à l'accès externe en HTTPS, en passant par la
commande payée, le provisioning, Coolify, le build, le démarrage, le DNS et le certificat.

Il est **distinct** et **complémentaire** de :

- l'e2e automatisé (simulation, base isolée, connecteurs simulés) — qui ne prouve ni le build ni le DNS ;
- la validation d'intégration Coolify déjà acquise en préproduction (`docs/CHECKLIST-PRODUCTION.md` §A3) — qui ne couvre pas le parcours client complet ;
- toute affirmation de « production ready » : le jalon ne remplace pas les autres conditions de sortie (paiement réel, exploitation, conformité, etc.).

**Périmètre minimal figé** : 4 familles d'applications (A→D, §2), 13 étapes de parcours client (§3),
preuves vérifiables (§4), scénarios d'échec (§5), environnement et sécurité (§6), conditions de sortie (§7).

## 2. Les quatre familles d'applications à tester réellement

| # | Famille | Contenu attendu de l'application de test | Nature du build / de l'exécution | Preuve fonctionnelle propre à la famille |
|---|---|---|---|---|
| **A** | **Application statique** | Site statique (HTML/CSS/JS), éventuellement généré (build front) et servi tel quel | Build front puis publication statique ; aucun runtime applicatif ni base de données | Contenu servi identique au build (fichiers attendus présents), assets chargés, parcours de navigation sans erreur bloquante, requêtes HTTP 200 sur les pages et assets clés |
| **B** | **Application avec base de données** | Application persistante (écriture + lecture + persistance après redémarrage) sur base dédiée de test | Build applicatif + démarrage avec accès à une base isolée (variable d'environnement dédiée) | Connexion réelle à la base, écriture lisible après relecture, **persistance vérifiée après redémarrage** de l'application et de la base de test, données de test présentes dans le parcours applicatif attendu |
| **C** | **Application construite depuis un Dockerfile** | Application dont l'image est construite à partir d'un `Dockerfile` client (exposition de port, commande de démarrage) | Build d'image via le chemin Dockerfile (Coolify) | Image construite par le pipeline réel (logs de build image), **port exposé correct**, conteneur démarré, commande de démarrage exécutée, application joignable sur le port attendu |
| **D** | **Application PHP/Composer** | Application PHP avec dépendances `composer.json` | Build avec installation des dépendances Composer puis démarrage via le serveur PHP de l'image | Dépendances installées sans erreur (log Composer), page PHP rendue côté serveur (contenu dynamique présent dans la réponse HTTP), comportement conforme au code livré |

**Règle de couverture** : chaque famille doit disposer de son **propre dépôt et de sa propre instance**
(isolation des preuves, pas de réutilisation d'un même déploiement entre deux familles). Un même
scénario technique (build, DNS, HTTPS, confirmation) est **réexécuté intégralement** pour chaque famille :
la validation d'une famille ne vaut jamais pour les autres.

## 3. Parcours client obligatoire (13 étapes, dans cet ordre)

Pour chaque famille, les 13 étapes doivent être **réellement exécutées et observées** :

1. **Création du compte client** — compte de test créé via le parcours public de la plateforme ; accès à l'espace client obtenu ; compte isolé des comptes clients réels.
2. **Sélection d'une offre** — fiche produit et parcours de commande correspondant à la famille testée ; tarif et contenu de l'offre lus depuis la plateforme (aucun tarif saisi en dur dans le test).
3. **Configuration de l'application et du dépôt** — dépôt (URL publique ou dépôt lié), branche/tag, dossier de build et variables de l'application renseignés ; configuration acceptée et conservée côté plateforme.
4. **Sélection d'un sous-domaine ou domaine personnalisé** — domaine choisi par le client (sous-domaine alloué ou domaine personnalisé selon disponibilité) ; choix visible et repris dans la commande et dans le déploiement.
5. **Commande et paiement** — commande créée (identifiant de commande conservé) et paiement de test enregistré (identifiant de paiement conservé) ; **aucun vrai paiement client** (voir §6) ; statut de commande conforme à l'état réel du paiement.
6. **Provisioning automatique** — provisioning déclenché automatiquement après paiement ; statuts et événements de provisioning observables (commande, déploiement, historique) ; aucune intervention manuelle pour rendre la commande conforme.
7. **Création et déploiement chez Coolify** — application réellement créée sur Coolify et déployée (identifiant Coolify de l'application conservé) ; correspondance prouvée entre la commande CODE DIALI et l'application Coolify.
8. **Build et démarrage réels** — logs de build et de démarrage collectés ; build **réussi** ; service démarré ; **état réel du conteneur/service** relevé (running/healthy, ports, commande).
9. **Configuration DNS et HTTPS** — enregistrement DNS créé ou observé pour le domaine choisi ; **résolution DNS** vérifiée (A/AAAA/CNAME selon l'architecture) ; **certificat HTTPS valide** émis et servi (chaîne, dates de validité, correspondance au domaine).
10. **Accès externe au domaine choisi par le client** — requête HTTP depuis l'extérieur (hors LAN de l'observateur) vers le domaine du client ; réponse attendue (2xx/3xx documentés) ; redirection finale sur HTTPS correcte le cas échéant.
11. **Vérification du contenu et du fonctionnement de l'application** — **réponse HTTP** capturée (statut, en-têtes, corps) et **contenu servi vérifié** (signature propre à l'application de test) ; tests fonctionnels propres à la famille (§4).
12. **Confirmation du déploiement dans CODE DIALI** — confirmation du déploiement dans la plateforme (parcours de confirmation admin / proof-gate) ; le statut passe à l'état attendu uniquement **après** preuve réelle ; aucun faux « actif » forcé.
13. **Vérification de l'espace client, du statut et des informations de gestion** — l'espace client affiche la commande, le domaine choisi, le statut et les informations de gestion ; ces informations correspondent exactement à l'état réel observé au panneau/DNS ; aucun identifiant interne de panneau ni détail technique n'est exposé côté client.

## 4. Critères de validation et preuves vérifiables

### 4.1 Preuves communes obligatoires (par famille, par exécution complète, avec date et horodatage)

- [ ] **Identifiant de commande** (CODE DIALI) et **identifiant de paiement** (référence de paiement de test) — conservés dans le rapport.
- [ ] **Identifiant Coolify** de l'application déployée — conservé (usage interne de preuve uniquement, jamais exposé côté client).
- [ ] **Logs de build** (intégralité conservée) et **logs de démarrage** (intégralité conservée).
- [ ] **État réel du conteneur ou service** au moment de la validation (statut, ports, commande de démarrage, date de relevé).
- [ ] **Domaine choisi par le client** (FQDN exact, sous-domaine ou personnalisé, identique du checkout à l'accès externe).
- [ ] **Résolution DNS** vérifiée (commande/type de résolution, horodatage, valeur obtenue).
- [ ] **Certificat HTTPS valide** (émetteur, dates, chaîne, correspondance au domaine, pas d'avertissement navigateur).
- [ ] **Réponse HTTP** complète (statut, en-têtes, corps) et **vérification du contenu servi** (attendu / obtenu, signature propre à l'application de test).
- [ ] **Tests fonctionnels propres au type d'application** exécutés et verdicts (**PASS / ÉCHEC**) par test, pas de « ok global » sans détail.
- [ ] **Connexion et persistance de la base** lorsque nécessaire (famille B) : connexion réelle, écriture/lecture, persistance après redémarrage.
- [ ] **Redémarrage et vérification après redémarrage** : service arrêté puis relancé, accès externe revalidé, contenu et statut toujours conformes.
- [ ] **Cohérence des statuts dans CODE DIALI** : statut de commande, de déploiement et de l'espace client alignés avec l'état réel (build, DNS, HTTPS, conteneur).

### 4.2 Preuves spécifiques par famille

| Famille | Preuves spécifiques minimales |
|---|---|
| **A — statique** | Build front réussi ; répertoire de publication correct ; pages et assets clés en HTTP 200 ; contenu servi conforme au build ; navigation complète sans erreur bloquante. |
| **B — base de données** | Connexion réelle à la base isolée ; schéma/tables réellement créées par l'application ou par la migration de test ; écriture puis relecture ; **persistance après redémarrage** de l'application **et** de la base ; données visibles dans le parcours applicatif attendu. |
| **C — Dockerfile** | Log de build d'image réel ; image créée et utilisée par le service ; `Dockerfile` pris en charge par le chemin de code (aucun contournement manuel hors plateforme) ; port exposé correct et port réellement joignable ; commande de démarrage respectée. |
| **D — PHP/Composer** | Installation des dépendances Composer loggée et sans erreur ; autoload fonctionnel ; page PHP rendue côté serveur (contenu dynamique présent, pas de sortie brute de l'interpréteur) ; comportement conforme au code livré. |

### 4.3 Règle de verdict par famille

Une famille est **PASS** uniquement si **toutes** les lignes §4.1 la concernant sont cochées avec une preuve
identifiable (fichier de log, capture horodatée, sortie de commande) **et** que le rapport cite ces preuves par
leur chemin. Une preuve manquante = famille **NON TESTÉE**, jamais « PASS partiel ».

## 5. Scénarios d'échec obligatoires (au moins un cas par scénario, sur infrastructure isolée)

| # | Scénario | Injection / condition de test | Comportement attendu de la plateforme | Preuves attendues |
|---|---|---|---|---|
| **E1** | **Dépôt inaccessible** | URL de dépôt inexistante / privée / sans permission | Refus ou échec **explicite** du provisioning ; commande non marquée active ; message d'erreur exploitable | Logs du panneau, statut de commande et de déploiement, audit de l'échec |
| **E2** | **Build échoué** | Erreur de compilation/dépendance bloquante | Échec de build **visible**, commande non activée, aucun faux « déployé » | Log de build complet, statut de déploiement, état du service |
| **E3** | **Port incorrect** | Application n'exposant pas le port attendu (ou port non joignable) | Détection de l'absence de réponse sur le port ; déploiement non confirmé ; pas d'activation fictive | Sortie de la sonde HTTP sur le port, logs de démarrage, statut |
| **E4** | **Variable manquante** | Variable d'environnement requise absente (base, secret de build, clé de démarrage) | Échec ou démarrage refusés **avec identification de la variable** ; aucune activation | Logs de build/démarrage, message d'erreur, statut |
| **E5** | **Base inaccessible** | Base de test injoignable (arrêt / credentials invalides) pour la famille B | Échec applicatif visible ; commandes/écritures non perdues silencieusement ; pas de confirmation de déploiement | Logs applicatifs et base, état du service, statut |
| **E6** | **DNS incorrect** | Enregistrement absent, pointant vers la mauvaise cible, ou certificat pour un autre domaine | Accès externe en échec **ou** HTTPS non valide ; pas de validation « verte » sur une base nominale | Résolution DNS relevée, réponse HTTP brute, état du certificat |
| **E7** | **Application non disponible** | Service arrêté/planifié après le déploiement | Statut de disponibilité reflété côté plateforme (pas de statut « actif » persistant sur un service arrêté) | État du conteneur/service, relevé HTTP, statut de commande et de déploiement |

Chaque scénario d'échec produit **un rapport d'incident** (cause, comportement observé, comportement attendu, écart, correctif proposé ou appliqué, retest) : un échec non corrigé et revalidé bloque la sortie du jalon (§7).

## 6. Environnement et sécurité (règles non négociables)

- **Campagne effectuée sur le VPS de test dédié** — jamais sur le VPS de production, jamais sur un serveur d'apps client réel.
- **Aucune intervention sur la production** : aucune migration, aucun basculement de flag, aucun DNS de production, aucun accès aux données clients réelles.
- **Aucun vrai paiement client** : le moyen de paiement utilisé est le mode test/simulateur documenté ; aucun débit réel, aucun numéro de carte réel, aucun encaissement réel.
- **Comptes, domaines et données de test isolés** : compte(s) client(s) de test dédiés, domaine(s)/sous-domaine(s) de test, dépôt(s) de test, base(s) de données de test ; aucun recoupement avec une commande ou une application client existante.
- **Nettoyage des ressources de test après validation** : applications Coolify, enregistrements DNS, conteneurs, volumes, bases et comptes de test supprimés ou explicitement inventoriés à la fin de la campagne ; la liste des ressources conservées (preuves) est documentée.
- **Conservation des preuves et rapports** : logs, captures, sorties de commandes et rapports de campagne conservés dans le dépôt documentaire (chemins cités dans le rapport final de campagne), sans secret ni donnée personnelle dans les artefacts publiés.
- **Aucun GO Production automatique à la suite des tests** : la fin de campagne produit un **rapport** et une **recommandation** ; la décision de production reste un GO propriétaire distinct, postérieur, explicite.

## 7. Conditions de sortie (jalon PASS)

Le jalon **E2E-PRODUIT** ne peut être déclaré **PASS** que si **toutes** les conditions suivantes sont
réunies **et** documentées :

1. Les **quatre familles** (A statique, B base de données, C Dockerfile, D PHP/Composer) ont été **testées réellement**, sur le VPS de test dédié, avec parcours complet 13 étapes.
2. Les parcours **avec le domaine choisi par le client** ont été validés (sous-domaine **et** domaine personnalisé lorsque disponibles) — résolution DNS, certificat HTTPS valide, accès externe réel.
3. Les **scénarios fonctionnels** (§4) et les **cas d'échec** (§5) ont été vérifiés, avec rapport d'incident et retest pour chaque écart.
4. Les **preuves** (logs de build/démarrage, états conteneur/service, identifiants commande/paiement/Coolify, relevés DNS, certificats, réponses HTTP, vérifications de contenu, tests fonctionnels, persistance base, redémarrage, cohérence des statuts) sont **disponibles et documentées** avec leurs chemins.
5. Les **défauts bloquants** ont été **corrigés et retestés** (ou, à défaut de correction, le jalon reste non PASS — aucune dérogation tacite).

**Et seulement ensuite :** un **GO Production distinct** est requis. **Tant que le jalon n'est pas PASS, la production reste interdite.**
Le GO R8.1 ne fait qu'inscrire l'exigence ; il n'exécute rien et n'autorise rien.

## 8. Journal de campagne (à remplir par l'exécution, une ligne par exécution complète)

| Date | Famille | Domaine choisi | Commande | Paiement | App Coolify | Build | DNS + HTTPS | HTTP + contenu | Espace client | Verdict | Rapport / preuves |
|---|---|---|---|---|---|---|---|---|---|---|---|
| _(à compléter lors de l'exécution)_ | | | | | | | | | | | |

## 9. Renvois

- `DECISIONS.md` → **ADR-042** — E2E-PRODUIT obligatoire avant production (APPROVED, 14/11/2026).
- `docs/CHECKLIST-PRODUCTION.md` → **§B8** — cases du jalon (volontairement vides tant que la campagne n'est pas exécutée).
- `docs/PLAN-DEPLOIEMENT-CODE-DIALI.md` → **§8.1** — décision propriétaire n°10 (jalon bloquant avant production).
- `TASKS.md` → section **E2E-PRODUIT** — registre d'exécution des étapes.
- `PROJECT_STATUS.md` → section « Jalon obligatoire avant production — E2E-PRODUIT ».