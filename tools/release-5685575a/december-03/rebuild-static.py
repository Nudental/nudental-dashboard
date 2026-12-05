"""Recreate the December Pages artifact from protected preimages without network access."""
from pathlib import Path
from tempfile import TemporaryDirectory
from hashlib import sha256
import argparse
import json


def read_tree(root):
    result = {}
    for path in root.rglob('*'):
        if path.is_symlink() or getattr(path, 'is_junction', lambda: False)():
            raise ValueError('Linked filesystem entry')
        if path.is_file():
            result[path.relative_to(root).as_posix()] = path.read_bytes()
    return result


def hashes(files):
    return {k: sha256(v).hexdigest() for k, v in files.items()}


def rebuild(source, output):
    here = Path(__file__).resolve().parent
    files = read_tree(source)
    if hashes(files) != json.loads((here / 'static-preimages.json').read_bytes()):
        raise ValueError('Unexpected preimage inventory')
    old_names = [n for n in files if n.startswith('assets/') and n.endswith('.js')]
    names = {n: n[:-3] + '-rocket-exit-20261203.js' for n in old_names}
    def relink(data):
        for old, new in names.items():
            data = data.replace(Path(old).name.encode(), Path(new).name.encode())
        return data
    result = dict(files)
    for old, new in names.items():
        result[new] = relink(files[old].replace(b'https://nudentalr1699.builtwithrocket.new', b'https://nudashboard.com'))
    result['index.html'] = relink(files['index.html'])
    expected = json.loads((here / 'release-manifest.json').read_bytes())['files']
    if len(expected) != 38 or hashes(result) != expected:
        raise ValueError('December release output drift')
    if output:
        if output.exists():
            raise FileExistsError('Choose a new private output directory')
        with TemporaryDirectory(dir=output.parent) as temp:
            stage = Path(temp) / 'result'
            for name, data in result.items():
                path = stage / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(data)
            if hashes(read_tree(stage)) != expected:
                raise ValueError('Output verification failed')
            stage.rename(output)
    print('Verified all 38 December release assets')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('protected_preimages', type=Path)
    parser.add_argument('--private-output', type=Path)
    args = parser.parse_args()
    rebuild(args.protected_preimages, args.private_output)
