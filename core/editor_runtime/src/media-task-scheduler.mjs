/** Foreground media work preempts optional previews; playback suspends optional work. */
export class MediaTaskScheduler {
 constructor(){this.foreground=[];this.background=[];this.activeForeground=null;this.activeBackground=null;this.external=new Set();this.interactionUntil=0;this.timer=null;this.closed=false;}
 schedule(task,{background=false,signal}={}){
  return new Promise((resolve,reject)=>{
   if(this.closed||signal?.aborted)return reject(this.cancelled());
   const job={task,resolve,reject,signal,background,control:null,suspended:false};
   job.abort=()=>{
    const queue=background?this.background:this.foreground,index=queue.indexOf(job);
    if(index>=0){queue.splice(index,1);signal.removeEventListener('abort',job.abort);reject(this.cancelled());this.drain();}
    else if(this.activeForeground===job || this.activeBackground===job){
     try{job.control?.cancel?.();}catch{}
     reject(this.cancelled());
    }
   };
   signal?.addEventListener('abort',job.abort,{once:true});(background?this.background:this.foreground).push(job);this.drain();
  });
 }
 cancelled(){return Object.assign(new Error('媒体处理已取消。'),{name:'AbortError',code:'ABORT_ERR'});}
 activity(playing){
  if(this.closed)return this.status();
  this.interactionUntil=playing?Date.now()+3000:0;clearTimeout(this.timer);
  if(playing){this.timer=setTimeout(()=>this.drain(),3050);this.timer.unref?.();}
  this.drain();return this.status();
 }
 trackExternal(child){
  if(this.closed){try{child.kill();}catch{}return ()=>{};}
  this.external.add(child);let ended=false;
  const release=()=>{if(ended)return;ended=true;this.external.delete(child);child.removeListener('close',release);child.removeListener('error',release);this.drain();};
  child.once('close',release);child.once('error',release);this.drain();return release;
 }
 status(){return {foregroundRunning:!!this.activeForeground||!!this.external.size,exportsRunning:this.external.size,backgroundRunning:!!this.activeBackground,backgroundPaused:!!this.activeBackground?.suspended,queued:this.foreground.length+this.background.length};}
 shutdown(){
  if(this.closed)return;
  this.closed=true;clearTimeout(this.timer);
  for(const job of [...this.foreground.splice(0),...this.background.splice(0)]){
   job.signal?.removeEventListener('abort',job.abort);job.reject(this.cancelled());
  }
  for(const child of this.external){try{child.kill();}catch{}}
  for(const job of [this.activeBackground,this.activeForeground]){try{job?.control?.cancel?.();}catch{}job?.reject(this.cancelled());}
 }
 drain(){
  if(this.closed)return;
  const blocked=this.foreground.length>0||!!this.activeForeground||this.external.size>0||Date.now()<this.interactionUntil;
  const background=this.activeBackground;
  if(background && blocked!==background.suspended){background.suspended=blocked;try{blocked?background.control?.pause?.():background.control?.resume?.();}catch{}}
  if(!this.activeForeground&&!this.external.size&&this.foreground.length)this.start(this.foreground.shift());
  if(!blocked&&!this.activeBackground&&this.background.length)this.start(this.background.shift());
 }
 start(job){
  const key=job.background?'activeBackground':'activeForeground';this[key]=job;
  Promise.resolve().then(()=>{
   if(this.closed||job.signal?.aborted)throw this.cancelled();
   return job.task(control=>{job.control=control;if(this.closed||job.signal?.aborted)control.cancel?.();else if(job.suspended)control.pause?.();});
  }).then(job.resolve,job.reject).finally(()=>{job.signal?.removeEventListener('abort',job.abort);if(this[key]===job)this[key]=null;this.drain();});
 }
}
export const mediaTaskScheduler=new MediaTaskScheduler();
process.once('exit',()=>mediaTaskScheduler.shutdown());
