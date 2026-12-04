import {Router} from 'express';
import path from 'path';
import prisma from './prisma';
import {authenticateToken,AuthenticatedRequest} from './middleware/auth';
import {RequestService} from './services/request.service';
import {storeIncomingMedia,removeStoredMedia} from './services/media.service';
import {requireAnyScopePermission} from './middleware/permission';

export const requestRecords=Router();
requestRecords.use(authenticateToken);
requestRecords.patch('/:id/status',requireAnyScopePermission('module.approvals.update'),async(req:AuthenticatedRequest,res,next)=>{
  const previous:Record<string,string>={PROCESSING:'APPROVED',COMPLETED:'PROCESSING',CLOSED:'COMPLETED'};
  const status=String(req.body.status);
  if(!Object.prototype.hasOwnProperty.call(previous,status)){res.status(400).json({error:'Invalid requisition status.'});return;}
  try{
    const scope=await RequestService.scope(req.user!.id,'module.approvals.update');
    const changed=await prisma.$transaction(async tx=>{
      const result=await tx.request.updateMany({where:{id:req.params.id,AND:[scope],currentStatus:previous[status]},data:{currentStatus:status}});
      if(result.count)await tx.approvalHistory.create({data:{requestId:req.params.id,actionById:req.user!.id,actionType:status}});
      return result.count;
    });
    if(!changed){res.status(409).json({error:'The transition is unavailable for this requisition or your access scope.'});return;}
    res.json({status});
  }catch(e){next(e);}
});
requestRecords.post('/:id/attachments',requireAnyScopePermission('module.approvals.create'),async(req:AuthenticatedRequest,res)=>{
  let stored:Awaited<ReturnType<typeof storeIncomingMedia>>|undefined;
  try{
    const where={id:req.params.id,requestedById:req.user!.id,currentStatus:{in:['SUBMITTED','RETURNED']}};
    if(!await prisma.request.findFirst({where,select:{id:true}})){res.status(403).json({error:'Attachments can be added by the author before review.'});return;}
    stored=await storeIncomingMedia(req,String(req.query.fileName || ''),'requests');
    const {fileName,mimeType,storagePath,byteSize}=stored;
    const result=await prisma.$transaction(async tx=>{
      await tx.request.findFirstOrThrow({where});
      return tx.requestAttachment.create({data:{requestId:req.params.id,uploadedById:req.user!.id,fileName,mimeType,storagePath,byteSize},select:{id:true,fileName:true}});
    });
    res.status(201).json({attachment:result});
  }catch(e:any){if(stored)await removeStoredMedia(stored.storagePath);res.status(400).json({error:e.message});}
});
requestRecords.get('/:id/attachments/:attachmentId',requireAnyScopePermission('module.approvals.view'),async(req:AuthenticatedRequest,res,next)=>{
  try{
    const row=await prisma.requestAttachment.findFirst({where:{id:req.params.attachmentId,requestId:req.params.id,request:await RequestService.scope(req.user!.id,'module.approvals.view',true)}});
    if(!row){res.status(404).json({error:'Attachment unavailable.'});return;}
    res.download(path.resolve('uploads',row.storagePath),row.fileName);
  }catch(e){next(e);}
});
