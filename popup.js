const DEFAULT_CONFIG = {
  enabled: true,
  layout: "interleaved",
  order: "orig-first",
  showDivider: false,
};

const enabledSwitch = document.getElementById("enabledSwitch");
const dividerSwitch = document.getElementById("dividerSwitch");
const dividerRow = document.getElementById("dividerRow");
const dividerDesc = document.getElementById("dividerDesc");
const controls = document.getElementById("controls");
const tabButtons = Array.from(document.querySelectorAll(".tab-btn"));
const warnEl = document.getElementById("warn");

let currentConfig = { ...DEFAULT_CONFIG };

function render(cfg) {
  currentConfig = { ...DEFAULT_CONFIG, ...(cfg || {}) };
  const enabled = Boolean(currentConfig.enabled);
  const isStacked = currentConfig.layout === "stacked";

  enabledSwitch.setAttribute("aria-checked", String(enabled));
  controls.classList.toggle("disabled", !enabled);

  for (const btn of tabButtons) {
    const active = currentConfig[btn.dataset.key] === btn.dataset.value;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  }

  dividerSwitch.setAttribute("aria-checked", String(Boolean(currentConfig.showDivider)));
  dividerSwitch.disabled = !enabled || !isStacked;
  dividerRow.classList.toggle("disabled", !isStacked);
  dividerDesc.textContent = isStacked ? "在原文与译文间显示细线" : "仅上下结构生效";
}

function pushToActiveTab(cfg) {
  chrome.tabs?.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs?.[0];
    if (!tab?.id || !/^https:\/\/(x|twitter)\.com\//.test(tab.url || "")) return;
    chrome.tabs.sendMessage(tab.id, { type: "x-bilingual-config", payload: cfg }, () => {
      warnEl.hidden = !chrome.runtime.lastError;
    });
  });
}

function updateConfig(partial) {
  const next = { ...currentConfig, ...partial };
  render(next);
  chrome.storage.sync.set(partial, () => pushToActiveTab(next));
}

chrome.storage.sync.get(DEFAULT_CONFIG, render);

enabledSwitch.addEventListener("click", () => {
  updateConfig({ enabled: !currentConfig.enabled });
});

dividerSwitch.addEventListener("click", () => {
  if (!dividerSwitch.disabled) {
    updateConfig({ showDivider: !currentConfig.showDivider });
  }
});

for (const btn of tabButtons) {
  btn.addEventListener("click", () => {
    const { key, value } = btn.dataset;
    if (key && value && currentConfig[key] !== value) {
      updateConfig({ [key]: value });
    }
  });
}
