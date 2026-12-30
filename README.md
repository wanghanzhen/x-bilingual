# X Bilingual

一个轻量的 Chrome 扩展（Manifest V3）：**直接复用 X（Twitter）原生的 Grok 自动翻译组件**，把原本「二选一」的原文 / 译文变成同屏双语对照。

无需配置第三方翻译 API，零额外翻译请求，原生保留链接、`@mention`、`#hashtag`、`richtext` 等宽/加粗格式、RTL 排版和暗色模式。

## 效果预览

### 沉浸式（按段落交叉对照，含展开后一键「收起」）

<img src="./docs/interleaved.png" width="560" alt="沉浸式按段双语对照" />

### 上下结构（可选 `1px` 淡分割线）

<img src="./docs/stacked-divider.png" width="560" alt="上下结构与可选分割线" />

### 设置面板（shadcn/ui Zinc 风格）

<img src="./docs/popup.png" width="288" alt="X Bilingual 设置面板" />

## 特性

- **复用原生组件**：直接包裹 X 网页端的翻译切换组件，在同一 React 树内同时挂载原生原文组件与原生译文组件
- **全场景覆盖**：支持信息流、引用推文、长推文、评论区与社区备注（Community Notes）
- **两种排版模式**（弹窗内实时切换，无需刷新）：
  - **沉浸式**：多段推文按空行 `\n\n` 逐段交叉对照，单段自动紧凑上下排列
  - **上下结构**：整段上下排列，可选开启淡淡的 `1px` 分割线
- **显示顺序可调**：支持 `原文在上` / `译文在上`（两种模式均生效）
- **长推文双向展开与一键收起**：点击原文或译文任意一侧的「显示更多」都会同步展开；展开后支持通过 `收起` 按钮双双收起
- **零侵入设计**：
  - 主动点击 X 原生「显示原文」时只保留一份原文，不重复也不隐身
  - 无全局 `window` 调试对象污染，无动态 `<style>` 注入，自动清理已卸载的旧 Fiber 引用
  - 弹窗采用 shadcn/ui (Zinc) 风格，自动跟随系统亮暗色，并内置多语言支持（`en` / `zh_CN` / `zh_TW` / `ja` / `ko` / `es` / `fr` / `it`）

## 安装

1. 克隆或下载本仓库到本地：
   ```bash
   git clone https://github.com/wanghanzhen/x-bilingual.git
   ```
2. Chrome 地址栏打开 `chrome://extensions/`
3. 开启右上角 **开发者模式**
4. 点击 **加载已解压的扩展程序**，选择 `x-bilingual` 目录
5. 打开或刷新 `https://x.com` 即可使用

## 使用说明

点击浏览器工具栏中的 **X Bilingual** 图标即可调整：

- **启用双语**：总开关
- **排版模式**：`沉浸式` / `上下结构`
- **显示顺序**：`原文在上` / `译文在上`
- **显示分割线**：仅在 `上下结构` 下生效

配置通过 `chrome.storage.sync` 持久化，并通过 `chrome.tabs.sendMessage` + `window.postMessage` 实时同步到当前 X 页面。若扩展刚在 `chrome://extensions/` 中重载过，按提示刷新一次已打开的 X 页面即可。

## 文件结构

```text
x-bilingual/
├── manifest.json      # MV3 清单（ISOLATED 注入 bridge + CSS，MAIN 注入核心脚本）
├── content-bridge.js  # ISOLATED world：配置读写与消息桥接
├── content-main.js    # MAIN world：包裹 X 原生翻译组件 + 按空行无损 DOM 分段重排
├── styles.css         # 轻量布局样式与可选分割线
├── popup.html         # 设置弹窗 UI（shadcn/ui Zinc 风格）
├── popup.js           # 设置弹窗交互与实时同步
├── icons/             # 扩展图标（SVG 源文件与 16/32/48/128 PNG）
├── _locales/          # 多语言配置（en / zh_CN / zh_TW / ja / ko / es / fr / it）
├── docs/              # README 演示截图
├── LICENSE            # MIT 协议
└── README.md
```

## 说明与限制

- 依赖 X 网页端当前提供的 Grok 自动翻译功能（仅对 X 已自动翻译的帖子生效）
- 核心脚本依赖 X 前端的 React / Relay 组件结构，若未来 X 大改前端架构，可能需要相应适配
- 仅请求 `storage` 权限及 `x.com` / `twitter.com` 主机权限，不收集或上传任何数据

## License

[MIT](./LICENSE)
