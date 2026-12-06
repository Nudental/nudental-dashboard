"""Reconstruct five maintenance-source files offline from the recorded production commit."""
import difflib, hashlib, json, os, subprocess, tempfile
if not __debug__:
    raise SystemExit('Optimized Python disables verification; run without -O or PYTHONOPTIMIZE.')
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PAST = Path(os.environ.get('NU_PRIOR_APPLICATION',ROOT.parents[1]/'repair/refunds-ar/production-owner-register-candidate/application'))
QA = Path(os.environ.get('NU_REVIEW_PATCHES',ROOT))
REPO = Path(os.environ.get('NU_DASHBOARD_GIT', r'C:/Users/admas/Documents/Codex/2026-12-04/nudashboard-key-rotation'))
COMMIT = '138d0ca9d5650c68e1ab5e1cae2b23bb388523a2'
PATHS = ['src/contexts/AuthContext.jsx','src/pages/otp-challenge/index.jsx','src/components/layout/Header.jsx','src/components/layout/MainLayout.jsx','src/pages/account-settings/index.jsx']
SOURCES = [(PAST/'production-source.patch','8f647e786b445fc4d44c1c3799ce1ea9838dc0a9f29ddfc703eeaeb0a56c6e20'),(QA/'subject-gate.patch','e025470feab61b0ccd4f923b1c2a81c8c2b184d7a2926391b462ea4bab7927db'),(QA/'peer-gate.patch','712d8ffd7b079130162b26502292578a4c29f0950b08dfbf78815686c39a934a')]
def digest(data):return hashlib.sha256(data).hexdigest()
def git(args, cwd=None):
    return subprocess.check_output(['git',*args],cwd=cwd)
def build():
    for f,expected in SOURCES:
        assert digest(f.read_bytes())==expected,f.name
    private=Path(os.environ.get('NU_PRIVATE_OUTPUT',Path(os.environ['LOCALAPPDATA'])/'NuDashboard-switch-candidate')).resolve()
    private.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=private) as temp:
        root=Path(temp)
        for p in PATHS:
            f=root/p;f.parent.mkdir(parents=True,exist_ok=True)
            f.write_bytes(git(['-C',str(REPO),'show',COMMIT+':recovered-frontend/'+p]))
        original={p:(root/p).read_bytes() for p in PATHS}
        # Apply the original owner-display change to AuthProvider, the only overlapping file.
        git(['apply','--no-index','-p2','--include=src/contexts/AuthContext.jsx',str(SOURCES[0][0])],root)
        previous={p:(root/p).read_bytes().replace(b'\r\n',b'\n') for p in PATHS}
        assert previous[PATHS[0]]!=original[PATHS[0]]
        for f,_ in SOURCES[1:]:
            patch=root/f.name
            patch.write_bytes(f.read_bytes().replace(b'\r\n',b'\n'))
            git(['apply','--no-index',str(patch)],root)
        reviewed_gate=digest((root/PATHS[0]).read_bytes().replace(b'\r\n',b'\n'))
        assert reviewed_gate=='3c1c680e6ad49017d8d9cf93b44ae6dc3bfacdc954234e68742ea501eb40a893'
        extra=ROOT/'late-callback.patch'
        assert digest(extra.read_bytes())=='565eda7c6a88552fdfa0601da30c2b4753906b1d9cf25c7c7437f88feb31ddb7'
        git(['apply','--no-index',str(extra)],root)
        final={p:(root/p).read_bytes().replace(b'\r\n',b'\n') for p in PATHS}
        assert all(final[p]!=previous[p] for p in PATHS)
        assert digest(final[PATHS[0]])=='309f610ece189d10b963684b75f5d4bff9dec0976aa9140763ab0732280125e5'
        output=''.join(''.join(difflib.unified_diff(previous[p].decode().splitlines(True),final[p].decode().splitlines(True),'a/recovered-frontend/'+p,'b/recovered-frontend/'+p)) for p in PATHS)
        (ROOT/'production-account-switch.patch').write_bytes(output.encode())
        for p,v in final.items():
            f=private/'reviewed-source'/p;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(v)
        (ROOT/'source-correspondence.json').write_bytes((json.dumps({'commit':COMMIT,'prior_source_patch':SOURCES[0][1],'subject_gate_patch':SOURCES[1][1],'peer_gate_patch':SOURCES[2][1],'verified_two_patch_auth_context_sha256':reviewed_gate,'late_callback_patch_sha256':digest(extra.read_bytes()),'source_patch_sha256':digest(output.encode()),'source_files':{p:{'git':digest(original[p]),'pre_gate':digest(previous[p]),'reviewed':digest(final[p])} for p in PATHS}},indent=2)+'\n').encode())
        print('Verified five production sources, both reviewed patches, exact final AuthContext.')
if __name__=='__main__':build()