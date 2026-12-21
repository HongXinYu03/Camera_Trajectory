# Aesthetic Skill: `optical/implicit_zoom_continuous`（连续场隐式光学变焦子技能 — 零硬编码帧号）

## 定位与与 `optical/implicit_zoom.md` 的区别
- [`optical/implicit_zoom.md`](./implicit_zoom.md)（对应实验 **V2**）：按段界起止值（`focalStartMm → focalEndMm`）在帧区间内做分段缓动变焦。
- **本子技能（对应实验 V3）**：彻底消除任何硬编码帧号与硬切换边界，将光学焦距建模为**弧长域 $s \in [0, L]$ 上的连续光学场 $f(s)$**，由轨迹微分几何（曲率 $\kappa(s)$）、目标 3D 距离 $d(s)$ 与平滑段权重 $w_m(s)$ 自动连续驱动，并与空间位置 $p(t)$ 共享同一套时间重映射 $s(t)$ 同步输出 $f(t) = f(s(t))$。

---

## 核心连续场公式（Blender 确定性编译器协议）

$$f(s) = \text{clip}\Big(\mathcal{G}_\sigma * \big[f_{\text{base}}(s) + \Delta f_{\text{curv}}(\kappa(s)) + \Delta f_{\text{dist}}(d_{\text{target}}(s)) + \Delta f_{\text{progress}}(s)\big],\; 19\text{mm},\; 60\text{mm}\Big)$$

1. **语义基准焦段 $f_{\text{base}}(s)$**：由平滑段权重 $w_m(s)$（满足 $\sum_m w_m(s) = 1$）加权混合各段的基础焦段（如环绕/特写 `27–30mm`、广场/穿行 `24–26mm`）。
2. **曲率驱动聚焦项 $\Delta f_{\text{curv}}(\kappa(s))$**：
   $$\Delta f_{\text{curv}}(\kappa(s)) = \alpha_\kappa \cdot \frac{\kappa(s)}{\kappa(s) + \kappa_{1/2}}, \quad \alpha_\kappa \in [5.5, 7.5]\text{mm},\; \kappa_{1/2} \approx 0.22$$
   - 局部曲率高（紧半径环绕、急转弯、螺旋爬升）→ 自动平滑收紧焦距（`Zoom In`）；
   - 局部曲率低（开阔直道、大弧巡航）→ 自动平滑释放广角（`Zoom Out`）。
3. **目标距离与占屏比补偿项 $\Delta f_{\text{dist}}(d(s))$**（仅在 `Aim` 段激活）：
   - 实时计算相机到凝视锚点的 3D 距离 $d(s) = \|P(s) - x_{\text{target}}(s)\|$，当机身绕行至较远侧时温和补偿焦距（$+2\text{–}3.5\text{mm}$），保持 Toric 占屏比稳定。
4. **段内弧长呼吸推进项 $\Delta f_{\text{progress}}(s)$**：
   - 沿段内归一化弧长进度 $u_m(s) \in [0, 1]$ 叠加 SmoothStep 渐进聚焦（`zoomGainMm > 0`，如环绕聚焦、立面攀升特写）或渐进展开（`zoomGainMm < 0`，如穿出双树/高空摇臂俯瞰）。
5. **$C^2$ 弧长域高斯平滑核 $\mathcal{G}_\sigma$**：推荐 $\sigma \approx 20\text{–}24$（在 1800–2400 弧长采样点下），既保证全程零顿挫的光学呼吸感，又不过度抹平焦段动态对比。

---

## 本 Skill 输出字段约束（VLM 填入每个 Segment 的 `composition`）

VLM 无需猜测任何帧号或起止时间，只需给出每段的连续场语义参数：

```json
"composition": {
  "framingRule": "Center | RuleOfThirds",
  "elevationBias": "LowToEye | SlightRise | EyeLevel | CraneUp",
  "opticalFieldMode": "continuous",
  "baseFocalMm": 27.0,
  "zoomGainMm": 14.0,
  "curvatureCouplingWeight": 7.0,
  "distanceCompensation": true,
  "zoomRationale": "用 1 句话说明该段由曲率、距离与弧长进度共同驱动的连续光学呼吸动机。"
}
```
