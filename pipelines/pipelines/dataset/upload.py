"""Upload an export to a private Hugging Face dataset."""

from pathlib import Path

from huggingface_hub import HfApi

CARD = Path(__file__).with_name("card.md")


def publish(export: Path, repo: str, api: HfApi | None = None) -> str:
    """Replace the dataset's files in one commit and return its address."""
    api = api or HfApi()
    api.create_repo(repo, repo_type="dataset", private=True, exist_ok=True)
    # An existing dataset keeps its visibility, and the stories are not ours to publish.
    if not api.dataset_info(repo).private:
        raise RuntimeError(f"{repo} is public: the export holds full stories, so it stays here")

    card = CARD.read_text("utf-8").replace("{repo}", repo)
    (export / "README.md").write_text(card, "utf-8")
    commit = api.upload_folder(
        repo_id=repo,
        repo_type="dataset",
        folder_path=export,
        commit_message="Update the export",
        delete_patterns="*.parquet",
    )
    return commit.commit_url
