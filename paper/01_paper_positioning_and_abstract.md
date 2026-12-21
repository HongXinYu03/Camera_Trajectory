# Paper Positioning, Title Candidates & Abstract（SIGGRAPH 学术化框架）

## 1. Title Candidates（标题备选）

1. **Directorial Sketch: Turning 2D Freehand Strokes into Cinematic 3D Camera Trajectories via Skill-Augmented VLMs**（推荐：直击“草图→导演级电影运镜”核心升维与 Skill-Augmented VLM 架构）
2. **From Geometric Stroke to Cinematic Artistry: Content-Aware Sketching for Interactive 3D Cinematography**（强调“从几何直译到电影艺术”的核心洞见）
3. **Sketch-to-Cinema: Affordance- and Aesthetic-Guided 3D Camera Choreography from a Single Image**（简洁有力，突出单图 + 可供性 + 美学编排）

---

## 2. Formal Abstract (English — SIGGRAPH Style)

> Authoring expressive 3D camera trajectories in single-image reconstructed 3D scenes remains notoriously difficult for non-experts, requiring tedious manipulation of 6-DoF keyframes, framing constraints, and velocity curves in tools such as Blender. While sketching a single 2D freehand stroke directly over a reference image offers an intuitive alternative, existing sketch-based navigation methods—and even vanilla Vision-Language Models (VLMs)—treat the stroke primarily as a *literal geometric path*. Although modern VLMs can already infer coarse spatial geometry from a 2D stroke, naive geometric execution yields mechanical, uniform-speed flythroughs that lack cinematic staging, visual comfort, and narrative rhythm.
>
> We present a **mixed-initiative, skill-augmented VLM cinematography system** that elevates a rough 2D sketch into a professionally choreographed 3D camera trajectory—acting as a *virtual Director of Photography (DoP)* while remaining faithful to the user's spatial intent. Our framework is grounded in three complementary theoretical pillars: (1) **Gibson's Ecological Affordance**, which resolves 2D-to-3D spatial ambiguity by mapping scene proxies (detached objects, apertures, surfaces, paths) to physically valid camera interactions; (2) **Virtual Cinematography & Composition Theory** (Christie et al.), which decouples 6-DoF motion into structured *Position × Orientation* idioms with motivated framing, horizon leveling, and lens semantics; and (3) **Perceptual & Kinematic Pacing** (the 2/3 and 3D 1/6 Power Laws, ASC 7-Second Rule, and optical-flow stability), which governs visual dwell time during orbits, smooth deceleration through narrow apertures, and rhythmic contrast across segments. Rather than overloading a single monolithic prompt, we introduce a **Two-Stage Modular Cinematographic Skill Architecture**: a lightweight spatial router first segments the stroke and identifies scene affordances, then dynamically invokes composable *motion-rhetoric* and *directorial-style* skills to synthesize expressive, controllable camera plans. Users inspect the visually redrawn segments on the 2D canvas and interactively refine them before a deterministic kinematic compiler generates collision-free, $C^2$-smooth 3D trajectories $p(t), q(t)$ in Blender. Quantitative evaluations across trajectory kinematics, movie-distribution fidelity ($\text{FD}_{\text{CLaTr}}$), objective video aesthetics (DOVER), and human user studies demonstrate that our skill-augmented director significantly outperforms geometric projection, vanilla VLMs, and monolithic prompts in cinematic artistry, visual comfort, and authoring efficiency.

---

## 3. 中文学术摘要（对应版本）

在单图重建的三维场景中创作富有电影表现力的 3D 相机轨迹，对非专业用户而言门槛极高，通常需要在 Blender 等软件中繁琐地调节 6-DoF 关键帧、构图约束与速度曲线。尽管在参考图像上直接手绘一条 2D 自由笔触提供了极低的交互门槛，但现有的草图导航方法——乃至直接调用通用视觉语言模型（VLM）——大多仅将笔触视为**字面几何路径（Literal Geometric Path）**。我们的观察表明，现代 VLM 已能较准确地从 2D 笔触中推断出粗略的空间几何形态，但仅按几何直译执行出来的镜头往往匀速呆板、缺乏调度张力与视觉舒适度。

为此，本文提出一种**人机混合主动的、技能增强型 VLM 虚拟摄影系统**，将用户粗糙的 2D 草图升维为具备专业导演美学的 3D 电影运镜，在忠实于用户空间意图的同时扮演“虚拟摄影指导（Virtual DoP）”。系统扎根于三大理论支柱：（1）**Gibson 生态可供性理论**，通过将场景代理（独立体、孔洞、平面、路径）映射至物理合法的相机交互，消除 2D→3D 空间歧义并防止穿模；（2）**虚拟摄影与构图控制理论**，将 6-DoF 运动解耦为结构化的 `Position × Orientation` 动作原语，并引入动机仰俯、地平线锁定、框式构图与焦段语义；（3）**感知与运动学节奏理论**（二维 2/3 与三维 1/6 幂律、ASC 7 秒法则与光流稳定性），实现环绕时的视觉驻留降速、穿孔时的光流抑制减速以及多段之间的电影呼吸节奏对比。不同于将全部规则堆砌于单一巨型提示词的做法，本文设计了**两阶段模块化导演美学技能架构（Modular Cinematographic Skill Architecture）**：第一阶段空间路由器完成笔触切分与可供性识别，第二阶段按需动态加载可组合的**镜头修辞 Skill** 与 **导演风格 Skill**，生成可控、可解释的运镜方案。用户在 2D 画布上直观检视重绘分段并可随时局部纠偏，确认后由确定性运动学编译器在 Blender 中生成无碰撞、$C^2$ 平滑的 3D 相机轨迹 $p(t), q(t)$。在轨迹运动学指标、真实电影轨迹分布距离（$\text{FD}_{\text{CLaTr}}$）、渲染视频客观美学分（DOVER）及人类用户研究上的定量与定性实验表明，本文方法在电影艺术感、视觉舒适度与创作效率上均显著优于纯几何投影、基础 VLM 及单一长提示词基线。

---

## 4. Core Narrative & Explicit Contributions（Introduction 核心故事线与贡献点）

### 核心故事线（Why SIGGRAPH Reviewers Will Care）
1. **Observation（反直觉观察）**：现代 VLM 已经能把单图 2D 草图的“空间几何意思”猜得八九不离十，但直接渲染出来的镜头依然丑陋、机械、眩晕。
2. **Insight（核心洞见）**：用户画的 2D 笔触只约束了 3D 相机在像平面上的投影拓扑，却留下了大量**隐藏的电影自由度（Latent Cinematic DoFs）**——包括机位仰俯、前景视差调度、焦段透视、视觉驻留速度与段间节奏对比。专业导演的艺术价值，正是在忠实于空间动线的前提下，对这些隐藏自由度进行**审美升维**。
3. **Key Architectural Idea（架构创新）**：导演美学无法通过单一巨型 Prompt 稳定激发（易产生注意力稀释与风格冲突）。我们将其形式化为**可组合、情境激活的模块化美学技能（Modular Cinematographic Skills）**，配合**VLM 高层审美决策 + Blender 确定性运动学编译**的神经-符号混合范式，兼得大模型的审美想象力与图形学求解器的物理精确性。

### 四项明确贡献（Contributions）
1. **A Theory-Grounded Representation for Sketch-to-Cinema**：将生态可供性（Gibson / Warren）、虚拟摄影构图（Christie / Toric / PSL）与生物运动节奏（2/3 & 1/6 Power Law / Optical Flow）统一为面向 2D 草图驱动 3D 运镜的结构化语义表示。
2. **Modular Skill-Augmented VLM Director**：提出“空间可供性路由 + 按需加载可组合美学 Skill（镜头修辞 Skill × 导演风格 Skill）”的两阶段架构，有效克服单一长提示词的注意力稀释，并支持同一草图下的可控风格切换。
3. **Mixed-Initiative Sketch Canvas & Deterministic Blender Kinematic Compiler**：构建“手绘平滑 → 语义重绘反馈 → 交互微调 → Blender 3D $p(t), q(t)$ 确定性编译”的完整人机协同闭环。
4. **Comprehensive Evaluation Protocol**：建立涵盖规划层、3D 运动学层（含幂律拟合度、$\text{FD}_{\text{CLaTr}}$）、渲染视频美学层（DOVER / 光流）与人类双盲 2AFC 研究的四层评测基准，系统量化“美学 Skill”相比纯几何直译的增益。
