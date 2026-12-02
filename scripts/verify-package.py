"""Verify runtime image delivery and bundled browser/request/response scripts."""
from pathlib import Path

import yaml


def verify(project: Path, require_delivery: bool = True) -> None:
    manifest = yaml.safe_load((project / "lzc-manifest.yml").read_text())
    if require_delivery:
        for name, service in manifest["services"].items():
            image = service["image"]
            if not image.startswith("registry.lazycat.cloud/"):
                raise ValueError(f"Copy the {name} image to the LazyCat registry before packaging: {image}")

    content = (project / "content").resolve()
    prefix = "file:///lzcapp/pkg/content/"
    for inject in manifest["application"]["injects"]:
        for action in inject["do"]:
            source = action["src"]
            if not source.startswith(prefix):
                raise ValueError(f"Expected a packaged inject script: {source}")
            path = (content / source.removeprefix(prefix)).resolve()
            if not path.is_relative_to(content) or not path.is_file():
                raise ValueError(f"Missing packaged inject script: {source}")


if __name__ == "__main__":
    verify(Path(__file__).resolve().parents[1])
