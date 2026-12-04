"""Offline candidate generator and package check; never executes the application.

Call candidate(name, raw) on a PRIVATE copy. The caller owns output handling.
Historical preservation templates and production files must remain untouched.
"""
import ast
import hashlib
from pathlib import Path

REVIEWED_SHA256 = {
    'main.py': 'cc4084a2f89542da7ac3261ad3276cbb83acc4e356aa6b3308ec00723937d39c',
    'main_candidate.py': '14dfdaffc052f58433a3a1cc5f03a82a0ecb2f94575e1d399487f311693e2ef2',
}

OLD_GUARD = '''    if x_api_key is None or x_api_key != NUDASHBOARD_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing API key")'''
NEW_GUARD = '''    if x_api_key is None or x_api_key != NUDASHBOARD_API_KEY:
        try:
            from api_reader_compatibility import verified_reader_request
        except ImportError:
            raise HTTPException(status_code=401, detail="Invalid or missing API key") from None
        if not verified_reader_request(request.scope):
            raise HTTPException(status_code=401, detail="Invalid or missing API key")'''


def require_request_parameter(node):
    parameters = node.args.posonlyargs + node.args.args
    if not any(p.arg == 'request' and isinstance(p.annotation, ast.Name)
               and p.annotation.id == 'Request' for p in parameters):
        raise ValueError('API dependency must accept the reviewed Request parameter')


def candidate(name, raw):
    if name not in REVIEWED_SHA256 or hashlib.sha256(raw).hexdigest() != REVIEWED_SHA256[name]:
        raise ValueError('Source differs from the reviewed private snapshot')
    source = raw.decode('utf-8')
    tree = ast.parse(source)
    matches = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'verify_api_key']
    if len(matches) != 1:
        raise ValueError('Expected one API dependency')
    node = matches[0]
    require_request_parameter(node)
    lines = source.splitlines(keepends=True)
    original = ''.join(lines[node.lineno - 1:node.end_lineno])
    if original.count(OLD_GUARD) != 1:
        raise ValueError('API dependency differs from reviewed guard')
    updated = original.replace(OLD_GUARD, NEW_GUARD, 1)
    lines[node.lineno - 1:node.end_lineno] = [updated]
    result = ''.join(lines)
    after = ast.parse(result)
    for syntax in (tree, after):
        syntax.body = [n for n in syntax.body if not isinstance(n, ast.FunctionDef) or n.name != 'verify_api_key']
    if ast.dump(tree, include_attributes=False) != ast.dump(after, include_attributes=False):
        raise ValueError('Unexpected change outside the API dependency')
    # All existing payroll identity checks, return values and route bodies remain.
    if updated.replace(NEW_GUARD, OLD_GUARD, 1) != original:
        raise ValueError('Unexpected change inside the API dependency')
    return result.encode('utf-8')


def verify_package(package, inputs, helper):
    """Check all three private payloads against trusted sources, without importing.

    This is an offline integrity check, not release approval. Re-run on the exact
    staged payload before any separately authorized installation. Do not use a
    hash manifest shipped inside an untrusted payload as the source of truth.
    """
    package = Path(package)
    if package.is_symlink() or not package.is_dir():
        raise ValueError('Expected a private package directory')
    expected = {name: candidate(name, (Path(inputs)/name).read_bytes())
                for name in REVIEWED_SHA256}
    expected['api_reader_compatibility.py'] = Path(helper).read_bytes()
    checked = {}
    for name, data in expected.items():
        path = package/name
        if path.is_symlink() or not path.is_file() or path.read_bytes() != data:
            raise ValueError('Incomplete or mismatched compatibility package: ' + name)
        compile(data, name, 'exec')  # Syntax only; never import/start an entry file.
        checked[name] = hashlib.sha256(data).hexdigest()
    return checked
