"""Rebuild under a fresh private path and compare all files and no-write optimization guards."""
if not __debug__:
    raise SystemExit('Run without Python optimization.')
from hashlib import sha256
from pathlib import Path
import json, os, shutil, subprocess, sys, tempfile

HERE=Path(__file__).resolve().parent
private=Path(os.environ.get('NU_PRIVATE_OUTPUT',Path(os.environ['LOCALAPPDATA'])/'NuDashboard-switch-candidate'))
app=Path(os.environ.get('NU_PRIOR_APPLICATION',HERE.parents[1]/'repair/refunds-ar/production-owner-register-candidate/application')).resolve()
git=Path(os.environ.get('NU_DASHBOARD_GIT',r'C:/Users/admas/Documents/Codex/2026-12-04/nudashboard-key-rotation')).resolve()
toolchain=Path(os.environ.get('NU_DASHBOARD_TOOLCHAIN',HERE.parents[1]/'hosted-owner-register-rehearsal/ui/source/recovered-frontend/package.json')).resolve()
reports=('source-correspondence.json','production-account-switch.patch','pages-graph.json')
with tempfile.TemporaryDirectory(dir=private) as temporary:
    temp=Path(temporary)
    for name in ['prepare-source.py','compile-provider.cjs','build-pages.py','late-callback.patch']:
        shutil.copyfile(HERE/name,temp/name)
    patches=temp/'two-review-inputs';patches.mkdir()
    for name in ['subject-gate.patch','peer-gate.patch']:
        shutil.copyfile(HERE/name,patches/name)
    output=temp/'private-out'
    env={**os.environ,'NU_PRIOR_APPLICATION':str(app),'NU_REVIEW_PATCHES':str(patches),'NU_DASHBOARD_GIT':str(git),'NU_PRIVATE_OUTPUT':str(output),'NU_DASHBOARD_TOOLCHAIN':str(toolchain)}
    guards={}
    for name in ['prepare-source.py','build-pages.py']:
        opt=subprocess.run([sys.executable,'-B','-O',name],cwd=temp,env=env,capture_output=True)
        assert opt.returncode!=0 and b'Optimized Python disables verification' in opt.stderr and not output.exists()
        guards[name]=True
    subprocess.run([sys.executable,'-B','build-pages.py'],cwd=temp,env=env,check=True,stdout=subprocess.DEVNULL)
    for name in reports:assert (temp/name).read_bytes()==(HERE/name).read_bytes(),name
    graph=json.loads((temp/'pages-graph.json').read_text())
    folder=output/graph['candidate_dirname']
    independent={f.relative_to(folder).as_posix():sha256(f.read_bytes()).hexdigest() for f in folder.rglob('*') if f.is_file()}
    assert independent==graph['candidate_files']
    record={'entry_sha256':graph['entry_sha256'],'relocated_rebuild':True,'clean_private_output_verified_files':len(independent),'byte_identical_reports':list(reports),'optimization_blocked_before_outputs':guards,'production_or_qa_connections':0}
(HERE/'reproduction.json').write_bytes((json.dumps(record,indent=2)+'\n').encode())
print('Portable rebuild and two no-write optimization checks passed.')
