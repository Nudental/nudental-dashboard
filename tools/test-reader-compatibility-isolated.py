"""Test private copies only. No production import/startup, network or deployment.

Requires the existing backend Python/FastAPI dependencies. --inputs must contain
reviewed private copies and ../input-manifest.json. --output must not exist.
Reports contain test identifiers and hashes only; detailed output stays private.
"""
import argparse
import ast
import gc
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from datetime import datetime, timezone


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--inputs',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    base=Path(__file__).resolve().parent.parent
    inputs=args.inputs.resolve(strict=True);output=args.output.resolve()
    if output.exists() or output.is_relative_to(base) or output.is_relative_to(inputs) or inputs.is_relative_to(output):
        raise ValueError('Output must be a new private directory outside source and inputs')
    for path in (inputs,output):
        if any(p in {'.openclaw','.config'} for p in path.parts):
            raise ValueError('Use private snapshot copies, never production directories')
    manifest=json.loads((inputs.parent/'input-manifest.json').read_text())
    for item in manifest['files']:
        name=item['name']
        if Path(name).name!=name or hashlib.sha256((inputs/name).read_bytes()).hexdigest()!=item['sha256']:
            raise ValueError('Private snapshot integrity check failed')
    os.umask(0o077);sys.dont_write_bytecode=True
    output.mkdir(mode=0o700);temp=output/'temp';temp.mkdir();tempfile.tempdir=str(temp)
    sys.path[:0]=[str(inputs),str(base/'phase6-hardening')]
    os.environ['NDASH_COMPAT_INPUTS']=str(inputs)
    blocked=[]
    def guard(event,values):
        if event in {'socket.connect','socket.connect_ex','subprocess.Popen','os.system','sqlite3.connect'}:
            blocked.append(event);raise RuntimeError('External side effect prohibited')
        if event=='open' and values and isinstance(values[0],(str,bytes)):
            path=Path(os.fsdecode(values[0])).resolve()
            parts=set(path.parts)
            if '.config' in parts or '.openclaw' in parts and '.venv' not in parts:
                blocked.append('production-file');raise RuntimeError('Production file access prohibited')
            mode=values[1] if len(values)>1 else None;flags=values[2] if len(values)>2 else 0
            writing=(isinstance(mode,str) and any(s in mode for s in 'wax+')) or (isinstance(flags,int) and flags&(os.O_WRONLY|os.O_RDWR|os.O_CREAT|os.O_TRUNC))
            if writing and not path.is_relative_to(output):
                blocked.append('outside-output-write');raise RuntimeError('Outside output write prohibited')
    sys.addaudithook(guard)
    spec=importlib.util.spec_from_file_location('prepare_compat',base/'tools/prepare-reader-compatibility.py')
    preparation=importlib.util.module_from_spec(spec);spec.loader.exec_module(preparation)
    artifacts=[]
    for name in preparation.REVIEWED_SHA256:
        data=preparation.candidate(name,(inputs/name).read_bytes());(output/name).write_bytes(data)
        artifacts.append({'name':name,'input_sha256':preparation.REVIEWED_SHA256[name],
            'candidate_sha256':hashlib.sha256(data).hexdigest()})
    helper=(base/'phase6-hardening/api_reader_compatibility.py').read_bytes()
    (output/'api_reader_compatibility.py').write_bytes(helper)
    artifacts.append({'name':'api_reader_compatibility.py','candidate_sha256':hashlib.sha256(helper).hexdigest()})
    mapping={'NDASH_API_TEMPLATE':output/'main.py','NDASH_REPORT_TEMPLATE':inputs/'report_export.py',
        'NDASH_OTP_TEMPLATE':inputs/'otp_auth.py','NDASH_AMAZON_TEMPLATE':inputs/'amazon_service.py',
        'NDASH_CLINICAL_SERVICE':inputs/'ascend_service.py','NDASH_DATA_VALIDATOR_SOURCE':inputs/'validate_data.py'}
    for env,path in mapping.items():
        if not path.is_file():raise ValueError('Missing private test input')
        os.environ[env]=str(path)
    suites=[unittest.defaultTestLoader.discover(str(base/'phase6-hardening'),pattern=pattern)
        for pattern in ('test_api_*.py','test_reader_compatibility.py')]
    import test_api_core_jobs
    def current_helper_setup(self):
        node=next(n for n in ast.parse((inputs/'validate_data.py').read_text()).body if isinstance(n,ast.FunctionDef) and n.name=='api')
        self.calls=[];response=SimpleNamespace(raise_for_status=lambda:None,json=lambda:{'synthetic':True})
        def get(*a,**kw):self.calls.append((a,kw));return response
        self.ns={'API_BASE':'https://api.nudashboard.com/v2','HEADERS':{'X-API-Key':'synthetic'},'requests':SimpleNamespace(get=get)}
        exec(compile(ast.Module(body=[node],type_ignores=[]),'current-validator-helper','exec'),self.ns)
    test_api_core_jobs.ActualHelperTests.setUp=current_helper_setup
    excluded_names={
        'test_api_admin_policy.AdminFrameworkTests.test_preserved_baseline_reproduces_missing_human_gate_with_intercepted_action',
        'test_api_compensation_framework.CompensationFrameworkTests.test_preserved_old_handler_reproduces_email_spoof_without_real_effects',
        'test_api_otp_admin.OTPAdminTests.test_original_helper_reproduces_inactive_admin_privilege',
    }
    def flatten(suite):
        for case in suite:
            if isinstance(case,unittest.TestSuite):yield from flatten(case)
            else:yield case
    cases=[t for suite in suites for t in flatten(suite)]
    excluded=[t.id() for t in cases if t.id() in excluded_names]
    stream=io.StringIO()
    result=unittest.TextTestRunner(stream=stream,verbosity=2).run(unittest.TestSuite(t for t in cases if t.id() not in excluded_names))
    report={'checked_at':datetime.now(timezone.utc).isoformat(),'tests_run':result.testsRun,
        'failures':[t.id() for t,e in result.failures],'errors':[t.id() for t,e in result.errors],
        'skips':[(t.id(),why) for t,why in result.skipped],
        'historical_reproductions_excluded':excluded,'current_helper_tests_adapted':3,
        'blocked_side_effects':blocked,'artifacts':artifacts,'success':result.wasSuccessful() and not blocked}
    (output/'verification.json').write_text(json.dumps(report,indent=2))
    (output/'tests.private.log').write_text(stream.getvalue())
    print(json.dumps(report))
    success=report['success'];cases.clear();suites.clear();result=None;gc.collect()
    return 0 if success else 1


if __name__=='__main__':sys.exit(main())
