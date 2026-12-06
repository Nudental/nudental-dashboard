"""Run the reviewed React UI with an in-process FastAPI candidate across a private test pipe."""
from pathlib import Path
import hashlib, json, os, subprocess, sys, tempfile

HERE = Path(__file__).resolve().parent
SUITE = HERE.parents[2]/"recovered-frontend/tests/otp-gate"
EXTRA = r"""
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
test('registered server contract and reviewed React gate agree end to end', async()=>{
 const worker=spawn(process.env.NU_OTP_TEST_PYTHON,['-B',process.env.NU_OTP_TEST_WORKER],{stdio:['pipe','pipe','inherit']});
 const responses=createInterface({input:worker.stdout})[Symbol.asyncIterator]();
 async function exchange(data){
  worker.stdin.write(JSON.stringify(data)+'\n');
  const answer=await responses.next();assert.equal(answer.done,false);return JSON.parse(answer.value);
 }
 async function mode(value){await exchange({operation:'mode',value});}
 async function bind(){
  fresh();await exchange({operation:'reset'});
  for(const operation of ['check','send','verify']){
   h[operation]=async data=>{
    const reply=await exchange({operation,...(operation==='verify'?{code:data.otp_code}:{})});
    return Response.json(reply.body,{status:reply.status});
   };
  }
  logged();
 }
 try{
  await bind();await mode('exempt');const normal=await mount();
  assert.match(normal.box.textContent,/Private report/);assert.deepEqual(h.otpTraffic.map(x=>x.op),['check']);await close(normal);
  await bind();await mode('outage');const unavailable=await mount();denied(unavailable.box);
  assert.match(unavailable.box.textContent,/Verification unavailable/);await mode('exempt');await click(unavailable.box,'Retry verification');
  assert.match(unavailable.box.textContent,/Private report/);assert.deepEqual(h.otpTraffic.map(x=>x.op),['check','check']);await close(unavailable);
  await bind();await mode('challenge');const challenge=await mount();denied(challenge.box);
  assert.match(challenge.box.textContent,/Verify Your Identity/);assert.deepEqual(h.otpTraffic.map(x=>x.op),['check']);
  await click(challenge.box,'Send Code');denied(challenge.box);assert.match(challenge.box.textContent,/Enter the code sent to/);
  for(const [i,d] of [...challenge.box.querySelectorAll('input[type=tel]')].entries())await act(async()=>setValue(d,'031249'[i]));
  await click(challenge.box,'Verify Code');assert.match(challenge.box.textContent,/Private report/);
  assert.deepEqual(h.otpTraffic.map(x=>x.op),['check','send','verify']);await close(challenge);
 } finally {
   const ended=once(worker,'close');worker.stdin.end();const [status]=await ended;assert.equal(status,0);
 }
});
"""
def main():
    data=(SUITE/"otp-gate.test.mjs").read_bytes().replace(b"\r\n",b"\n")
    if hashlib.sha256(data).hexdigest() != "85ef6dcb5d8f940b1e323c6a549c8629dab0d8bbfe8ec67da13ad85e21dabcd7":
        raise ValueError("Reviewed browser harness differs")
    prefix=data.decode().split("test('only a typed HTTP 200 decision",1)[0]
    old="const here = path.dirname(fileURLToPath(import.meta.url));"
    prefix=prefix.replace(old,"const here = "+json.dumps(str(SUITE))+";")
    prefix=prefix.replace("'../password-account-binding/harness.mjs'",repr((SUITE.parent/"password-account-binding/harness.mjs").as_uri()))
    prefix=prefix.replace('const data = await h[op]();','const data = await h[op](init.body ? JSON.parse(init.body) : null);')
    env={**os.environ,'NU_OTP_TEST_WORKER':str(HERE/'serve_fixture.py'),'NU_OTP_TEST_PYTHON':sys.executable}
    with tempfile.TemporaryDirectory(prefix="nu-otp-joint-") as directory:
        script=Path(directory)/'joint.test.mjs';script.write_text(prefix+EXTRA+"\ntest.after(()=>{base.closePorts();dom.window.close();});\n",encoding='utf8')
        return subprocess.run(['node','--test',str(script)],env=env,timeout=60).returncode
if __name__=="__main__":
    sys.exit(main())
