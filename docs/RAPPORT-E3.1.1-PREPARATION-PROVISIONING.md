# RAPPORT E3.1.1 - PREPARATION DU PARCOURS DE PROVISIONNEMENT COOLIFY

## 1. Relations du modele (verifiees dans le code)

Product -provisionModuleId-> ProvisionMethod (actions: [CREATE_APP|CONFIGURE_DNS|GENERATE_SSL|ENABLE_BACKUP])
Product -packId-> HostingPack -deploymentModuleId-> DeploymentModule -serverId-> Server (COOLIFY, panelOk, apiBaseUrl, apiTokenEnc)
Product.moduleParams (Json) : repoUrl (OBLIGATOIRE), branch (defaut main), buildPack (defaut nixpacks), publishDirectory, isStatic, appName

- Garde B0 (provisioning.service.ts:477-501, executee AVANT tout reseau) : exige (1) methode avec CREATE_APP, (2) moduleParams.repoUrl non vide, (3) pack.deploymentModule.server COOLIFY avec apiBaseUrl+token. Tout manquement = abandon compense, Order reste PAID, zero appel provider.
- CREATE_APP (l. 1925-2010 + createGitApp l. 455-501) : POST {base}/applications/public — payload project_uuid (module B -> projet client dedie via getOrCreateClientProject, exige un userId), git_repository/branch, build_pack, is_static, publish_directory, name (= moduleParams.appName si fourni, sinon nom produit).

## 2. Valeurs initiales (avant modification — sauvegardees)

| Objet | Valeurs initiales |
|---|---|
| Pack Medium (cmw9rlhvg0064pe01g8j60a3v, kind App Hosting) | provisionModuleId NULL, moduleParams avec repoUrl null, isStatic true, publishDirectory /dist, packId cmw9rjmkn005qpe01j1ndwmmk, priceHtCents 700, ONETIME |
| Starter 2 (cmw9u3es900cvpe01598gojkk) | provisionModuleId NULL, moduleParams NULL, packId cmw9u077b00c7pe01hyfgzves — NON modifie |
| Basic 2 vCPU 2G RAM (cmw9rjmkn005qpe01j1ndwmmk) | deploymentModuleId NULL |
| ProvisionMethod | table vide (0 ligne) |
| DeploymentModule B (cmw9rfsrr0054pe01n3kucdwc) | serverId -> PROD-FR-01 (inchange) |

Sauvegarde avant modifications : /opt/code-diali/backups/e311/pre-e3111-full.sql (dump complet, 236 731 o, SHA256 56493138d1c549e173e2b9f1d34c72929ea3fe34efde46e3b57ee265a0034b2c).

## 3. Depot Git public de demonstration (valide via API GitHub publique)

- https://github.com/mdn/beginner-html-site-styled — public, 132 Ko, branche par defaut main, racine : index.html + styles/ + images/ (HTML/CSS pur — zero secret, zero build requis, zero dependance).
- Compatible : isStatic true + publishDirectory . (Coolify sert le repertoire en statique) + buildPack nixpacks (defaut du connecteur).

## 4. Modifications appliquees (transaction SQL unique, gardes strictes = rollback auto si != 1 ligne)

1. INSERT ProvisionMethod : id cmwe31pm001cdialiapp, name Coolify - Application, code coolify-app, actions [CREATE_APP], isActive=true, isSystem=false.
2. UPDATE Pack Medium : provisionModuleId = cmwe31pm001cdialiapp ; moduleParams = branche main, repoUrl https://github.com/mdn/beginner-html-site-styled, isStatic true, buildPack nixpacks, publishDirectory ., appName cdiali-e31-test.
3. UPDATE Basic 2 vCPU 2G RAM : deploymentModuleId = cmw9rfsrr0054pe01n3kucdwc (module B -> PROD-FR-01).

Les 4 gardes (existence/absence de liaison/module actif avec serveur) ont passe -> COMMIT.
## 5. Verifications finales (preuves SQL + sonde)

### Chaine B0 complete (SELECT joint) — PRETE

```
Pack Medium | method=Coolify - Application | actions={CREATE_APP}
repoUrl=https://github.com/mdn/beginner-html-site-styled | appName=cdiali-e31-test
pack=Basic 2 vCPU 2G RAM | module_code=B | server=PROD-FR-01 | panelOk=t
```

Les 3 conditions de la garde B0 sont desormais satisfaites par la configuration.

### Integrity

- Starter 2 : INTACT (aucune liaison — inchange).
- PROD-FR-01 : toujours connecte (panelOk=true), module B inchange.
- Sonde connecteur re-jouee apres modifications : VERIFY 200 (4.7.3, 174 ms) ; GET /applications 200 [] — AUCUNE application creee (interdiction respectee).
- Aucun provisioning declenche, aucun client, aucune commande.

### Tests cibles executes

| Test | Statut |
|---|---|
| Chaine B0 par SQL (3 conditions) | PASS |
| Connexion connecteur post-modification (verify + apps) | PASS |
| tsc --noEmit | Non requis (aucun code modifie) |
| e2e/unit | Non lances (aucun code modifie — la campagne C/D/E/F les executera) |

## 6. Rollback (jamais execute — procedure prete)

```sql
BEGIN;
DELETE FROM "ProvisionMethod" WHERE id = 'cmwe31pm001cdialiapp' AND code = 'coolify-app';
UPDATE "Product" SET "provisionModuleId" = NULL, "moduleParams" = valeurs initiales (repoUrl null, isStatic true, publishDirectory /dist) WHERE id = 'cmw9rlhvg0064pe01g8j60a3v' AND name = 'Pack Medium';
UPDATE "HostingPack" SET "deploymentModuleId" = NULL WHERE id = 'cmw9rjmkn005qpe01j1ndwmmk' AND name = 'Basic 2 vCPU 2G RAM';
COMMIT;
-- (ou restauration complete : pre-e3111-full.sql)
```

## 7. Bilan

| Element | Bilan |
|---|---|
| Analyse des relations (Product/ProvisionMethod/DeploymentModule/HostingPack/moduleParams) | PASS |
| ProvisionMethod CREATE_APP creee | PASS |
| Pack Medium lie a la methode + repoUrl + appName cdiali-e31-test | PASS |
| HostingPack lie au module B (-> PROD-FR-01) | PASS |
| Starter 2, modules, serveur, connecteur | PASS (intacts / fonctionnels) |
| Aucun provisioning / app / client / commande | PASS (respecte) |

E3.1.1 = PASS — le parcours est configure et arme. Reste (GO distinct) : creer le client synthetique de test (le module B exige un userId pour le projet client dedie), puis la commande reglee en wallet de test -> Phases C-F (creation cdiali-e31-test, deploiement reel, cycle de vie, suppression).
