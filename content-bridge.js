(() => {
  const MSG_SOURCE = "x-bilingual-ext";
  const DEFAULT_CONFIG = {
    enabled: true,
    layout: "interleaved", // "interleaved" | "stacked"
    order: "orig-first", // "orig-first" | "trans-first"
    showDivider: false, // 仅上下结构生效
  };

  const LABELS = {
    collapse: chrome?.i18n?.getMessage?.("btnCollapse") || "Show less",
  };

  function postConfig(cfg) {
    window.postMessage(
      {
        source: MSG_SOURCE,
        type: "config",
        payload: { ...DEFAULT_CONFIG, ...(cfg || {}) },
        labels: LABELS,
      },
      window.location.origin
    );
  }

  function loadAndSend() {
    try {
      chrome.storage.sync.get(DEFAULT_CONFIG, (items) => {
        if (chrome.runtime.lastError) {
          postConfig(DEFAULT_CONFIG);
          return;
        }
        postConfig(items);
      });
    } catch {
      postConfig(DEFAULT_CONFIG);
    }
  }

  loadAndSend();

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "sync") return;
      loadAndSend();
    });
  }

  if (chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || msg.type !== "x-bilingual-config") return;
      postConfig(msg.payload);
      sendResponse({ ok: true });
    });
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== MSG_SOURCE || data.type !== "request-config") {
      return;
    }
    loadAndSend();
  });
})();
