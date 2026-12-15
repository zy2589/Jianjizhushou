let oneClickEditDraft=null,oneClickEditRunning=false,oneClickEditCancelled=false,oneClickEditJob='',oneClickEditStage='configuration';
function reportOneClickEditError(error){
  const message=String(error?.message||error).replace(/([?&](?:key|token|api_key)=)[^\s&]+/gi,'$1[redacted]').slice(0,500);
  try{window.chrome?.webview?.postMessage({type:'workflowDiagnostic',workflow:'one-click-edit',stage:oneClickEditStage,message});}catch{}
  $('oneClickEditStatus').textContent=`${oneClickEditStage==='configuration'?'配置失败':'处理未完成'}：${message}`;
}
function oneClickEditReadDraft(){
  oneClickEditDraft.style.fontSize=clamp(Number($('oneClickEditSize').value)||65,10,180);
  oneClickEditDraft.lines=Number($('oneClickEditLines').value)===1?1:2;
  oneClickEditDraft.style.captionLines=oneClickEditDraft.lines;
  oneClickEditDraft.transform.width=clamp(Number($('oneClickEditWidth').value)||860,160,state.width);
  oneClickEditDraft.transform.y=clamp(Number($('oneClickEditY').value)||0,-state.height/2,state.height/2);
  return oneClickEditDraft;
}
function oneClickEditEmphasis(words,style,language=state.manuscriptLanguage||"en"){
  if(!style.keywordMode||words.some(word=>word.emphasis===true))return;
  const common={en:'a an and are as at be been but by can could did do does for from had has have he her him his how i if in into is it its me my of on or our she so that the their them then there these they this those to us was we were what when where which who will with would you your',fr:'le la les un une des et en de du à au aux pour par qui que il elle on nous vous ils elles ce ces sur dans',ht:'ak yon nan pou ki se li nou yo ou mwen sa te ap pa sou gen ka'};
  const stop=new Set((common[language]||'').split(' '));
  const candidates=words.map((word,index)=>({index,text:String(word.display||'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')})).filter(word=>word.text.length>=4&&!stop.has(word.text));
  for(const item of candidates.sort((a,b)=>b.text.length-a.text.length||a.index-b.index).slice(0,words.length>=10?2:1))words[item.index].emphasis=true;
}
function oneClickEditPaint(){
  if(!oneClickEditDraft)return;
  const draft=oneClickEditReadDraft(),text=String($('scriptText')?.value||state.script||'Your selected subtitle style').split(/\s+/).slice(0,9).join(' ');
  const caption={text,start:0,end:4,words:text.split(/\s+/).map((display,i)=>({display,start:i*.3,end:(i+1)*.3}))};
  oneClickEditEmphasis(caption.words,draft.style);
  const previewStyle={...draft.style,captionMotion:'static'};
  let painted=paintCaptionFrame(caption,previewStyle,1,draft.transform.width,.42);
  if(painted.layout.lines.length>draft.lines){
    const count=painted.layout.lines.slice(0,draft.lines).reduce((n,line)=>n+line.words.length,0);
    caption.words=caption.words.slice(0,Math.max(1,count));
    caption.text=caption.words.map(word=>word.display).join(' ');
    painted=paintCaptionFrame(caption,previewStyle,1,draft.transform.width,.42);
  }
  $('oneClickEditPreview').replaceChildren(painted.canvas);
}
function oneClickEditFill(){
  const draft=oneClickEditDraft;
  $('oneClickEditSize').value=draft.style.fontSize||65;$('oneClickEditLines').value=String(draft.lines);
  $('oneClickEditWidth').value=draft.transform.width;$('oneClickEditY').value=draft.transform.y;oneClickEditPaint();
}
async function saveOneClickEditDraft(){
  const draft=oneClickEditReadDraft(),saved=await nativeCall('loadOneClickPresets');
  const preset={...draft,id:'one-click-edit',name:'一键剪辑',denoise:false,trimPauses:false,autoExport:false};
  await nativeCall('saveOneClickPresets',{presets:[...(saved.presets||[]).filter(p=>p.id!==preset.id),preset],activeId:preset.id});
}
async function openOneClickEdit(){
  if(openProjectTabs.length<2&&!state.video?.path)return toast('请先导入已经处理好降噪和气口的视频');
  if(oneClickEditRunning)return $('oneClickEditDialog').showModal();
  if(window.mediaOperationBusy||captionAnalysisActive||state.exportPreparing||state.exportJobId||openTabsMatchBusy||openTabsExportBusy)return toast('请先完成当前处理任务');
  oneClickEditStage='configuration';
  await loadCustomPresets();
  const saved=await nativeCall('loadOneClickPresets').catch(()=>({presets:[]}));
  const preset=(saved.presets||[]).find(p=>p.id==='one-click-edit');
  oneClickEditDraft={style:{...state.captionStyle,...(preset?.style||{}),fontSize:65},transform:{...state.captionTransform,...(preset?.transform||{})},lines:preset?.lines||state.captionLines||2};
  const select=$('oneClickEditStyle');select.replaceChildren(new Option('当前配置','current'));
  const hidden=hiddenBuiltinCaptionPresetKeys();
  allCaptionPresets().forEach((p,index)=>{if(!p.isCustom&&presets.includes(p)&&hidden.has(builtinCaptionPresetKey(p)))return;select.add(new Option(`${p.category||'自定义'} · ${p.name}`,String(index)));});
  oneClickEditFill();$('oneClickEditStatus').textContent=openProjectTabs.length>1?`将同时提交 ${openProjectTabs.length} 个打开工程；不处理气口、降噪或导出。`:'选择字幕样式后点击开始；不会处理气口、降噪或导出。';
  if(!$('oneClickEditDialog').open)$('oneClickEditDialog').showModal();
}
function oneClickEditBusy(busy){
  for(const id of ['oneClickEditStart','oneClickEditSave','oneClickEditClose','oneClickEditStyle','oneClickEditSize','oneClickEditLines','oneClickEditWidth','oneClickEditY'])$(id).disabled=busy;
  $('oneClickEditCancel').hidden=!busy;$('oneClickEditProgress').hidden=!busy;
}
async function startOneClickEdit(){
  if(oneClickEditRunning)return;
  if(window.mediaOperationBusy||captionAnalysisActive||state.exportPreparing||state.exportJobId||openTabsMatchBusy||openTabsExportBusy)return $('oneClickEditStatus').textContent='请先完成当前处理任务，再点击开始。';
  const script=String($('scriptText')?.value||state.script||'').trim();
  if(!script)return $('oneClickEditStatus').textContent='请先在工程里填写正确文案。';
  const track=state.autoTranscript?.trackId||'caption';
  if(['video','audio',track,'review'].some(isTrackLocked))return $('oneClickEditStatus').textContent='请先解锁主音画、字幕和问题轨道。';
  let sourceClips=manuscriptSourceClips();if(!sourceClips.length)return $('oneClickEditStatus').textContent='时间线上没有可识别的音频片段，请先把素材放入时间线。';
  await saveOneClickEditDraft();
  let before=null,undoLength=state.undo.length,redo=[...state.redo];const projectId=state.projectId;
  let signature=autoCaptionTimelineSignature();const inputPath=state.video.path;
  let mutated=false;
  const active=()=>{if(oneClickEditCancelled)throw Error('处理已取消');if(state.projectId!==projectId||state.video?.path!==inputPath||autoCaptionTimelineSignature()!==signature||String($('scriptText')?.value||state.script||'').trim()!==script)throw Error('工程或文案已改变，已停止应用结果');};
  oneClickEditRunning=true;oneClickEditCancelled=false;window.mediaOperationBusy=true;oneClickEditBusy(true);
  try{
    oneClickEditStage='metadata';$('oneClickEditStatus').textContent='正在确认素材信息…';
    const metadataDeadline=Date.now()+20000;
    while(state.video?.analysisPending&&Date.now()<metadataDeadline){if(oneClickEditCancelled)throw Error('处理已取消');await new Promise(r=>setTimeout(r,200));}
    if(state.projectId!==projectId||state.video?.path!==inputPath)throw Error('工程已切换，未应用结果');
    if(state.video.analysisPending)throw Error('素材信息仍在读取，请稍后再点击开始');
    sourceClips=manuscriptSourceClips();signature=autoCaptionTimelineSignature();before=JSON.stringify(projectData(true));undoLength=state.undo.length;redo=[...state.redo];
    oneClickEditStage='model';
    const draft=structuredClone(oneClickEditDraft),model=await nativeCall('modelStatus');if(!model.ready&&!model.installed)throw Error('请先配置可用的听写引擎或本地模型');
    if(state.playing)await togglePlay();
    oneClickEditStage='recognition';$('oneClickEditStatus').textContent='正在识别并核对正确文案…';
    const started=await nativeCall('startScriptAnalysis',{inputPath,duration:state.sourceDuration,script,scriptLanguage:$('manuscriptLanguage')?.value||'',sourceClips,removals:[],captionLines:draft.lines,naturalPunctuation:false,forceRecognition:true,preserveRetakes:true});oneClickEditJob=started.jobId;
    let result;
    while(true){await new Promise(r=>setTimeout(r,500));active();const job=await nativeCall('scriptAnalysisStatus',oneClickEditJob);$('oneClickEditProgress').value=Math.round(Number(job.progress||0)*70);if(job.state==='failed'||job.state==='cancelled')throw Error(job.error||'识别已取消');if(job.state==='completed'){result=job.result;break;}}
    oneClickEditJob='';active();oneClickEditStage='verification';$('oneClickEditStatus').textContent='正在复听可安全处理的重复候选；其余问题将保留标签…';
    const plan=await nativeCall('oneClickEditPlan',{inputPath,duration:state.sourceDuration,script,sourceClips,operations:result.operations||[],language:$('manuscriptLanguage')?.value||'auto'});active();
    for(const pending of plan.pending.filter(p=>p.type==='mismatch')){
      for(const caption of result.captions||[])for(const word of caption.words||[]){
        if(word.start<pending.end&&word.end>pending.start){word.display=word.recognizedDisplay||word.originalDisplay||word.display;word.autoCorrected=false;word.issueId=pending.id;word.issueType='mismatch';word.action='review';}
      }
    }
    oneClickEditStage='captions';
    const grouped=bindMatchedCaptionSources(await nativeCall('regroupCaptions',{...captionLayoutPayload(draft.lines),captions:result.captions||[],style:draft.style,boxWidth:draft.transform.width,scale:draft.transform.scale||1,naturalPunctuation:false}),sourceClips);active();
    for(const caption of grouped)oneClickEditEmphasis(caption.words||[],draft.style);
    oneClickEditStage='apply';mutated=true;snapshot();state.captionStyle={...state.captionStyle,...draft.style};state.captionTransform={...state.captionTransform,...draft.transform};state.captionLines=draft.lines;
    const binding=bindGeneratedTranscript(grouped,track);
    state.captions=[...state.captions.filter(c=>(c.trackId||'caption')!==track),...grouped.map(c=>({...c,trackId:track}))];
    state.autoTranscript={...binding,trackId:track,sourcePath:inputPath,sourceSegments:result.sourceSegments||[],scriptAssisted:true,text:result.recognizedTranscript||result.transcript||''};
    state.recognizedText=result.recognizedTranscript||result.transcript||'';state.recognizedTextCleared=false;
    const otherReviews=state.reviewCaptions.filter(r=>r.captionTrackId&&r.captionTrackId!==track),otherIds=new Set(otherReviews.map(r=>r.issueId||r.id));
    state.issues=[...state.issues.filter(i=>otherIds.has(i.id)),...(result.issues||[]).map(i=>({...i,confirmedCut:false}))];state.issues.push(...plan.pending.filter(p=>!state.issues.some(i=>i.id===p.id)).map(p=>({...p})));state.matchIssues=state.issues.map(i=>({...i}));
    state.reviewCaptions=[...otherReviews,...bindMatchedReviewSources([...(result.reviewCaptions||[]),...plan.pending.map(p=>({...p,issueId:p.id,captionTrackId:track,action:'review'}))],sourceClips).map(r=>({...r,transcriptId:binding.id,captionTrackId:track}))];
    state.alignmentOperations=result.operations||[];state.alignmentDuration=result.outputDuration||state.duration;
    let applied=0;
    for(const cut of [...plan.cuts].sort((a,b)=>b.start-a.start)){
      const review=bindMatchedReviewSources([{...cut,id:cut.id,issueId:cut.id,action:'cut',captionTrackId:track}],sourceClips)[0];
      if(!review)continue;state.issues.push({...cut});state.reviewCaptions.push(review);const duration=state.duration;
      deleteRepeatedReview(review.id);if(state.duration<duration-frameDuration()/2)applied++;
      else {for(const issue of [...state.issues,...state.reviewCaptions].filter(i=>i.id===cut.id||i.issueId===cut.id)){issue.confirmedCut=false;issue.needsAudioReview=true;issue.action='review';issue.reason='复听支持重复，但无法安全定位剪切范围，保留原片供人工核对';}}

    }
    recomputeContentDuration();clampTracksToDuration();state.undo.splice(undoLength);const delta=editHistoryDelta(JSON.parse(before),projectData(true));if(delta)state.undo.push(JSON.stringify(delta));state.redo=[];
    oneClickEditStage='save';captionInspectorKey='';renderAll();await flushAutoSave();$('oneClickEditProgress').value=100;
    $('oneClickEditStatus').textContent=`处理完成，待你检查：自动剪除 ${applied} 处复听确认的重复；${state.issues.length} 处问题保留标签。未处理气口、降噪，未导出。`;
  }catch(error){
    if(oneClickEditJob)await nativeCall('cancelScriptAnalysis',oneClickEditJob).catch(()=>{});
    if(mutated&&state.projectId===projectId){state.undo.splice(undoLength);state.redo=redo;applyHistoryState(JSON.parse(before));renderAll();}
    reportOneClickEditError(error);
  }finally{oneClickEditJob='';oneClickEditRunning=false;window.mediaOperationBusy=false;oneClickEditBusy(false);renderOpenProjectTabs();}
}
$('oneClickEdit')?.addEventListener('click',()=>openOneClickEdit().catch(e=>{reportOneClickEditError(e);toast(e.message);}));
$('oneClickEditClose').onclick=()=>$('oneClickEditDialog').close();
$('oneClickEditDialog').addEventListener('cancel',event=>{if(oneClickEditRunning)event.preventDefault();});
$('oneClickEditSave').onclick=()=>saveOneClickEditDraft().then(()=>{$('oneClickEditStatus').textContent='配置已保存，尚未开始处理。';}).catch(reportOneClickEditError);
$('oneClickEditStart').onclick=async()=>{
  if(openProjectTabs.length<2)return startOneClickEdit().catch(reportOneClickEditError);
  try{
    const draft=structuredClone(oneClickEditReadDraft());await saveOneClickEditDraft();
    $('oneClickEditDialog').close();
    await runOpenProjectBatchMatch({oneClickDraft:draft});
  }catch(error){reportOneClickEditError(error);}
};
$('oneClickEditCancel').onclick=()=>{oneClickEditCancelled=true;if(oneClickEditJob)nativeCall('cancelScriptAnalysis',oneClickEditJob).catch(()=>{});$('oneClickEditStatus').textContent='正在取消；尚未应用的结果不会写入工程。';};
$('oneClickEditStyle').onchange=event=>{const preset=allCaptionPresets()[Number(event.target.value)];if(event.target.value!=='current'&&preset){
  oneClickEditDraft.style=normalizedCaptionStyle(window.ClipAssistantPresetSafety.sanitizePresetStyle(preset.style));
  if(preset.style?.captionLines!=null)oneClickEditDraft.lines=normalizeCaptionLineMode(preset.style.captionLines);
  if(Number.isFinite(Number(preset.style?.captionYRatio)))oneClickEditDraft.transform.y=Math.round((Number(preset.style.captionYRatio)-.5)*state.height);
}oneClickEditFill();};
for(const id of ['oneClickEditSize','oneClickEditLines','oneClickEditWidth','oneClickEditY'])$(id).oninput=oneClickEditPaint;

$('oneClickEditWidth').onchange=()=>{const draft=oneClickEditReadDraft();$('oneClickEditWidth').value=draft.transform.width;oneClickEditPaint();};
