let portraitRepairJob='',portraitRepairBusy=false,portraitRepairCancelled=false,portraitPreviewResult=null;
function selectedPortraitTarget(){
 const resolve=ref=>{
  if(ref?.type==='videolayer'){
   const clip=(state.videoLayers||[]).find(item=>item.id===ref.id);
   return clip?{type:'videolayer',id:clip.id,clip,path:clip.portraitRepair?.originalPath||clip.path}:null;
  }
  if(ref?.type==='video'){
   const clip=ref.id==='main'?activeMainVideoClip():mainClips().find(item=>item.id===ref.id);
   return clip?{type:'video',id:clip.id,clip,path:state.video?.path}:null;
  }
  return null;
 };
 const explicit=resolve(state.selected);if(explicit?.path)return explicit;
 const time=Number(state.currentTime||0),covers=target=>time>=Number(target.clip.start||0)&&time<Number(target.clip.end||0);
 const chosen=(state.selectedItems||[]).map(resolve).filter(target=>target?.path);
 if(chosen.length===1)return chosen[0];
 if(chosen.length>1){const current=chosen.filter(covers);return current.length===1?current[0]:null;}
 // Reopened split projects can retain the default main selection even though
 // all remaining picture clips have been materialized into independent layers.
 const visible=[...(state.videoLayers||[]).map(clip=>resolve({type:'videolayer',id:clip.id})),...mainClips().map(clip=>resolve({type:'video',id:clip.id}))]
  .filter(target=>target?.path&&!target.clip.missing&&state.trackVisibility?.[target.clip.trackId||'video']!==false&&covers(target));
 return visible.length===1?{...visible[0],automatic:true}:null;
}
function portraitOptions(){return {smoothing:$('portraitSmoothing').checked,blemish:$('portraitBlemish').checked,quality:$('portraitQuality').checked,strength:Number($('blemishStrength')?.value??40)/100,smoothingStrength:Number($('portraitSmoothingStrength')?.value??40)/100,blemishStrength:Number($('blemishStrength')?.value??40)/100,qualityStrength:Number($('portraitQualityStrength')?.value??40)/100};}
function portraitContextKey(target){return JSON.stringify([target.type,target.id,target.path,target.clip.start,target.clip.end,target.clip.sourceStart,target.clip.sourceEnd]);}
function showPortraitPreview(result,sourceTime=0){
 portraitPreviewResult={...result,sourceTime};const video=$('portraitCompareVideo'),original=$('portraitCompareSource');
 for(const player of [video,original])player.pause();
 video.src=result.url;original.src=result.originalUrl;
 video.onloadedmetadata=()=>{video.currentTime=sourceTime;};
 video.onseeked=()=>syncPortraitComparison();
 original.onloadedmetadata=()=>{original.currentTime=sourceTime+Number(result.sourceStart||0);};
 const applied=result.options||portraitOptions();$('portraitCompareStrength').textContent=`磨皮 ${Math.round((applied.smoothingStrength??applied.strength)*100)}% · 去瑕疵 ${Math.round((applied.blemishStrength??applied.strength)*100)}% · 画质 ${Math.round((applied.qualityStrength??applied.strength)*100)}%`;
 $('portraitCompareDialog').classList.add('on');$('portraitCompareClose').focus();
}
async function runPortraitRepair({preview=false,optimize=false}={}){
 if(portraitRepairBusy)return;
 if(window.mediaOperationBusy||captionAnalysisActive||openTabsMatchBusy||openTabsExportBusy||state.exportPreparing)return toast('请先完成当前处理任务');
 const target=selectedPortraitTarget();if(!target?.path)return toast('请在时间线上选中要处理的视频片段');
 if(selectionIsLocked(target.type,target.id))return toast('请先解锁选中的视频轨道');
 if(optimize)for(const id of ['portraitSmoothing','portraitBlemish','portraitQuality'])$(id).checked=true;
 const options=portraitOptions();if(!options.smoothing&&!options.blemish&&!options.quality)return toast('请至少开启一项画面修复');
 if(target.type==='video'&&state.video?.analysisPending)return toast('视频仍在读取中，请稍后再处理');
 if(target.automatic){state.selected={type:target.type,id:target.id};state.selectedItems=[state.selected];renderAll();}
 const projectId=state.projectId,key=portraitContextKey(target),clip=target.clip;
 const clipStart=Number(clip.sourceStart||0),clipEnd=Number(clip.sourceEnd||state.sourceDuration);
 const rate=(clipEnd-clipStart)/Math.max(.001,clip.end-clip.start);
 const start=preview?Math.max(clipStart,Math.min(Math.max(clipStart,clipEnd-3),clipStart+(state.currentTime-clip.start)*rate)):clipStart;
 const end=preview?Math.min(clipEnd,start+3):clipEnd;
 const active=()=>state.projectId===projectId&&portraitContextKey(selectedPortraitTarget()||{clip:{}})===key;
 let rollback=null;const undoLength=state.undo.length,previousRedo=[...state.redo];
 portraitRepairBusy=true;portraitRepairCancelled=false;window.mediaOperationBusy=true;$('portraitRepairCancel').hidden=false;
 for(const id of ['blemishOneClick','portraitPreview','portraitApply','blemishStrength','portraitSmoothingStrength','portraitQualityStrength','portraitSmoothing','portraitBlemish','portraitQuality'])$(id).disabled=true;
 try{
  if(state.playing)await togglePlay();
  $('portraitRepairStatus').textContent='正在准备画面修复…';
  const started=await nativeCall('startPortraitRepair',{inputPath:target.path,start,end,options,preview});portraitRepairJob=started.jobId;
  if(!portraitRepairJob)throw Error('画面修复服务没有返回任务编号');
  let status;
  do{
   await new Promise(resolve=>setTimeout(resolve,500));
   if(portraitRepairCancelled)throw Error('画面修复已取消');
   if(!active())throw Error('工程、选择或片段范围已经变化，未应用处理结果');
   status=await nativeCall('portraitRepairStatus',portraitRepairJob);
   $('portraitRepairStatus').textContent=status.state==='queued'?'正在等待可用处理资源…':`正在${preview?'生成短段预览':'处理所选片段'} ${Math.round((status.progress||0)*100)}%`;
   if(status.state==='failed'||status.state==='cancelled')throw Error(status.error||'画面修复已取消');
  }while(status.state!=='completed');
  portraitRepairJob='';if(!active())throw Error('工程已变化，未应用处理结果');
  const result=status.result;
  if(preview){showPortraitPreview({...result,strength:options.strength,options,projectId,targetKey:key});$('portraitRepairStatus').textContent='短段预览已生成；满意后可处理所选片段';return;}
  rollback=JSON.stringify(projectData(true));snapshot();
  let ref={type:target.type,id:target.id};if(ref.type==='video')ref=materializeMainSegment(ref.type,ref.id);
  const item=ref&&timelineObjectFor(ref.type,ref.id);if(!item)throw Error('无法定位所选视频片段，请重试');
  item.portraitRepair={originalPath:target.path,originalUrl:item.portraitRepair?.originalUrl||item.url,options,modelVersion:result.modelVersion,effectStart:clipStart,effectEnd:clipEnd};
  item.path=result.path;item.url=result.url;item.proxyPath='';item.proxyUrl='';item.proxyFailed=false;
  item.originalPath=target.path;item.width=result.width;item.height=result.height;
  state.selected=ref;state.selectedItems=[ref];
  previewSceneKey='';if(typeof layerSeekHold!=='undefined'&&layerSeekHold)layerSeekHold.hidden=true;
  renderAll();schedulePreviewRender(true);await flushAutoSave();rollback=null;
  $('portraitRepairStatus').textContent=`已处理所选片段，预览和导出共用处理结果${(options.smoothing||options.blemish)&&!result.faceFrames?' · 未检测到可修复的人脸':''}`;
  toast('所选视频片段已完成画面修复');
 }catch(error){
  if(rollback&&state.projectId===projectId){state.undo.splice(undoLength);state.redo=previousRedo;applyHistoryState(JSON.parse(rollback));renderAll();}
  if(portraitRepairJob)await nativeCall('cancelPortraitRepair',portraitRepairJob).catch(()=>{});
  $('portraitRepairStatus').textContent=error.message||String(error);toast(error.message||String(error));
 }finally{
  portraitRepairJob='';portraitRepairBusy=false;window.mediaOperationBusy=false;$('portraitRepairCancel').hidden=true;
  for(const id of ['blemishOneClick','portraitPreview','portraitApply','blemishStrength','portraitSmoothingStrength','portraitQualityStrength','portraitSmoothing','portraitBlemish','portraitQuality'])$(id).disabled=false;
  renderOpenProjectTabs();
 }
}
$('blemishOneClick').onclick=()=>runPortraitRepair({optimize:true});
$('portraitApply').onclick=()=>runPortraitRepair();
$('portraitPreview').onclick=()=>runPortraitRepair({preview:true});
$('portraitRepairCancel').onclick=()=>{portraitRepairCancelled=true;$('portraitRepairStatus').textContent='正在取消处理…';if(portraitRepairJob)void nativeCall('cancelPortraitRepair',portraitRepairJob).catch(()=>{});};
function closePortraitComparison(){comparisonVideo.pause();comparisonSource.pause();$('portraitCompareDialog').classList.remove('on');}
$('portraitCompareClose').onclick=closePortraitComparison;
$('portraitCompareDialog').onclick=event=>{if(event.target===$('portraitCompareDialog'))closePortraitComparison();};
const comparisonVideo=$('portraitCompareVideo'),comparisonSource=$('portraitCompareSource');
function syncPortraitComparison(){
 if(!portraitPreviewResult)return;
 const wanted=comparisonVideo.currentTime+Number(portraitPreviewResult.sourceStart||0);
 if(Math.abs(comparisonSource.currentTime-wanted)>.08)comparisonSource.currentTime=wanted;
}
comparisonVideo.addEventListener('seeking',syncPortraitComparison);
comparisonVideo.addEventListener('timeupdate',syncPortraitComparison);
comparisonVideo.addEventListener('play',()=>{syncPortraitComparison();void comparisonSource.play().catch(()=>{});});
comparisonVideo.addEventListener('pause',()=>comparisonSource.pause());
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&$('portraitCompareDialog').classList.contains('on')){event.preventDefault();event.stopPropagation();closePortraitComparison();}},true);
$('portraitCompareOriginal').onclick=()=>{if(comparisonVideo.paused)void comparisonVideo.play().catch(()=>{});else comparisonVideo.pause();};
const previousPortraitCompare=$('toggleBeauty').onclick;
$('toggleBeauty').onclick=async event=>{
 const target=selectedPortraitTarget();
 if(portraitPreviewResult?.projectId===state.projectId&&target&&portraitPreviewResult.targetKey===portraitContextKey(target)){showPortraitPreview(portraitPreviewResult,portraitPreviewResult.sourceTime||0);return;}
 if(!target?.clip?.portraitRepair)return toast('请先点击预览 3 秒，生成当前片段的对比画面');
 const repair=target.clip.portraitRepair;
 showPortraitPreview({url:target.clip.url,originalUrl:repair.originalUrl,sourceStart:0,strength:repair.options.strength,options:repair.options},Math.max(0,target.clip.sourceStart+(state.currentTime-target.clip.start)*(target.clip.sourceEnd-target.clip.sourceStart)/Math.max(.001,target.clip.end-target.clip.start)));
};
const previousPortraitReset=$('resetBeauty').onclick;
$('resetBeauty').onclick=event=>{
 const target=selectedPortraitTarget();if(!target?.clip?.portraitRepair)return previousPortraitReset?.(event);
 if(portraitRepairBusy)return;
 snapshot();const item=target.clip;item.path=item.portraitRepair.originalPath;item.url=item.portraitRepair.originalUrl;
 delete item.portraitRepair;renderAll();queueAutosave();$('portraitRepairStatus').textContent='已恢复所选片段的原始画面';
};

for(const id of ['portraitSmoothingStrength','blemishStrength','portraitQualityStrength']){
 $(id).onpointerdown=null;
 $(id).oninput=event=>{$(id+'Out').textContent=event.target.value+'%';};
 $(id).onchange=()=>{
  if(!selectedPortraitTarget())return;
  $('portraitRepairStatus').textContent='此项强度已改变，正在生成新预览；处理所选片段后保存此效果';
  void runPortraitRepair({preview:true});
 };
}
for(const id of ['portraitSmoothing','portraitBlemish','portraitQuality'])$(id).onchange=()=>{$('portraitRepairStatus').textContent='修复选项已改变，请预览或处理所选片段以应用';};
let lastPortraitSelection='';
window.syncPortraitRepairControls=()=>{
 const target=selectedPortraitTarget(),key=target?target.type+':'+target.id:'';
 if(portraitRepairBusy||key===lastPortraitSelection)return;
 lastPortraitSelection=key;
 const repair=target?.clip?.portraitRepair,options=repair?.options||{smoothing:true,blemish:true,quality:true,strength:.4};
 for(const [id,field] of [['portraitSmoothing','smoothing'],['portraitBlemish','blemish'],['portraitQuality','quality']])$(id).checked=!!options[field];
 for(const [id,field] of [['portraitSmoothingStrength','smoothingStrength'],['blemishStrength','blemishStrength'],['portraitQualityStrength','qualityStrength']]){$(id).value=Math.round((options[field]??options.strength??.4)*100);$(id+'Out').textContent=$(id).value+'%';}
 $('portraitRepairStatus').textContent=repair?.needsRebuild?'修复缓存缺失，当前显示原片；可重新处理':repair?'所选片段已有修复结果，可对比原片或重置':target?`将处理视频片段：${Number(target.clip.start||0).toFixed(1)}–${Number(target.clip.end||0).toFixed(1)} 秒`:'请选中视频片段，或将播放头移到唯一的视频画面上。';
};
