(() => {
  const LOADED_KEY = Symbol.for("x-bilingual.loaded");
  if (globalThis[LOADED_KEY]) return;
  globalThis[LOADED_KEY] = true;

  const MSG_SOURCE = "x-bilingual-ext";
  const DIVIDER_CLASS = "x-bilingual-divider";
  const COLLAPSE_CLASS = "x-bilingual-collapse";
  const INTERLEAVED_CLASS = "x-bilingual-interleaved";
  const PAIR_CLASS = "x-bilingual-pair";
  const PARA_CLASS = "x-bilingual-para";
  const FOOTER_CLASS = "x-bilingual-interleaved-footer";
  const HIDDEN_ATTR = "data-xb-hidden";

  const BLANK_LINE_RE = /(\r?\n[ \t]*\r?\n+)/;
  const BLOCK_TAGS = new Set([
    "P",
    "DIV",
    "LI",
    "BLOCKQUOTE",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "PRE",
    "UL",
    "OL",
  ]);
  const ATOMIC_TAGS = new Set(["IMG", "SVG", "VIDEO", "AUDIO", "INPUT"]);

  const state = {
    config: {
      enabled: true,
      layout: "interleaved", // "interleaved" | "stacked"
      order: "orig-first", // "orig-first" | "trans-first"
      showDivider: false, // 仅上下结构生效
    },
    labels: {
      collapse: "Show less",
    },
    rafPending: false,
    origLFn: null,
    wrappedLFn: null,
    relayEnv: null,
    flippingTransIds: new Set(),
    patchedTargets: new Map(), // transDataID -> { fiber, env }
  };

  function applyConfigVars() {
    const show =
      state.config.enabled &&
      state.config.layout === "stacked" &&
      Boolean(state.config.showDivider);
    document.documentElement.dataset.xBilingualDivider = show ? "on" : "off";
  }

  function getReactFiber(el) {
    for (const key in el) {
      if (
        key.startsWith("__reactFiber$") ||
        key.startsWith("__reactInternalInstance$")
      ) {
        return el[key];
      }
    }
    return null;
  }

  function readRelayRef(fiber) {
    let env = null;
    let dataID = null;
    for (let ms = fiber.memoizedState, i = 0; ms && i < 16; ms = ms.next, i++) {
      const cur = ms.memoizedState && ms.memoizedState.current;
      if (!cur || typeof cur !== "object") continue;
      if (!dataID && typeof cur.dataID === "string") dataID = cur.dataID;
      if (!env && typeof cur.environment?.getStore === "function") {
        env = cur.environment;
      }
      if (env && dataID) break;
    }
    return { env, dataID };
  }

  function findTranslationFiber(el) {
    let f = getReactFiber(el);
    for (let depth = 0; f && depth < 24; f = f.return, depth++) {
      const p = f.memoizedProps;
      if (p && typeof p === "object" && "renderTranslation" in p && "response" in p) {
        return f;
      }
    }
    return null;
  }

  function setBoolField(env, dataID, field, value) {
    if (!env || !dataID) return false;
    const updater = (proxyStore) => {
      proxyStore.get(dataID)?.setValue?.(Boolean(value), field);
    };
    try {
      if (typeof env.commitLocalUpdate === "function") {
        env.commitLocalUpdate(updater);
        return true;
      }
      const pq = env._publishQueue;
      if (typeof pq?.commitUpdate === "function" && typeof pq?.run === "function") {
        pq.commitUpdate(updater);
        pq.run();
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  function triggerRerender(env, transDataID) {
    if (!env || !transDataID || state.flippingTransIds.has(transDataID)) return;
    const rec = env.getStore?.()?.getSource?.()?.get?.(transDataID);
    if (!rec) return;

    const originalVal = rec.is_showing_original === true;
    state.flippingTransIds.add(transDataID);
    setBoolField(env, transDataID, "is_showing_original", !originalVal);

    window.setTimeout(() => {
      try {
        setBoolField(env, transDataID, "is_showing_original", originalVal);
      } finally {
        state.flippingTransIds.delete(transDataID);
        if (state.config.enabled) scheduleScan();
      }
    }, 0);
  }

  function resolveRecord(store, refOrObj) {
    if (!store || !refOrObj || typeof refOrObj !== "object") return null;
    return typeof refOrObj.__ref === "string"
      ? store.get(refOrObj.__ref) || null
      : refOrObj;
  }

  function isExpandedLongTweet(env, origRef) {
    if (!env || !origRef) return false;
    const store = env.getStore?.()?.getSource?.();
    const twRec = store?.get?.(origRef);
    if (!twRec || twRec.is_text_expanded !== true) return false;

    const noteTweet = resolveRecord(store, twRec.note_tweet);
    const noteResults = resolveRecord(store, noteTweet?.note_tweet_results);
    const noteResult = resolveRecord(store, noteResults?.result);
    const details = resolveRecord(store, twRec.details);
    return Boolean(noteResult?.text && typeof details?.full_text === "string");
  }

  function makeElement(templateEl, type, key, props) {
    return { $$typeof: templateEl.$$typeof, type, key, ref: null, props };
  }

  function getWrappedComponent(origL) {
    if (state.origLFn === origL && state.wrappedLFn) return state.wrappedLFn;

    state.origLFn = origL;
    const wrappedL = function XbTranslatedWrapper(props) {
      const out = origL(props);
      if (!state.config.enabled) return out;
      const children = out?.props?.children;
      if (!Array.isArray(children) || children.length < 2) return out;

      const [bar, body] = children;
      const origEl = props?.children;
      // 用户主动切到 X 原生「显示原文」时只保留一份原文
      if (!body || !origEl || body === origEl) return out;

      const origRef = origEl.props?.tweet?.__id;
      const env = state.relayEnv;
      const collapseBtn = isExpandedLongTweet(env, origRef)
        ? makeElement(out, "button", "xb-collapse", {
            type: "button",
            className: `${COLLAPSE_CLASS} text-subtext2 font-normal text-brand hover:underline`,
            onClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              setBoolField(env, origRef, "is_text_expanded", false);
            },
            children: state.labels.collapse,
          })
        : null;

      const order = state.config.order === "trans-first" ? "trans-first" : "orig-first";
      const divider = makeElement(out, "div", "xb-divider", {
        className: DIVIDER_CLASS,
        "data-xb-order": order,
        "aria-hidden": collapseBtn ? undefined : "true",
        children: collapseBtn ? [collapseBtn] : [],
      });

      const origSlot = makeElement(out, out.type, "xb-orig", { children: origEl });
      const transSlot = makeElement(out, out.type, "xb-trans", { children: body });
      const ordered =
        order === "trans-first"
          ? [bar, transSlot, divider, origSlot]
          : [bar, origSlot, divider, transSlot];

      return makeElement(out, out.type, out.key, { children: ordered });
    };

    try {
      Object.defineProperty(wrappedL, "name", {
        value: origL.name || "l",
        configurable: true,
      });
    } catch {
      // ignore
    }
    state.wrappedLFn = wrappedL;
    return wrappedL;
  }

  // ==================== 段落交叉重排（按空行 \n\n 无损切分 DOM） ====================

  function cloneAtomWithEvents(node) {
    const tag = node.tagName.toUpperCase();
    const clone = node.cloneNode(true);
    clone.removeAttribute?.("id");
    clone.querySelectorAll?.("[id]").forEach((el) => el.removeAttribute("id"));

    if (tag === "BUTTON") {
      clone.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        node.click();
      });
    } else if (tag === "A") {
      clone.addEventListener("click", (e) => {
        e.stopPropagation();
      });
    }
    return clone;
  }

  function isMeaningfulFragment(frag) {
    return (
      (frag.textContent || "").trim().length > 0 ||
      Boolean(frag.querySelector?.("img, svg, video, audio, button, a"))
    );
  }

  function trimParagraphWhitespace(frag) {
    const trimEdge = (fromStart) => {
      let cur = fromStart ? frag.firstChild : frag.lastChild;
      while (cur) {
        if (cur.nodeType === 3) {
          const next = fromStart
            ? cur.textContent.replace(/^[ \t\r\n]+/, "")
            : cur.textContent.replace(/[ \t\r\n]+$/, "");
          if (!next) {
            const dead = cur;
            cur = fromStart ? cur.nextSibling : cur.previousSibling;
            dead.remove();
            continue;
          }
          cur.textContent = next;
          break;
        }
        if (
          cur.nodeType === 1 &&
          cur.tagName.toUpperCase() === "SPAN" &&
          !cur.querySelector("img, svg, button, a") &&
          (cur.textContent || "").trim() === ""
        ) {
          const dead = cur;
          cur = fromStart ? cur.nextSibling : cur.previousSibling;
          dead.remove();
          continue;
        }
        break;
      }
    };
    trimEdge(true);
    trimEdge(false);
    return frag;
  }

  function wrapInAncestors(node, ancestors) {
    let wrapped = node;
    for (let i = ancestors.length - 1; i >= 0; i--) {
      const shell = ancestors[i].cloneNode(false);
      shell.removeAttribute?.("id");
      shell.appendChild(wrapped);
      wrapped = shell;
    }
    return wrapped;
  }

  function splitIntoParagraphs(rootEl) {
    const paragraphs = [];
    let current = document.createDocumentFragment();
    let hasContent = false;

    const flush = () => {
      if (hasContent && isMeaningfulFragment(current)) {
        paragraphs.push(trimParagraphWhitespace(current));
      }
      current = document.createDocumentFragment();
      hasContent = false;
    };

    const appendInline = (node, ancestors) => {
      current.appendChild(wrapInAncestors(node, ancestors));
      hasContent = true;
    };

    const walk = (node, ancestors) => {
      if (node.nodeType === 3) {
        const parts = (node.textContent || "").split(BLANK_LINE_RE);
        for (let i = 0; i < parts.length; i++) {
          if (!parts[i]) continue;
          if (i % 2 === 1) flush();
          else appendInline(document.createTextNode(parts[i]), ancestors);
        }
        return;
      }
      if (node.nodeType !== 1) return;

      const tag = node.tagName.toUpperCase();
      if (tag === "BUTTON" || tag === "A" || ATOMIC_TAGS.has(tag)) {
        appendInline(cloneAtomWithEvents(node), ancestors);
        return;
      }
      if (tag === "BR") {
        appendInline(document.createElement("br"), ancestors);
        return;
      }
      if (BLOCK_TAGS.has(tag)) {
        flush();
        for (const child of node.childNodes) walk(child, []);
        flush();
        return;
      }
      const nextAncestors = ancestors.concat(node);
      for (const child of node.childNodes) walk(child, nextAncestors);
    };

    for (const child of rootEl.childNodes) walk(child, []);
    flush();
    return paragraphs;
  }

  function hasBlockStructure(el) {
    return Boolean(el.querySelector?.("ul, ol, table, pre, blockquote"));
  }

  function getPairSignature(origEl, transEl, collapseBtn, order) {
    const oText = origEl.textContent || "";
    const tText = transEl.textContent || "";
    const oLinks = origEl.querySelectorAll("a,button").length;
    const tLinks = transEl.querySelectorAll("a,button").length;
    return `${order}|${oText.length}|${tText.length}|${oLinks}|${tLinks}|${
      collapseBtn ? 1 : 0
    }|${oText.slice(0, 32)}|${oText.slice(-32)}|${tText.slice(0, 32)}|${tText.slice(-32)}`;
  }

  function makePara(roleClass, frag) {
    const d = document.createElement("div");
    d.className = `${PARA_CLASS} ${roleClass}`;
    d.setAttribute("dir", "auto");
    d.appendChild(frag);
    return d;
  }

  function removeInterleaved(divider) {
    const prevEl = divider.previousElementSibling;
    const nextEl = divider.nextElementSibling;
    prevEl?.removeAttribute(HIDDEN_ATTR);
    divider.removeAttribute(HIDDEN_ATTR);
    nextEl?.removeAttribute(HIDDEN_ATTR);
    const candidate = nextEl ? nextEl.nextElementSibling : divider.nextElementSibling;
    if (candidate?.classList?.contains(INTERLEAVED_CLASS)) {
      candidate.remove();
    }
  }

  function stripLineClamp(cls) {
    return typeof cls === "string"
      ? cls.split(/\s+/).filter((c) => c && !/^line-clamp-\d+$/.test(c)).join(" ")
      : "";
  }

  function syncInterleavedForDivider(divider) {
    if (!state.config.enabled || state.config.layout !== "interleaved") {
      removeInterleaved(divider);
      return;
    }

    const firstEl = divider.previousElementSibling;
    const secondEl = divider.nextElementSibling;
    if (firstEl?.tagName !== "DIV" || secondEl?.tagName !== "DIV") {
      removeInterleaved(divider);
      return;
    }
    if (secondEl.classList.contains(INTERLEAVED_CLASS)) return;

    const dividerOrder = divider.dataset.xbOrder || "orig-first";
    const origEl = dividerOrder === "trans-first" ? secondEl : firstEl;
    const transEl = dividerOrder === "trans-first" ? firstEl : secondEl;

    if (hasBlockStructure(origEl) || hasBlockStructure(transEl)) {
      removeInterleaved(divider);
      return;
    }

    const order = state.config.order === "trans-first" ? "trans-first" : "orig-first";
    const nativeCollapseBtn = divider.querySelector(`.${COLLAPSE_CLASS}`);
    const sig = getPairSignature(origEl, transEl, nativeCollapseBtn, order);
    const existing = secondEl.nextElementSibling?.classList?.contains(INTERLEAVED_CLASS)
      ? secondEl.nextElementSibling
      : null;
    if (existing?.dataset.xbSig === sig) return;

    const origParas = splitIntoParagraphs(origEl);
    const transParas = splitIntoParagraphs(transEl);
    const maxLen = Math.max(origParas.length, transParas.length);
    if (!origParas.length || !transParas.length || maxLen < 2) {
      removeInterleaved(divider);
      return;
    }

    const container = document.createElement("div");
    const baseCls = stripLineClamp(transEl.className);
    container.className = baseCls ? `${INTERLEAVED_CLASS} ${baseCls}` : INTERLEAVED_CLASS;
    container.dataset.xbSig = sig;

    for (let i = 0; i < maxLen; i++) {
      const pair = document.createElement("div");
      pair.className = PAIR_CLASS;
      const oPara = i < origParas.length ? makePara("x-bilingual-para-orig", origParas[i]) : null;
      const tPara = i < transParas.length ? makePara("x-bilingual-para-trans", transParas[i]) : null;

      if (order === "trans-first") {
        if (tPara) pair.appendChild(tPara);
        if (oPara) pair.appendChild(oPara);
      } else {
        if (oPara) pair.appendChild(oPara);
        if (tPara) pair.appendChild(tPara);
      }
      container.appendChild(pair);
    }

    if (nativeCollapseBtn) {
      const footer = document.createElement("div");
      footer.className = FOOTER_CLASS;
      const btnClone = nativeCollapseBtn.cloneNode(true);
      btnClone.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        nativeCollapseBtn.click();
      });
      footer.appendChild(btnClone);
      container.appendChild(footer);
    }

    existing?.remove();
    firstEl.setAttribute(HIDDEN_ATTR, "true");
    divider.setAttribute(HIDDEN_ATTR, "true");
    secondEl.setAttribute(HIDDEN_ATTR, "true");
    secondEl.after(container);
  }

  function cleanupOrphanInterleaved() {
    document.querySelectorAll(`.${INTERLEAVED_CLASS}`).forEach((node) => {
      const prev = node.previousElementSibling;
      const prev2 = prev?.previousElementSibling;
      if (!state.config.enabled || !prev2?.classList?.contains(DIVIDER_CLASS)) {
        prev?.removeAttribute(HIDDEN_ATTR);
        node.remove();
      }
    });

    const validHidden = new Set();
    if (state.config.enabled) {
      document.querySelectorAll(`.${INTERLEAVED_CLASS}`).forEach((node) => {
        const transEl = node.previousElementSibling;
        const divider = transEl?.previousElementSibling;
        const origEl = divider?.previousElementSibling;
        if (origEl) validHidden.add(origEl);
        if (divider) validHidden.add(divider);
        if (transEl) validHidden.add(transEl);
      });
    }
    document.querySelectorAll(`[${HIDDEN_ATTR}]`).forEach((el) => {
      if (!validHidden.has(el)) el.removeAttribute(HIDDEN_ATTR);
    });
  }

  function syncAllInterleaved() {
    cleanupOrphanInterleaved();
    document.querySelectorAll(`.${DIVIDER_CLASS}`).forEach(syncInterleavedForDivider);
  }

  // ==================== Patch & Observer ====================

  function isDeadFiber(fiber) {
    return !fiber || (fiber.return === null && fiber.alternate === null);
  }

  function pruneDeadTargets() {
    for (const [id, target] of state.patchedTargets.entries()) {
      if (isDeadFiber(target.fiber)) {
        state.patchedTargets.delete(id);
      }
    }
  }

  function patchFiber(lFiber) {
    if (typeof lFiber?.type !== "function") return;
    const { env, dataID } = readRelayRef(lFiber);
    if (!env || !dataID) return;

    state.relayEnv = env;
    const origL = state.wrappedLFn && lFiber.type === state.wrappedLFn
      ? state.origLFn
      : lFiber.type;
    const wrappedL = getWrappedComponent(origL);

    state.patchedTargets.set(dataID, { fiber: lFiber, env });
    if (lFiber.type === wrappedL) return;

    lFiber.type = wrappedL;
    if (lFiber.alternate) lFiber.alternate.type = wrappedL;
    triggerRerender(env, dataID);
  }

  function rerenderAllPatched() {
    pruneDeadTargets();
    for (const [dataID, target] of state.patchedTargets.entries()) {
      triggerRerender(target.env, dataID);
    }
  }

  function scan() {
    state.rafPending = false;
    if (!state.config.enabled) {
      cleanupOrphanInterleaved();
      return;
    }

    if (state.patchedTargets.size > 80) pruneDeadTargets();

    const icons = document.querySelectorAll('svg[data-icon="icon-logo-grok"]');
    const seen = new Set();
    for (let i = 0; i < icons.length; i++) {
      const lFiber = findTranslationFiber(icons[i]);
      if (!lFiber || seen.has(lFiber)) continue;
      seen.add(lFiber);
      patchFiber(lFiber);
    }
    syncAllInterleaved();
  }

  function scheduleScan() {
    if (state.rafPending) return;
    state.rafPending = true;
    window.requestAnimationFrame(scan);
  }

  function isOwnNode(node) {
    return (
      node?.nodeType === 1 &&
      (node.classList?.contains(INTERLEAVED_CLASS) ||
        Boolean(node.closest?.(`.${INTERLEAVED_CLASS}`)))
    );
  }

  function clearInterleavedDom() {
    document.querySelectorAll(`.${INTERLEAVED_CLASS}`).forEach((el) => el.remove());
    document.querySelectorAll(`[${HIDDEN_ATTR}]`).forEach((el) => el.removeAttribute(HIDDEN_ATTR));
  }

  function applyConfigUpdate(partial, labels) {
    const prev = state.config;
    const next = {
      enabled: Boolean(partial.enabled ?? prev.enabled),
      layout: (partial.layout ?? prev.layout) === "stacked" ? "stacked" : "interleaved",
      order: (partial.order ?? prev.order) === "trans-first" ? "trans-first" : "orig-first",
      showDivider: Boolean(partial.showDivider ?? prev.showDivider),
    };

    const nextCollapse =
      typeof labels?.collapse === "string" && labels.collapse.trim()
        ? labels.collapse.trim()
        : state.labels.collapse;
    const labelChanged = nextCollapse !== state.labels.collapse;
    if (labelChanged) {
      state.labels.collapse = nextCollapse;
    }

    const layoutChanged = prev.layout !== next.layout;
    const orderChanged = prev.order !== next.order;
    const enabledChanged = prev.enabled !== next.enabled;
    const dividerChanged = prev.showDivider !== next.showDivider;
    if (!layoutChanged && !orderChanged && !enabledChanged && !dividerChanged && !labelChanged) return;

    state.config = next;
    applyConfigVars();

    if (enabledChanged || layoutChanged || orderChanged || labelChanged) {
      clearInterleavedDom();
    }
    if (enabledChanged || orderChanged || labelChanged) {
      rerenderAllPatched();
    }
    if (next.enabled && (enabledChanged || layoutChanged || orderChanged || labelChanged)) {
      scan();
    }
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (data?.source === MSG_SOURCE && data.type === "config" && data.payload) {
      applyConfigUpdate(data.payload, data.labels);
    }
  });

  if (window.location.origin && window.location.origin !== "null") {
    window.postMessage(
      { source: MSG_SOURCE, type: "request-config" },
      window.location.origin
    );
  }

  applyConfigVars();
  scheduleScan();

  const observer = new MutationObserver((mutations) => {
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (isOwnNode(m.target) || m.type !== "childList") continue;
      if (!m.addedNodes.length && !m.removedNodes.length) continue;
      const addedAllOwn = Array.prototype.every.call(m.addedNodes, isOwnNode);
      const removedAllOwn = Array.prototype.every.call(m.removedNodes, isOwnNode);
      if (addedAllOwn && removedAllOwn) continue;
      scheduleScan();
      break;
    }
  });

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
})();
