function captionTextLayout() {
        return window.ClipAssistantTextLayout || {};
      }
      function captionWordsOf(caption) {
        if (!caption) return [];
        if (Array.isArray(caption.words) && caption.words.length) {
          const start = Number(caption.start || 0);
          const span = Math.max(0.04, Number(caption.end || 0) - start);
          const total = caption.words.length;
          return caption.words.map((word, index) => {
            const wordStart = Number(word.start), wordEnd = Number(word.end);
            if (Number.isFinite(wordStart) && Number.isFinite(wordEnd) && wordEnd > wordStart)
              return word;
            return { ...word, start: start + span * index / total, end: start + span * (index + 1) / total };
          });
        }
        const parts = String(caption.text || "")
          .split(/\s+/)
          .filter(Boolean);
        const span = Math.max(0.04, Number(caption.end || 0) - Number(caption.start || 0));
        return parts.map((display, index, list) => ({
          display,
          start: Number(caption.start || 0) + (span * index) / list.length,
          end: Number(caption.start || 0) + (span * (index + 1)) / list.length,
        }));
      }
      function captionScrollDocument() {
        const captions = (state.captions || [])
          .filter((item) => state.trackVisibility?.[item.trackId || "caption"] !== false)
          .slice()
          .sort((left, right) => Number(left.start || 0) - Number(right.start || 0));
        const words = captions.flatMap((item) => captionWordsOf(item));
        return {
          id: "__caption-scroll-document__",
          text: words.map((word) => String(word.display || "")).filter(Boolean).join(" "),
          words,
          start: Number(captions[0]?.start || 0),
          end: Number(captions[captions.length - 1]?.end || 0),
          timingReliable: true,
        };
      }
      function captionFontString(style, fontSize) {
        const italic = style?.fontItalic ? "italic " : "";
        const weight = Number(style?.fontWeight || 700);
        const family = String(style?.fontFamily || "Helvetica").replace(/'/g, "");
        return `${italic}${weight} ${Math.max(8, Number(fontSize || 54))}px "${family}", sans-serif`;
      }
      let captionMeasureContext = null;
      function captionMeasureCtx(style, fontSize) {
        if (!captionMeasureContext) {
          captionMeasureContext = document.createElement("canvas").getContext("2d");
        }
        captionMeasureContext.font = captionFontString(style, fontSize);
        if ("letterSpacing" in captionMeasureContext) {
          captionMeasureContext.letterSpacing = `${Number(style?.letterSpacing || 0)}px`;
        }
        return captionMeasureContext;
      }
      function measureCaptionWord(text, style, fontSize) {
        const ctx = captionMeasureCtx(style, fontSize);
        const display = String(text || "");
        const width = ctx.measureText(display).width;
        const letter = Number(style?.letterSpacing || 0);
        if (!("letterSpacing" in ctx) && letter && display.length > 1) {
          return Math.max(1, width + letter * (display.length - 1));
        }
        return Math.max(1, width);
      }
      function captionCanvasGap(style, fontSize) {
        const space = measureCaptionWord(" ", { ...style, letterSpacing: 0 }, fontSize);
        return Math.max(0, space + fontSize * 0.12 + Number(style?.wordSpacing || 0));
      }
      function layoutCaptionForCanvas(caption, style, boxWidth, scale = 1) {
        const api = captionTextLayout();
        const fontSize = Math.max(8, Number(style.fontSize || 54) * scale);
        const words = captionWordsOf(caption);
        if (typeof api.layoutCaptionPaint === "function") {
          const layout = api.layoutCaptionPaint({
            words,
            style,
            boxWidth,
            scale,
            lineMode: style.captionLines ?? state.captionLines,
            measure: (text, _style, measuredFontSize, _scale, word) => {
              const base = measureCaptionWord(text, style, measuredFontSize);
              const marked = style.keywordMode === true && word?.emphasis === true && style.highlightEnabled !== false;
              return marked ? base * clamp(Number(style.highlightScale ?? 1), 1, 1.5) : base;
            },
            gap: captionCanvasGap(style, fontSize),
          });
          layout.timingReliable = caption.timingReliable !== false && words.every((word) =>
            !["error", "missing", "mismatch"].includes(String(word.matchType || word.issueType || ""))
          );
          return layout;
        }
        return { lines: [], boxWidth: 0, boxHeight: 0, fontSize, padX: 0, padY: 0, radius: 0 };
      }
      function fillCaptionRoundRect(ctx, x, y, width, height, radius) {
        const next = Math.max(0, Math.min(Number(radius || 0), width / 2, height / 2));
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, width, height, next);
        else ctx.rect(x, y, width, height);
        ctx.fill();
      }
      function applyCaptionCanvasShadow(ctx, style, scale = 1) {
        const strength = clamp(Number(style.shadow ?? 0), 0, 10);
        const opacity = clamp(Number(style.shadowOpacity ?? 0.8), 0, 1);
        if (strength < 0.001 || opacity < 0.001) {
          ctx.shadowColor = "transparent";
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          return;
        }
        const angle = (Number(style.shadowAngle ?? 45) * Math.PI) / 180;
        const distance = Number(style.shadowDistance ?? 0) * scale;
        ctx.shadowOffsetX = Math.cos(angle) * distance;
        ctx.shadowOffsetY = Math.sin(angle) * distance;
        ctx.shadowBlur = Math.max(
          0.1,
          Number(style.shadowBlur ?? 0) * scale * (0.55 + strength * 0.07),
        );
        ctx.shadowColor = hexAlpha(
          style.shadowColor || "#000000",
          opacity * (0.18 + 0.82 * (strength / 10)),
        );
      }
      function captionScrollGeometry(layout, style, time) {
        const above = clamp(Math.round(Number(style.captionScrollAbove ?? 1)), 0, 4);
        const below = clamp(Math.round(Number(style.captionScrollBelow ?? 1)), 0, 4);
        const lineHeight = Math.max(1, Number(layout.lineHeight || layout.fontSize));
        const viewportHeight = Math.min(layout.boxHeight, lineHeight * (above + below + 1));
        const timedWords = layout.lines.flatMap((line) => line.words.map((word) => ({ line, word })));
        const activeIndex = timedWords.findIndex(({ word }) => Number(time) >= Number(word.start) && Number(time) < Number(word.end));
        const active = activeIndex >= 0 ? timedWords[activeIndex] : null;
        const next = activeIndex >= 0 ? timedWords[activeIndex + 1] : null;
        const lineOffset = (entry) => entry ? entry.line.y - above * lineHeight : 0;
        const wordProgress = active
          ? clamp((Number(time) - Number(active.word.start)) / Math.max(0.001, Number(active.word.end) - Number(active.word.start)), 0, 1)
          : 0;
        const desired = active
          ? lineOffset(active) + (lineOffset(next) - lineOffset(active)) * wordProgress
          : 0;
        const maxOffset = Math.max(0, layout.boxHeight - viewportHeight);
        const targetOffset = Math.max(0, Math.min(maxOffset, desired));
        const offset = Number.isFinite(Number(time)) ? targetOffset : 0;
        return { viewportHeight, offset };
      }
      function paintCaptionToContext(ctx, layout, style, time, scale = 1) {
        if (!ctx || !layout) return;
        // Recognition confidence must not silently disable karaoke.  The user-facing
        // highlight switch is authoritative; interpolated forced-alignment words still
        // own useful timestamps and should highlight while they are spoken.
        const highlightOn = style.highlightEnabled !== false;
        const fill = style.color || "#ffffff";
        const active = style.highlight || style.highlightColor || "#ffd21f";
        const strokeColor = style.strokeColor || "#000000";
        const strokeWidth = Math.max(0, Number(style.stroke || 0)) * scale * 2;
        const animation = String(style.animation || "fade");
        const scrolling = style.captionMotion === "vertical-scroll" && layout.lines.length > 1;
        const scroll = scrolling ? captionScrollGeometry(layout, style, time) : null;
        const shiftX = layout.backgroundEnabled ? Number(style.backgroundX || 0) * scale : 0;
        const shiftY = layout.backgroundEnabled ? Number(style.backgroundY || 0) * scale : 0;
        ctx.save();
        if (scrolling) {
          ctx.beginPath();
          ctx.rect(0, 0, layout.boxWidth, scroll.viewportHeight);
          ctx.clip();
          ctx.translate(0, -scroll.offset);
        }
        ctx.translate(shiftX, shiftY);
        if (layout.backgroundEnabled) {
          ctx.fillStyle = hexAlpha(style.background || "#000000", style.backgroundOpacity ?? 0.7);
          if (layout.backgroundMode === "line") {
            for (const line of layout.lines) {
              fillCaptionRoundRect(
                ctx,
                line.x - layout.padX,
                line.y,
                line.width + layout.padX * 2,
                layout.lineHeight,
                layout.radius,
              );
            }
          } else {
            fillCaptionRoundRect(ctx, 0, 0, layout.boxWidth, layout.boxHeight, layout.radius);
          }
        }
        ctx.font = captionFontString(style, layout.fontSize);
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        if ("letterSpacing" in ctx) {
          ctx.letterSpacing = `${Number(style.letterSpacing || 0) * scale}px`;
        }
        const sample = captionMeasureCtx(style, layout.fontSize).measureText("Hg");
        const ascent = Number(sample.actualBoundingBoxAscent || layout.fontSize * 0.8);
        const baseline = ascent + Math.max(0, (layout.lineHeight - layout.fontSize) / 2);
        for (const line of layout.lines) {
          const lineScales = line.words.map((word) => {
            const isActive = Number(time) >= Number(word.start) && Number(time) < Number(word.end);
            const selected = style.keywordMode === true
              ? highlightOn && word.emphasis === true
              : highlightOn && isActive;
            return selected ? clamp(Number(style.highlightScale ?? 1), 1, 1.5) : 1;
          });
          const lineExpansion = line.words.map((word, index) =>
            Math.max(0, Number(word.width || 0) * (lineScales[index] - 1)));
          const totalExpansion = lineExpansion.reduce((sum, value) => sum + value, 0);
          let precedingExpansion = 0;
          for (let wordIndex = 0; wordIndex < line.words.length; wordIndex += 1) {
            const word = line.words[wordIndex];
            const status =
              Number(time) >= Number(word.end)
                ? "past"
                : Number(time) >= Number(word.start)
                  ? "active"
                  : "";
            const selected = style.keywordMode === true
              ? highlightOn && word.emphasis === true
              : highlightOn && status === "active";
            const color = selected ? active : fill;
            const wordScale = selected
              ? clamp(Number(style.highlightScale ?? 1), 1, 1.5)
              : 1;
            const wordX = word.x + precedingExpansion + lineExpansion[wordIndex] / 2 - totalExpansion / 2;
            precedingExpansion += lineExpansion[wordIndex];
            const scrollHighlight = scrolling && status === "active" && highlightOn;
            if ((animation === "word-pill" && status === "active") || scrollHighlight) {
              ctx.save();
              ctx.shadowColor = "transparent";
              ctx.fillStyle = scrollHighlight ? (style.scrollHighlightBackground || "#111111") : active;
              fillCaptionRoundRect(
                ctx,
                wordX - layout.fontSize * 0.08,
                word.y + layout.fontSize * 0.06,
                word.width + layout.fontSize * 0.16,
                layout.fontSize * 1.02,
                layout.fontSize * 0.22,
              );
              ctx.restore();
            }
            ctx.save();
            if (wordScale !== 1) {
              const centerX = wordX + word.width / 2;
              const baselineY = word.y + baseline;
              ctx.translate(centerX, baselineY);
              ctx.scale(wordScale, wordScale);
              ctx.translate(-centerX, -baselineY);
            }
            applyCaptionCanvasShadow(ctx, style, scale);
            if (strokeWidth > 0.1) {
              ctx.lineWidth = strokeWidth;
              ctx.strokeStyle = strokeColor;
              ctx.strokeText(word.display, wordX, word.y + baseline);
            }
            // Keep the preset's configured text color. Forcing a dark fill here
            // made active words unreadable whenever the pill background was
            // disabled (as in older saved copies of the blue pill preset).
            ctx.fillStyle = scrollHighlight
              ? (style.scrollHighlightText || "#ffffff")
              : animation === "word-pill" && status === "active"
                ? (style.activeTextColor || "#ffffff")
                : color;
            ctx.fillText(word.display, wordX, word.y + baseline);
            ctx.restore();
          }
        }
        ctx.restore();
      }
      function captionPaintKey(caption, style, boxWidth, scale) {
        return JSON.stringify({
          id: caption?.id || "",
          text: caption?.text || "",
          words: captionWordsOf(caption).map((word) => [word.display, word.start, word.end, word.emphasis === true]),
          boxWidth,
          scale,
          lines: state.captionLines,
          timingReliable: caption?.timingReliable !== false,
          font: [
            style.fontFamily,
            style.fontSize,
            style.fontWeight,
            style.fontItalic,
            style.backgroundWidth,
            style.backgroundHeight,
            style.letterSpacing,
            style.wordSpacing,
            style.lineHeight,
            style.textCase,
            style.textAlign,
            style.highlightScale,
          style.captionMotion,
          style.captionScrollAbove,
          style.captionScrollBelow,
          ],
          paint: [
            style.color,
            style.highlight,
            style.highlightEnabled,
            style.highlightScale,
            style.keywordMode,
            style.stroke,
            style.strokeColor,
            style.backgroundEnabled,
            style.backgroundMode,
            style.background,
            style.backgroundOpacity,
            style.backgroundWidth,
            style.backgroundHeight,
            style.backgroundX,
            style.backgroundY,
            style.radius,
            style.backgroundFitText,
            style.shadow,
            style.shadowDistance,
            style.shadowBlur,
            style.shadowAngle,
            style.shadowOpacity,
            style.shadowColor,
            style.animation,
            style.glow,
            style.glowColor,
          ],
        });
      }
      function applyCaptionCanvasHost(element, px = 1) {
        if (!element) return;
        const configuredWidth = clamp(
          Number(state.captionTransform.width) || Number(state.width || 1080) * 0.8,
          160,
          Number(state.width || 1080) * 1.5,
        );
        applyTextBoxWidth(element, configuredWidth, px);
        const canvas = element.querySelector("canvas.caption-paint");
        if (canvas && window.ReelsCanvasRenderer) {
          canvas.style.width = "100%";
          canvas.style.height = `${Number(element.dataset.captionHeight || state.captionStyle?.fontSize || 64) * px}px`;
        }
        element.style.background = "transparent";
        element.style.padding = "0";
        element.style.borderRadius = "0";
        element.style.webkitTextStroke = "0px transparent";
        element.style.textShadow = "none";
        element.style.color = "transparent";
        element.style.lineHeight = "0";
        element.style.fontSize = "0";
      }
      function videoKitStyleForCaption(style = {}, renderState = state, mapControls = false) {
        const original = !mapControls && style.sourceVideoKitId &&
          videoKitMigratedCaptionPresets.find(preset => preset.style.sourceVideoKitId === style.sourceVideoKitId)?.style;
        if (original && style.sourceVideoKitStyle) {
          const baseline = normalizedCaptionStyle(original);
          const edited = normalizedCaptionStyle(style);
          const from = videoKitStyleForCaption(baseline, renderState, true);
          const to = videoKitStyleForCaption(edited, renderState, true);
          const source = { ...original.sourceVideoKitStyle };
          for (const [key, value] of Object.entries(to)) {
            if (!Object.is(value, from[key]) && (value == null || typeof value !== "object")) {
              source[key] = value;
            }
          }
          // The dedicated controls can select a value equal to a raw renderer field.
          if (style.captionVideoKitAnimation != null) source.anim_in_type = style.captionVideoKitAnimation;
          if (style.captionVideoKitScrolling != null) source.scrolling_mode = style.captionVideoKitScrolling;
          return source;
        }
        if (style.sourceVideoKitStyle) {
          const source = { ...style.sourceVideoKitStyle };
          if (style.fontFamily) source.font_family = style.fontFamily;
          if (Number.isFinite(Number(style.fontSize))) source.fontsize = Number(style.fontSize);
          if (Number.isFinite(Number(style.fontWeight))) {
            source.font_weight = Number(style.fontWeight);
            source.bold = Number(style.fontWeight) >= 600;
          }
          if (style.fontItalic != null) source.italic = !!style.fontItalic;
          if (style.textCase === "upper") source.text_transform = "uppercase";
          else if (style.textCase === "lower") source.text_transform = "lowercase";
          else if (style.textCase === "none") source.text_transform = "none";
          // VideoKit presets keep their original renderer fields, but editable
          // controls must override those fields so the canvas and export respond
          // immediately to changes made in the inspector.
          source.color_text = style.color || style.textColor || "#ffffff";
          source.color_high = style.highlight || style.highlightColor || source.color_text;
          source.highlight_enabled = style.highlightEnabled !== false;
          source.karaoke_highlight = style.highlightEnabled !== false;
          source.use_stroke = Number(style.stroke || 0) > 0;
          source.border_width = Math.max(0, Number(style.stroke || 0));
          source.color_outline = style.strokeColor || "#000000";
          source.opacity_outline = 255;
          source.shadow = Number(style.shadow || 0) > 0;
          source.shadow_blur = source.shadow ? Math.max(0, Number(style.shadowBlur ?? style.shadow)) : 0;
          source.shadow_offset_x = source.shadow ? Math.round(Math.cos(Number(style.shadowAngle || 45) * Math.PI / 180) * Number(style.shadowDistance || 0)) : 0;
          source.shadow_offset_y = source.shadow ? Math.round(Math.sin(Number(style.shadowAngle || 45) * Math.PI / 180) * Number(style.shadowDistance || 0)) : 0;
          source.color_shadow = style.shadowColor || "#000000";
          source.opacity_shadow = Math.round(255 * (source.shadow ? Number(style.shadowOpacity ?? 0.75) : 0));
          source.use_box = style.backgroundEnabled === true;
          source.color_bg = style.background || style.backgroundColor || "#000000";
          source.opacity_bg = source.use_box ? Math.round(255 * Number(style.backgroundOpacity ?? 0.75)) : 0;
          source.box_radius = Math.max(0, Number(style.radius ?? style.backgroundRadius ?? 0));
          source.box_padding_x = Math.max(0, Number(style.backgroundWidth ?? style.padding ?? source.box_padding_x ?? 14));
          source.box_padding_y = Math.max(0, Number(style.backgroundHeight ?? style.padding ?? source.box_padding_y ?? 14));
          source.dynamic_box = style.highlightStyle === "block";
          source.color_high_bg = style.highlight || "#ffd21f";
          source.dynamic_radius = Math.max(0, Number(style.highlightBlockRadius ?? style.radius ?? 0));
          source.high_padding = Math.max(0, Number(style.highlightBlockWidth ?? style.backgroundWidth ?? 12));
          source.letter_spacing = Number(style.letterSpacing || 0);
          source.word_spacing = Number(style.wordSpacing || 0);
          source.line_spacing = Number(style.lineHeight || source.line_spacing || 1.15);
          source.wrap_width_percent = Math.max(20, Math.min(150,
            Number(renderState.captionTransform?.width || Number(renderState.width || 1080) * 0.84) /
            Math.max(1, Number(renderState.width || 1080)) * 100));
          if (style.captionVideoKitAnimation != null) source.anim_in_type = style.captionVideoKitAnimation;
          if (style.captionVideoKitScrolling != null) {
            source.scrolling_mode = style.captionVideoKitScrolling;
            source.scrolling_visible_lines = Math.max(1, Number(style.captionScrollAbove ?? 1) + Number(style.captionScrollBelow ?? 1) + 1);
            source.color_high_bg = style.scrollHighlightBackground || source.color_high_bg;
            source.color_high = style.scrollHighlightText || source.color_high;
          }
          return source;
        }
        const fontSize = Math.max(12, Number(style.fontSize || 64));
        const highlight = style.highlightEnabled !== false;
        const background = style.backgroundEnabled === true;
        return {
          font_family: style.fontFamily || "Arial",
          font_weight: Number(style.fontWeight || 700),
          fontsize: fontSize,
          bold: Number(style.fontWeight || 700) >= 600,
          italic: style.italic === true || style.fontItalic === true || style.fontStyle === "italic",
          color_text: style.color || style.textColor || "#ffffff",
          color_high: style.highlight || style.highlightColor || style.color || "#ffd21f",
          highlight_enabled: highlight,
          karaoke_highlight: highlight,
          use_stroke: Number(style.stroke || 0) > 0,
          color_outline: style.strokeColor || "#000000",
          border_width: Number(style.stroke || 0),
          opacity_outline: 255,
          shadow: Number(style.shadow || 0) > 0,
          shadow_blur: Math.max(0, Number(style.shadowBlur || style.shadow || 0)),
          shadow_offset_x: Math.round(Math.cos(Number(style.shadowAngle || 45) * Math.PI / 180) * Number(style.shadowDistance || 0)),
          shadow_offset_y: Math.round(Math.sin(Number(style.shadowAngle || 45) * Math.PI / 180) * Number(style.shadowDistance || 0)),
          color_shadow: style.shadowColor || "#000000",
          opacity_shadow: Math.round(255 * Number(style.shadowOpacity ?? 0.75)),
          use_box: background,
          color_bg: style.background || "#000000",
          opacity_bg: background ? Math.round(255 * Number(style.backgroundOpacity ?? 0.75)) : 0,
          box_radius: Number(style.radius || 0),
          box_padding_x: Number(style.backgroundWidth ?? style.padding ?? 14),
          box_padding_y: Number(style.backgroundHeight ?? style.padding ?? 14),
          dynamic_box: style.highlightStyle === "block",
          color_high_bg: style.highlight || "#ffd21f",
          opacity_high_bg: 255,
          dynamic_radius: Number(style.highlightBlockRadius ?? style.radius ?? 0),
          high_padding: Number(style.highlightBlockWidth ?? 12),
          pos_x: 0.5,
          pos_y: Number(style.captionYRatio ?? 0.56),
          letter_spacing: Number(style.letterSpacing || 0),
          word_spacing: Number(style.wordSpacing || 0),
          wrap_width_percent: Math.max(20, Math.min(150,
            Number(renderState.captionTransform?.width || Number(renderState.width || 1080) * 0.84) /
            Math.max(1, Number(renderState.width || 1080)) * 100)),
          wrap_lines: Number(renderState.captionLines ?? style.captionLines ?? 2),
          auto_wrap: true,
          balanced_two_line_wrap: true,
          max_words_per_line: 0,
          text_transform: style.textCase === "upper" ? "uppercase" : style.textCase === "lower" ? "lowercase" : "none",
          anim_in_type: style.captionVideoKitAnimation ?? (["fade", "none", "pop", "typewriter", "underline_sweep", "line_focus", "scatter_pop", "word_random_position", "kinetic_glow_stack", "three_word_focus_stack", "rolling_rainbow_karaoke", "rolling_quill_karaoke", "rolling_word_escalator", "free_scatter_orbit"].includes(style.animation) ? style.animation : "fade"),
        };
      }
      function setVideoKitCaptionContext(renderer, renderState = state) {
        if (typeof renderer?.setContextSegments !== "function") return;
        const segments = (renderState.captions || []).map(caption => ({
          id: caption.id,
          start: Number(caption.start || 0),
          end: Number(caption.end || caption.start || 0),
          text: String(caption.text || ""),
          edited_text: String(caption.text || ""),
          words: captionWordsOf(caption).map(word => ({ word: String(word.display || ""), start: Number(word.start || 0), end: Number(word.end || 0) })),
        }));
        renderer.setContextSegments(segments);
      }
      function anchorTimelineCaption(source, placement = {}) {
        // Timeline placement is independent of the preset's thumbnail anchor.
        // Passing an explicit neutral anchor also avoids effect-specific defaults.
        source.pos_x = 0.5;
        source.pos_y = 0.5;
        return {dx: Number(placement.x || 0), dy: Number(placement.y || 0)};
      }
      function timelineCaptionDisplayCues(renderState) {
        const captions = renderState.captions || [];
        const style = renderState.captionStyle || {};
        if (style.sourceVideoKitStyle || style.captionVideoKitAnimation != null ||
            style.captionMotion === "vertical-scroll") return captions;
        const halfFrame = 0.5 / (Number(renderState.timelineFrameRate || renderState.video?.frameRate) || 30);
        const visible = captions.filter(caption => String(caption.text || "").trim() &&
          renderState.trackVisibility?.[caption.trackId || "caption"] !== false);
        const tracks = new Map();
        const successors = new Map();
        for (const caption of visible.sort((left, right) => right.start - left.start)) {
          const track = JSON.stringify([caption.trackId || "caption", caption.compoundId || ""]);
          const next = tracks.get(track);
          if (next && next.start >= caption.end && next.start - caption.end < halfFrame) {
            successors.set(caption, next);
          }
          tracks.set(track, caption);
        }
        const continuous = new Set(successors.values());
        return captions.map(caption => {
          const next = successors.get(caption);
          if (!next && !continuous.has(caption)) return caption;
          return { ...caption, end: next?.start ?? caption.end, timelineContinues: continuous.has(caption) };
        });
      }
      const captionFontLoads = new Map();
      const managedCaptionFontFamilies = new Set();
      function ensureCaptionFont(source) {
        const family = String(source.font_family || "").split(",")[0].trim().replace(/^["']|["']$/g, "");
        const id = family.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        if (!id || /^(?:system-ui|sans-serif|serif|monospace)$/.test(id) || !document.fonts) return null;
        const weight = Number(source.font_weight || (source.bold === false ? 400 : 700));
        const spec = `${source.italic ? "italic " : ""}${weight} 32px ${JSON.stringify(family)}`;
        const key = spec;
        if (captionFontLoads.has(key)) return captionFontLoads.get(key);
        const ctx = captionMeasureCtx({}, 32);
        const probe = "Hamburgefonts Wli 0123456789";
        ctx.font = `${spec}, monospace`;
        const first = ctx.measureText(probe).width;
        ctx.font = `${spec}, serif`;
        if (!managedCaptionFontFamilies.has(family) && Math.abs(first - ctx.measureText(probe).width) < 0.01) {
          captionFontLoads.set(key, null);
          return null;
        }
        const load = nativeCall("installFont", id, {family, weight, italic: !!source.italic})
          .then(font => {
            managedCaptionFontFamilies.add(family);
            registerFontFace(font);
            return document.fonts.load(spec);
          })
          .then(() => {
            captionExportRasterCache.clear();
            if (state.captionStyle && videoKitStyleForCaption(state.captionStyle,state).font_family?.split(",")[0].trim() === family)
              renderAll();
          })
          .catch(() => {})
          .finally(() => captionFontLoads.set(key, null));
        captionFontLoads.set(key, load);
        return load;
      }
      function prepareTimelineCaptionLayout(style, frameW, frameH, renderState) {
        const source = videoKitStyleForCaption(style, renderState);
        source.font_family = String(source.font_family || "Arial").split(",")[0].trim().replace(/^["']|["']$/g, "");
        const placement = renderState.captionTransform || {};
        const {dx, dy} = anchorTimelineCaption(source, placement);
        const scale = Math.max(0.2, Number(placement.scale || 1));
        const requestedWidth = clamp(Number(placement.width) || frameW * 0.8, 160, frameW * 1.5);
        const safeWidth = Math.max(1, (frameW * 0.96 - 2 * Math.abs(dx)) / scale);
        const width = Math.min(requestedWidth, safeWidth);
        const border = Math.max(0, Number(source.border_width || 0), source.stroke_expand_enabled
          ? Number(source.stroke_expand_layers || 3) * Number(source.stroke_expand_step || 4) + Number(source.stroke_expand_feather || 8)
          : 0);
        const padding = Math.max(12, Number(source.box_padding_x || 0), Number(source.box_padding_left || 0),
          Number(source.box_padding_right || 0), Number(source.high_padding || 0));
        const available = Math.max(1, width - 2 * (border + padding + 3));
        source.timeline_wrap_width = available;
        if (source.advanced_textbox_enabled) {
          const height = Math.max(frameH, Number(source.advanced_textbox_h || 0));
          source.advanced_textbox_w = available;
          source.advanced_textbox_h = height;
          source.advanced_textbox_x = (frameW - available) / 2;
          source.advanced_textbox_y = (frameH - height) / 2;
        }
        source.wrap_width_percent = 100 * available / frameW;
        // The timed layout already decides both line breaks and cue breaks.
        source.auto_wrap = false;
        source.balanced_two_line_wrap = false;
        source.max_words_per_line = 0;
        if (!style.sourceVideoKitStyle && style.captionVideoKitAnimation == null &&
            style.captionMotion !== "vertical-scroll" && ["none", "fade"].includes(source.anim_in_type)) {
          source.timeline_stable_baseline = true;
        }
        const maxLines = ["2", "two", "double"].includes(String(renderState.captionLines ?? style.captionLines).toLowerCase()) ? 2 : 1;
        const fontSize = Number(source.fontsize || 64);
        const wordSpacing = Math.max(0, Number(source.word_spacing || 0), Number(source.random_word_spacing || 0));
        const fontStyle = {
          fontFamily: source.font_family, fontWeight: source.font_weight || (source.bold === false ? 400 : 700),
          fontItalic: source.italic, letterSpacing: source.letter_spacing,
        };
        const api = captionTextLayout();
        const names = api.captionManuscriptNames(renderState.script);
        const plans = new WeakMap();
        function pages(caption) {
          const cached = plans.get(caption);
          if (cached) return cached;
          const result = api.captionDisplaySegments(caption, captionWordsOf(caption), renderState.script)
            .flatMap(segment => api.paginateCaptionDisplay(segment, {
              maxLines, maxWidth: available, names, language: renderState.manuscriptLanguage || "en",
              measure: text => {
                const display = source.text_transform === "uppercase" ? text.toUpperCase() : source.text_transform === "lowercase" ? text.toLowerCase() : text;
                return measureCaptionWord(display, fontStyle, fontSize) + wordSpacing * (display.split(" ").length - 1);
              },
            }));
          plans.set(caption, result);
          return result;
        }
        return { source, dx, dy, scale, width, pages };
      }
      function renderTimelineVideoKitCaption(renderer, caption, style, time, frameW, frameH, renderState, prepared) {
        const {source, dx, dy, scale, width, pages} = prepared || prepareTimelineCaptionLayout(style, frameW, frameH, renderState);
        const plan = pages(caption);
        const segment = plan.findLast(page => page.start <= time + 0.00051) ?? plan[0];
        const renderStyle = { ...source, fontsize: Math.max(8, Number(source.fontsize || 64) * segment.fit) };
        if (source.timeline_stable_baseline && source.anim_in_type === "fade" &&
            (caption.timelineContinues || segment !== plan[0])) renderStyle.anim_in_type = "none";
        const ctx = renderer.ctx;
        ctx.save();
        try {
          ctx.translate(frameW / 2 + dx, frameH / 2 + dy);
          ctx.scale(scale, scale);
          ctx.beginPath();
          ctx.rect(-width / 2, -frameH / scale - Math.abs(dy / scale), width, (frameH + Math.abs(dy)) * 2 / scale);
          ctx.clip();
          ctx.translate(-frameW / 2, -frameH / 2);
          renderer.timelineCaptionHeight = renderStyle.fontsize * 1.4 * Math.max(1, segment.lines.length);
          renderer.renderSubtitle(renderStyle, segment, Number(time || 0), frameW, frameH);
        } finally {
          ctx.restore();
        }
      }
      function paintCaptionFrame(caption, style, time, boxWidth, scale = 1, scrollDocument = null, renderState = state, reusableRenderer = null) {
        if (window.ReelsCanvasRenderer) {
          const frameW = Math.max(320, Math.round(Number(renderState.width) || 1080));
          const frameH = Math.max(320, Math.round(Number(renderState.height) || 1920));
          const canvas = reusableRenderer?.canvas || document.createElement("canvas");
          if (canvas.width !== frameW) canvas.width = frameW;
          if (canvas.height !== frameH) canvas.height = frameH;
          const renderer = reusableRenderer?.renderer || new window.ReelsCanvasRenderer(canvas);
          if (!reusableRenderer) setVideoKitCaptionContext(renderer, renderState);
          renderer.ctx.clearRect(0, 0, frameW, frameH);
          try {
            renderTimelineVideoKitCaption(renderer, caption, style, time, frameW, frameH, renderState, reusableRenderer?.prepared);
          } finally {
            if (!reusableRenderer) renderer.dispose?.();
          }
          return { canvas, width: frameW, height: frameH, videoKitFullFrame: true };
        }
        const api = captionTextLayout();
        const paintCaption = style.captionMotion === "vertical-scroll" ? scrollDocument || captionScrollDocument() : caption;
        const layout = layoutCaptionForCanvas(paintCaption, style, boxWidth * scale, scale);
        const overflow =
          typeof api.captionPaintOverflow === "function"
            ? api.captionPaintOverflow(style, scale)
            : Math.ceil(Math.max(0, Number(style.stroke || 0)) * scale + 8);
        const width = Math.max(2, Math.ceil(layout.boxWidth + overflow * 2));
        const viewportHeight = style.captionMotion === "vertical-scroll" && layout.lines.length > 1
          ? captionScrollGeometry(layout, style, time).viewportHeight
          : layout.boxHeight;
        const height = Math.max(2, Math.ceil(viewportHeight + overflow * 2));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, width, height);
        ctx.save();
        ctx.translate(overflow, overflow);
        ctx.beginPath();
        // Keep the allocated paint margin inside the clip. Clipping to the
        // layout box here cuts off the outside half of glyph strokes (and
        // shadows) even though the canvas itself has enough padding.
        ctx.rect(-overflow, -overflow, width, viewportHeight + overflow * 2);
        ctx.clip();
        paintCaptionToContext(ctx, layout, style, time, scale);
        ctx.restore();
        return { canvas, layout, overflow, width, height };
      }
      function paintCaptionPreview(element, caption, options = {}) {
        if (!element) return null;
        if (!caption) {
          element.replaceChildren();
          if (videoKitCaptionOverlay) videoKitCaptionOverlay.hidden = true;
          captionPaintState = { key: "", layout: null, style: null, pad: 0, caption: null };
          return null;
        }
        const style = {...(state.captionStyle || {}),captionLines:state.captionLines};
        const time = previewSampleTime();
        if (window.ReelsCanvasRenderer) {
          let legacyCanvas = element.querySelector("canvas.caption-paint");
          if (!legacyCanvas) {
            element.replaceChildren();
            legacyCanvas = document.createElement("canvas");
            legacyCanvas.className = "caption-paint";
            element.appendChild(legacyCanvas);
          }
          legacyCanvas.getContext("2d")?.clearRect(0, 0, legacyCanvas.width, legacyCanvas.height);
          legacyCanvas.style.visibility = "hidden";
          paintVideoKitCaptionOverlay(element, caption, style, time);
          return legacyCanvas;
        }
        element.querySelector("canvas.caption-paint")?.style.setProperty("visibility", "");
        const paintCaption = style.captionMotion === "vertical-scroll" ? captionScrollDocument() : caption;
        const boxWidth = Number(state.captionTransform.width || state.width * 0.8);
        const key = captionPaintKey(paintCaption, style, boxWidth, 1);
        const relayout = captionPaintState.key !== key || !captionPaintState.layout;
        if (relayout) {
          const layout = layoutCaptionForCanvas(paintCaption, style, boxWidth, 1);
          const api = captionTextLayout();
          const pad =
            typeof api.captionPaintOverflow === "function"
              ? api.captionPaintOverflow(style, 1)
              : 8;
          captionPaintState = { key, layout, style, pad, caption: paintCaption };
        }
        const layout = captionPaintState.layout;
        const pad = captionPaintState.pad || 0;
        const width = Math.max(2, Math.ceil((layout?.boxWidth || 2) + pad * 2));
        const viewportHeight = style.captionMotion === "vertical-scroll" && layout?.lines?.length > 1
          ? captionScrollGeometry(layout, style, time).viewportHeight
          : (layout?.boxHeight || 2);
        const height = Math.max(2, Math.ceil(viewportHeight + pad * 2));
        let canvas = element.querySelector("canvas.caption-paint");
        if (!canvas) {
          element.replaceChildren();
          canvas = document.createElement("canvas");
          canvas.className = "caption-paint";
          element.appendChild(canvas);
        }
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, width, height);
        ctx.save();
        ctx.translate(pad, pad);
        ctx.beginPath();
        // The canvas has a paint pad specifically for glyph outlines. Include
        // that pad in the clip so strokes touching the layout edge stay whole.
        ctx.rect(-pad, -pad, width, viewportHeight + pad * 2);
        ctx.clip();
        paintCaptionToContext(ctx, layout, style, time, 1);
        ctx.restore();
        paintVideoKitCaptionOverlay(element, caption, style, time);
        const px = (($("frame")?.clientWidth) || state.width) / Math.max(1, state.width);
        canvas.style.width = `${width * px}px`;
        canvas.style.height = `${height * px}px`;
        return canvas;
      }
      let videoKitCaptionOverlay = null;
      function paintVideoKitCaptionOverlay(element, caption, style, time) {
        const enabled = !!window.ReelsCanvasRenderer && !!caption;
        if (!enabled) {
          if (videoKitCaptionOverlay) {
            videoKitCaptionOverlay.getContext("2d")?.clearRect(0, 0, videoKitCaptionOverlay.width, videoKitCaptionOverlay.height);
            videoKitCaptionOverlay.hidden = true;
          }
          if (element) element.style.opacity = "";
          return;
        }
        const frameW = Math.max(320, Math.round(Number(state.width) || 1080));
        const frameH = Math.max(320, Math.round(Number(state.height) || 1920));
        const layer = $("frame") || $("previewClipLayer");
        if (!videoKitCaptionOverlay) {
          videoKitCaptionOverlay = document.createElement("canvas");
          videoKitCaptionOverlay.className = "videokit-caption-overlay";
          Object.assign(videoKitCaptionOverlay.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
        }
        if (videoKitCaptionOverlay.parentElement !== layer) layer?.appendChild(videoKitCaptionOverlay);
        videoKitCaptionOverlay.hidden = false;
        videoKitCaptionOverlay.style.zIndex = String(Number(element?.style.zIndex || 10) + 1);
        videoKitCaptionOverlay.style.transform = "none";
        videoKitCaptionOverlay.style.transformOrigin = "center center";
        if (videoKitCaptionOverlay.width !== frameW || videoKitCaptionOverlay.height !== frameH) {
          videoKitCaptionOverlay.width = frameW;
          videoKitCaptionOverlay.height = frameH;
        }
        ensureCaptionFont(videoKitStyleForCaption(style, state));
        const renderer = new window.ReelsCanvasRenderer(videoKitCaptionOverlay);
        try {
          setVideoKitCaptionContext(renderer, state);
          paintCaptionFrame(caption, style, time, state.captionTransform.width, 1, null, state, {
            canvas: videoKitCaptionOverlay, renderer,
          });
          if (element) element.dataset.captionHeight = String(renderer.timelineCaptionHeight);
        } finally {
          renderer.dispose?.();
        }
        if (element) element.style.opacity = "";
      }
      window.previewCaptionTransformDuringDrag = ({ dx = 0, dy = 0, scale = 1 } = {}) => {
        if (!videoKitCaptionOverlay || videoKitCaptionOverlay.hidden) return;
        const frame = $("frame");
        const px = (frame?.clientWidth || state.width) / Math.max(1, Number(state.width || 1080));
        const py = (frame?.clientHeight || state.height) / Math.max(1, Number(state.height || 1920));
        videoKitCaptionOverlay.style.transformOrigin = "center center";
        videoKitCaptionOverlay.style.transform = `translate(${Number(dx || 0) * px}px, ${Number(dy || 0) * py}px) scale(${Math.max(0.01, Number(scale || 1))})`;
      };
      function renderCaptionWords(element, caption) {
        paintCaptionPreview(element, caption, { relayout: true });
      }
      function paintCaptionSnapshot(preview, host, pad = 22) {
        void host;
        void pad;
        const canvas = preview?.querySelector("canvas.caption-paint");
        if (!canvas || canvas.width < 2 || canvas.height < 2) return null;
        return { canvas, sx: 0, sy: 0, sw: canvas.width, sh: canvas.height };
      }
      function estimatedCaptionWordWidth(display) {
        const fontSize = Number(state.captionStyle.fontSize || 54),
          letterSpacing = Number(state.captionStyle.letterSpacing || 0),
          weight = Number(state.captionStyle.fontWeight || 400),
          stroke = Math.max(0, Number(state.captionStyle.stroke || 0)),
          weightScale = weight >= 800 ? 1.2 : weight >= 600 ? 1.1 : 1,
          text = String(display || "");
        let units = 0;
        for (const character of text) {
          if (/[MW@%#&]/.test(character)) units += 0.8;
          else if (/[—–―]/.test(character)) units += 0.72;
          else if (/[ilI1'`.,:;!|]/.test(character)) units += 0.36;
          else if (/[A-Z0-9]/.test(character)) units += 0.66;
          else units += 0.62;
        }
        return units * fontSize * weightScale + Math.max(0, text.length - 1) * letterSpacing + stroke * 2;
      }
      function estimatedCaptionLineWidth(displays) {
        const items = (displays || []).map((item) => String(item || "").trim()).filter(Boolean);
        if (!items.length) return 0;
        const fontSize = Number(state.captionStyle.fontSize || 54);
        const gap = Number(state.captionStyle.wordSpacing || 0) + fontSize * 0.52;
        const trailing = fontSize * 0.24;
        let width = 0;
        items.forEach((word, index) => {
          const wordWidth = estimatedCaptionWordWidth(word);
          width = index ? width + gap + wordWidth : wordWidth;
        });
        return width + trailing;
      }
      function captionTwoLineBreak(words, requestedWidth) {
        const breaks = captionLineBreaks(words, requestedWidth, 2);
        return breaks[0] ?? -1;
      }
      function captionLineBreaks(words, requestedWidth, lineMode) {
        if (!Array.isArray(words) || words.length < 2) return [];
        // Match the shared export layout: continue wrapping to the box width,
        // even when this needs more than the preferred line count.
        const canvas = Number(state.width || 1080);
        const box = Number(requestedWidth || state.captionTransform?.width || canvas * 0.8);
        const width = Math.max(160, Math.min(canvas, box));
        const displays = words.map((word) => word.display);
        if (estimatedCaptionLineWidth(displays) <= width) return [];
        const breaks = [];
        let lineStart = 0;
        for (let index = 0; index < words.length; index += 1) {
          const candidate = estimatedCaptionLineWidth(displays.slice(lineStart, index + 1));
          if (index > lineStart && candidate > width) {
            breaks.push(index);
            lineStart = index;
          }
        }
        return breaks;
      }
      function visualZ(key) {
        const index = state.trackOrder.indexOf(key);
        return Math.max(1, (state.trackOrder.length - index) * 10);
      }
      function updateSelectionBox() {
        const box = $("selectionBox"),
          frame = $("frame");
        if (state.selected.type === "compound") {
          const group = (state.compoundClips || []).find((item) => item.id === state.selected.id);
          const frameRect = frame.getBoundingClientRect();
          const visibleMember = (group?.members || []).some((member) => {
            if (!["videolayer", "image", "text", "caption"].includes(member.type)) return false;
            const object = timelineObjectFor(member.type, member.id);
            return object && state.currentTime >= Number(object.start || 0) && state.currentTime < Number(object.end || 0);
          });
          if (!group || !visibleMember || !frameRect.width || !frameRect.height) {
            box.classList.remove("on");
            syncCropHandles();
            return;
          }
          box.style.left = "0px";
          box.style.top = "0px";
          box.style.width = `${frame.clientWidth}px`;
          box.style.height = `${frame.clientHeight}px`;
          const transform = group.transform || {};
          const px = frame.clientWidth / Math.max(1, Number(state.width || 1080));
          const py = frame.clientHeight / Math.max(1, Number(state.height || 1920));
          box.style.transformOrigin = "center center";
          box.style.transform = `translate(${Number(transform.x || 0) * px}px,${Number(transform.y || 0) * py}px) rotate(${Number(transform.rotation || 0)}deg) scale(${Number(transform.scale || 1)})`;
          box.dataset.spliceTarget = "compound";
          box.classList.remove("text-width");
          box.classList.add("on");
          syncCropHandles();
          return;
        }
        let element = null;
        if (state.selected.type === "video") element = getActiveVideo();
        else if (state.selected.type === "caption")
          element = $("captionPreview");
        else if (state.selected.type === "review") element = $("reviewPreview");
        else
          element = frame.querySelector(
            `[data-type="${state.selected.type}"][data-id="${state.selected.id}"]`,
          );
        if (
          !element ||
          getComputedStyle(element).display === "none" ||
          getComputedStyle(element).visibility === "hidden"
        ) {
          box.classList.remove("on");
          syncCropHandles();
          return;
        }
        let spliceTarget = null;
        if (state.selected.type === "video") {
          const clip = activeMainVideoClip();
          if (clip) spliceTarget = { type: "main", clip, settings: mainVideoSettings(clip), media: state.video };
        } else if (state.selected.type === "videolayer") {
          const clip = currentObject();
          if (clip) spliceTarget = { type: "layer", clip, settings: clip, media: clip };
        } else if (state.selected.type === "image") {
          const clip = currentObject();
          if (clip && window.spliceRegionForExport?.({ type: "layer", clip, settings: clip, media: clip }))
            spliceTarget = { type: "layer", clip, settings: clip, media: clip };
        }
        const spliceMode = spliceTarget && window.spliceSelectionMode?.(spliceTarget);
        const spliceBounds = spliceMode === "frame" && spliceTarget && window.spliceSelectionBounds?.(spliceTarget);
        if (spliceBounds) {
          const frameWidth = frame.clientWidth || 1, frameHeight = frame.clientHeight || 1;
          box.style.left = `${spliceBounds.x * frameWidth}px`;
          box.style.top = `${spliceBounds.y * frameHeight}px`;
          box.style.width = `${spliceBounds.w * frameWidth}px`;
          box.style.height = `${spliceBounds.h * frameHeight}px`;
          box.style.transform = "none";
          box.style.transformOrigin = "center center";
          box.dataset.spliceTarget = "frame";
          box.classList.remove("text-width");
          box.classList.add("on");
          syncCropHandles();
          return;
        }
        if (spliceMode === "content") {
          const frameRect = frame.getBoundingClientRect(), elementRect = element.getBoundingClientRect();
          const scaleX = frameRect.width / Math.max(1, frame.clientWidth);
          const scaleY = frameRect.height / Math.max(1, frame.clientHeight);
          box.style.left = `${(elementRect.left - frameRect.left) / Math.max(.001, scaleX)}px`;
          box.style.top = `${(elementRect.top - frameRect.top) / Math.max(.001, scaleY)}px`;
          box.style.width = `${elementRect.width / Math.max(.001, scaleX)}px`;
          box.style.height = `${elementRect.height / Math.max(.001, scaleY)}px`;
          box.style.transform = "none";
          box.style.transformOrigin = "center center";
          box.dataset.spliceTarget = "content";
          box.classList.remove("text-width");
          box.classList.add("on");
          syncCropHandles();
          return;
        }
        delete box.dataset.spliceTarget;
        box.style.left = `${element.offsetLeft}px`;
        box.style.top = `${element.offsetTop}px`;
        box.style.width = `${element.offsetWidth}px`;
        box.style.height = `${element.offsetHeight}px`;
        box.style.transform = element.style.transform || "none";
        box.style.transformOrigin = getComputedStyle(element).transformOrigin || "center center";
        box.classList.toggle(
          "text-width",
          state.selected.type === "caption" || state.selected.type === "text",
        );
        box.classList.add("on");
        syncCropHandles();
      }
      window.updateSelectionBox = updateSelectionBox;
      function captionRasterOverlayOffset(frameW, frameH, x, y, w, h) {
        return {
          x: Number(x || 0) - (Number(frameW || 0) - Number(w || 0)) / 2,
          y: Number(y || 0) - (Number(frameH || 0) - Number(h || 0)) / 2,
        };
      }
      async function sendLiveCaptionFrames(jobId, source, fps, duration, signal) {
        const {width,height}=source;
        const captions=timelineCaptionDisplayCues(source).filter(c=>c.text?.trim() && source.trackVisibility?.[c.trackId || "caption"]!==false)
          .sort((a,b)=>a.start-b.start);
        const canvas=document.createElement("canvas");
        canvas.width=width;canvas.height=height;
        const ctx=canvas.getContext("2d",{willReadFrequently:true});
        const renderer=new window.ReelsCanvasRenderer(canvas);
        setVideoKitCaptionContext(renderer,source);
        const style={...source.captionStyle,captionLines:source.captionLines};
        const prepared = prepareTimelineCaptionLayout(style, width, height, source);
        const blank=new Uint8Array(width*height*4);
        const url="/live-caption/"+jobId+"/";
        try {
          for(let i=0,j=0;i<Math.ceil(duration*fps);i++){
            signal.throwIfAborted();
            const time=i/fps;
            while(j+1<captions.length && captions[j+1].start<=time)j++;
            const caption=captions[j];
            let frame=blank;
            if(caption && caption.start<=time && time<caption.end){
              paintCaptionFrame(caption,style,time,width*.8,1,null,source,{canvas,renderer,prepared});
              frame=ctx.getImageData(0,0,width,height).data;
            }
            let response;
            for(let attempt=0;attempt<120;attempt++){
              response=await fetch(url+i,{method:"POST",body:frame,signal});
              if(response.status!==409 || i!==0)break;
              await new Promise(resolve=>setTimeout(resolve,100));
            }
            if(!response.ok)throw Error("发送字幕帧失败 "+response.status);
          }
          await fetch(url+"end",{method:"POST",signal});
        } finally {renderer.dispose?.();}
      }
      async function streamCaptionOverlay(source, signal) {
        const captions = timelineCaptionDisplayCues(source).filter(c => c.text?.trim() && source.trackVisibility?.[c.trackId || "caption"] !== false)
          .sort((a,b) => a.start-b.start);
        if (!captions.length) return {images:[]};
        if (!window.ReelsCanvasRenderer || captions.some(c => c.compoundId))
          return rasterizeCaptionsForExport(null,source);
        if (captions.some((c,i) => i && c.start < captions[i-1].end)) {
          return rasterizeCaptionsForExport(null,source,signal,true);
        }
        const width = source.width, height = source.height, fps = Number(source.video?.frameRate || 30);
        const style = {...source.captionStyle,captionLines:source.captionLines};
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext("2d",{willReadFrequently:true});
        const renderer = new window.ReelsCanvasRenderer(canvas);
        const transform = source.captionTransform || {};
        const scroll = style.captionMotion === "vertical-scroll" ? captionScrollDocument() : null;
        setVideoKitCaptionContext(renderer,source);
        let session;
        try {
          session = await nativeCall("openCaptionStream",{width,height,fps});
          const end = captions[captions.length-1].end;
          for (let index=0, current=0; index < Math.ceil(end*fps); index++) {
            signal.throwIfAborted();
            const time=index/fps;
            while(current<captions.length && time>=captions[current].end) current++;
            ctx.clearRect(0,0,width,height);
            if (current<captions.length && time>=captions[current].start) {
              const shot=paintCaptionFrame(captions[current],style,time,transform.width || width*.8,transform.scale || 1,scroll,source,{canvas,renderer});
              if (shot?.canvas !== canvas) return await rasterizeCaptionsForExport(null,source);
            }
            const response=await fetch('/caption-frame/'+session.id+'/'+index,{method:'POST',body:ctx.getImageData(0,0,width,height).data.buffer,signal});
            if (!response.ok) throw Error('字幕帧写入失败');
          }
          const path=await nativeCall("closeCaptionStream",session.id,false);
          const directory=session.directory;
          session=null;
          return {directory,images:[{path,start:0,end,pixelExact:true,fullFrame:true,trackId:"caption",_clipAssistantCaptionRaster:true,_clipAssistantCaptionMovie:true}]};
        } catch(error) {
          signal.throwIfAborted();
          return await rasterizeCaptionsForExport(null,source);
        } finally {
          if(session) await nativeCall("closeCaptionStream",session.id,true).catch(()=>{});
          renderer.dispose?.();
        }
      }
      const captionExportRasterCache = new Map();
      function rasterizeCaptionsForExport(onlyTime = null, sourceState = state, signal, packed=false, outputFps) {
        const snapshot=JSON.parse(JSON.stringify(Object.fromEntries(
          ['projectId','width','height','captionLines','captionStyle','captionTransform','captions','trackVisibility','timelineFrameRate','script','manuscriptLanguage']
            .map(key=>[key,sourceState[key]]))));
        snapshot.trackVisibility ||= {};
        snapshot.captionTransform ||= {};
        snapshot.captionStyle ||= {};
        // Each export owns an immutable project snapshot and private canvases.
        // A global promise chain serialized four-project exports and left the
        // UI looking idle while every project's animated caption frames waited.
        return rasterizeCaptionSnapshot(onlyTime,snapshot,signal,packed,outputFps);
      }
      async function rasterizeCaptionSnapshot(onlyTime, sourceState, signal, packed, outputFps) {
        const captions = timelineCaptionDisplayCues(sourceState).filter(
          (item) =>
            String(item.text || "").trim() &&
            sourceState.trackVisibility[item.trackId || "caption"] !== false,
        );
        if (!captions.length) return { images: [], directory: "" };
        if (window.ReelsCanvasRenderer) {
          await ensureCaptionFont(videoKitStyleForCaption(sourceState.captionStyle, sourceState));
          signal?.throwIfAborted();
        }
        const fps = Number(outputFps) || Number(sourceState.timelineFrameRate) || 30;
        const cacheKey=JSON.stringify([!!packed,onlyTime,fps,sourceState.projectId,sourceState.width,sourceState.height,
          sourceState.captionLines,sourceState.captionStyle,sourceState.captionTransform,sourceState.script,sourceState.manuscriptLanguage,captions]);
        const cached=captionExportRasterCache.get(cacheKey);
        if(cached){
          const availability=await nativeCall('assetAvailability',cached.images.map(image=>image.path));
          const available=new Set(availability.filter(item=>item.exists).map(item=>item.path));
          if(cached.images.every(image=>available.has(image.path)))
            return {directory:cached.directory,images:cached.images.map(image=>({...image}))};
          captionExportRasterCache.delete(cacheKey);
        }
        const frameW = Math.round(sourceState.width || 1080);
        const frameH = Math.round(sourceState.height || 1920);
        const directory = await nativeCall("createCaptionRasterDir");
        const style = {...(sourceState.captionStyle || {}),captionLines:sourceState.captionLines};
        const scale = Math.max(0.2, Number(sourceState.captionTransform.scale || 1));
        const boxWidth = Number(sourceState.captionTransform.width || frameW * 0.8);
        const shiftX = Number(sourceState.captionTransform.x || 0);
        const shiftY = Number(sourceState.captionTransform.y || 0);
        const api = captionTextLayout();
        const highlightOn =
          (style.highlightEnabled !== false && style.keywordMode !== true) ||
          style.captionMotion === "vertical-scroll";
        const scrollDocument = style.captionMotion === "vertical-scroll" ? withIsolatedProjectMatchState(sourceState,()=>captionScrollDocument()) : null;
        const prepared = window.ReelsCanvasRenderer ? prepareTimelineCaptionLayout(style, frameW, frameH, sourceState) : null;
        const rendererStyle = prepared?.source || videoKitStyleForCaption(style, sourceState);
        const captionSegments = caption => prepared
          ? prepared.pages(caption).flatMap(page => api.captionHighlightSegments(page, highlightOn))
          : api.captionHighlightSegments(caption, highlightOn);
        const animation = String(rendererStyle.anim_in_type || "none").toLowerCase();
        // Imported presets may animate through renderer flags as well as the
        // named entrance and exit. Sample them for the full caption lifetime.
        const reusableStaticSegments = !style.sourceVideoKitStyle &&
          style.captionMotion !== "vertical-scroll" && !rendererStyle.scrolling_mode &&
          (!rendererStyle.anim_out_type || rendererStyle.anim_out_type === "none") &&
          ["none", "fade"].includes(animation);
        const rasterSamples = (caption, start, end) => {
          if (onlyTime != null) return [[onlyTime, end]];
          const first = Math.ceil(start * fps - 1e-7);
          const stop = Math.ceil(end * fps - 1e-7);
          if (stop <= first) return [];
          if (!reusableStaticSegments) {
            return Array.from({ length: stop - first }, (_, index) =>
              [(first + index) / fps, (first + index + 1) / fps]);
          }
          const pages = prepared?.pages(caption);
          const page = pages?.findLast(page => page.start <= start + 0.00051);
          const cueStart = page?.start ?? Number(caption.start ?? start);
          const continues = rendererStyle.timeline_stable_baseline && (caption.timelineContinues || (page && page !== pages[0]));
          const fadeEnd = animation === "fade" && !continues ? cueStart + (Number(rendererStyle.anim_in_duration) || 0.3) : start;
          const animatedStop = Math.min(stop, Math.max(first, Math.ceil(fadeEnd * fps - 1e-7)));
          const samples = [];
          for (let frame = first; frame < animatedStop; frame++)
            samples.push([frame / fps, (frame + 1) / fps]);
          if (animatedStop < stop) samples.push([animatedStop / fps, stop / fps]);
          return samples;
        };
        let plannedFrames = 0;
        for (const caption of captions) {
          const segments = typeof api.captionHighlightSegments === "function"
            ? captionSegments(caption)
            : [{ start: Number(caption.start || 0), end: Number(caption.end || 0) }];
          for (const segment of segments) {
            const start = Number(segment.start || 0), end = Number(segment.end || start);
            if (end > start && (onlyTime == null || (onlyTime >= start && onlyTime < end)))
              plannedFrames += rasterSamples(caption, start, end).length;
          }
        }
        const images = [];
        const frame = document.createElement("canvas");
        frame.width = frameW; frame.height = frameH;
        const captionCanvas = window.ReelsCanvasRenderer ? document.createElement("canvas") : null;
        let reusableCaptionRenderer = null;
        if (captionCanvas) {
          captionCanvas.width = frameW;
          captionCanvas.height = frameH;
          const renderer = new window.ReelsCanvasRenderer(captionCanvas);
          setVideoKitCaptionContext(renderer, sourceState);
          reusableCaptionRenderer = { canvas: captionCanvas, renderer, prepared };
        }
        // These pop/fade effects and the velvet brush paint around the
        // subtitle's anchor. Full-screen and customized effects keep their
        // full canvas.
        const velvetPreset = videoKitMigratedCaptionPresets.find(
          preset => preset.style.sourceVideoKitId === "sub-248"
        )?.style.sourceVideoKitStyle;
        const boundedVelvet = !!velvetPreset && style.sourceVideoKitId === "sub-248" &&
          Object.keys(rendererStyle).every(key =>
            ["pos_x", "pos_y", "timeline_wrap_width", "wrap_width_percent", "auto_wrap",
              "balanced_two_line_wrap", "max_words_per_line", "font_family", "font_weight",
              "color_text", "color_high", "border_width", "fontsize"].includes(key) ||
            Object.is(rendererStyle[key], velvetPreset[key]));
        const useCaptionBand = !!prepared && !packed && (reusableStaticSegments || boundedVelvet) &&
          !captions.some(caption => caption.compoundId);
        let bandTop = 0, bandHeight = frameH;
        if (useCaptionBand) {
          const stroke = Math.max(0, Number(rendererStyle.border_width || 0));
          const halo = Math.max(0, Number(rendererStyle.shadow_blur || 0)) * 4 +
            Math.abs(Number(rendererStyle.shadow_offset_y || 0));
          const halfHeight = Math.ceil((Number(rendererStyle.fontsize || 64) * (boundedVelvet ? 1.85 : 2.5) +
            Math.max(0, Number(rendererStyle.box_padding_y || 0)) + stroke * 3 + halo + 16) * scale);
          const center = frameH / 2 + prepared.dy;
          bandTop = Math.max(0, Math.floor((center - halfHeight) / 2) * 2);
          const bandBottom = Math.min(frameH, Math.ceil((center + halfHeight) / 2) * 2);
          if (bandBottom > bandTop && bandBottom - bandTop < frameH * 0.85) {
            bandHeight = bandBottom - bandTop;
          } else {
            bandTop = 0;
          }
        }
        const cropped = bandHeight < frameH;
        frame.height = bandHeight;
        const ctx = frame.getContext("2d");
        if (cropped) ctx.globalCompositeOperation = "copy";
        let serial = 0, pendingBytes = 0, completedFrames = 0, lastProgressAt = 0;
        const pending = [];
        const repeated = [];
        let previousRaster; 
        const flush = async () => {
          if(!pending.length)return;
          const batch=pending.splice(0);pendingBytes=0;
          if (packed) {
            const blobs=await Promise.all(batch.map(item=>item.input));
            const sizes=new Uint32Array(blobs.map(blob=>blob.size));
            const id=directory.split(/[\\/]/).pop().slice("caption-raster-".length);
            const response=await fetch("/caption-packets/"+id,{method:"POST",body:new Blob([sizes,...blobs]),headers:{"X-Frame-Count":String(batch.length)},signal});
            if(!response.ok)throw Error("透明字幕批次写入失败");
            const offsets=await response.json();
            batch.forEach((item,i)=>{item.image.offset=offsets[i];item.image.size=sizes[i];});
            return;
          }
          const paths=await nativeCall('writeCaptionRasters',batch.map(item=>item.input));
          if(!Array.isArray(paths)||paths.length!==batch.length)throw Error('字幕图片批次写入不完整');
          batch.forEach((item,index)=>item.image.path=paths[index]);
        };
        const encodes = [];
        function encodeCaptionPng(canvas) {
          if (typeof canvas.toBlob !== "function") {
            return Promise.resolve(canvas.toDataURL("image/png"));
          }
          return new Promise(resolve => canvas.toBlob(resolve, "image/png")).then(blob => {
            if (!blob) return null;
            if (packed) return blob;
            return new Promise(resolve => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = () => resolve(null);
              reader.readAsDataURL(blob);
            });
          });
        }
        async function drainEncodes() {
          if (!encodes.length) return;
          const batch = encodes.splice(0);
          const results = await Promise.all(batch.map(item => item.encoding));
          for (const [index, bytes] of results.entries()) {
            signal?.throwIfAborted();
            if (!bytes) throw Error("字幕图片编码失败");
            const image = batch[index].image;
            const length = typeof bytes === "string" ? bytes.length : bytes.size;
            const sameRaster = !packed && previousRaster?.dataUrl === bytes;
            if (sameRaster && previousRaster.image.compoundId === image.compoundId &&
                Math.abs(previousRaster.image.end - image.start) < 1e-6) {
              previousRaster.image.end = image.end;
            } else {
              images.push(image);
              if (sameRaster) {
                repeated.push([image, previousRaster.image]);
              } else {
                if (pending.length >= 12 || pendingBytes + length > 16 * 1024 * 1024) await flush();
                const input = packed
                  ? typeof bytes === "string" ? new Blob([Uint8Array.from(atob(bytes.slice(22)), char => char.charCodeAt(0))]) : bytes
                  : {directory, name:`c${serial++}.png`, dataUrl:bytes};
                pending.push({input,image});
                pendingBytes += length;
                if (!packed) previousRaster = {dataUrl:bytes,image};
              }
            }
            completedFrames++;
          }
          if (typeof window.onCaptionRasterProgress === "function" &&
              (completedFrames === plannedFrames || Date.now() - lastProgressAt > 250)) {
            lastProgressAt = Date.now();
            window.onCaptionRasterProgress(sourceState.projectId, completedFrames, plannedFrames);
          }
          if (pending.length >= 12) await flush();
        }
        try {
          for (const caption of captions) {
            const segments =
              typeof api.captionHighlightSegments === "function"
                ? captionSegments(caption)
                : [{ start: Number(caption.start || 0), end: Number(caption.end || 0) }];
            for (const segment of segments) {
              const start = Number(segment.start || 0);
              const end = Number(segment.end || start);
              if (end <= start || (onlyTime != null && !(onlyTime >= start && onlyTime < end))) continue;
              const samples = rasterSamples(caption, start, end);
              for (const [sampleTime, sampleEnd] of samples) {
                signal?.throwIfAborted();
                const shot = paintCaptionFrame(caption, style, sampleTime, boxWidth, scale, scrollDocument, sourceState, reusableCaptionRenderer);
                if (!shot?.canvas) continue;
                if (cropped) {
                  ctx.drawImage(shot.canvas, 0, bandTop, frameW, bandHeight, 0, 0, frameW, bandHeight);
                } else if (!shot.videoKitFullFrame) {
                  ctx.clearRect(0, 0, frameW, frameH);
                  ctx.drawImage(shot.canvas,
                    frameW / 2 + shiftX - shot.width / 2,
                    frameH / 2 + shiftY - shot.height / 2);
                }
                const image={
                  path: "",
                  start: sampleTime,
                  end: sampleEnd,
                  x: 0,
                  y: cropped ? bandTop + (bandHeight - frameH) / 2 : 0,
                  pixelExact: true,
                  fullFrame: !cropped,
                  sourceWidth: frameW,
                  sourceHeight: bandHeight,
                  ...(cropped ? { _clipAssistantCaptionBand: true } : {}),
                  opacity: 1,
                  _clipAssistantCaptionRaster: true,
                  trackId: "caption",
                  compoundId: caption.compoundId || "",
                  compoundStackOrder: Number(caption.compoundStackOrder || 0),
                };
                const encoding = encodeCaptionPng(shot.videoKitFullFrame && !cropped ? shot.canvas : frame);
                encodes.push({ image, encoding });
                if (encodes.length === 8) await drainEncodes();
              }
            }
          }
          await drainEncodes();
          await flush();
          for (const [image, original] of repeated) image.path=original.path;
          if (packed && images.length) {
            signal.throwIfAborted();
            ctx.clearRect(0,0,frameW,frameH);
            const samples=images.map(({offset,size,start,end})=>({offset,size,start,end}));
            const path=await nativeCall("packCaptionOverlay",{directory,samples,blank:frame.toDataURL()});
            images.splice(0,images.length,{path,start:0,end:samples.reduce((n,s)=>Math.max(n,s.end),0)+1,pixelExact:true,fullFrame:true,trackId:"caption",_clipAssistantCaptionRaster:true,_clipAssistantCaptionMovie:true});
          }
        } catch (error) {
          if (packed) await nativeCall("discardCaptionPackets",directory).catch(()=>{});
          throw error;
        } finally {
          reusableCaptionRenderer?.renderer.dispose?.();
          if (captionCanvas) { captionCanvas.width = 0; captionCanvas.height = 0; }
        }
        captionExportRasterCache.set(cacheKey,{directory,images:images.map(image=>({...image}))});
        while(captionExportRasterCache.size>8)captionExportRasterCache.delete(captionExportRasterCache.keys().next().value);
        return { images, directory };
      }
      function applyTextBoxWidth(element, width, px = 1) {
        if (!element) return;
        const resolved = clamp(Number(width) || Number(state.width || 1080) * 0.8, 160, Number(state.width || 1080) * 1.5);
        element.style.width = `${resolved * px}px`;
        element.style.maxWidth = "none";
        element.style.boxSizing = "border-box";
        element.style.whiteSpace = "normal";
        element.style.overflow = "visible";
        element.style.overflowWrap = "normal";
        element.style.wordBreak = "normal";
      }
      function minimumTwoLineTextWidth(element, px = 1) {
        if (!element) return 160;
        const words = element.textContent.trim().split(/\s+/).filter(Boolean);
        if (!words.length) return 160;
        const gap = Number(state.captionStyle.fontSize || 54) * 0.28,
          widths = words.map(estimatedCaptionWordWidth),
          total = widths.reduce((sum, value) => sum + value, 0) + gap * (words.length - 1),
          longest = Math.max(...widths),
          padding = Number(state.captionStyle.backgroundWidth || 14) * 2;
        void px;
        return clamp(Math.max(longest + padding, total / 2 + padding), 160, state.width * 1.5);
      }
      function applyTextStyle(el, s, px = 1) {
        const content = el.querySelector(".textstyle-content") || el,
          backgroundMode = s.backgroundMode || "block",
          backgroundColor = s.backgroundEnabled
            ? hexAlpha(s.background || "#000", s.backgroundOpacity ?? 0.7)
            : "transparent",
          widthPad = Number(s.backgroundWidth ?? s.padding ?? 14) * px,
          heightPad = Number(s.backgroundHeight ?? s.padding ?? 14) * px,
          shadowStrength = clamp(Number(s.shadow ?? 0), 0, 10),
          shadowDistance = Number(s.shadowDistance ?? 0),
          shadowAngle = (Number(s.shadowAngle ?? 45) * Math.PI) / 180,
          shadowX = Math.cos(shadowAngle) * shadowDistance * px,
          shadowY = Math.sin(shadowAngle) * shadowDistance * px;
        el.style.fontFamily = `'${s.fontFamily || "Helvetica"}',sans-serif`;
        el.style.fontSize = `${Math.max(8, (s.fontSize || 54) * px)}px`;
        el.style.fontWeight = s.fontWeight || 700;
        el.style.fontStyle = s.fontItalic ? "italic" : "normal";
        el.style.textDecoration = s.fontUnderline ? "underline" : "none";
        el.style.textTransform =
          s.textCase === "upper"
            ? "uppercase"
            : s.textCase === "lower"
              ? "lowercase"
              : s.textCase === "title"
                ? "capitalize"
                : "none";
        el.style.letterSpacing = `${Number(s.letterSpacing || 0) * px}px`;
        el.style.wordSpacing = `${Number(s.wordSpacing || 0) * px}px`;
        el.style.lineHeight = String(Number(s.lineHeight || 1.15));
        el.style.whiteSpace = "normal";
        el.style.textAlign = s.textAlign || "center";
        el.style.color = s.color || "#fff";
        el.style.setProperty("--active", s.highlight || s.highlightColor || "#ffd21f");
        el.classList.toggle("no-highlight", s.highlightEnabled === false);
        // CSS strokes are geometrically centred on the glyph.  Painting the
        // fill after a stroke that is twice as wide hides the inner half and
        // leaves the requested width entirely outside the character.
        el.style.webkitTextStroke = `${Math.max(0, Number(s.stroke || 0)) * px * 2}px ${s.strokeColor || "#000"}`;
        el.style.paintOrder = "stroke fill";
        const shadows = [];
        const shadowOpacity = clamp(Number(s.shadowOpacity ?? 0.8), 0, 1);
        const shadowBlur = Math.max(0, Number(s.shadowBlur ?? 0));
        if (shadowStrength > 0.001 && shadowOpacity > 0.001) {
          const effectiveOpacity = shadowOpacity * (0.18 + 0.82 * (shadowStrength / 10));
          const effectiveBlur = Math.max(0.1, shadowBlur * px * (0.55 + shadowStrength * 0.07));
          shadows.push(`${shadowX.toFixed(2)}px ${shadowY.toFixed(2)}px ${effectiveBlur.toFixed(2)}px ${hexAlpha(s.shadowColor || "#000000", effectiveOpacity)}`);
        }
        const glowRadius = Math.max(0, Number(s.glow || 0)) * px;
        if (glowRadius > 0.1) {
          const glowColor = s.glowColor || s.color || "#ffffff";
          shadows.push(`0 0 ${(glowRadius * 0.38).toFixed(2)}px ${hexAlpha(glowColor, 0.78)}`);
          shadows.push(`0 0 ${(glowRadius * 0.82).toFixed(2)}px ${hexAlpha(glowColor, 0.48)}`);
          shadows.push(`0 0 ${(glowRadius * 1.55).toFixed(2)}px ${hexAlpha(glowColor, 0.23)}`);
        }
        const fitText = s.backgroundFitText !== false;
        el.style.textShadow = shadows.join(",");
        el.style.background =
          s.backgroundEnabled && backgroundMode === "block" && !fitText
            ? backgroundColor
            : "transparent";
        el.style.padding =
          s.backgroundEnabled && backgroundMode === "block" && !fitText
            ? `${heightPad}px ${widthPad}px`
            : "0";
        el.style.borderRadius =
          s.backgroundEnabled && backgroundMode === "block" && !fitText
            ? `${(s.radius || 0) * px}px`
            : "0";
        el.style.boxShadow = "none";
        content.classList.toggle(
          "line-background",
          !!s.backgroundEnabled && backgroundMode === "line",
        );
        content.classList.toggle(
          "block-fit-background",
          !!s.backgroundEnabled && backgroundMode === "block" && fitText,
        );
        const useContentBg =
          (s.backgroundEnabled && backgroundMode === "block" && fitText) ||
          (s.backgroundEnabled && backgroundMode === "line");
        content.style.background = useContentBg ? backgroundColor : "transparent";
        content.style.padding = useContentBg ? `${heightPad}px ${widthPad}px` : "0";
        content.style.borderRadius = useContentBg ? `${(s.radius || 0) * px}px` : "0";
        content.style.position = "relative";
        content.style.left = s.backgroundEnabled
          ? `${Number(s.backgroundX || 0) * px}px`
          : "0";
        content.style.top = s.backgroundEnabled
          ? `${Number(s.backgroundY || 0) * px}px`
          : "0";
        content.style.boxShadow = "none";
      }
      function hexAlpha(hex, a) {
        const h = String(hex).replace("#", "");
        const n = parseInt(
          h.length === 3
            ? h
                .split("")
                .map((x) => x + x)
                .join("")
            : h,
          16,
        );
        return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
      }
      
