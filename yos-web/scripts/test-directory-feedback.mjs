// Run after npm run build. Uses a temporary browser profile and fixture API.
import next from 'next';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const browserPath = process.env.BROWSER_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const profile = await mkdtemp(path.join(tmpdir(), 'yos-directory-'));
const app = next({ dev: false });
await app.prepare();
const role = { id: 'role1', roleName: 'ENGINEER', wing: 'CIVIL', hierarchyLevel: 2 };
const department = { id: 'dept', name: 'Engineering' };
const employee = { id: 'employee', username: 'fixture', fullName: 'Fixture Employee', email: 'fixture@example.test', phone: '123', role, department, roleId: role.id, departmentId: department.id, isActive: true };
const permissions = ['module.users.view','module.users.update','module.incentives.view','module.incentives.update'];
let patches = 0, rejectSave = false;
const server = http.createServer(async (req,res) => {
  if (req.url === '/setup') {
    res.setHeader('Content-Type','text/html');
    res.end('<script>localStorage.setItem("yos_api_base",location.origin+"/api");localStorage.setItem("yos_jwt_token","fixture");localStorage.setItem("yos_current_user",JSON.stringify({id:"tester",username:"tester",roleName:"SYSTEM_ADMIN",hierarchyLevel:6}));location.replace("/?tab=users")</script>');
    return;
  }
  if (!req.url.startsWith('/api/')) return app.getRequestHandler()(req,res);
  let body = {};
  if (req.method === 'PATCH') {
    patches++;
    let raw = '';
    for await (const chunk of req) raw += chunk;
    if (rejectSave) { res.statusCode = 400; body = {error:'Fixture validation failed'}; }
    else { Object.assign(employee,JSON.parse(raw)); body = {user:employee}; }
  } else if (req.url.endsWith('/auth/me/permissions')) body = {permissions,grants:permissions.map(key=>({key,scopeType:'COMPANY',granted:true}))};
  else if (req.url.endsWith('/users')) body = {users:[employee]};
  else if (req.url.endsWith('/incentives')) body = {statements:[{
    id:'approved-fixture', employeeId:employee.id, employee, projectId:'site', project:{projectCode:'TEST', projectName:'Test Site'},
    createdAt:'2026-11-30T12:00:00Z', periodMonth:11, periodYear:2026, directAmount:75, appraisalAmount:30,
    appraisalRecorded:true, appraisalScorePercent:80, totalPayable:105, status:'APPROVED', items:[], approvalInstances:[]
  }]};
  else if (req.url.endsWith('/roles')) body = {roles:[role,{...role,id:'role2',roleName:'SUPERVISOR'}]};
  else if (req.url.endsWith('/departments')) body = {departments:[department]};
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify(body));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser = spawn(browserPath,['--headless','--disable-gpu','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore',windowsHide:true});
let socket;
async function until(fn, description) {
  for(let i=0;i<100;i++){ const result=await fn(); if(result) return result; await delay(100); }
  throw Error('Timed out: '+description);
}
try {
  const port = await until(()=>readFile(path.join(profile,'DevToolsActivePort'),'utf8').then(t=>t.split(/\r?\n/)[0]).catch(()=>null),'browser startup');
  const targets = await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
  socket = new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}));
  let id=0;
  const commands = new Map();
  socket.onmessage = ({data}) => { const m=JSON.parse(data); commands.get(m.id)?.(m); commands.delete(m.id); };
  const send = (method,params) => new Promise((resolve,reject)=>{ const key=++id; commands.set(key,m=>m.error?reject(Error(m.error.message)):resolve(m.result));socket.send(JSON.stringify({id:key,method,params})); });
  const run = async expression => { const result=await send('Runtime.evaluate',{expression,returnByValue:true}); if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description);return result.result.value; };
  const wait = expression => until(()=>run(expression),expression);
  const edit = async () => { await wait('!!document.querySelector("#edit-user-employee")');await run('document.querySelector("#edit-user-employee").click()');await wait('!!document.querySelector("dialog[open] form")'); };
  await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/setup'});
  await edit();
  await run('const phone=document.querySelector("dialog label[for]").parentElement;const input=[...document.querySelectorAll("dialog input")].find(i=>i.value==="123");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"");input.dispatchEvent(new Event("input",{bubbles:true}));document.querySelector("dialog form").requestSubmit()');
  await wait('document.body.innerText.includes("Changes saved for @fixture") && !document.querySelector("dialog[open]")');
  assert.equal(employee.phone,'');assert.equal(patches,1);
  await edit();
  await run('const select=[...document.querySelectorAll("dialog select")].find(s=>s.value==="role1");select.value="role2";select.dispatchEvent(new Event("change",{bubbles:true}));document.querySelector("dialog form").requestSubmit()');
  await wait('document.querySelectorAll("dialog[open]").length===2');
  await run('[...document.querySelectorAll("button")].find(b=>b.textContent==="Go back").click()');
  assert.equal(patches,1);
  rejectSave=true;
  await run('document.querySelector("dialog form").requestSubmit()');
  await wait('document.querySelectorAll("dialog[open]").length===2');
  await run('[...document.querySelectorAll("button")].find(b=>b.textContent==="Confirm change").click()');
  await wait('document.querySelector("dialog[open]")?.innerText.includes("Fixture validation failed")');
  assert.equal(employee.roleId,'role1');
  console.log('PASS: saved receipt, cleared phone, cancelled access change, failed save retained editor.');
  await send('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/?tab=incentives'});
  await wait('!!document.querySelector("select[aria-label=\"Filter incentive statements\"]")'.replace('select[aria-label="Filter incentive statements"]','select[aria-label*=incentive]'));
  await run('const filter=document.querySelector("select[aria-label*=incentive]");filter.value="AWAITING_PAYMENT";filter.dispatchEvent(new Event("change",{bubbles:true}))');
  await wait('Array.from(document.querySelectorAll("article")).some(card => /APPROVED/.test(card.innerText) && /total payable\\s+ETB 105/i.test(card.innerText))');
  await run('const ref=document.querySelector("input[aria-label^=Payment]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(ref,"TEST-REFERENCE");ref.dispatchEvent(new Event("input",{bubbles:true}))');
  await run('[...document.querySelectorAll("article button")].find(b=>b.textContent.includes("Record payment")).click()');
  await wait('document.querySelector("dialog[open]")?.innerText.includes("Record ETB 105 as paid")');
  console.log('PASS: ready-for-payment card and payment confirmation both show ETB 105.');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  socket?.close();browser.kill();server.closeAllConnections();server.close();await app.close();
}
process.exit(process.exitCode || 0);
