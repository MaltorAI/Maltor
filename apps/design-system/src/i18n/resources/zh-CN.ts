import type { TranslationResource } from "./en";

export const zhCN = {
  shell: {
    brand: "Maltor 设计系统",
    tagline: "与 apps/web 1:1 共用 @maltor/ui 基石。",
    catalogNav: "设计系统目录",
    openMenu: "打开导航菜单",
    collapseSidebar: "收起侧边栏",
    expandSidebar: "展开侧边栏",
  },
  appearance: {
    label: "外观模式",
    system: "跟随系统",
    light: "浅色",
    dark: "深色",
  },
  doc: {
    exportPathLabel: "导出路径",
    tokensLabel: "消费令牌",
    maltorExtensionsHeading: "相对上游的 Maltor 项目扩展",
    paginationLabel: "上下页导航",
    previousLabel: "上一项",
    nextLabel: "下一项",
    origins: {
      shadcnNova: "shadcn base-nova (Base UI)",
      maltorComposite: "Maltor 复合组件",
      maltorBlock: "Maltor 业务区块",
      maltorLayout: "Maltor 空间布局",
    },
    tableHeaders: {
      example: "实物示例",
      token: "令牌 / 类名",
      usage: "用途说明",
      variant: "变体",
    },
  },
  extensions: {
    sidebarItemVariant:
      "在 Button 新增 variant='sidebar'（接入统一 focus-ring）与 sidebar / sidebar-touch（32px / 44px）尺寸，使 SidebarRail 行原语在不违反 layout-only className 门禁的前提下呈现无边框 8px 圆角导航态。",
    edgeFadeAndViewportRef:
      "新增 edgeFade='vertical'（基于 Base UI 原生 --scroll-area-overflow-y-* 变量与纯 OKLCH 渐隐遮罩）、viewportRef 透传以及无白轨悬浮滚动条样式。",
    insetFocusRing:
      "在 ScrollArea viewport 上启用 focus-ring 与 data-focus-ring='inset'，使 1px 不透明 --ring 核心与 3px 柔晕完全内嵌且不被 overflow-hidden 父容器裁切。",
    expandedHitTarget:
      "将 1px ResizableHandle 微发丝线的命中热区从 4px 居中扩展至双向 10px，并接入语义化悬停/按压令牌反馈。",
    seamlessHandleAppearance:
      "为 ResizableHandle 新增 appearance='seamless'，静息态全透明不与 Γ 形圆角工作区描边打架，仅在悬停、拖拽或聚焦时显示内收微发丝指示线。",
    imperativeRefExports:
      "从 L1 Resizable 重导出 usePanelRef、useGroupRef 与命令式句柄/尺寸类型，使 L4 布局永远无需直接导入 react-resizable-panels。",
    nonModalOverlayToggle:
      "在 SheetContent 新增 showOverlay?: boolean，使桌面端 modal={false} 非模态侧栏在保持左侧画布可点击的同时不叠加暗色遮罩。",
    slidingTabsIndicator:
      "在 TabsList 内启用 Base UI 原生 Tabs.Indicator，使胶囊与下划线页签切换具备平滑的 GPU 滑动过渡。",
    unifiedFocusRing:
      "在无边框的 Toggle default 变体（含 ToggleGroup 与 SegmentedControl）上应用统一 focus-ring（1px 不透明 --ring 核心 + 3px 柔晕），静止态不新增边框。",
    semanticStatusToastIcons:
      "将 info / success / warning / error 四种轻提示图标映射到 Maltor 语义状态实色令牌（--status-*）。",
    directHookReexports:
      "从 @shadcn/react/message-scroller 直接重导出 useMessageScroller / useMessageScrollerScrollable / useMessageScrollerVisibility，在不改动上游 API 的前提下满足 oxlint unicorn/prefer-export-from 门禁。",
  },
  fonts: {
    triggerLabel: "全局字体设置",
    title: "字体与字号",
    description: "独立调节字体与内容字号，原地热生效并同源于 apps/web。",
    sansLabel: "界面与正文（Sans）",
    sansHint: "作用于导航、控件、标题、对话正文与 Markdown 长文。",
    monoLabel: "代码与终端（Mono）",
    monoHint: "作用于代码块、Diff、轻量编辑器、终端与动态指标。",
    proseSizeLabel: "正文字号",
    codeSizeLabel: "代码 / 终端字号",
    ligaturesLabel: "代码连字",
    ligaturesHint: "终端通过 data-terminal-surface 永远强制关闭连字。",
    restoreDefaults: "恢复默认",
    statusLoading: "加载中",
    statusError: "加载失败",
    toastReset: "已恢复默认字体与字号（Inter + JetBrains Mono）",
  },
  themeControls: {
    triggerLabel: "全局主题设置",
    buttonText: "主题",
    title: "主题与代码配色",
    description: "界面主题包与代码/终端配色互相独立，随时原地切换。",
    uiPackLabel: "界面主题包",
    draftBadge: "草稿预览中",
    codeThemeLabel: "代码与终端主题",
    codeThemeHint:
      "选择精选 Shiki 亮/暗主题对，统一驱动代码块、@pierre/diffs 与 @xterm/xterm。",
    customizeAction: "自定义主题…",
  },
  customizer: {
    title: "主题定制器",
    description:
      "原地实时调节 OKLCH 令牌，草稿仅在内存中预览，不写入持久化存储，关闭即还原。",
    tabs: {
      visual: "可视化调节",
      json: "JSON 与主题包",
    },
    nameLabel: "主题名称",
    idLabel: "主题 ID",
    radiusLabel: "基础圆角",
    tokensHeading: "核心 OKLCH 令牌（{{mode}}）",
    contrastHeading: "WCAG 对比度实时校验",
    contrastPass: "核心正文（4.5:1）与聚焦环（3:1）对比度全部通过。",
    cancelDraft: "放弃草稿",
    savePack: "保存为自定义主题",
    savedToast: "已保存并启用自定义主题包",
    saveFailed: "主题包校验未通过",
  },
  packs: {
    customHeading: "已保存的自定义主题包",
    noCustomPacks: "暂无自定义主题包，可先保存可视化草稿或在下方导入 JSON。",
    active: "当前使用",
    apply: "启用",
    removePack: "删除自定义主题包",
    resetDefault: "重置为纯净灰",
    jsonLabel: "ThemePack JSON",
    jsonPlaceholder: "粘贴包含 oklch(...) 令牌的 MaltorThemePack JSON…",
    jsonHint: "仅接受白名单内的语义令牌键和单行 oklch(...) 色值。",
    loadSponsorSample: "载入示例包",
    copyCurrentJson: "复制当前 JSON",
    validateAndImport: "校验并导入",
    copiedToast: "已复制 ThemePack JSON 到剪贴板",
    importedToast: "已导入并启用自定义主题包",
    removedToast: "已删除自定义主题包",
    contrastWarningDescription: "检测到 {{count}} 项对比度提醒（非阻塞）。",
  },
  deletePackDialog: {
    title: "删除自定义主题包",
    description:
      "确定永久删除「{{name}}」吗？若当前正在使用，将自动回退至纯净灰。",
    cancel: "取消",
    confirm: "删除主题包",
  },
  catalog: {
    layers: {
      foundations: "基础规范",
      components: "基础组件",
      blocks: "业务区块",
      layouts: "空间布局",
      scenarios: "场景组合",
    },
    categories: {
      primitive: "基础原语",
      composite: "复合组件",
    },
    items: {
      introduction: {
        nav: "概览",
        title: "Maltor 设计系统",
        description:
          "与 apps/web 1:1 共用的纯展示基础规范、shadcn base-nova 原语、Maltor 复合组件、业务区块与空间布局工作台。",
      },
      colors: {
        nav: "色彩与表面",
        title: "色彩与表面海拔",
        description:
          "纯 OKLCH 三级中性表面层级、base-nova 克制描边控件表面、语义角色与 WCAG 对比度护栏。",
      },
      codeTerminal: {
        nav: "代码与终端",
        title: "代码、Diff 与终端主题",
        description:
          "精选 Shiki 内置亮/暗主题对，统一驱动代码块、@pierre/diffs 差异视图与 @xterm/xterm 终端。",
      },
      typography: {
        nav: "排版与字阶",
        title: "排版与字阶",
        description:
          "7 级清晰字阶对照表、完整 GFM Markdown 长文（联动 --app-prose-size）与拆分清晰的等宽数字/连字/CLI 探针。",
      },
      sizing: {
        nav: "尺寸与间距",
        title: "尺寸与间距",
        description:
          "4px 基础网格、shadcn base-nova 桌面 32px 紧凑控件高度、移动端 44px 触控建议与同心圆角。",
      },
      materials: {
        nav: "材质与圆角",
        title: "材质与圆角",
        description: "半透明微发丝边、表面明度层级与按比例派生的圆角阶梯。",
      },
      statuses: {
        nav: "状态语义",
        title: "状态语义色",
        description:
          "Info / Success / Warning / Danger 四组状态色，每组含实底、柔底、边框与前景四槽位。",
      },
      motion: {
        nav: "动效规范",
        title: "动效与交互编排",
        description:
          "CSS 时长/缓动令牌、无回弹 motion/react 弹簧、减少动态偏好兜底与主题切换 1 帧防糊抑制。",
      },
      button: {
        nav: "按钮 Button",
        title: "按钮 Button",
        description:
          "六种语义变体、四档高度（24–36px）、方形图标按钮及完整微观交互态。",
      },
      badge: {
        nav: "徽标 Badge",
        title: "徽标 Badge",
        description: "基于语义表面令牌构建的紧凑元数据与状态标签。",
      },
      card: {
        nav: "卡片 Card",
        title: "卡片 Card",
        description: "包含页头、操作位、正文与页脚槽位的 S1 浮卡容器。",
      },
      input: {
        nav: "输入框 Input & Field",
        title: "输入框 Input、Field 与 Label",
        description:
          "base-nova 克制描边单行输入，搭配无障碍字段标签、说明文案和错误校验联动。",
      },
      dialog: {
        nav: "弹窗 Dialog",
        title: "弹窗 Dialog",
        description: "用于结构化确认与不可逆高危二次确认的模态弹窗。",
      },
      popover: {
        nav: "浮层 Popover",
        title: "浮层 Popover",
        description: "锚定于触发器的轻量级上下文设置面板。",
      },
      select: {
        nav: "选择器 Select",
        title: "选择器 Select",
        description: "base-nova 描边单选下拉选择器，支持分组标签与紧凑尺寸。",
      },
      sheet: {
        nav: "抽屉 Sheet",
        title: "抽屉 Sheet",
        description:
          "支持移动端模态遮罩与桌面端非阻塞停靠（modal=false, showOverlay=false）的边缘抽屉。",
      },
      switch: {
        nav: "开关 Switch",
        title: "开关 Switch",
        description: "用于即时布尔偏好切换的标准与紧凑尺寸开关控件。",
      },
      tabs: {
        nav: "页签 Tabs",
        title: "页签 Tabs",
        description:
          "内置 Base UI 原生平滑滑动指示器的胶囊与下划线页签，用于原地切换关联内容面板。",
      },
      toggle: {
        nav: "切换按钮 Toggle",
        title: "切换按钮 Toggle",
        description: "支持默认幽灵与描边形态的双态工具栏按压按钮。",
      },
      toggleGroup: {
        nav: "切换组 Toggle Group",
        title: "切换组 Toggle Group",
        description:
          "支持单选与多选的分组切换栏；纯单选设置开关优先使用分段控制器 SegmentedControl。",
      },
      tooltip: {
        nav: "提示 Tooltip",
        title: "提示 Tooltip",
        description: "为纯图标按钮与紧凑工具栏提供四向悬停/聚焦提示。",
      },
      separator: {
        nav: "分隔线 Separator",
        title: "分隔线 Separator",
        description: "用于划分结构区块的 1px 水平与垂直微发丝分隔线。",
      },
      scrollArea: {
        nav: "滚动区 Scroll Area",
        title: "滚动区 Scroll Area",
        description: "在侧栏与抽屉中保持布局稳定的自定义滚动容器。",
      },
      resizable: {
        nav: "可调分栏 Resizable",
        title: "可调分栏 Resizable",
        description:
          "支持水平与垂直嵌套分栏、1px 微发丝线 + 10px 扩展热区、键盘步进与命令式尺寸复位的分栏原语。",
      },
      toast: {
        nav: "轻提示 Toast",
        title: "轻提示 Toast",
        description: "停靠于视口边缘的非阻塞瞬时状态通知。",
      },
      messageScroller: {
        nav: "消息滚动容器 Message Scroller",
        title: "消息滚动容器 Message Scroller",
        description:
          "基于 @shadcn/react 的对话流滚动原语，内置流式自动跟随、回合锚定与回到底部悬浮按钮。",
      },
      message: {
        nav: "消息行 Message",
        title: "消息行 Message",
        description:
          "组织头像、页头、对齐正文、页脚与连续发送者分组的结构化消息行原语。",
      },
      bubble: {
        nav: "消息气泡 Bubble",
        title: "消息气泡 Bubble",
        description:
          "提供七种语义变体（default / secondary / muted / tinted / outline / ghost / destructive）与反应徽标组的消息表面原语。",
      },
      marker: {
        nav: "系统标记 Marker",
        title: "系统标记 Marker",
        description:
          "用于回合之间的系统提示、居中日期/检查点分隔线以及带底边状态标记。",
      },
      trace: {
        nav: "执行轨迹 Trace",
        title: "执行轨迹 Trace",
        description:
          "承载推理过程、工具调用、嵌套子步骤、运行中 shimmer 态与错误态的紧凑活动行原语。",
      },
      attachment: {
        nav: "附件卡片 Attachment",
        title: "附件卡片 Attachment",
        description:
          "支持 idle / uploading / processing / error / done 五种状态、三档尺寸与横纵双排布的文件与图片附件原语。",
      },
      collapsible: {
        nav: "折叠面板 Collapsible",
        title: "折叠面板 Collapsible",
        description:
          "用于文件树、嵌套执行轨迹与渐进式详情展开的 Base UI 折叠原语。",
      },
      segmentedControl: {
        nav: "分段控制器 Segmented Control",
        title: "分段控制器 Segmented Control",
        description:
          "无回弹弹簧滑块的胶囊轨道单选切换器，用于外观模式、预览视口等设置切换。",
      },
      colorChip: {
        nav: "颜色芯片 Color Chip",
        title: "颜色芯片 Color Chip",
        description:
          "将色块原生拾色器与 base-nova 输入框融为一体的 OKLCH 颜色编辑控件。",
      },
      composer: {
        nav: "输入托盘 Composer",
        title: "双层输入托盘 TrayWellComposer",
        description:
          "纯 Props 驱动的 Agent 双层输入器，支持桌面/平板/手机多端形态与状态机验收。",
      },
      markdown: {
        nav: "Markdown 渲染区块",
        title: "Streamdown Markdown 区块",
        description:
          "按需懒加载的纯 Props Markdown 区块，集成 Shiki 4 换肤、Mermaid、KaTeX 公式、CJK、Hugeicons、Base UI 链接安全确认弹窗与严格 rehype-harden 默认策略。",
      },
      appShell: {
        nav: "应用外壳 App Shell",
        title: "应用外壳 App Shell",
        description:
          "零业务三端 Γ 形响应式外壳，融合 38px 顶栏、S0 可调左栏、S1 内嵌圆角工作区以及不卸载底层的 z-50 全局模态弹窗层。",
      },
      workspacePanes: {
        nav: "多面板舞台 Workspace Panes",
        title: "多面板舞台 Workspace Panes",
        description:
          "双层解耦多面板舞台 [(Main / Terminal) | Side]，在 Swap / Expand / Hidden / Terminal 切换期间严格保持零卸载、草稿文本与滚动位置。",
      },
      sidebarRail: {
        nav: "三段侧栏 Sidebar Rail",
        title: "三段侧栏 Sidebar Rail",
        description:
          "可复用于桌面左栏与移动抽屉的三段侧栏框架，支持矮窗顶部压缩、动态 OKLCH 上下渐隐、无分割线底栏及 x=8/16/24/40/64 红线原语。",
      },
    },
  },
  intro: {
    cards: {
      colorsTitle: "色彩与表面",
      colorsDesc: "纯 OKLCH 三级中性表面、base-nova 控件表面与 WCAG 护栏。",
      codeTerminalTitle: "代码与终端主题",
      codeTerminalDesc:
        "精选 Shiki 内置亮/暗主题对，统一驱动代码块、@pierre/diffs 与终端 ANSI 16 色。",
      typographyTitle: "排版与 GFM 长文",
      typographyDesc:
        "独立字体与正文/代码字号调节、完整 GFM 排版与独立 CLI 探针。",
      motionTitle: "动效与编排",
      motionDesc: "无回弹弹簧、四档时长令牌与主题切换 1 帧防糊机制。",
      componentsTitle: "基础与复合组件",
      componentsDesc:
        "全部 26 个 shadcn base-nova 原语外加 SegmentedControl 与 ColorChip。",
      blocksTitle: "业务区块",
      blocksDesc: "面向桌面、平板与 390px 手机端差异的多形态状态机压测。",
      layoutsTitle: "空间布局",
      layoutsDesc: "全出血真视口沙箱验证桌面侧栏与移动端顶栏人体工学。",
    },
  },
  colorsDoc: {
    elevationTitle: "表面海拔层级",
    elevationDesc: "通过三级中性明度差建立空间层次，减少厚重阴影。",
    semanticTitle: "语义色彩角色",
    semanticDesc:
      "用 Geist 三栏规格表直观对照「实物效果 | 令牌与类名 | 白话用途」，实时随主题包联动。",
    roles: {
      background: "页面与工作区最底层主画布背景。",
      card: "S1 浮卡容器表面，同时作为代码块与终端的统一底板。",
      popover: "下拉菜单、浮层、弹窗与检查器抽屉的抬升表面。",
      sidebar:
        "S0 Γ 形外框凹槽层（Light 0.9702 / Dark 0.16）：融合顶栏与停靠侧边栏底板。",
      muted:
        "轻量控件悬停/按压填充、输入托盘外槽与分段轨道（Light 0.945 / Dark 0.255，与 --sidebar 明确分离）。",
      input:
        "base-nova 输入框与选择器边框令牌（border-input），深色模式下叠加半透明底色（dark:bg-input/30 与 dark:hover:bg-input/50）。",
      accent: "列表项、菜单项与导航悬停/选中高亮表面。",
      secondary: "次级操作按钮与中性徽标的柔和填充。",
      primary: "主操作按钮、开启态开关与终端光标强调色。",
      destructive: "不可逆删除/停止操作与表单校验错误态。",
      ring: "键盘聚焦轮廓环（与 background / card / popover / muted / accent / sidebar 对比度均 >= 3:1）。",
    },
    contrastTitle: "WCAG 对比度护栏",
    contrastDesc:
      "自动化 OKLCH 对比度测试持续守护正文、深色半透明输入框与聚焦环可读性。",
    table: {
      pair: "令牌组合",
      minimum: "下限",
      rule: "说明",
      textRule: "主画布与浮卡上的正文与标题文本",
      inputSoftRule:
        "base-nova 深色半透明 dark:bg-input/30 与 dark:hover:bg-input/50 叠在主画布/浮卡之上时的前景与占位符文本",
      mutedRule: "选中/悬停交互行上的次要说明文本",
      focusRule:
        "1px 不透明 --ring 核心 + 3px 50% 柔晕覆盖六个承载面（有边框控件用上游 border-ring，无边框控件用 focus-ring）",
      hairlineRule: "大面积静态框架装饰线豁免 3:1 交互边界门槛",
    },
  },
  codeTerminalDoc: {
    syntaxTitle: "Shiki 代码块",
    syntaxDesc:
      "由 @maltor/ui CodeBlock 真实渲染，按需懒加载 Shiki 内置主题与语法定义，并随外观自动切换亮暗。",
    diffTitle: "真实 Diff 视图（@pierre/diffs）",
    diffDesc:
      "纯展示 @pierre/diffs 差异视图，主题对与亮暗外观全部通过 props 传入，零应用状态耦合。",
    diffStyleLabel: "Diff 布局",
    diffUnified: "统一视图",
    diffSplit: "分栏视图",
    terminalTitle: "终端 ANSI 16 色与选区",
    terminalDesc:
      "由 resolveTerminalTheme() 直接从当前 Shiki 主题 JSON 提取（缺项确定性回退），apps/web 终端同步开启 minimumContrastRatio: 4.5。",
    pairsTitle: "精选 Shiki 主题对",
    pairsDesc:
      "每组代码主题均绑定一对官方 Shiki 亮/暗内置主题 JSON，切换外观自动同步且按需懒加载。",
    pairTable: {
      theme: "主题名称",
      light: "浅色（Shiki）",
      dark: "深色（Shiki）",
    },
  },
  typographyDoc: {
    scaleTitle: "字阶体系",
    scaleDesc:
      "7 级字阶统一收敛于 400 / 500 / 600 三档字重；点击顶栏「字体」菜单可实时调节正文与代码字号。",
    scaleUsage: {
      h1: "页面主标题，用于文档顶部 Hero 与工作区主视图标题。",
      h2: "大章节标题，用来划分文档区块或设置大类。",
      h3: "卡片标题、弹窗标题与检查器子分节标题。",
      body: "常规界面行、设置标签、表单说明与简短描述文案。",
      prose: "Agent 长文回复与 Markdown 文档正文，随全局「正文字号」动态缩放。",
      label: "徽标、时间戳、表格表头与紧凑辅助标注。",
      code: "行内代码、代码块、Diff 与终端字号，随全局「代码 / 终端字号」动态缩放。",
    },
    proseTitle: "完整 GFM Markdown 长文排版",
    proseDesc:
      "完整覆盖 H1–H6 标题、嵌套列表、GFM 任务清单、嵌套引用、删除线、多列表格、分隔线与代码块，全部受 .maltor-prose 控制。",
    monoTitle: "等宽轨道：动态数字、连字与 CLI 字符",
    monoDesc:
      "将「等宽数字防抖」「字符辨识与代码连字」「终端框线对齐」拆为三张独立验证卡，职责一目了然。",
    tabularHint:
      "启用 tabular-nums 后每个数字等宽，进度百分比、计时器与 Token 计数跳动时绝不左右晃动。",
    ligaturesCardTitle: "易混字符辨识与代码连字",
    ligaturesCardHint:
      "在右上角「字体」菜单中切换「代码连字」开关，可实时观察 =>、!== 等操作符是否合并连字。",
    ligaturesActive: "代码连字：已开启",
    ligaturesInactive: "代码连字：已关闭",
    disambiguationLabel: "易混字形对照（数字 0/字母 O、1/I/l）",
    codeLigaturesSampleLabel: "代码操作符（受「代码连字」开关控制）",
    cliCardTitle: "终端 CLI 框线字符对齐",
    cliGlyphHeading:
      "终端表面固定标记 data-terminal-surface=true，永远强制关闭连字以保证框线列对齐。",
  },
  sizingDoc: {
    controlsTitle: "控件高度阶梯",
    controlsDesc:
      "基于 4px 网格与 shadcn base-nova 桌面 32px（h-8）紧凑默认高度。",
    concentricTitle: "同心圆角公式",
    concentricDesc: "嵌套圆角容器遵循 outerRadius = innerRadius + padding。",
    table: {
      variant: "尺寸档位",
      utility: "Tailwind 类",
      height: "高度",
      usage: "典型用途",
      xsUsage: "紧凑行内标签与密集工具栏芯片",
      smUsage: "次级工具栏操作、表格行内按钮与紧凑下拉框",
      defaultUsage: "桌面标准按钮、单行输入框与选择器",
      lgUsage: "主操作或弹窗强调按钮（移动端通过热区保障 >= 44px）",
    },
  },
  materialsDoc: {
    hairlinesTitle: "微发丝边框",
    hairlinesDesc: "半透明 OKLCH 描边在浅色与深色表面均保持克制清晰。",
    hairlineNote: "浅色 7% / 深色 8% — 建筑网格分隔线与卡片默认轮廓。",
    hairlineStrongNote:
      "浅色 18% / 深色 20% — 悬停强调、色块外环与输入框聚焦提亮。",
    radiusTitle: "圆角阶梯",
    radiusDesc:
      "全部圆角由 --radius（默认 10px / 0.625rem）按比例派生，调节主题包圆角可全局联动。",
    radiusUsage: {
      sm: "行内代码底块、Diff 词级高亮与迷你标签。",
      md: "菜单选项、表格外框与小型内嵌控件。",
      lg: "标准卡片、代码块容器与表单分组框。",
      xl: "文档画布、状态提示条与托盘内层圆角。",
      xxl: "输入托盘外槽、沙箱容器与堆叠 Toast 卡片。",
      full: "分段控制器轨道、胶囊徽标、色块圆点与头像。",
    },
  },
  statusesDoc: {
    familiesTitle: "四组状态族",
    familiesDesc: "每组状态均同时提供图标与文字标签，禁止仅靠颜色区分状态。",
  },
  motionDoc: {
    racerTitle: "时长与缓动对比赛道",
    racerDesc:
      "直观对比 Maltor 四档语义时长在同一条 cubic-bezier(0.2, 0, 0, 1) 减速曲线下的节奏。",
    replayRace: "重播赛道",
    reducedMotionOn: "系统已开启减少动态效果",
    reducedMotionOff: "完整动效模式",
    springTitle: "无回弹弹簧与非对称进退场",
    springDesc:
      "滑动指示器采用 bounce: 0 无回弹弹簧；按压反馈使用 0.96 缩放；浮层进场利落（150ms）、退场更快（100ms）。",
    slidingPillLabel: "滑动胶囊（MOTION_SPRING_TAB）",
    slidingPillHint:
      "基于 layoutId 的可中断弹簧在选项间平滑滑动，无橡胶回弹抖动。",
    segmentOverview: "概览",
    segmentDiff: "变更",
    segmentLogs: "日志",
    tactileLabel: "按压缩放与非对称展开",
    pressMeButton: "按下体验",
    hideDisclosure: "收起面板",
    showDisclosure: "展开面板",
    disclosureBody:
      "展开耗时 150ms（上浮 4px 淡入），收起缩短为 100ms（上移 2px 淡出），让关闭操作绝不拖泥带水。",
    tokensTitle: "动效令牌规格表",
    tokensDesc:
      "globals.css 中的 CSS 变量与 @maltor/ui/motion/presets 导出常量保持 1:1 同步。",
    tokenUsage: {
      instant: "微反馈、悬停变色与快速退场关闭。",
      fast: "浮层 Popover、下拉菜单展开、提示与轻量折叠面板。",
      base: "模态弹窗 Dialog 与中等尺寸状态切换。",
      slow: "边缘抽屉 Sheet 与侧边栏空间折展。",
      springTab: "SegmentedControl 胶囊滑块与同级方向切换。",
      springDrawer: "大尺寸弹簧检查器抽屉与折展面板。",
      pressScale: "高权重交互按钮按选启用（opt-in）的按压微缩反馈。",
    },
    antiPatternsTitle: "哪些场景禁止加动效",
    antiPatternsDesc: "克制动画是高频多 Agent 工具保持跟手和清晰的关键。",
    antiTable: {
      surface: "场景 / 事件",
      policy: "策略",
      rationale: "原因",
      themeSwitchSurface: "浅色 / 深色与主题包切换",
      themeSwitchReason:
        "themeStore 切换瞬间挂载 1 帧抑制标记，防止全屏各元素配色过渡速率不一致导致画面发糊。",
      streamingSurface: "Agent 文本流式输出与终端 PTY 日志",
      noTransition: "零过渡动画",
      streamingReason:
        "高频数据块需 60fps 瞬时落屏，动画会引入延迟和视觉疲劳。",
      layoutSurface: "盒模型几何属性（width / height / top / left）",
      layoutReason:
        "仅动画 GPU 合成属性（transform / translate / opacity），避免触发布局重排。",
      reducedSurface: "系统「减弱动态效果」偏好",
      reducedReason:
        "根部 MotionProvider 统一启用 reducedMotion='user'，自动尊重用户无障碍设置。",
    },
  },
  buttonDoc: {
    variantsTitle: "语义变体",
    variantsDesc: "覆盖主操作、次操作、描边、幽灵、高危与链接六种语义形态。",
    sizesTitle: "尺寸规格",
    sizesDesc: "四档高度（24px、28px、32px、36px）与对应方形图标按钮。",
    statesTitle: "微观交互态",
    statesDesc: "直接在画布上切换选中、加载锁宽与禁用态进行交互验收。",
  },
  badgeDoc: {
    variantsTitle: "变体与适用场景",
    variantsDesc: "按信息权重选择实底、中性、描边或警示徽标。",
    usage: {
      default: "高权重激活状态或主计数标签。",
      secondary: "中性技术元数据（如组件来源、预设标签）。",
      outline: "卡片或文档头部低干扰辅助标注。",
      destructive: "报错状态、加载失败或阻断警告。",
      ghost: "高密度列表或工具栏内的轻量行内标签。",
    },
  },
  cardDoc: {
    compositionTitle: "卡片结构与密度",
    compositionDesc:
      "提供标准与紧凑（size='sm'）两种内边距，并划分页头、正文与页脚语义槽位。",
    table: {
      slot: "槽位",
      role: "职责",
      headerRole: "承载标题、描述以及右上角 CardAction 状态徽标或按钮。",
      contentRole: "主内容区，自动继承卡片前景对比度。",
      footerRole: "底部操作按钮栏或汇总条，与卡片内边距对齐。",
    },
  },
  inputDoc: {
    statesTitle: "字段与校验态",
    statesDesc:
      "base-nova 输入框在移动端固定 16px（text-base）防 iOS 自动缩放，桌面收敛为 14px。",
    labelTitle: "标签与禁用态",
    labelDesc: "独立 Label 与禁用输入框呈现效果。",
  },
  dialogDoc: {
    interactiveTitle: "标准弹窗与高危二次确认",
  },
  popoverDoc: {
    interactiveTitle: "锚定上下文浮层",
    interactiveDesc: "点击触发器测试焦点管理、Escape 关闭与贴边自动避让定位。",
  },
  selectDoc: {
    interactiveTitle: "分组下拉单选器",
    interactiveDesc:
      "base-nova 描边触发器，支持键盘检索与紧凑高度。在 SelectContent 内请始终用 SelectGroup 包裹 SelectItem，以承接上游 p-1 同心留白。",
    table: {
      defaultUsage: "常规表单与设置弹窗内的下拉选择器（32px）。",
      smUsage: "紧凑工具栏、沙箱顶栏与双列字号下拉框（28px）。",
    },
  },
  sheetDoc: {
    interactiveTitle: "模态抽屉与桌面非模态检查器",
    interactiveDesc:
      "既可测试常规三向模态抽屉，也可直接体验 Maltor 扩展的桌面非阻塞检查器（modal=false, showOverlay=false）。",
    openNonModal: "打开非模态检查器",
    table: {
      mode: "模式",
      props: "核心属性",
      usage: "适用场景",
      modalMode: "模态抽屉",
      modalUsage: "移动端导航菜单与需要遮罩聚焦的表单面板。",
      nonModalMode: "桌面检查器",
      nonModalUsage: "实时侧边调节器（如主题定制器），保持左侧画布可继续交互。",
    },
  },
  switchDoc: {
    interactiveTitle: "即时布尔开关",
    interactiveDesc: "用于无需点击「提交」即可立刻生效的开关型偏好设置。",
    table: {
      defaultUsage: "标准设置行与字体/主题设置浮层。",
      smUsage: "沙箱工具栏等紧凑区域的开关（如极端压测开关）。",
    },
  },
  tabsDoc: {
    variantsTitle: "胶囊与下划线页签（原生滑动指示器）",
    variantsDesc:
      "由 Base UI 原生 Tabs.Indicator 驱动平滑滑动。切换下方内容面板时使用 Tabs；纯单选设置值切换请使用 SegmentedControl。",
    table: {
      defaultUsage: "适合抽屉与浮层内紧凑切换（如主题定制器的可视化 / JSON）。",
      lineUsage: "适合文档头部与宽屏二级视图导航的极简下划线页签。",
    },
  },
  toggleDoc: {
    variantsTitle: "双态工具栏按压按钮",
    variantsDesc: "用于工具栏中独立的开关状态按钮（例如自动换行、固定面板）。",
  },
  toggleGroupDoc: {
    interactiveTitle: "单选与多选工具栏切换组",
    interactiveDesc:
      "支持多选筛选条件与连体工具栏按钮；若需要带弹簧滑块的单选设置切换器，优先使用 SegmentedControl。",
  },
  tooltipDoc: {
    interactiveTitle: "四向悬停与聚焦提示",
    interactiveDesc: "鼠标悬停或键盘 Tab 聚焦以验证四方向锚定与轻延迟浮现。",
  },
  separatorDoc: {
    orientationTitle: "水平与垂直 1px 分隔线",
    orientationDesc: "用于划分纵向内容分节与横向工具栏分组的语义微发丝线。",
  },
  scrollAreaDoc: {
    previewTitle: "防抖动自定义滚动容器与原生边缘渐隐",
    previewDesc:
      "在限定高度的文件列表内滚动，检验 Base UI 无轨悬浮滚动条与平滑纯 OKLCH 垂直渐隐且不挤压内容宽度。",
  },
  resizableDoc: {
    interactiveTitle: "水平与垂直嵌套分栏",
    interactiveDesc:
      "拖动 1px 分隔线（10px 隐形热区）、双击手柄复位默认比例，或 Tab 聚焦后用方向键微调。",
    handleStyleLabel: "分隔手柄样式",
    hairlineMode: "微发丝线",
    gripMode: "带握柄",
    resetSizes: "复位比例",
    primaryLabel: "主面板",
    primaryHint: "位于嵌套垂直 ResizablePanelGroup 左上角的主舞台区域。",
    secondaryLabel: "底部停靠面板",
    secondaryHint: "垂直分栏同级面板——双击水平分隔线可恢复 64% / 36%。",
    inspectorLabel: "辅助伴随面板",
    inspectorHint:
      "右侧列，与左侧通过 1px 语义边框叠加 10px 扩展命中热区相连。",
    interactionHint:
      "支持指针拖拽、Tab + 方向键步进、双击手柄复位以及命令式 usePanelRef().resize() 调用。",
    table: {
      part: "导出项 / 扩展点",
      behavior: "能力契约",
      groupBehavior:
        "封装 react-resizable-panels 的 Group 与 Panel，内置 flex size-full 方向布局样式。",
      handleBehavior:
        "1px 视觉微发丝线居中叠加 10px（w-2.5 / h-2.5）隐形热区与语义悬停/激活令牌。",
      seamlessBehavior:
        "贴合 Γ 形工作区圆角边缘时静息全透明，仅在悬停、拖拽或键盘聚焦时浮现避让圆角与底槽的 1px 指示线。",
      refsBehavior:
        "重导出 usePanelRef、useGroupRef 及句柄/尺寸类型，保证 L4 布局始终严守 L1 封装边界。",
    },
  },
  toastDoc: {
    interactiveTitle: "非阻塞瞬时状态轻提示",
  },
  segmentedControlDoc: {
    variantsTitle: "纯文字、图标+文字与纯图标形态",
    variantsDesc:
      "基于 Base UI ToggleGroup 组合无回弹弹簧滑块；外轨总高严格对齐 Button 的 sm（28px）与 default（32px）。",
    heightParityHint:
      "外轨总高与同档 Button（sm 28px / default 32px）1:1 齐平，混排工具栏不高低错落。",
    comparisonTitle: "SegmentedControl、Tabs 与 ToggleGroup 如何选型",
    comparisonDesc: "按语义选择对应组件，确保键盘导航与 ARIA 角色准确。",
    table: {
      component: "组件",
      semantics: "语义与动效",
      whenToUse: "适用场景",
      segmentedSemantics: "单选胶囊轨道 + motion/react 弹簧滑块（layoutId）",
      segmentedUse: "不带内容面板的纯设置值切换（外观模式、视口尺寸、密度）。",
      tabsSemantics: "WAI-ARIA tablist + tabpanel + Base UI 原生滑动指示器",
      tabsUse: "切换紧跟其后的多块内容面板（如概览 / 变更 / 终端）。",
      toggleGroupSemantics: "支持单选或多选的按压按钮组",
      toggleGroupUse:
        "多选筛选标签（如 Lint + Test + Build）或富文本格式工具栏。",
    },
  },
  colorChipDoc: {
    interactiveTitle: "一体化 OKLCH 颜色编辑胶囊",
    interactiveDesc:
      "点击左侧色块可直接唤起系统原生拾色器，也可在右侧直接输入 OKLCH 色值。",
    contractTitle: "无障碍与移动端触控契约",
    contractDesc: "兼顾桌面主题定制精度与 Safari / iOS 触控可用性。",
    table: {
      aspect: "关注点",
      implementation: "实现保障",
      surfaceLabel: "一体化输入框外壳",
      surfaceValue:
        "复用 base-nova Input（border-input，深色 dark:bg-input/30），通过 indent-6 为左侧色块留出视觉嵌套空间。",
      pickerLabel: "原生拾色器聚焦与点击",
      pickerValue:
        "原生 <input type='color'> 直接渲染实时 hexValue 色圆（零内联 style），并用 has-focus-visible:ring-2 呈现清晰键盘焦点环。",
      mobileLabel: "iOS 防自动缩放",
      mobileValue:
        "继承 Input 移动端 16px（text-base md:text-sm）字号，聚焦不触发 Safari 页面缩放。",
    },
  },
  composerDoc: {
    sandboxTitle: "多端形态真视口沙箱",
    sandboxDesc:
      "将桌面、平板、390px 手机端形态与状态机分支、极端断行压测正交组合验收。",
    surfacesTitle: "桌面端与移动端形态差异规约",
    surfacesDesc:
      "复杂区块在移动端可能采用完全不同的布局与触控交互，在此显式对照验证。",
    table: {
      axis: "验收维度",
      desktop: "桌面 / Web",
      mobile: "移动端（390×844）",
      inputAxis: "输入字号",
      toolbarAxis: "工具栏与密度",
      toolbarDesktop: "完整行内工具栏、指针悬停提示与 32px 紧凑高度",
      toolbarMobile: "触控优先热区、窄屏精简操作栏、低频权限折叠进菜单",
      imeAxis: "提交与输入法",
    },
  },
  appShellDoc: {
    sandboxTitle: "集成 Γ 形工作台沙箱",
    sandboxDesc:
      "组合真实 AppShell + SidebarRail + WorkspacePanes + 全局设置大弹窗，跨桌面、平板（768px）、中屏（680px 抽屉）与手机（390px）四档视口验收。",
    states: {
      default: "默认态",
      settingsModal: "设置弹窗打开",
      collapsed: "侧栏收起",
      immersive: "移动沉浸态",
    },
    platforms: {
      macDesktop: "macOS 桌面端",
      winLinuxDesktop: "Win / Linux",
      web: "Web 浏览器",
    },
    breakpointsTitle: "响应式断点与全局模态层契约",
    breakpointsDesc:
      "基于容器宽度实测切换导航形态，全过程保持底层工作区 children 稳定挂载不卸载。",
    table: {
      tier: "断点 / 层级",
      range: "触发条件",
      behavior: "布局行为契约",
      wideTier: "宽屏 Wide",
      wideRange: ">= 1200px",
      wideBehavior:
        "停靠式 S0 可调左栏（216–400px，默认 240px）+ 12px 外圆角 S1 内嵌工作区与 6px 外槽露边。",
      expandedTier: "展开 Expanded",
      expandedRange: "768–1199px",
      expandedBehavior:
        "保持可调停靠左栏，并按剩余工作区最小宽度预算自动钳制左栏最大宽度。",
      mediumTier: "中屏 Medium",
      mediumRange: "600–767px",
      mediumBehavior:
        "左栏自动转为模态左侧 Sheet 抽屉（可切换中屏 680px 视口验证），工作区占满全宽。",
      compactTier: "窄屏 Compact",
      compactRange: "< 600px",
      compactBehavior:
        "全出血工作区 + 底部纯插槽 mobileNav（mobileImmersive=true 时隐藏）+ safe-area 与 VisualViewport 键盘避让。",
      overlaysTier: "全局模态层 Overlays",
      overlaysRange: "z-50 同级插槽",
      overlaysBehavior:
        "挂载在工作区框架之外，全局设置大弹窗覆盖整个 Γ 形外壳且绝不卸载或重置底层工作区状态。",
    },
  },
  workspacePanesDoc: {
    sandboxTitle: "多面板零卸载舞台沙箱",
    sandboxDesc:
      "先在任意面板草稿框输入内容并滚动列表，再切换 Hidden / Split / Expanded、Swap 与终端 A 方案，实时观察 Mount #1、草稿与 scrollTop 完整保留。",
    states: {
      split: "双栏 Split",
      swapped: "已互换 Swapped",
      expanded: "副栏展开",
      terminal: "终端展开",
    },
    contractTitle: "双层解耦零卸载架构",
    contractDesc:
      "将持久内容层与可调轨道层彻底分离，确保所有分栏切换均不会卸载编辑器、草稿或终端实例。",
    table: {
      mechanism: "核心机制",
      guarantee: "运行时保障",
      layerMechanism: "固定三槽持久内容层 + Resizable 交互轨道层",
      layerGuarantee:
        "main、terminal、side 始终按固定 DOM 顺序保持挂载与非零盒尺寸；隐藏/遮挡态使用 inert + 不透明 bg-card。",
      sideMechanism: "Side 三态状态机（hidden / split / expanded）+ Swap",
      sideGuarantee:
        "默认分栏宽 304px（最小 260px）；Swap 将 Side 移至宽左栏、Main 移至右栏，同时保持 LTR 拖拽方向不反转。",
      terminalMechanism: "终端 A 方案（桌面局部停靠 / 窄屏全占满）",
      terminalGuarantee:
        "容器 >= 768px 时终端仅推高宽左栏（默认 234px）；容器 < 768px 时切换为全工作区占满与一键返回。",
    },
  },
  sidebarRailDoc: {
    sandboxTitle: "三段侧栏与红线对齐沙箱",
    sandboxDesc:
      "验收三段滚动区的 OKLCH 上下轻渐隐、无分割线 48px 底栏、桌面/触屏双密度、矮窗顶部压缩与 x=8/16/24/40/64 红线标尺。",
    states: {
      default: "默认态",
      redlines: "红线标尺开启",
      shortWindow: "矮窗模拟 (<=600px)",
    },
    densities: {
      desktop: "桌面密度 (32px)",
      touch: "触屏密度 (44px)",
    },
    redlinesTitle: "五条共享水平红线坐标",
    redlinesDesc:
      "SidebarGroup、SidebarItem、SidebarBranch 与 SidebarChildItem 全部锁定在五条精确水平坐标轴上。",
    table: {
      axis: "元素锚点",
      coordinate: "X 坐标",
      anchor: "几何实现锚点",
      pillAxis: "行高亮胶囊左缘",
      pillAnchor: "px-4 分组容器内通过 -mx-2 外扩 8px（16 - 8 = 8px）。",
      iconAxis: "分组标题与父行图标",
      iconAnchor: "SidebarGroup px-4 内边距起点 + size-4（16px）图标槽位。",
      trunkAxis: "父图标中心与分支竖线",
      trunkAnchor:
        "px-4 分组内 left-2（16 + 8 = 24px），带 7px 圆角拐弯与 isLast 中线截断。",
      labelAxis: "父行文字与子行图标",
      labelAnchor: "16px 图标 + 8px 间距 = 40px；子行左侧预留 16px 占位对齐。",
      childLabelAxis: "子行文字起点",
      childLabelAnchor: "40px 子图标起点 + 16px 图标 + 8px 间距 = 64px。",
    },
  },
  preview: {
    viewportGroupLabel: "预览视口",
    viewports: {
      desktop: "桌面",
      tablet: "平板",
      medium: "中屏",
      mobile: "手机",
    },
    reset: "重置预览",
    openStandalone: "新标签打开独立预览",
    scenarioLabel: "状态分支",
    platformLabel: "宿主平台",
    densityLabel: "行密度",
    breakModeLabel: "极端压测",
  },
  surfaceCards: {
    recessedTitle: "S0 凹槽层",
    recessedToken: "bg-sidebar",
    canvasTitle: "S1 主画布与浮卡",
    canvasToken: "bg-background / bg-card + border-hairline",
    interactiveTitle: "S2 交互叠加",
    interactiveToken: "bg-accent + border-hairline-strong",
  },
  statusCards: {
    infoTitle: "信息 Info",
    infoLabel: "同步中",
    infoDesc: "后台运行流或中性只读遥测提示。",
    successTitle: "成功 Success",
    successLabel: "正常",
    successDesc: "门禁校验通过或主机在线健康态。",
    warningTitle: "警告 Warning",
    warningLabel: "待审批",
    warningDesc: "待人工确认的高优停靠态或权限提升提醒。",
    dangerTitle: "危险 Danger",
    dangerLabel: "失败",
    dangerDesc: "守护进程不可达、执行报错或不可逆高危操作。",
  },
  typeSpecimen: {
    h1Sample: "H1 页面主标题 · Page Title",
    h2Sample: "H2 章节标题 · Section Heading",
    h3Sample: "H3 卡片标题 · Card Title",
    bodySample: "Body SM · 标准工作区列表行与表单说明正文。",
    proseSample: "Prose · 面向中英双语长文阅读的 65ch 行宽与 1.65 舒展行高。",
    labelSample: "Label XS · 元数据与徽标",
    proseTitle: "验证摘要",
    summary: "核心结论",
    result: "全部自动化质量门禁已通过。",
    details: "查看详细验证证据",
    command: "执行命令",
    emphasis: "英文斜体生效且中文禁止伪斜体倾斜",
    strikethrough: "已废弃的旧版行内脚本",
    bulletOne: "统一 OKLCH 界面表面与代码/终端配色",
    bulletNested: "零运行时 CDN 请求，字体全部本地随包按需加载",
    bulletTwo: "正文字号与代码字号支持按比例独立缩放",
    orderedHeading: "验证步骤",
    stepOne: "运行全量类型检查、oxlint 门禁与 Vitest 契约测试",
    stepTwo: "在浅色与深色模式下分别检查桌面 1280px 与手机 390px 视图",
    checklistHeading: "GFM 任务清单",
    taskDone: "切换全部原语至 shadcn base-nova 并通过 WCAG AA 对比度门禁",
    taskTodo: "完成独立只读审计后再合并主分支",
    quotePrimary:
      "设计令牌作为唯一真实来源，在 apps/web 与 apps/design-system 之间 1:1 共享。",
    quoteNested: "嵌套引用通过柔和的 3px 左侧竖线清晰区分层级。",
    tableHeading: "各表面字号与渲染耗时",
    tableColSurface: "渲染表面",
    tableColToken: "字号令牌",
    tableColLatency: "耗时",
    output: "控制台输出",
    note: "附注",
    duration: "耗时",
    monoLabel: "等宽数字动态遥测",
    elapsedLabel: "耗时",
    tokensLabel: "Token 数",
    simulateTick: "模拟跳动",
    resetCounter: "复位",
  },
  primitivesMatrix: {
    selectedButton: "切换选中态",
    loadingButton: "同步主机",
    toggleLoading: "切换加载态",
    disabledButton: "禁用态",
    states: {
      default: "默认 Default",
      hover: "悬停 Hover",
      active: "按压 Active",
      focusVisible: "聚焦 Focus-Visible",
      selected: "选中 Selected",
      loading: "加载 Loading",
      disabled: "禁用 Disabled",
      error: "错误 Error",
    },
    inputLabel: "主机地址",
    inputPlaceholder: "http://127.0.0.1:14310",
    inputHint: "移动端自动保持 16px 字号以防止 iOS Safari 缩放。",
    invalidInputLabel: "无效地址",
    invalidInputValue: "not-a-valid-url",
    invalidInputError: "必须以 http://127.0.0.1 或 https:// 开头。",
    toastSampleInfo: "正在同步主机元数据",
    toastSampleSuccess: "主题包已保存并生效",
    toastSampleWarning: "工作区任务等待人工审批",
    toastSampleError: "14310 端口守护进程不可达",
    toastSampleLoading: "正在执行工作区校验…",
    toastSampleUndoTitle: "已归档 Agent 会话",
    toastSampleUndoDesc: "5 秒内可点击撤销恢复该会话。",
    toastUndoAction: "撤销",
    toastUndoneResult: "已恢复 Agent 会话",
    triggerInfoToast: "信息提示",
    triggerSuccessToast: "成功提示",
    triggerWarningToast: "警告提示",
    triggerErrorToast: "错误提示",
    triggerUndoToast: "撤销操作",
    triggerAsyncToast: "异步 Promise",
  },
  dialogSpecimen: {
    openStandard: "打开标准弹窗",
    openDestructive: "打开高危二次确认",
    standardTitle: "工作区配置",
    standardDesc: "弹窗统一提供焦点陷阱、Escape 关闭与语义表面海拔。",
    destructiveTitle: "移除远程主机",
    destructiveDesc:
      "确定断开并删除「{{name}}」吗？该主机上活跃的 Agent 会话将分离。",
    confirmAction: "移除主机",
    confirmedToast: "已确认高危弹窗操作",
    note: "所有不可逆破坏性操作均必须提供动词 + 宾语二次确认。",
  },
  toastSpecimen: {
    note: "Toast 在应用根部挂载唯一 Toaster，图标按 4 组状态语义色自动着色，原生支持 Undo 操作按钮与 toast.promise() 异步流转。",
  },
  composerScenarios: {
    states: {
      ready: "就绪",
      streaming: "流式生成",
      approval: "待审批",
      longPrompt: "长文本",
      error: "报错",
    },
    placeholder: "输入指令让 Maltor 规划、调研或修改…",
    longPrompt:
      "请对比 packages/ui 与 apps/web 的主题令牌同步链路，确认暗色模式、Warm Parchment 主题包以及 xterm ANSI 16 色在 390px 移动端和 1280px 桌面端都能无抖动热切换。",
    textareaAriaLabel: "Agent 指令输入框",
    attachLabel: "添加上下文",
    modeLabel: "编码",
    modelLabel: "Gemini Neon",
    sendLabel: "发送指令",
    stopLabel: "停止运行",
    hostBadgeLabel: "本机",
    contextLabel: "上下文",
    approvalBanner: "待审批：允许在 worktree 中运行 pnpm check",
    errorBanner: "上一轮执行超时，请重试或查看守护进程日志",
    streamingBanner: "Agent 正在流式输出…",
    attachToast: "已触发附件菜单",
    stoppedToast: "已停止当前运行",
    submittedToast: "指令已发送",
    imeHint: "内置 Safari / WebKit 中文输入法 keyCode 229 防误发守卫。",
  },
  appShellSpecimen: {
    brand: "壳层框架",
    workspaceTitle: "主舞台 · 布局预览",
    breakWorkspaceTitle:
      "主舞台 · 超长无断行工作区标题横向溢出压测校验标识-0042",
    fullscreenToggle: "全屏态",
    immersiveToggle: "移动沉浸",
    overlayToggle: "移动全屏层",
    openSettings: "设置弹窗",
    sideToggle: "切换副栏",
    terminalToggle: "切换终端",
    primaryStageTitle: "主舞台 Primary Stage",
    primaryStageDesc:
      "在下方切换平台避让、全屏释放、窄屏模式，或触发全局设置大弹窗验证底层保活。",
    secondaryInspectorTitle: "副栏检查器 Secondary Inspector",
    secondaryInspectorDesc:
      "零业务伴随面板占位槽位，与主舞台共同挂载于 WorkspacePanes 中。",
    terminalBufferTitle: "终端缓冲区 Terminal Buffer",
    terminalBufferLine: "就绪 — 零业务终端占位表面",
    mountBadge: "挂载 #{{count}}",
    draftLabel: "实时工作区草稿（保活探针）",
    draftPlaceholder: "输入草稿文本，再打开并关闭设置弹窗…",
    draftDefault:
      "修改这段文字，再从侧栏底部或顶栏齿轮打开「全局设置大弹窗」并关闭——挂载 #1 与草稿内容将完整保留。",
    persistenceHint:
      "全局设置弹窗挂载于 AppShell 的同级 overlays 插槽（z-50），开关全程不会卸载 WorkspacePanes。",
    sidebarQuickGroup: "快捷入口",
    sidebarQuickHome: "总览",
    sidebarQuickInbox: "动态",
    sidebarItemsGroup: "工作区条目",
    sidebarItemPrefix: "工作区条目",
    sidebarChildPrefix: "嵌套子项",
    sidebarLinkItem: "锚点链接项",
    sidebarMoreAction: "更多操作",
    hostStatusPlaceholder: "状态占位",
    settingsButtonLabel: "设置",
    mobileNavWorkspace: "主舞台",
    mobileNavInspector: "检查器",
    mobileNavSettings: "设置",
    overlayBannerTitle: "移动端全屏覆盖层",
    overlayBannerDesc:
      "在 Compact 窄屏下对底层 <main> 施加 inert，同时保持工作区组件树挂载不丢失状态。",
    closeOverlay: "关闭覆盖层",
    settingsModal: {
      title: "全局设置大弹窗占位",
      description:
        "零业务响应式模态弹窗，通过 AppShell 的 z-50 overlays 插槽覆盖整个 Γ 形外壳。",
      categoriesLabel: "设置分类",
      catAppearance: "外观偏好",
      catWorkspace: "工作区布局",
      catShortcuts: "快捷键",
      catNetwork: "连接占位",
      placeholderPrefDesc:
        "零业务占位偏好控件，用于验收桌面端居中双栏与移动端全高安全区弹窗体验。",
      placeholderSwitchA: "占位布尔开关 A",
      placeholderSwitchB: "占位布尔开关 B",
      placeholderSelectLabel: "占位密度选项",
      placeholderOptStandard: "标准",
      placeholderOptCompact: "紧凑",
      persistenceProofNote:
        "关闭此弹窗后可确认底层工作区始终停留在「挂载 #1」，且草稿输入内容丝毫未重置。",
      close: "完成",
    },
  },
  workspacePanesSpecimen: {
    sideGroupLabel: "副栏状态",
    sideHidden: "隐藏",
    sideSplit: "双栏",
    sideExpanded: "展开",
    swapButton: "互换 Swap",
    terminalButton: "终端（A 方案）",
    resetButton: "复位",
    mainTitle: "主舞台 Main",
    mainSubtitle: "固定挂载于持久槽位 0",
    sideTitle: "副栏 Side",
    sideSubtitle: "固定挂载于持久槽位 2",
    terminalTitle: "终端 Terminal",
    terminalSubtitle: "桌面停靠宽左栏下方（A 方案），窄屏全舞台占满",
    mountBadge: "挂载 #{{count}}",
    scrollLabel: "scrollTop",
    draftLabel: "非受控草稿探针",
    draftDefaultMain: "主舞台草稿——修改后点击互换或展开验证保活…",
    draftDefaultSide: "副栏草稿——隐藏或互换期间始终保活不卸载…",
    draftDefaultTerminal: "echo '终端草稿在开关切换后保持原样'",
    rowPrefix: "可滚动占位行",
    terminalRowPrefix: "stream-line",
    probeHint:
      "在任意草稿框打字并滚动列表，再切换互换、展开、隐藏、双栏或终端——各面板始终保持「挂载 #1」、草稿与 scrollTop。",
    returnFromTerminal: "返回舞台",
    handleHorizontalLabel: "调整主栏与副栏宽度",
    handleVerticalLabel: "调整主栏与终端高度",
  },
  sidebarRailSpecimen: {
    densityDesktop: "桌面 32px",
    densityTouch: "触屏 44px",
    shortWindowToggle: "矮窗模拟 (<=600px)",
    redlinesToggle: "红线标尺",
    railWidthLabel: "宽度",
    railHeightLabel: "高度",
    topGroupLabel: "顶部固定区",
    quickOverview: "总览入口",
    quickCommand: "命令入口",
    quickActivity: "最近动态",
    primaryGroupLabel: "红线原语示例",
    activeRowLabel: "当前选中行",
    branchParentLabel: "可折叠分支父项",
    branchChildOne: "子分支项 1",
    branchChildTwo: "子分支项 2",
    branchChildThree: "末项子分支 (isLast)",
    linkRowLabel: "原生链接行",
    trailingMeta: "2分钟",
    moreActionLabel: "更多操作",
    overflowGroupLabel: "滚动溢出列表 (16+)",
    overflowItemPrefix: "导航条目",
    breakLongPrefix: "超长导航条目",
    footerSettings: "设置",
    footerHostStatus: "健康占位",
    legendTitle: "红线坐标对照",
    legendHint:
      "开启红线标尺可逐像素核对图标左缘、分支竖线（x=24）与文字起始列是否严丝合缝。",
    scrollFadeHint:
      "滚动中部列表可观察上下 14px OKLCH 动态轻渐隐，同时底部 48px 固定区严格无顶部分割线。",
  },
  messageScrollerDoc: {
    interactiveTitle: "自动跟随与回到底部",
    interactiveDesc:
      "向上滚动暂停自动跟随并显示悬浮回底按钮，点击回底或追加新回合观察自动滚底行为。",
  },
  messageScrollerSpecimen: {
    hint: "向上滚动可触发回到底部悬浮按钮，或点击追加新回合观察自动跟随。",
    appendButton: "追加回合",
    resetButton: "重置",
    userRole: "你",
    assistantRole: "Maltor Agent",
    appendedUser: "用户追问回合 #{{count}}（设为 scrollAnchor 锚点）。",
    appendedAssistant: "助手回复 #{{count}} 已平滑流式追加至当前视口。",
  },
  messageDoc: {
    layoutTitle: "回合对齐与连续分组",
    layoutDesc:
      "当前用户消息右对齐（align=end），助手连续输出通过 MessageGroup 归组呈现。",
  },
  messageSpecimen: {
    you: "你",
    userPrompt: "检查当前 worktree 状态并验证全部质量门禁。",
    assistantFirst:
      "全部 26 个 shadcn base-nova 原语已完成同步，零 Radix、零 Lucide 依赖。",
    assistantGhost:
      "Ghost 变体气泡自动与 MessageHeader / MessageFooter 左缘齐平，适合长文助手输出。",
  },
  bubbleDoc: {
    variantsTitle: "七种语义表面变体",
    variantsDesc:
      "七种语义 Bubble 变体均随当前界面主题包与浅深色外观实时联动。",
    reactionsTitle: "左右对齐与反应徽标",
    reactionsDesc:
      "使用 BubbleReactions 将紧凑反应组锚定至气泡边缘，无需手写绝对定位。",
  },
  bubbleSpecimen: {
    sampleText: "语义 {{variant}} 气泡表面示例。",
    reactionEnd: "已验证 Shiki 4 实时换肤与懒加载 chunk 隔离。",
    reactionStart: "@maltor/ui 全部 159 条测试通过。",
  },
  markerDoc: {
    variantsTitle: "三种标记变体",
    variantsDesc:
      "default 用于系统提示行，separator 用于居中日期或检查点分隔，border 用于带底边章节注记。",
  },
  markerSpecimen: {
    defaultNote: "已连接本地 maltord（127.0.0.1:14310）",
    separatorDate: "今天",
    checkpoint: "检查点 · feat/walking-skeleton",
    borderNote: "校验门禁全部通过（0 错误）",
  },
  traceDoc: {
    statesTitle: "活动状态与可折叠轨迹",
    statesDesc:
      "TraceLine 表达运行中（shimmer）、已完成、待执行与错误态；需要展开详情时外包 TraceCollapsible。",
  },
  traceSpecimen: {
    runningTitle: "正在检查 Streamdown 懒加载分块边界",
    thoughtTitle: "已思考 420ms",
    thoughtBody:
      "已核实 rehype-harden 在非通配前缀缺少 defaultOrigin 时会抛错，现统一兜底 https://maltor.invalid。",
    nestedTitle: "已更新 Markdown 正文排版与 CSS 门禁",
    pendingTitle: "等待最终 pnpm check 全仓门禁校验",
    errorTitle: "已在流式模式下拦截外部追踪图片",
  },
  attachmentDoc: {
    statesTitle: "生命周期状态",
    statesDesc:
      "AttachmentGroup 以横向滚动条排布 done / uploading / processing / error / idle 五种状态的附件卡片。",
    sizesTitle: "尺寸与方向",
    sizesDesc: "支持 default / sm / xs 三档横向尺寸与紧凑纵向卡片布局。",
  },
  attachmentSpecimen: {
    downloadLabel: "下载附件",
    downloadToast: "已触发附件下载操作",
    uploading: "上传中… 64%",
    processing: "索引解析中…",
    errorDesc: "超过 25 MB 大小限制",
    removeLabel: "移除附件",
    removeToast: "已移除附件",
    idleDesc: "等待上传",
  },
  collapsibleDoc: {
    interactiveTitle: "受控折叠展开",
    interactiveDesc:
      "Base UI Collapsible 通过 render prop 与 Button 组合，用于文件树与渐进式详情区域。",
  },
  collapsibleSpecimen: {
    fileCount: "{{count}} 个文件",
  },
  markdownDoc: {
    sandboxTitle: "流式与静态双模式真视口沙箱",
    sandboxDesc:
      "切换 Streaming / Static 模式、可暂停/继续/重放真实吐字、临时调试 fade/blur 动效与光标、对照「半截未闭合语法」补全与受控 file:// 徽章，并在 390px 移动端验证长 URL 与宽表格不溢出。",
    modeLabel: "Markdown 模式",
    modes: {
      streaming: "流式 Streaming",
      static: "静态 Static",
    },
    securityTitle: "安全策略与按需懒加载契约",
    securityDesc:
      "覆盖流式对话与静态文件预览的 rehype-harden 默认安全策略、受控 file:// 徽章边界、流式动效隔离与动态分包边界。",
    table: {
      policy: "约束维度",
      streaming: "流式模式（streaming）",
      static: "静态模式（static）",
      imagesPolicy: "图片安全（rehype-harden）",
      imagesStreaming: "默认拦截所有外链、data:、blob: 与相对路径图片",
      imagesStatic:
        "仅显式传入 allowRelativeImages=true 时放行本地相对图片；外链与 data: 仍拦截",
      linksPolicy: "链接与安全弹窗",
      linksBehavior:
        "拦截 javascript: / data: 等危险协议；点击安全外链弹出 Base UI Dialog 二次确认",
      fileLinksPolicy: "受控 file:// 文件徽章",
      fileLinksBehavior:
        "未传 onFileOpen 默认拦截；传入后仅将本地路径与行号渲染为可聚焦 <button> 徽章（永不渲染 <a href='file://'>），拦截远程主机与伪造标签",
      motionPolicy: "吐字动效与光标",
      motionStreaming:
        "仅 isAnimating=true 时按 fade/blur 与 circle/block 生效，遵守 prefers-reduced-motion",
      motionStatic: "即使传入 isAnimating=true 也一律关闭",
      chunksPolicy: "懒加载分包",
      chunksValue:
        "streamdown（含 styles.css）、mermaid、katex（含样式）与 Shiki 语法均不进入首屏入口 chunk",
    },
  },
  markdownSpecimen: {
    replayStream: "重放流式输出",
    pauseStream: "暂停",
    resumeStream: "继续",
    incompleteToggle: "半截未闭合语法",
    incompleteHint:
      "切换顶部 Streaming / Static，直观对比流式 remend 自动补全与 Mermaid 围栏门控，以及静态模式的原样残缺文本。",
    incompleteSpecimens: {
      bold: "未闭合加粗（**）",
      link: "未闭合链接（[text](url）",
      math: "未闭合公式（$$）",
      mermaid: "未闭合 Mermaid 围栏",
    },
    animatedLabel: "吐字动效",
    animated: {
      fade: "淡入",
      blur: "微模糊",
      none: "关闭",
    },
    caretLabel: "光标",
    caret: {
      none: "无",
      circle: "圆点",
      block: "方块",
    },
    linkConfirmedToast: "已通过 Base UI 弹窗确认打开链接",
    fileOpenedToast: "已触发受控 file:// 文件回调",
    labels: {
      copyCode: "复制代码",
      copied: "已复制",
      loading: "正在加载 Markdown…",
      mermaidAriaLabel: "Mermaid 图表",
      mermaidError: "图表渲染失败",
      linkSafetyTitle: "打开外部链接",
      linkSafetyDescription: "在离开 Maltor 前请核对目标链接地址是否可信。",
      linkSafetyCancel: "取消",
      linkSafetyConfirm: "打开链接",
      copyLink: "复制链接",
      close: "关闭",
    },
  },
} satisfies TranslationResource;
