"""Offline, hash-pinned preparation only. Never import/start the live application.

Layer the reviewed five-reader candidate with human-session, report and MCP
compatibility. Source copies and generated payloads stay in private storage.
"""
import ast
import hashlib
import importlib.util
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('reader_preparation', BASE/'tools/prepare-reader-compatibility.py')
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)
REVIEWED_SHA256 = {**reader.REVIEWED_SHA256,
    'report_export.py': '0ea83aa19a07cffd38c8f9bfacde54477ad0eec92e17bc2d3812bc5e0f2c11fa'}
HELPERS = ('api_reader_compatibility.py', 'api_session_compatibility.py',
           'session-compatibility-routes.json', 'api_mcp_proxy.py')
INLINE = frozenset({'stream_events', 'amazon_product_search', 'amazon_product_detail',
    'amazon_create_cart', 'amazon_get_cart', 'amazon_orders_sync', 'amazon_orders_history',
    'amazon_place_direct', 'list_order_requests', 'submit_order_request',
    'approve_order_request', 'reject_order_request'})


def parse_body(code):
    return ast.parse(code).body


def candidate(name, raw):
    if name not in REVIEWED_SHA256 or hashlib.sha256(raw).hexdigest() != REVIEWED_SHA256[name]:
        raise ValueError('Source differs from reviewed snapshot')
    source = (reader.candidate(name, raw) if name != 'report_export.py' else raw).decode()
    tree = ast.parse(source)
    changes = {}
    for node in tree.body:
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        start = min([node.lineno] + [d.lineno for d in node.decorator_list])
        end = node.end_lineno
        if name != 'report_export.py' and node.name == 'verify_api_key':
            reader.require_request_parameter(node)
            guard = node.body.pop(0)
            if not isinstance(guard, ast.If) or 'NUDASHBOARD_API_KEY' not in ast.unparse(guard.test):
                raise ValueError('Unexpected key guard')
            # Existing payroll verification must happen before the compatibility
            # decision; every original policy statement remains in place.
            guard.body = parse_body('''try:
    from api_reader_compatibility import verified_reader_request
    from api_session_compatibility import verified_human_request
except (ImportError, OSError, ValueError):
    raise HTTPException(status_code=401, detail="Invalid or missing API key") from None
if not (verified_reader_request(request.scope) or verified_human_request(
        request.scope, payroll_verified=request.url.path in PAYROLL_READS)):
    raise HTTPException(status_code=401, detail="Invalid or missing API key")''')
            node.body.insert(-1, guard)
        elif name != 'report_export.py' and node.name in INLINE:
            if not any(a.arg == 'request' for a in node.args.args):
                node.args.args.insert(0, ast.arg(arg='request', annotation=ast.Name(id='Request', ctx=ast.Load())))
            guards = [x for x in node.body if isinstance(x, ast.If) and 'NUDASHBOARD_API_KEY' in ast.unparse(x.test)]
            if len(guards) != 1:
                raise ValueError('Expected one inline key guard')
            guard = guards[0]
            old_failure = guard.body
            guard.body = parse_body('''try:
    from api_session_compatibility import verified_human_request
    compatible = verified_human_request(request.scope)
except (ImportError, OSError, ValueError):
    compatible = False
if not compatible:
    pass''')
            guard.body[-1].body = old_failure
        elif name != 'report_export.py' and node.name == 'mcp_proxy':
            for dec in node.decorator_list:
                for keyword in dec.keywords:
                    if keyword.arg == 'methods':
                        if ast.literal_eval(keyword.value) != ['GET', 'POST', 'OPTIONS']:
                            raise ValueError('MCP method inventory changed')
                        keyword.value = ast.parse("['GET', 'POST', 'DELETE', 'OPTIONS']", mode='eval').body
            node.body = parse_body('''try:
    from api_mcp_proxy import proxy
except ImportError:
    return FastAPIResponse(status_code=503)
return await proxy(request, path)''')
        elif name == 'report_export.py' and node.name == '_verify_api_key':
            replacement = ast.parse('''def _verify_api_key(request: Request, x_api_key: Optional[str] = Header(None, alias="X-API-Key")):
    try:
        from api_session_compatibility import verified_human_request
        compatible = verified_human_request(request.scope)
    except (ImportError, OSError, ValueError):
        compatible = False
    if not compatible:
        raise HTTPException(status_code=401, detail="Verified export identity required")
    return x_api_key
''').body[0]
            node = replacement
        elif name == 'report_export.py' and node.name == 'export_report':
            matches = [d for d in node.args.defaults if isinstance(d, ast.Call)
                       and isinstance(d.func, ast.Name) and d.func.id == 'Header']
            if len(matches) != 1 or ast.literal_eval(matches[0].args[0]) is not Ellipsis:
                raise ValueError('Report header signature changed')
            matches[0].args[0] = ast.Constant(None)
        elif name == 'report_export.py' and node.name == '_api_get':
            count = 0
            for part in ast.walk(node):
                if isinstance(part, ast.Dict):
                    pairs = [(k, v) for k, v in zip(part.keys, part.values)
                             if not (isinstance(k, ast.Constant) and k.value == 'X-API-Key')]
                    count += len(part.keys) - len(pairs)
                    part.keys, part.values = [p[0] for p in pairs], [p[1] for p in pairs]
            if count != 1:
                raise ValueError('Report forwarding header changed')
        else:
            continue
        changes[node.name] = (start, end, ast.unparse(ast.fix_missing_locations(node)) + '\n')
    expected = {'_verify_api_key', 'export_report', '_api_get'} if name == 'report_export.py' else INLINE | {'verify_api_key', 'mcp_proxy'}
    if changes.keys() != expected:
        raise ValueError('Incomplete candidate transformation')
    lines = source.splitlines(keepends=True)
    for start, end, code in sorted(changes.values(), reverse=True):
        lines[start-1:end] = [code]
    result = ''.join(lines)
    before, after = ast.parse(source), ast.parse(result)
    for syntax in (before, after):
        syntax.body = [n for n in syntax.body if not isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) or n.name not in expected]
    if ast.dump(before, include_attributes=False) != ast.dump(after, include_attributes=False):
        raise ValueError('Unexpected change outside reviewed functions')
    return result.encode()


def expected_payloads(inputs):
    result = {name: candidate(name, (Path(inputs)/name).read_bytes()) for name in REVIEWED_SHA256}
    result.update({name: (BASE/'phase6-hardening'/name).read_bytes() for name in HELPERS})
    return result


def verify_package(package, inputs):
    package = Path(package)
    if package.is_symlink() or not package.is_dir():
        raise ValueError('Expected private package directory')
    expected = expected_payloads(inputs)
    if {p.name for p in package.iterdir()} != set(expected):
        raise ValueError('Session package must contain exactly the reviewed payloads')
    checked = {}
    for name, data in expected.items():
        path = package/name
        if path.is_symlink() or not path.is_file() or path.read_bytes() != data:
            raise ValueError('Incomplete or mismatched session package: ' + name)
        if name.endswith('.py'):
            compile(data, name, 'exec')
        checked[name] = hashlib.sha256(data).hexdigest()
    return checked
