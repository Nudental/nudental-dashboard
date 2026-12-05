"""Stream the existing separately authenticated MCP transport over loopback.

No token loading, identity substitution, provider calls, or new permissions.
Both /mcp and the existing /mcp/mcp alias address the same upstream endpoint.
"""
import os
import anyio
import httpx
from starlette.responses import Response, StreamingResponse
from starlette.background import BackgroundTask

REQUEST_HEADERS = frozenset({'authorization', 'content-type', 'accept',
    'mcp-session-id', 'mcp-protocol-version', 'last-event-id', 'origin'})
RESPONSE_HEADERS = frozenset({'content-type', 'mcp-session-id',
    'mcp-protocol-version', 'www-authenticate', 'allow', 'retry-after'})
ALLOWED_ORIGINS = frozenset({'https://nudashboard.com', 'https://www.nudashboard.com'})


async def proxy(request, path=''):
    origin = request.headers.get('origin')
    if origin is not None and origin not in ALLOWED_ORIGINS:
        return Response(status_code=403)
    cors = {'Cache-Control': 'no-store'}
    if origin:
        cors.update({'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
                     'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate'})
    if request.method == 'OPTIONS':
        return Response(status_code=200, headers={**cors,
            'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
            'Access-Control-Allow-Headers': ', '.join(sorted(REQUEST_HEADERS))})
    if request.method not in {'GET', 'POST', 'DELETE'}:
        return Response(status_code=405, headers={**cors, 'Allow': 'GET, POST, DELETE, OPTIONS'})
    # Preserve existing /mcp/<path> clients while fixing the root alias. Build
    # the URL with a fixed authority, never by resolving a user-provided URL.
    if '\\' in path or any(part in {'.', '..'} for part in path.split('/')):
        return Response(status_code=400, headers=cors)
    values = request.headers.getlist('authorization')
    if len(values) != 1 or not values[0].lower().startswith('bearer '):
        return Response(status_code=401, headers=cors)
    if any(len(request.headers.getlist(name)) > 1 for name in
           {'mcp-session-id', 'mcp-protocol-version', 'last-event-id', 'origin'}):
        return Response(status_code=400, headers=cors)
    try:
        port = int(os.environ.get('MCP_SERVER_PORT', '5222'))
        if not 1 <= port <= 65535:
            raise ValueError('Invalid port')
    except ValueError:
        return Response(status_code=503, headers=cors)
    target = httpx.URL(f'http://127.0.0.1:{port}').copy_with(path='/' + (path or 'mcp'))
    headers = {k: v for k, v in request.headers.items() if k.lower() in REQUEST_HEADERS}
    # Client lifetime extends through the SSE iterator, not just response headers.
    client = httpx.AsyncClient(timeout=httpx.Timeout(30, read=None), follow_redirects=False, trust_env=False)
    upstream = None
    async def close():
        # A disconnected SSE client's cancellation must not cancel cleanup.
        with anyio.CancelScope(shield=True):
            if upstream is not None:
                await upstream.aclose()
            await client.aclose()
    try:
        outbound = client.build_request(request.method, target,
            params=request.query_params, headers=headers, content=await request.body())
        upstream = await client.send(outbound, stream=True)
        returned = {k: v for k, v in upstream.headers.items() if k.lower() in RESPONSE_HEADERS}
        async def content():
            try:
                async for chunk in upstream.aiter_bytes():
                    yield chunk
            finally:
                await close()
        return StreamingResponse(content(), status_code=upstream.status_code,
            headers={**returned, **cors}, background=BackgroundTask(close))
    except (httpx.HTTPError, ValueError):
        await close()
        return Response(status_code=502, headers=cors)
    except BaseException:
        await close()
        raise
