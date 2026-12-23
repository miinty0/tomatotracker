import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import Mock, patch

# No live network requests or external packages needed for mode-selection tests.
with patch.dict(sys.modules, {
    "requests": types.SimpleNamespace(Session=Mock, Response=object),
    "bs4": types.SimpleNamespace(BeautifulSoup=Mock),
}):
    spec = importlib.util.spec_from_file_location(
        "scraper", Path(__file__).resolve().parents[1] / "scripts" / "scraper.py")
    scraper = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(scraper)


class ScrapeModesTest(unittest.TestCase):
    def run_mode(self, args, retries):
        waiting = [
            {"fanqie_id": "wait-retry", "status": "Tạm dừng", "current_chapters": 1},
            {"fanqie_id": "wait-other", "status": "连载中"},
        ]
        uploading = [
            {"fanqie_id": "new-retry", "vi_title": None, "current_chapters": 3},
            {"fanqie_id": "new-fail", "vi_title": ""},
            {"fanqie_id": "new-ok", "vi_title": None, "wiki_id": "wiki"},
            {"fanqie_id": "old-retry", "vi_title": "Old", "status": "已完结"},
            {"fanqie_id": "old-other", "vi_title": "Other", "status": "连载中"},
        ]
        def scrape(bid):
            if bid == "new-fail":
                return None
            return {"current_chapters": 12, "status": "连载中", "last_updated": "2026-12-23"}
        with tempfile.TemporaryDirectory() as directory:
            cwd = os.getcwd()
            try:
                os.chdir(directory)
                for path, data in [("waiting_list.json", waiting),
                                   ("uploading_list.json", uploading),
                                   ("retry_list.json", retries)]:
                    scraper.save_json(path, data)
                with patch.object(sys, "argv", ["scraper.py", *args]), \
                     patch.object(scraper, "scrape_fanqie", side_effect=scrape) as fetch, \
                     patch.object(scraper, "scrape_wiki", return_value={"vi_title": "New title"}), \
                     patch.object(scraper.time, "sleep"):
                    scraper.main()
                return ([c.args[0] for c in fetch.call_args_list],
                        scraper.load_json("retry_list.json"),
                        scraper.load_json("waiting_list.json"),
                        scraper.load_json("uploading_list.json"))
            finally:
                os.chdir(cwd)

    def test_new_retry_union(self):
        calls, retries, waiting, uploading = self.run_mode(
            ["--mode", "new-retry"],
            ["wait-retry", "new-retry", "old-retry", "missing", "new-retry"])
        self.assertCountEqual(calls, ["wait-retry", "new-retry", "old-retry", "new-fail", "new-ok"])
        self.assertEqual(set(calls[:3]), {"wait-retry", "new-retry", "old-retry"})
        self.assertEqual(retries, ["new-fail"])
        self.assertEqual(waiting[0]["status"], "Tạm dừng")
        self.assertEqual(waiting[0]["current_chapters"], 12)
        self.assertNotIn("current_chapters", waiting[1])
        self.assertEqual(uploading[0]["current_chapters"], 3)
        self.assertEqual(uploading[0]["fanqie_chapters"], 12)
        self.assertEqual(uploading[2]["vi_title"], "New title")
        self.assertNotIn("fanqie_chapters", uploading[4])

    def test_empty_retry_queue(self):
        calls, retries, _, _ = self.run_mode(["--mode", "new-retry"], [])
        self.assertCountEqual(calls, ["new-retry", "new-fail", "new-ok"])
        self.assertEqual(retries, ["new-fail"])

    def test_existing_new_only_mode(self):
        calls, retries, _, _ = self.run_mode(
            ["--mode", "new-only"], ["wait-retry", "new-retry", "old-retry"])
        self.assertCountEqual(calls, ["new-retry", "new-fail", "new-ok"])
        self.assertCountEqual(retries, ["wait-retry", "old-retry", "new-fail"])

    def test_existing_retry_only_mode(self):
        calls, retries, _, _ = self.run_mode(
            ["--retry-only"], ["wait-retry", "old-retry"])
        self.assertCountEqual(calls, ["wait-retry", "old-retry"])
        self.assertEqual(retries, [])


if __name__ == "__main__":
    unittest.main()
