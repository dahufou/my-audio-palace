#!/usr/bin/env bash
# Installe ou met à jour le suivi financier sur Debian (machine physique, VM ou LXC).
#
#   sudo bash deploy/install.sh                     installer ou mettre à jour
#   sudo bash deploy/install.sh --mot-de-passe      changer le mot de passe
#
# Relancer le script ne touche ni aux données ni au mot de passe.
set -euo pipefail

NAME=suivi-financier
APP_DIR=/opt/$NAME
DATA_DIR=/var/lib/$NAME
CONFIG=/etc/default/$NAME
SOURCE=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Erreur : %s\n' "$*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "lancez ce script avec sudo ou en root."
command -v systemctl >/dev/null || die "systemd est nécessaire."

ask_password() {
  local first second
  while true; do
    read -rsp "Mot de passe de l'application (10 caractères minimum) : " first; echo
    read -rsp "Confirmez : " second; echo
    if [[ "$first" != "$second" ]]; then echo "Les deux saisies diffèrent."; continue; fi
    if printf '%s\n' "$first" |
      DATA_DIR=$DATA_DIR "$APP_DIR/node/bin/node" --disable-warning=ExperimentalWarning "$APP_DIR/app/server/set-password.ts"; then break; fi
  done
  chown "$NAME:$NAME" "$DATA_DIR/auth.json"
}

if [[ "${1:-}" == "--mot-de-passe" ]]; then
  [[ -d "$APP_DIR/app" ]] || die "l'application n'est pas encore installée."
  ask_password
  systemctl restart "$NAME"
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

say "Outils nécessaires"
missing=()
for tool in curl tar; do command -v "$tool" >/dev/null || missing+=("$tool"); done
[[ -e /etc/ssl/certs/ca-certificates.crt ]] || missing+=(ca-certificates)
if ((${#missing[@]})); then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${missing[@]}"
fi

# Node est installé à part, sans modifier une éventuelle version utilisée par d'autres services.
say "Node.js"
case $(uname -m) in
  x86_64) arch=x64 ;;
  aarch64) arch=arm64 ;;
  *) die "processeur non pris en charge : $(uname -m)." ;;
esac
mirror=https://nodejs.org/dist/latest-v24.x
echo "Connexion à nodejs.org…"
# Sans délai maximal, une connexion bloquée laisserait le script muet indéfiniment.
curl -fsSL --connect-timeout 15 --max-time 60 "$mirror/SHASUMS256.txt" -o "$work/sums" ||
  die "nodejs.org est injoignable depuis cette machine (réseau, DNS ou IPv6)."
archive=$(grep -oE "node-v[0-9.]+-linux-$arch\.tar\.gz" "$work/sums" | head -1) ||
  die "aucune version de Node trouvée pour $arch sur nodejs.org."
version=$(sed -E 's/^node-(v[0-9.]+)-.*/\1/' <<<"$archive")
if [[ "$("$APP_DIR/node/bin/node" -v 2>/dev/null || true)" != "$version" ]]; then
  echo "Téléchargement de Node $version (environ 55 Mo)…"
  # Abandonne si le débit reste sous 1 Ko/s pendant 30 secondes.
  curl -fL --progress-bar --connect-timeout 15 --speed-limit 1024 --speed-time 30 "$mirror/$archive" -o "$work/$archive" ||
    die "le téléchargement de Node a échoué. Relancez le script."
  (cd "$work" && grep " $archive\$" sums | sha256sum --check --quiet)
  mkdir -p "$APP_DIR" "$work/node"
  tar -xzf "$work/$archive" -C "$work/node" --strip-components=1 --no-same-owner
  rm -rf "$APP_DIR/node.new"
  mv "$work/node" "$APP_DIR/node.new"
  rm -rf "$APP_DIR/node"
  mv "$APP_DIR/node.new" "$APP_DIR/node"
fi
export PATH="$APP_DIR/node/bin:$PATH"
echo "Node $(node -v)"

say "Construction de l'application"
mkdir "$work/build"
tar -C "$SOURCE" --exclude=./node_modules --exclude=./dist --exclude=./data --exclude=./.git -cf - . |
  tar -C "$work/build" --no-same-owner -xf -
(cd "$work/build" && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent)

say "Installation"
id "$NAME" &>/dev/null || useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$NAME"
install -d -m 700 -o "$NAME" -g "$NAME" "$DATA_DIR"
rm -rf "$APP_DIR/app.new"
mkdir -p "$APP_DIR/app.new/src"
cp -r "$work/build/dist" "$work/build/server" "$work/build/package.json" "$APP_DIR/app.new/"
cp -r "$work/build/src/lib" "$APP_DIR/app.new/src/"
chmod -R a+rX "$APP_DIR"
rm -rf "$APP_DIR/app"
mv "$APP_DIR/app.new" "$APP_DIR/app"

if [[ ! -e "$CONFIG" ]]; then
  cat >"$CONFIG" <<EOF
PORT=8420
# 0.0.0.0 : accessible depuis tout le réseau local.
HOST=0.0.0.0
# Dossier des copies quotidiennes, à placer si possible sur un autre disque.
# Il doit être accessible en écriture à l'utilisateur $NAME.
BACKUP_DIR=$DATA_DIR/sauvegardes
EOF
fi

cat >"/etc/systemd/system/$NAME.service" <<EOF
[Unit]
Description=Suivi financier
After=network.target

[Service]
User=$NAME
Group=$NAME
Environment=NODE_ENV=production DATA_DIR=$DATA_DIR
EnvironmentFile=$CONFIG
ExecStart=$APP_DIR/node/bin/node --disable-warning=ExperimentalWarning $APP_DIR/app/server/main.ts
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

[[ -e "$DATA_DIR/auth.json" ]] || ask_password

systemctl daemon-reload
systemctl enable --quiet "$NAME"
systemctl restart "$NAME"

port=$(. "$CONFIG" && echo "$PORT")
for _ in {1..20}; do
  if curl -fs --noproxy '*' -o /dev/null "http://127.0.0.1:$port/"; then
    say "C'est prêt : http://$(hostname -I | awk '{print $1}'):$port"
    exit 0
  fi
  sleep 0.5
done
die "le service ne répond pas. Consultez : journalctl -u $NAME -n 50"
