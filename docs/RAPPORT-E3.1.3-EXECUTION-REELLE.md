# RAPPORT E3.1.3 - EXECUTION REELLE (C1 + C2)

## C1 - Client synthetique : PASS

| Element | Valeur |
|---|---|
| Invitation | id cmwavwdhu00dhpe0174gc7w96, emailSent=False (aucun email) |
| Client cree | client-e312-261110160805@example.com, id cmwavwdru00dkpe01k53dyiec, role USER |
| Acceptation invitation | POST /api/auth/accept-invite -> accessToken (mot de passe defini par nous) |
| Token non reutilisable | 2e acceptation -> HTTP 400 (usage unique prouve) |
| Mot de passe | genere localement (24 chars), stocke hors depot, jamais affiche |

## C2 - Portefeuille : PASS

| Element | Valeur |
|---|---|
| Solde avant | 0 cents (USD) |
| Recharge | id cmwaydh6g00ehpe01mx4u03yl, reference RCH-78FEF36AF1, amountCents=1000, statut initial PENDING |
| Preuve | PNG synthetique 1x1 (DOCUMENT SYNTHETIQUE DE TEST - jamais presente comme preuve bancaire reelle) |
| Validation admin | POST /api/store/admin/wallet/recharges/:id/validate { bankRef: E312-TEST-<stamp> } -> 200 |
| Solde apres | 1000 cents |
| Ecriture comptable | 1 seule WalletTransaction : type CREDIT, status SUCCEEDED, amountCents 1000, reference RCH-78FEF36AF1 |
| Double credit | AUCUN (1 ligne unique, verifie par SQL) |
| Customer.walletBalanceCents | 1000 (verifie par SQL) |

Note technique : la construction multipart PowerShell 5.1 a requiere un cast explicite [byte[]] (le premier essai a echoue en 400 Multipart avant toute ecriture - aucun effet secondaire, verifie par SQL : 0 wallet_tx avant reprise).

## Etat de la base apres C2 (SQL)

clients_e312=1, wallet_tx=1 (CREDIT SUCCEEDED 1000), orders=0, deployments=0, client_projects=0.

## Prochaines etapes (GO distinct requis)

C3 : devis (POST /store/quote) + checkout (POST /store/checkout, payWithWallet=true, termsAccepted=true, acceptedTotalTtcCents/acceptedCurrency/acceptedQuoteKey) lie au client.
C4 : POST /api/client/store/orders/:id/pay-with-wallet -> debit + PAID + provisioning auto.
C5 : verification deployment + app Coolify cdiali-e31-test + build + accessibilite (conteneur interne du VPS Coolify - pas de DNS).
## C3 - Devis obtenu mais BLOCAGE solde (arret conforme au GO)

Devis reel POST /store/quote (productSlug medium-app-host) :

| Ligne | Montant HT |
|---|---|
| Pack Medium (promo active 200 cents au lieu de 700 HT) | 200 |
| Frais d installation (installationFeeCents du produit) | 5000 |
| Taxe | 0% |
| Total TTC | 5200 cents USD |
| quoteKey (sha256) | 4c51c38cc3388f23dedcca46009351b1ec73a281080d26819ce6b488f7451d76 |

Controle pre-creation : solde wallet = 1000 cents < total devis 5200 cents -> condition NON satisfaite -> COMMANDE NON CREEE (aucun debit, aucun provisioning, aucune ressource Coolify).

Note : le produit a deja un slug (medium-app-host) et un prix promo actif (200) — le proprietaire a configure installationFeeCents=5000.

Options soumises (aucune appliquee) : (1) recharge complementaire de +4200 cents (mecanisme C2 bis) ; (2) modification des conditions commerciales du produit (interdit sans GO) ; (3) creation de la commande PENDING sans debit pour preparer C4.

## C2-bis - Recharge complementaire : PASS

| Element | Valeur |
|---|---|
| Solde avant | 1000 cents (USD) |
| Recharge | id cmwb3r4yk00fbpe01t2h3zque, reference RCH-2387F3B144, amountCents=4200, statut initial PENDING |
| Preuve | PNG synthetique 1x1 (document synthetique de test) |
| Validation admin | POST /api/store/admin/wallet/recharges/:id/validate { bankRef: E312-TEST-B-<stamp> } -> 200 |
| Solde apres | 5200 cents (= devis C3 exactement) |

Etat comptable final (SQL) :

| type | status | amountCents | reference |
|---|---|---|---|
| CREDIT | SUCCEEDED | 1000 | RCH-78FEF36AF1 |
| CREDIT | SUCCEEDED | 4200 | RCH-2387F3B144 |

Aucun double credit (2 lignes uniques, 1000 + 4200 = 5200 = solde). orders=0 (aucune commande creee).

## C5 - Echec reel de creation d app : cause racine identifiee

Etat reel : Order cmwb5ali500fzpe01via36s50 PAID -> PROVISIONING ; solde debite (0) ; PROJET CLIENT B CREE AUTOMATIQUEMENT (code-cmwavwdru00dkpe01k53dyiec -> projet Coolify msdhchgm0uslrakrzoxarhxr).

Echec : step create_app FAILED — Coolify API HTTP 422 : publish_directory format invalide (valeur . refusee par Coolify 4.7.3 ; le connecteur a transmis exactement la config produit).

Preuve (ProvisioningLog) : create_app | FAILED | Coolify API : creation de l application refusee (HTTP 422) - {message: Validation failed., errors: {publish_directory: [The publish directory field format is invalid.]}}

Correction proposee (non appliquee) : modifier Pack Medium.moduleParams.publishDirectory (. -> vide/omis ou /) puis relance admin idempotente du provisioning (store-provisioning.admin.controller -> provisionOrder).

Le pipeline a fonctionne jusqu a la creation d app : client -> invitation -> wallet (5200) -> devis -> checkout -> debit atomique -> PAID -> projet client Coolify automatique.
## C6-bis - Configuration historiquement validee appliquee : PASS

Transaction SQL unique avec gardes (id + name + repoUrl MDN + publishDirectory absent = 1 ligne max, sinon ROLLBACK) :

- AVANT : {"branch":"main","appName":"cdiali-e31-test","repoUrl":"https://github.com/mdn/beginner-html-site-styled","isStatic":true,"buildPack":"nixpacks"} (sauvegarde exacte conservee dans le rapport C6-bis, rollback conditionnel avec garde sur la valeur cible)
- APRES (relit apres COMMIT) : {"branch":"main","appName":"cdiali-e31-test","repoUrl":"https://github.com/code-diali/Code-Diali-Guide-de-Demarrage","isStatic":true,"buildPack":"nixpacks","publishDirectory":"/dist"}
- Order cmwb5ali500fzpe01via36s50 : PROVISIONING (inchange) | Wallet : 0 (aucun mouvement nouveau) | Deployments : 0

Note incident : un premier essai SQL a echoue en erreur de syntaxe (quotes doublees) -> ROLLBACK automatique sans aucun changement, corrige puis applique.

Les parametres reproduisent exactement le succes reel du 13/09 (commit 46752d3) : depot code-diali/Code-Diali-Guide-de-Demarrage (SPA Vite -> dist), nixpacks, is_static, publish_directory /dist.

Prochaine etape (GO distinct) : relance forcee POST /api/store/admin/orders/cmwb5ali500fzpe01via36s50/provision?force=true.