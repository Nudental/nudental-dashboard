"""Pure candidate generator; never imports, writes or deploys the application.

Call candidate(name, raw) on a PRIVATE copy. The caller owns output handling.
Historical preservation templates and production files must remain untouched.
"""
import ast
import hashlib

REVIEWED_SHA256 = {
    'main.py': 'cc4084a2f89542da7ac3261ad3276cbb83acc4e356aa6b3308ec00723937d39c',
    'main_candidate.py': '14dfdaffc052f58433a3a1cc5f03a82a0ecb2f94575e1d399487f311693e2ef2',
}

OLD_GUARD = '''    if x_api_key is None or x_api_key != NUDASHBOARD_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid or missing API key")'''
NEW_GUARD = '''    from api_reader_compatibility import verified_reader_request
    if (x_api_key is None or x_api_key != NUDASHBOARD_API_KEY) and not verified_reader_request(request.scope):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")'''


def candidate(name, raw):
    if name not in REVIEWED_SHA256 or hashlib.sha256(raw).hexdigest() != REVIEWED_SHA256[name]:
        raise ValueError('Source differs from the reviewed private snapshot')
    source = raw.decode('utf-8')
    tree = ast.parse(source)
    matches = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == 'verify_api_key']
    if len(matches) != 1:
        raise ValueError('Expected one API dependency')
    node = matches[0]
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
