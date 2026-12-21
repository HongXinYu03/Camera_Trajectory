# Aesthetic Skill: `skill_implicit_zoom`（隐式光学变焦美学技能 — Zoom In / Zoom Out）

## 设计定位（Why Implicit Zoom?）
用户在 2D 画布上只绘制空间笔触，**不手动操作焦距滑块**。本 Skill 将光学变焦（`Zoom In` / `Zoom Out`）作为隐藏在笔触意图里的**隐式光学自由度（Latent Optical DoF）**，由 VLM 根据每段的交互原语、叙事动机与风格基调自动激发，在不改变空间路线的前提下大幅增强聚焦张力、空间揭示感与背景透视压缩。

---

## 核心导演心法：电影级光学呼吸 vs 廉价监控变焦
- **反面教材（Amateur / CCTV Zoom）**：毫无动机地大幅度剧烈变焦（如 24mm 猛拉到 85mm）、在平移扫景中胡乱缩放导致空间透视错乱、或变焦起停生硬缺乏物理阻尼。
- **导演级隐式变焦准则（Motivated Optical Breathing）**：
  1. **克制幅度原则**：单段光学变焦幅度通常控制在 **$\Delta f \in [6\text{mm}, 16\text{mm}]$** 之间，追求“观众感受到情绪聚焦或视野豁然开朗，但不会出戏地意识到镜头在变焦”的高级电影质感。
  2. **动焦同步原则（Motion-Coupled Zoom）**：变焦必须与机身空间运动同频缓动（Ease-In-Out），严禁在机身完全静止时突兀硬推/硬拉（除非末段极轻微的落幅呼吸 `SubtleSettleZoom`）。
  3. **焦段安全边界**：全局焦距限制在 **`[22mm, 65mm]`** 内（防止超广角边缘桶形畸变或超长焦引发画面剧烈放大抖动）。

---

## 四大笔触意图 → 隐式 Zoom 触发规则表

| 触发场景 / 笔触意图 | `zoomIntent` | 推荐焦段区间 `focalStartMm → focalEndMm` | `zoomCurve` | 电影美学动机 |
| :--- | :--- | :--- | :--- | :--- |
| **1. `Orbit` 环绕独立主体（入段聚焦 / 尾段定格）** | `"ZoomIn"`（入段或全程微推） | `30–34mm → 38–46mm` | `EaseInOut_Gentle` | 收紧焦距消除近景透视畸变，微微压缩背景，把主体（水果车、雕塑、灯球）推向“英雄镜头”质感 |
| **2. `Dolly-In` 推向主体 / 笔触终点指向某视觉焦点** | `"ZoomIn"` | `32–36mm → 44–52mm` | `EaseIn_Focus` | 物理推近叠加柔和光学放大，使观众注意力与情绪在落幅处自然坍缩到细节主体 |
| **3. `Weave` 穿孔揭示（出拱门/树隙进入开阔空间）** | `"ZoomOut"` | `34–38mm → 24–28mm` | `HoldInAperture_EaseOut` | 穿过窄口时保持稳定焦段防眩晕，穿出瞬间平滑拉宽广角，制造“豁然开朗”的空间揭示（Reveal） |
| **4. 从 `Orbit` 切回开阔 `Path Follow` / `Truck` 巡航** | `"ZoomOut"` | `38–44mm → 28–32mm` | `SmoothTransition` | 结束近距细看后平滑打开视场角，释放广场/街道纵深与前景运动视差 |
| **5. `Dolly-Out` 后拉揭示（仅限 `style_epic` 高大宏伟地标）** | `"SubtleDollyZoom"` | `30–34mm → 40–46mm`（机身退后同时微幅 Zoom In） | `EaseInOut_Dramatic` | 审慎使用的轻量希区柯克变焦（Vertigo），在保持主体占屏比的同时拉伸背景空间，制造史诗震撼感（`style_contemplative` 默认禁用，改用 `"Hold"` 或 `"ZoomOut"`） |
| **6. 建筑立面纯平移扫描（`Truck + Lock` / `Pedestal + Lock`）** | `"Hold"` | 保持 `35–45mm` 不变 | `Constant` | 保持建筑竖直线条比例与横向运动视差稳定，避免无动机缩放破坏构图冷静感 |

---

## 与导演风格 Skill 的协同调制（Style Modulation）
- **`style_contemplative`**：变焦幅度缩减至 `6–10mm`，禁用 `SubtleDollyZoom`，优先 `Hold` 与极柔和的 `EaseInOut_Gentle`。
- **`style_epic`**：允许较明显揭示变焦（`10–16mm`），在宏大后拉段允许启用 `SubtleDollyZoom`。
- **`style_intimate`**：偏向中长焦区间的温柔 `ZoomIn`（`40mm → 55mm`），强化背景虚化与亲密叙事感。
- **`style_exploratory`**：偏向广角区间的灵动 `ZoomOut`（`34mm → 24mm`），放大空间穿越纵深。

---

## 本 Skill 输出字段约束（扩展填入每个 Segment 的 `composition`）
在原有字段基础上，为每个 Segment 的 `composition` 增加以下 4 个字段（Blender 端据此平滑写入 `camera.data.lens` F-Curve，并在段交界混合区内保证 $C^1$ 连续）：

```json
"composition": {
  "framingRule": "Center",
  "elevationBias": "SlightRise",
  "zoomIntent": "ZoomIn | ZoomOut | Hold | SubtleDollyZoom",
  "focalStartMm": 32,
  "focalEndMm": 42,
  "zoomCurve": "EaseInOut_Gentle | EaseIn_Focus | HoldInAperture_EaseOut | SmoothTransition | Constant",
  "zoomRationale": "用 1 句话说明为何该段笔触意图隐式触发此变焦方向与幅度。"
}
```
