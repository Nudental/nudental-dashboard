#!/usr/bin/env node
// Local-only audit. Reports paths/categories, never matched credential or record values.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),failures=[],reviewedSynthetic=[];
const required=['AGENTS.md','CLAUDE.md','GEMINI.md','.agent-shared/PROJECT_STATE.md','.agent-shared/RECOVERY_MANIFEST.md','.agent-shared/COLLABORATION_PROTOCOL.md','.agent-shared/CHANGELOG_AGENTS.md','.agent-shared/SECURITY_AND_COMPLIANCE.md','.agent-shared/ONBOARDING_PROMPT.md','.agent-shared/AUDIT_REPORT.md','.agent-shared/FILE_INDEX.md','.agent-shared/schema/postgres-catalog.json','.agent-shared/schema/telemetry-kv-contract.json','.agent-shared/recovery/reference-index.json','.agent-shared/recovery/backup-packages.json'];
for(const file of required)if(!fs.existsSync(path.join(root,file)))failures.push({file,category:'required_file_missing'});
const files=[...new Set(cp.execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean))];
const credentialPatterns=[['private_key',/-----BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY-----/],['provider_token',/\b(?:sb_secret_[A-Za-z0-9_-]{15,}|github_pat_[A-Za-z0-9_]{30,}|gh[pousr]_[A-Za-z0-9]{25,}|AKIA[0-9A-Z]{16}|sk_live_[A-Za-z0-9]{20,}|re_[A-Za-z0-9]{25,})\b/],['embedded_jwt',/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/]];
// Exact fingerprints of separately reviewed synthetic fixtures; never a broad path exemption.
const reviewedFixtureHashes={"phase4-audit/phase4-pos-access-readonly.py":["ff1b82508785e6722c710e86fed10eef2303022dfc9f3782c3cad5586194a0af"],"phase4-audit/phase4-test-pos-access.py":["fc36f1954be4a0bffaf67e52059fe9ab070994eb322de594fdd21cfa1bc18c4a"]};
let scanned=0;
for(const file of files){
 const name=path.basename(file),isSnapshot=file.startsWith('.agent-shared/recovery/scripts/')&&file.endsWith('.txt');
 if((/^\.env(?:\.|$)/.test(name)&&!['.env.example','.env.template'].includes(name))||/\.(?:7z|zip|tar|tar\.gz|sql\.gz|dump|sqlite3?|db|pem|key|p12|pfx|token)$/i.test(name)||name==='.s3cfg'||/(?:^|\/)(?:keyring|decrypted|private)\//.test(file))failures.push({file,category:'forbidden_private_artifact'});
 const absolute=path.join(root,file);if(!fs.existsSync(absolute))continue;
 const b=fs.readFileSync(absolute);if(b.includes(0))continue;const text=b.toString('utf8');scanned++;
 for(const [category,regex] of credentialPatterns)if(regex.test(text))failures.push({file,category});
 const literals=[...text.matchAll(/\b(?:[A-Za-z_]*secret|[A-Za-z_]*password|[A-Za-z_]*api[_-]?key|[A-Za-z_]*auth[_-]?token)\s*["']?\s*[:=]\s*(["'])([A-Za-z0-9_\-/.+=]{18,})\1/gi)];
 for(const m of literals){if(/^(?:synthetic|test|qa[-_]|example|fake|not[-_]|placeholder|__NUDASHBOARD_)/i.test(m[2]) || (reviewedFixtureHashes[file]||[]).includes(crypto.createHash('sha256').update(m[2]).digest('hex')))reviewedSynthetic.push({file,category:'synthetic_literal'});else failures.push({file,category:'credential_literal_requires_private_review'});}
 if(name==='.env.example'&&text.split(/\r?\n/).some(l=>/^[A-Z][A-Z0-9_]*=.+/.test(l)))failures.push({file,category:'example_env_contains_value'});
 if(file.startsWith('.agent-shared/')&&!isSnapshot&&/\b(?:patient_name|patient_full_name|medical_record_number)\s*["']?\s*[:=]\s*["'][^"'\r\n]+["']/i.test(text))failures.push({file,category:'possible_patient_record_literal'});
 if((file.startsWith('.agent-shared/')||['AGENTS.md','CLAUDE.md','GEMINI.md','README.md'].includes(file))&&file.endsWith('.md')){
  for(const m of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){let target=m[1];if(/^(?:https?:|mailto:|#)/.test(target))continue;target=target.split('#')[0];if(!fs.existsSync(path.resolve(path.dirname(absolute),target)))failures.push({file,category:'broken_local_link',target});}
 }
}
for(const name of ['AGENTS.md','CLAUDE.md','GEMINI.md']){const f=path.join(root,name);if(fs.existsSync(f)){const s=fs.readFileSync(f,'utf8');for(const canonical of ['PROJECT_STATE.md','RECOVERY_MANIFEST.md','COLLABORATION_PROTOCOL.md'])if(!s.includes('.agent-shared/'+canonical))failures.push({file:name,category:'missing_canonical_pointer'});}}
const sampleIgnored=['.env','.env.production','private.password.txt','private.token','private.pem','private.db','private.sqlite3','private.dump','private.7z','private.tar.gz','.agent-shared/private/values.json','.agent-shared/runtime/run.log'];
let ignored=[];try{ignored=cp.execFileSync('git',['check-ignore','--no-index','--stdin'],{cwd:root,input:sampleIgnored.join('\n')+'\n',encoding:'utf8'}).trim().split(/\r?\n/);}catch(e){ignored=String(e.stdout||'').trim().split(/\r?\n/);}
for(const p of sampleIgnored)if(!ignored.includes(p))failures.push({file:p,category:'ignore_rule_missing'});
try{
 const idx=JSON.parse(fs.readFileSync(path.join(root,'.agent-shared/recovery/reference-index.json'),'utf8'));
 if(!fs.readFileSync(path.join(root,'.gitattributes'),'utf8').includes('.agent-shared/recovery/scripts/** -text'))failures.push({category:'script_byte_preservation_rule_missing'});
 for(const x of idx.files.filter(x=>x.tracked_path)){const p=path.join(root,x.tracked_path);if(!fs.existsSync(p)||crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')!==x.sha256)failures.push({file:x.tracked_path,category:'script_provenance_mismatch'});}
 const schema=JSON.parse(fs.readFileSync(path.join(root,'.agent-shared/schema/postgres-catalog.json'),'utf8'));
 if(schema.verification!=='VERIFIED'||!schema.objects?.length)failures.push({category:'schema_catalog_invalid'});
 for(const o of schema.objects||[])for(const c of o.columns||[])if(Object.keys(c).some(k=>!['name','type','nullable','has_default'].includes(k)))failures.push({category:'unexpected_schema_column_payload'});
 const kv=JSON.parse(fs.readFileSync(path.join(root,'.agent-shared/schema/telemetry-kv-contract.json'),'utf8'));
 if(kv.tnt.timer.on_calendar!=='*-*-* 07:15:00 America/New_York'||kv.tnt.timer.randomized_delay_seconds!==120||Object.keys(kv.tnt.offices).length!==4||kv.tnt.data_key===kv.direct.key)failures.push({category:'telemetry_boundary_changed'});
}catch{failures.push({category:'manifest_or_catalog_parse_failure'});}
console.log(JSON.stringify({files_considered:files.length,text_files_scanned:scanned,reviewed_synthetic_matches:reviewedSynthetic.length,ignore_cases_checked:sampleIgnored.length,failures,scope:'Current tracked/candidate tree and local manifests only; no provider calls, record reads, full-history audit or compliance certification.'},null,2));
if(failures.length)process.exitCode=1;
