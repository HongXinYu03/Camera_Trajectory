---
name: camera-control-skill
description: Modular cinematographic aesthetics skill for transforming a 2D freehand sketch on a single reference image into a director-grade 3D camera trajectory plan (Position × Orientation × Composition × Pacing × Optional Implicit Zoom) for Blender execution.
---

# Camera Control Skill（模块化导演级运镜美学技能）

本技能将 VLM 从“2D→3D 几何直译器”升维为**虚拟摄影指导（Virtual DoP）**。采用**两阶段按需路由架构**，避免将全部摄影规则塞入单一巨型提示词引发注意力稀释与风格冲突。

---

## 目录与子技能索引（Sub-Skill Registry）

按需从以下三个子目录动态加载对应微技能模块（切忌一次性全量堆砌）：

| 子类目录 | 子技能文件 | 触发条件 / 作用 |
| :--- | :--- | :--- |
| **`motion/`**（镜头运动修辞） | [`motion/hero_orbit.md`](./motion/hero_orbit.md) | Stage 1 检测到 `Orbit`（平面环绕 / 3D 螺旋上升）时加载 |
| **`motion/`**（镜头运动修辞） | [`motion/aperture_reveal.md`](./motion/aperture_reveal.md) | Stage 1 检测到 `Weave`（穿拱门 / 孔洞 / 窄隙）时加载 |
| **`motion/`**（镜头运动修辞） | [`motion/foreground_parallax.md`](./motion/foreground_parallax.md) | Stage 1 检测到 `Truck` / `Path Follow` / `Pedestal` / `Dolly` 时加载 |
| **`styles/`**（导演风格基调） | [`styles/directorial_styles.md`](./styles/directorial_styles.md) | **每次必选 1 个**（按画面光影氛围自动匹配或由用户指定：`Contemplative` / `Epic` / `Intimate` / `Exploratory`） |
| **`optical/`**（隐式光学变焦） | [`optical/implicit_zoom.md`](./optical/implicit_zoom.md) | **可选插拔模块（V2 分段版）**：按段起止焦距注入 `ZoomIn` / `ZoomOut` / `Hold` |
| **`optical/`**（隐式光学变焦） | [`optical/implicit_zoom_continuous.md`](./optical/implicit_zoom_continuous.md) | **可选插拔模块（V3 连续场版，推荐）**：零硬编码帧号，由弧长域曲率 $\kappa(s)$、目标距离 $d(s)$ 与段权重 $w_m(s)$ 连续驱动 $f(s)\to f(t)$ |

---

## Stage 1：空间可供性路由协议（Spatial Affordance Router）

输入像素对齐的双图（图 1 干净原图 `Scene Img` + 图 2 红线笔触与节点叠图 `Sketch Img`），先专注完成**物理合法的分段、交互原语判别与子技能路由**：

### 1.1 Gibson 生态可供性硬约束
- **Detached Object**（独立柱体、雕塑、纪念碑、水果车、路灯、树干）→ 支持 `Orbit` (`Wrapping`) 或 `Pedestal`，严禁穿模。
- **Aperture**（拱门、门框、桥洞、双树间隙）→ 支持 `Weave` (`Piercing`)，禁止降级为普通平移。
- **Attached Surface**（实心墙、建筑立面、挂画、桌面）→ 支持 `Truck` / `Pedestal` / `Dolly`，**严禁 `Orbit` 或 `Weave`**。
- **Path / Ground Layout**（广场地面、街道、山路、走廊）→ 支持 `Follow`。

### 1.2 笔触切分与合法动作组合
- **切段条件**：交互物体原型切换、2D 几何走势明显转折、朝向意图改变、或连续交互多个同类独立物体（逐一拆分）。边界 `startIndex`/`endIndex` 必须为图上节点编号且首尾相连。
- **合法组合（`Position × Orientation`）**：
  - `Orbit` $\rightarrow$ `Forward` | `Aim`
  - `Follow` $\rightarrow$ `Forward` | `Aim`
  - `Truck` / `Pedestal` $\rightarrow$ `Lock` | `Aim`
  - `Dolly` / `Weave` $\rightarrow$ `Forward` | `Lock` | `Aim`

### 1.3 Stage 1 输出格式（Strict JSON）
```json
{
  "sceneAtmosphere": "简要描述画面光影、空间尺度与视觉氛围（1 句话）",
  "recommendedStyleSkill": "style_contemplative | style_epic | style_intimate | style_exploratory",
  "activatedMotionSkills": ["motion/hero_orbit.md", "motion/foreground_parallax.md"],
  "enableOpticalSkill": "optical/implicit_zoom.md",
  "segments": [
    {
      "segmentId": 1,
      "startIndex": 0,
      "endIndex": 12,
      "interaction": "Wrapping",
      "proxy": "Central Monument",
      "objectMorphology": "Detached Object",
      "position": "Orbit",
      "orientation": "Aim",
      "targetSubject": "Central Monument",
      "targetAnchor": { "x": 0.48, "y": 0.56 }
    }
  ]
}
```

---

## Stage 2：按需子技能编排与输出（Skill-Augmented Choreography）

将 Stage 1 激活的 `motion/*.md` + 选定的 1 个 `styles/directorial_styles.md`（以及可选的 `optical/implicit_zoom.md`）拼接为精炼上下文，为每个 Segment 补全以下导演级自由度：
- **`composition`**：`framingRule`、`elevationBias`、`focalLengthMm`（开启 `implicit_zoom.md` 时扩展为 `zoomIntent` + `focalStartMm → focalEndMm` + `zoomCurve`）、`occlusionPolicy`；
- **`pacing`**：`speedTier`、`relativeSpeedGain`、`curveProfile`、`durationRatio`；
- **`directorialNote`**：1 句话导演阐述，供前端人机交互审阅。

---

## Stage 3：Blender 确定性编译与硬性红线
- **空间忠实**：不篡改用户 2D 笔触拓扑，保持安全净空 $d(p(t), \mathcal{M}) \ge r_{\text{safe}}$；
- **地平线绝对锁定**：全程强制 `Roll = 0°`；
- **连续速度与焦距场**：在弧长域 $s \in [0, L]$ 上统一按 3D 六分之一幂律（$v \propto \kappa^{-1/3}|\tau|^{-1/6}$）与平滑段权重 $w_m(s)$ 同步编译 $p(t), q(t), f(t)$，杜绝硬编码帧号与段间跳变。
