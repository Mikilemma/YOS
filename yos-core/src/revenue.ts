import { Router } from 'express';
import prisma from './prisma';
import { authenticateToken, AuthenticatedRequest } from './middleware/auth';
import { requirePermission } from './middleware/permission';
import { z } from 'zod';

export const revenue = Router();
revenue.use(authenticateToken);
revenue.get('/summary', requirePermission('module.budget.view',{scopeType:'COMPANY'}), async (req:AuthenticatedRequest,res,next)=>{
  try {
    const year=Number(req.query.year || new Date().getUTCFullYear());
    if(!Number.isInteger(year)||year<2000||year>2100){res.status(400).json({error:'Invalid reporting year.'});return;}
    const start=new Date(Date.UTC(year,0,1)), end=new Date(Date.UTC(year+1,0,1));
    const [entries,targets]=await Promise.all([prisma.recognizedRevenue.groupBy({by:['wing'],where:{postingDate:{gte:start,lt:end}},_sum:{amountCents:true}}),prisma.companyTarget.findMany({where:{year,metric:'REVENUE',unit:'ETB'}})]);
    const target=targets.length?targets.reduce((n,t)=>n+t.targetValue,0):null;
    const achieved=entries.reduce((n,e)=>n+Number(e._sum.amountCents || 0n)/100,0);
    res.json({year,target,achieved,achievementPct:target?100*achieved/target:null,canPost:req.user?.departmentCode==='FINANCE'});
  }catch(e){next(e)}
});
revenue.post('/revenue', requirePermission('module.budget.approve',{scopeType:'COMPANY',action:'A'}), async(req:AuthenticatedRequest,res,next)=>{
  try{
    if(req.user?.departmentCode!=='FINANCE'){res.status(403).json({error:'Finance posting authority required.'});return;}
    const parsed=z.object({reference:z.string().trim().min(1).max(100),postingDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),wing:z.enum(['CIVIL','MECHANICAL','CENTRAL']),amount:z.string().regex(/^[1-9]\d{0,10}(\.\d{1,2})?$|^0\.\d{1,2}$/)}).safeParse(req.body);
    if(!parsed.success){res.status(400).json({error:'Enter a reference, a valid date and a positive ETB amount with up to two decimal places.'});return;}
    const {reference,postingDate,wing,amount}=parsed.data;
    const date=new Date(postingDate+'T00:00:00Z'), cents=Math.round(Number(amount)*100);
    if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==postingDate||cents<=0){res.status(400).json({error:'Invalid date or amount.'});return;}
    const posting=await prisma.recognizedRevenue.create({data:{reference:reference.toUpperCase(),postingDate:date,wing,amountCents:BigInt(cents),postedById:req.user!.id},select:{id:true}});
    res.status(201).json(posting);
  }catch(e:any){if(e.code==='P2002'){res.status(409).json({error:'This posting reference already exists.'});return;}next(e)}
});