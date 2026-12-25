# Serveur relais Cops (jeu en ligne / 4G)

En 4G, deux téléphones ne peuvent pas se joindre directement : ce petit serveur les met en relation et
fait passer leurs messages. Il ne calcule rien du jeu (l'hôte fait tout, comme en LAN) et consomme très peu.

Dans le jeu : menu **EN LIGNE**, le jeu se connecte seul au serveur intégré. Son adresse n'est jamais
affichée : c'est `G.Lobby.srv` dans `www/js/lobby.js` (actuellement `wss://cops-woam.duckdns.org:30443`).
Changer de serveur = modifier cette ligne puis publier un nouvel APK. Ensuite, au choix :
- **Joueurs connectés** : touche un joueur libre pour le **DÉFIER** ; il accepte ou refuse.
- **Code de partie** : **CRÉER UN CODE** (4 lettres) et donne-le à ton ami, qui le tape puis **REJOINDRE**.

## 1. Installer sur le Raspberry Pi

Raspberry Pi OS (Bookworm) fournit Node.js 18, suffisant.

```bash
sudo apt update && sudo apt install -y nodejs npm git
git clone https://github.com/woam-wooaam/Cops.git
cd Cops/server
npm install --omit=dev
node relay.js            # test : « Cops relais à l'écoute sur le port 8787 »
```

Vérifie depuis un autre appareil du même wifi : `http://IP-DU-PI:8787/` affiche « Cops relais OK ».

## Variante conteneur (Docker) — tout-en-un

Remplace les étapes 1 à 3 : relais + HTTPS (Caddy) + mise à jour DuckDNS, redémarrage automatique.
Prérequis : sous-domaine DuckDNS créé et ports `HTTP_PORT`/`HTTPS_PORT` (TCP, défaut **80/443**) de la box
redirigés vers le Pi, même numéro dehors et dedans.

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER && newgrp docker
git clone https://github.com/woam-wooaam/Cops.git
cd Cops/server
cp .env.example .env && nano .env        # DOMAIN, DUCKDNS_SUBDOMAIN, DUCKDNS_TOKEN, HTTP_PORT, HTTPS_PORT
docker compose up -d --build
docker compose logs -f relay caddy       # Ctrl+C pour quitter
```

Test : `https://TON-DOMAINE/` affiche « Cops relais OK ». Adresse à mettre dans `G.Lobby.srv` : `wss://TON-DOMAINE`.

Le certificat HTTPS est obtenu par **défi DNS DuckDNS** (module `caddy-dns/duckdns`, voir `Dockerfile.caddy`) :
aucun port n'a besoin d'être ouvert pour l'obtenir ou le renouveler. On peut donc prendre d'autres ports
que 80/443, par exemple si la box les réserve déjà à une autre machine :

```bash
# .env
HTTP_PORT=30080
HTTPS_PORT=30443
```

Test : `https://TON-DOMAINE:30443/`. Adresse à mettre dans `G.Lobby.srv` : `wss://TON-DOMAINE:30443`.

Sans redirection de port (adresse qui change à chaque redémarrage) :

```bash
docker compose --profile tunnel up -d --build relay tunnel
docker compose logs tunnel | grep trycloudflare
```

Mise à jour : `git pull && docker compose up -d --build` (sans Docker : `git pull && sudo systemctl restart cops-relais`).
**À refaire pour les parties à 3 et 4 joueurs** : un ancien serveur répond « Cette partie est complète » au 3e joueur.

## 2. Démarrage automatique (systemd)

```bash
sudo tee /etc/systemd/system/cops-relais.service >/dev/null <<'EOF'
[Unit]
Description=Cops relais
After=network-online.target
Wants=network-online.target

[Service]
User=pi
WorkingDirectory=/home/pi/Cops/server
ExecStart=/usr/bin/node relay.js
Restart=always
Environment=PORT=8787

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl enable --now cops-relais
journalctl -u cops-relais -f     # journal en direct
```

(Remplace `pi` et `/home/pi` par ton utilisateur si besoin.)

## 3. Rendre le serveur accessible depuis Internet, en HTTPS

L'application Android exige une connexion sécurisée (**wss://**). Deux méthodes :

### A. Nom de domaine gratuit DuckDNS + Caddy (adresse fixe, recommandé)

1. Crée un sous-domaine sur <https://www.duckdns.org> (ex. `cops-woam.duckdns.org`) et installe leur
   script de mise à jour de l'IP (page « install » du site, section Raspberry Pi / cron).
2. Sur ta box internet : redirige les ports **80** et **443** (TCP) vers l'IP locale du Pi.
3. Installe Caddy, qui obtient et renouvelle seul le certificat HTTPS :

   ```bash
   sudo apt install -y caddy
   sudo tee /etc/caddy/Caddyfile >/dev/null <<'EOF'
   cops-woam.duckdns.org {
       reverse_proxy localhost:8787
   }
   EOF
   sudo systemctl reload caddy
   ```

4. Adresse à mettre dans `G.Lobby.srv` (`www/js/lobby.js`) : `wss://cops-woam.duckdns.org`.

### B. Cloudflare Tunnel (aucune redirection de port)

Pratique pour tester : `cloudflared tunnel --url http://localhost:8787` affiche une adresse
`https://xxxx.trycloudflare.com` (à mettre en `wss://` dans `G.Lobby.srv`). Cette adresse change à chaque redémarrage ;
pour une adresse fixe, il faut un nom de domaine géré par Cloudflare (tunnel nommé).

## Fonctionnement et limites

- Une partie reste ouverte **90 s** sans joueur : en cas de coupure 4G, l'hôte et l'invité se reconnectent seuls
  (le jeu se met en pause et reprend, jusqu'à 60 s).
- Limites anti-abus : 500 joueurs, messages de 64 Ko max, 240 messages/s par joueur.
- Port différent : `PORT=9000 node relay.js` (et adapter Caddy).
- Le serveur ne stocke rien (pas de compte, pas de base de données) ; les pseudos ne sont visibles que des joueurs connectés.
