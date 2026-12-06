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
 'M11 clearing the flag re-runs the gate at once (pre-fix behaviour: page remounts as a fresh form)':('contexts/AuthContext.jsx',"      setPasswordChange({ account, phase: 'confirmed' })\n      return { data }","      setProfileGateStatus('loading')\n      await runOtpCheck(account)\n      return { data }"),
 'M12 confirmation not tied to the account (no reset on sign-in change, not keyed)':('contexts/AuthContext.jsx',[("      setPasswordChange(null)\n    }\n    // Remember","    }\n    // Remember"),("const passwordConfirmed = Boolean(passwordChange && passwordChange.account === renderAccount && renderAccount.id === (user?.id ?? null))","const passwordConfirmed = Boolean(passwordChange)")]),
 'M13 finish skips the OTP/trusted-device check':('contexts/AuthContext.jsx',"    runOtpCheck(account, (status) => {","    ((cb) => { commitProfileGateStatus('ok'); cb('ok') })((status) => {"),
 'M14 page keeps a local success flag instead of the provider confirmation':('pages/change-password/index.jsx',"const [success, setSuccess] = passwordChangeState;","const [success, setSuccess] = useState(false);"),
}
only=sys.argv[1:]
res=[]
for name,spec in M.items():
    f,a,b=(spec+(None,))[:3]
    if only and name.split()[0] not in only: continue
    p=root+f; orig=open(p,newline='').read()
    pairs=a if isinstance(a,list) else [(a,b)]
    mut=orig
    for x,y in pairs:
        assert mut.count(x)==1,(name,x[:50],mut.count(x)); mut=mut.replace(x,y,1)
    open(p,'w',newline='').write(mut)
    try:
        r=subprocess.run(['node','--test','--test-timeout=60000','tests/password-account-binding/password-account-binding.test.mjs','tests/password-account-binding/main-layout-confirmation.test.mjs'],cwd=os.path.join(root,'..'),env={**os.environ,'PW_TEST_NODE_MODULES':os.environ['PW_TEST_NODE_MODULES']},capture_output=True,text=True,timeout=300)
        fails=[l.strip() for l in r.stdout.splitlines() if l.strip().startswith('not ok') and '.test.mjs' not in l]
        res.append((name,len(fails),[x[7:90] for x in fails]))
    finally:
        open(p,'w',newline='').write(orig)
for n,c,f in res: print(f"{n}: {c} failing -> {f}")
