import hashlib
import re
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
import unittest

import yaml


ROOT = Path(__file__).resolve().parents[1]
verify = run_path(str(ROOT / "scripts" / "verify-package.py"))["verify"]


class PackagingTests(unittest.TestCase):
    def test_script_sources_are_packaged(self):
        verify(ROOT, require_delivery=False)

    def test_build_rejects_an_uncopied_upstream_image(self):
        with TemporaryDirectory() as directory:
            project = Path(directory)
            manifest = {"services": {"octop": {"image": "ghcr.io/tencentcloud/octop:1.0.2"}}}
            (project / "lzc-manifest.yml").write_text(yaml.safe_dump(manifest))
            with self.assertRaisesRegex(ValueError, "LazyCat registry"):
                verify(project)

    def test_build_rejects_an_extra_service_with_an_external_image(self):
        with TemporaryDirectory() as directory:
            project = Path(directory)
            manifest = {
                "services": {
                    "octop": {"image": "registry.lazycat.cloud/peter/octop:verified"},
                    "extra": {"image": "example.org/extra:latest"},
                },
                "application": {"injects": []},
            }
            (project / "lzc-manifest.yml").write_text(yaml.safe_dump(manifest))
            with self.assertRaisesRegex(ValueError, "extra"):
                verify(project)

    def test_only_stable_octop_tags_match(self):
        config = yaml.safe_load((ROOT / "lazycat-action.yml").read_text())
        pattern = config["source"]["select"]["tag_regex"]
        self.assertIsNotNone(re.fullmatch(pattern, "v1.0.2"))
        for prerelease in ("v1.0.3b8", "v1.1.0-rc.1"):
            with self.subTest(tag=prerelease):
                self.assertIsNone(re.fullmatch(pattern, prerelease))

    def test_icon_matches_the_original_store_package(self):
        checksum = hashlib.sha256((ROOT / "icon.png").read_bytes()).hexdigest()
        self.assertEqual(checksum, "0b6ba255b170c3efa5eca890a2740086f07e5482a0f319a0984f612ebc590080")
