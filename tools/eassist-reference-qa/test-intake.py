"""Verify the tracked intake reader and React display with synthetic responses, offline."""
import ast, io, json, pathlib, types, sys, subprocess
from unittest.mock import patch
D = pathlib.Path(__file__).resolve().parent
repo = D.parents[1]
class Refused(Exception):
    def __init__(self, status_code, detail):
        self.code = status_code
fn=next(n for n in ast.parse((repo/'recovered-backend/templates/middleware/main_candidate.py.in').read_text(encoding='utf-8')).body if isinstance(n,ast.FunctionDef) and n.name=='eassist_ingest_status')
fn.decorator_list=[];fn.returns=None
for arg in fn.args.args:arg.annotation=None
fn.args.defaults=[ast.Constant(None) for _ in fn.args.defaults]
names=['Barnegat','Brick','Eatontown','Staten Island']
keys={f'location-{n}':n for n in names};mapping={f'uuid-{n}':f'location-{n}' for n in names}
scope={'HTTPException':Refused,'OFFICE_TO_LOCATION':mapping,'LOCATION_NAMES':keys,'json':json}
exec(compile(ast.fix_missing_locations(ast.Module(body=[fn],type_ignores=[])),'pinned-intake','exec'),scope)
def call(location=None,uid=None,fail='',missing_rows=(),disputed_rows=()):
    reads=[]
    def get(url,**kwargs):
        reads.append('missing' if 'parser_status=eq.missing' in url else 'disputed' if 'staging_reason=eq.office_identity_conflict' in url else 'recent')
        key=reads[-1]
        if key==fail:return types.SimpleNamespace(status_code=503,json=lambda:None)
        for n in names:
            if location==mapping['uuid-'+n] or uid=='uuid-'+n:
                assert 'office_canonical=eq.'+n in url
        if key=='missing':rows=list(missing_rows)
        elif key=='disputed':rows=list(disputed_rows)
        else:rows=[{'office_canonical':n,'report_date':'2181-03-03','parser_status':'missing','email_received_at':None} for n in names]
        return types.SimpleNamespace(status_code=200,json=lambda:rows)
    request=types.SimpleNamespace(state=types.SimpleNamespace(dashboard_actor=types.SimpleNamespace(all_offices=False)))
    with patch.dict(sys.modules,{'requests':types.SimpleNamespace(get=get),'api_expense_read_policy':types.SimpleNamespace(expense_filter_literal=lambda s:s)}),patch('builtins.open',return_value=io.StringIO(json.dumps({'project_url':'https://synthetic.invalid','secret_key':'synthetic-fixture'}))):
        try:return scope['eassist_ingest_status'](request,location,uid),reads
        except Refused as refused:return refused.code,reads
cases=[]
for n in names[:3]:
    data,calls=call(uid='uuid-'+n)
    assert data['coverage']['expectedOffices']==[n] and data['coverage']['missingCount']==0
    assert list(data['latestReportByOffice'])==[n];assert calls==['missing','disputed','recent'];cases.append(n+' diagnostic scope and genuine empty missing list')
for stage in ['missing','disputed','recent']:
    assert call(fail=stage)[0]==502;cases.append(stage+' source failure is unknown')
for loc,id_ in [('no-such',None),(None,'no-such'),('location-Brick','uuid-Eatontown')]:
    assert call(loc,id_)==(400,[]);cases.append('unverified or inconsistent selector causes no source access')
# Identity-conflict ledger: a disputed office-day is withheld and never reported missing.
placeholders=[{'office_canonical':'Brick','report_date':'2181-03-03','parser_status':'missing'},{'office_canonical':'Eatontown','report_date':'2181-03-03','parser_status':'missing'}]
disputes=[{'office_canonical':'Brick','report_date':'2181-03-03','validation_status':'pending'},{'office_canonical':'Brick','report_date':'2181-03-03','validation_status':'pending'},{'office_canonical':'Staten Island','report_date':'2181-03-03','validation_status':'pending'}]
data,_=call(missing_rows=placeholders,disputed_rows=disputes)
assert [r['office_canonical'] for r in data['coverage']['missingReports']]==['Eatontown']
assert data['coverage']['disputedReports']==[{'office_canonical':'Brick','report_date':'2181-03-03','status':'disputed'}] and data['coverage']['disputedCount']==1
cases.append('disputed office-day withheld from missing, deduplicated, NJ-only')
data,_=call(uid='uuid-Eatontown',missing_rows=placeholders,disputed_rows=disputes)
assert data['coverage']['disputedReports']==[] and [r['office_canonical'] for r in data['coverage']['missingReports']]==['Eatontown']
cases.append('dispute for another office does not leak into a scoped office')
data,calls=call(uid='uuid-Staten Island')
assert data['coverage']['status']=='not_applicable' and data['coverage']['disputedReports']==[] and not calls;cases.append('SI explicitly inapplicable with zero calls')
data,_=call();assert list(data['latestReportByOffice'])==names[:3]
assert all(r['parser_status']=='missing' for r in data['latestReportByOffice'].values());cases.append('all-office placeholders carry intake status and no SI rows')
front=repo/'recovered-frontend/src/pages/rcm/components/EAssistReportsTab.jsx'
ui=(repo/'recovered-frontend')
out=subprocess.run(['node',str(D/'test-intake-render.cjs'),str(front),str(ui)],check=False,capture_output=True,text=True)
if out.returncode: raise AssertionError(out.stderr[:1900])
renders=json.loads(out.stdout)
print('Passed', len(cases), 'API checks and', len(renders), 'React checks.')
