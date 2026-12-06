"""Build and verify the reviewed Pages candidate using only local frozen inputs."""
if not __debug__:
    raise SystemExit('Optimized Python disables verification; run without -O or PYTHONOPTIMIZE.')
from hashlib import sha256
from pathlib import Path
import json, os, re, runpy, subprocess

HERE = Path(__file__).resolve().parent
PARENT = Path(os.environ.get('NU_PRIOR_APPLICATION',HERE.parents[1]/'repair/refunds-ar/production-owner-register-candidate/application'))
RUN = runpy.run_path(str(HERE/'prepare-source.py'))
ARCHIVED = Path(os.environ.get('NU_OWNER_ARCHIVE',Path.home()/'.codex/.chatgpt-projects/g-p-6999ced95aa08191b290097cf9c1351e/outputs/2026-12-03/rocket-link-validation/package'))
PREIMAGES = Path(os.environ.get('NU_OWNER_PREIMAGES',Path(os.environ['LOCALAPPDATA'])/'NuDashboard-owner-candidate-preimages'))

PRIOR_GRAPH_SHA = '20b3826dfa43863db5b9905ae36ba45c1672d1de15fd85bc93349115dc5bf05b'
PREVIOUS_ENTRY = 'cd2e72be9c5ba740b44cbd525ee140256b1d968f9964eb93b2e6085f5fed5357'
ORIGINAL_ENTRY = '1d9a076d7b414cf82ec35d4d61d751ea2d6ac09c8aff0223c6acc6a3ce0dc399'
PRE_PROVIDER = '5b2e0f28c84e38b5fd51a5979bee7bd3e982066fe1caa155af8fb59e6e6ff45d'
PRIVATE = Path(os.environ.get('NU_PRIVATE_OUTPUT',Path(os.environ['LOCALAPPDATA'])/'NuDashboard-switch-candidate')).resolve()
def sha(data):return sha256(data).hexdigest()
def manifest(folder):
    files={}
    for f in folder.rglob('*'):
        assert not f.is_symlink() and not getattr(f,'is_junction',lambda:False)(),f.name
        if f.is_file():files[f.relative_to(folder).as_posix()]=sha(f.read_bytes())
    return files
def replace(s,old,new,count=1):
    assert s.count(old)==count,'Mismatch at reviewed code boundary'
    return s.replace(old,new)
def write_json(name,val):
    (HERE/name).write_bytes((json.dumps(val,indent=2)+'\n').encode())
def build():
    graph_bytes=(PARENT/'pages-graph.json').read_bytes()
    assert sha(graph_bytes)==PRIOR_GRAPH_SHA
    prior=json.loads(graph_bytes); original=ARCHIVED; baseline=PREIMAGES/prior['candidate_dirname']
    assert manifest(original)==prior['original_files'] and len(prior['original_files'])==38
    assert manifest(baseline)==prior['candidate_files'] and len(prior['candidate_files'])==49
    assert prior['entry_sha256']==PREVIOUS_ENTRY and prior['original_entry_sha256']==ORIGINAL_ENTRY
    RUN['build']()
    src=(PRIVATE/'reviewed-source/src/contexts/AuthContext.jsx').read_bytes()
    compiled=subprocess.check_output(['node',str(HERE/'compile-provider.cjs')],input=src).decode()
    before=(baseline/prior['entry']).read_bytes().decode()
    a=before.index('const c5t=');z=before.index(',Oa={',a)
    assert sha(before[a:z].encode())==PRE_PROVIDER
    after=replace(before,before[a:z],compiled)
    # The six callers compile to four unique expressions in the frozen entry.
    changes=[
       ('OTP verification and two optional-send completions','n(),e("/",{replace:!0})','n()&&e("/",{replace:!0})',3),
       ('Header sign out','async()=>{await o(),r("/login")},R=()=>b(!A)','async()=>{const v=await o();if(!(v&&v.superseded)&&!(v&&v.error))r("/login")},R=()=>b(!A)',1),
       ('Blocked screen sign out','onSignOut:async()=>{await o(),d("/login",{replace:!0})}','onSignOut:async()=>{const v=await o();if(!(v&&v.superseded)&&!(v&&v.error))d("/login",{replace:!0})}',1),
       ('Account-settings deactivation sign out','await s({is_active:!1,status:"Inactive"}),await r(),i("/login")','await s({is_active:!1,status:"Inactive"});const v=await r();if(!(v&&v.superseded)&&!(v&&v.error))i("/login")',1)]
    for _,left,right,count in changes:after=replace(after,left,right,count)
    # Reversal proves that bytes outside the provider and six caller sites are preserved.
    proof=after
    for _,left,right,count in reversed(changes):proof=replace(proof,right,left,count)
    assert replace(proof,compiled,before[a:z])==before
    suffix='-owner-register-241d942c6ce8bcf5.js'; tag=sha(after.encode())[:16]
    mapping={n:n.replace(suffix,'-account-gate-'+tag+'.js') for n in prior['candidate_files'] if n.endswith(suffix)}
    assert len(mapping)==11 and prior['entry'] in mapping
    def rename(data):
        for old,new in mapping.items():data=data.replace(Path(old).name.encode(),Path(new).name.encode())
        return data
    def unrename(data):
        for old,new in mapping.items():data=data.replace(Path(new).name.encode(),Path(old).name.encode())
        return data
    out=PRIVATE/('pages-account-gate-'+tag)
    assert not out.is_symlink() and not getattr(out,'is_junction',lambda:False)()
    out.mkdir(exist_ok=True)
    def write(n,d):
        f=out/n;f.parent.mkdir(exist_ok=True,parents=True)
        if f.exists():assert not f.is_symlink() and f.read_bytes()==d,'Existing protected output has drift: '+n
        else:f.write_bytes(d)
    for n in prior['candidate_files']:
        d=(baseline/n).read_bytes()
        if n=='index.html': d=rename(d);assert b'/'+mapping[prior['entry']].encode() in d
        elif n=='sw.js':
            d=replace(d,b"'nu-dental-owner-241d942c6ce8bcf5'",("'nu-dental-gate-"+tag+"'").encode())
            assert b"return caches.match('/index.html')" in d
        write(n,d)
    edges={}
    for n,new in mapping.items():
        old=after.encode() if n==prior['entry'] else (baseline/n).read_bytes()
        d=rename(old)
        assert unrename(d)==old
        assert not any(Path(x).name.encode() in d for x in mapping)
        write(new,d)
        edges[new]=sorted({str(t,'utf8') for t in re.findall(rb'["\x27](?:\./|/?assets/)?([\w.-]+-account-gate-[a-f0-9]+\.js)["\x27]',d)})
    result=manifest(out); assert set(result)==set(prior['candidate_files'])|set(mapping.values())
    assert all(c==result[n] for n,c in prior['candidate_files'].items() if n not in ['sw.js','index.html'])
    active={Path(v).name for v in mapping.values()}
    assert all(set(targets)<=active for targets in edges.values())
    reachable={mapping[prior['entry']]};todo=list(reachable)
    while todo:
        for name in edges[todo.pop()]:
            dest='assets/'+name
            if dest not in reachable: todo.append(dest);reachable.add(dest)
    supplementary=set(mapping.values())-reachable
    assert len(reachable)==10 and len(supplementary)==1 and next(iter(supplementary)).startswith('assets/recovery-S2ckNeUA-')
    secondary_html=(out/'recover-account.html').read_text('utf8')
    secondary_entries=re.findall(r'["\x27]/(assets/[\w.-]+\.js)["\x27]',secondary_html)
    assert len(secondary_entries)==2 and all(name in result and result[name]==prior['candidate_files'][name] for name in secondary_entries)
    rec={'baseline_deployment':prior['baseline_deployment'],'original_entry_sha256':ORIGINAL_ENTRY,'previous_entry_sha256':PREVIOUS_ENTRY,'prior_pages_graph_sha256':PRIOR_GRAPH_SHA,'candidate_dirname':out.name,'entry':mapping[prior['entry']],'entry_sha256':result[mapping[prior['entry']]],'original_assets_verified':38,'previous_assets_verified':49,'old_file_content_preserved':47,'versioned_modules':11,'asset_count':len(result),'previous_provider_sha256':PRE_PROVIDER,'reviewed_provider_sha256':sha(compiled.encode()),'reviewed_provider_source_sha256':sha(src),'reviewed_callers':{name:count for name,_,_,count in changes},'outside_boundaries_byte_identical_after_import_name_normalization':True,'main_reachable_versioned_chunks':len(reachable),'inherited_supplementary_module':sorted(supplementary),'separate_original_recovery_page_entries':secondary_entries,'module_edges':edges,'candidate_files':dict(sorted(result.items()))}
    write_json('pages-graph.json',rec)
    print('Verified archived 38 + owner candidate 49; candidate:',len(result),'files, entry',rec['entry_sha256'])
if __name__=='__main__':build()
