# Aesthetic Skill: `skill_aperture_reveal`（孔洞穿行与空间揭示美学技能）

## 适用范围
仅作用于 Stage 1 判定的 **`Weave`（Piercing / Threading）** 段落（穿过拱门、门框、桥洞、柱间负空间）。

## 核心导演心法：从“生硬钻洞”升维到“框式构图与戏剧揭示（Frame-within-a-Frame Reveal）”
- **反面教材（Literal Geometry）**：贴边擦碰门柱匀速冲过，近景门柱边缘产生剧烈周边光流导致观众眩晕，毫无空间明暗转场的戏剧张力。
- **导演级美学升维（Artistic Choreography）**：
  1. **框式构图对齐（Frame-within-a-Frame）**：进入孔洞前，优先对齐孔洞负空间中轴线（遵循 Warren & Whang $A/S \ge 1.3$ 安全裕度），把门框/拱洞当作天然前景画框，框住门后远方的主体或光亮区域。
  2. **光流呼吸节奏（Dip-at-Aperture Reveal）**：
     - 由于近景门柱深度 $Z$ 骤降导致光流 $v/Z$ 飙升，采用 **`DipAtAperture_EaseOut`** 速度曲线：
     - 入孔前轻微蓄力减速（Anticipation）→ 穿过最窄截面时稳态低速通过（防眩晕）→ 穿出进入开阔/明亮空间后平滑加速舒展，制造“先抑后扬、豁然开朗”的电影揭示感（Dark-to-Light Reveal）。
     - 推荐 `speedTier = "SlowToMedium"`, `relativeSpeedGain` $\in [0.60, 0.80]$。
  3. **广角纵深与光流焦点（Wide Lens & FOE）**：
     - 纵深钻入孔洞时采用 `Orientation = Forward` 对齐光流扩张焦点（FOE），横向掠过孔洞时用 `Lock` 制造层状视差；
     - 焦距推荐偏广角 `focalLengthMm` $\in [24, 34]$，扩大视场角、放大穿越纵深感并缓解窄通道压迫。
  4. **绝对红线**：严禁碰撞门柱与顶部拱券，严格保持 `Roll = 0°`。

## 本 Skill 输出字段约束（填入该 Segment）
- `composition`: `{ "framingRule": "Center", "elevationBias": "EyeLevel", "focalLengthMm": 24-34, "occlusionPolicy": "CenterInAperture" }`
- `pacing`: `{ "speedTier": "SlowToMedium", "relativeSpeedGain": 0.60-0.80, "curveProfile": "DipAtAperture_EaseOut", "durationRatio": <适中占比> }`
- `directorialNote`: 用 1 句话说明如何利用门框/明暗对比与过孔减速制造空间揭示感。
