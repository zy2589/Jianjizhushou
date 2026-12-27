import fs from 'node:fs';
import path from 'node:path';
import {parentPort,workerData} from 'node:worker_threads';
import {cleanDeletedProjectCaches} from './project-cache-cleanup.mjs';
const {projectId,directory,root}=workerData;
try{
 if(!/^[a-f0-9-]{24,64}$/i.test(projectId)||path.dirname(path.resolve(directory))!==path.join(path.resolve(root),'deleted-projects'))throw Error('工程清理目录无效');
 const trashRoot=path.join(root,'deleted-projects');
 const pattern=new RegExp('^'+projectId+'-\\d{10,16}$','i');
 const targets=fs.readdirSync(trashRoot,{withFileTypes:true}).filter(e=>e.isDirectory()&&!e.isSymbolicLink()&&pattern.test(e.name)).map(e=>path.join(trashRoot,e.name));
 for(const target of targets){
  const report=await cleanDeletedProjectCaches({root,directory:target,projectId});
  // Keep a durable deleted-project record so a blocked/failed cleanup can
  // retry on next launch rather than losing its ownership information.
  if(!report.referenceScanBlocked&&!report.failures)await fs.promises.rm(target,{recursive:true,force:true,maxRetries:8,retryDelay:100});
  parentPort?.postMessage({type:'cleanup',...report,pending:!!report.referenceScanBlocked||!!report.failures});
 }
}catch(error){parentPort?.postMessage({type:'cleanup-error',message:error.message});}
finally{parentPort?.close();}
