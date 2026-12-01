export const KNOWLEDGE_REFS = Object.freeze({
  aeration: "KB-AER-001",
  sensor: "KB-AER-002",
  energy: "KB-AER-003",
  nitrification: "KB-AER-004",
});

export const DEFAULT_KNOWLEDGE = [
  {
    id: KNOWLEDGE_REFS.aeration,
    title: "曝气调节与高负荷观察",
    content: "进水氨氮负荷快速上升但好氧区 DO 测量值尚在 DO 目标值范围时，先观察变化。DO 持续偏低时，可评估上调 DO 目标值。曝气风量接近上限时先核查供氧能力；人工确认后在原中控平台执行调节。",
  },
  {
    id: KNOWLEDGE_REFS.sensor,
    title: "DO 与曝气风量仪表异常排查",
    content: "DO 测量值异常或曝气风量信号异常时，先排查测量信号并恢复可靠数据。数据不可用期间禁止调节并维持原中控当前状态。",
  },
  {
    id: KNOWLEDGE_REFS.energy,
    title: "低负荷控氧降耗",
    content: "低负荷工况、好氧区 DO 测量值持续偏高且出水氨氮裕量充足时，可评估小步下调 DO 目标值。进水冲击或负荷上升期间暂停该建议。执行后复评好氧区 DO 测量值、出水氨氮、曝气风量和风机功率。",
  },
  {
    id: KNOWLEDGE_REFS.nitrification,
    title: "DO 正常时的氨氮异常排查",
    content: "好氧区 DO 测量值正常而出水氨氮超内控上限时，盲目加曝气改善有限且易推高出水总氮，应结合测量可信度与运行趋势排查其他非曝气因素。",
  },
].map((entry) => ({ ...entry, format: "text", ruleLinked: true, updatedAt: null }));

export const DEFAULT_TERMS = [
  { term: "DO", aliases: ["溶解氧"], definition: "溶解氧（Dissolved Oxygen）：水中溶解的氧气含量，好氧微生物的“口粮”。好氧区通常控制 2~4 mg/L，过低硝化受抑制，过高浪费曝气能耗。" },
  { term: "MLSS", definition: "混合液悬浮固体浓度：生化池中活性污泥的浓度，反映微生物“兵力”多少，MBR 工艺一般 8000~15000 mg/L。" },
  { term: "曝气", definition: "通过风机向生化池好氧区供氧的过程，是全厂能耗最高的环节（约占 40~60%），由 DO 目标值联动控制。" },
  { term: "硝化", definition: "硝化作用：好氧条件下，硝化细菌将氨氮转化为硝态氮。需要充足 DO 与稳定运行环境，缺氧时硝化能力会明显受抑制。" },
  { term: "反硝化", definition: "反硝化作用：缺氧条件下，反硝化细菌将硝态氮转化为氮气排出，实现生物脱氮；好氧区过曝气会通过内回流带氧抑制该过程。" },
  { term: "氨氮", definition: "水中以游离氨和铵离子形式存在的氮，是出水水质达标与曝气调节关注的核心污染物之一。" },
  { term: "总氮", aliases: ["TN"], definition: "水中有机氮、氨氮、硝态氮等各类氮的总和，是生物脱氮考核核心指标；过曝气会通过内回流带氧抑制反硝化，推高出水总氮。" },
  { term: "过曝气", definition: "好氧区溶解氧长期明显高于实际需氧水平的状态，既造成风机无效电耗上升，也会通过内回流携带多余溶解氧抑制反硝化脱氮。" },
  { term: "MBR", definition: "膜生物反应器：将膜分离与生物处理结合的工艺，用超滤膜替代二沉池实现泥水分离，出水水质稳定、占地小。" },
  { term: "内回流", aliases: ["回流带氧", "好氧回流"], definition: "生化池好氧区混合液回流至缺氧区进行反硝化脱氮的循环流程；好氧区 DO 过高时，内回流会携带多余溶解氧破坏缺氧环境。" },
  { term: "进水氨氮负荷", aliases: ["氨氮负荷"], definition: "单位时间进入生化池的氨氮总量（进水瞬时流量 × 进水氨氮 ÷ 1000，单位 kg/h），比单一浓度更能反映冲击强度与真实供氧需求。" },
  { term: "内控上限", aliases: ["内控", "内控值"], definition: "企业内部控制上限：比国家排放标准更严格的厂级提前警戒阈值，用于在达标红线之前留出调节缓冲。可在后台规则参数中查看和配置。" },
  { term: "硝态氮", aliases: ["硝酸盐氮"], definition: "氨氮经好氧区硝化反应转化后的产物，需随内回流进入缺氧区经反硝化转化为氮气排出。" },
  { term: "应急步长", aliases: ["高负荷应急步长"], definition: "在进水氨氮冲击或出水逼近内控上限时启用的加大版 DO 目标值单次上调幅度（默认 +0.3 mg/L，高于常规 +0.2 mg/L），用于更快稳住溶解氧。" },
  { term: "曝气风量", aliases: ["风量"], definition: "鼓风机单位时间送入生化池好氧区的空气流量，单位 m³/h，风量与风机功率近似呈三次方关系。" },
  { term: "DO 目标值", definition: "好氧区溶解氧的控制设定值（SCADA 中常称 DO 设定值/SP）。智能体仅提供调整建议，实际操作由值班人员在原中控平台完成。" },
].map((entry, index) => ({ aliases: [], ...entry, id: `TERM-${String(index + 1).padStart(3, "0")}` }));
