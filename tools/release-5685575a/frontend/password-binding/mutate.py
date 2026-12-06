import subprocess,os,sys
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../../recovered-frontend/src/')
M={
 'M1 change-password follows the live authBinding instead of the frozen form binding':('pages/change-password/index.jsx',"const [formBinding] = useState(() => authBinding);","const formBinding = authBinding;"),
 'M2 account-settings follows the live authBinding':('pages/account-settings/index.jsx',"const [formBinding] = useState(() => authBinding);","const formBinding = authBinding;"),
 'M3 provider PUT uses the stored token without the dispatch-time session check':('contexts/AuthContext.jsx',"    return sameSession ? current.accessToken : null\n  }","    return binding.accessToken\n  }"),
 'M4 provider PUT keeps a late result after the account changed':('contexts/AuthContext.jsx',"      if (binding.account !== principal.current) return accountChanged(true)\n","",),
 'M5 provider profile PATCH without the bound Authorization header':('contexts/AuthContext.jsx',"        ?.setHeader('Authorization', `Bearer ${token}`)\n",""),
 'M6 reset binding captured on any event (no recovery provenance)':('lib/sessionBoundPassword.js',"if (event === 'PASSWORD_RECOVERY' || (forced === true && event === 'INITIAL_SESSION')) {","if (true) {"),
 'M7 reset binding replaced by a later event':('lib/sessionBoundPassword.js',"if (!slot || slot.binding || !session) return","if (!slot || !session) return"),
 'M8 helper accepts a different session of the same user':('lib/sessionBoundPassword.js',"  return same ? current.accessToken : null","  return current.accessToken"),
 'M9 helper profile PATCH without the bound Authorization header':('lib/sessionBoundPassword.js',"      .setHeader('Authorization', `Bearer ${token}`)\n",""),
 'M10 reset page never resets the slot on mount':('pages/reset-password/index.jsx',"    beginResetBinding();\n",""),
}
only=sys.argv[1:]
res=[]
for name,(f,a,b) in M.items():
    if only and name.split()[0] not in only: continue
    p=root+f; orig=open(p).read(); assert orig.count(a)==1,(name,orig.count(a))
    open(p,'w').write(orig.replace(a,b,1))
    try:
        r=subprocess.run(['node','--test','--test-timeout=15000','tests/password-account-binding/password-account-binding.test.mjs'],cwd=os.path.join(root,'..'),env={**os.environ,'PW_TEST_NODE_MODULES':os.environ['PW_TEST_NODE_MODULES']},capture_output=True,text=True,timeout=300)
        fails=[l for l in r.stdout.splitlines() if l.startswith('not ok')]
        res.append((name,len(fails),[x[7:90] for x in fails]))
    finally:
        open(p,'w').write(orig)
for n,c,f in res: print(f"{n}: {c} failing -> {f}")
