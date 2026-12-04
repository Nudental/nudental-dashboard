"""Isolated ASGI tests using private current source; never start the live app.

NDASH_COMPAT_INPUTS points to the private reviewed input directory. Run with
the existing Python/FastAPI environment and the external side-effect guard.
"""
import ast
import asyncio
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import secrets
import sys
from types import SimpleNamespace
from typing import Optional
import unittest
import urllib.request
from urllib.parse import urlsplit
from unittest.mock import patch

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient
import api_access_runtime as runtime
from api_identity import AccessFailure, JobIdentity, JobResolver, UserIdentity, forward_identity
from api_payroll_policy import authenticate_payroll_request
from api_reader_compatibility import READER_PATHS, verified_reader_request

INPUTS = Path(os.environ['NDASH_COMPAT_INPUTS'])
MANIFEST = json.loads((INPUTS.parent/'input-manifest.json').read_text())
TOOL = Path(__file__).parent.parent/'tools/prepare-reader-compatibility.py'
spec = importlib.util.spec_from_file_location('reader_patch', TOOL)
preparation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preparation)
CURRENT_KEY = 'synthetic-current-application-key'
OLD_KEY = 'synthetic-previous-application-key'
OFFICE = '00000000-0000-4000-8000-000000000001'
USER = '00000000-0000-4000-8000-000000000002'
TOKENS = {name: 'ndjob_' + chr(65+i)*43 for i,name in enumerate(READER_PATHS)}
TOKENS['plaid-sync'] = 'ndjob_'+'P'*43


def registry():
    return {'version':1,'jobs':[{
        'id':name,'enabled':True,'expires_at':'2099-01-01T00:00:00Z',
        'token_sha256':hashlib.sha256(TOKENS[name].encode()).hexdigest(),
        'all_offices':True,'office_ids':[],
        'routes':[{'method':'GET','path':p} for p in sorted(paths)],
    } for name,paths in {**READER_PATHS,'plaid-sync':frozenset({'/plaid/accounts','/plaid/transactions'})}.items()]}


def extract(source, name, namespace, strip_decorators=False):
    nodes=[n for n in ast.parse(source).body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef,ast.ClassDef)) and n.name==name]
    if len(nodes)!=1: raise ValueError('Expected one reviewed definition')
    if strip_decorators:
        nodes[0].decorator_list=[]
    exec(compile(ast.Module(body=nodes,type_ignores=[]),'isolated-'+name,'exec'),namespace)
    return namespace[name]


def users(token):
    if token=='synthetic-admin-session':
        return UserIdentity(USER,'super_admin',OFFICE,frozenset({OFFICE}),True,frozenset())
    if token=='synthetic-office-session':
        return UserIdentity(USER,'office_manager',OFFICE,frozenset({OFFICE}),False,frozenset({'dashboard:kpis_view'}))
    raise AccessFailure(401)


class CandidateTests(unittest.TestCase):
    def test_snapshot_route_inventory_matches_frozen_bounds(self):
        actual={j['id']:frozenset(r['path'] for r in j['routes']) for j in MANIFEST['jobs'] if j['id'] in READER_PATHS}
        self.assertEqual(actual,dict(READER_PATHS))
        self.assertEqual(sum(map(len,actual.values())),28)

    def test_patch_is_confined_and_rejects_drift(self):
        for name in preparation.REVIEWED_SHA256:
            raw=(INPUTS/name).read_bytes();updated=preparation.candidate(name,raw)
            original=raw.decode();changed=updated.decode()
            self.assertEqual(changed.replace(preparation.NEW_GUARD,preparation.OLD_GUARD,1),original)
            for bad in [raw+b'\n',updated]:
                with self.assertRaises(ValueError):preparation.candidate(name,bad)
        with self.assertRaises(ValueError):preparation.candidate('collab_main.py',b'')

    def test_request_parameter_is_required_even_if_a_new_hash_is_reviewed(self):
        for signature in ['x_api_key=None', 'request=None', 'request: str=None', '**request']:
            node=ast.parse('def verify_api_key('+signature+'):\n    pass').body[0]
            with self.assertRaises(ValueError):preparation.require_request_parameter(node)
        preparation.require_request_parameter(ast.parse('def verify_api_key(request: Request):\n    pass').body[0])

    def test_agent_and_provider_components_are_not_patch_targets(self):
        for name in ['mcp_server.py','collab_main.py','daily_report.py','api_identity.py','api_expense_read_policy.py','nudashboard_read_identity.py']:
            expected=next(f['sha256'] for f in MANIFEST['files'] if f['name']==name)
            self.assertEqual(hashlib.sha256((INPUTS/name).read_bytes()).hexdigest(),expected)
            with self.assertRaises(ValueError):preparation.candidate(name,(INPUTS/name).read_bytes())

    def test_no_header_or_untrusted_state_alone_enables_compatibility(self):
        name='data-validator';path='/v2/goals';header='Bearer '+TOKENS[name]
        scope={'type':'http','method':'GET','path':path,'headers':[(b'authorization',header.encode())],
            'state':{'dashboard_actor':JobIdentity(name,frozenset({('GET',path)}),frozenset(),True)}}
        self.assertFalse(verified_reader_request(scope))
        context=forward_identity.set(header)
        try:
            self.assertTrue(verified_reader_request(scope))
            for change in [{'method':'POST'},{'type':'websocket'},{'path':'/v2/patients'},
                    {'headers':[]},{'headers':scope['headers']*2},{'state':{}},
                    {'state':{'dashboard_actor':users('synthetic-admin-session')}}]:
                self.assertFalse(verified_reader_request({**scope,**change}))
        finally:forward_identity.reset(context)


class AsgiCase(unittest.TestCase):
    def setUp(self):
        self.config=registry();self.handled=[]
        self.enterContext(patch.object(runtime,'job_configuration',side_effect=lambda:self.config))
        self.enterContext(patch.dict(sys.modules,{'otp_auth':SimpleNamespace(_load_sb=lambda:{})}))
        self.enterContext(patch.object(runtime,'authorize_payroll',side_effect=lambda req,load:
            authenticate_payroll_request(req,SimpleNamespace(resolve=users),JobResolver(lambda:self.config))))

    def client(self,name='main.py',candidate=True,actual_mcp=False):
        raw=(INPUTS/name).read_bytes()
        source=(preparation.candidate(name,raw) if candidate else raw).decode()
        dependency=extract(source,'verify_api_key',{'Optional':Optional,'Request':Request,'Header':Header,
            'HTTPException':HTTPException,'NUDASHBOARD_API_KEY':CURRENT_KEY})
        app=FastAPI(redirect_slashes=False)
        # Reproduce the real middleware registration order with synthetic inputs.
        tree=ast.parse(source)
        for n in ast.walk(tree):
            if not isinstance(n,ast.Call) or not isinstance(n.func,ast.Attribute) or n.func.attr!='add_middleware':continue
            if not isinstance(n.func.value,ast.Name) or n.func.value.id!='app':continue
            cls=n.args[0].id
            if cls=='CORSMiddleware':
                app.add_middleware(CORSMiddleware,allow_origins=['https://nudashboard.com'],allow_methods=['*'],allow_headers=['*']);continue
            if cls=='ScopedJobBoundary':
                app.add_middleware(runtime.ScopedJobBoundary,load_jobs=lambda:self.config);continue
            kwargs={'users':SimpleNamespace(resolve=users)}
            if cls in {'CompensationBoundary','MetricReadBoundary'}:kwargs['allowed_emails']=[]
            if cls in {'WorkflowReadBoundary','ClinicalReadBoundary','CoreReadBoundary','MetricReadBoundary','FinancialReadBoundary','RcmSnapshotBoundary'}:kwargs['office_to_location']={OFFICE:'synthetic-office'}
            if cls=='RcmSnapshotBoundary':kwargs['location_names']=lambda:{}
            app.add_middleware(getattr(runtime,cls),**kwargs)
        async def handler(request:Request):
            self.handled.append((request.method,request.url.path))
            return {'synthetic':True}
        mcp=None
        if actual_mcp:
            mcp=extract(source,'mcp_proxy',{'Request':Request,'FastAPIResponse':Response,
                'os':SimpleNamespace(environ={'MCP_SERVER_PORT':'5222'})},strip_decorators=True)
        # Retain each declaration's actual app-key dependency, never execute body.
        seen=set()
        for node in tree.body:
            if not isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)):continue
            for dec in node.decorator_list:
                if not isinstance(dec,ast.Call) or not isinstance(dec.func,ast.Attribute) or dec.func.attr not in {'get','post','put','patch','delete','head','options','api_route'}:continue
                if not isinstance(dec.func.value,ast.Name) or dec.func.value.id!='app':continue
                path=ast.literal_eval(dec.args[0])
                methods=([dec.func.attr.upper()] if dec.func.attr!='api_route' else
                    ast.literal_eval(next(kw.value for kw in dec.keywords if kw.arg=='methods')))
                uses=any(isinstance(n,ast.Call) and isinstance(n.func,ast.Name) and n.func.id=='Depends' and n.args and isinstance(n.args[0],ast.Name) and n.args[0].id=='verify_api_key' for n in ast.walk(node))
                for method in methods:
                    if (method,path) in seen:continue
                    seen.add((method,path))
                    app.add_api_route(path,mcp if actual_mcp and node.name=='mcp_proxy' else handler,
                        methods=[method],dependencies=[Depends(dependency)] if uses else [])
        return self.enterContext(TestClient(app))


class FrameworkTests(AsgiCase):
    def test_all_28_reader_routes_survive_synthetic_rotation_on_both_entries(self):
        cases=0
        for entry in preparation.REVIEWED_SHA256:
            client=self.client(entry)
            for name,paths in READER_PATHS.items():
                for path in sorted(paths):
                    for app_key in [CURRENT_KEY,OLD_KEY,'synthetic-invalid',None]:
                        with self.subTest(entry=entry,reader=name,path=path,key_mode='absent' if app_key is None else 'present'):
                            headers={'Authorization':'Bearer '+TOKENS[name]}
                            if app_key is not None:headers['X-API-Key']=app_key
                            result=client.get(path,headers=headers)
                            self.assertEqual(result.status_code,200)
                            self.assertEqual(result.json(),{'synthetic':True});cases+=1
        self.assertEqual(cases,224)

    def test_prepatch_reproduces_all_five_reader_failures(self):
        client=self.client(candidate=False)
        representative={'dashboard-validator':'/v2/production/by-provider','reconciliation-validator':'/v2/production/summary',
            'data-validator':'/v2/goals','cache-prewarmer':'/v2/rcm/ar-aging-official','collab-daily-report':'/v2/rcm/ar-location-health'}
        for name,path in representative.items():
            self.assertEqual(client.get(path,headers={'Authorization':'Bearer '+TOKENS[name],'X-API-Key':OLD_KEY}).status_code,401)
            self.assertEqual(client.get(path,headers={'Authorization':'Bearer '+TOKENS[name],'X-API-Key':CURRENT_KEY}).status_code,200)

    def test_missing_invalid_expired_disabled_and_duplicate_job_tokens_fail(self):
        client=self.client();path='/v2/goals';valid='Bearer '+TOKENS['data-validator']
        for h in [{},{'Authorization':'Bearer ndjob_'+'z'*43},{'Authorization':'Basic synthetic'},
                [('Authorization',valid),('Authorization',valid)]]:
            self.assertIn(client.get(path,headers=h).status_code,(401,403))
        job=next(j for j in self.config['jobs'] if j['id']=='data-validator')
        for changes in [{'enabled':False},{'expires_at':'2000-01-01T00:00:00Z'},{'routes':[]}]:
            old=dict(job);job.update(changes)
            self.assertIn(client.get(path,headers={'Authorization':valid,'X-API-Key':CURRENT_KEY}).status_code,(401,403,503))
            job.clear();job.update(old)
        self.assertEqual(self.handled,[])

    def test_off_scope_writes_and_registry_only_expansion_stay_denied(self):
        client=self.client()
        for name,paths in READER_PATHS.items():
            headers={'Authorization':'Bearer '+TOKENS[name],'X-API-Key':CURRENT_KEY}
            for method,path in [('GET','/v2/offices'),('POST',next(iter(paths))),('GET','/mcp'),('GET','/v2/goals/')]:
                self.assertIn(client.request(method,path,headers=headers).status_code,(401,403))
        job=next(j for j in self.config['jobs'] if j['id']=='data-validator')
        job['routes'].append({'method':'GET','path':'/v2/payroll/employees'})
        self.assertEqual(client.get('/v2/payroll/employees',headers={'Authorization':'Bearer '+TOKENS['data-validator']}).status_code,401)
        self.assertEqual(self.handled,[])

    def test_human_sessions_and_separate_plaid_reader_are_unchanged(self):
        before=self.client(candidate=False);after=self.client()
        for token in ['synthetic-admin-session','synthetic-office-session','synthetic-invalid-session']:
            for key in [CURRENT_KEY,OLD_KEY,None]:
                headers={'Authorization':'Bearer '+token}
                if key:headers['X-API-Key']=key
                for path in ['/v2/production/summary','/v2/expenses/summary','/v2/payroll/runs']:
                    a=before.get(path,headers=headers);b=after.get(path,headers=headers)
                    self.assertEqual((a.status_code,a.content),(b.status_code,b.content))
        for client in [before,after]:
            self.assertEqual(client.get('/plaid/accounts',headers={'Authorization':'Bearer '+TOKENS['plaid-sync']}).status_code,200)
        # These are registered synthetic routes: explicitly require reachability.
        for client in [before,after]:
            for path in ['/.well-known/oauth-authorization-server','/health']:
                result=client.get(path)
                self.assertEqual(result.status_code,200)
                self.assertEqual(result.json(),{'synthetic':True})

    def test_missing_helper_preserves_legacy_key_and_denies_exception_without_500(self):
        for entry in preparation.REVIEWED_SHA256:
            client=self.client(entry)
            with patch.dict(sys.modules,{'api_reader_compatibility':None}):
                for key,status in [(CURRENT_KEY,200),(OLD_KEY,401),('synthetic-invalid',401),(None,401)]:
                    headers={'Authorization':'Bearer '+TOKENS['data-validator']}
                    if key is not None:headers['X-API-Key']=key
                    result=client.get('/v2/goals',headers=headers)
                    self.assertEqual(result.status_code,status)
                    if status==401:self.assertEqual(result.json(),{'detail':'Invalid or missing API key'})

    def test_actual_mcp_proxy_preserves_paths_methods_and_separate_auth(self):
        import httpx
        original_async_client=httpx.AsyncClient
        token='synthetic-separate-mcp-token-value-over-32-characters'
        class TokenVerifier:
            def __init__(self,**kwargs):pass
        verifier=extract((INPUTS/'mcp_server.py').read_text(),'EnvironmentTokenVerifier',{
            'TokenVerifier':TokenVerifier,'AccessToken':SimpleNamespace,'secrets':secrets,
            'CHATGPT_MCP_TOKEN':token})()
        forwarded=[]
        async def upstream(request):
            forwarded.append((str(request.url),request.method,dict(request.headers),request.content))
            bearer=request.headers.get('Authorization','').removeprefix('Bearer ')
            allowed=await verifier.verify_token(bearer)
            return httpx.Response(200 if allowed else 401,json={'synthetic_mcp':bool(allowed)})
        transport=httpx.MockTransport(upstream)
        def offline_client(**kwargs):
            return original_async_client(transport=transport,**kwargs)
        for entry in preparation.REVIEWED_SHA256:
            for candidate in [False,True]:
                client=self.client(entry,candidate=candidate,actual_mcp=True)
                with patch.object(httpx,'AsyncClient',side_effect=offline_client):
                    for path,target in [('/mcp','http://127.0.0.1:5222'),('/mcp/mcp','http://127.0.0.1:5222/mcp')]:
                        for method in ['GET','POST']:
                            for bearer in [token,'synthetic-wrong-mcp',CURRENT_KEY,'']:
                                headers={'X-API-Key':OLD_KEY,'Content-Type':'application/json'}
                                if bearer:headers['Authorization']='Bearer '+bearer
                                before=len(forwarded)
                                body=b'{"synthetic":true}' if method=='POST' else b''
                                result=client.request(method,path,headers=headers,content=body)
                                self.assertEqual(result.status_code,200 if bearer==token else 401)
                                self.assertEqual(result.json(),{'synthetic_mcp':bearer==token})
                                self.assertEqual(len(forwarded),before+1)
                                url,verb,sent,payload=forwarded[-1]
                                self.assertEqual(url.rstrip('/'),target)
                                self.assertEqual(verb,method)
                                self.assertEqual(sent['authorization'],headers.get('Authorization',''))
                                self.assertEqual(payload,body)
                                self.assertNotIn('x-api-key',sent)
                        before=len(forwarded)
                        response=client.options(path)
                        self.assertEqual(response.status_code,200)
                        self.assertEqual(response.headers['access-control-allow-methods'],'GET, POST, OPTIONS')
                        self.assertEqual(len(forwarded),before)
                    before=len(forwarded)
                    self.assertEqual(client.get('/mcp/mcp',headers={'Authorization':'Bearer '+TOKENS['data-validator']}).status_code,403)
                    self.assertEqual(len(forwarded),before)


class AgentVerifierTests(unittest.IsolatedAsyncioTestCase):
    async def test_actual_mcp_verifier_uses_separate_identity_not_application_key(self):
        class TokenVerifier:
            def __init__(self,**kwargs):pass
        namespace={'TokenVerifier':TokenVerifier,'AccessToken':SimpleNamespace,'secrets':secrets,
            'CHATGPT_MCP_TOKEN':'synthetic-separate-mcp-token-value-over-32-characters'}
        verifier=extract((INPUTS/'mcp_server.py').read_text(),'EnvironmentTokenVerifier',namespace)()
        for invalid in ['',OLD_KEY,CURRENT_KEY,TOKENS['data-validator']]:
            self.assertIsNone(await verifier.verify_token(invalid))
        access=await verifier.verify_token(namespace['CHATGPT_MCP_TOKEN'])
        self.assertIsNotNone(access)
        self.assertEqual(access.token,namespace['CHATGPT_MCP_TOKEN'])


class CallerTests(AsgiCase):
    def test_actual_five_request_helpers_reach_candidate_without_new_credentials(self):
        import api_background_reads
        import nudashboard_read_identity
        client=self.client();calls=[]
        def credential(path):
            name=Path(path).stem
            return {'id':name,'token':TOKENS[name],'routes':list(READER_PATHS[name])}
        self.enterContext(patch.object(runtime,'private_json',side_effect=credential))
        self.enterContext(patch.object(api_background_reads,'private_credential',side_effect=credential))
        self.enterContext(patch.object(nudashboard_read_identity,'private_credential',side_effect=credential))
        def dispatch(url,headers,**kwargs):
            parts=urlsplit(url);target=parts.path+('?' + parts.query if parts.query else '')
            calls.append({'path':parts.path,'headers':dict(headers)})
            response=client.get(target,headers=headers)
            self.assertEqual(response.status_code,200)
            return response
        class OpenResponse:
            def __init__(self,response):self.response=response
            def read(self):return self.response.content
            def __enter__(self):return self
            def __exit__(self,*args):pass
        def open_request(request,**kwargs):return OpenResponse(dispatch(request.full_url,dict(request.header_items()),**kwargs))
        def request_get(url,**kwargs):
            self.assertFalse(kwargs.get('allow_redirects',True))
            return dispatch(url,**kwargs)
        self.enterContext(patch.object(runtime,'validator_open',side_effect=open_request))
        self.enterContext(patch.object(nudashboard_read_identity,'read_open',side_effect=open_request))
        base={'API_URL':'https://api.nudashboard.com','API_KEY':OLD_KEY,'json':json,'urllib':urllib}
        for filename,path in [('validate_dashboard.py','v2/production/by-provider'),('validate_reconciliation.py','/v2/production/summary')]:
            helper=extract((INPUTS/filename).read_text(),'api_get',dict(base))
            self.assertEqual(helper(path),{'synthetic':True})
        helper=extract((INPUTS/'validate_data.py').read_text(),'api',{
            'API_BASE':'https://api.nudashboard.com/v2','HEADERS':{'X-API-Key':OLD_KEY},'requests':SimpleNamespace(get=request_get)})
        self.assertEqual(helper('/goals'),{'synthetic':True})
        log=SimpleNamespace(info=lambda *a,**k:None,warning=lambda *a,**k:None,error=lambda *a,**k:None)
        helper=extract((INPUTS/'daily_report.py').read_text(),'_fetch_nudash',{
            'os':SimpleNamespace(environ={'NUDASHBOARD_API_KEY':OLD_KEY}),
            '_NUDASH_BASE':'http://127.0.0.1:8001','_NUDASH_TIMEOUT':5,'logger':log,
            '_urllib_request':urllib.request,'json':json,'_json':json})
        self.assertEqual(helper('/v2/rcm/ar-location-health'),{'synthetic':True})
        # Stop after one prewarm iteration. Neither real sleep nor real requests run.
        class StopIterationOnly(BaseException):pass
        def sleep(seconds):
            if seconds==600:raise StopIterationOnly()
        helper=extract((INPUTS/'main.py').read_text(),'_prewarm_caches_thread',{
            'os':SimpleNamespace(environ={'NUDASHBOARD_API_KEY':OLD_KEY,'PORT':'8001'}),'logger':log})
        with patch.dict(sys.modules,{'requests':SimpleNamespace(get=request_get),'time':SimpleNamespace(sleep=sleep)}):
            with self.assertRaises(StopIterationOnly):helper()
        self.assertEqual(len(calls),6)
        for item in calls:
            lower={k.lower():v for k,v in item['headers'].items()}
            self.assertTrue(lower['authorization'].startswith('Bearer ndjob_'))
            self.assertEqual(lower['x-api-key'],OLD_KEY)


if __name__=='__main__':unittest.main()
