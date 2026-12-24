#!/bin/sh
# Brings this host to origin/master: observatorio-deploy.timer runs it. The
# commit is recorded only after the restart, so a deploy that fails is tried
# again on the next run.
set -eu

data=$HOME/.local/share/observatorio
cd "$(dirname "$0")/.."

git fetch -q origin master
target=$(git rev-parse origin/master)
deployed=$(cat "$data/deployed" 2>/dev/null || true)
[ "$deployed" = "$target" ] && exit 0

git reset -q --hard origin/master
(cd app && bun install --frozen-lockfile && bun run build)

for unit in deploy/*.service deploy/*.timer; do
  install -m 644 "$unit" "$HOME/.config/systemd/user/"
done
systemctl --user daemon-reload
systemctl --user enable -q --now observatorio-deploy.timer \
  observatorio-series.timer observatorio-dataset.timer \
  observatorio-backup.timer observatorio-tunnel.service
systemctl --user enable -q observatorio-web.service \
  observatorio-news.service observatorio-incidents.service
systemctl --user restart observatorio-web.service \
  observatorio-news.service observatorio-incidents.service

echo "$target" > "$data/deployed"
echo "deployed $target"
