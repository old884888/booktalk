/**
 * 动效令牌：全站三个动作（下拉 bloom / 分段药丸 / 卡片翻面）共用这一份时长与曲线。
 * 数字来自《三处交互动效-技术细节与提示词》§1.1、§2.2、§3.2、§4.2。
 * 改数字先改那份文档，再改这里——不在这里的临时数字不要写进组件。
 */

/** 通用时长：收起要快、进场可以慢一点 */
export const MOTION_DURATION = {
  /** 按压反馈：只够看见一下 */
  press: 90,
  /** 退场、小反馈 */
  fast: 150,
  /** 常规进场 */
  normal: 260,
  /** 大块进场 */
  slow: 420,
} as const

/** 曲线：入场一律强减速，绝不用 ease-in 进场 */
export const MOTION_EASE = {
  decelerateStrong: 'cubic-bezier(0.23, 1, 0.32, 1)',
  springSoft: 'cubic-bezier(0.34, 1.3, 0.64, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  accelerate: 'cubic-bezier(0.4, 0, 1, 1)',
} as const

/**
 * 图一：面板从触发器贴着的那条边撑开。
 * 参数与 `下拉弹层动效-最小可跑示例.html` 逐字对齐：620ms、0.36×0.5 起手、47% 处过冲到 1.015×1.032。
 * 关键在「快起手 + 长收尾」：头 80ms 就走完九成行程，剩下 500ms 是一段慢慢收的尾巴，
 * 这个「先甩出去再收」才是弹，不是匀速放大。
 */
export const BLOOM = {
  enterMs: 620,
  leaveMs: 160,
  /** 减少动态时只留这一下淡入 */
  reducedMs: 120,
  /** 40% 处已经清晰、不透明：看得清比长完早到 */
  clearAt: 0.4,
  /** 47% 处轻微过冲，此时速度归零；之后长尾收回 1。高度先长、宽度后追，所以起始 x 小于 y */
  peakAt: 0.47,
  from: { opacity: 0, blurPx: 8, scaleX: 0.36, scaleY: 0.5 },
  peak: { scaleX: 1.015, scaleY: 1.032 },
  leaveTo: { opacity: 0, blurPx: 3, scaleX: 0.74, scaleY: 0.68 },
  /**
   * 进场曲线。CSS 的 `animation-timing-function` 是「按关键帧区间」取的，
   * 所以两段（0→47%、47%→100%）都要用它；WAAPI 里必须写成每一帧的 easing，
   * 写成动画级 easing 会把整条时间轴压扁——那正是之前「冲一下然后干等」的根源。
   */
  enterEase: 'cubic-bezier(0.16, 0.84, 0.3, 1)',
  leaveEase: 'cubic-bezier(0.4, 0, 0.2, 1)',
  /** 面板与触发器的间距（等于 Tailwind `mt-2`），翻到上方时改由 mb-2 承担 */
  panelGap: 8,
} as const

/** 图二：分段药丸，WAAPI 逐帧算，形状写进每一帧 */
export const SEGMENT = {
  durationMs: 520,
  frames: 40,
  /** 主行程占前 62% */
  travel: 0.62,
  /** 前 12% 不拉长：先走再长 */
  stretchDelay: 0.12,
  /** 最多多出 0.2 格，跨两格也不要变橡皮筋 */
  stretch: 0.2,
  /** 收尾后缘多走 0.0068 × 行程，只凹一次 */
  tail: 0.0068,
} as const

/** 图三：卡片当场翻面，长成大图 */
export const FLIP = {
  openMs: 660,
  closeMs: 620,
  backdropMs: 360,
  /** 落定后才让文件名浮入 */
  settleMs: 680,
  /** 落地后再淡出，避免硬切 */
  landMs: 200,
  reducedMs: 120,
  openEase: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
  closeEase: 'cubic-bezier(0.4, 0, 0.2, 1)',
  maxWidthPx: 1120,
  viewportWidthRatio: 0.92,
  viewportHeightRatio: 0.78,
  /** 纵向再上移 6px，视觉才真的居中 */
  liftPx: 6,
  backdropBlurPx: 18,
  backdropSaturate: 1.08,
} as const
