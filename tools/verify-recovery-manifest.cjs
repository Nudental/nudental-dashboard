#!/usr/bin/env node
// Offline, read-only hash check. Never decrypts, extracts, connects or prints contents.
const fs = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const args = process.argv.slice(2);
if (!args.length || args.includes('--help')) {
  console.log('Usage: node tools/verify-recovery-manifest.cjs --file <PRIVATE_ARCHIVE> --sha256 <64_HEX_DIGITS>');
  process.exit(0);
}
const value = flag => { const i=args.indexOf(flag); return i<0?null:args[i+1]; };
const file=value('--file'), expected=value('--sha256');
if (!file || !/^[a-f0-9]{64}$/i.test(expected || '') || args.length!==4) {
  console.error('Supply exactly --file and --sha256; do not supply credential values.'); process.exit(2);
}
const hash=crypto.createHash('sha256'); let bytes=0;
const stream=fs.createReadStream(file);
stream.on('data', chunk=>{hash.update(chunk);bytes+=chunk.length;});
stream.on('error', ()=>{console.error('Unable to read the specified private artifact.');process.exitCode=3;});
stream.on('end', ()=>{const actual=hash.digest('hex'),matches=actual===expected.toLowerCase();console.log(JSON.stringify({file:path.basename(file),bytes,sha256:actual,matches}));if(!matches)process.exitCode=1;});
