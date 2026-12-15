// Source-edge monitoring is independent of the program player's clock.
// Only one seek per monitor is in flight; newer pointer requests replace pending ones.
let liveTrimPanel = null;
function liveTrimMonitor() {
  if (liveTrimPanel) return liveTrimPanel;
  const panel = document.createElement('aside');
  panel.id = 'liveTrimPreview';
  panel.setAttribute('aria-label', '源素材修剪预览');
  panel.innerHTML = '<div class="small">源素材修剪预览 · 不含字幕和效果</div><div class="live-trim-images"><section><span>入点</span><video muted playsinline></video><output></output></section><section><span>出点最后一帧</span><video muted playsinline></video><output></output></section></div>';
  document.body.append(panel);
  liveTrimPanel = panel;
  for (const video of panel.querySelectorAll('video')) {
    video.muted = true;
    video.onloadedmetadata = () => seekLiveTrimMonitor(video);
    video.onloadeddata = () => seekLiveTrimMonitor(video);
    video.onseeked = () => {
      if (!panel.classList.contains('on')) return;
      if (Math.abs(video.currentTime - Number(video.dataset.target)) < .001) video.style.visibility = 'visible';
      seekLiveTrimMonitor(video);
    };
    video.onerror = () => { video.style.visibility = 'hidden'; };
  }
  return panel;
}
function seekLiveTrimMonitor(video) {
  if (!liveTrimPanel?.classList.contains('on') || video.readyState < 1 || video.seeking) return;
  const target = Number(video.dataset.target);
  if (!Number.isFinite(target)) return;
  if (Math.abs(video.currentTime - target) < .001) {
    if (video.readyState >= 2) video.style.visibility = 'visible';
    return;
  }
  // Retain the last decoded frame while the new seek is in flight. Hiding
  // every 16ms made continuous trimming look blank until pointer release.
  video.currentTime = target;
}
function showLiveTrimPreview(clip) {
  if (!clip || clip.kind === 'audio' || clip.mediaType === 'audio') return;
  const url = clip.proxyUrl || clip.url || (clip.path === state.video?.path || !clip.path ? state.video?.proxyUrl || state.video?.url : '');
  if (!url) return;
  const panel = liveTrimMonitor();
  if (!panel.classList.contains('on') && state.playing) togglePlay();
  panel.classList.add('on');
  const fps = Math.max(1, Number(clip.frameRate || state.video?.frameRate || timelineFrameRate()));
  const rate = editRate(clip, Number(state.audio.speed || 1));
  const start = Math.max(0, Number(clip.sourceStart || 0));
  const end = Math.max(start, Number(clip.sourceEnd ?? start + (clip.end - clip.start) * rate));
  const times = [start, Math.max(start, end - 1 / fps)];
  [...panel.querySelectorAll('video')].forEach((video, index) => {
    const sourceFrame = Math.floor(times[index] * fps + 1e-7);
    let target = (sourceFrame + .25) / fps;
    const duration = video.dataset.sourceUrl === url ? video.duration : Number(clip.sourceDuration || 0);
    if (duration > 0) target = Math.min(target, Math.max(0, duration - .25 / fps));
    video.dataset.target = String(target);
    panel.querySelectorAll('output')[index].textContent = `${times[index].toFixed(3)} 秒`;
    if (video.dataset.sourceUrl !== url) {
      video.style.visibility = 'hidden';
      video.dataset.sourceUrl = url; video.src = url; video.load();
    }
    seekLiveTrimMonitor(video);
  });
}
function updateLiveTrimDrag() {
  const drag = timelineDrag;
  if (!drag) return;
  if (drag.slip) {
    const item = drag.moving?.find(item => item.type === 'videolayer');
    if (item) showLiveTrimPreview(item.obj);
  } else if (drag.trim && drag.trimType === 'videolayer' && drag.trimObject) {
    showLiveTrimPreview(drag.trimObject);
  }
}
function hideLiveTrimPreview() {
  if (!liveTrimPanel?.classList.contains('on')) return;
  liveTrimPanel.classList.remove('on');
  for (const video of liveTrimPanel.querySelectorAll('video')) {
    video.pause(); video.removeAttribute('src');
    delete video.dataset.sourceUrl; delete video.dataset.target; video.load();
  }
}
document.addEventListener('pointerup', hideLiveTrimPreview);
document.addEventListener('pointercancel', hideLiveTrimPreview);
window.addEventListener('blur', hideLiveTrimPreview);
window.addEventListener('keydown', event => { if (event.key === 'Escape') hideLiveTrimPreview(); });
