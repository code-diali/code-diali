# R7 — Index des preuves E1 → E6 (dossier C2.1 / ASSAINI)

> **Rôle** : référentiel **machine** des preuves du dossier de durcissement R7.
> Chaque artefact est désigné par son **chemin absolu**, sa **taille**, son
> **SHA-256** et l'**objet qu'il prouve**. Aucun artefact binaire (dump de base,
> archive de fichiers) n'est importé dans le dépôt ; les empreintes permettent
> de les ré-identifier et de les revérifier sans les dupliquer.
>
> Document de consolidation associé :
> [`docs/R7-CONSOLIDATION-C2.1-ASSAINI-20261123.md`](R7-CONSOLIDATION-C2.1-ASSAINI-20261123.md)
> · Cible : `C:\Users\<user>\Documents\iCode-Host-C2.1-ASSAINI-20261121`
> · HEAD : `ca5c6e33c327a93aff2780a80ddf0d0869cfb847` · **Date de l'index : 2026-11-23 (UTC)**

## 0. Règles de lecture

1. Les preuves vivent **hors du dépôt** : corpus de préservation (durable) et
   `%TEMP%` (volatile). **Ce document est la référence** ; les fichiers eux-mêmes
   sont à leur emplacement d'origine.
2. Les directories `%TEMP%\c21-e3-logs`, `%TEMP%\c21-e5-logs`, `%TEMP%\c21-e6` et
   `%TEMP%\c21-e6-ops` sont **volatiles** (purge système) → leur **archivage
   durable** dans le corpus de préservation relève d'un **GO distinct**.
3. Les empreintes ci-dessous ont été **recalculées** le 2026-11-23 (E7) :
   elles constituent la référence de comparaison pour toute vérification future.
4. Aucune preuve n'est **interprétée** ici au-delà de ce qu'elle établit : les
   écarts entre étapes sont mentionnés quand ils existent.

## 1. E1–E2 — assainissement C2.1 (corpus de préservation)

Racine : `C:\Users\<user>\Documents\iCode-Host-C2.1-ASSAINI-20261121-preservation\`
— **326 fichiers / 8 040 231 o**, **non modifiés par E7**.

### 1.1 Rapport final + sidecar (**immuables**)

| Artefact | Taille | SHA-256 | Objet |
|---|---:|---|---|
| `PRES\RAPPORT-FINAL-C2.1-ASSAINISSEMENT.md` | 49 202 | `3C335C97A4237C5CF10A3E2A8D56656692E07B9295F17E147FE27FEE2F0655F7` | rapport de clôture C2.1 (audit runtime, qualification, permissions, nettoyage, non-interférence, empreintes, **réserves R1→R8 dont R7 = durcissement conteneur**) |
| `PRES\RAPPORT-FINAL-C2.1-ASSAINISSEMENT.md.sha256` | 103 | sidecar conforme (format `SHA256␠␠nom`) | empreinte auto-référentielle du rapport |

### 1.2 Outillage publié (`PRES\outillage-publie\`, 10 fichiers)

| Artefact | SHA-256 |
|---|---|
| `audit_public_runtime.py` | `28DA845366E443192358098F613A1C0EF66A67D1226071B8F8113A1922D51A4A` |
| `audit_public_runtime.py.sha256` | `070351737FBE6BFA347D535732740F910205E33DF04517AA3B25F909C978AB36` |
| `MANIFESTE-EQUIVALENCE-R1.md` | `2A71E149DCC5091F63226C7C848D5F55EADB88F523D7ADEB5BA7E4ADE5B1B330` |
| `MANIFESTE-EQUIVALENCE-R1.md.sha256` | `072056A6B58108F205D943CC9BBF2DECC727F335467754BBD312E2E94F203BD1` |
| `run-real-install-final.sh` | `5BA1392D178A26A8B7400B796E4113B565F63348960DA63C871F63BB27AF8643` |
| `run-real-install-final.sh.sha256` | `FDE3AC96600D4BC947CEE444DCE633881F73F061D008068B238FF08648C5B43F` |
| `run-real-install-public-final.sh` | `973311EF7DCE27A3A04A6E54E1B8417E752D41C5C54932832EE27542C3010A7B` |
| `run-real-install-public-final.sh.sha256` | `805837A8C573BEC74EDCA5AE7B1E329DCF4BDBC18AAF4370BEAABE3E9B71072A` |
| `validate_public_runtime.py` | `6C9CA5AA14515526F636BF34AB7E3ABC3A18941B239DB41753F9EDE1BD104EA6` |
| `validate_public_runtime.py.sha256` | `F16DE7DE1A2D2B96139C67ECF2EE6C0F4811F7F2BA6D6EE962744A1595FFF682` |

> **Réserve R1** (inchangée) : un credential **synthétique** en clair figure dans
> `audit_public_runtime.py`, `validate_public_runtime.py`,
> `run-real-install-final.sh` et `run-real-install-public-final.sh` → à substituer
> par une variable d'environnement **avant tout réemploi ou publication**.

### 1.3 Autres entrées de référence du corpus

| Élément | Emplacement | Objet |
|---|---|---|
| Instantanés d'origine | `original-state\` | empreintes protégées (7/7 revalidées) |
| Recovery | `Recovery\` (hors dépôt : `iCode-Host-DevNext-recovery`) | 6 170 fichiers / 57 614 808 o — empreintes protégées (15/15) |
| Données d'installation réelle | `real-install-data\` | traces d'installation de la pile de validation |
| Script de nettoyage | `cleanup_c21_disposable.cmd` | `DC4136376302446ED07CAFC7A1BFB1E1BADEBAA505FB84502568AC24CAADC170999F` (2104 o) — nettoyage de la pile jetable C2.1 |

## 2. E3–E4 — durcissement initial (capabilities, plafonds, exécution non-root)

Emplacement : `%TEMP%\c21-e3-logs\` — **20 fichiers / 1 833 842 o**.

| Artefact | Taille | SHA-256 | Objet |
|---|---:|---|---|
| `build.out.log` | 16 957 | `C21E062690D750594EF092ED28E425A09D98E3C4BFDCBB7E0F6588A83ECF6F0E` | sortie du build des images durcies |
| `build.err.log` | 42 | `CBFCE058C6AB7A595BBF163F82F41075EC5D80BD3071644D68DDD87FD431FCB8` | sortie d'erreur du build |
| `build.pid` | 7 | `CB405044E8658D64777318B90ECDCB0748EC899BCC443C2043641D9677615FE1` | PID du processus de build |
| `up.out.log` | 0 | `E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855` | sortie du démarrage (vide) |
| `up.err.log` | 1 369 | `3BFD9F712B2B729EE20E33FC06ABDD0E7973385CBD4759986211D72730B6F245` | journal du démarrage de la pile durcie (E3) |
| `up.pid` | 6 | `B6CA795AFC4DB537F08A83D0A158C55C91DC74306B551C6F3D674112B78F2EE4` | PID du démarrage |
| `up-api.out.log` | 0 | `E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855` | sortie du démarrage ciblé API (vide) |
| `up-api.err.log` | 534 | `D9FC4630B53A0C6FBD2C36B5AA3BABE2A24186C9F0CF5C706D9A82836DF1E335` | journal du démarrage ciblé API |
| `up-api.pid` | 7 | `0E3169FFC8385B9BD4E265BAFC622EAF613E6FFF110089116F09AECBAB4CC2DC` | PID du démarrage API |
| `api-crash-loop.log` | 1 770 180 | `4B6FDA5D3D80CC37C15280EDACD2736D2DAF89BBA4ACD476BE8526F0D5C586B4` | **journal complet** de la boucle de redémarrage de l'API au diagnostic E3 |
| `api-inspect-crash.json` | 23 442 | `F4A08C3C9FFA14B4AD5EC639DED0E4EE73A7115203AE226DE84A4191AD358109` | `docker inspect` de l'API en crash (diagnostic) |
| `migrate.out.log` | 14 487 | `8478DFED7EE2EED2C38715CAA72CE1B0C05D33D9315F18C2EB7214E574672271` | sortie du job de migration sur la pile jetable |
| `migrate.err.log` | 434 | `B267E7F8AD8CE82F54C4CCDF52F9BC199E668A21C55BC2080DB01397B5BEF4F2` | sortie d'erreur du job de migration (avertissements Prisma) |
| `migrate.pid` | 5 | `A5AD41DE2365D9F4464667A73D1C5AE5F6446840D7C3112BB15F229FDE9BECF5` | PID du job de migration |
| `e4-up.out.log` | 0 | `E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855` | sortie du démarrage **non-root** (E4, vide) |
| `e4-up.err.log` | 864 | `A01FE43CD87A54F9D2E8D260A207D47E467734B81D9492BBBECC41F50F56F1FB` | journal du démarrage **non-root** (E4) |
| `e4-up.pid` | 7 | `9A75CE94F43E8C00A1BD7F2E29506A62E30625DD0D32BD085D27F81B5A91DEE3` | PID du démarrage non-root |
| `e4-seed.out.log` | 4 660 | `E9E62E41284EDCBA947789B78FAAC30B63AB8385A9F5472BB6F51A78ACD57B60` | sortie du seed **non-root** (E4) |
| `e4-seed.err.log` | 834 | `F13F4AAB8226D0D699ADED8B8264AF3C0601F81BE600B0ED1BC5CD4A7CCE1370` | sortie d'erreur du seed non-root (avertissements Prisma) |
| `e4-seed.pid` | 7 | `3CB058471B6B365F7FCEA9333062F0ADCC14BEBDAE6BD2D92B39626D0A373FD4` | PID du seed non-root |

## 3. E5 — racine en lecture seule, tmpfs, non-régression

Emplacement : `%TEMP%\c21-e5-logs\` — **25 fichiers / 440 897 o**, en 3 groupes.

### 3.1 `checkpoint-e4\` (8 fichiers) — état avant E5

| Artefact | Taille | SHA-256 | Objet |
|---|---:|---|---|
| `compose-config-resolved.txt` | 6 668 | `E03E6D4A8A9E641960C3226AF087837070722E9E3BD938234F94F686E72DDDD4` | configuration compose résolue (avant E5) |
| `compose-sha256.txt` | 69 | `3F04FC965C732759106C5F0034DA2BF4638EBD2EAF973C28757E1775EF530392` | empreinte du compose au checkpoint |
| `docker-inspect.json` | 47 133 | `24906CBAE16A8895011503B3B74534A1BB013E9E86EF1B00072BC2D0FD2B5FD9` | inspect des conteneurs (avant E5) |
| `docker-volumes.txt` | 492 | `263C3845872EBEE0B518286CB92ACE877E3EBB1C0F3A6C89D1CBAC06C1D32854` | état des volumes (avant E5) |
| `volumes-owners.txt` | 1 331 | `66F0AFABC1931CA8565CBC2D6100B121BC488E736862AD85CBCC3C7C04D75F82` | **ownership des volumes** (avant E5) |
| `git-diff-compose.patch` | 3 477 | `D08DF7F5FB2455325E1783D005346E7E78FDB0995CE0768DBAD2D1C2410BB80F` | patch du compose au checkpoint |
| `git-head.txt` | 45 | `FF2C5A9D45301B30D08928126C3FDF5F28EA928B7AD5F5C0C3B28608B5695041` | HEAD au checkpoint E4 |
| `git-status.txt` | 33 | `36DAE96D1DFF3FCAF550817BEDB6DD9DC4850B6D87DE9E7074CA09DD5C14EE86` | statut Git au checkpoint |

### 3.2 `preuves-e5\` (9 fichiers) — état après E5

| Artefact | Taille | SHA-256 | Objet |
|---|---:|---|---|
| `compose-sha256-final.txt` | 69 | `E7EE0BF4DB1FEFEB1EC34715ECB490A1ECB22D327E4419FE74CB32386733D12B` | empreinte du compose après E5 |
| `docker-containers-final.txt` | 626 | `A66253C5828369892097B27FD6AA676B0C066D5A743ACAB387434D853C6D916C` | conteneurs après E5 (état, santé) |
| `docker-inspect-final.json` | 47 227 | `95D1615B8AB4565C9460E436E8BD5AE40C78C7C3F36E2263A29C09E4083EABDA` | **inspect final** (`read_only`, tmpfs, `user`, capabilities) |
| `docker-volumes-final.txt` | 492 | `263C3845872EBEE0B518286CB92ACE877E3EBB1C0F3A6C89D1CBAC06C1D32854` | volumes après E5 (identique au checkpoint) |
| `git-diff-E3-E4-E5.patch` | 5 807 | `B486FAE2438854C72563DCE6A41AC96E7C8BCF630EC9E75901F13EAF60D07F67` | **patch complet E3+E4+E5** du compose |
| `git-status.txt` | 33 | `36DAE96D1DFF3FCAF550817BEDB6DD9DC4850B6D87DE9E7074CA09DD5C14EE86` | statut Git |
| `logs-c21-hardening-check-api-1.txt` | 111 580 | `93999ECB56A58FD16729DCF2907F467088453517EA79AD5A3741265594DF940D` | **journal API** (absence d'EROFS/EACCES/EPERM) |
| `logs-c21-hardening-check-db-1.txt` | 24 832 | `61CE05176469B1938F33AF9FE2E06AFD7150952C7C1602DCF3D16F43FA42CA2A` | journal PostgreSQL |
| `logs-c21-hardening-check-web-1.txt` | 303 | `E31D839673E993B8C3661CFF244F20C82D56D8D174DE462305EA49BF29B2A722` | journal Web |

### 3.3 `reverification-e5\` (8 fichiers) — revérification indépendante

| Artefact | Taille | SHA-256 | Objet |
|---|---:|---|---|
| `compose-sha256.txt` | 69 | `E7EE0BF4DB1FEFEB1EC34715ECB490A1ECB22D327E4419FE74CB32386733D12B` | empreinte du compose (revérifiée) |
| `containers.txt` | 470 | `7C35D0400698F1826B97DBA04166D77B117CD8C088A1497A468A5F91A9D0485D` | conteneurs (revérifiés) |
| `docker-inspect.json` | 47 225 | `B3CB46EA130934A108C19B8E901A41ED0E987DC897D98E79D11FC1420B9817BC` | inspect (revérifié) |
| `git-diff-E3-E4-E5.patch` | 5 807 | `B486FAE2438854C72563DCE6A41AC96E7C8BCF630EC9E75901F13EAF60D07F67` | patch E3+E4+E5 (identique au groupe 3.2) |
| `git-status.txt` | 33 | `36DAE96D1DFF3FCAF550817BEDB6DD9DC4850B6D87DE9E7074CA09DD5C14EE86` | statut Git |
| `logs-c21-hardening-check-api-1.txt` | 111 580 | `93999ECB56A58FD16729DCF2907F467088453517EA79AD5A3741265594DF940D` | journal API (revérifié, identique) |
| `logs-c21-hardening-check-db-1.txt` | 25 193 | `1B261F70153348812786A0C3A8F63BB32F61CA581C039B3A85EBAA37B39F3BC0` | journal PostgreSQL (revérifié ; **octets différents** du groupe 3.2 : le serveur a continué à journaliser) |
| `logs-c21-hardening-check-web-1.txt` | 303 | `E31D839673E993B8C3661CFF244F20C82D56D8D174DE462305EA49BF29B2A722` | journal Web (revérifié, identique) |

## 4. E6 — jobs Ops, migration, sauvegarde, intégrité, restauration

### 4.1 Preuves d'exécution (`%TEMP%\c21-e6\preuves\`, 28 fichiers / 117 492 o)

| Artefact | Taille | SHA-256 | Objet |
|---|---:|---|---|
| `sondes-privileges-jobs.txt` | 27 460 | `BD269C707BC135083E52F66E64EA9CACBACF7786CF7B1D02341AA28E3C1C8B7E` | relevé exhaustif des privilèges des jobs (`user`, `CapEff`, mounts, `no-new-privileges`) |
| `privileges-rendus-compose.txt` | 1 391 | `0B44D164ECEC67FED72B0A3424C9AA89BB8C241272C2BD10B2ED48101F4FD3F7` | privilèges **rendus** par compose (configuration effective) |
| `sondes-A-jobs-nonroot.txt` | 562 | `93DB6AA5CDB3E1BFDF4432D890AF3B93D37327AB079295CEB1834E115D456777` | jobs non-root : uid et `CapEff` mesurés |
| `sondes-A-preflight-checkgates-seedadmin.txt` | 1 632 | `35E1D15411F8ABA53061321752BDD51AC1521775DF867A871B86A9A35B40D558` | sondes `preflight` / `check-gates` / `seed-admin` (non-root) |
| `sondes-B-jobs-root-bornes.txt` | 1 387 | `C97329B668B7C7FEB1C85118CBA4472B4BB2A4373382C373A76BFD857FD47A44` | jobs root **bornés** : `CapEff` mesuré |
| `sondes-B-seedpayments-migrate-backup.txt` | 1 600 | `B18B6574A6EF948D79ED582D5FEA35288924B7E35D3570CBE5E5237929C79695` | sondes `seed-payments` / `migrate` / `backup` |
| `sondes-C-restore-volumesinit.txt` | 1 060 | `2835A54839B2A2740871730AA4354047284B9AC4E88997E8B3BBD604E8927207` | sondes `restore` / `volumes-init` |
| `jobs-preflight-checkgates.txt` | 1 054 | `F5CBA3B744574F6021C271E9772ECCC7A01707293CA6CC3311D38AA1239EA897` | exécution `preflight` (exit 0) et `check-gates` (`CONFORME`) |
| `job-migrate.txt` | 1 801 | `F5AD82963241D5FCEE0FB63FDE260B8414D3168CFAB62BDD746F1F3776F5E64B` | job `migrate` : identité OK, dump pré-migration 178 731 o 0600, `MIGRATION_OK` |
| `job-migrate-base-test.txt` | 11 101 | `1A2993447C23E22258F4994D2AF979A60BB484E7D75369F2FB22BDD868FA97FE` | job `migrate` sur base de test (sortie complète Prisma) |
| `job-seedadmin.txt` | 2 921 | `48BBAE8D5B388CC20FFC03E1F880BA801B99E9F39C754352AA87450BED2DD053` | `seed-admin` : refus attendu (`ADMIN_CREATE_ONLY`) puis succès idempotent en uid 1000 |
| `job-seedpayments.txt` | 2 790 | `A14351957777D6455C222E367CDD2B6C17480AEF0FEDFFF02BF53EBC03D75769` | `seed-payments` : **refus** sur base non-test |
| `job-seedpayments-B-ok.txt` | 279 | `2651975CBC4227FB7CFDA9B30CBF48E59DC1D79BA712AF82738C1EF5AC70909A` | `seed-payments` : **OK** sur `code_diali_test` (3 méthodes TEST, carte désactivée) |
| `job-backup.txt` | 751 | `2E524A85052DE7216F0A8E53BF66D3B7997261A3AF3343B30AF6165E8F93E07D` | job `backup` : `BACKUP_OK`, dump 178 814 o 0600, 11 fichiers |
| `backup-contenu-interne.txt` | 2 415 | `D4D0C3C67BCF3A5A671BAAC5DD9EA18B1A42A2F40578F433656853F9C023F5BE` | contenu interne du backup : TOC lisible (421 entrées), `pg_dump` 16.16, ownership `node/node` 1000:1000 |
| `backup-integrite-contenu-hote.txt` | 1 413 | `4A50A655FA6B9DF72A3CCACA80142398CF028D1CD031A0F13C89C9EA8EAEBA9F` | **empreintes recalculées côté hôte** : conformes au manifeste |
| `job-restore.txt` | 1 640 | `CC640D8C643666FE43803ED5DC08CAADF3CAED9CB664B1D99780674C98CEA00D` | job `restore` : `RESTORE_OK`, normalisation d'ownership journalisée |
| `etat-pre-restauration.txt` | 733 | `B8D4D53D1A377119A57D64B6846EEAFD0352B0DB213D97BCD83606D0915A8714` | état **destructif** préparé avant restauration (logo supprimé + marqueur posé) |
| `arborescence-restore-et-volumes.txt` | 2 627 | `A47D5A875928C86DC8A4C9F57BE8756EC81B6ABFEF74916E11DEEE70949F38D5` | arborescence restaurée **et** volumes après application : `1000:1000` / 644 / 755 |
| `restore-permissions-et-application.txt` | 6 748 | `C1E4E848C71C24CCE587C3A49FCB9124612381D65A188420AB19E2C72AB291A4` | permissions restaurées **et** application fonctionnelle après recopie |
| `donnees-source-vs-restaure.txt` | 172 | `C46CF50915E92433B6D44734ED75F9DD73D94CE999C488917B1B8FDCC87AAB30` | source vs base restaurée : 59 tables, **mêmes compteurs** |
| `http-upload-branding.txt` | 1 139 | `302229141785C066402839D27AD27B5374BA2104FF373BDD7F0A7F497130737A` | upload branding **201** → fichier écrit `1000:1000`/644 dans les volumes |
| `http-tests-api-web.txt` | 1 716 | `3D1883D57F38200595AC1F4D0E29D3713947B872158B0ECDF0EB8BA909FCC4CE` | `/api/health` 200, `/api/brand` 200, pages web 200, 0 EROFS/EACCES/EPERM |
| `proprietaire-nouveau-logo.txt` | 795 | `E37D30DCF33A1CD87B1905EEC9CD5E8A752466F38E7ED525BB3687B1184046F5` | propriétaire/mode du **nouveau** fichier écrit par l'API |
| `pile-neuve-up.txt` | 2 162 | `99EB8F24093126D249F3298A450ECC453D02AB25F6C79675841D55B030AAC390` | démarrage de la pile **neuve** : `volumes-init` puis API (invariant `read_only`, tmpfs, uid) |
| `pile-neuve-migrate.txt` | 15 602 | `B68C8D1F35E61AAFA90A5DD40F6D4F5E94EC63F6B316E9C2C1A3315E06F44488` | job `migrate` sur la pile neuve (base vierge) → 68 migrations, 59 tables |
| `pile-neuve-proprietaires-volumes.txt` | 266 | `71C2739A6C208F5A43C40E3BA3509DD6C6222B9AEF959280D788FD896D7E2C9F` | **ownership revérifié hors compose** : 2 répertoires `1000:1000` |
| `diff-exact-e6.patch` | 16 747 | `F55C4F5420BEE6F658108C4770D130BA103A3995A14AFA6CE820A41E04759A0F` | diff **exact** des 4 artefacts E6 (compose ×2, `restore.sh`, `volumes-init.sh`) |

### 4.2 Checkpoint A — état avant E6 (`%TEMP%\c21-e6\checkpoint-A\`, 8 fichiers)

| Artefact | Taille | SHA-256 | Objet |
|---|---:|---|---|
| `git-head.txt` | 42 | `7AFE71556D9EC59E2F9D41862F2E2F1B9D97D341831AC42F5FCEEFB43398C944` | HEAD au checkpoint : `ca5c6e33c327a93aff2780a80ddf0d0869cfb847` |
| `git-status.txt` | 33 | `36DAE96D1DFF3FCAF550817BEDB6DD9DC4850B6D87DE9E7074CA09DD5C14EE86` | statut Git au checkpoint (un seul fichier modifié : `docker-compose.yml`) |
| `compose-sha256.txt` | 66 | `08FC1EFC043599234D6C90A0EEA81C9C8262658D73381AC9C1029FBFAF9BBA1C` | empreinte du compose au checkpoint |
| `stack-containers.txt` | 351 | `FE719BCE8250BFDA2A7E70E54A20E4EBDC9AB89545A591EFC946B1377F7DBCB8` | conteneurs de la pile de travail (IDs, état, santé) |
| `stack-volumes.txt` | 107 | `C0131109868BAFAEEA6846792B7A3A946CDA71140159DBB21155F51B157E77B7` | volumes de la pile de travail |
| `stack-networks.txt` | 32 | `B4F319F6339538126541D7D30FCCE3F6D064654C3202114A021E201C0FC3814B` | réseaux de la pile de travail |
| `code-diali-test-containers.txt` | 351 | `379C7E1DEEAA251A0155D417062DDC36DBF51B4133A0E9575274A4346CB4E5B1` | **référence** `code-diali-test` (IDs, `CreatedAt`) — base de la comparaison d'isolation |
| `code-diali-test-volumes.txt` | 95 | `DB6C738839C389D257BA6A66F4DCABD8EC787A41C6CE64A989A1B19C9D37A7BB` | **référence** des volumes `code-diali-test` |

### 4.3 Artefacts de sauvegarde et de restauration (`%TEMP%\c21-e6-ops\`, 21 fichiers / 556 445 o)

| Artefact | Taille | SHA-256 | Objet |
|---|---:|---|---|
| `backups\db-20261123T163117Z-1.dump` | 178 814 | `96D5F4E6DDEC809DB2BDBDFA2A64AD73F9E6C6972222E17B4150E8B9E50C78EA` | dump de sauvegarde (source de la restauration) |
| `backups\files-20261123T163117Z-1.tar.gz` | 2 117 | `EADAFBEFF133C228C7B58C261357ED256CE28DB39CB1B9290093718BC4BE0386` | archive des fichiers persistants |
| `backups\files-20261123T163117Z-1.txt` | 606 | `E2EA5D4DB0236B3CAD7CD35650AFAB3559941408FF3CB84CC488EAC2C6A802E5` | listing des fichiers archivés |
| `backups\files-rel-20261123T163117Z-1.txt` | 441 | `1B69D0FF2DE7C1D615FDBB5D12753D110335C7C3FCEA1A0A17F7AF023178B9B0` | listing **relatif** (chemins bornés) |
| `backups\pre-migrate-20261123T162342Z-1.dump` | 178 731 | `64C9291857FA6AED33F5C80A56BA7612231EFEE6AF429A3165E7CB2BBB5C9A63` | dump **pré-migration** (mode 0600) |
| `backups\SHA256SUMS-20261123T163117Z-1.txt` | 191 | `99169C830435759ABD7D51A87C373DB45D173A67D2C2157FFD708B9F34417F97` | manifeste du job `backup` (basenames) |
| `restore\db-20261123T163117Z-1.dump` | 178 814 | `96D5F4E6DDEC809DB2BDBDFA2A64AD73F9E6C6972222E17B4150E8B9E50C78EA` | copie du dump source (identique) |
| `restore\files-20261123T163117Z-1.tar.gz` | 2 117 | `EADAFBEFF133C228C7B58C261357ED256CE28DB39CB1B9290093718BC4BE0386` | copie de l'archive (identique) |
| `restore\SHA256SUMS-20261123T163117Z-1.txt` | 191 | `99169C830435759ABD7D51A87C373DB45D173A67D2C2157FFD708B9F34417F97` | manifeste au moment du restore (identique) |
| `restore\pre-restore-20261123T164032Z-1.dump` | 889 | `0F2658AFC7234C13E173C957ED34E9FAEBCC4B68B5773311AB7D656BF5119D99` | dump **pré-restauration** (base cible vierge : quasi vide) |
| `restore\target\public\branding\logo-33c59897abccca7c.png` | 70 | `C414CD0E204DE974F73753C7E28D7638E7B3691BB8B1A2BAB6B25BB7FED7CE77` | logo restauré (fichier **restauré**, 70 o) |
| `restore\target\public\branding\logo-b0bbbc91e45365a6.png` | 70 | `C414CD0E204DE974F73753C7E28D7638E7B3691BB8B1A2BAB6B25BB7FED7CE77` | idem |
| `restore\target\public\branding\logo-e55743ce93ebb14a.png` | 70 | `C414CD0E204DE974F73753C7E28D7638E7B3691BB8B1A2BAB6B25BB7FED7CE77` | idem |
| `restore\target\public\branding\e4-probe.txt` | 22 | `C8060B939756FB27B8D59DF9EB8A2EB056580BF279A35DB2683F6326A4A8DDF0` | sonde E4 restaurée (présence = archive cohérente) |
| `restore\target\storage\invoices\e4-invoice-0001.pdf` | 6 524 | `3264AF764A0432FF0A642965EA013D9191EA7A6F33B7BEECE0904E20499F3945` | facture de test restaurée |
| `restore\target\storage\invoices\e5-invoice-0001.pdf` | 6 524 | `1B095D5AB843984D18C298156BBC521598BCD4C324FCF4E129874116F9C2D8B9` | facture de test restaurée (E5) |
| `restore\target\storage\invoices\e4-probe.txt` | 22 | `D98DAB80AB3EA568EC91DA80E22E64ED60E524186656C408492CC7AE9D9F4810` | sonde E4 (stockage) |
| `restore\target\storage\wallet-proofs\e4-probe.txt` | 22 | `B606B6D23C39E5DAF6F7EE74FA4DEEA03C4D32D71DA4F05DD690CB8ACA5994E6` | sonde E4 (wallet-proofs) |
| `restore\target\storage\wallet-proofs\proof-01c148f03b25d018.png` | 70 | `C414CD0E204DE974F73753C7E28D7638E7B3691BB8B1A2BAB6B25BB7FED7CE77` | preuve de portefeuille restaurée |
| `restore\target\storage\wallet-proofs\proof-201e81d52c077d71.png` | 70 | `C414CD0E204DE974F73753C7E28D7638E7B3691BB8B1A2BAB6B25BB7FED7CE77` | idem |
| `restore\target\storage\wallet-proofs\proof-f2da50b39b926aff.png` | 70 | `C414CD0E204DE974F73753C7E28D7638E7B3691BB8B1A2BAB6B25BB7FED7CE77` | idem |

> Les trois empreintes `C414CD0E…` sont **identiques** : les fichiers de 70 o
> restore ont le même contenu (fichiers de test de faible volume) — l'unicité
> des noms reste le critère discriminant.

## 5. Empreintes des livrables techniques de la campagne

| Fichier | SHA-256 | État au 2026-11-23 |
|---|---|---|
| `deploy/docker-compose.yml` | `A9E06DA26AD7D904727A42AE40A08CD5ED64DA099106C41C601AB95361770751` | E6 — **non commité**, inchangé par E7 |
| `deploy/docker-compose.ops.yml` | `312C0A417020CF1FF344E4531C8EE096C4C3D7BBDA3FC0A692E3638CCB40674A` | E6 — **non commité**, inchangé par E7 |
| `deploy/scripts/restore.sh` | `6666B692133B12958317D7BDC530C690C35BDDD7D2ABEB14AFD06C0B2A917975` | E6 — **non commité**, inchangé par E7 |
| `deploy/scripts/volumes-init.sh` | `5988278A5BDB821B6F56E70AC468CC10BF40BEA18458B3AD031A755E5B5126D1` | E6 — **non commité** (nouveau), inchangé par E7 |
| `…-preservation\PRES\RAPPORT-FINAL-C2.1-ASSAINISSEMENT.md` | `3C335C97A4237C5CF10A3E2A8D56656692E07B9295F17E147FE27FEE2F0655F7` | **immuable — inchangé** |
| `…-preservation\PRES\RAPPORT-FINAL-C2.1-ASSAINISSEMENT.md.sha256` | sidecar conforme (103 o) | **immuable — inchangé** |

Empreintes des **livrables documentaires E7** : voir §9.4 du document de
consolidation (elles ne peuvent être calculées qu'après écriture des documents
eux-mêmes).

## 6. Contrôle de conservation (recontrôlé en E7, lecture seule)

| Cible | Référence | Résultat E7 |
|---|---|---|
| `code-diali-test` | `checkpoint-A\code-diali-test-containers.txt` / `-volumes.txt` (§4.2) | IDs, `CreatedAt` et volumes **strictement identiques** |
| DevNext (`iCode-Host-DevNext`) | HEAD `bd9ec0d3ba33d0600ded1a8a0019e6f1b1d2727a` | **inchangé** (82 entrées de statut) |
| Recovery (`iCode-Host-DevNext-recovery`) | 6 170 fichiers / 57 614 808 o | **inchangé** |
| Rapport final C2.1 + sidecar | §1.1 | **inchangés** (sidecar conforme) |
| Corpus de préservation | 326 fichiers / 8 040 231 o | **inchangé** |
| Pile `c21-hardening-check` | `checkpoint-A\stack-*.txt` (§4.2) | api / web / db `healthy`, `preflight` + `volumes-init` `Exited (0)`, 3 volumes + réseau **préservés** |
| Pile `c21-hardening-e6-init` | — | arrêtée, **3 volumes conservés** ; aucun conteneur supprimé |
| Bases jetables | — | `code_diali_restore` et `code_diali_test` existent **dans le PostgreSQL de la pile jetable** (résidu assumé, à arbitrer) |

## 7. Comment revérifier

```bash
# Empreintes d'un artefact du corpus de préservation (Git Bash / Linux)
cd "/c/Users/<user>/Documents/iCode-Host-C2.1-ASSAINI-20261121-preservation/PRES"
sha256sum -c RAPPORT-FINAL-C2.1-ASSAINISSEMENT.md.sha256

# Empreintes des artefacts E6 (Windows)
Get-FileHash -Algorithm SHA256 "<chemin>\<artefact>"
```

Toute divergence d'empreinte par rapport aux tables ci-dessus signale une
**altération** de la preuve : elle doit être constatée et traitée avant toute
utilisation de la preuve concernée.

## 8. Clôture

Index produit le **2026-11-23** au titre d'E7 (GO « Documentation et consolidation
finale R7 »). **Aucun** artefact cité n'a été modifié, déplacé ni supprimé ; les
empreintes ci-dessus constituent la référence de conservation et de
revérification. Toute preuve marquée *volatile* (`%TEMP%`) doit être **archivée**
avant purge système — action relevant d'un **GO distinct**.






