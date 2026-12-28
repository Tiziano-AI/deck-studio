"""Atomic immutable release promotion shared by local and hosted writers.

All writers cooperate through the stable library ``.package.lock``. Staging
is a direct child of its ``.staging/`` or ``.incoming/``. This module never uploads,
grants audience access, or removes an existing release. Rename gives atomic
visibility, not a guarantee of power-loss durability on every filesystem.
"""
from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import os
import shutil
import stat
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path

sys.dont_write_bytecode = True  # Keep the installed package identical to its source.
from proof_identity import digest, verify_files
from release_admission import ID_RE, NATIVE_PPTX, admit_release, library_delivery_profile, release_files


class ReleaseStoreError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def safe_component(value: object) -> str:
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise ReleaseStoreError("invalid_identity", "deck_id and release_id must be safe path components")
    return value


def canonical_manifest(manifest: dict, *, include_release_id: bool = True) -> bytes:
    """Semantic equality includes every field, lineage and artifact identity."""
    value = dict(manifest)
    if not include_release_id:
        value.pop("release_id", None)
    if isinstance(value.get("artifacts"), list):
        value["artifacts"] = sorted(value["artifacts"], key=lambda row: row["path"])
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode("utf-8")


def automatic_release_id(manifest: dict) -> str:
    return "bundle-" + hashlib.sha256(canonical_manifest(manifest, include_release_id=False)).hexdigest()


def _directory(path: Path, *, create: bool = False) -> None:
    if create:
        try:
            path.mkdir()
        except FileExistsError:
            pass
    try:
        mode = path.lstat().st_mode
    except OSError as error:
        raise ReleaseStoreError("unreadable_directory", f"cannot inspect directory {path}: {error}") from error
    if not stat.S_ISDIR(mode):
        raise ReleaseStoreError("unsafe_directory", f"not a real directory: {path}")


def _library_root(path: Path) -> Path:
    root = Path(path).expanduser().absolute()
    root.mkdir(parents=True, exist_ok=True)
    _directory(root)
    return root.resolve()


@contextmanager
def library_write_lock(library_root: Path):
    """Lock the persistent inode; never unlink the lock file after use."""
    root = _library_root(library_root)
    flags = os.O_CREAT | os.O_RDWR | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(str(root / ".package.lock"), flags, 0o600)
    except OSError as error:
        raise ReleaseStoreError("unsafe_lock", f"cannot open stable library lock: {error}") from error
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise ReleaseStoreError("unsafe_lock", "library lock is not a regular file")
        fcntl.flock(descriptor, fcntl.LOCK_EX)
        if not os.path.samestat(os.fstat(descriptor), (root / ".package.lock").lstat()):
            raise ReleaseStoreError("unsafe_lock", "library lock changed while waiting")
        yield root
    finally:
        os.close(descriptor)


@contextmanager
def staging_directory(library_root: Path):
    """Create exclusive owned scratch on the library filesystem and clean it."""
    root = _library_root(library_root)
    staging = root / ".staging"
    _directory(staging, create=True)
    path = Path(tempfile.mkdtemp(prefix="package-", dir=str(staging)))
    owned = path.stat()
    try:
        yield path
    finally:
        if path.exists() and path.resolve() == path and os.path.samestat(owned, path.lstat()):
            shutil.rmtree(path)


def _check_stage(root: Path, stage: Path, deck_id: str | None, release_id: str | None) -> os.stat_result:
    parent = stage.parent
    if (parent.name not in {".staging", ".incoming"} or ".." in stage.parts
            or parent.is_symlink() or parent.resolve() != root / parent.name):
        raise ReleaseStoreError("unsafe_staging", "stage directly inside this library's .staging/ or .incoming/")
    try:
        info = stage.lstat()
    except FileNotFoundError as error:
        deck = safe_component(deck_id) if deck_id is not None else "<deck_id>"
        release = safe_component(release_id) if release_id is not None else "<release_id>"
        raise ReleaseStoreError("missing_staging", f"{stage} is missing; the release may already be stored. "
                                f"Check {root / 'decks' / deck / release} before retrying.") from error
    if not stat.S_ISDIR(info.st_mode):
        raise ReleaseStoreError("unsafe_directory", f"not a real directory: {stage}")
    if info.st_dev != root.stat().st_dev:
        raise ReleaseStoreError("cross_filesystem", "staging must share the library filesystem")
    return info


def _check_spelling(path: Path) -> None:
    # A successful case-insensitive lookup need not match the ID the gateway enumerates.
    names = os.listdir(path.parent)
    if path.name not in names:
        actual = next((name for name in names if name.lower() == path.name.lower()), None)
        raise ReleaseStoreError("identity_mismatch", f"directory spelling clash: requested {path}, found {actual!r}")


def promote_release(staged_dir: Path, library_root: Path, *, deck_id: str | None = None,
                    release_id: str | None = None) -> dict:
    """Consume staging only on promotion; a conflict or identical retry leaves it intact."""
    root = _library_root(library_root)
    stage = Path(staged_dir).absolute()
    original = _check_stage(root, stage, deck_id, release_id)
    admitted = admit_release(stage, deck_id=deck_id, release_id=release_id)
    manifest = admitted["manifest"]
    if manifest["pptx"] != NATIVE_PPTX:
        raise ReleaseStoreError("new_review_required", "promotion requires one bound review of HTML, PDF and PowerPoint")
    deck_id, release_id = admitted["deck_id"], admitted["release_id"]
    with library_write_lock(root):
        if not os.path.samestat(original, _check_stage(root, stage, deck_id, release_id)):
            raise ReleaseStoreError("staging_changed", "staging directory changed after admission")
        files = release_files(stage, immutable=True)
        if digest(stage / "deck-manifest.json") != admitted["manifest_sha256"]:
            raise ReleaseStoreError("staging_changed", "staged manifest changed after admission")
        if library_delivery_profile() != admitted["delivery_profile"]:
            raise ReleaseStoreError("profile_changed", "delivery profile changed after admission")
        if files != verify_files(stage, manifest["artifacts"]) | {"deck-manifest.json"}:
            raise ReleaseStoreError("staging_changed", "staged tree changed after admission")
        decks, deck = root / "decks", root / "decks" / deck_id
        _directory(decks, create=True)
        _directory(deck, create=True)
        _check_spelling(deck)
        if stage.stat().st_dev != deck.stat().st_dev:
            raise ReleaseStoreError("cross_filesystem", "destination must share the staging filesystem")
        destination = deck / release_id
        try:
            destination.lstat()
        except FileNotFoundError:
            # Advisory lock + lstat prevents replacement among cooperating
            # writers; rename alone can replace an empty Unix directory.
            os.rename(stage, destination)
            status = "promoted"
        else:
            _directory(destination)
            _check_spelling(destination)
            try:
                existing = admit_release(destination, deck_id=deck_id, release_id=release_id)["manifest"]
            except (OSError, ValueError) as error:
                raise ReleaseStoreError("invalid_existing_release", f"existing immutable destination is incomplete or invalid: {destination}: {error}") from error
            if canonical_manifest(existing) != canonical_manifest(manifest):
                raise ReleaseStoreError("immutable_conflict", f"release identity already contains different bytes or metadata: {destination}")
            status = "already_present"
        return {"status": status, "manifest": manifest}


def main() -> int:
    """Destination-side promotion only; transport and audience policy are separate."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["promote"])
    parser.add_argument("staging", type=Path, help="Prepared directory under LIBRARY_ROOT/.incoming/ or .staging/")
    parser.add_argument("--library-root", type=Path, required=True)
    parser.add_argument("--deck-id")
    parser.add_argument("--release-id")
    args = parser.parse_args()
    try:
        result = promote_release(args.staging, args.library_root, deck_id=args.deck_id, release_id=args.release_id)
        print(json.dumps({"ok": True, **result}))
        return 0
    except (OSError, ValueError) as error:
        print(json.dumps({"ok": False, "code": getattr(error, "code", "invalid_release"), "error": str(error)}))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
