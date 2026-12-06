const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),test=require('node:test');
// The shared rule has no imports, so it loads without a bundler (navConfig now imports ownerRegister).
const source=fs.readFileSync('recovered-frontend/src/config/communicationsAccess.js','utf8').replace(/^export /gm,'');
const {communicationsAccess}=vm.runInNewContext(source+';({communicationsAccess})');
test('communications: owner and exact Ny keep full access; staff and office managers get assigned read-only access only',()=>{
  assert.equal(communicationsAccess({role:'super_admin'}),'full');
  assert.equal(communicationsAccess({role:'regional_manager',id:'2954e9e7-9b8a-4ed3-a624-71f91c36d2c3',email:'ny@thenudental.com'}),'full');
  for(const role of ['staff','office_manager'])
    assert.equal(communicationsAccess({role,is_active:true,is_approved:true}),'assigned',role);
  for(const user of [{role:'regional_manager',email:'ny@thenudental.com',id:'different'},{role:'staff',is_active:false,is_approved:true},
    {role:'office_manager',is_active:true,is_approved:false},{role:'staff'},{role:'admin',is_active:true,is_approved:true},
    {role:'marketing',is_active:true,is_approved:true},{role:'insurance_verifier',is_active:true,is_approved:true},null])
    assert.equal(communicationsAccess(user),null,JSON.stringify(user));
});
