let openProjectTabs = [];
let projectTabSwitchBusy = false;
let openTabsMatchBusy = false;
let openTabsMatchPreparing = false;
let openTabsMatchCancelled = false;
let openTabsExportBusy = false;
let openTabsSearchBusy = false;
const openProjectBackgroundExportJobs = window.openProjectBackgroundExportJobs || new Map();
window.openProjectBackgroundExportJobs = openProjectBackgroundExportJobs;
const openProjectBackgroundMatchJobs = window.openProjectBackgroundMatchJobs || new Map();
window.openProjectBackgroundMatchJobs = openProjectBackgroundMatchJobs;

function cloneProjectMatchData(data) {
  try { return structuredClone(data || {}); }
  catch { return JSON.parse(JSON.stringify(data || {})); }
}

function withIsolatedProjectMatchState(projectData, callback) {
  const activeState = { ...state };
  const activeGapSelection = typeof timelineGapSelection === "undefined" ? null : timelineGapSelection;
  const data = cloneProjectMatchData(projectData);
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, data, {
    undo:[],redo:[],selectedItems:[],selected:{type:"video",id:"main"},
    playing:false,initializing:true,backgroundEdit:!!data.backgroundEdit,
    videoLayers: data.videoLayers || [],
    libraryAssets: data.libraryAssets || [],
    hiddenLibraryPaths: data.hiddenLibraryPaths || [],
    audioAssets: data.audioAssets || [],
    images: data.images || [],
    titles: data.titles || [],
    captions: data.captions || [],
    reviewCaptions: data.reviewCaptions || [],
    issues: data.issues || [],
    matchIssues: data.matchIssues || data.issues || [],
    removals: data.removals || [],
    manualCuts: data.manualCuts || [],
    audioCuts: data.audioCuts || [],
    mainAudioRemovals: data.mainAudioRemovals || data.removals || [],
    mainAudioManualCuts: data.mainAudioManualCuts || data.manualCuts || [],
    mainVideoClipOffsets: data.mainVideoClipOffsets || {},
    mainAudioClipOffsets: data.mainAudioClipOffsets || {},
    mainAudioTrackMap: data.mainAudioTrackMap || {},
    trackLocks: data.trackLocks || {},
    trackSyncLocks: data.trackSyncLocks || {},
    captionLines: data.captionLines || 1,
    captionStyle: data.captionStyle || {},
    captionTransform: data.captionTransform || { scale: 1, width: Number(data.width) || 1080 },
    audio: { speed: 1, ...(data.audio || {}) },
    avLinked: data.avLinked !== false,
    sourceDuration: Number(data.sourceDuration || 0),
    width: Number(data.width || 1080),
    height: Number(data.height || 1920),
    naturalCaptionPunctuation: typeof window.__captionWorkflowPreferences?.naturalCaptionPunctuation === 'boolean'
      ? window.__captionWorkflowPreferences.naturalCaptionPunctuation
      : data.naturalCaptionPunctuation !== false,
  });
  try {
    return callback();
  } finally {
    for (const key of Object.keys(state)) delete state[key];
    Object.assign(state, activeState);
    if (typeof timelineGapSelection !== "undefined") timelineGapSelection = activeGapSelection;
  }
}

function backgroundMatchMediaSignature(items = []) {
  return (items || []).map(item => [
    item.id || '', item.path || '', item.sourceMediaId || '', item.trackId || '',
    Number(item.start || 0), Number(item.end || 0), Number(item.sourceStart || 0),
    Number(item.sourceEnd || 0), Number(item.playbackRate || 0),
  ]);
}

function backgroundMatchContextSignature(data = {}) {
  // Metadata/UI initialization can materialize defaults without changing the edit.
  // Compare normalized edit inputs, never property insertion order or proxy state.
  const canonical = value => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,canonical(value[key])]))
      : value;
  const context = withIsolatedProjectMatchState(data, () => ({
    script: String(data.script || data.autoCaptionScript || '').trim(),
    manuscriptLanguage: String(data.manuscriptLanguage || 'en'),
    video: [state.video?.path || '', state.sourceDuration],
    sourceClips: backgroundMatchMediaSignature(manuscriptSourceClips()),
    timeline: [state.avLinked, Number(state.audio.speed || 1), state.removals, state.manualCuts,
      state.mainAudioRemovals, state.mainAudioManualCuts, state.audioCuts,
      Number(state.mainTimelineOffset || 0), Number(state.mainAudioTimelineOffset || 0),
      state.mainVideoClipOffsets, state.mainAudioClipOffsets,
      backgroundMatchMediaSignature(state.videoLayers), backgroundMatchMediaSignature(state.audioAssets)],
    captions: [state.captions, state.autoTranscript || null, state.reviewCaptions, state.issues, state.matchIssues],
    settings: [state.captionLines, state.naturalCaptionPunctuation, state.captionStyle,
      state.captionTransform, state.width, state.height, state.trackLocks, state.trackSyncLocks],
  }));
  return JSON.stringify(canonical(context));
}

function backgroundMatchStaleResult(job, data, stage) {
  let changed=[];
  try {const before=JSON.parse(job.contextSignature),after=JSON.parse(backgroundMatchContextSignature(data));
    changed=Object.keys(before).filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key]));}catch{}
  const fields={script:'正确文案',manuscriptLanguage:'语种',video:'素材信息',sourceClips:'音频片段',timeline:'时间线',captions:'字幕或问题标签',settings:'字幕设置'};
  const reason=`未应用：${changed.map(key=>fields[key]||key).join('、')||'工程'}在处理期间改变，请重新处理`;
  try {window.chrome?.webview?.postMessage({type:'workflowDiagnostic',workflow:'batch-caption',stage,
    message:JSON.stringify({projectId:job.id,changed,reason})});}catch{}
  return {state:'stale',name:job.name,reason};
}

async function commitBackgroundProjectResult(job, latest, savedData) {
  if(typeof openTabsMatchCancelled !== 'undefined' && openTabsMatchCancelled)throw Error('批量处理已取消，未应用结果');
  const active = () => state.editorActive && state.projectId === job.id;
  const apply = () => {
    if (backgroundMatchContextSignature(projectData()) !== job.contextSignature) return false;
    snapshot(); Object.assign(state, savedData); renderAll(); queueAutosave();
    return true;
  };
  if (active()) {
    // Update the active owner first. A concurrent autosave must never serialize
    // the old zero-caption state over a result written behind its back.
    if (!apply()) return backgroundMatchStaleResult(job,projectData(),'active-commit');
    await flushAutoSave();
  } else {
    await nativeCall('saveProjectSnapshot', {projectId:job.id,projectName:job.name,
      data:savedData,expectedRevision:Number(latest?.revision || 0)});
    if (active()) {
      if (!apply()) return backgroundMatchStaleResult(job,projectData(),'active-commit');
      await flushAutoSave();
    }
  }
  const record = await nativeCall('loadProject',job.id);
  const persisted = record?.data || record || {};
  if (savedData.captions?.length && (!persisted.captions?.length ||
      persisted.autoTranscript?.id !== savedData.autoTranscript?.id))
    throw Error('字幕结果尚未保存到工程，请重试；本次未标记完成');
  return {state:'completed',name:job.name};
}

const backgroundMatchSavedFields = [
  'recognizedText', 'recognizedTextCleared', 'issues', 'matchIssues',
  'alignmentOperations', 'alignmentDuration', 'captions', 'autoTranscript', 'reviewCaptions', 'captionStyle',
];

function mergeBackgroundMatchResult(projectData, result, groupedCaptions, sourceClips) {
  return withIsolatedProjectMatchState(projectData, () => {
    state.captionStyle = { ...state.captionStyle, fontSize: 75 };
    state.recognizedText = result.transcript || '';
    state.recognizedTextCleared = false;
    const targetTrack = state.autoTranscript?.trackId || 'caption';
    const targetCaptions = state.captions.filter(caption => (caption.trackId || 'caption') === targetTrack);
    const deletedSources = targetCaptions.length ? state.autoTranscript?.deletedSources || [] : [];
    const otherCaptions = state.captions.filter(caption => (caption.trackId || 'caption') !== targetTrack);
    const otherReviews = state.reviewCaptions.filter(review => review.captionTrackId && review.captionTrackId !== targetTrack);
    const otherReviewIds = new Set(otherReviews.map(review => review.issueId || review.id));
    const otherIssues = (state.issues || []).filter(issue => otherReviewIds.has(issue.id));
    state.issues = [...otherIssues, ...(result.issues || [])];
    state.matchIssues = (result.issues || []).map(issue => ({ ...issue }));
    state.alignmentOperations = result.operations || [];
    state.alignmentDuration = Number(result.outputDuration || state.sourceDuration || 0);
    const reconciliation = reconcileCaptionAdditions(
      bindMatchedCaptionSources(groupedCaptions, sourceClips),
      targetCaptions,
      state.autoTranscript?.additionBaseline || [],
      state.autoTranscript?.editBaseline || [],
      deletedSources,
    );
    const binding = bindGeneratedTranscript(reconciliation.captions, targetTrack);
    state.captions = [...otherCaptions, ...reconciliation.captions];
    state.autoTranscript = {
      ...binding,
      deletedSources,
      additionBaseline: reconciliation.baseline,
      editBaseline: reconciliation.editBaseline,
      trackId: state.autoTranscript?.trackId || 'caption',
      text: state.recognizedText,
      sourcePath: state.video.path,
      sourceSegments: result.sourceSegments || [],
      scriptAssisted: true,
      panelOpen: true,
    };
    state.reviewCaptions = (result.reviewCaptions || []).filter(review =>
      ['missing', 'mismatch', 'repeat'].includes(review.type),
    ).filter(review => !reconciliation.resolvedIssueIds.has(review.issueId || review.id));
    state.reviewCaptions = [...otherReviews, ...bindMatchedReviewSources(state.reviewCaptions, sourceClips)
      .map(review => ({ ...review, transcriptId: binding.id, captionTrackId: state.autoTranscript.trackId }))];
    state.issues = state.issues.filter(issue => !reconciliation.resolvedIssueIds.has(issue.id));
    state.matchIssues = state.matchIssues.filter(issue => !reconciliation.resolvedIssueIds.has(issue.id));
    return Object.fromEntries(backgroundMatchSavedFields.map(key => [key, cloneProjectMatchData(state[key])]));
  });
}

async function readOpenProjectMatchData(projectId) {
  if (state.editorActive && state.projectId === projectId) {
    await flushAutoSave();
    const record = await nativeCall('loadProject',projectId);
    if (state.editorActive && state.projectId === projectId)
      return {...record,id:projectId,name:state.projectName,data:projectData()};
    return record;
  }
  return nativeCall('loadProject', projectId);
}

async function applyBackgroundOneClickResult(job, result, draft) {
  const before = await readOpenProjectMatchData(job.id);
  const data = before?.data || before || {};
  if (backgroundMatchContextSignature(data) !== job.contextSignature) return backgroundMatchStaleResult(job,data,'before-edit');
  const plan = await nativeCall('oneClickEditPlan',{inputPath:job.data.video.path,duration:job.data.sourceDuration,
    script:job.script,sourceClips:job.sourceClips,operations:result.operations||[],language:job.data.manuscriptLanguage||'auto'});
  for(const pending of plan.pending.filter(issue=>issue.type==='mismatch'))for(const caption of result.captions||[])for(const word of caption.words||[])if(word.start<pending.end&&word.end>pending.start)Object.assign(word,{display:word.recognizedDisplay||word.originalDisplay||word.display,autoCorrected:false,issueId:pending.id,issueType:'mismatch',action:'review'});
  const layout = withIsolatedProjectMatchState(data,()=>captionLayoutPayload(draft.lines));
  const grouped = await nativeCall('regroupCaptions',{...layout,script:job.script,captions:result.captions||[],style:draft.style,
    boxWidth:Math.min(Number(data.width)||1080,draft.transform.width),scale:draft.transform.scale||1,naturalPunctuation:false});
  for(const caption of grouped)oneClickEditEmphasis(caption.words||[],draft.style,job.data.manuscriptLanguage||'en');
  const latest = await readOpenProjectMatchData(job.id), latestData=latest?.data||latest||{};
  if (backgroundMatchContextSignature(latestData)!==job.contextSignature) return backgroundMatchStaleResult(job,latestData,'after-edit-plan');
  const updates=mergeBackgroundMatchResult({...latestData,captionLines:draft.lines},result,grouped,job.sourceClips);
  const edited=withIsolatedProjectMatchState({...latestData,...updates,backgroundEdit:true},()=>{
    state.captionStyle={...state.captionStyle,...draft.style};state.captionLines=draft.lines;
    state.captionTransform={...state.captionTransform,...draft.transform,width:Math.min(state.width,draft.transform.width)};
    const track=state.autoTranscript?.trackId||'caption';
    state.issues.push(...plan.pending.map(issue=>({...issue,confirmedCut:false})));
    state.reviewCaptions.push(...bindMatchedReviewSources(plan.pending.map(issue=>({...issue,issueId:issue.id,captionTrackId:track,action:'review'})),job.sourceClips));
    for(const cut of [...plan.cuts].sort((a,b)=>b.start-a.start)) {
      const review=bindMatchedReviewSources([{...cut,issueId:cut.id,action:'cut',captionTrackId:track}],job.sourceClips)[0];
      if(!review)continue;
      state.issues.push({...cut});state.reviewCaptions.push(review);
      const previous=state.duration;deleteRepeatedReview(review.id);
      if(state.duration>=previous-frameDuration()/2)for(const item of [...state.issues,...state.reviewCaptions].filter(item=>item.id===cut.id||item.issueId===cut.id))Object.assign(item,{confirmedCut:false,action:'review',needsAudioReview:true});
    }
    state.matchIssues=cloneProjectMatchData(state.issues);
    const saved=projectData(true);saved.script=latestData.script||'';saved.autoCaptionScript=latestData.autoCaptionScript||'';
    delete saved.backgroundEdit;return saved;
  });
  return commitBackgroundProjectResult(job,latest,edited);
}

async function applyBackgroundMatchResult(job, result) {
  const beforeGrouping = await readOpenProjectMatchData(job.id);
  const beforeData = beforeGrouping?.data || beforeGrouping || {};
  if (backgroundMatchContextSignature(beforeData) !== job.contextSignature)
    return backgroundMatchStaleResult(job,beforeData,'before-match');
  const groupingData = { ...beforeData, captionStyle: { ...(beforeData.captionStyle || {}), fontSize: 75 } };
  let groupedCaptions = result.captions || [];
  if (groupedCaptions.length) {
    try {
      const layout = withIsolatedProjectMatchState(groupingData, () => captionLayoutPayload(groupingData.captionLines));
      groupedCaptions = unwrap(await window.native.regroupCaptions({ captions: groupedCaptions, ...layout, script:job.script })) || groupedCaptions;
    } catch { /* Keep the analysis captions if grouping is unavailable. */ }
  }
  const latestRecord = await readOpenProjectMatchData(job.id);
  const latestData = latestRecord?.data || latestRecord || {};
  if (backgroundMatchContextSignature(latestData) !== job.contextSignature)
    return backgroundMatchStaleResult(job,latestData,'after-match-grouping');
  const updates = mergeBackgroundMatchResult(latestData, result, groupedCaptions, job.sourceClips);
  const savedData = { ...latestData, ...updates };
  return commitBackgroundProjectResult(job,latestRecord,savedData);
}

function projectTaskPresentation(task = {}) {
  const labels={queued:'排队中',preparing:'准备中',running:'处理中',completed:'完成',failed:'失败',skipped:'未开始',stale:'未应用'};
  const workflows={edit:'剪辑',match:'匹配',export:'导出'};
  const label=labels[task.state]||'待处理';
  const value=Number(task.progress);
  const percent=task.state==='completed'?'100%':task.state==='running'&&Number.isFinite(value)?`${Math.round(Math.max(0,Math.min(1,value))*100)}%`:'';
  return {label,percent,title:`${workflows[task.workflow]||'任务'} · ${label}${percent?' '+percent:''}${task.reason?' · '+task.reason:''}`};
}
function renderOpenProjectTabs() {
  const bar = $('openProjectTabs');
  const strip = $('projectTabStrip');
  if (!bar || !strip) return;
  bar.replaceChildren();
  bar.hidden = !openProjectTabs.length;
  strip.hidden = !openProjectTabs.length;
  const cancelMatches = $('cancelOpenProjectMatches');
  if(cancelMatches){cancelMatches.hidden=!openTabsMatchBusy;cancelMatches.disabled=openTabsMatchCancelled;}
  const matchAll = $('matchAllOpenProjects');
  if (matchAll) {
    matchAll.hidden = openProjectTabs.length < 2;
    matchAll.disabled = openTabsMatchBusy || openTabsExportBusy || projectTabSwitchBusy;
  }
  if ($('oneClickEdit')) $('oneClickEdit').disabled = openTabsMatchBusy || openTabsExportBusy || !!window.mediaOperationBusy;
  const exportAll = $('exportAllOpenProjects');
  if (exportAll) {
    exportAll.hidden = openProjectTabs.length < 2;
    exportAll.disabled = openTabsExportBusy || openTabsMatchBusy || projectTabSwitchBusy;
  }
  const searchMissing = $('searchMissingOpenAssets');
  if (searchMissing) {
    searchMissing.hidden = openProjectTabs.length < 1;
    searchMissing.disabled = openTabsSearchBusy || openTabsExportBusy || openTabsMatchBusy || projectTabSwitchBusy;
  }
  for (const project of openProjectTabs) {
    const active = state.editorActive && state.projectId === project.id;
    const wrapper = document.createElement('div');
    wrapper.className = `project-tab${active ? ' active' : ''}`;
    wrapper.setAttribute('role', 'presentation');
    const select = document.createElement('button');
    select.className = 'project-tab-select';
    select.type = 'button';
    select.setAttribute('role', 'tab');
    select.setAttribute('aria-selected', String(active));
    select.title = project.name;
    select.disabled = projectTabSwitchBusy || (openTabsMatchBusy && openTabsMatchPreparing);
    const name = document.createElement('span');
    name.className = 'project-tab-name';
    name.textContent = project.name || '未命名工程';
    select.append(name);
    const task = openProjectBackgroundMatchJobs.get(project.id);
    if (task) {
      const status = document.createElement('span');
      status.className = 'project-tab-task';
      const presentation=projectTaskPresentation(task);
      status.dataset.state=task.state;
      const label=document.createElement('span');label.className='project-tab-task-label';label.textContent=presentation.label;
      status.append(label);
      if(presentation.percent){const number=document.createElement('span');number.className='project-tab-task-percent';number.textContent=presentation.percent;status.append(number);}
      status.title=presentation.title;
      select.title+=` · ${presentation.title}`;
      select.append(status);
    }
    select.onclick = () => { void activateOpenProjectTab(project.id); };
    const close = document.createElement('button');
    close.className = 'project-tab-close';
    close.type = 'button';
    close.textContent = '×';
    close.title = '关闭标签（不会删除工程）';
    close.setAttribute('aria-label', `关闭工程标签：${project.name || '未命名工程'}`);
    close.disabled = projectTabSwitchBusy || openTabsExportBusy || ['queued','preparing','running'].includes(openProjectBackgroundMatchJobs.get(project.id)?.state);
    close.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      void closeOpenProjectTab(project.id);
    };
    wrapper.append(select, close);
    bar.append(wrapper);
  }
  updateProjectTabScrollControls();
  const reveal = bar.querySelector('.project-tab.active') || bar.lastElementChild;
  if (reveal) requestAnimationFrame(() => {
    if (!bar.clientWidth || !reveal.isConnected) return;
    const barRect = bar.getBoundingClientRect();
    const tabRect = reveal.getBoundingClientRect();
    if (tabRect.left < barRect.left) bar.scrollBy({ left: tabRect.left - barRect.left - 8, behavior: 'smooth' });
    else if (tabRect.right > barRect.right) bar.scrollBy({ left: tabRect.right - barRect.right + 8, behavior: 'smooth' });
    updateProjectTabScrollControls();
  });
}

function updateProjectTabScrollControls() {
  const bar = $('openProjectTabs');
  const previous = $('projectTabsPrev');
  const next = $('projectTabsNext');
  if (!bar || !previous || !next) return;
  const canScroll = bar.scrollWidth > bar.clientWidth + 1;
  previous.hidden = !canScroll || bar.scrollLeft <= 1;
  next.hidden = !canScroll || bar.scrollLeft + bar.clientWidth >= bar.scrollWidth - 1;
}

const openProjectTabScroller = $('openProjectTabs');
openProjectTabScroller?.addEventListener('scroll', updateProjectTabScrollControls, { passive: true });
window.addEventListener('resize', updateProjectTabScrollControls);
$('projectTabsPrev')?.addEventListener('click', () => {
  const bar = $('openProjectTabs');
  if (bar) bar.scrollBy({ left: -Math.max(200, Math.round(bar.clientWidth * 0.72)), behavior: 'smooth' });
});
$('projectTabsNext')?.addEventListener('click', () => {
  const bar = $('openProjectTabs');
  if (bar) bar.scrollBy({ left: Math.max(200, Math.round(bar.clientWidth * 0.72)), behavior: 'smooth' });
});
openProjectTabScroller?.addEventListener('wheel', event => {
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX) && openProjectTabScroller.scrollWidth > openProjectTabScroller.clientWidth) {
    openProjectTabScroller.scrollLeft += event.deltaY;
    event.preventDefault();
  }
}, { passive: false });

function syncOpenProjectTab(id, name) {
  if (!id) return;
  const existing = openProjectTabs.find(project => project.id === id);
  if (existing) existing.name = name || existing.name || '未命名工程';
  else openProjectTabs.push({ id, name: name || '未命名工程' });
  renderOpenProjectTabs();
}

async function activateOpenProjectTab(id, { allowBatch = false } = {}) {
  if ((openTabsMatchBusy && openTabsMatchPreparing) && !allowBatch) return;
  if (!id || id === state.projectId || projectTabSwitchBusy) return;
  if (!openProjectTabs.some(project => project.id === id)) return;
  if (state.exportPreparing) {
    toast('导出任务正在准备，后台任务启动后即可切换工程标签');
    return;
  }
  if (window.mediaOperationBusy) {
    toast('请先完成当前素材处理，再切换工程');
    return;
  }
  projectTabSwitchBusy = true;
  renderOpenProjectTabs();
  try {
    if (state.playing && typeof togglePlay === 'function') await togglePlay();
    await flushAutoSave();
    if (state.exportPreparing) {
      toast('导出任务正在准备，后台任务启动后即可切换工程标签');
      return;
    }
    const record = await nativeCall('loadProject', id);
    await enterProject(record);
  } catch (error) {
    toast(`切换工程失败：${error.message || error}`);
  } finally {
    projectTabSwitchBusy = false;
    renderOpenProjectTabs();
  }
}

async function closeOpenProjectTab(id) {
  if (projectTabSwitchBusy || openTabsExportBusy) return;
  const index = openProjectTabs.findIndex(project => project.id === id);
  if (index < 0) return;
  if (['queued','preparing','running'].includes(openProjectBackgroundMatchJobs.get(id)?.state)) {
    toast('该工程正在后台匹配，完成前不能关闭它');
    return;
  }
  const isActive = state.editorActive && state.projectId === id;
  if ((state.exportPreparing && state.exportPreparingProjectId === id) ||
      (state.exportJobId && state.exportProjectId === id) ||
      [...openProjectBackgroundExportJobs.values()].some(job => job.projectId === id)) {
    toast('该工程正在后台导出，导出完成前不能关闭它');
    return;
  }
  if (isActive) {
    if (window.mediaOperationBusy) {
      toast('请先完成当前素材处理，再关闭工程标签');
      return;
    }
    const next = openProjectTabs[index + 1] || openProjectTabs[index - 1];
    try {
      if (next) {
        await activateOpenProjectTab(next.id);
        if (state.projectId === id) return;
      } else {
        await backToHome();
      }
    } catch (error) {
      toast(`关闭工程标签失败：${error.message || error}`);
      return;
    }
  }
  openProjectTabs = openProjectTabs.filter(project => project.id !== id);
  renderOpenProjectTabs();
}

async function runOpenProjectBatchMatch({oneClickDraft=null} = {}) {
  if (openTabsMatchBusy || openTabsExportBusy || openProjectTabs.length < 2) return;
  if (state.exportPreparing || state.exportJobId || window.mediaOperationBusy || captionAnalysisActive) {
    toast('请先完成当前字幕或素材处理，再使用一键匹配');
    return;
  }
  openTabsMatchBusy = true;
  openTabsMatchCancelled = false;
  openTabsMatchPreparing = true;
  const projectIds = openProjectTabs.map(project => project.id);
  const workflow = oneClickDraft ? '剪辑' : '匹配';
  const taskWorkflow = oneClickDraft ? 'edit' : 'match';
  const button = oneClickDraft ? $('oneClickEdit') : $('matchAllOpenProjects');
  const originalButtonText = button?.textContent || '所有打开工程一键匹配';
  let skipped = 0;
  let failed = 0;
  let updated = 0;
  for (const project of openProjectTabs) openProjectBackgroundMatchJobs.set(project.id, { state: 'queued', workflow:taskWorkflow });
  renderOpenProjectTabs();
  try {
    if (button) button.textContent = `准备后台${workflow}…`;
    const metadataDeadline=Date.now()+20000;
    while(state.editorActive && state.video?.analysisPending && Date.now()<metadataDeadline)
      await new Promise(resolve=>setTimeout(resolve,150));
    if(state.editorActive && state.video?.analysisPending)
      throw Error('当前工程素材信息仍在读取，请稍后重试；未启动剪辑');
    await flushAutoSave();
    const records = await Promise.all(projectIds.map(async id => {
      try { return { id, record: await nativeCall('loadProject', id) }; }
      catch (error) { return { id, error }; }
    }));
    const currentProjectSnapshot = state.editorActive
      ? { id: state.projectId, name: state.projectName, data: projectData() }
      : null;
    const candidates = [];
    for (const { id, record, error } of records) {
      if (error || !record) {
        failed += 1;
        openProjectBackgroundMatchJobs.set(id,{state:'failed',reason:error?.message || '工程读取失败'});
        continue;
      }
      const sourceRecord = currentProjectSnapshot?.id === id ? currentProjectSnapshot : record;
      const data = cloneProjectMatchData(sourceRecord.data || sourceRecord);
      data.projectId = record.id || data.projectId || id;
      data.projectName = sourceRecord.name || record.name || data.projectName || openProjectTabs.find(project => project.id === id)?.name || '未命名工程';
      const script = String(data.script || data.autoCaptionScript || '').trim();
      if (!data.video?.path || !script) {
        skipped += 1;
        openProjectBackgroundMatchJobs.set(id,{state:'skipped',reason:!data.video?.path?'缺少主视频':'正确文案为空'});
        continue;
      }
      const locked = withIsolatedProjectMatchState(data, () =>
        (!!data.autoTranscript?.trackId && isTrackLocked(data.autoTranscript.trackId)) ||
        (!!oneClickDraft && ['video','audio','review',data.autoTranscript?.trackId||'caption'].some(isTrackLocked)),
      );
      if (locked) {
        skipped += 1;
        openProjectBackgroundMatchJobs.set(id,{state:'skipped',reason:'目标字幕轨道已锁定'});
        continue;
      }
      const sourceClips = withIsolatedProjectMatchState(data, () => manuscriptSourceClips());
      if (!sourceClips.length) {
        skipped += 1;
        openProjectBackgroundMatchJobs.set(id,{state:'skipped',reason:'没有可识别的时间线音频'});
        continue;
      }
      candidates.push({
        id,
        name: data.projectName,
        data,
        script,
        sourceClips,
        contextSignature: backgroundMatchContextSignature(data),
      });
    }
    if (!candidates.length) {
      toast(`没有工程可以匹配：${skipped} 个跳过，${failed} 个读取失败`);
      return;
    }
    // The native analysis service becomes unreliable when more than four
    // project jobs are launched together. Keep four workers and queue the rest.
    openTabsMatchPreparing = false;
    renderOpenProjectTabs();
    let finished = 0;
    let nextCandidate = 0;
    const results = new Array(candidates.length);
    const processCandidate = async (job) => {
      if(openTabsMatchCancelled)throw Error('批量处理已取消');
      openProjectBackgroundMatchJobs.set(job.id,{state:'preparing',workflow:taskWorkflow});
      renderOpenProjectTabs();
      job.jobId='match-'+job.id+'-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());
      const { jobId } = unwrap(await window.native.startScriptAnalysis({
          requestId:job.jobId,
          projectSettings:{projectId:job.id,creationLanguage:job.data.creationLanguage,manuscriptLanguage:job.data.manuscriptLanguage,projectSpeechSettings:job.data.projectSpeechSettings},
          preserveRetakes:!!oneClickDraft,
          reviewSpeech:!!oneClickDraft,
          inputPath: job.data.video.path,
          duration: job.data.sourceDuration,
          script: job.script,
          scriptLanguage: job.data.manuscriptLanguage || '',
          removals: [],
          sourceClips: job.sourceClips,
          alignmentOnly: false,
          forceRecognition: !!oneClickDraft,
          captionLines: oneClickDraft?.lines || job.data.captionLines || 1,
          naturalPunctuation: oneClickDraft ? false : typeof window.__captionWorkflowPreferences?.naturalCaptionPunctuation === 'boolean'
            ? window.__captionWorkflowPreferences.naturalCaptionPunctuation
            : job.data.naturalCaptionPunctuation !== false,
      }));
      if(!jobId)throw Error('匹配服务没有返回任务编号，请重试');
      job.jobId = jobId;
      openProjectBackgroundMatchJobs.set(job.id, { state: 'running', workflow:taskWorkflow, jobId });
      return job;
    };
    const monitorCandidate = async (job) => {
      try {
        const deadline=Date.now()+Math.max(600000,Number(job.data.sourceDuration||0)*4000);
        while (true) {
          if(openTabsMatchCancelled)throw Error('批量处理已取消');
          if(Date.now()>deadline)throw Error('匹配等待超时，已停止本次任务，可以重试');
          await new Promise(resolve => setTimeout(resolve, 600));
          const status = unwrap(await window.native.scriptAnalysisStatus(job.jobId));
          if(openTabsMatchCancelled)throw Error('批量处理已取消');
          const marker = openProjectBackgroundMatchJobs.get(job.id);
          if (marker) { marker.progress = Number(status.progress || 0); marker.state = status.state === 'queued' ? 'queued' : 'running'; }
          renderOpenProjectTabs();
          if (status.state === 'completed') {
            const result = oneClickDraft ? await applyBackgroundOneClickResult(job,status.result||{},oneClickDraft) : await applyBackgroundMatchResult(job,status.result||{});
            openProjectBackgroundMatchJobs.set(job.id,{state:result.state,workflow:taskWorkflow,reason:result.reason||(result.state==='stale'?'工程已变化，结果未应用':'')});
            return result;
          }
          if (status.state === 'failed') throw new Error(status.error || '匹配失败');
          if (status.state === 'cancelled') throw new Error('匹配任务已取消');
        }
      } catch (error) {
        if(job.jobId)await nativeCall('cancelScriptAnalysis',job.jobId).catch(()=>{});
        openProjectBackgroundMatchJobs.set(job.id,{state:'failed',workflow:taskWorkflow,reason:error.message||String(error)});
        return { state: 'failed', name: job.name, error: error.message || String(error) };
      } finally {
        finished += 1;
        if (button) button.textContent = `后台${workflow} ${finished}/${candidates.length}`;
        renderOpenProjectTabs();
      }
    };
    const workerCount = Math.min(4, candidates.length);
    await Promise.all(Array.from({length:workerCount}, async () => {
      while (nextCandidate < candidates.length) {
        const index = nextCandidate++;
        const candidate = candidates[index];
        try {
          const job = await processCandidate(candidate);
          results[index] = await monitorCandidate(job);
        } catch (error) {
          const reason = error?.message || String(error);
          openProjectBackgroundMatchJobs.set(candidate.id,{state:'failed',workflow:taskWorkflow,reason});
          results[index] = {state:'failed',name:candidate.name,error:reason};
          finished += 1;
          if (button) button.textContent = `后台${workflow} ${finished}/${candidates.length}`;
          renderOpenProjectTabs();
        }
      }
    }));
    updated = results.filter(result => result.state === 'completed').length;
    skipped += results.filter(result => result.state === 'stale').length;
    failed += results.filter(result => result.state === 'failed').length;
    const details = results.filter(result => result.state === 'failed').slice(0, 2)
      .map(result => `${result.name}：${result.error}`).join('；');
    toast(`后台并行${workflow}完成：${updated} 个已更新，${skipped} 个跳过，${failed} 个失败${details ? `（${details}）` : ''}`);
  } catch (error) {
    for(const id of projectIds)if(['queued','preparing','running'].includes(openProjectBackgroundMatchJobs.get(id)?.state))openProjectBackgroundMatchJobs.set(id,{state:'failed',reason:error.message||String(error)});
    toast(error.message || String(error));
  } finally {
    openTabsMatchPreparing = false;
    for (const id of projectIds) if (['queued','preparing','running'].includes(openProjectBackgroundMatchJobs.get(id)?.state)) openProjectBackgroundMatchJobs.set(id,{state:'failed',reason:'任务未能完成，请重试'});
    openTabsMatchBusy = false;
    if (button) button.textContent = originalButtonText;
    renderOpenProjectTabs();
  }
}
$('matchAllOpenProjects')?.addEventListener('click',()=>runOpenProjectBatchMatch());
$('cancelOpenProjectMatches')?.addEventListener('click',()=>{
  openTabsMatchCancelled=true;
  for(const task of openProjectBackgroundMatchJobs.values())if(task.jobId && ['queued','preparing','running'].includes(task.state))
    void nativeCall('cancelScriptAnalysis',task.jobId).catch(()=>{});
  renderOpenProjectTabs();
});

async function prepareSnapshotExport(record, controls) {
  const data=cloneProjectMatchData(record.data||record),id=record.id||data.projectId;
  if(!data.video?.path && !(data.videoLayers||[]).length)throw Error('工程没有视频素材');
  const candidates=[data.video,...(data.libraryAssets||[]),...(data.videoLayers||[]),...(data.audioAssets||[]),...(data.images||[]),data.denoisedAudio].filter(Boolean);
  const availability=await nativeCall('assetAvailability',[...new Set(candidates.flatMap(item=>[item.path,item.originalPath]).filter(Boolean))]);
  const available=new Set(availability.filter(item=>item.exists).map(item=>item.path));
  const resolvedPath=item=>[item?.path,item?.originalPath,...(data.libraryAssets||[]).filter(asset=>asset.id&&[item?.id,item?.libraryId,item?.sourceMediaId].includes(asset.id)).flatMap(asset=>[asset.path,asset.originalPath])].filter(Boolean).find(file=>available.has(file))||'';
  const exportSourcePath=resolvedPath(data.video)||(data.videoLayers||[]).map(resolvedPath).find(Boolean);
  if(!exportSourcePath)throw Error('源视频无法读取，请重新关联素材');
  const dimensions=withIsolatedProjectMatchState(data,()=>({width:state.width,height:state.height,fps:selectedExportFps(controls.fpsSelection),exportDuration:exportContentEnd(controls.format==='mp3'),noMainVideoSource:!mainClips().length,
    fxSignature:audioFxSignature(),denoiseSignature:denoiseSettingsSignature()}));
  if(!dimensions.noMainVideoSource&&!resolvedPath(data.video))throw Error('主视频源文件无法读取，请重新关联，不能使用其他轨道视频替代');
  if(dimensions.exportDuration<=.04)throw Error('没有可导出的可见素材');
  await ensureAudioFxHumAnalysis(true,data);
  const raster=controls.format==='mp3' ? {images:[]} :
    await rasterizeCaptionsForExport(null,data,undefined,false,dimensions.fps/(Number(controls.exportSpeed)||1));
  let mainAudioPath='',mainAudioFxPreRendered=false;
  if(available.has(data.denoisedAudio?.path)&&processedAudioCacheIsCurrent(data.denoisedAudio,data,{configSignature:dimensions.denoiseSignature,fxSignature:dimensions.fxSignature})){mainAudioPath=data.denoisedAudio.path;mainAudioFxPreRendered=!!data.denoisedAudio.includesAudioFx;}
  else if(data.denoiseEnabled&&Number(data.denoise?.strength)>.01&&data.video?.path){
    const media=await nativeCall('applyDenoiseTrack',{projectId:id,path:data.video.path,mode:'deepfilter',strength:data.denoise.strength,config:{...data.denoise}});mainAudioPath=media.path;
  }
  const picked=await nativeCall('autoExportPath',`${String(data.video?.name||record.name||'视频').replace(/\.[^.]+$/,'')}-Edited.${controls.format}`,exportSourcePath);
  const output=typeof picked==='string'?picked:picked?.path;if(!output)throw Error('无法生成导出路径');
  try{
    const bitrate=controls.bitrate==='recommended'?recommendedExportBitrate(dimensions.width,dimensions.height,dimensions.fps):controls.bitrate;
    return withIsolatedProjectMatchState(data,()=>buildProjectExportConfig({...dimensions,bitrate,output,format:controls.format,exportSpeed:controls.exportSpeed,
      exportSourcePath,mainAudioPath,mainAudioFxPreRendered,captionRasters:raster.images||[],captionRasterDirectory:raster.directory||'',resolvedPath,controls}));
  }catch(error){await nativeCall('releaseAutoExportPath',output).catch(()=>{});throw error;}
}
async function exportAllOpenProjectSnapshots() {
  if(openTabsExportBusy||openTabsMatchBusy||openProjectTabs.length<2)return;
  if(state.exportPreparing||state.exportJobId||window.mediaOperationBusy||captionAnalysisActive)return toast('请先完成当前处理任务');
  openTabsExportBusy=true;
  window.onCaptionRasterProgress=(projectId,completed,total)=>{
    const marker=openProjectBackgroundMatchJobs.get(projectId);
    if(!marker||marker.workflow!=='export')return;
    const percent=total>0?Math.round(completed/total*100):100;
    marker.progress=0.03+0.27*percent/100;
    marker.reason=`正在准备字幕动画 ${percent}%（${completed}/${total} 帧）`;
    renderOpenProjectTabs();
  };
  const ids=openProjectTabs.map(project=>project.id);
  try{
  // The tab polling UI may lag behind a just-finished native job. Recheck the
  // backend before deciding a project must be skipped as 'already exporting'.
  await Promise.all([...openProjectBackgroundExportJobs.values()]
    .filter(job=>!['completed','failed','cancelled'].includes(job.state))
    .map(async job=>{try{const status=await nativeCall('exportStatus',job.jobId);
      if(['queued','preparing','exporting','completed','failed','cancelled'].includes(status?.state))
        Object.assign(job,{state:status.state,progress:status.progress});
    }catch(error){
      if(error.code==='EXPORT_JOB_NOT_FOUND')Object.assign(job,{state:'failed',error:error.message});
      else job.message='正在重新连接导出服务，请稍后查看进度';
    }}));
  const existingExports=new Map([...openProjectBackgroundExportJobs.values()].filter(job=>!['completed','failed','cancelled'].includes(job.state)).map(job=>[job.projectId,job]));
  for(const id of ids){const existing=existingExports.get(id);openProjectBackgroundMatchJobs.set(id,existing?{state:'running',workflow:'export',jobId:existing.jobId,progress:existing.progress,reason:'该工程已有导出任务正在运行'}:{state:'queued',workflow:'export'});}
  renderOpenProjectTabs();
    await flushAutoSave();await restoreAllExportPreferences();restoreExportDevice();
    const controls={format:$('exportFormat').value,exportCodec:$('exportCodec').value,exportColorSpace:$('exportColorSpace').value,
      exportQuality:$('exportQuality').value,exportRf:$('exportRf').value,encoderDevice:selectedExportDevice(),fpsSelection:$('exportFps').value,bitrate:$('exportBitrate').value,exportSpeed:selectedExportSpeed()};
    const current=state.editorActive?{id:state.projectId,name:state.projectName,data:projectData()}:null;
    const pendingIds=ids.filter(id=>!existingExports.has(id));
    const results=[];
    const monitorPromises=[];
    for(let offset=0;offset<pendingIds.length;offset+=4){
      const batch=pendingIds.slice(offset,offset+4);
      const batchResults=await Promise.all(batch.map(async id=>{
        let config=null,started=false;
        try{
          const record=current?.id===id?current:await nativeCall('loadProject',id);
          openProjectBackgroundMatchJobs.set(id,{state:'preparing',workflow:'export',progress:0.02,reason:'正在读取工程并准备字幕动画'});renderOpenProjectTabs();
          config=await prepareSnapshotExport(record,{...controls,encoderDevice:'gpu'});
          config.encoderDevice='gpu';
          config.batchExportConcurrency=4;
          config.requestId='export-'+id+'-'+(globalThis.crypto?.randomUUID?.()||Date.now()+'-'+Math.random());
          const {jobId}=await nativeCall('startExport',config);
          if(!jobId)throw Error('导出服务没有返回任务编号');
          started=true;
          openProjectBackgroundMatchJobs.set(id,{state:'running',workflow:'export',jobId});
          const monitor=monitorOpenProjectBackgroundExport({jobId,projectId:id,projectName:record.name,outputPath:config.outputPath,state:'queued',progress:0})
            .then(status=>({ok:status?.state==='completed',name:record.name,error:status?.error||''}));
          monitorPromises.push(monitor);
          return {ok:true,submitted:true,name:record.name};
        }catch(error){
          if(config?.requestId&&!started)await nativeCall('cancelExport',config.requestId).catch(()=>{});
          if(config?.outputPath&&!started)await nativeCall('releaseAutoExportPath',config.outputPath).catch(()=>{});
          openProjectBackgroundMatchJobs.set(id,{state:'failed',reason:error.message||String(error),workflow:'export'});
          return {ok:false,error:error.message||String(error)};
        }finally{renderOpenProjectTabs();}
      }));
      results.push(...batchResults);
    }
    results.push(...await Promise.all(monitorPromises));
    const complete=results.filter(result=>result.ok).length;
    const failed=results.filter(result=>!result.ok).length;
    const alreadyRunning=existingExports.size;
    toast(`Apple 硬件加速批量导出完成：${complete} 个完成，${failed} 个失败，${alreadyRunning} 个原有任务继续运行；每批最多 4 个`);
  }catch(error){for(const id of ids)if(openProjectBackgroundMatchJobs.get(id)?.state==='queued')openProjectBackgroundMatchJobs.set(id,{state:'failed',reason:error.message||String(error)});toast(error.message||String(error));}
  finally{delete window.onCaptionRasterProgress;openTabsExportBusy=false;renderOpenProjectTabs();renderOpenProjectBackgroundExports();}
}
$('exportAllOpenProjects')?.addEventListener('click',exportAllOpenProjectSnapshots);

function projectRelinkCandidates(data) {
  const rows = [
    ...(data.video ? [{item:data.video,kind:'video'}] : []),
    ...(data.libraryAssets || []).map(item=>({item,kind:item.kind||'video'})),
    ...(data.videoLayers || []).map(item=>({item,kind:'video'})),
    ...(data.audioAssets || []).map(item=>({item,kind:'audio'})),
    ...(data.images || []).map(item=>({item,kind:'image'})),
  ];
  const unique = new Map();
  for (const {item,kind} of rows) {
    const filePath=String(item?.path||'');
    if(!filePath)continue;
    const key=filePath.replaceAll('/','\\').replace(/\\+$/,'').toLowerCase();
    const prior=unique.get(key);
    if(prior){prior.originalPath ||= item.originalPath;prior.sourceIdentity ||= item.sourceIdentity;continue;}
    unique.set(key,{path:filePath,originalPath:item.originalPath||'',kind,sourceIdentity:item.sourceIdentity||null});
  }
  return [...unique.values()];
}

function applyRelinkToProjectSnapshot(data, oldPath, replacement) {
  if(!data||!oldPath||!replacement?.path)return false;
  const pathKey=value=>String(value||'').replaceAll('/','\\').replace(/\\+$/,'').toLowerCase();
  const oldKey=pathKey(oldPath);
  const oldAsset=[data.video,...(data.libraryAssets||[])].find(item=>item?.path&&pathKey(item.path)===oldKey);
  const oldAssetId=oldAsset?.id||'';
  const replacingMain=!!data.video&&(pathKey(data.video.path)===oldKey||(oldAssetId&&data.video.libraryId===oldAssetId));
  const timelineKeys=['start','end','sourceStart','sourceEnd','sourceDuration','x','y','scale','rotation','opacity','volume','spliceRegionId','spliceCanvasOverlay','splicePlaybackMode','spliceFreezeFrame','spliceFreezeUntil','color','fxRack','libraryId','sourceMediaId','linkGroupId'];
  const merge=item=>{
    if(!item||!(pathKey(item.path)===oldKey||(oldAssetId&&[item.libraryId,item.sourceMediaId,item.id].includes(oldAssetId))))return false;
    const identity={id:item.id,trackId:item.trackId,kind:item.kind||replacement.kind};
    const timeline=Object.fromEntries(timelineKeys.filter(key=>key in item).map(key=>[key,item[key]]));
    Object.assign(item,replacement,identity,timeline,{missing:false,preserveTimelineOnAnalysis:true});
    if('sourceDuration' in item&&Number(replacement.duration)>0)item.sourceDuration=Number(replacement.duration);
    return true;
  };
  let changed=false;
  if(data.video?.path===oldPath)changed=merge(data.video)||changed;
  for(const key of ['libraryAssets','videoLayers','audioAssets','images'])
    for(const item of data[key]||[])changed=merge(item)||changed;
  if(replacingMain){
    data.waveform=replacement.waveform||[];
    data.denoisedAudio=null;
    data.projectCoverPath='';
    if(Number(replacement.duration)>0)data.sourceDuration=Number(replacement.duration);
  }
  if(data.hiddenLibraryPaths)data.hiddenLibraryPaths=data.hiddenLibraryPaths.filter(item=>pathKey(item)!==oldKey);
  return changed;
}

async function searchMissingAssetsAcrossOpenProjects() {
  if(openTabsSearchBusy||openTabsExportBusy||openTabsMatchBusy||projectTabSwitchBusy)return;
  if(window.mediaOperationBusy||captionAnalysisActive)return toast('请先完成当前处理任务');
  if(!openProjectTabs.length)return toast('请先打开需要搜索素材的工程');
  openTabsSearchBusy=true;renderOpenProjectTabs();
  try{
    await flushAutoSave();
    const records=await Promise.all(openProjectTabs.map(async project=>({id:project.id,record:await nativeCall('loadProject',project.id)})));
    const candidates=records.map(({id,record})=>({
      projectId:id,
      projectName:record.name||record.data?.projectName||openProjectTabs.find(project=>project.id===id)?.name||'未命名工程',
      data:cloneProjectMatchData(record.data||record),
      revision:Number(record.revision||0),
    }));
    const allPaths=[...new Set(candidates.flatMap(project=>projectRelinkCandidates(project.data).flatMap(asset=>[asset.path,asset.originalPath]).filter(Boolean)))];
    const availability=await nativeCall('assetAvailability',allPaths);
    const available=new Set(availability.filter(item=>item.exists).map(item=>item.path));
    const projects=candidates.map(project=>({
      projectId:project.projectId,
      projectName:project.projectName,
      record:project,
      assets:projectRelinkCandidates(project.data).filter(asset=>![asset.path,asset.originalPath].filter(Boolean).some(file=>available.has(file))),
    })).filter(project=>project.assets.length);
    if(!projects.length)return toast('所有已打开工程的素材都已找到');
    const result=await nativeCall('relinkOpenProjectsInFolder',{projects:projects.map(({projectId,projectName,assets})=>({projectId,projectName,assets}))});
    if(!result)return;
    const byProject=new Map();
    for(const row of result.results||[]){if(!byProject.has(row.projectId))byProject.set(row.projectId,[]);byProject.get(row.projectId).push(row);}
    let matched=0,unresolved=0,failed=0;
    for(const project of projects){
      const rows=byProject.get(project.projectId)||[];
      const replacements=rows.filter(row=>row.replacement);
      unresolved+=rows.length-replacements.length;
      if(!replacements.length)continue;
      const isActive=state.editorActive&&state.projectId===project.projectId;
      if(isActive&&typeof replaceAssetReferences==='function'){
        for(const row of replacements)replaceAssetReferences(row.oldPath,row.replacement);
        await flushAutoSave();
        matched+=replacements.length;
        continue;
      }
      let changed=false;
      for(const row of replacements)changed=applyRelinkToProjectSnapshot(project.record.data,row.oldPath,row.replacement)||changed;
      if(!changed)continue;
      try{
        await nativeCall('saveProjectSnapshot',{projectId:project.projectId,projectName:project.projectName,data:project.record.data,expectedRevision:project.record.revision});
        matched+=replacements.length;
      }catch(error){failed+=replacements.length;unresolved+=replacements.length;console.warn('批量素材关联保存失败',project.projectName,error);}
    }
    renderOpenProjectTabs();
    toast(`一键搜索完成：关联 ${matched} 个，未匹配 ${unresolved} 个${failed?`，保存失败 ${failed} 个`:''}`);
    if(unresolved){
      const details=(result.results||[]).filter(row=>!row.replacement).slice(0,12).map(row=>`${row.projectName||'工程'} · ${row.name}：${row.status==='ambiguous'?'有多个候选，请选更具体的文件夹':row.error||'未找到'}`);
      if(details.length)alert(`未关联 ${unresolved} 个素材。\n\n${details.join('\n')}`);
    }
  }catch(error){toast(`一键搜索失败：${error.message||error}`);}
  finally{openTabsSearchBusy=false;renderOpenProjectTabs();}
}
$('searchMissingOpenAssets')?.addEventListener('click',()=>void searchMissingAssetsAcrossOpenProjects());

function removeOpenProjectTab(id) {
  if (state.editorActive && state.projectId === id) return;
  openProjectTabs = openProjectTabs.filter(project => project.id !== id);
  renderOpenProjectTabs();
}

window.syncOpenProjectTab = syncOpenProjectTab;
window.removeOpenProjectTab = removeOpenProjectTab;
