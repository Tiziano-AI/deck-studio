"""Atomic filesystem/retry contracts using complete synthetic admission fixtures.

These bundles exercise mechanics only: their synthetic review and raster/PDF
identities do not establish real visual acceptance or actual renderer output.
"""
from __future__ import annotations

from contextlib import contextmanager, redirect_stdout, redirect_stderr
from io import StringIO
import hashlib
import json
import multiprocessing
import os
import select
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
sys.path.insert(0, str(ROOT / "skills/deck-studio/scripts"))
import release_admission as admission
import release_store as store
import package_deck_release as packager
from test_release_admission import make_release, write_json, row, synthetic_review


def concurrent_promote(stage, library, barrier, output):
    try:
        barrier.wait(timeout=30)
        result = store.promote_release(Path(stage), Path(library))
        output.put({"ok": True, "status": result["status"]})
    except Exception as error:
        output.put({"ok": False, "code": getattr(error, "code", "unexpected"), "error": str(error)})


def interrupted_promote(stage, library, after_rename):
    rename = store.os.rename
    def interrupt(source, destination):
        if after_rename:
            rename(source, destination)
        os._exit(73)
    with patch.object(store.os, "rename", side_effect=interrupt):
        store.promote_release(Path(stage), Path(library))


class AtomicPackagingTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="decks-atomic-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.library = self.root / "library"
        self.library.mkdir()
        self.policy = self.root / "policy.sqlite"
        self.policy.write_bytes(b"unrelated policy remains unchanged")
        self.addCleanup(lambda: self.assertEqual(self.policy.read_bytes(), b"unrelated policy remains unchanged"))
        self.source = self.root / "source"
        self.manifest = make_release(self.source)
        self.spec = {"source_dir": str(self.source), "deck_id": "fixture", "audience": "test",
                     "desired_action": "test", "expected_slides": 1, "release_id": "r1"}

    def stage(self, name="candidate", **changes):
        path = self.library / ".incoming" / name
        shutil.copytree(self.source, path)
        manifest = json.loads((path / "deck-manifest.json").read_text())
        manifest.update(changes)
        manifest["source"]["brief_sha256"] = hashlib.sha256(
            f"{manifest['title']}\n{manifest['audience']}\n{manifest['desired_action']}\n".encode("utf-8")
        ).hexdigest()
        write_json(path / "deck-manifest.json", manifest)
        return path, manifest

    def package(self, **changes):
        return packager.package_release(**{**self.spec, "source_dir": self.source, **changes}, library_root=self.library)

    def test_promote_only_from_immediate_owned_staging(self):
        candidate, _ = self.stage()
        for path in (self.root / "foreign/decks/fixture/r1", self.root / "foreign/.incoming/candidate",
                     self.library / "decks/fixture/r1", self.library / ".incoming/sub/candidate"):
            shutil.copytree(candidate, path)
            with self.subTest(path=path), self.assertRaises(store.ReleaseStoreError):
                store.promote_release(path, self.library)
            self.assertTrue(path.is_dir())
        (self.library / ".staging").symlink_to(self.root / "foreign/.incoming", target_is_directory=True)
        with self.assertRaises(store.ReleaseStoreError):
            store.promote_release(self.library / ".staging/candidate", self.library)
        self.assertTrue((self.root / "foreign/.incoming/candidate").is_dir())

    def test_promotion_ignores_catalog_and_unrelated_broken_subtrees(self):
        candidate, _ = self.stage()
        (self.library / "decks/blocked").mkdir(parents=True)
        catalog = self.library / "catalog.json"
        catalog.write_bytes(b"old operator file")
        with patch.object(Path, "iterdir", side_effect=PermissionError("unreadable tree")):
            result = store.promote_release(candidate, self.library)
        self.assertEqual(result["status"], "promoted")
        self.assertFalse(candidate.exists())
        self.assertTrue(admission.admit_release(self.library / "decks/fixture/r1")["ok"])
        self.assertEqual(catalog.read_bytes(), b"old operator file")

    def test_destination_cli_works_without_checkout_browser_git_or_producer(self):
        runtime = self.root / "runtime"
        runtime.mkdir()
        for name in ("release_store.py", "release_admission.py", "proof_identity.py", "pptx_inspection.py", "validate_deck.py", "delivery_profile.mjs"):
            shutil.copy2(ROOT / "skills/deck-studio/scripts" / name, runtime / name)
        candidate, _ = self.stage()
        result = subprocess.run([sys.executable, "-B", str(runtime / "release_store.py"), "promote", str(candidate),
                                 "--library-root", str(self.library), "--deck-id", "fixture", "--release-id", "r1"],
                                cwd="/", env={"PATH": os.environ["PATH"]}, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(json.loads(result.stdout)["status"], "promoted")
        self.assertEqual(result.stderr, "")
        retry = subprocess.run(result.args, cwd="/", capture_output=True, text=True)
        self.assertEqual(retry.returncode, 1)
        receipt = json.loads(retry.stdout)
        self.assertEqual(receipt["code"], "missing_staging")
        self.assertIn("may already be stored", receipt["error"])
        self.assertIn("decks/fixture/r1", receipt["error"])
        self.assertTrue(admission.admit_release(self.library / "decks/fixture/r1")["ok"])

    def test_selectable_two_review_release_cannot_enter_as_a_new_promotion(self):
        stage = self.library / ".incoming" / "old"
        make_release(stage, historical=True)
        self.assertTrue(admission.admit_release(stage)["ok"])
        with self.assertRaisesRegex(store.ReleaseStoreError, "one bound review"):
            store.promote_release(stage, self.library)
        self.assertTrue(stage.is_dir())
        self.assertFalse((self.library / "decks").exists())

    def test_required_native_pptx_is_packaged_with_exact_proof_and_no_author_source(self):
        (self.source / "author.mjs").write_text("private authoring module, never release material")
        first = self.package()
        release = self.library / "decks/fixture/r1"
        self.assertTrue(admission.admit_release(release)["ok"])
        manifest = json.loads((release / "deck-manifest.json").read_text())
        self.assertEqual(manifest["pptx"], admission.NATIVE_PPTX)
        for name in ("deck.pptx", "proof/pptx-report.json", "proof/visual-review.json", "proof/pptx/slide-01.png"):
            self.assertEqual((release / name).read_bytes(), (self.source / name).read_bytes())
        self.assertFalse((release / "author.mjs").exists())
        before = {p.relative_to(release): (p.read_bytes(), p.stat().st_ino) for p in release.rglob("*") if p.is_file()}
        retry = self.package()
        self.assertEqual((first["status"], retry["status"]), ("promoted", "already_present"))
        self.assertEqual(retry["manifest"], first["manifest"])
        self.assertEqual(before, {p.relative_to(release): (p.read_bytes(), p.stat().st_ino) for p in release.rglob("*") if p.is_file()})

    def test_missing_native_output_refuses_packaging_before_any_promotion(self):
        (self.source / "deck.pptx").unlink()
        with self.assertRaisesRegex(ValueError, "deck.pptx"):
            self.package()
        self.assertFalse((self.library / "decks").exists())

    def test_native_proof_failure_never_promotes_partial_release(self):
        (self.source / "proof/pptx/slide-01.png").write_bytes(b"changed")
        with self.assertRaises(ValueError):
            self.package()
        self.assertFalse((self.library / "decks/fixture/r1").exists())

    def test_identical_semantic_retry_does_not_rewrite_immutable_bytes(self):
        first, manifest = self.stage("first")
        store.promote_release(first, self.library)
        release = self.library / "decks/fixture/r1"
        before = {p.relative_to(release): (p.read_bytes(), p.stat().st_ino, p.stat().st_mtime_ns) for p in release.rglob("*") if p.is_file()}
        again, _ = self.stage("again")
        # Ordering/indentation are irrelevant, but every field remains equal.
        manifest["artifacts"].reverse()
        (again / "deck-manifest.json").write_text(json.dumps(manifest, sort_keys=True))
        result = store.promote_release(again, self.library)
        self.assertEqual(result["status"], "already_present")
        self.assertTrue(again.is_dir())
        self.assertEqual(before, {p.relative_to(release): (p.read_bytes(), p.stat().st_ino, p.stat().st_mtime_ns) for p in release.rglob("*") if p.is_file()})

    def test_changed_metadata_or_lineage_conflicts_even_with_identical_html(self):
        first, _ = self.stage("first")
        store.promote_release(first, self.library)
        for name, changes in (("audience", {"audience": "another audience"}),
                              ("lineage", {"source": {"generator": "deck-studio", "decks_commit": "1" * 40}})):
            candidate, _ = self.stage(name, **changes)
            with self.subTest(name=name), self.assertRaises(store.ReleaseStoreError) as raised:
                store.promote_release(candidate, self.library)
            self.assertEqual(raised.exception.code, "immutable_conflict")
            self.assertTrue(candidate.exists())

    def test_automatic_id_is_bundle_identity_not_attempt_or_artifact_order(self):
        _, manifest = self.stage()
        expected = store.automatic_release_id(manifest)
        manifest["release_id"] = "ignored-explicit-id"
        manifest["artifacts"].reverse()
        self.assertEqual(store.automatic_release_id(manifest), expected)
        for key, value in (("audience", "changed"), ("source", {"decks_commit": "2" * 40}), ("extra_metadata", {"important": True})):
            changed = {**manifest, key: value}
            self.assertNotEqual(store.automatic_release_id(changed), expected)
        changed = json.loads(json.dumps(manifest))
        changed["artifacts"][0]["sha256"] = "f" * 64
        self.assertNotEqual(store.automatic_release_id(changed), expected)

    def test_packager_automatic_retry_reuses_exact_bundle(self):
        first = self.package(release_id=None)
        second = self.package(release_id=None)
        self.assertTrue(first["manifest"]["release_id"].startswith("bundle-"))
        self.assertEqual(first["manifest"], second["manifest"])
        self.assertEqual([first["status"], second["status"]], ["promoted", "already_present"])

    def test_packaging_unions_static_served_and_proof_files_without_copying_twice(self):
        html = self.source / "deck.html"
        html.write_text(html.read_text().replace("</head>", '<link rel="stylesheet" href="style.css"></head>')
                        .replace("</section>", '<a href="other.html">More</a><a href="deck.pptx">Slides</a></section>'))
        extras = {"style.css": '@import "nested/theme.css";', "nested/theme.css": '@import "../style.css";',
                  "other.html": '<script src="nested/main.mjs"></script>', "nested/main.mjs": 'import "./data.mjs";',
                  "nested/data.mjs": "export const x = 1;", "lazy.png": "browser only", "print.png": "PDF only"}
        for name, text in extras.items():
            path = self.source / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        for name, asset in (("report.json", "lazy.png"), ("pdf-report.json", "print.png")):
            path = self.source / "proof" / name
            report = json.loads(path.read_text())
            report["source"]["files"] = [row(self.source, file) for file in ("deck.html", "style.css", asset)]
            write_json(path, report)
        synthetic_review(self.source, linked=("other.html", "nested/main.mjs", "nested/data.mjs", "nested/theme.css"))
        with patch.object(packager, "copy_file", wraps=packager.copy_file) as copy:
            result = self.package()
        names = {item["path"] for item in result["manifest"]["artifacts"]}
        self.assertEqual(names, {item["path"] for item in self.manifest["artifacts"]} | set(extras) | {"cover.png"})
        self.assertEqual(copy.call_count, len(names))
        release = self.library / "decks/fixture/r1"
        (release / "other.html").write_text("<p>Changed appendix</p>")
        manifest = result["manifest"]
        next(item for item in manifest["artifacts"] if item["path"] == "other.html").update(row(release, "other.html"))
        write_json(release / "deck-manifest.json", manifest)
        with self.assertRaisesRegex(admission.AdmissionError, "stale visual review: other.html changed"):
            admission.admit_release(release)
        missing = self.source / "nested/data.mjs"
        missing.unlink()
        for escaped in (False, True):
            if escaped:
                missing.symlink_to(self.policy)
            with self.subTest(escaped=escaped), self.assertRaisesRegex(ValueError, "nested/data.mjs"):
                self.package(release_id="other")
            self.assertFalse((self.library / "decks/fixture/other").exists())

    def test_packaging_refuses_linked_files_the_gateway_will_not_serve(self):
        html = self.source / "deck.html"
        html.write_text(html.read_text().replace("</section>", '<a href="appendix.yaml">More</a></section>'))
        (self.source / "appendix.yaml").write_text("value: 42")
        for name in ("proof/report.json", "proof/pdf-report.json"):
            path = self.source / name
            report = json.loads(path.read_bytes())
            report["source"]["files"] = [row(self.source, "deck.html")]
            write_json(path, report)
        synthetic_review(self.source, linked=("appendix.yaml",))
        with self.assertRaisesRegex(ValueError, "cannot serve.*appendix.yaml"):
            self.package()
        self.assertFalse((self.library / "decks").exists())

    def test_every_copy_failure_leaves_no_final_directory_and_cleans_only_own_staging(self):
        with patch.object(packager, "copy_file", wraps=packager.copy_file) as counter:
            self.package()
        for failure in range(1, counter.call_count + 1):
            library = self.root / f"copy-failure-{failure}"
            self.library = library
            foreign = library / ".staging/another-writer"
            foreign.mkdir(parents=True)
            (foreign / "work").write_text("do not remove")
            original, calls = packager.copy_file, []
            def interrupted(source, target):
                calls.append(target)
                if len(calls) == failure:
                    raise OSError("injected interrupted copy")
                return original(source, target)
            with self.subTest(copy=failure), patch.object(packager, "copy_file", side_effect=interrupted):
                with self.assertRaisesRegex(OSError, "interrupted copy"):
                    self.package()
            self.assertFalse((library / "decks").exists())
            self.assertEqual(list((library / ".staging").iterdir()), [foreign])
            self.assertEqual((foreign / "work").read_text(), "do not remove")

    def test_failed_copied_bundle_admission_leaves_no_release(self):
        copy = packager.copy_file
        def corrupt(source, target):
            copy(source, target)
            if target.name == "deck.html":
                target.write_bytes(b"changed in transit")
        with patch.object(packager, "copy_file", side_effect=corrupt):
            with self.assertRaisesRegex(ValueError, "stale proof identity"):
                self.package()
        self.assertFalse((self.library / "decks").exists())
        self.assertEqual(list((self.library / ".staging").iterdir()), [])

    def test_promotion_failure_preserves_staging_without_partial_release(self):
        candidate, _ = self.stage()
        with patch.object(store.os, "rename", side_effect=OSError("injected rename failure")):
            with self.assertRaisesRegex(OSError, "rename failure"):
                store.promote_release(candidate, self.library)
        self.assertTrue(admission.admit_release(candidate)["ok"])
        self.assertFalse((self.library / "decks/fixture/r1").exists())

    def test_process_exit_at_commit_boundary_preserves_atomic_visibility_and_releases_lock(self):
        for after in (False, True):
            library = self.root / f"hard-exit-{after}"
            self.library = library
            with store.library_write_lock(library):
                pass
            lock_inode = (library / ".package.lock").stat().st_ino
            candidate, _ = self.stage(f"hard-stage-{after}")
            context = multiprocessing.get_context("spawn")
            process = context.Process(target=interrupted_promote, args=(str(candidate), str(library), after))
            process.start()
            process.join(timeout=45)
            try:
                self.assertEqual(process.exitcode, 73)
            finally:
                if process.is_alive():
                    process.terminate()
                    process.join()
            release = library / "decks/fixture/r1"
            self.assertEqual(release.exists(), after)
            if after:
                self.assertTrue(admission.admit_release(release)["ok"])
                retry, _ = self.stage("hard-retry")
            else:
                self.assertTrue(candidate.exists())
                retry = candidate
            result = store.promote_release(retry, library)
            self.assertEqual(result["status"], "already_present" if after else "promoted")
            self.assertEqual((library / ".package.lock").stat().st_ino, lock_inode)

    def test_existing_empty_malformed_and_symlink_destinations_are_never_replaced(self):
        destination = self.library / "decks/fixture/r1"
        destination.parent.mkdir(parents=True)
        outside = self.root / "outside"
        outside.mkdir()
        (outside / "keep").write_text("keep")
        for kind in ("empty", "malformed", "symlink"):
            if kind == "symlink":
                destination.symlink_to(outside, target_is_directory=True)
            else:
                destination.mkdir()
                if kind == "malformed":
                    (destination / "deck-manifest.json").write_text("{broken")
            candidate, _ = self.stage(kind)
            inode = destination.lstat().st_ino
            with self.subTest(kind=kind), self.assertRaises((store.ReleaseStoreError, admission.AdmissionError)):
                store.promote_release(candidate, self.library)
            self.assertEqual(destination.lstat().st_ino, inode)
            self.assertTrue(candidate.exists())
            if destination.is_symlink():
                destination.unlink()
            else:
                shutil.rmtree(destination)
        self.assertEqual((outside / "keep").read_text(), "keep")

    def test_case_alias_cannot_hide_a_release_from_inventory(self):
        (self.library / "decks/Fixture").mkdir(parents=True)
        stage, _ = self.stage()
        if (self.library / "decks/fixture").exists():
            with self.assertRaisesRegex(store.ReleaseStoreError, "spelling"):
                store.promote_release(stage, self.library)
            self.assertFalse((self.library / "decks/Fixture/r1").exists())
        else:
            store.promote_release(stage, self.library)
            self.assertTrue((self.library / "decks/fixture/r1").is_dir())
            self.assertFalse((self.library / "decks/Fixture/r1").exists())

    def test_release_spelling_clash_is_not_reported_as_invalid_bytes(self):
        original, _ = self.stage("first", release_id="R9")
        store.promote_release(original, self.library)
        candidate, _ = self.stage("other", release_id="r9")
        if (self.library / "decks/fixture/r9").exists():
            with self.assertRaisesRegex(store.ReleaseStoreError, "spelling.*r9.*R9"):
                store.promote_release(candidate, self.library)
            self.assertTrue(candidate.exists())
        else:
            self.assertEqual(store.promote_release(candidate, self.library)["status"], "promoted")
        self.assertTrue(admission.admit_release(self.library / "decks/fixture/R9", release_id="R9")["ok"])

    def test_replacing_lock_or_stage_while_waiting_prevents_promotion(self):
        flock = store.fcntl.flock
        candidate, _ = self.stage()
        for target in (self.library / ".package.lock", candidate):
            def replace(fd, operation):
                flock(fd, operation)
                previous = target.rename(self.root / target.name)
                if previous.is_dir():
                    shutil.copytree(previous, target)
                else:
                    target.touch()
            with self.subTest(target=target), patch.object(store.fcntl, "flock", side_effect=replace):
                with self.assertRaises(store.ReleaseStoreError) as raised:
                    store.promote_release(candidate, self.library)
                self.assertEqual(raised.exception.code, "staging_changed" if target == candidate else "unsafe_lock")
                self.assertFalse((self.library / "decks").exists())
                self.assertTrue(candidate.exists())

    def test_unreadable_subdirectory_cannot_hide_unlisted_content(self):
        candidate, _ = self.stage()
        hidden = candidate / "unreadable"
        hidden.mkdir()
        (hidden / "unlisted").touch()
        scan = os.scandir
        def guarded(path):
            if Path(path) == hidden:
                raise PermissionError("cannot enumerate subtree")
            return scan(path)
        with patch.object(os, "scandir", side_effect=guarded):
            with self.assertRaisesRegex(admission.AdmissionError, "cannot enumerate subtree"):
                store.promote_release(candidate, self.library)
        self.assertFalse((self.library / "decks").exists())

    def test_cleanup_leaves_replacement_or_redirected_staging_alone(self):
        with store.staging_directory(self.library) as owned:
            owned.rename(self.root / "previous")
            owned.mkdir()
            (owned / "foreign").touch()
        self.assertTrue((owned / "foreign").exists())
        with store.staging_directory(self.library) as redirected:
            (redirected / "work").touch()
            moved = redirected.parent.rename(self.root / "moved")
            redirected.parent.symlink_to(moved, target_is_directory=True)
        self.assertTrue((moved / redirected.name / "work").exists())

    def test_new_hard_link_to_artifact_or_manifest_while_waiting_prevents_promotion(self):
        original_lock = store.library_write_lock
        for name in ("deck.html", "deck-manifest.json"):
            candidate, _ = self.stage(name)
            @contextmanager
            def link_then_lock(root):
                os.link(candidate / name, self.root / name)
                with original_lock(root) as locked:
                    yield locked
            with self.subTest(name=name), patch.object(store, "library_write_lock", link_then_lock):
                with self.assertRaisesRegex(ValueError, "link"):
                    store.promote_release(candidate, self.library)
            self.assertFalse((self.library / "decks").exists())

    def test_stage_tampering_while_waiting_for_lock_is_rejected(self):
        candidate, _ = self.stage()
        original_lock = store.library_write_lock
        @contextmanager
        def mutate_then_lock(root):
            (candidate / "deck.html").write_text("changed while waiting")
            with original_lock(root) as locked:
                yield locked
        with patch.object(store, "library_write_lock", mutate_then_lock):
            with self.assertRaisesRegex(ValueError, "stale proof identity"):
                store.promote_release(candidate, self.library)
        self.assertFalse((self.library / "decks").exists())

    def test_profile_change_after_admission_is_rejected_before_promotion(self):
        candidate, _ = self.stage()
        original = admission.library_delivery_profile
        original_lock = store.library_write_lock
        state = {"changed": False}
        def changed():
            value = original()
            return {**value, "sha256": "0" * 64} if state["changed"] else value
        @contextmanager
        def change_then_lock(root):
            state["changed"] = True
            with original_lock(root) as locked:
                yield locked
        with patch.object(store, "library_delivery_profile", side_effect=changed), patch.object(store, "library_write_lock", change_then_lock):
            with self.assertRaises(store.ReleaseStoreError) as raised:
                store.promote_release(candidate, self.library)
        self.assertEqual(raised.exception.code, "profile_changed")
        self.assertFalse((self.library / "decks").exists())

    def test_cross_filesystem_stage_is_rejected_without_copy_fallback(self):
        candidate, _ = self.stage()
        original_stat = Path.stat
        def different_device(path, *args, **options):
            result = original_stat(path, *args, **options)
            if path == candidate:
                values = list(result)
                values[2] = result.st_dev + 1
                return os.stat_result(values)
            return result
        with patch.object(Path, "stat", different_device), patch.object(store.os, "rename") as rename:
            with self.assertRaises(store.ReleaseStoreError) as raised:
                store.promote_release(candidate, self.library)
        self.assertEqual(raised.exception.code, "cross_filesystem")
        rename.assert_not_called()

    def test_same_and_different_concurrent_candidates_have_one_commit_point(self):
        for variant in ("same", "different"):
            library = self.root / f"concurrent-{variant}"
            self.library = library
            stages = [self.stage(f"{variant}-{i}", audience="changed" if variant == "different" and i else "test")[0] for i in range(2)]
            context = multiprocessing.get_context("spawn")
            barrier, output = context.Barrier(2), context.Queue()
            processes = [context.Process(target=concurrent_promote, args=(str(stage), str(library), barrier, output)) for stage in stages]
            for process in processes:
                process.start()
            try:
                results = [output.get(timeout=45) for _ in processes]
                for process in processes:
                    process.join(timeout=45)
                    self.assertEqual(process.exitcode, 0)
            finally:
                for process in processes:
                    if process.is_alive():
                        process.terminate()
                        process.join()
                output.close()
            with self.subTest(variant=variant):
                if variant == "same":
                    self.assertEqual({row.get("status") for row in results}, {"promoted", "already_present"}, results)
                else:
                    self.assertEqual(sum(row["ok"] for row in results), 1, results)
                    self.assertEqual(next(row["code"] for row in results if not row["ok"]), "immutable_conflict")
                self.assertTrue(admission.admit_release(library / "decks/fixture/r1")["ok"])

    def batch(self, text, *, exit_code=1):
        spec = self.root / "spec.json"
        spec.write_text(text)
        output, events = StringIO(), StringIO()
        argv = ["package_deck_release.py", "--spec", str(spec), "--library-root", str(self.library)]
        with patch.object(sys, "argv", argv), redirect_stdout(output), redirect_stderr(events):
            self.assertEqual(packager.main(), exit_code)
        return json.loads(output.getvalue()), [json.loads(line) for line in events.getvalue().splitlines()]

    def test_ctrl_c_after_rename_reports_completed_prefix_and_uncertain_identity(self):
        rename = os.rename
        def interrupt(source, destination):
            rename(source, destination)
            if destination.name == "r2":
                raise KeyboardInterrupt
        with patch.object(os, "rename", side_effect=interrupt):
            result, events = self.batch(json.dumps([self.spec, {**self.spec, "release_id": "r2"}]), exit_code=130)
        self.assertEqual([row["manifest"]["release_id"] for row in result["completed"]], ["r1"])
        self.assertEqual((result["interrupted_spec_index"], result["release_id"]), (1, "r2"))
        self.assertIn("decks/fixture/r2", result["error"])
        self.assertEqual([row["status"] for row in events], ["planned", "promoted", "planned", "interrupted"])
        for name in ("r1", "r2"):
            self.assertTrue(admission.admit_release(self.library / "decks/fixture" / name)["ok"])

    def test_malformed_second_spec_stops_before_first_promotion(self):
        for bad in (None, {}, {"release_id": None}, {"release_id": "../r2"}, {"audience": None},
                    {"title": ""}, {"source_dir": 1}, {"deck_id": []}, {"desired_action": False}, {"title": "/Users/private"},
                    *({"expected_slides": count} for count in (None, "1", True, 1.9, 0, -1))):
            row = {**self.spec, **bad} if bad else bad
            with self.subTest(row=row):
                result, events = self.batch(json.dumps([self.spec, row]))
                self.assertEqual((result["completed"], result["failed_spec_index"], events), ([], 1, []))
        result, events = self.batch(json.dumps([self.spec, self.spec]).replace('"deck_id":', '"deck_id":"other","deck_id":'))
        self.assertIn("duplicate JSON key", result["error"])
        self.assertEqual(events, [])
        self.assertEqual(list(self.library.iterdir()), [])

    def test_lost_progress_after_rename_does_not_reverse_the_final_receipt(self):
        class ClosedAfterPlan(StringIO):
            def write(self, text):
                if self.getvalue().endswith("\n"):
                    raise BrokenPipeError()
                return super().write(text)

        spec = self.root / "spec.json"
        write_json(spec, [self.spec])
        output = StringIO()
        argv = ["package_deck_release.py", "--spec", str(spec), "--library-root", str(self.library)]
        with patch.object(sys, "argv", argv), redirect_stdout(output), redirect_stderr(ClosedAfterPlan()):
            self.assertEqual(packager.main(), 0)
        self.assertEqual(json.loads(output.getvalue())["completed"][0]["status"], "promoted")
        self.assertTrue(admission.admit_release(self.library / "decks/fixture/r1")["ok"])

    def test_planned_automatic_identity_is_visible_even_if_killed_waiting_for_the_lock(self):
        path = self.root / "spec.json"
        write_json(path, [{k: v for k, v in self.spec.items() if k != "release_id"}])
        with store.library_write_lock(self.library):
            with subprocess.Popen([sys.executable, "-B", packager.__file__, "--spec", path, "--library-root", self.library],
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE) as process:
                try:
                    self.assertTrue(select.select([process.stderr], [], [], 30)[0])
                    plan = json.loads(process.stderr.readline())
                    self.assertEqual((plan["status"], plan["deck_id"]), ("planned", "fixture"))
                finally:
                    if process.poll() is None:
                        process.kill()
                    process.wait(timeout=10)
        self.assertFalse((self.library / "decks").exists())
        residue, = (self.library / ".staging").iterdir()
        receipt, _ = self.batch(path.read_text(), exit_code=0)
        self.assertEqual(receipt["completed"][0]["manifest"]["release_id"], plan["release_id"])
        self.assertEqual(receipt["staging_directories"], [f".staging/{residue.name}"])
        self.assertTrue(residue.is_dir())

    def test_multi_spec_failure_reports_exact_completed_prefix_and_keeps_it(self):
        result, events = self.batch(json.dumps([self.spec, {**self.spec, "audience": "changed"}]))
        self.assertFalse(result["ok"])
        self.assertEqual(result["failed_spec_index"], 1)
        self.assertEqual(result["code"], "immutable_conflict")
        self.assertEqual([(row["manifest"]["deck_id"], row["status"]) for row in result["completed"]], [("fixture", "promoted")])
        self.assertEqual([event["status"] for event in events], ["planned", "promoted", "planned", "failed"])
        self.assertTrue(all(event["deck_id"] == "fixture" and event["release_id"] == "r1" for event in events))
        self.assertTrue(admission.admit_release(self.library / "decks/fixture/r1")["ok"])


if __name__ == "__main__":
    unittest.main()
