'use strict';
// Compile only the reviewed provider; keep the deployment's own Supabase, React and OTP implementations.
const path = require('node:path');
const fs = require('node:fs');
const {createRequire} = require('node:module');
const assert = require('node:assert/strict');
const req = createRequire(process.env.NU_DASHBOARD_TOOLCHAIN || path.resolve(__dirname, '../../hosted-owner-register-rehearsal/ui/source/recovered-frontend/package.json'));
const esbuild = req('esbuild');
assert.equal(esbuild.version,'0.19.12');
const input = fs.readFileSync(0,'utf8');
const marker = 'export const AuthProvider = ';
assert.equal(input.split(marker).length, 2);
const provider = input.split(marker)[1];
const jsx = '<AuthContext.Provider value={value}>\n      {children}\n    </AuthContext.Provider>';
assert.equal(provider.split(jsx).length,2);
const expr = 'var __nuGateFactory=(()=>{ const {useState,useEffect,useCallback,useRef}=j; const AuthContext=DLe,supabase=Q,checkTrustedDevice=a5t,evaluateGate=l5t,PROFILE_GATE_FIELDS=R5e,useOwnerRegisterProfile=__nuUseRegisterProfile;return '+provider.replace(jsx,'t.jsx(AuthContext.Provider,{value,children})')+';})();';
const compiled = esbuild.transformSync(expr,{target:'es2017', minify:true, legalComments:'none', charset:'utf8'}).code.trim();
assert(compiled.includes('__nuGateFactory='));
process.stdout.write('const c5t=(()=>{'+compiled+'return __nuGateFactory;})()');
