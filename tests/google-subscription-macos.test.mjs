import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {MacGoogleSubscription,parseSubscriptionResult,runMacGoogleCli,macGoogleBrowserProfiles} from '../core/editor_runtime/src/google-subscription-macos.mjs';
const success=decisions=>JSON.stringify({event:'result',result:{status:'SUCCESS',structured_output:{decisions}}});
const decision={id:'a',decision:'keep',reason:'same'};
test('subscription parses official streamed structured output',()=>{
 assert.deepEqual(JSON.parse(parseSubscriptionResult('{"event":"init"}\n'+success([decision]),['a'])),{decisions:[decision]});
});
test('subscription rejects partial, duplicate and foreign issue IDs',()=>{
 for(const rows of [[],[decision,decision],[{...decision,id:'other'}],[{...decision,decision:'delete'}]])assert.throws(()=>parseSubscriptionResult(success(rows),['a']));
});
test('error envelopes cannot masquerade as a valid result',()=>{
 assert.throws(()=>parseSubscriptionResult(JSON.stringify({event:'result',result:{status:'ERROR',error:'not eligible'}})),/资格/);
});
test('login status does not infer signed-in from a model list',async()=>{
 const calls=[];const client=new MacGoogleSubscription({resolveCli:()=>'/test/agy',run:async(_cli,args)=>{calls.push(args);return {status:1,stdout:'Not signed in',stderr:''};}});
 assert.equal((await client.status()).loggedIn,false);
 await assert.rejects(client.models(),/登录/);assert.ok(calls.every(a=>a.join(' ')==='login --status'));
});
test('one request uses stdin, unique workspace, and leaves no task files',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'clip-google-test-'));const dirs=[];
 const client=new MacGoogleSubscription({resolveCli:()=>'/test/agy',root:()=>root,run:async(_cli,args,options)=>{
  if(args[0]==='login')return {status:0};
  dirs.push(options.cwd);assert.ok(fs.existsSync(options.cwd));
  assert.equal(args.includes('--add-dir'),false);assert.equal(args.includes('secret transcript'),false);
  assert.ok(JSON.parse(options.input).message.content.includes('secret transcript'));
  return {status:0,stdout:success([decision])};
 }});
 try{
  const ask=()=>client.complete({user:'secret transcript\nDifferences: [{"id":"a"}]'});
  await Promise.all([ask(),ask()]);assert.notEqual(dirs[0],dirs[1]);assert.deepEqual(fs.readdirSync(root),[]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
function fakeChild(){const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.stdin=new PassThrough();child.kill=()=>{child.killed=true;};return child;}
test('manual authorization stays bound to the existing process and never starts a new login on submit',()=>{
 let launches=0,opened=0;const child=fakeChild();let code='';child.stdin.on('data',part=>code+=part);
 const client=new MacGoogleSubscription({resolveCli:()=>'/test/agy',launch:()=>{launches++;return child;},openBrowser:()=>{opened++;}});
 client.startLogin({manual:true});child.stdout.write('https://accounts.google.com/o/oauth2/auth?state=test\nEnter authorization code: ');
 assert.equal(client.loginStatus().stage,'waiting-for-code');client.startLogin({manual:true});
 client.submitCode('example-code');assert.equal(code,'example-code\n');assert.equal(launches,1);assert.equal(opened,1);
 assert.equal(client.loginStatus().stage,'submitted');child.emit('close',0);assert.equal(client.loginStatus().stage,'finished');
 assert.throws(()=>client.submitCode('old-code'),/会话/);
});
test('server eligibility refusal is not an invalid-code error',()=>{
 const child=fakeChild();const client=new MacGoogleSubscription({resolveCli:()=>'/test/agy',launch:()=>child});
 client.startLogin();child.stderr.write('Your current account is not eligible. Verify your account to continue.');child.emit('close',1);
 assert.match(client.loginStatus().error,/资格/);assert.doesNotMatch(client.loginStatus().error,/授权码无效/);
});
test('CLI transport treats signal termination as failure',async()=>{
 const child=fakeChild();const result=runMacGoogleCli('/test/agy',[],{launch:()=>child});child.emit('close',null,'SIGTERM');
 assert.equal((await result).status,1);
});
test('CLI transport cancels promptly and kills the subprocess',async()=>{
 const child=fakeChild(),controller=new AbortController();
 const promise=runMacGoogleCli('/test/agy',[],{launch:()=>child,signal:controller.signal});controller.abort();
 await assert.rejects(promise,/取消/);assert.equal(child.killed,true);
});

test('fragmented authorization URL is opened only when complete',()=>{
 const child=fakeChild();let opened='';const client=new MacGoogleSubscription({resolveCli:()=>'/test/agy',launch:()=>child,openBrowser:url=>{opened=url;}});
 client.startLogin({manual:true});child.stdout.write('https://accounts.google.com/o/oauth2/auth?sta');assert.equal(opened,'');
 child.stdout.write('te=complete\nEnter authorization code: ');assert.ok(opened.endsWith('state=complete'));client.stop();
});

test('browser selection lists profile names without exporting account addresses',()=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'clip-google-profiles-'));
 try{
  const file=path.join(home,'Library/Application Support/Google/Chrome/Local State');fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,JSON.stringify({profile:{info_cache:{Default:{name:'cas',user_name:'private@example.com'},'Profile 1':{name:'jianji'},'../../invalid':{name:'invalid'}}}}));
  assert.deepEqual(macGoogleBrowserProfiles(home),[{id:'Default',label:'Chrome · cas'},{id:'Profile 1',label:'Chrome · jianji'}]);
 }finally{fs.rmSync(home,{recursive:true,force:true});}
});
