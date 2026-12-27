import path from 'node:path';
// A materialized, ordinary source track is still one sequence, not a PIP stack.
// Keep this an export-only plan: never rewrite the user's editable project.
export function singleSourceTrackPlan(config, isPlainVisual) {
 if (config.disableSingleSourcePlan || (config.mainVideoClips || []).length || !config.inputPath || (config.compoundClips || []).length || config.mainAudioPath) return config;
 const clips=[...(config.videoLayers || [])].sort((a,b)=>a.start-b.start);
 if (!clips.length || clips.some(c=>!c.path || path.resolve(c.path)!==path.resolve(config.inputPath) || !isPlainVisual(c) || c.compoundId || config.trackVisibility?.[c.trackId]===false)) return config;
 const track=clips[0].trackId || 'video';
 if (clips.some((c,i)=>(c.trackId||'video')!==track || (i && c.start<clips[i-1].end-1e-7))) return config;
 // Global beauty applies to the main stream; promotion would otherwise add an
 // effect that wasn't previously applied to these source-layer clips.
 if (Object.values(config.beauty || {}).some(value=>Number(value)>0) || (config.blemishMarks || []).length) return config;
 const audio=[...(config.audioAssets || [])].sort((a,b)=>a.start-b.start);
 if ((config.mainAudioClips || []).length || audio.some((c,i)=>!c.path || path.resolve(c.path)!==path.resolve(config.inputPath) || c.spliceMuteUntil>c.start || c.fxRack?.some?.(x=>x.enabled!==false) || (i && c.start<audio[i-1].end-1e-7))) return config;
 if (new Set(audio.map(c=>c.trackId||'audio')).size>1) return config;
 const promoteAudio = !(config.audioMutes || []).length && audio.every(c => !c.fxRack?.length && !c.fadeIn && !c.fadeOut && !c.pan && !c.muted && Number(c.volume ?? 1) === 1);
 const video=clips.map(c=>({...c,settings:{...c},playbackRate:(c.sourceEnd-c.sourceStart)/(c.end-c.start)}));
 return {...config,noMainVideoSource:false,includeVideo:true,mainVideoClips:video,mainAudioClips:promoteAudio ? audio.map(c=>({...c,muted:config.trackVisibility?.[c.trackId]===false})) : [],videoLayers:[],audioAssets:promoteAudio ? [] : audio,singleSourcePlanned:true,singleSourceAudioPlanned:promoteAudio};
}

// A fully opaque source track covers the main picture for the entire export.
// Keep the main audio and external mixes, since those can still be audible.
export function fullCoverSourceTrackPlan(config, info, isPlainVisual) {
  if (config.disableSingleSourcePlan || config.fullCoverSourceCuts || !config.inputPath ||
      config.mainAudioPath || config.includeVideo === false || (config.compoundClips || []).length ||
      config.lut?.path || (config.blemishMarks || []).length ||
      Object.values(config.beauty || {}).some(value => Number(value) > 0)) return config;
  const fps = Number(config.fps || 30);
  const width = Number(config.width), height = Number(config.height);
  if (!width || !height || Number(info.rotation || 0) !== 0 ||
      info.width !== info.displayWidth || info.height !== info.displayHeight ||
      info.width * height !== info.height * width || Math.abs(Number(info.frameRate) - fps) > 1e-6 ||
      Math.abs(Number(info.averageFrameRate) - fps) > 1e-6 || !Number.isFinite(info.averageFrameRate) ||
      Math.abs(Number(info.videoStartTime)) > 1e-6 || !Number.isFinite(info.videoStartTime)) return config;
  const cuts = [...(config.videoLayers || [])].sort((a, b) => a.start - b.start);
  if (cuts.length < 2 || !isPlainVisual(config.videoTransform || {}) ||
      Number(config.audio?.speed || 1) !== 1) return config;
  const track = cuts[0].trackId || "video-overlay";
  const source = path.resolve(config.inputPath);
  const sameSource = item => !!item.path && path.resolve(item.path) === source;
  const onFrame = time => Number.isFinite(time) && Math.abs(time * fps - Math.round(time * fps)) < 1e-5;
  const plainCuts = cuts.every((clip, index) =>
    sameSource(clip) && isPlainVisual(clip) && !clip.compoundId &&
    (clip.trackId || "video-overlay") === track && config.trackVisibility?.[track] !== false &&
    [clip.start, clip.end, clip.sourceStart, clip.sourceEnd].every(onFrame) &&
    clip.end > clip.start && clip.sourceStart >= 0 &&
    Math.abs((clip.end - clip.start) - (clip.sourceEnd - clip.sourceStart)) < 1e-6 &&
    (index === 0 ? clip.start === 0 :
      Math.abs(clip.start - cuts[index - 1].end) < 1e-6 && clip.sourceStart >= cuts[index - 1].sourceEnd - 1e-6));
  if (!plainCuts || Math.abs(cuts.at(-1).end - Number(config.outputDuration)) > 1e-6 ||
      !(cuts.at(-1).sourceEnd <= Number(info.videoDuration) + 1e-6) ||
      (config.mainVideoClips || []).some(clip => (clip.trackId || "video") !== track)) return config;
  return {
    ...config,
    videoLayers: [],
    fullCoverSourceCuts: cuts,
    sharedExternalAudio: !!info.audioCodec && (config.audioAssets || []).every(sameSource),
  };
}
