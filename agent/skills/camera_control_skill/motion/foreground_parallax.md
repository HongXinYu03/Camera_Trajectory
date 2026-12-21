# Aesthetic Skill: `skill_foreground_parallax`（前景视差巡航与推拉揭示美学技能）

## 适用范围
作用于 Stage 1 判定的 **`Truck`、`Path Follow`、`Pedestal`、`Dolly`** 段落。

## 核心导演心法：从“呆板平推”升维到“三层景深调度与节奏对比”
- **反面教材（Literal Geometry）**：对着墙面或街道机械匀速平推，画面扁平缺乏前景层次，且与前后环绕/穿行段完全同速、毫无呼吸感。
- **导演级美学升维（Artistic Choreography）**：
  1. **三层景深与前景视差（Deep Staging & Foreground Parallax）**：
     - `Truck`（横移）时，留意画面前景中的路灯、树干、栏杆或建筑边缘，主动利用前景与中背景的相对滑移速度差强化 3D 立体感；
     - `Truck + Aim` 或 `Path Follow + Aim` 侧向注视地标时，使用 **`RuleOfThirds`（三分法）** 并在相机行进方向留出前置空间（Lead Room），避免主体顶边压迫。
  2. **快慢节奏对比（Pacing Contrast & $1/f$ Rhythm）**：
     - 在开阔广场/道路的 `Path Follow` 直线段，由于曲率极低，依据 Two-Thirds Power Law 应主动提速至 **`MediumFast`**（`relativeSpeedGain` $\in [0.90, 1.15]$），与前后慢速的 `Orbit` / `Weave` 形成鲜明的“慢看—快移—慢穿”电影呼吸感；
     - `Truck` 横移需遵守 ASC 7 秒法则控制背景滑移速度（`speedTier = "Medium"`, `relativeSpeedGain` $\in [0.80, 0.95]$）。
  3. **推拉与升降的叙事修辞（Push-In / Pull-Back / Crane）**：
     - `Dolly-In`（推近）：采用末端 `Ease-In` 渐停聚焦情绪（`focalLengthMm` 35–48mm）；
     - `Dolly-Out`（拉远）：若位于整条笔触尾段，建议配合轻微拉升（`elevationBias = "CraneUp"`）实现电影级 **Pull-Back Crane Reveal（后拉摇臂宏大落幅）**；
     - `Pedestal`（升降）：采用 `EaseInOut`，底部微仰稳起、顶部微俯渐停揭示空间全貌。
  4. **起落幅定格（Hold & Settle）**：若本段是整条笔触的第一段或最后一段，首尾自动加入柔和缓入/缓出与短暂落幅定格。

## 本 Skill 输出字段约束（填入该 Segment）
- `composition`: `{ "framingRule": "RuleOfThirds|Center", "elevationBias": "EyeLevel|LowToHigh|CraneUp", "focalLengthMm": 28-45, "occlusionPolicy": "AllowForegroundWipe|AvoidObstacle" }`
- `pacing`: `{ "speedTier": "Medium|MediumFast|SlowToMedium", "relativeSpeedGain": 0.65-1.15, "curveProfile": "CurvatureAdaptive_Cruise|SmoothCruise|EaseInFocus", "durationRatio": <按路径长度与速度反比分配> }`
- `directorialNote`: 用 1 句话说明如何利用前景视差、引导线或快慢对比增强该段的电影感。
