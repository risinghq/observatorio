#!/bin/sh
# Copies the accounts and the news to Drive and keeps the last seven days
# there. The news file holds the readings, which cost money to repeat, and the
# corrections an analyst made to the groups.
set -eu

data=$HOME/.local/share/observatorio
remote=gdrive-me:observatorio-backups
day=$(date +%Y%m%d)
work=$(mktemp -d "$data/backup.XXXXXX")
trap 'rm -rf "$work"' EXIT

for name in accounts news; do
  bun -e 'new (require("bun:sqlite").Database)(process.argv[1]).run("VACUUM INTO ?", [process.argv[2]])' \
    "$data/$name.db" "$work/$name-$day.db"
  zstd -q -T2 --rm "$work/$name-$day.db"
done
rclone copy "$work" "$remote"
rclone delete "$remote" --min-age 8d
echo "backed up $day"
