# RAPPORT E2.12 — DIAGNOSTIC DE LA SESSION ADMINISTRATEUR (redirection /auth)

| | |
|---|---|
| **Date** | 2026-11-07 |
| **VPS test** | 203.0.113.22 — stack `code-diali-test-vps` (API 3111 / Web 3112 / PG interne) |
| **Source** | bd9ec0d3… (déployé) — **aucune modification effectuée** |

## CAUSE EXACTE IDENTIFIÉE ✔

**Le cookie de refresh est émis avec l'attribut `Secure` sur une connexion HTTP (non-HTTPS) — les navigateurs rejettent ce cookie — le mécanisme de session Web (refresh httpOnly) ne peut jamais s'initialiser en HTTP.**

### Séquence prouvée (reproduction HTTP réelle via le Web 3112)
1. `POST http://203.0.113.22:3112/api/auth/login` (credentials ADMIN) → **201** + accessToken dans le corps + **`Set-Cookie: ihp_refresh=<token>; Max-Age=2592000; Path=/; HttpOnly; Secure`** ← **`Secure` présent**.
2. Navigateur HTTP : **le cookie `Secure` est REJETÉ** (norme : un cookie Secure reçu sur HTTP est ignoré par Chrome/Firefox/Edge).
3. L'application navigue vers `/manager` avec l'access token **en mémoire** → la page apparaît un instant ✔.
4. La première requête authentifiée suivante appelle `getAccessToken()` (apps/web/src/lib/api.ts:63) → `POST /api/auth/refresh` avec `credentials: 'include'` → **aucun cookie ihp_refresh** → l'API ne peut pas minter → réponse sans accessToken (design « Never 401s the app ») → `apiJson` envoie la requête **sans Bearer** → l'API répond **401** → l'app déconnecte → **redirection `/auth`** ✔.

### Preuves mesurées (HTTP réel via le proxy Web)
| Requête (via 3112, proxy → API) | Résultat | Interprétation |
|---|---|---|
| `POST /api/auth/login` | **201** + `Set-Cookie: ihp_refresh=…; HttpOnly; Secure` + accessToken dans le corps | Le login fonctionne ; le cookie porte `Secure` |
| `POST /api/auth/refresh` (avec la session contenant le cookie si stocké) | **401** | Le cookie `Secure` n'est pas envoyé en HTTP → refresh impossible |
| `GET /api/users/me` **avec Bearer** (token du corps login) | **200, role=ADMIN** | **Le proxy Web transmet parfaitement le token et l'API fonctionne** — le backend n'est PAS en cause |
| `GET /api/users/me` sans token | 401 | Protection effective ✔ |

### Fichiers et emplacements concernés
- `apps/api/src/auth/auth.controller.ts:219-224` : `const isProduction = …` ; `secure: isProduction` — le cookie est `Secure` dès que `NODE_ENV=production`, **sans tenir compte du protocole réel de la requête**.
- `docker-compose.yml` (x-api-env) : `NODE_ENV: production` sur le VPS de test → `isProduction=true`.
- `apps/web/src/lib/api.ts:44-49, 63-67` : `rawMintAccessToken()` → `POST /api/auth/refresh` `credentials:'include'` — dépend du cookie httpOnly.
- ADR-015 : access token **jamais stocké** (mémoire) — la session dépend donc **entièrement** du cookie refresh httpOnly.

### Pourquoi le login API direct (3111) fonctionne
Le login direct (curl/PS) ne dépend d'aucun cookie : l'access token est dans le corps. Le problème n'apparaît **qu'avec le navigateur** car le Web repose sur le cookie refresh httpOnly pour minter les access tokens.

## CORRECTION RECOMMANDÉE (à valider sous GO — non appliquée)
**Option recommandée (production-correcte)** : servir le Web/API en **HTTPS** sur le VPS de test (Caddy inverseur + certificat — le proxy Caddyfile de `deploy/` existe) → les cookies `Secure` fonctionnent, **aucun changement de code**. C'est aussi la configuration qui reproduira fidèlement la production (cookies Secure + TRUST_PROXY).
**Option minimale (code, si HTTPS impossible en test)** : rendre `secure` conditionnel au protocole réel : `secure: isProduction && (req.secure || req.headers['x-forwarded-proto'] === 'https')` (avec `TRUST_PROXY=uniquelocal` déjà configuré) — le cookie devient non-Secure en HTTP pur, **uniquement en test** ; en production derrière Coolify (HTTPS), il reste Secure.
**Option alternative (déconseillée)** : désactiver `Secure` en test via une variable dédiée — plus de surface d'erreur.

## RISQUES ET TESTS DE NON-RÉGRESSION
- L'option « conditionnelle au protocole » doit être accompagnée d'un test : cookie Secure requis si requête HTTPS, non-Secure si HTTP (en test) — jamais de régression sur la production (HTTPS).
- L'option HTTPS ne change aucun code : vérifier le login navigateur, le refresh, et la persistance de session après reboot.
- Les secrets de test du VPS ont été affichés dans une sortie de diagnostic (`docker inspect` NODE_ENV/DB URL) — ils sont propres à ce VPS de test ; recommander leur régénération avant toute réutilisation.

## POINTS NON VÉRIFIÉS
- Comportement réel d'un navigateur (la preuve HTTP ci-dessus reproduit fidèlement les règles SameSite/Secure ; un test Playwright confirmera après correction).
- Le rendu de `/manager` côté navigateur avec le token en mémoire (le 200 HTTP de `/manager` ne prouve pas la session — correctement ignoré conformément à la consigne).
