// Run after npm run build. Uses a temporary SQLite database and an ephemeral port.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');

async function run() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yos-catalog-'));
  const schema = path.join(dir, 'schema.prisma');
  fs.writeFileSync(path.join(dir, 'yos_dev.db'), '');
  fs.copyFileSync('prisma/schema.prisma', schema);
  process.env.YOS_DATABASE_URL = 'file:' + path.join(dir, 'yos_dev.db').replaceAll('\\','/');
  process.env.PORT = '0';
  let server, db;
  try {
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'db', 'push', '--schema', schema, '--skip-generate']);
    db = require('../dist/src/prisma').default;
    server = require('../dist/src/server').server;
    if (!server.listening) await once(server, 'listening');
    const dept = await db.department.create({ data: { name: 'Site', code: 'SITE', wing: 'CIVIL' } });
    async function account(name, keys, scope) {
      const role = await db.role.create({ data: { roleName: name, wing: 'CIVIL', hierarchyLevel: 2 } });
      const user = await db.user.create({ data: { username: name, email: name+'@test.invalid', passwordHash: '-', fullName: name, departmentId: dept.id, roleId: role.id } });
      for (const key of keys) {
        const permission = await db.permission.create({ data: { key, module: 'catalog' } });
        await db.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id, scopeType: scope } });
      }
      return { id: user.id, token: require('../dist/src/middleware/auth').generateToken({ id: user.id }) };
    }
    const worker = await account('worker', ['module.daily_report.create'], 'PROJECT');
    const manager = await account('manager', ['module.fleet.create','module.planning.create'], 'COMPANY');
    const projects = [];
    for (const code of ['A','B']) projects.push(await db.project.create({ data: { projectCode: code, projectName: code, clientName: 'Client', locationAddress: 'Site', contractAmount: 1, startDate: new Date(), endDate: new Date() } }));
    const [a,b] = projects;
    await db.projectAssignment.create({ data: { userId: worker.id, projectId: a.id, assignmentRole: 'SITE_ENGINEER' } });
    async function call(user, project, status, body, suffix = '') {
      const url = 'http://127.0.0.1:'+server.address().port+'/api/projects/'+project.id+'/diary-catalog'+suffix;
      const res = await fetch(url, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer '+user.token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await res.json();
      assert.equal(res.status, status, JSON.stringify(result));
      return result;
    }
    await call(worker,b,403);
    const asset = { kind:'EQUIPMENT', code:'ex-12', name:'Excavator', ownership:'RENTED', category:'Excavator' };
    await call(worker,a,201,{ item:asset });
    const pending = await call(manager,a,200);
    assert.equal(pending.fleet.length,0);
    const review = '/'+pending.requests[0].id+'/review';
    await call(worker,a,403,{ decision:'APPROVED' },review);
    await call(manager,a,400,{ decision:'APPROVED' },review);
    await call(manager,a,200,{ decision:'APPROVED', rates:{ operating:100,idle:25 } },review);
    await call(manager,a,409,{ decision:'APPROVED' },review);
    assert.equal((await call(worker,a,200)).fleet[0].ownershipType,'RENTED');
    await call(manager,b,201,{ item:{kind:'TRANSFER',code:'EX-12'} });
    assert.equal((await call(worker,a,200)).fleet.length,0);
    assert.equal((await call(manager,b,200)).fleet.length,1);
    const activity = { kind:'ACTIVITY', name:'Drain excavation', unit:'m3' };
    await call(manager,a,201,{item:activity});
    assert.equal((await call(worker,a,200)).activities[0].unit,'m3');
    assert.equal((await call(manager,b,200)).activities.length,0);
    await call(manager,a,409,{item:activity});
    await call(worker,a,201,{item:{...activity,name:'Test activity'}});
    const request = (await call(manager,a,200)).requests.find(r => r.status === 'PENDING');
    await call(manager,a,200,{decision:'REJECTED'},'/'+request.id+'/review');
    assert.equal((await call(worker,a,200)).requests.find(r=>r.id===request.id).status,'REJECTED');
    console.log('PASS: project access, request, review, rates, duplicate review, transfer, activity units, duplicate activity and rejection.');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    if (db) await db.$disconnect();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
