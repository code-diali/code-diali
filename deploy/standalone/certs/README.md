# Certificats TLS « custom » (mode autonome, VPS dédié)

Ce répertoire est monté dans le conteneur `cdiali-edge` en lecture seule
(`/certs`). Il est utilisé **uniquement** lorsque `EDGE_TLS_MODE=custom`.

Fichiers attendus (noms imposés par `deploy/standalone/edge-entrypoint.sh`) :

- `fullchain.pem` — certificat + chaîne intermédiaire ;
- `privkey.pem` — clé privée correspondante.

Les fichiers `*.pem`, `*.key` et `*.crt` sont **ignorés par Git** (voir
`.gitignore`) : ne versionnez jamais une clé privée.

```bash
# exemple (Let's Encrypt via certbot, ou certificat de votre autorité)
sudo install -m 0644 fullchain.pem /chemin/vers/deploy/standalone/certs/fullchain.pem
sudo install -m 0600 privkey.pem   /chemin/vers/deploy/standalone/certs/privkey.pem
```

Puis redémarrez l'edge :

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.standalone.yml \
  --profile standalone up -d cdiali-edge
```

## Alternatives

| Mode            | Certificat                                  | Prérequis                                        |
| --------------- | ------------------------------------------- | ------------------------------------------------ |
| `internal`      | auto-signé (autorité interne Caddy)         | aucun — le navigateur affichera un avertissement |
| `acme`          | public (Let's Encrypt / ZeroSSL)            | nom de domaine + DNS + ports 80/443 joignables    |
| `custom`        | fourni par l'opérateur                      | fichiers dans ce répertoire                       |

Une **IP nue ne peut pas** obtenir de certificat public : ce n'est pas une
limite de l'implémentation mais une règle des autorités de certification.
Avec `EDGE_TLS_MODE=internal`, le service fonctionne malgré tout (HTTPS
valide côté protocole, certificat non reconnu par les navigateurs).
