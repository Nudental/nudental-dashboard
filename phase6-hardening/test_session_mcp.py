"""MCP transport lifecycle with actual candidate proxy and separate verifier."""
import asyncio
import secrets
import unittest
from types import SimpleNamespace
from unittest.mock import patch
import httpx
from test_session_compatibility import SessionCase, reader_entries, old


class McpCompatibilityTests(SessionCase):
    def test_initialize_sse_resume_delete_and_agent_auth_are_key_independent(self):
        original = httpx.AsyncClient
        token = 'synthetic-separate-mcp-identity-at-least-32-chars'
        class TokenVerifier:
            def __init__(self, **kwargs):pass
        verifier = old.extract((old.INPUTS/'mcp_server.py').read_text(), 'EnvironmentTokenVerifier',
            {'TokenVerifier':TokenVerifier,'AccessToken':SimpleNamespace,'secrets':secrets,'CHATGPT_MCP_TOKEN':token})()
        calls = []
        class Events(httpx.AsyncByteStream):
            async def __aiter__(self):
                yield b'id: synthetic-event\n'
                yield b'data: {"synthetic":true}\n\n'
        async def upstream(request):
            calls.append(request)
            self.assertEqual(request.url.host,'127.0.0.1')
            self.assertEqual(request.url.port,5222)
            self.assertNotIn('x-api-key', request.headers)
            self.assertNotIn('cookie', request.headers)
            self.assertNotIn('x-super-admin-key', request.headers)
            valid = await verifier.verify_token(request.headers.get('authorization','').removeprefix('Bearer '))
            if not valid:
                return httpx.Response(401, headers={'www-authenticate':'Bearer resource_metadata="https://example.invalid/metadata"'})
            if request.url.path=='/synthetic-existing-path':
                return httpx.Response(200,json={'preserved_path':True})
            if request.url.path!='/mcp':
                return httpx.Response(404)
            if request.method == 'POST' and request.content == b'{"method":"initialize"}':
                self.assertIn('application/json',request.headers['accept'])
                self.assertIn('text/event-stream',request.headers['accept'])
                return httpx.Response(200,json={'synthetic_initialized':True},headers={'mcp-session-id':'synthetic-session'})
            self.assertEqual(request.headers['mcp-session-id'],'synthetic-session')
            self.assertEqual(request.headers['mcp-protocol-version'],'2025-11-25')
            if request.method == 'DELETE':
                return httpx.Response(200)
            if request.method == 'POST':
                return httpx.Response(202)
            self.assertEqual(request.headers['last-event-id'],'synthetic-event')
            self.assertIn('text/event-stream',request.headers['accept'])
            return httpx.Response(200,headers={'content-type':'text/event-stream'},stream=Events())
        def offline(**kwargs):
            self.assertFalse(kwargs['follow_redirects'])
            self.assertFalse(kwargs['trust_env'])
            return original(transport=httpx.MockTransport(upstream),**kwargs)
        for entry in reader_entries():
            client = self.client(entry, actual_mcp=True)
            with patch('api_mcp_proxy.httpx.AsyncClient',side_effect=offline):
                for path in ['/mcp','/mcp/mcp']:
                    for key in [old.OLD_KEY,old.CURRENT_KEY,None]:
                        headers={'Authorization':'Bearer '+token,'Accept':'application/json, text/event-stream',
                                 'Content-Type':'application/json','Cookie':'synthetic-cookie','X-Super-Admin-Key':'synthetic'}
                        if key is not None:headers['X-API-Key']=key
                        result=client.post(path,headers=headers,content=b'{"method":"initialize"}')
                        self.assertEqual(result.status_code,200)
                        self.assertEqual(result.headers['mcp-session-id'],'synthetic-session')
                        headers.update({'Mcp-Session-Id':'synthetic-session','Mcp-Protocol-Version':'2025-11-25','Last-Event-ID':'synthetic-event'})
                        self.assertEqual(client.post(path,headers=headers,content=b'{"method":"notifications/initialized"}').status_code,202)
                        events=client.get(path,headers=headers)
                        self.assertEqual(events.status_code,200)
                        self.assertEqual(events.content,b'id: synthetic-event\ndata: {"synthetic":true}\n\n')
                        self.assertEqual(client.delete(path,headers=headers).status_code,200)
                    for invalid in [old.CURRENT_KEY,old.OLD_KEY,'synthetic-human']:
                        denied=client.post(path,headers={'Authorization':'Bearer '+invalid},content=b'{}')
                        self.assertEqual(denied.status_code,401)
                        self.assertIn('www-authenticate',denied.headers)
                    before=len(calls)
                    for headers in [{}, {'Authorization':'Bearer '+old.TOKENS['data-validator']},
                        {'Authorization':'Bearer '+token,'Origin':'https://evil.invalid'}]:
                        self.assertIn(client.get(path,headers=headers).status_code,(401,403))
                    self.assertEqual(len(calls),before)
                self.assertEqual(client.get('/mcp/unreviewed',headers={'Authorization':'Bearer '+token}).status_code,404)
                self.assertEqual(client.get('/mcp/synthetic-existing-path',headers={'Authorization':'Bearer '+token}).json(),{'preserved_path':True})
                before=len(calls)
                for header in ['Mcp-Session-Id','Mcp-Protocol-Version','Last-Event-Id']:
                    response=client.get('/mcp',headers=[('Authorization','Bearer '+token),(header,'synthetic-a'),(header,'synthetic-b')])
                    self.assertEqual(response.status_code,400)
                self.assertEqual(len(calls),before)

    def test_preflight_exposes_protocol_headers_and_does_not_authenticate(self):
        client=self.client(actual_mcp=True)
        response=client.options('/mcp')
        self.assertEqual(response.status_code,200)
        self.assertIn('DELETE',response.headers['access-control-allow-methods'])
        for header in ['mcp-session-id','mcp-protocol-version','last-event-id']:
            self.assertIn(header,response.headers['access-control-allow-headers'])

    def test_transport_failure_is_502_without_tokens_or_internal_error_details(self):
        async def failed(*args,**kwargs):raise httpx.ConnectError('synthetic-private-detail')
        client=self.client(actual_mcp=True)
        with patch('api_mcp_proxy.httpx.AsyncClient.send',side_effect=failed):
            response=client.get('/mcp',headers={'Authorization':'Bearer synthetic'})
        self.assertEqual(response.status_code,502)
        self.assertNotIn('synthetic',response.text)


class McpStreamCleanupTests(unittest.TestCase):
    def test_first_event_streams_before_completion_and_disconnect_closes_both_resources(self):
        import anyio
        from starlette.requests import Request
        from api_mcp_proxy import proxy
        async def exercise():
            closed=[];first=anyio.Event()
            class Upstream:
                status_code=200
                headers={'content-type':'text/event-stream'}
                async def aiter_bytes(self):
                    yield b'data: synthetic\n\n'
                    await anyio.sleep_forever()
                async def aclose(self):
                    await anyio.sleep(0)
                    closed.append('upstream')
            class Client:
                def __init__(self,**kwargs):pass
                def build_request(self,*args,**kwargs):return httpx.Request(*args,**kwargs)
                async def send(self,*args,**kwargs):return Upstream()
                async def aclose(self):
                    await anyio.sleep(0)
                    closed.append('client')
            async def receive():return {'type':'http.request','body':b'','more_body':False}
            request=Request({'type':'http','method':'GET','path':'/mcp','query_string':b'',
                'headers':[(b'authorization',b'Bearer synthetic')], 'server':('example.invalid',443),'scheme':'https'},receive)
            with patch('api_mcp_proxy.httpx.AsyncClient',Client):
                response=await proxy(request)
                async def consume():
                    async for chunk in response.body_iterator:
                        self.assertEqual(chunk,b'data: synthetic\n\n')
                        first.set()
                async with anyio.create_task_group() as group:
                    group.start_soon(consume)
                    await first.wait()
                    group.cancel_scope.cancel()
            self.assertEqual(closed,['upstream','client'])
        asyncio.run(exercise())
