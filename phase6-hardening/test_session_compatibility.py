"""Candidate-only requests and real guards; all business effects intercepted."""
import ast
from dataclasses import replace
import importlib.util
import json
import os
from pathlib import Path
from types import SimpleNamespace
from typing import Optional
import unittest
from unittest.mock import patch

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient
import api_access_runtime as runtime
from api_identity import AccessFailure, JobResolver, UserIdentity, forward_identity
from api_payroll_policy import authenticate_payroll_request
from api_session_compatibility import ROUTES, verified_human_request
import test_reader_compatibility as old
import test_api_order_policy as order
import test_api_report_framework as report

PACKAGE = Path(os.environ['NDASH_SESSION_PACKAGE'])
MATRIX_COUNTS = {}
spec = importlib.util.spec_from_file_location('session_preparation', Path(__file__).parent.parent/'tools/prepare-session-compatibility.py')
preparation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preparation)


class SessionCase(unittest.TestCase):
    def setUp(self):
        self.config = old.registry()
        self.humans = {
            'admin': replace(old.users('synthetic-admin-session'), email='synthetic@example.invalid'),
            'office': replace(old.users('synthetic-office-session'), permissions=frozenset({'performance.kpis.main.view'})),
            'staff': replace(old.users('synthetic-office-session'), role='staff', permissions=frozenset()),
            'disabled-page': replace(old.users('synthetic-office-session'),
                permissions=frozenset({'performance.kpis.main.view'}),
                disabled_permissions=frozenset({'performance.kpis.main.view'})),
        }
        self.handled = []
        self.enterContext(patch.object(runtime, 'job_configuration', side_effect=lambda: self.config))
        self.enterContext(patch.dict(__import__('sys').modules, {'otp_auth': SimpleNamespace(_load_sb=lambda: {})}))
        self.enterContext(patch.object(runtime, 'authorize_payroll', side_effect=lambda req, load:
            authenticate_payroll_request(req, SimpleNamespace(resolve=self.resolve), JobResolver(lambda: self.config))))

    def resolve(self, token):
        if token not in self.humans:
            raise AccessFailure(401)
        return self.humans[token]

    def client(self, entry='main.py', *, candidate=True, actual_mcp=False):
        source = (PACKAGE/entry if candidate else old.INPUTS/entry).read_text()
        tree = ast.parse(source)
        namespace = dict(Optional=Optional, Request=Request, Query=Query, Header=Header,
            HTTPException=HTTPException, NUDASHBOARD_API_KEY=old.CURRENT_KEY,
            FastAPIResponse=Response, os=SimpleNamespace(environ={'MCP_SERVER_PORT': '5222'}))
        dependency = old.extract(source, 'verify_api_key', dict(namespace))
        app = FastAPI(redirect_slashes=False)
        for n in ast.walk(tree):
            if not isinstance(n, ast.Call) or not isinstance(n.func, ast.Attribute) or n.func.attr != 'add_middleware':
                continue
            if not isinstance(n.func.value, ast.Name) or n.func.value.id != 'app':
                continue
            cls = n.args[0].id
            if cls == 'CORSMiddleware':
                app.add_middleware(CORSMiddleware, allow_origins=['https://nudashboard.com'], allow_methods=['*'], allow_headers=['*'])
                continue
            if cls == 'ScopedJobBoundary':
                app.add_middleware(runtime.ScopedJobBoundary, load_jobs=lambda: self.config)
                continue
            kwargs = {'users': SimpleNamespace(resolve=self.resolve)}
            if cls in {'CompensationBoundary', 'MetricReadBoundary'}:
                kwargs['allowed_emails'] = ['synthetic@example.invalid']
            if cls in {'WorkflowReadBoundary', 'ClinicalReadBoundary', 'CoreReadBoundary', 'MetricReadBoundary', 'FinancialReadBoundary', 'RcmSnapshotBoundary'}:
                kwargs['office_to_location'] = {old.OFFICE: '111'}
            if cls == 'RcmSnapshotBoundary':
                kwargs['location_names'] = lambda: {}
            app.add_middleware(getattr(runtime, cls), **kwargs)

        async def handler(request: Request):
            self.handled.append((request.method, request.url.path))
            return {'synthetic': True}
        seen = set()
        for node in tree.body:
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            for dec in node.decorator_list:
                if not isinstance(dec, ast.Call) or not isinstance(dec.func, ast.Attribute) or dec.func.attr not in {'get','post','put','patch','delete','head','options','api_route'}:
                    continue
                if not isinstance(dec.func.value, ast.Name) or dec.func.value.id != 'app':
                    continue
                path = ast.literal_eval(dec.args[0])
                methods = [dec.func.attr.upper()] if dec.func.attr != 'api_route' else ast.literal_eval(next(k.value for k in dec.keywords if k.arg == 'methods'))
                uses = any(isinstance(n, ast.Call) and isinstance(n.func, ast.Name) and n.func.id == 'Depends' and n.args and isinstance(n.args[0], ast.Name) and n.args[0].id == 'verify_api_key' for n in ast.walk(node))
                endpoint = handler
                if node.name in preparation.INLINE:
                    # Keep the real signature and actual inline key guard. Stop
                    # before any stream/database/order/provider business body.
                    clone = ast.parse(ast.unparse(node)).body[0]
                    clone.decorator_list = []
                    guard_index = next(i for i, n in enumerate(clone.body)
                        if isinstance(n, ast.If) and 'NUDASHBOARD_API_KEY' in ast.unparse(n.test))
                    clone.body = clone.body[:guard_index+1] + ast.parse("return {'synthetic': True}").body
                    ns = dict(namespace)
                    exec(compile(ast.fix_missing_locations(ast.Module(body=[clone], type_ignores=[])), 'actual-inline-guard', 'exec'), ns)
                    endpoint = ns[node.name]
                elif node.name == 'mcp_proxy' and actual_mcp:
                    endpoint = old.extract(source, node.name, dict(namespace), strip_decorators=True)
                elif node.name in {'ar_patients','compliance_status'}:
                    # Reviewed hard denial/static stub only; never a data reader.
                    endpoint = old.extract(source, node.name, dict(namespace), strip_decorators=True)
                for method in methods:
                    if (method, path) in seen:
                        continue
                    seen.add((method, path))
                    app.add_api_route(path, endpoint, methods=[method], dependencies=[Depends(dependency)] if uses else [])
        return self.enterContext(TestClient(app))


def concrete(path):
    import re
    return re.sub(r'\{[^}]+\}', old.OFFICE, path)


class SessionFrameworkTests(SessionCase):
    def test_all_reviewed_human_routes_preserve_existing_authorization_across_key_modes(self):
        failures = []
        checks = 0
        baseline_matches = 0
        allowed = 0
        for entry in reader_entries():
            client = self.client(entry)
            original = self.client(entry, candidate=False)
            for method, path in sorted(ROUTES - {('POST','/v2/reports/export')}):
                path = concrete(path)
                if path == '/amazon/products/search':
                    path += '?q=synthetic'
                for identity in ['admin', 'office', 'staff', 'disabled-page', 'invalid', None]:
                    headers = {} if identity is None else {'Authorization': 'Bearer '+identity}
                    baseline = client.request(method, path, headers={**headers, 'X-API-Key': old.CURRENT_KEY})
                    prior = original.request(method, path, headers={**headers, 'X-API-Key': old.CURRENT_KEY})
                    self.assertEqual((baseline.status_code,baseline.content),(prior.status_code,prior.content),
                                     (entry,method,path,identity))
                    baseline_matches += 1
                    allowed += baseline.status_code == 200
                    for key in [old.OLD_KEY, 'synthetic-invalid', None]:
                        candidate_headers = dict(headers)
                        if key is not None:
                            candidate_headers['X-API-Key'] = key
                        result = client.request(method, path, headers=candidate_headers)
                        checks += 1
                        if result.status_code != baseline.status_code:
                            failures.append((entry, method, path, identity, baseline.status_code, result.status_code))
        self.assertEqual(failures, [])
        self.assertEqual(checks, 2 * 110 * 6 * 3)
        self.assertGreaterEqual(allowed, 200)
        MATRIX_COUNTS.update(key_mode_comparisons=checks,original_policy_comparisons=baseline_matches,
                             permitted_baselines=allowed,denied_or_validation_baselines=baseline_matches-allowed)

    def test_disabled_patient_detail_and_legacy_static_stubs_are_unchanged(self):
        # These have no current human policy/consumer to migrate. Do not turn a
        # dormant endpoint into a new grant or silently make a key-only API public.
        for entry in reader_entries():
            for candidate in [False,True]:
                client=self.client(entry,candidate=candidate)
                for path,accepted in [('/v2/ar/patients?locationId=111',403),
                                      ('/v2/compliance',200),('/v2/compliance/status',200)]:
                    for key in [old.CURRENT_KEY,old.OLD_KEY,None]:
                        headers={'Authorization':'Bearer admin'}
                        if key is not None:headers['X-API-Key']=key
                        response=client.get(path,headers=headers)
                        self.assertEqual(response.status_code,accepted if key==old.CURRENT_KEY else 401)
                        if response.status_code==200:
                            self.assertEqual(response.json()['overallStatus'],'not_configured')
                            self.assertEqual(response.json()['checks'],[])

    def test_five_readers_keep_exact_scopes_and_mcp_separate(self):
        for entry in reader_entries():
            client = self.client(entry)
            for name, paths in old.READER_PATHS.items():
                headers = {'Authorization': 'Bearer '+old.TOKENS[name]}
                for path in paths:
                    self.assertEqual(client.get(path, headers=headers).status_code, 200)
                for method, path in [('POST','/v2/goals'), ('GET','/v2/offices'), ('POST','/v2/reports/export'), ('GET','/mcp')]:
                    self.assertIn(client.request(method, path, headers=headers).status_code, (401,403))
            for token in ['plaid-sync']:
                self.assertEqual(client.get('/plaid/accounts', headers={'Authorization':'Bearer '+old.TOKENS[token]}).status_code, 200)

    def test_expiry_disable_scope_and_duplicate_identity_still_reject(self):
        for entry in reader_entries():
            client = self.client(entry)
            token = old.TOKENS['data-validator']
            job = next(j for j in self.config['jobs'] if j['id']=='data-validator')
            for change in [{'enabled':False}, {'expires_at':'2000-01-01T00:00:00Z'}, {'routes':[]}]:
                before = dict(job)
                job.update(change)
                self.assertIn(client.get('/v2/goals', headers={'Authorization':'Bearer '+token}).status_code, (401,403,503))
                job.clear(); job.update(before)
            for path in ['/v2/production/summary','/v2/payroll/runs','/amazon/order-requests','/v2/stream']:
                self.assertIn(client.get(path, headers=[('Authorization','Bearer admin'),('Authorization','Bearer admin')]).status_code, (401,403))
                self.assertEqual(client.get(path, headers={'Authorization':'Bearer expired'}).status_code, 401)

    def test_office_and_disabled_grants_remain_enforced(self):
        for entry in reader_entries():
            client = self.client(entry)
            own = '/v2/production/summary?officeId='+old.OFFICE
            other = '/v2/production/summary?officeId=00000000-0000-4000-8000-000000000099'
            self.assertEqual(client.get(own, headers={'Authorization':'Bearer office'}).status_code, 200)
            self.assertEqual(client.get(other, headers={'Authorization':'Bearer office'}).status_code, 403)
            self.assertEqual(client.get(own, headers={'Authorization':'Bearer disabled-page'}).status_code, 403)

    def test_missing_helper_fails_closed_without_server_error(self):
        import sys
        client = self.client()
        with patch.dict(sys.modules, {'api_session_compatibility':None}):
            for path in ['/v2/production/summary','/v2/payroll/runs','/amazon/order-requests','/v2/stream']:
                self.assertEqual(client.get(path, headers={'Authorization':'Bearer admin'}).status_code, 401)
                self.assertEqual(client.get(path, headers={'Authorization':'Bearer admin','X-API-Key':old.CURRENT_KEY}).status_code, 200)


def reader_entries():
    return ('main.py', 'main_candidate.py')


class CandidatePackageTests(unittest.TestCase):
    def test_exact_seven_payloads_and_drift_rejection(self):
        hashes = preparation.verify_package(PACKAGE, old.INPUTS)
        self.assertEqual(len(hashes), 7)
        for name in preparation.REVIEWED_SHA256:
            with self.assertRaises(ValueError):
                preparation.candidate(name, (old.INPUTS/name).read_bytes()+b'\n')

    def test_partial_modified_symlinked_or_extra_payload_is_rejected(self):
        import tempfile
        with tempfile.TemporaryDirectory() as folder:
            target=Path(folder)
            payloads=preparation.expected_payloads(old.INPUTS)
            for name,data in payloads.items():
                (target/name).write_bytes(data)
            helper=target/'api_session_compatibility.py'
            helper.unlink()
            with self.assertRaises(ValueError):preparation.verify_package(target,old.INPUTS)
            helper.write_bytes(payloads[helper.name]+b'\n')
            with self.assertRaises(ValueError):preparation.verify_package(target,old.INPUTS)
            helper.unlink();helper.symlink_to(PACKAGE/helper.name)
            with self.assertRaises(ValueError):preparation.verify_package(target,old.INPUTS)
            helper.unlink();helper.write_bytes(payloads[helper.name])
            (target/'api_identity.py').write_text('# unexpected module')
            with self.assertRaises(ValueError):preparation.verify_package(target,old.INPUTS)

    def test_original_identity_provider_and_legacy_issuer_code_is_preserved(self):
        for entry in reader_entries():
            a, b = ast.parse((old.INPUTS/entry).read_text()), ast.parse((PACKAGE/entry).read_text())
            for name in ['issue_token','gusto_callback','amazon_callback']:
                first = next(n for n in a.body if getattr(n,'name',None)==name)
                second = next(n for n in b.body if getattr(n,'name',None)==name)
                self.assertEqual(ast.dump(first, include_attributes=False),ast.dump(second, include_attributes=False))

    def test_removed_key_checks_do_not_feed_an_unmigrated_downstream_key_consumer(self):
        for entry in reader_entries():
            tree=ast.parse((old.INPUTS/entry).read_text())
            for node in tree.body:
                if not isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)):
                    continue
                # These dependencies are declared for enforcement, not as a
                # credential value subsequently handed to another transport.
                for default in node.args.defaults+node.args.kw_defaults:
                    if isinstance(default,ast.Call) and isinstance(default.func,ast.Name) and default.func.id=='Depends':
                        self.assertFalse(default.args and isinstance(default.args[0],ast.Name)
                                         and default.args[0].id=='verify_api_key',node.name)
                if node.name in preparation.INLINE:
                    remainder=[n for n in node.body if not (isinstance(n,ast.If) and 'NUDASHBOARD_API_KEY' in ast.unparse(n.test))]
                    for statement in remainder:
                        self.assertFalse(any(isinstance(n,ast.Name) and n.id in {'x_api_key','X_API_Key'} for n in ast.walk(statement)),node.name)
        tree=ast.parse((PACKAGE/'report_export.py').read_text())
        self.assertFalse(any(isinstance(n,ast.Dict) and any(isinstance(k,ast.Constant) and k.value=='X-API-Key' for k in n.keys) for n in ast.walk(tree)))

    def test_human_helper_never_accepts_header_only_or_unrelated_actor(self):
        scope = {'type':'http','method':'GET','path':'/v2/production/summary',
            'headers':[(b'authorization',b'Bearer admin')], 'state':{'dashboard_actor':old.users('synthetic-admin-session')}}
        self.assertFalse(verified_human_request(scope))
        ctx = forward_identity.set('Bearer admin')
        try:
            self.assertTrue(verified_human_request(scope))
            for change in [{'state':{}}, {'method':'DELETE'}, {'path':'/unknown'}, {'headers':scope['headers']*2},
                           {'path':'/oauth2/token'}, {'path':'/mcp'}, {'type':'websocket'}]:
                self.assertFalse(verified_human_request({**scope, **change}))
        finally:
            forward_identity.reset(ctx)


class CandidateOrderTests(order.OrderTests):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {'NDASH_API_TEMPLATE':str(PACKAGE/'main.py')}))
        super().setUp()

    def call(self, method='POST', path=order.REQUESTS, token='verified', **kw):
        headers = {} if token is None else {'Authorization':'Bearer '+token}
        return self.client.request(method, path, headers=headers, **kw)


class CandidateReportTests(report.ReportFrameworkTests):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {'NDASH_REPORT_TEMPLATE':str(PACKAGE/'report_export.py')}))
        super().setUp()

    test_application_key_still_required = None

    def test_authorized_export_survives_all_key_modes_with_verified_audit(self):
        # Replace the historical legacy-key expectation with the proposed
        # authenticated export behavior; preserve all inherited identity tests.
        for key in ['app-key','synthetic-new','synthetic-old',None]:
            headers = {'Authorization':'Bearer valid-sa'}
            if key is not None:
                headers['X-API-Key'] = key
            before = len(self.audits)
            response = self.client.post('/v2/reports/export', json=self.body, headers=headers)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(self.audits), before+1)
            self.assertEqual(self.audits[-1]['user_id'], report.USER.id)


class ReportForwardingTests(SessionCase):
    def test_actual_export_helper_preserves_human_bearer_without_any_application_key(self):
        import urllib.request
        from urllib.parse import urlsplit
        helper = old.extract((PACKAGE/'report_export.py').read_text(), '_api_get',
            {'HTTPException':HTTPException,'urllib':urllib,'json':json})
        calls = []
        for entry in reader_entries():
            client = self.client(entry)
            def intercept(request, **kwargs):
                self.assertIsNone(request.get_header('X-api-key'))
                response = client.get(urlsplit(request.full_url).path, headers=dict(request.header_items()))
                calls.append(response.status_code)
                class Reply:
                    def __enter__(self):return self
                    def __exit__(self,*args):pass
                    def read(self):return response.content
                return Reply()
            ctx = forward_identity.set('Bearer admin')
            try:
                with patch.object(runtime, 'validator_open', side_effect=intercept):
                    for key in [old.CURRENT_KEY,old.OLD_KEY,None]:
                        self.assertEqual(helper('/v2/production/summary',key), {'synthetic':True})
            finally:
                forward_identity.reset(ctx)
        self.assertEqual(calls, [200]*6)


if __name__ == '__main__':
    unittest.main()
