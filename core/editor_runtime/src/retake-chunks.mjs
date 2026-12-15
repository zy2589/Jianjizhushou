export function retakeWindows(duration, seconds=6, overlap=1) {
  const result=[];
  for(let start=0;start<duration;start+=seconds)result.push({coreStart:start,coreEnd:Math.min(duration,start+seconds),start:Math.max(0,start-overlap),end:Math.min(duration,start+seconds+overlap)});
  return result;
}
export function placeRetakeChunk(segments,window,index) {
  return segments.flatMap(segment=>{
    const start=window.start+Number(segment.start),end=window.start+Number(segment.end),mid=(start+end)/2;
    return mid>=window.coreStart&&mid<window.coreEnd ? [{...segment,start:Math.max(window.coreStart,start),end:Math.min(window.coreEnd,end),chunkIndex:index}] : [];
  }).filter(segment=>segment.end>segment.start);
}
