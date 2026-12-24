"""Export the news file and upload it: uv run python -m pipelines.dataset NEWS_DB [--repo OWNER/NAME].

Without --repo nothing leaves the host. The upload uses the login of the `hf` CLI.
"""

import argparse
import tempfile
from pathlib import Path

from pipelines.dataset import tables, upload


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("news", type=Path, help="the news file, news.db")
    parser.add_argument("--repo", help="private Hugging Face dataset, OWNER/NAME")
    parser.add_argument("--out", type=Path, help="keep the files in this new folder")
    args = parser.parse_args()

    # The work file and the export take a few GB, too much for a /tmp in memory.
    with tempfile.TemporaryDirectory(dir=args.news.parent, prefix="dataset-") as work:
        out = args.out or Path(work) / "export"
        rows = tables.export(args.news, out)
        for name, count in rows.items():
            print(f"{name}: {count} rows")

        if args.repo:
            print(upload.publish(out, args.repo))


if __name__ == "__main__":
    main()
