import type {PrismaClient} from '@prisma/client';

const functions=[
  {role:'DESIGN_ENGINEER',key:'design',name:'Design Engineering'},
  {role:'TENDER_ESTIMATION',key:'estimation',name:'Tender & Estimation'},
  {role:'CONTRACT_ADMINISTRATION',key:'contracts',name:'Contract Administration'},
  {role:'OFFICE_ENGINEER',key:'office_engineering',name:'Office Engineering'},
];
// Job profiles enter the directory without grants. Administrators assign clearance and scope.
export async function ensureFunctionalCatalog(db:PrismaClient){
  for(const f of functions){
    await db.role.upsert({where:{roleName:f.role},update:{},create:{roleName:f.role,hierarchyLevel:1,wing:'CIVIL',description:f.name}});
    const key='module.'+f.key+'.view';
    await db.permission.upsert({where:{key},update:{},create:{key,module:f.name,description:'View '+f.name}});
  }
}
