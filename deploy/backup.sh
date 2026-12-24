#!/bin/sh
# Copies the accounts and the readings to Drive every day, and the whole news and
# pages files on Sundays: those copies keep the disk busy for minutes, and the
# outlets still have most stories. The readings cost quota to repeat, and they
# come with the corrections an analyst made to the groups and the cases.
set -eu

data=$HOME/.local/share/observatorio
remote=gdrive-me:observatorio-backups
day=$(date +%Y%m%d)
work=$(mktemp -d "$data/backup.XXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' INT TERM

whole() {
  bun -e 'new (require("bun:sqlite").Database)(process.argv[1]).run("VACUUM INTO ?", [process.argv[2]])' \
    "$data/$1.db" "$work/$1-$day.db"
}

whole accounts
bun "$(dirname "$0")/backup-readings.ts" "$data/news.db" "$work/readings-$day.db"
if [ "$(date +%u)" = 7 ]; then
  whole news
  whole pages
fi
for file in "$work"/*.db; do zstd -q -T2 --rm "$file"; done

rclone copy "$work" "$remote"
rclone delete "$remote" --min-age 8d --exclude '{news,pages}-*'
rclone delete "$remote" --min-age 15d
echo "backed up $day"
