import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac,pbkdf2Sync} from 'node:crypto';
import {environmentPlan,checkedUrl,scramVerifier,RUNTIME,MIGRATOR} from '../../scripts/setup-local-db.mjs';

test('preserves populated, commented, and unknown settings while filling placeholders',()=>{
 const input='# keep me\r\nWAKAPLY_AUTH_MODE=off\r\nWAKAPLY_DATABASE_URL= # runtime placeholder\r\nSUPABASE_URL="https://keep.example"\r\nCUSTOM="one # two"\r\n';
 const plan=environmentPlan(input);
 assert.equal(plan.values.CUSTOM,'one # two');assert.equal(plan.values.WAKAPLY_AUTH_MODE,'off');assert.equal(plan.values.SUPABASE_URL,'https://keep.example');
 assert.ok(plan.content.includes('# runtime placeholder'));assert.ok(plan.content.includes('# keep me\r\n'));
 assert.match(plan.values.WAKAPLY_SESSION_KEY,/^[A-Za-z0-9_-]{43}$/);
 assert.equal(checkedUrl(plan.values.WAKAPLY_DATABASE_URL,'WAKAPLY_DATABASE_URL'),plan.passwords.get(RUNTIME));
 assert.notEqual(plan.passwords.get(RUNTIME),plan.passwords.get(MIGRATOR));
});
test('reuses credentials and produces no file changes on a second run',()=>{
 const first=environmentPlan('');const second=environmentPlan(first.content);
 assert.equal(second.content,first.content);assert.deepEqual(second.passwords,first.passwords);
 assert.equal(second.values.WAKAPLY_AUTH_MODE,'test');assert.equal(second.values.WAKAPLY_TEST_MAIL,'on');
});
test('rejects another app, privileged role, target, or conflicting credentials without leaking them',()=>{
 const candidate='postgresql://wakaply_runtime:dummy-password@127.0.0.1:54822/wakaply_dev';
 for(const invalid of [candidate.replace('wakaply_dev','antipaying'),candidate.replace('wakaply_runtime','wakaply_admin'),candidate.replace('54822','5432'),candidate.replace('127.0.0.1','example.invalid'),`${candidate}?sslmode=require`]){
  assert.throws(()=>environmentPlan(`WAKAPLY_DATABASE_URL=${invalid}`),error=>!error.message.includes('dummy-password')&&/dedicated/.test(error.message));
 }
 assert.throws(()=>environmentPlan(`WAKAPLY_DATABASE_URL=${candidate}\nWAKAPLY_TEST_DATABASE_URL=${candidate.replace('dummy-password','different').replace('wakaply_dev','wakaply_test')}`),/disagree/);
});
test('writes the PostgreSQL SCRAM verifier, not the plaintext password',()=>{
 const password=environmentPlan('').passwords.get(RUNTIME),verifier=scramVerifier(password);
 const parsed=/^SCRAM-SHA-256\$(\d+):([^$]+)\$([^:]+):(.+)$/.exec(verifier);
 assert.ok(parsed);assert.ok(!verifier.includes(password));assert.notEqual(verifier,scramVerifier(password));
 const salted=pbkdf2Sync(password,Buffer.from(parsed[2],'base64'),Number(parsed[1]),32,'sha256');
 assert.equal(parsed[3],createHash('sha256').update(createHmac('sha256',salted).update('Client Key').digest()).digest('base64'));
 assert.equal(parsed[4],createHmac('sha256',salted).update('Server Key').digest('base64'));
});