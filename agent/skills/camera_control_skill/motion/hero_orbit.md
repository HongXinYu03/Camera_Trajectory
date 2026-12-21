# Aesthetic Skill: `skill_hero_orbit`（独立主体英雄环绕美学技能）

## 适用范围
仅作用于 Stage 1 判定的 **`Orbit`（Wrapping）** 段落。

## 核心导演心法：从“绕圈监控”升维到“英雄镜头（Hero Shot）”
- **反面教材（Literal Geometry）**：匀速水平贴地画圆，广角导致雕塑变形，背景高速旋转引发频闪（Judder），观众看不清主体细节。
- **导演级美学升维（Artistic Choreography）**：
  1. **视觉驻留降速（Visual Dwell Slowdown）**：依据 Two-Thirds Power Law 与 ASC 7 秒法则，环绕段必须显著降速，给观众充裕时间消化主体的三维形态。
     - 平面圆弧环绕：`speedTier = "Slow"`, `relativeSpeedGain` $\in [0.55, 0.70]$；
     - 3D 螺旋升降环绕（同时具高曲率与挠率）：依据 One-Sixth Power Law 进一步降速至 `relativeSpeedGain` $\in [0.45, 0.60]$。
  2. **优雅仰俯与微升（Motivated Elevation）**：
     - 面对高大独立主体（纪念碑、雕像、塔楼），优先采用微低机位仰拍起幅（`elevationBias = "LowToEye"` 或 `"SlightRise"`），赋予庄重威严感；
     - 避免死板的纯水平固定高度，允许柔和的 5%–15% 垂直微升增强空间流动性。
  3. **构图与焦段美学（Toric Framing & Compression）**：
     - 构图法则默认 `framingRule = "Center"`，锚点 `targetAnchor` 严格锁定主体视觉重心（非笔触中心），预留 10% 顶部留白（Headroom）；
     - 焦距推荐标准至中焦 `focalLengthMm` $\in [38, 50]$，抑制近景透视畸变，微微压缩背景以突出主体。
  4. **绝对红线**：`Roll = 0°`（地平线锁定），保持 Line-of-Sight 防遮挡。

## 本 Skill 输出字段约束（填入该 Segment）
- `composition`: `{ "framingRule": "Center", "elevationBias": "LowToEye|SlightRise|EyeLevel", "focalLengthMm": 38-50, "occlusionPolicy": "MaintainLineOfSight" }`
- `pacing`: `{ "speedTier": "Slow", "relativeSpeedGain": 0.45-0.70, "curveProfile": "EaseInOut_CurvatureSlowdown", "durationRatio": <较高占比> }`
- `directorialNote`: 用 1 句话说明为何如此调度（如利用低机位与慢速驻留凸显纪念碑体量感）。
