# Documentation

Working references include plan-infrastructure.md and sql-commandes.txt. They do not override DECISIONS.md for approval status.

- [KB — Création d'app client (GitHub → Coolify)](kb-creation-apps-github.md) — architecture de création d'app, config type (Build Pack / Static Image), playbook de résolution des pannes (branche, étiquette traefik, FK subdomain, ports).
- [Jalon E2E-PRODUIT — validation réelle de bout en bout des applications hébergées](E2E-PRODUIT.md) — **jalon obligatoire avant production** (ADR-042) : 4 familles d'applications, parcours client 13 étapes, preuves vérifiables, scénarios d'échec, environnement de test, conditions de sortie. Cases : `CHECKLIST-PRODUCTION.md` §B8.
- [Rapport unique de consolidation CODE DIALI — 19/11/2026](RAPPORT-CONSOLIDATION-CODE-DIALI-20261119.md) — correctif payments, seeds Prisma, Compose/Ops, images VPS, validations, procédure reproductible et réserves de commercialisation.
- [R7 — Consolidation documentaire du durcissement C2.1 (E1 → E6) — 23/11/2026](R7-CONSOLIDATION-C2.1-ASSAINI-20261123.md) — protections API/Web (non-root, capacités, `read_only`, tmpfs, plafonds), initialisation automatique des volumes, matrice des 7 jobs Ops (UID/capacités/volumes), procédures migrate/backup/intégrité/restore, opérations automatiques vs manuelles, **réserves ouvertes**, contrôle final E7.
- [R7 — Index des preuves E1 → E6](R7-PREUVES-E1-E6-INDEX.md) — référentiel machine des preuves de la campagne : chemin absolu, taille, SHA-256 et objet prouvé de chaque artefact (conservation et revérification).
