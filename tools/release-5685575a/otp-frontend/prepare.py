"""Build a release candidate offline from two immutable inputs and an already installed JS toolchain."""
from pathlib import Path
import argparse, hashlib, io, json, os, shutil, subprocess, tarfile, tempfile

HERE = Path(__file__).resolve().parent
REVIEWED = "fbd0c0bc34274b4b05ca477fee69742eb2eedff9"
FROZEN_RECEIPT = "0020329ac34d2e27d2e0a854e8a32bfacf9d97947cb007ad73242ac6792123d4"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def run_build(repo, dependencies, frozen, receipt, output):
    if output.exists() or output.is_relative_to(frozen) or output.is_relative_to(repo):
        raise ValueError("Choose a new directory in protected storage outside the input and checkout")
    if not output.parent.is_dir() or not dependencies.is_dir():
        raise ValueError("Private output parent or pinned dependency directory missing")
    if digest(receipt.read_bytes()) != FROZEN_RECEIPT:
        raise ValueError("The frozen 71-file receipt does not match the approved input")
    node = shutil.which("node")
    if not node:
        raise RuntimeError("Node.js is required")
    with tempfile.TemporaryDirectory(prefix="nu-otp-build-", dir=output.parent) as temp:
        scratch = Path(temp)
        tar = subprocess.check_output(["git", "-C", str(repo), "archive", REVIEWED, "recovered-frontend"])
        with tarfile.open(fileobj=io.BytesIO(tar)) as archive:
            for member in archive.getmembers():
                if not member.isfile():
                    continue
                dst = scratch/member.name
                if not member.name.startswith("recovered-frontend/") or not dst.resolve().is_relative_to(scratch):
                    raise ValueError("Unexpected source path in Git archive")
                dst.parent.mkdir(parents=True, exist_ok=True)
                dst.write_bytes(archive.extractfile(member).read())
        frontend = scratch/"recovered-frontend"
        if list(frontend.glob(".env*")):
            raise ValueError("Unexpected environment file in the reviewed source")
        deps = frontend/"node_modules"
        if os.name == "nt":
            env = {**os.environ, "NU_OTP_JUNCTION": str(deps), "NU_OTP_DEPS": str(dependencies)}
            subprocess.run(["powershell", "-NoProfile", "-Command",
                            "New-Item -ItemType Junction -Path $env:NU_OTP_JUNCTION -Target $env:NU_OTP_DEPS | Out-Null"],
                           check=True, env=env)
        else:
            deps.symlink_to(dependencies, target_is_directory=True)
        try:
            if deps.resolve() != dependencies:
                raise ValueError("Dependency link resolves outside the selected toolchain")
            env = {k: v for k, v in os.environ.items() if not k.upper().startswith("VITE_")}
            env.update(VITE_APP_ENV="production", VITE_SUPABASE_URL="https://unconfigured.invalid",
                       VITE_SUPABASE_ANON_KEY="inert-build-input", VITE_ASCEND_API_KEY="inert-build-input",
                       NODE_OPTIONS="--max-old-space-size=8192")
            result = subprocess.run([node, str(dependencies/"vite/bin/vite.js"), "build", "--mode", "production"],
                                    cwd=frontend, env=env, capture_output=True, timeout=180)
            if result.returncode:
                raise RuntimeError("The offline Vite build failed")
            # No source-map, configured file or scratch build is published.
            staged = scratch/"candidate"
            graph = scratch/"graph.json"
            subprocess.run([node, str(HERE/"splice.cjs"), str(frontend), str(frozen), str(receipt),
                            str(staged), str(graph)], check=True, timeout=180)
            public_receipt = output.with_name(output.name+".otp-release.json")
            if public_receipt.exists():
                raise ValueError("The destination receipt already exists")
            staged.rename(output)
            try:
                graph.rename(public_receipt)
            except Exception:
                output.rename(staged)
                raise
        finally:
            if deps.is_symlink():
                deps.unlink()
            elif deps.exists():
                if deps.resolve() != dependencies:
                    raise ValueError("Refusing to unlink an unrecognized dependency junction")
                deps.rmdir()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--repo", type=Path, required=True)
    p.add_argument("--node-modules", type=Path, required=True)
    p.add_argument("--frozen", type=Path, required=True)
    p.add_argument("--input-receipt", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    a = p.parse_args()
    run_build(*(p.resolve() for p in (a.repo, a.node_modules, a.frozen, a.input_receipt, a.output)))


if __name__ == "__main__":
    main()
