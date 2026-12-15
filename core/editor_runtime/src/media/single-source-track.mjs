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
