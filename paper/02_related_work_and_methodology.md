# Related Work, Methodology Formulation & Experimental Plan（论文主体学术结构）

## 1. Related Work（四大文献脉络定位）

### 1.1 Virtual Cinematography & Camera Control in Computer Graphics
- Early constraint-based and idiom-driven systems formalized film grammar into automated camera solvers: screen-space framing [Blinn 1988], image-space direct manipulation (*Through-the-Lens Camera Control*, [Gleicher & Witkin, SIGGRAPH 1992]), modular constraint solvers (*CamDroid*, [Drucker & Zeltzer 1994]), and finite-state cinematographic idioms (*The Virtual Cinematographer*, [He et al., SIGGRAPH 1996]).
- Christie et al. [2008] systematized the field into two primary paradigms—**interactive camera control** (direct, through-the-lens, and assisted) and **automated/declarative camera control** (reactive, optimization-based, constraint-based, and constrained optimization)—later introducing the **Toric Space** [Lino & Christie, SIGGRAPH 2015] for intuitive screen-space framing and **Prose Storyboard Language (PSL)** [Ronfard et al. 2013/2015] for formal shot description.
- Autonomous drone cinematography [Joubert et al., SIGGRAPH 2015; Roberts & Hanrahan, SIGGRAPH 2016; Galvane et al., SIGGRAPH 2018] unified framing, occlusion avoidance, and minimum-snap trajectory optimization, while example-driven approaches [Jiang et al., SIGGRAPH 2020] transferred camera behaviors from real films.
- **Our Gap**：传统优化方法依赖精确的场景语义标注或繁琐的参数/关键帧设定；我们通过 2D 单笔草图与 VLM 语义推理，让新手无需手动配置约束即可获得同等级别的导演编排。

### 1.2 Sketch-Based 3D Navigation & Mixed-Initiative Interfaces
- Sketching paths directly on 2D viewports began with *Path Drawing* [Igarashi et al. 1998], while *StyleCam* [Burtnyk et al., UIST 2002], *HoverCam* [Khan et al., I3D 2005], and *ShowMotion* [Burtnyk et al., SIGGRAPH 2006] demonstrated that constraining camera surfaces and temporal pacing dramatically lowers 3D navigation complexity.
- Guided by Norman's Gulfs of Execution/Evaluation [1988] and Horvitz's *Mixed-Initiative UI* [CHI 1999], our system avoids both pure geometric projection (which fails on vertical/aperture/wrapping semantics) and opaque end-to-end black boxes by visually redrawing inferred segments on the 2D canvas for lightweight human-in-the-loop editing.

### 1.3 Ecological Affordance & Perceptual Camera Pacing
- We draw on Gibson's *Ecological Affordance* [1979] and Warren & Whang's body-scaled aperture threshold ($A/S \approx 1.30$) [1987] to resolve 2D-to-3D interaction ambiguity, alongside motion parallax [Rogers & Graham 1979] and the kinetic depth effect [Wallach & O'Connell 1953] for 3D shape revelation.
- For temporal dynamics, we bridge biological motor invariants—the planar **Two-Thirds Power Law** [Lacquaniti et al. 1983] and its 3D curvature-torsion generalization, the **One-Sixth Power Law** [Pollick, Maoz & Flash 2009]—with film perception rules including the ASC 7-Second Rule, optical-flow comfort, rest-frame horizon leveling [Prothero et al. 1999], and Hollywood's $1/f$ rhythmic structure [Cutting et al., *Psych. Sci.* 2010].

### 1.4 Generative & VLM-Driven Camera Trajectory Generation
- Recent learning-based methods generate 3D camera trajectories from text or RGB-D inputs using large movie datasets, such as *E.T. / Exceptional Trajectories* [Courant et al., ECCV 2024] (introducing CLaTr evaluation metrics) and *GenDoP* [2025].
- **Our Gap**：纯文本描述难以精确指定复杂多段空间路线（如“先绕左前纪念碑再穿右后拱门”），而纯草图又缺乏艺术风格与节奏语义；我们将**2D 空间草图**与**模块化美学 Skill 增强的 VLM**结合，兼得空间精确可控性与导演级艺术表现力。

---

## 2. Methodology Formulation（方法论形式化表述）

### 2.1 Problem Formulation
Given a single reference image $I \in \mathbb{R}^{H \times W \times 3}$, its reconstructed 3D scene mesh $\mathcal{M}$ in Blender, and a user-drawn 2D freehand stroke $\mathcal{S} = \{u_0, u_1, \dots, u_N\} \subset [0, 1]^2$ (smoothed via curvature-adaptive cubic Bézier fitting), our goal is to synthesize a $C^2$-continuous, collision-free 6-DoF camera trajectory:
$$\mathcal{T}(t) = \big(p(t),\, q(t),\, f(t)\big), \quad t \in [0, T]$$
where $p(t) \in \mathbb{R}^3$ is camera position, $q(t) \in \mathbb{S}^3$ is camera orientation (with horizon-locked zero roll), and $f(t) \in \mathbb{R}^+$ is focal length, such that $\mathcal{T}(t)$ simultaneously satisfies: (i) **2D Sketch Faithfulness**, (ii) **3D Physical Affordance Validity**, and (iii) **Directorial Aesthetic & Perceptual Quality**.

### 2.2 Stage 1: Spatial Affordance & Skill Routing
We feed the dual-image input $(I, I_{\text{overlay}})$ and indexed Bézier nodes $\mathcal{S}$ to a lightweight Spatial Router $\mathcal{R}_{\text{VLM}}$:
$$\big(\mathcal{A}_{\text{scene}},\, \sigma_{\text{style}},\, \mathcal{K}_{\text{active}},\, \{\mathcal{G}_m\}_{m=1}^M\big) = \mathcal{R}_{\text{VLM}}(I, I_{\text{overlay}}, \mathcal{S})$$
Each segment $\mathcal{G}_m = (i_m^{\text{start}}, i_m^{\text{end}}, \text{proxy}_m, \text{aff}_m, \text{pos}_m, \text{ori}_m, a_m)$ encodes a physically valid Gibson affordance prototype $\text{aff}_m \in \{\text{Detached}, \text{Aperture}, \text{Surface}, \text{Path}\}$, legal decoupled motion $(\text{pos}_m, \text{ori}_m)$, and 2D gaze anchor $a_m$. The router also predicts scene atmosphere $\mathcal{A}_{\text{scene}}$, a default directorial style skill $\sigma_{\text{style}}$, and the set of required motion-rhetoric skills $\mathcal{K}_{\text{active}}$.

### 2.3 Stage 2: Modular Aesthetic Skill Choreography
Instead of a static monolithic prompt, we dynamically compose a focused cinematographic context $\mathcal{C} = \bigoplus_{k \in \mathcal{K}_{\text{active}}} \text{Skill}_k \;\oplus\; \text{Skill}_{\sigma}$ (where the user may optionally override $\sigma_{\text{style}}$). The VLM Director $\mathcal{D}_{\text{VLM}}$ then elevates each geometric segment $\mathcal{G}_m$ into an expressive cinematographic specification $\mathcal{E}_m$:
$$\mathcal{E}_m = \big(\mathcal{G}_m,\; \underbrace{\text{framing}_m, \text{elev}_m, f_m, \text{occ}_m}_{\text{Composition DoFs}},\; \underbrace{K_m, \text{profile}_m, \rho_m}_{\text{Kinematic Pacing DoFs}},\; \text{note}_m\big)$$
This explicitly unlocks the **Latent Cinematic DoFs** left under-constrained by the 2D sketch—elevation bias, framing rule, focal length, relative speed gain $K_m$, pacing curve profile, and segment duration ratio $\rho_m$.

### 2.4 Stage 3: Mixed-Initiative Refinement & Deterministic Blender Compilation
1. **Human-in-the-Loop Gate**：前端将 $\{\mathcal{E}_m\}$ 视觉化为 `Redrawn Stroke` 叠加回原图，用户可直接审阅或在画布上局部微调直至 `Satisfy`。
2. **3D Path Lifting with Affordance Constraints**：结合单图重建网格 $\mathcal{M}$ 与初始相机内外参，将各段升维为满足安全净空 $d(p(s), \mathcal{M}) \ge r_{\text{safe}}$、孔洞居中与地面净空约束的 $C^2$ 弧长参数化 3D 样条 $P(s), s \in [0, L]$。
3. **Perceptual Time-Remapping $s(t)$**：由确定性运动学编译器依据 3D 六分之一幂律与孔洞光流权重计算逐点目标速度场：
   $$v(s) = \text{clip}\Big(K_{\text{seg}}(s) \cdot \big(\kappa(s) + \varepsilon_\kappa\big)^{-1/3} \cdot \big(|\tau(s)| + \varepsilon_\tau\big)^{-1/6} \cdot w_{\text{aperture}}(s) \cdot w_{\text{ease}}(s),\; v_{\min},\; v_{\max}\Big)$$
   积分 $t(s) = \int_0^s v(\xi)^{-1} d\xi$ 并归一化反解 $s(t)$，写入 Blender 曲线 `eval_time` F-Curve。
4. **Damped Horizon-Locked Orientation $q(t)$**：`Aim` 段通过射线投射将 2D 锚点 $a_m$ 映射为 3D 目标点并施加构图偏移；段间朝向采用临界阻尼 SLERP 平滑衔接，强制 $\text{roll}(t) \equiv 0$。

---

## 3. Experimental Plan Summary（实验设计总表）

详细指标定义与公式见 [Camera_motion/08_evaluation_survey_and_metrics.md](../../Camera_motion/08_evaluation_survey_and_metrics.md)，论文实验章节建议按以下 4 节展开：
1. **Experimental Setup**：20–30 个多样化单图重建 Blender 场景（涵盖雕塑广场、拱门街区、建筑立面、室内空间、自然路径）× 多段复合手绘草图测试集；对比 3 个外部/基线方法（`Geometric Projection`、`Vanilla VLM`、`Monolithic Prompt VLM`）与 3 个消融变体（`w/o Affordance`、`w/o Composition Skills`、`w/o Pacing Skills`）。
2. **Quantitative Comparisons**：报告 2D 草图忠实度、物理碰撞率、目标出画率、构图误差、Jerk/Snap、幂律拟合度 $R^2_{\text{PL}}$、7 秒法则合规率、$\text{FD}_{\text{CLaTr}}$ 及 DOVER-Aesthetic 指标对比表。
3. **Controllable Directorial Style Switching**：展示同一张图、同一条笔触分别切换 `Contemplative` / `Epic` / `Exploratory` Skill 后的定量参数分化与 Blender 渲染帧对比。
4. **Human User Study**：双盲 2AFC 电影感/舒适度偏好测试（普通用户 + 专业摄影/动画人士）+ 对比 Blender 手动 K 帧的任务耗时与 NASA-TLX 评估。
