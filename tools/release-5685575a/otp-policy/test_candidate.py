"""Normal FastAPI routes in memory. No network, private configuration, subprocess or delivery."""
from pathlib import Path
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
import ast, copy, json, os, socket, subprocess, sys, tempfile, types, unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
import requests

from prepare import prepare, TEMPLATE
import login_otp_policy

HERE = Path(__file__).resolve().parent
SRC = HERE.parents[2] / "recovered-backend/templates/middleware/otp_auth.py.in"
UID = "00000000-0000-4000-8000-000000000001"
DID = "00000000-0000-4000-8000-000000000002"
DEFAULT = {"otp_enabled": True, "otp_enforced_roles": ["staff", "super_admin"]}


class RowResponse:
    def __init__(self, rows, status=200):
        self.status_code = status
        self.rows = rows
        self.text = ""
    def json(self):
        return copy.deepcopy(self.rows)


class Store:
    RequestException = requests.RequestException

    def __init__(self):
        self.profile = {"id": UID, "role": "staff", "status": "Active", "is_active": True,
                        "is_approved": True, "email": "person@inert.invalid"}
        self.policy = [{"value": copy.deepcopy(DEFAULT)}]
        self.devices = []
        self.events = []
        self.challenges = []
        self.writes = []
        self.audit_ok = True
        self.unavailable = set()

    def get(self, table, *, params, **kwargs):
        if table in self.unavailable:
            return RowResponse(None, 503)
        if table == "user_profiles":
            assert params["id"] == "eq."+UID
            return RowResponse([self.profile])
        if table == "site_settings":
            assert params == {"key": "eq.otp_config", "select": "value", "limit": "2"}
            return RowResponse(self.policy)
        if table == "trusted_devices":
            assert params["user_id"] == "eq."+UID
            return RowResponse(self.devices)
        if table == "otp_challenges":
            assert params["user_id"] == "eq."+UID
            return RowResponse(self.challenges)
        raise AssertionError("unexpected synthetic read")

    def post(self, table, *, json, **kwargs):
        self.writes.append(table)
        if table == "auth_audit_log":
            self.events.append(json['event_type'])
            return RowResponse([], 201 if self.audit_ok else 503)
        if table == "otp_challenges":
            assert json["user_id"] == UID
            self.challenges = [{**json,"id": DID,"attempts":0}]
            return RowResponse([],201)
        raise AssertionError("unexpected synthetic insert")

    def patch(self, url, *, json, **kwargs):
        table = url.split("?")[0]
        self.writes.append(table)
        if table == "trusted_devices":
            params = kwargs["params"]
            assert params["user_id"]=="eq."+UID and params["id"]=="eq."+DID
            assert params["revoked_at"]=="is.null" and params["expires_at"].startswith("gt.")
            assert params["token_hash"].startswith("eq.") and kwargs['headers']['Prefer']=='return=representation'
            return RowResponse([{"id":DID}])
        if table == "otp_challenges":
            return RowResponse([],204)
        raise AssertionError("unexpected synthetic update")


class Rehearsal(unittest.TestCase):
    def setUp(self):
        self.stack = __import__('contextlib').ExitStack()
        self.addCleanup(self.stack.close)
        original_connect=socket.socket.connect
        def loopback(sock, address):
            if isinstance(address,tuple) and address[0] not in ('127.0.0.1','::1'): raise AssertionError('external network prohibited')
            return original_connect(sock,address)
        self.stack.enter_context(patch.object(socket.socket,'connect',loopback))
        self.stack.enter_context(patch.object(requests.Session,'request',side_effect=AssertionError('HTTP transport prohibited')))
        self.stack.enter_context(patch.object(subprocess,'Popen', side_effect=AssertionError("process launch prohibited")))
        self.stack.enter_context(patch.dict(sys.modules, {'dotenv':SimpleNamespace(load_dotenv=lambda *a, **k: False)}))
        self.store = Store()
        module=types.ModuleType("nu_offline_otp_candidate")
        module.__file__=str(HERE/"inert"/"middleware"/"otp_auth.py")
        # Fixed identities in the recovery template are Python literal slots.
        code=prepare(SRC.read_bytes()).decode()
        fake=__import__('re').sub(r"__NUDASHBOARD_CONFIG_LITERAL_\d{3}__",repr("qa@inert.invalid"),code)
        exec(compile(fake,'<offline-candidate>','exec'),module.__dict__)
        self.mod=module
        module._get_user_from_request=lambda request: {"id":UID,"email":"person@inert.invalid"}
        module._sb_url=lambda table: table
        module._sb_headers=lambda: {}
        module.http_requests=self.store
        module._get_client_ip=lambda request: None
        module.OTP_EMAIL_DRY_RUN=False
        module._generate_otp=lambda: "031249"
        self.mail_requests=[]
        module._send_otp_email=lambda *args:self.mail_requests.append('inert transport') is None
        app=FastAPI();app.include_router(module.router)
        self.client=self.stack.enter_context(TestClient(app))

    def call(self, route='check-trusted-device', body=None):
        return self.client.post('/v2/auth/'+route,json=body)
    def check(self, status, **fields):
        res=self.call();self.assertEqual(res.status_code,status)
        self.assertEqual(res.headers['cache-control'],'private, no-store')
        for key,val in fields.items():self.assertEqual(res.json()[key],val)
        return res

    def test_enabled_staff_receives_challenge_without_send(self):
        self.check(200,trusted=False,challenge_required=True)
        self.assertEqual(self.store.events,['device_trust_check_fail'])
        self.assertEqual(self.mail_requests,[])
    def test_legitimate_role_exemption_and_explicit_disabled(self):
        self.store.profile['role']='regional_manager'
        self.check(200,trusted=True,reason='role_exempt')
        self.store.policy=[{'value':{'otp_enabled':False,'otp_enforced_roles':[]}}]
        self.check(200,trusted=True,reason='otp_disabled')
        self.assertEqual(self.mail_requests,[])
    def test_missing_invalid_or_duplicate_policy_is_unavailable_for_each_operation(self):
        samples=[[],[{},{}],[{'value':{}}],[{'value':None}],
                 [{'value':{'otp_enabled':'false','otp_enforced_roles':['staff']}}],
                 [{'value':{'otp_enabled':True,'otp_enforced_roles':[]}}],
                 [{'value':{'otp_enabled':True,'otp_enforced_roles':['unknown']}}],
                 [{'value':{'otp_enabled':True,'otp_enforced_roles':['staff','staff']}}],
                 [{'value':dict(DEFAULT,otp_max_attempts=0)}]]
        for rows in samples:
            with self.subTest(shape=len(rows)):
                self.store.policy=rows
                for route,field,body in [('check-trusted-device','trusted',None),
                                           ('send-login-otp','sent',None),
                                           ('verify-login-otp','verified',{'otp_code':'031249','trust_device':False})]:
                    r=self.call(route,body)
                    self.assertEqual(r.status_code,503)
                    self.assertEqual(r.json(),{field:False,'reason':'otp_policy_unavailable'})
                    self.assertEqual(r.headers['cache-control'],'private, no-store')
        self.assertFalse(self.store.writes);self.assertFalse(self.mail_requests)
    def test_unavailable_store_then_retry_reads_real_policy_again(self):
        self.store.unavailable.add('site_settings')
        self.check(503,trusted=False,reason='otp_policy_unavailable')
        self.store.unavailable.clear()
        self.check(200,trusted=False,challenge_required=True)
    def test_audit_and_profile_source_outages_are_unavailable(self):
        self.store.profile['role']='regional_manager';self.store.audit_ok=False
        self.check(503,trusted=False,reason='otp_verifier_unavailable')
        self.store.unavailable.add('user_profiles')
        self.check(503,trusted=False,reason='otp_verifier_unavailable')
    def test_known_roles_agree_with_shared_identity_registry(self):
        text=(HERE.parents[2]/'phase6-hardening/api_identity.py').read_text(encoding='utf8')
        node=next(n for n in ast.parse(text).body if isinstance(n,ast.Assign) and any(getattr(v,'id',None)=='ROLES' for v in n.targets))
        self.assertEqual(login_otp_policy.KNOWN_ROLES,frozenset(ast.literal_eval(node.value.args[0])))
    def test_unapproved_or_inactive_cannot_get_decision(self):
        for key,value in [('is_active',False),('is_approved',False),('status','Inactive'),('role','')]:
            original=self.store.profile[key];self.store.profile[key]=value
            self.assertEqual(self.call().status_code,403)
            self.store.profile[key]=original
        self.assertFalse(self.store.writes)
    def test_normal_trusted_device_requires_matching_active_record(self):
        self.client.cookies.set('nu_device_token','a'*64)
        exp=(datetime.now(timezone.utc)+timedelta(days=2)).isoformat()
        self.store.devices=[{'id':DID,'user_id':UID,'expires_at':exp,'revoked_at':None}]
        self.check(200,trusted=True)
        self.assertIn('trusted_devices',self.store.writes)
        for expiry in [None,'bad','2025-01-01','2025-01-01T00:00:00Z']:
            self.store.devices[0]['expires_at']=expiry
            self.check(200,trusted=False,challenge_required=True)
        self.store.unavailable.add('trusted_devices')
        self.check(503,trusted=False,reason='otp_verifier_unavailable')
    def test_manual_staff_send_and_verify_use_existing_routes_without_external_delivery(self):
        self.assertTrue(self.call('send-login-otp').json()['sent'])
        self.assertEqual(self.mail_requests,['inert transport'])
        got=self.call('verify-login-otp',{'otp_code':'031249','trust_device':False})
        self.assertEqual(got.status_code,200)
        self.assertEqual(got.json(),{'verified':True,'device_trusted':False})
    def test_exempt_and_disabled_send_or_verify_have_no_side_effects(self):
        self.store.profile['role']='regional_manager'
        for enabled,reason in [(True,'role_exempt'),(False,'otp_disabled')]:
            self.store.policy=[{'value':dict(DEFAULT,otp_enabled=enabled)}]
            self.assertEqual(self.call('send-login-otp').json(),{'sent':False,'reason':reason})
            self.assertEqual(self.call('verify-login-otp',{'otp_code':'031249'}).json(),{'verified':False,'error':reason})
        self.assertFalse(self.mail_requests);self.assertFalse(self.store.writes)
    def test_original_template_is_pinned_and_unrelated_routes_are_identical(self):
        before=SRC.read_bytes();after=prepare(before)
        import hashlib
        self.assertEqual(hashlib.sha256(before).hexdigest(),TEMPLATE)
        def bodies(b):
            tree=ast.parse(b);return {n.name:ast.dump(n,include_attributes=False) for n in tree.body if isinstance(n,(ast.AsyncFunctionDef,ast.FunctionDef))}
        a,b=bodies(before),bodies(after)
        modified={k for k in a if b[k]!=a[k]}
        self.assertEqual(modified,{'check_trusted_device','send_login_otp','verify_login_otp','_audit_log'})
        with self.assertRaises(ValueError):prepare(before+b'\n')
if __name__=='__main__':
    unittest.main()
