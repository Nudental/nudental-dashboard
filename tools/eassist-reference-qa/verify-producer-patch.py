"""Verify the patch on an isolated copy of a previously captured, authorized producer."""
import argparse
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

folder = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path, help="Path to the exact, protected read-only producer capture")
args = parser.parse_args()
proof = json.loads((folder / "producer-receipt.json").read_text(encoding="utf-8"))
patch = folder / "eassist-ingestion-identity.patch"
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
if digest(args.source) != proof["sourceSha256"] or digest(patch) != proof["patchSha256"]:
    raise SystemExit("Producer or patch fingerprint differs from the reviewed inputs.")
with tempfile.TemporaryDirectory() as scratch:
    target = Path(scratch) / "scripts/eassist_ingest_daily.py"
    target.parent.mkdir()
    shutil.copyfile(args.source, target)
    for flags in (["--check"], [], ["--reverse", "--check"], ["--reverse"]):
        subprocess.run(["git", "-c", "core.autocrlf=false", "apply", "--unidiff-zero", *flags, str(patch)], cwd=scratch, check=True)
        if not flags:
            if digest(target) != proof["candidateSha256"]:
                raise SystemExit("Patched fingerprint differs from the reviewed candidate.")
            compile(target.read_bytes(), str(target), "exec")
    if digest(target) != proof["sourceSha256"]:
        raise SystemExit("Reverse patch did not restore the input exactly.")
print("Verified source, candidate and exact restoration on a temporary copy.")
