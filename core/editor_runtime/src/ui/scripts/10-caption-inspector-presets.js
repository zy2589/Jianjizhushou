function renderIssues() {
  const box=$('issueList');if(!box)return;
  const pending=Array.from(new Map((state.reviewCaptions||[]).filter(r=>['mismatch','repeat','missing'].includes(r.type)).map(r=>[r.id,r])).values()).sort((a,b)=>a.start-b.start);
  const count=$('reviewPendingCount');if(count)count.textContent=pending.length+' 处待确认';
  const all=typeof captionReviewShowAll!=='undefined' && captionReviewShowAll;
  $('reviewPendingOnly')?.classList.toggle('active',!all);$('reviewAll')?.classList.toggle('active',all);
  box.replaceChildren();
  for(const review of pending){
    const row=document.createElement('div');row.className='caption-review-entry';
    const button=document.createElement('button');button.className='btn caption-review-row '+review.type;button.textContent=formatTime(review.start,false)+' · '+reviewClipTitle(review);button.onclick=()=>{seekTimeline(review.start);showReviewDetails(review.id);};
    const audition=document.createElement('button');audition.className='btn caption-review-audition';audition.textContent='试听';audition.title='试听这处问题对应的原始音频';audition.onclick=()=>auditionReviewSegment(review.id);
    row.append(button,audition);box.append(row);
  }
  if(all){for(const caption of state.captions||[]){const changed=(caption.words||[]).filter(w=>w.autoMildCorrected || w.issueType==='addition');if(!changed.length)continue;const button=document.createElement('button');button.className='btn caption-review-row caption-mild-note';button.textContent=formatTime(caption.start,false)+' · 已自动处理：'+changed.map(w=>w.display).join(' ');button.onclick=()=>{seekTimeline(caption.start);showCaptionDetails(caption);};box.append(button);}}
  if(!box.children.length){const text=document.createElement('p');text.className='small';text.textContent='没有待确认的问题。';box.append(text);}
}
      let captionInspectorKey = "";
      function editableCaptionTokens(text) {
        const raw = String(text || "").normalize("NFC").match(/\d+:\d+(?:[–—-]\d+)?|[\$¥€£]\d+(?:\.\d+)?|\d+(?:\.\d+)?%|\d+(?:\.\d+)?(?:kg|km|m|cm|mm|px|ms|s)|[A-Za-z]\.(?:[A-Za-z]\.)+|\d+[.,]\d+|[\p{L}\p{N}]+(?:[’'\-][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}]/gu) || [];
        const words = [];
        let prefix = "";
        let inDoubleQuote = false;
        let inSingleQuote = false;
        const CLOSING_OR_PAUSE_PUNCT = /^["”’」』》〉）】〕〗)\]}。，、；：！？…—～.,!?:;-]$/u;
        for (const token of raw) {
          if (/^[\p{L}\p{N}\$¥€£]/u.test(token)) {
            words.push(`${prefix}${token}`);
            prefix = "";
          } else if (token === '"') {
            if (inDoubleQuote) {
              if (words.length) words[words.length - 1] += token;
              else prefix += token;
              inDoubleQuote = false;
            } else {
              prefix += token;
              inDoubleQuote = true;
            }
          } else if (token === "'") {
            if (inSingleQuote) {
              if (words.length) words[words.length - 1] += token;
              else prefix += token;
              inSingleQuote = false;
            } else {
              prefix += token;
              inSingleQuote = true;
            }
          } else if (/^[“‘「『《〈（【〔〖(\[{]$/u.test(token)) {
            prefix += token;
            if (token === "“") inDoubleQuote = true;
            if (token === "‘") inSingleQuote = true;
          } else if (CLOSING_OR_PAUSE_PUNCT.test(token)) {
            if (token === "”") inDoubleQuote = false;
            if (token === "’") inSingleQuote = false;
            if (words.length) words[words.length - 1] += token;
            else prefix += token;
          } else if (words.length) {
            words[words.length - 1] += token;
          } else {
            prefix += token;
          }
        }
        if (prefix && words.length) {
          words[words.length - 1] += prefix;
        }
        return words;
      }
      function anytimeCaptionRange(words,index,expected){
        if(String(expected||'').replace(/[^\p{L}]/gu,'').toLowerCase()!=='anytime')return null;
        const key=word=>String(word?.display||'').replace(/[^\p{L}]/gu,'').toLowerCase();
        for(const start of [index-1,index]){
          const first=words[start],last=words[start+1];
          if(!first||!last||key(first)!=='any'||key(last)!=='time')continue;
          if(/[.!?,;:]$/u.test(String(first.display||'')))continue;
          if([first,last].some(w=>w.userKept||w.matchType==='edited'))continue;
          if(first.issueId&&last.issueId&&first.issueId!==last.issueId)continue;
          const gap=Number(last.start)-Number(first.end);
          if(!Number.isFinite(gap)||gap<-.005||gap>.3)continue;
          return {start,end:start+2,first,last};
        }
        return null;
      }
      function timedCaptionWords(text, caption) {
        const tokens = editableCaptionTokens(text),
          start = Number(caption.start || 0),
          end = Math.max(start + .04, Number(caption.end || start + .04));
        return tokens.map((display, index) => ({
          display,
          start: start + (end - start) * index / Math.max(1, tokens.length),
          end: start + (end - start) * (index + 1) / Math.max(1, tokens.length),
          matchType: "match",
        }));
      }
      function auxiliaryCaptionState(caption) {
        const text = String(caption?.auxText || "").trim();
        if (!text) return { key: "missing", label: "待翻译" };
        const stale =
          String(caption.auxSourceText || "") !== String(caption.text || "") ||
          String(caption.auxLanguage || "zh-Hans") !== String(state.auxSubtitles.language || "zh-Hans");
        if (caption.auxLocked && stale) return { key: "locked", label: "人工已锁定 · 英文有变化" };
        if (caption.auxLocked) return { key: "locked", label: "人工已锁定" };
        if (stale) return { key: "stale", label: "英文有变化 · 待更新" };
        return { key: "current", label: "已同步" };
      }
      function syncAuxSubtitleControls() {
        state.auxSubtitles = { ...defaultAuxSubtitleSettings(), ...(state.auxSubtitles || {}) };
        if ($("auxSubtitleLanguage")) $("auxSubtitleLanguage").value = state.auxSubtitles.language;
        if ($("auxSubtitleEditorVisible")) $("auxSubtitleEditorVisible").checked = state.auxSubtitles.editorVisible !== false;
        const counts = { missing: 0, stale: 0, locked: 0, current: 0 };
        for (const caption of state.captions || []) counts[auxiliaryCaptionState(caption).key] += 1;
        if ($("auxSubtitleStatus")) {
          $("auxSubtitleStatus").textContent = state.captions.length
            ? `已同步 ${counts.current} · 待生成/更新 ${counts.missing + counts.stale} · 人工锁定 ${counts.locked}`
            : "匹配英文文案后可生成；人工修改的中文会锁定保留。";
        }
      }
      async function generateAuxiliarySubtitles(ids = null) {
        if (!state.captions.length) return toast("请先匹配英文文案");
        const requested = ids ? new Set(ids.map(String)) : null;
        const targets = state.captions.filter((caption) => {
          if (requested) return requested.has(String(caption.id));
          const status = auxiliaryCaptionState(caption).key;
          return !caption.auxLocked && (status === "missing" || status === "stale");
        });
        if (!targets.length) return toast(requested ? "没有可重译的字幕" : "中文辅助字幕已经是最新；人工锁定内容不会被覆盖");
        const button = $("generateAuxSubtitles");
        if (button) {
          button.disabled = true;
          button.textContent = `正在翻译 ${targets.length} 句…`;
        }
        try {
          const result = await nativeCall("translateAuxiliaryCaptions", {
            targetLanguage: state.auxSubtitles.language,
            captions: targets.map((caption) => ({ id: caption.id, text: caption.text })),
          });
          snapshot();
          const translated = new Map((result.translations || []).map((item) => [String(item.id), item.text]));
          let applied = 0;
          for (const caption of targets) {
            const text = String(translated.get(String(caption.id)) || "").trim();
            if (!text) continue;
            caption.auxText = text;
            caption.auxSourceText = caption.text;
            caption.auxLanguage = state.auxSubtitles.language;
            caption.auxLocked = false;
            applied += 1;
          }
          captionInspectorKey = "";
          renderCaptionInspector(true);
          syncAuxSubtitleControls();
          renderPreviewObjects(true);
          queueAutosave();
          toast(applied === targets.length ? `已生成 ${applied} 句中文辅助字幕` : `已生成 ${applied}/${targets.length} 句，未返回的句子可再次更新`);
        } catch (error) {
          toast(error.message);
          if (/纠正设置/.test(error.message)) openReviewSettings();
        } finally {
          if (button) {
            button.disabled = false;
            button.textContent = "生成／更新中文辅助字幕";
          }
        }
      }
      function captionCorrectionKey(text) {
        return (typeof captionContractionKey === 'function' ? captionContractionKey(text) : String(text || '')).normalize('NFKC').toLowerCase()
          .replace(/[\p{P}\p{S}]/gu, (symbol, index, value) => {
            const before = /\d/.test(value[index - 1] || ''), after = /\d/.test(value[index + symbol.length] || '');
            return before && after || /[+\-−$¥€£]/u.test(symbol) && after || symbol === '%' && before ? symbol : '';
          })
          .replace(/\s+/gu, ' ').trim();
      }
      function captionCorrectionDiffers(before, after) {
        if (typeof captionReviewDiffers === 'function' && !captionReviewDiffers(before, after)) return false;
        return !!captionCorrectionKey(before) && !!captionCorrectionKey(after) && captionCorrectionKey(before) !== captionCorrectionKey(after);
      }
      function renderCaptionReferenceChanges(caption) {
        caption.textAuditBaseline ??= caption.text || '';
        const differs = (spoken,expected)=>captionLanguageReviewDiffers(spoken,expected,state.manuscriptLanguage||'en');
        const changes = (caption.textChanges || []).filter(change => change.kind !== 'manual' && differs(change.before, change.after)).map(change =>
          `<div class="caption-mismatch-suggestion small status"><span>${escapeHtml(change.before)}（识别文案） → ${escapeHtml(change.after)}（正确文案）</span></div>`).join('');
        return changes + (caption.words || []).map((word,index) => {
          if(word.autoMildCorrected)return `<div class="caption-mild-note small">已自动处理：${escapeHtml(word.display)}</div>`;
          if (word.meaningReview?.meaningImpact === 'same' || word.autoNumericCorrected) return '';
          if ((word.ccReferenceReview || word.expectedDisplay || word.referenceExpected) &&
              (word.originalDisplay && word.originalDisplay !== word.display || word.referenceExpected)) {
            const recognized = word.recognizedDisplay || word.originalDisplay || word.display;
            const expected = word.referenceExpected || word.expectedDisplay || word.display;
            if (!differs(recognized, expected) || word.issueType === 'mismatch') return '';
            const action = '';
            return `<div class="caption-mismatch-suggestion small status"><span>${escapeHtml(recognized)}（识别文案） → ${escapeHtml(expected)}（正确文案）</span>${action}</div>`;
          }
          return '';
        }).join('');
      }
      function recordCaptionTextChange(caption, before, after, kind = 'manual') {
        if (before === after) return;
        caption.textChanges ||= [];
        const last = caption.textChanges.at(-1);
        if (last?.kind === kind && last.after === before) last.after = after;
        else caption.textChanges.push({kind,before,after});
        caption.textAuditBaseline = after;
      }
      function handleCaptionReferenceChoice(event) {
        const button = event.target.closest?.('[data-reference-choice]');
        if (!button) return;
        event.preventDefault();event.stopPropagation();
        const caption = state.captions.find(c => c.id === button.dataset.referenceCaption);
        const index = Number(button.dataset.referenceWord), word = caption?.words?.[index];
        if (!word || isTrackLocked(caption.trackId || 'caption')) return;
        const recognized = word.recognizedDisplay || word.originalDisplay || word.display;
        const expected = word.referenceExpected || word.expectedDisplay || word.display;
        const text = button.dataset.referenceChoice === 'recognized' ? recognized : expected;
        const tokens = editableCaptionTokens(text);if (!tokens.length) return;
        snapshot();const before = caption.text;
        const replacements = tokens.map((display,i) => ({...word,display,recognizedDisplay:recognized,originalDisplay:recognized,referenceExpected:expected,userKept:true,matchType:'edited',issueType:'',issueId:'',action:'',
          start:word.start+(word.end-word.start)*i/tokens.length,end:word.start+(word.end-word.start)*(i+1)/tokens.length,
          ...(Number.isFinite(word.sourceStart)&&Number.isFinite(word.sourceEnd)?{sourceStart:word.sourceStart+(word.sourceEnd-word.sourceStart)*i/tokens.length,sourceEnd:word.sourceStart+(word.sourceEnd-word.sourceStart)*(i+1)/tokens.length}:{})}));
        caption.words.splice(index,1,...replacements);caption.text=joinCaptionWords(caption.words);
        recordCaptionTextChange(caption,before,caption.text);
        renderAll();queueAutosave();
      }
      function renderCaptionMismatchSuggestions(caption) {
        return renderCaptionReferenceChanges(caption) + (caption.words || []).map((word, index) =>
          word.issueType === "mismatch" && word.expectedDisplay && captionCorrectionDiffers(word.recognizedDisplay || word.originalDisplay || word.display, word.expectedDisplay)
            ? `<div class="caption-mismatch-suggestion"><span>${escapeHtml(word.recognizedDisplay || word.originalDisplay || word.display || "")}（识别文案） → ${escapeHtml(word.expectedDisplay)}（正确文案）</span></div>`
            : "").join("");
      }
      function renderCaptionEmphasisPicker(caption) {
        if (state.captionStyle?.keywordMode !== true) return "";
        const words = Array.isArray(caption.words) && caption.words.length
          ? caption.words
          : editableCaptionTokens(caption.text).map((display) => ({ display, emphasis: false }));
        return `<div class="caption-emphasis-picker"><span class="small">点选要着色、放大的关键词</span><div class="caption-emphasis-words">${words.map((word, index) => `<button type="button" class="caption-emphasis-word ${word.emphasis ? "active" : ""}" data-caption-emphasis="${escapeHtml(caption.id || "")}" data-word-index="${index}" aria-pressed="${word.emphasis ? "true" : "false"}">${escapeHtml(word.display || "")}</button>`).join("")}</div></div>`;
      }
      function renderCaptionInspector(force = false) {
        const key = JSON.stringify(state.captions.map((caption) => [
          caption.id, caption.start, caption.end, caption.text, caption.auxText,
          caption.textChanges,
          caption.auxSourceText, caption.auxLanguage, caption.auxLocked,
          (caption.words || []).map(word => [word.display, word.originalDisplay, word.emphasis, word.autoCorrected, word.ccReferenceReview, word.matchType, word.issueType, word.expectedDisplay]),
        ]).concat([state.captionStyle?.keywordMode === true]));
        if (!force && key === captionInspectorKey) {
          focusCaptionInspector(state.selected.type === "caption" ? state.selected.id : "", false);
          return;
        }
        captionInspectorKey = key;
        $("captionInspectorList").innerHTML = state.captions.length
          ? state.captions.map((caption, index) => {
              const auxState = auxiliaryCaptionState(caption);
              return `<div class="caption-inspector-row ${state.selected.type === "caption" && state.selected.id === caption.id ? "selected" : ""}" data-caption-row="${escapeHtml(caption.id || "")}"><button class="caption-inspector-time" type="button" data-caption-seek="${escapeHtml(caption.id || "")}">${formatTime(caption.start, false)}</button><div class="caption-inspector-copy"><textarea data-caption-edit="${escapeHtml(caption.id || "")}" aria-label="第 ${index + 1} 段字幕">${escapeHtml(caption.text)}</textarea>${renderCaptionEmphasisPicker(caption)}${renderCaptionMismatchSuggestions(caption)}</div></div>`;
            }).join("")
          : '<div class="small">语音识别、导入或匹配文案后，所有字幕都在这里查看和编辑。</div>';
        requestAnimationFrame(() => $("captionInspectorList").querySelectorAll("textarea").forEach(fitCaptionTextarea));
      }
      function fitCaptionTextarea(editor) {
        if (!editor) return;
        editor.style.height = "auto";
        editor.style.height = `${Math.max(42, editor.scrollHeight + 2)}px`;
      }
      function focusCaptionInspector(id, scroll = true) {
        const list = $("captionInspectorList");
        if (!list) return;
        list.querySelectorAll("[data-caption-row]").forEach((row) =>
          row.classList.toggle("selected", !!id && row.dataset.captionRow === id),
        );
        if (!id || !scroll) return;
        const row = [...list.querySelectorAll("[data-caption-row]")].find((item) => item.dataset.captionRow === id);
        if (row) requestAnimationFrame(() => row.scrollIntoView({ block: "nearest", behavior: "auto" }));
      }
      function activateCaptionListFor(id) {
        const caption = state.captions.find((item) => item.id === id);
        if (!caption) return;
        const side = "subtitle";
        const tab = document.querySelector(`.tab[data-side="${side}"]`);
        if (tab && !tab.classList.contains("active")) tab.click();
        focusCaptionInspector(id, true);
        focusAutoTranscript(id, true);
      }
      function revealCaptionOnTimeline(id) {
        const caption = state.captions.find((item) => item.id === id);
        if (!caption) return;
        selectItem("caption", id);
        seekTimeline(Number(caption.start || 0));
        keepPlayheadInView("center");
        renderTimeline();
        renderPreviewObjects();
        updateInspector();
      }
      function replacementBoundary(tokens, ideal, minimum) {
        let best = clamp(Math.round(ideal), minimum + 1, tokens.length - 1),
          score = Infinity;
        for (let index = Math.max(minimum + 1, best - 3); index <= Math.min(tokens.length - 1, best + 3); index += 1) {
          const punctuation = /[.!?…\u3002\uff01\uff1f]["'”’」』》〉）】〕〗)]*$/u.test(tokens[index - 1] || "") ? -8
            : /[,;:—–-，、；：]["'”’」』》〉）】〕〗)]*$/u.test(tokens[index - 1] || "") ? -3 : 0;
          const orphan = /^(?:and|but|or|so|because|for|yet)$/i.test((tokens[index] || "").replace(/[^\p{L}]/gu, "")) ? 2 : 0;
          const candidate = Math.abs(index - ideal) + punctuation + orphan;
          if (candidate < score) { score = candidate; best = index; }
        }
        return best;
      }
      function replaceCaptionsFromManuscript() {
        if (!state.captions.length) return toast("请先匹配生成字幕");
        const tokens = editableCaptionTokens($("scriptText").value);
        if (!tokens.length) return toast("请先粘贴正确文案");
        const selectedIds = new Set(state.captions.map((caption) => caption.id));
        snapshot();
        const hasAlignedManuscriptWords = state.captions.some((caption) =>
          (caption.words || []).some((word) => String(word.expectedDisplay || "").trim()),
        );
        if (hasAlignedManuscriptWords) {
          for (const caption of state.captions) {
            if (!selectedIds.has(caption.id) || !caption.words?.length) continue;
            caption.words = caption.words.map((word) => ({
              ...word,
              display: String(word.expectedDisplay || word.display || "").trim(),
              matchType: "match",
              issueType: "",
            })).filter((word) => word.display);
            caption.text = joinCaptionWords(caption.words);
            if (caption.words.length) {
              caption.start = Number(caption.words[0].start || caption.start);
              caption.end = Math.max(caption.start + .04, Number(caption.words.at(-1).end || caption.end));
            }
          }
          captionInspectorKey = "";
          renderAll();
          renderCaptionInspector(true);
          toast("已按当前剪辑后的断行替换为正确文案，删除的词句不会恢复");
          return;
        }
        const existingTotal = state.captions.reduce((sum, caption) =>
          sum + Math.max(1, caption.words?.length || editableCaptionTokens(caption.text).length), 0);
        let cursor = 0, usedWeight = 0;
        state.captions.forEach((caption, index) => {
          const weight = Math.max(1, caption.words?.length || editableCaptionTokens(caption.text).length);
          usedWeight += weight;
          const endIndex = index === state.captions.length - 1
            ? tokens.length
            : replacementBoundary(tokens, tokens.length * usedWeight / existingTotal, cursor);
          const text = joinCaptionWords(tokens.slice(cursor, Math.max(cursor + 1, endIndex)));
          if (selectedIds.has(caption.id)) {
            caption.text = text;
            caption.words = timedCaptionWords(text, caption);
          }
          cursor = endIndex;
        });
        captionInspectorKey = "";
        renderAll();
        renderCaptionInspector(true);
        toast("已按当前断行替换为正确文案，全部时间戳保持不变");
      }
      function allCaptionPresets() {
        return [...customPresets, ...presets];
      }
      const captionPresetFavoritesStorageKey = "clipassistant_favorite_caption_presets";
      function captionPresetFavoriteKey(preset, isCustom = false) {
        return isCustom ? `custom:${String(preset?.id || "")}` : `builtin:${builtinCaptionPresetKey(preset)}`;
      }
      let durableCaptionFavorites = null;
      function captionPresetFavoriteKeys() {
        if (durableCaptionFavorites) return new Set(durableCaptionFavorites);
        try {
          const values = JSON.parse(localStorage.getItem(captionPresetFavoritesStorageKey) || "[]");
          return new Set(Array.isArray(values) ? values.filter(value => typeof value === "string") : []);
        } catch { return new Set(); }
      }
      let favoriteWrite = Promise.resolve();
      window.toggleCaptionPresetFavorite = key => {
        favoriteWrite = favoriteWrite.then(async () => {
        try {
          const favorites = captionPresetFavoriteKeys();
          const value = String(key || "");
          if (!value) return false;
          const added = !favorites.has(value);
          if (added) favorites.add(value); else favorites.delete(value);
          await nativeCall("captionPresetFavorites",[...favorites]);
          durableCaptionFavorites=[...favorites];
          localStorage.setItem(captionPresetFavoritesStorageKey, JSON.stringify([...favorites]));
          renderPresets();
          toast(added ? "已加入收藏模板" : "已从收藏模板移除");
          return added;
        } catch (error) {
          toast(`收藏失败：${error.message}`);
          return false;
        }
        });
        return favoriteWrite;
      };
      const hiddenBuiltinCaptionPresetStorageKey = "clipassistant_hidden_builtin_caption_presets";
      function builtinCaptionPresetKey(preset) {
        return `${String(preset?.category || "")}::${String(preset?.name || "")}`;
      }
      function hiddenBuiltinCaptionPresetKeys() {
        try {
          const values = JSON.parse(localStorage.getItem(hiddenBuiltinCaptionPresetStorageKey) || "[]");
          return new Set(Array.isArray(values) ? values.filter((value) => typeof value === "string") : []);
        } catch {
          return new Set();
        }
      }
      window.hideBuiltinCaptionPreset = (key) => {
        try {
          const hidden = hiddenBuiltinCaptionPresetKeys();
          const targetKey = String(key || "");
          const target = presets.find((preset) => builtinCaptionPresetKey(preset) === targetKey);
          if (!target) return false;
          const variant = videoKitVariantKey(target);
          for (const preset of presets) {
            if (videoKitVariantKey(preset) === variant)
              hidden.add(builtinCaptionPresetKey(preset));
          }
          localStorage.setItem(hiddenBuiltinCaptionPresetStorageKey, JSON.stringify([...hidden]));
          renderPresets();
          return true;
        } catch (error) {
          toast(`删除失败：${error.message}`);
          return false;
        }
      };
      window.hideBuiltinCaptionPresetPack = (keys) => {
        try {
          const hidden = hiddenBuiltinCaptionPresetKeys();
          for (const key of Array.isArray(keys) ? keys : []) hidden.add(String(key || ""));
          localStorage.setItem(hiddenBuiltinCaptionPresetStorageKey, JSON.stringify([...hidden]));
          renderPresets();
          return true;
        } catch (error) {
          toast(`整包移除失败：${error.message}`);
          return false;
        }
      };
      window.restoreHiddenBuiltinCaptionPresets = () => {
        try {
          localStorage.removeItem(hiddenBuiltinCaptionPresetStorageKey);
          renderPresets();
          toast("已恢复内置预设");
        } catch (error) {
          toast(`恢复失败：${error.message}`);
        }
      };
      function presetPreviewColor(style, index) {
        const value = String(style?.color || "#ffffff").trim();
        if (/^(?:black|#0{3}|#0{6}|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\))$/i.test(value))
          return ["#ffd21f", "#58e391", "#ff963d", "#50a8ff", "#35dce0"][
            index % 5
          ];
        const match = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (!match) return value;
        const hex = match[1].length === 3
          ? match[1].split("").map((part) => part + part).join("")
          : match[1];
        const channels = [0, 2, 4].map((offset) =>
          parseInt(hex.slice(offset, offset + 2), 16) / 255,
        );
        const luminance = channels
          .map((channel) =>
            channel <= 0.03928
              ? channel / 12.92
              : Math.pow((channel + 0.055) / 1.055, 2.4),
          )
          .reduce(
            (total, channel, channelIndex) =>
              total + channel * [0.2126, 0.7152, 0.0722][channelIndex],
            0,
          );
        const panelLuminance = 0.021;
        const contrast =
          (Math.max(luminance, panelLuminance) + 0.05) /
          (Math.min(luminance, panelLuminance) + 0.05);
        return contrast >= 3
          ? value
          : ["#ffd21f", "#58e391", "#ff963d", "#50a8ff", "#35dce0"][
              index % 5
            ];
      }
      function presetPreviewStroke(style, index) {
        if (Number(style?.stroke || 0) <= 0) return "transparent";
        const value = String(style?.strokeColor || "").trim();
        if (
          !value ||
          /^(?:black|#0{3}|#0{6}|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\))$/i.test(value)
        )
          return ["#ffffff", "#ffe15a", "#7eeaff", "#b8ffcf"][index % 4];
        const match = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
        if (!match) return value;
        const hex = match[1].length === 3
          ? match[1].split("").map((part) => part + part).join("")
          : match[1];
        const brightness =
          parseInt(hex.slice(0, 2), 16) * 0.2126 +
          parseInt(hex.slice(2, 4), 16) * 0.7152 +
          parseInt(hex.slice(4, 6), 16) * 0.0722;
        return brightness < 82
          ? ["#ffffff", "#ffe15a", "#7eeaff", "#b8ffcf"][index % 4]
          : value;
      }
      function renderPresetCard(p, i, isCustom = false) {
        const sourceStyle = p.style;
        const safeStyle = window.ClipAssistantPresetSafety.sanitizePresetStyle(sourceStyle);
        if (sourceStyle?.sourceVideoKitPreset === true && sourceStyle.sourceVideoKitStyle) {
          safeStyle.sourceVideoKitPreset = true;
          safeStyle.sourceVideoKitStyle = sourceStyle.sourceVideoKitStyle;
          safeStyle.sourceVideoKitId = sourceStyle.sourceVideoKitId;
        }
        p = {...p, style:safeStyle};
        const bg = p.style.backgroundEnabled ? (p.style.background || "#131922") : "transparent";
        const strokePx = Math.min(3, Math.max(0, Number(p.style.stroke || 0)));
        const strokeCss = strokePx > 0 ? `-webkit-text-stroke:${strokePx}px ${p.style.strokeColor || "#000"};paint-order:stroke fill;` : "";
        const shadowCss = Number(p.style.shadow || 0) > 0 ? `filter:drop-shadow(0 2px 4px rgba(0,0,0,0.85));` : "";
        const previewText = p.style.keywordMode === true
          ? `<span class="word">AND</span><span class="word active">EVEN</span><span class="word">FROM</span>`
          : p.style.textCase === "none"
            ? `<span class="word">Dear God,</span><span class="word">thank You</span>`
            : `<span class="word">Amazing</span><span class="word active">Story</span>`;
        const favoriteKey = captionPresetFavoriteKey(p, isCustom);
        const favorited = captionPresetFavoriteKeys().has(favoriteKey);
        const favoriteAction = `<button type="button" class="preset-favorite-btn${favorited ? " active" : ""}" data-toggle-caption-favorite="${escapeHtml(favoriteKey)}" aria-pressed="${favorited}" title="${favorited ? "从收藏模板移除" : "添加到收藏模板"}">${favorited ? "★" : "☆"}</button>`;
        const cardActions = isCustom
          ? `<span class="preset-actions">${favoriteAction}<button type="button" class="preset-edit-btn" data-edit-preset="${i}" title="修改自定义模板">修改</button><button type="button" class="preset-del-btn" data-del-preset="${i}" title="删除自定义模板">删除</button></span>`
          : `<span class="preset-actions">${favoriteAction}<button type="button" class="preset-del-btn" data-hide-builtin-preset="${escapeHtml(builtinCaptionPresetKey(p))}" title="从预设列表删除">删除</button></span>`;
        const videoKitPreview = `<canvas class="videokit-preset-thumb" width="360" height="640" data-videokit-preset-index="${i}" aria-label="${escapeHtml(p.name)} 字幕效果预览"></canvas>`;
        return `<div class="preset${isCustom ? " preset-custom" : " preset-system"}" role="button" tabindex="0" data-preset="${i}" title="${escapeHtml(p.name)}">
          ${cardActions}
          ${videoKitPreview}
          <span class="small ellipsis">${escapeHtml(p.name)}</span>
        </div>`;
      }
      function videoKitVariantKey(preset) {
        const source = preset?.style?.sourceVideoKitStyle || preset?.style || {};
        const visualColorKey = /(^|_)(?:color|colour)(?:_|$)/i;
        const appearanceValue = value => typeof value === "string" && /^(#[\da-f]{3,8}|rgba?\(|hsla?\()/i.test(value.trim());
        const normalized = Object.fromEntries(Object.entries(source)
          .filter(([key, value]) => !visualColorKey.test(key) && !appearanceValue(value))
          .sort(([a], [b]) => a.localeCompare(b)));
        return JSON.stringify(normalized);
      }
      function captionPresetFeatureCategory(preset) {
        const style = preset?.style || {};
        const source = style.sourceVideoKitStyle || {};
        const text = `${preset?.name || ""} ${style.category || preset?.category || ""} ${source.anim_in_type || ""} ${source.box_brush_style || ""}`.toLowerCase();
        if (style.captionMotion === "vertical-scroll" || source.scrolling_mode || /滚动歌词|滚词|scrolling|lyrics/.test(text)) return "🎤 多行滚词 / 歌词";
        if (/剪报|手写|笔刷|打字|typewriter|brush|laser typing/.test(text) || source.fullpage_typewriter || /typewriter|laser|wipe/.test(String(source.anim_in_type || ""))) return "✍️ 剪报 / 手写 / 打字";
        if (/辉光|霓虹|渐变|3d|光效|holo|neon|glow|gradient/.test(text) || source.ph_halo_mask_enabled || source.ambient_glow_enabled || source.gradient_enabled || source.holographic_enabled) return "✨ 辉光 / 渐变 / 3D";
        if (style.backgroundEnabled || source.use_box || source.dynamic_box || source.box_brush_style || /胶囊|卡片|底框|贴条|背景|box|capsule/.test(text)) return "🎯 底框 / 胶囊 / 卡片";
        if (/弹跳|动感|爆贴|pop|bounce|scatter|kinetic|sparkle|orbit/.test(text) || ["pop", "scatter_pop", "free_scatter_orbit", "kinetic_glow_stack"].includes(source.anim_in_type)) return "⚡ 弹跳 / 动感动画";
        if (style.highlightEnabled === true || source.karaoke_highlight === true || source.highlight_enabled === true || style.keywordMode === true || /逐词|焦点|跟读|karaoke|focus/.test(text)) return "🔥 逐词焦点 / 跟读";
        return "🧼 基础字幕 / 简洁排版";
      }
      let videoKitPreviewTicker = 0;
      let videoKitPreviewLastPaint = 0;
      let videoKitPreviewActiveCanvas = null;
      let videoKitPreviewObserveTimer = 0;
      let videoKitPreviewScrollHooked = false;
      function paintVideoKitPresetThumb(canvas, now = performance.now()) {
        if (!canvas || !window.ReelsCanvasRenderer) return;
        const index = Number(canvas.dataset.videokitPresetIndex);
        const preset = index < customPresets.length ? customPresets[index] : presets[index - customPresets.length];
        if (!preset?.style) return;
        const ctx = canvas.getContext("2d");
        const w = canvas.width, h = canvas.height;
        const renderCanvas = document.createElement("canvas");
        renderCanvas.width = 1080;
        renderCanvas.height = 1920;
        const renderCtx = renderCanvas.getContext("2d");
        ctx.clearRect(0, 0, w, h);
        const renderer = new window.ReelsCanvasRenderer(renderCanvas);
        const sample = "May Emmanuel bless your home";
        const sampleWords = sample.split(/\s+/u);
        const words = sampleWords.map((word, wordIndex) => ({ word, start: wordIndex * .48, end: (wordIndex + 1) * .48 }));
        const source = videoKitStyleForCaption(preset.style, { captionLines: preset.style.captionLines });
        ensureCaptionFont(source)?.then(() => {
          if (canvas.isConnected) paintVideoKitPresetThumb(canvas);
        });
        const family = String(source.font_family || "Arial").split(",")[0].trim();
        const style = {...source, font_family: family, pos_x: source.pos_x ?? .5, pos_y: source.pos_y ?? .56};
        // Keep the hover loop inside the sample subtitle's active interval;
        // crossing its end briefly exposed an empty/dark frame on some styles.
        const t = .08 + ((now / 1000) % 2.25);
        const segment = {text:sample,edited_text:sample,start:0,end:2.4,words};
        const hasInk = () => {
          const pixels = renderCtx.getImageData(0, 0, renderCanvas.width, renderCanvas.height).data;
          for (let i = 3; i < pixels.length; i += 4 * 16) if (pixels[i] > 12) return true;
          return false;
        };
        try {
          renderCtx.clearRect(0, 0, renderCanvas.width, renderCanvas.height);
          renderer.renderSubtitle(style, segment, t, renderCanvas.width, renderCanvas.height);
          if (!hasInk()) {
            for (const sampleTime of [.36, .82, 1.28, 1.76, 2.22]) {
              renderCtx.clearRect(0, 0, renderCanvas.width, renderCanvas.height);
              renderer.renderSubtitle(style, segment, sampleTime, renderCanvas.width, renderCanvas.height);
              if (hasInk()) break;
            }
          }
          if (!hasInk()) {
            const readableStyle = { ...style, anim_in_type: "none", anim_out_type: "none", fullpage_typewriter: false, scrolling_mode: false };
            renderCtx.clearRect(0, 0, renderCanvas.width, renderCanvas.height);
            renderer.renderSubtitle(readableStyle, segment, 2.22, renderCanvas.width, renderCanvas.height);
          }
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(renderCanvas, 0, 0, w, h);
          if (!hasInk()) {
            ctx.save();
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.font = `700 ${Math.max(13, Math.round(w * .075))}px ${String(source.font_family || "Arial").replace(/[\"']/g, "")}, sans-serif`;
            ctx.lineJoin = "round";
            ctx.lineWidth = 2;
            ctx.strokeStyle = source.color_outline || "#111111";
            ctx.fillStyle = source.color_text || "#ffffff";
            const displayLines = ["May Emmanuel", "bless your home"];
            displayLines.forEach((line, lineIndex) => {
              const y = h * .5 + (lineIndex - .5) * Math.max(18, Math.round(w * .09));
              ctx.strokeText(line, w / 2, y, w * .88);
              ctx.fillText(line, w / 2, y, w * .88);
            });
            ctx.restore();
          }
        } catch (error) {
          console.warn("VideoKit 字幕缩略图渲染失败", preset.name, error);
          ctx.clearRect(0, 0, w, h);
          ctx.save();
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.font = `700 ${Math.max(13, Math.round(w * .075))}px ${String(source.font_family || "Arial").replace(/[\"']/g, "")}, sans-serif`;
          ctx.lineJoin = "round";
          ctx.lineWidth = 2;
          ctx.strokeStyle = source.color_outline || "#111111";
          ctx.fillStyle = source.color_text || "#ffffff";
          ctx.strokeText("May Emmanuel", w / 2, h * .46, w * .88);
          ctx.fillText("May Emmanuel", w / 2, h * .46, w * .88);
          ctx.strokeText("bless your home", w / 2, h * .55, w * .88);
          ctx.fillText("bless your home", w / 2, h * .55, w * .88);
          ctx.restore();
        } finally {
          renderer.dispose?.();
        }
      }
      function observeVideoKitPresetThumbs() {
        if (!window.ReelsCanvasRenderer) return;
        const root = $("presetList");
        const cards = [...(root?.querySelectorAll("canvas.videokit-preset-thumb") || [])];
        for (const canvas of cards) {
          if (canvas.closest("details:not([open])")) continue;
          const rect = canvas.getBoundingClientRect();
          if (rect.bottom >= 0 && rect.top <= window.innerHeight && canvas.dataset.previewPainted !== "1") {
            paintVideoKitPresetThumb(canvas, 760);
            canvas.dataset.previewPainted = "1";
          }
          if (canvas.dataset.previewHooks !== "1") {
            canvas.dataset.previewHooks = "1";
            canvas.addEventListener("pointerenter", () => {
              videoKitPreviewActiveCanvas = canvas;
              if (videoKitPreviewTicker) return;
              const tick = now => {
                if (!videoKitPreviewActiveCanvas) { videoKitPreviewTicker = 0; return; }
                if (now - videoKitPreviewLastPaint >= 220) {
                  videoKitPreviewLastPaint = now;
                  paintVideoKitPresetThumb(videoKitPreviewActiveCanvas, now);
                }
                videoKitPreviewTicker = requestAnimationFrame(tick);
              };
              videoKitPreviewTicker = requestAnimationFrame(tick);
            });
            canvas.addEventListener("pointerleave", () => {
              videoKitPreviewActiveCanvas = null;
              if (videoKitPreviewTicker) cancelAnimationFrame(videoKitPreviewTicker);
              videoKitPreviewTicker = 0;
              paintVideoKitPresetThumb(canvas, 760);
            });
          }
        }
        if (!videoKitPreviewScrollHooked) {
          videoKitPreviewScrollHooked = true;
          document.addEventListener("scroll", event => {
            if (!root?.contains(event.target) && event.target !== document && event.target !== document.documentElement) return;
            clearTimeout(videoKitPreviewObserveTimer);
            videoKitPreviewObserveTimer = setTimeout(() => requestAnimationFrame(observeVideoKitPresetThumbs), 120);
          }, true);
          new MutationObserver(() => requestAnimationFrame(observeVideoKitPresetThumbs))
            .observe(root, {subtree:true,attributes:true,attributeFilter:["open"]});
        }
      }
      function renderPresets() {
        const root=$("presetList");
        const ancestors=[];
        for(let node=root;node;node=node.parentElement)ancestors.push([node,node.scrollTop]);
        const folders=[...root.querySelectorAll("details")].map(node=>node.open);

        const customHtml = customPresets.map((p, i) => renderPresetCard(p, i, true)).join("");
        const favorites = captionPresetFavoriteKeys();
        const favoriteCustomHtml = customPresets
          .map((preset, index) => ({ preset, index }))
          .filter(({ preset }) => favorites.has(captionPresetFavoriteKey(preset, true)))
          .map(({ preset, index }) => renderPresetCard(preset, index, true)).join("");
        const favoriteBuiltinHtml = presets
          .map((preset, index) => ({ preset, index }))
          .filter(({ preset }) => !hiddenBuiltinCaptionPresetKeys().has(builtinCaptionPresetKey(preset)) && favorites.has(captionPresetFavoriteKey(preset, false)))
          .map(({ preset, index }) => renderPresetCard(preset, customPresets.length + index, false)).join("");
        const favoriteHtml = favoriteCustomHtml + favoriteBuiltinHtml;
        const hiddenPresets = hiddenBuiltinCaptionPresetKeys();
        const seenVisualVariants = new Set();
        const indexedPresets = presets
          .map((preset, index) => ({ preset, index }))
          .filter(({ preset }) => !hiddenPresets.has(builtinCaptionPresetKey(preset)))
          .filter(({ preset }) => {
            const key = videoKitVariantKey(preset);
            if (seenVisualVariants.has(key)) return false;
            seenVisualVariants.add(key);
            return true;
          });
        const featureOrder = [
          "🔥 逐词焦点 / 跟读", "🎯 底框 / 胶囊 / 卡片", "✨ 辉光 / 渐变 / 3D",
          "⚡ 弹跳 / 动感动画", "✍️ 剪报 / 手写 / 打字", "🎤 多行滚词 / 歌词", "🧼 基础字幕 / 简洁排版",
        ];
        const featureGroups = featureOrder
          .map(category => [category, indexedPresets.filter(({preset}) => captionPresetFeatureCategory(preset) === category)])
          .filter(([, entries]) => entries.length);
        const featureHtml = featureGroups.map(([category, entries], categoryIndex) => {
          const cards = entries.map(({preset,index}) => renderPresetCard(preset,customPresets.length+index,false)).join("");
          return `<details class="caption-preset-folder" data-videokit-category-index="${categoryIndex}"><summary>${escapeHtml(category)} (${entries.length})</summary><div class="preset-grid">${cards}</div></details>`;
        }).join("");
        const allVideoKitPresets = presets.filter(preset => String(preset.category || "").startsWith("VideoKit · "));
        const restoreHiddenHtml = hiddenPresets.size
          ? `<div class="preset-restore-row"><button type="button" class="btn" data-restore-hidden-builtin-presets>恢复已删除预设 (${hiddenPresets.size})</button></div>`
          : "";
        const featureNav = featureGroups.map(([category], index) => `<button type="button" data-videokit-category="${index}">${escapeHtml(category.replace(/^[^ ]+\s*/, ""))}</button>`).join("");
        const actionFooter = `<div class="preset-restore-row preset-actions-footer"><button type="button" class="btn" data-open-caption-effect-importer>导入 ASS / JSON</button>${allVideoKitPresets.length ? ` <button type="button" class="btn" data-hide-videokit-pack>删除 VideoKit 整包 (${allVideoKitPresets.length})</button>` : ""}</div>`;
        $("presetList").innerHTML = `
          ${featureGroups.length ? `<nav class="videokit-category-nav" aria-label="字幕效果特征分类">${featureNav}</nav>` : ""}
          <details class="caption-preset-folder" open>
            <summary>⭐ 收藏模板 (${(favoriteCustomHtml ? customPresets.filter(preset => favorites.has(captionPresetFavoriteKey(preset, true))).length : 0) + presets.filter(preset => favorites.has(captionPresetFavoriteKey(preset, false))).length})</summary>
            <div class="preset-grid">${favoriteHtml || '<div class="small" style="grid-column:1/-1;color:var(--muted);padding:8px 4px">点击预设卡片上的 ☆，常用样式会显示在这里。</div>'}</div>
          </details>
          <details class="caption-preset-folder">
            <summary>🎨 我的自定义模板 (${customPresets.length})</summary>
            <div class="preset-grid">${customHtml || '<div class="small" style="grid-column:1/-1;color:var(--muted);padding:8px 4px">暂无自定义模板，可在右侧调整属性后点击下方按钮保存。</div>'}</div>
          </details>
          ${featureHtml}
          ${restoreHiddenHtml}
          ${actionFooter}
        `;
        root.querySelectorAll("details").forEach((node,index)=>{if(index<folders.length)node.open=folders[index];});
        for(const [node,top] of ancestors)node.scrollTop=top;
        requestAnimationFrame(observeVideoKitPresetThumbs);
      }
      function openCaptionEffectImporter() {
        const modal = document.createElement('div');
        modal.className = 'modal-backdrop';
        modal.innerHTML = `<section class="modal" style="width:min(760px,94vw);max-height:85vh;overflow:auto"><header class="modal-header"><strong>字幕效果库 · 导入 ASS / JSON</strong><button type="button" class="btn" data-close>关闭</button></header><p class="small">导入 ASS/SSA 字幕样式或兼容的 JSON 预设包。导入后可在“我的自定义模板”中选择，编辑器预览与导出沿用同一字幕样式。</p><input type="file" accept=".ass,.ssa,.json,.vkpreset.json,application/json,text/plain" data-file><textarea rows="5" placeholder="也可以粘贴 ASS 或 JSON 内容" data-text style="width:100%;box-sizing:border-box"></textarea><div class="modal-actions"><button type="button" class="btn btn-primary" data-import>解析并导入</button></div><div data-list class="preset-grid"></div></section>`;
        document.body.append(modal);
        const close = () => modal.remove();
        modal.querySelector('[data-close]').onclick = close;
        modal.addEventListener('click', event => { if (event.target === modal) close(); });
        modal.querySelector('[data-import]').onclick = async () => {
          const button = modal.querySelector('[data-import]');
          const file = modal.querySelector('[data-file]').files?.[0];
          button.disabled = true;
          try {
            const raw = file ? await file.text() : modal.querySelector('[data-text]').value;
            if (!raw.trim()) throw new Error('请选择效果文件或粘贴效果内容');
            let presets;
            if (/^\s*\{|^\s*\[/u.test(raw)) {
              const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
              if (Array.isArray(parsed)) presets = parsed;
              else if (Array.isArray(parsed.packs)) presets = parsed.packs.flatMap(pack => Object.entries(pack.presets || {}).map(([name, style]) => ({ name: `${pack.group ? `${pack.group} · ` : ''}${name}`, style })));
              else presets = parsed.subtitlePresets || parsed.presets || parsed;
            } else {
              const rows = [], lines = raw.split(/\r?\n/); let active = false, cols = [];
              for (const line of lines) {
                if (/^\[.+\]$/.test(line.trim())) { active = /^\[V4\+?\s*Styles\]$/i.test(line.trim()); continue; }
                if (!active) continue;
                if (/^Format:/i.test(line)) { cols = line.slice(7).split(',').map(v => v.trim()); continue; }
                if (!/^Style:/i.test(line)) continue;
                const values = line.slice(6).split(','); const style = {};
                cols.forEach((key, i) => { style[key] = values[i] ?? ''; });
                rows.push({ name: style.Name || `ASS 样式 ${rows.length + 1}`, style });
              }
              presets = rows;
            }
            const result = await nativeCall('importCaptionPresetBundle', { presets });
            await loadCustomPresets();
            const items = result.imported || [];
            modal.querySelector('[data-list]').innerHTML = items.map(item => `<div class="preset preset-custom"><span class="captionobject" style="font-family:'${escapeHtml(item.style.fontFamily || 'Arial Black')}';font-weight:${Number(item.style.fontWeight || 800)};color:${escapeHtml(item.style.color || '#fff')};-webkit-text-stroke:${Math.min(4, Number(item.style.stroke || 0))}px ${escapeHtml(item.style.strokeColor || '#000')};text-shadow:${Number(item.style.shadow || 0) ? '0 2px 4px #000' : 'none'};background:${item.style.backgroundEnabled ? escapeHtml(item.style.background || '#111') : 'transparent'};padding:4px 8px;border-radius:${Number(item.style.radius || 0)}px">Amazing Story</span><span class="small ellipsis">${escapeHtml(item.name)}</span></div>`).join('') || '<p class="small">没有可导入的新效果。</p>';
            toast(`已导入 ${result.added || 0} 款字幕效果`);
          } catch (error) { toast(`导入失败：${error.message}`); }
          finally { button.disabled = false; }
        };
      }
      async function loadCustomPresets() {
        try {
          const stored=await nativeCall("captionPresetFavorites");
          const legacy=[...captionPresetFavoriteKeys()];
          durableCaptionFavorites=[...new Set([...stored,...legacy])];
          if(durableCaptionFavorites.length!==stored.length)await nativeCall("captionPresetFavorites",durableCaptionFavorites);

          customPresets = (await nativeCall("customCaptionPresets")) || [];
          localStorage.setItem(
            "clipassistant_custom_caption_presets",
            JSON.stringify(customPresets),
          );
        } catch (error) {
          console.warn(error);
        }
        renderPresets();
      }
      function selectedAnimationObject() {
        return ["text", "image"].includes(state.selected.type)
          ? currentObject()
          : null;
      }
      function renderAnimationPanel() {
        const object = selectedAnimationObject(),
          type = state.selected.type === "image" ? "image" : "text",
          list = type === "text" ? textAnimations : imageAnimations,
          selectedId = object?.[`${animationMode}Animation`] || "";
        $("animationHint").textContent = object
          ? `${type === "text" ? "文字" : "图片"}·${animationMode === "enter" ? "入场" : "出场"}动画；移入卡片预览，点击套用。`
          : "请先在时间线或预览窗口选中一段文字或图片。";
        $("animationDuration").disabled = !object;
        const duration = object
          ? Number(object[`${animationMode}Duration`] || 0.45)
          : 0.45;
        $("animationDuration").value = Math.round(duration * 100);
        $("animationDurationOut").textContent = `${duration.toFixed(2)}秒`;
        $("animationGrid").innerHTML = list
          .map(
            (entry) =>
              `<button class="animation-card ${entry.id === selectedId ? "active" : ""}" data-animation-id="${escapeHtml(entry.id)}" data-motion="${escapeHtml(entry.motion)}" title="${escapeHtml(entry.name)}"><span class="animation-demo">${type === "text" ? "Amazing Story" : "图片"}</span><span class="small ellipsis">${escapeHtml(entry.name)}</span></button>`,
          )
          .join("");
        document.querySelectorAll("[data-animation-mode]").forEach((button) =>
          button.classList.toggle("active", button.dataset.animationMode === animationMode),
        );
      }
      function updateInspector() {
        if (state.backgroundEdit) return;
        const obj = currentObject() || state.videoTransform,
          s = currentStyle(),
          labels = {
            video: "视频属性",
            videolayer: "叠加视频属性",
            audio: "主音频属性",
            audioasset: "音频素材属性",
            image: "图片属性",
            compound: "复合片段属性",
            text: "标题文字",
            caption: "字幕属性",
            review: "差异复核",
          };
        const selectedVisualCount = (state.selectedItems || []).filter((item) =>
          ["video", "videolayer", "image", "compound"].includes(item.type),
        ).length;
        let selectedSpliceTarget = null;
        if (state.selected.type === "video") {
          const clip = activeMainVideoClip?.();
          if (clip) selectedSpliceTarget = { type: "main", clip, settings: obj, media: state.video };
        } else if (["videolayer", "image"].includes(state.selected.type)) {
          selectedSpliceTarget = { type: "layer", clip: obj, settings: obj, media: obj };
        }
        const pipContentSelected = selectedVisualCount <= 1 &&
          window.spliceRegionForExport?.(selectedSpliceTarget)?.kind === "pip";
        $("selectionTitle").textContent = selectedVisualCount > 1
          ? `已选 ${selectedVisualCount} 个画面片段`
          : pipContentSelected ? "画中画框内素材属性"
          : labels[state.selected.type] || "素材属性";
        const pipHint = $("pipContentPropertyHint");
        if (pipHint) pipHint.hidden = !pipContentSelected;
        if ($("multiTransformHint"))
          $("multiTransformHint").style.display = selectedVisualCount > 1 ? "block" : "none";
        $("objectScale").value = Math.round((obj.scale || 1) * 100);
        $("scaleOut").textContent = `${$("objectScale").value}%`;
        window.syncPositionControlValue?.("X", obj.x);
        window.syncPositionControlValue?.("Y", obj.y);
        const visual = ["video", "videolayer", "image", "text", "compound"].includes(state.selected.type);
        $("visualProperties").style.display = visual ? "block" : "none";
        $("objectRotation").value = Math.round(Number(obj.rotation || 0));
        $("rotationOut").textContent = `${$("objectRotation").value}°`;
        $("objectOpacity").value = Math.round(Number(obj.opacity ?? 1) * 100);
        $("opacityOut").textContent = `${$("objectOpacity").value}%`;
        $("objectBlendMode").value = obj.blendMode || "normal";
        if ($("cropTop")) {
          $("cropTop").value = Number(Number(obj.cropTop || 0).toFixed(2));
          $("cropTopOut").textContent = `${$("cropTop").value}%`;
          $("cropBottom").value = Number(Number(obj.cropBottom || 0).toFixed(2));
          $("cropBottomOut").textContent = `${$("cropBottom").value}%`;
          $("cropLeft").value = Number(Number(obj.cropLeft || 0).toFixed(2));
          $("cropLeftOut").textContent = `${$("cropLeft").value}%`;
          $("cropRight").value = Number(Number(obj.cropRight || 0).toFixed(2));
          $("cropRightOut").textContent = `${$("cropRight").value}%`;
          for (const key of ["cropTop", "cropBottom", "cropLeft", "cropRight"])
            if ($(`${key}Exact`)) $(`${key}Exact`).value = $(key).value;
        }
        $("textProperties").style.display = ["text", "caption"].includes(
          state.selected.type,
        )
          ? "block"
          : "none";
        if (["text", "caption"].includes(state.selected.type)) {
          $("objectText").value =
            state.selected.type === "text"
              ? obj.text
              : currentTimelineObject()?.text || "";
          $("fontSize").value = s.fontSize || 54;
          $("fontWeight").value = s.fontWeight || 700;
          $("fontBoldToggle").classList.toggle("active", Number(s.fontWeight || 700) >= 700);
          $("fontItalicToggle").classList.toggle("active", !!s.fontItalic);
          $("fontUnderlineToggle").classList.toggle("active", !!s.fontUnderline);
          document.querySelectorAll("[data-text-case]").forEach((button) =>
            button.classList.toggle("active", button.dataset.textCase === (s.textCase || "none")),
          );
          syncFontFamilySelection(s);
          $("letterSpacing").value = Number(s.letterSpacing || 0);
          $("letterSpacingOut").textContent = `${Number(s.letterSpacing || 0)}px`;
          $("wordSpacing").value = Number(s.wordSpacing || 0);
          $("wordSpacingOut").textContent = `${Number(s.wordSpacing || 0)}px`;
          $("lineHeight").value = Math.round(Number(s.lineHeight || 1.15) * 100);
          $("lineHeightOut").textContent = `${$("lineHeight").value}%`;
          $("fontColor").value = s.color || "#ffffff";
          $("highlightColor").value = s.highlight || "#ffd21f";
          $("highlightEnabled").checked = s.highlightEnabled !== false;
          syncCaptionMotionControls(s);
          const captionAnimation = $("captionVideoKitAnimation");
          if (captionAnimation) captionAnimation.value = s.captionVideoKitAnimation ?? s.sourceVideoKitStyle?.anim_in_type ?? "none";
          $("strokeColor").value = s.strokeColor || "#000000";
          $("stroke").value = s.stroke || 0;
          $("strokeOut").textContent = s.stroke || 0;
          $("shadowColor").value = s.shadowColor || "#000000";
          $("shadowStrength").value = Number(s.shadow ?? 0);
          $("shadowStrengthOut").textContent = Number(s.shadow ?? 0).toFixed(1);
          $("shadowOpacity").value = Math.round(Number(s.shadowOpacity ?? 0.8) * 100);
          $("shadowOpacityOut").textContent = `${$("shadowOpacity").value}%`;
          $("shadowBlur").value = Number(s.shadowBlur ?? s.shadow ?? 0);
          $("shadowBlurOut").textContent = $("shadowBlur").value;
          $("shadowDistance").value = Number(s.shadowDistance ?? s.shadow ?? 0);
          $("shadowDistanceOut").textContent = $("shadowDistance").value;
          $("shadowAngle").value = Number(s.shadowAngle ?? 45);
          $("shadowAngleOut").textContent = `${$("shadowAngle").value}°`;
          $("glowColor").value = s.glowColor || s.color || "#ffffff";
          $("glow").value = s.glow || 0;
          $("glowOut").textContent = s.glow || 0;
          $("backgroundEnabled").checked = !!s.backgroundEnabled;
          if ($("backgroundFitText")) $("backgroundFitText").checked = s.backgroundFitText !== false;
          $("backgroundColor").value = s.background || "#000000";
          $("backgroundOpacity").value = Math.round(
            (s.backgroundOpacity ?? 0.7) * 100,
          );
          $("backgroundOpacityOut").textContent = `${$("backgroundOpacity").value}%`;
          $("backgroundWidth").value = Number(s.backgroundWidth ?? s.padding ?? 14);
          $("backgroundWidthOut").textContent = $("backgroundWidth").value;
          $("backgroundHeight").value = Number(s.backgroundHeight ?? s.padding ?? 14);
          $("backgroundHeightOut").textContent = $("backgroundHeight").value;
          $("backgroundX").value = Number(s.backgroundX || 0);
          $("backgroundXOut").textContent = $("backgroundX").value;
          $("backgroundY").value = Number(s.backgroundY || 0);
          $("backgroundYOut").textContent = $("backgroundY").value;
          $("backgroundRadius").value = s.radius || 0;
          $("backgroundRadiusOut").textContent = $("backgroundRadius").value;
          document.querySelectorAll("[data-text-align]").forEach((button) =>
            button.classList.toggle("active", button.dataset.textAlign === s.textAlign),
          );
          document.querySelectorAll("[data-vertical-align]").forEach((button) =>
            button.classList.toggle("active", button.dataset.verticalAlign === s.verticalAlign),
          );
          document.querySelectorAll("[data-background-mode]").forEach((button) =>
            button.classList.toggle("active", button.dataset.backgroundMode === s.backgroundMode),
          );
        }
        renderAnimationPanel();
      }
      
