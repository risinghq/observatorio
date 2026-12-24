# Deploy

The app runs on one host as systemd user services, and a Cloudflare tunnel
connects it to <https://observatorio.rising.sh>. `deploy/` holds every unit.

| Unit                     | What it runs                                      |
| ------------------------ | ------------------------------------------------- |
| `observatorio-web`       | The API and the web, on port 8790                 |
| `observatorio-tunnel`    | The tunnel to that port                           |
| `observatorio-news`      | The collector                                     |
| `observatorio-incidents` | The reader and the acts                           |
| `observatorio-deploy`    | `deploy/deploy.sh`, every five minutes            |
| `observatorio-series`    | The crime report files, on the 20th of each month |
| `observatorio-dataset`   | The private Hugging Face dataset, on Mondays      |
| `observatorio-backup`    | `deploy/backup.sh`, daily                         |

`deploy.sh` compares the host with `master`. When they differ it pulls, builds,
installs the units and restarts the services. To see why a deploy failed:

```sh
journalctl --user -u observatorio-deploy -n 50
```

Everything lives in `~/.local/share/observatorio`: the clone in `repo`, the
files `news.db`, `pages.db` and `accounts.db`, and the folder `series`.

## Set up a host

1. Install `mise`, `uv`, `zstd` and the `devin` CLI, or the CLI of
   [another reader](news.md#running-it). Install `bun`, `cloudflared` and
   `rclone` with `mise use -g`.
2. Clone the repository to `~/.local/share/observatorio/repo`.
3. Restore the files from a backup, or start without them.
4. Write `TUNNEL_TOKEN=...` to `~/.config/observatorio/prod.env`, mode 600.
5. Run `loginctl enable-linger`, then `repo/deploy/deploy.sh`.
6. Run `systemctl --user start observatorio-series` for the official reports.
7. Run `hf auth login` with an account that can write to the dataset.

## Share the data

`observatorio-dataset` exports the news file and replaces the files of the
dataset that its service file names. It refuses a public one, because the export
holds full stories. `pipelines/pipelines/dataset/card.md` is the dataset's page
and describes its columns.

To export without uploading:

```sh
cd pipelines
uv run python -m pipelines.dataset ../app/news.db --out ../../export
```

## Give someone access

An admin does it on the Usuarios page. The first admin gets a link from the
host:

```sh
cd ~/.local/share/observatorio/repo/app
DB_PATH=~/.local/share/observatorio/accounts.db \
  SITE_ORIGIN=https://observatorio.rising.sh \
  bun scripts/invite.ts ana@dominio.pe admin
```

## Restore a backup

The Drive folder `observatorio-backups` keeps:

- `accounts` and `readings`, daily, for seven days. `readings` holds the
  incidents, the groups, which incidents tell one crime, and which story each
  reading came from.
- `news` and `pages`, the whole files, from the last two Sundays. `pages` holds
  about 10 GB. The collector can fetch later pages again, except those an outlet
  removed.

```sh
cd ~/.local/share/observatorio
rclone copy gdrive-me:observatorio-backups/accounts-20261222.db.zst .
systemctl --user stop observatorio-web
rm -f accounts.db-wal accounts.db-shm
zstd -d --force accounts-20261222.db.zst -o accounts.db
systemctl --user start observatorio-web
```

For `news`, stop `observatorio-news` and `observatorio-incidents` too. Then copy
the tables of a newer `readings` file over its own.
