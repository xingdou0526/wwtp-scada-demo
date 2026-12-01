// 历史成功经验工况相似度匹配器：透明可解释，按方向、工况标签与关键水质负荷指标打分

function inferCurrentTags(state, advice) {
  const tags = [];
  const load = (state.influent.flow * state.influent.nh4) / 1000;
  if (state.scenario.shock || load >= 30 || advice.ruleCode === "R-AER-01B") tags.push("进水氨氮冲击");
  if (state.scenario.night || (state.influent.flow < 700 && load <= 18)) {
    tags.push("夜间低负荷");
    tags.push("节能降耗");
  }
  if (advice.ruleCode === "R-AER-03" || state.effluent.tn >= 12.5) tags.push("过曝气控总氮");
  if (state.scenario.storm || state.influent.flow >= 1200) tags.push("暴雨冲击");
  if (state.scenario.winter || state.influent.temp < 15) tags.push("冬季低温");
  if (state.scenario.summer || state.influent.temp >= 28) tags.push("夏季高温");
  if (advice.ruleCode === "R-AER-01A" && !tags.includes("进水氨氮冲击")) tags.push("常规低氧");
  return new Set(tags);
}

function proximity(a, b, span) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || span <= 0) return 0.5;
  return Math.max(0, 1 - Math.abs(a - b) / span);
}

export function matchExperiences(state, advice, experiences, { minSimilarity = 60, limit = 2 } = {}) {
  if (!advice || advice.type !== "adjust" || !advice.action || !Array.isArray(experiences) || !experiences.length) {
    return [];
  }
  const direction = advice.action.to >= advice.action.from ? "raise" : "lower";
  const currentTags = inferCurrentTags(state, advice);
  const currentLoad = (state.influent.flow * state.influent.nh4) / 1000;
  const currentDo = state.measured.do ?? state.bio.do;
  const currentDoDelta = currentDo - state.bio.doSetpoint;

  const scored = [];
  for (const exp of experiences) {
    if (!exp?.enabled || exp.direction !== direction) continue;
    const ctx = exp.context ?? {};

    // 1. 工况标签与规则编号重合度（最高 35 分）
    const expTags = Array.isArray(exp.tags) ? exp.tags : [];
    const overlap = expTags.filter((tag) => currentTags.has(tag)).length;
    const tagRatio = expTags.length ? overlap / expTags.length : 0;
    const ruleBonus = exp.ruleCode && advice.ruleCode && exp.ruleCode.slice(0, 8) === advice.ruleCode.slice(0, 8) ? 8 : 0;
    const tagScore = Math.min(35, tagRatio * 30 + ruleBonus);

    // 2. 进水氨氮总负荷相近度（25 分）
    const expLoad = Number(ctx.infNh4Load ?? ((ctx.flow ?? 950) * (ctx.infNh4 ?? 25)) / 1000);
    const loadScore = proximity(currentLoad, expLoad, 22) * 25;

    // 3. DO 偏差相近度（20 分）
    const expDoDelta = (ctx.do ?? 2.0) - (ctx.doSetpoint ?? exp.action?.from ?? 2.0);
    const doScore = proximity(currentDoDelta, expDoDelta, 1.4) * 20;

    // 4. 水温相近度（10 分）
    const tempScore = proximity(state.influent.temp, ctx.temp ?? 25, 16) * 10;

    // 5. 出水氮指标相近度（10 分）
    const nh4Score = proximity(state.effluent.nh4, ctx.effNh4 ?? 0.3, 1.2) * 5;
    const tnScore = proximity(state.effluent.tn, ctx.effTn ?? 11.5, 2.5) * 5;

    const similarity = Math.round(Math.min(99, tagScore + loadScore + doScore + tempScore + nh4Score + tnScore));
    if (similarity < minSimilarity) continue;

    scored.push({
      id: exp.id,
      operationId: exp.operationId,
      title: exp.title,
      tags: expTags,
      summary: exp.summary,
      action: exp.action,
      outcome: exp.outcome,
      confirmedBy: exp.confirmedBy,
      createdAt: exp.createdAt,
      sourceType: exp.sourceType,
      similarity,
    });
  }

  return scored
    .sort((a, b) =>
      b.similarity - a.similarity ||
      Number(b.sourceType === "operation") - Number(a.sourceType === "operation") ||
      (b.createdAt ?? "").localeCompare(a.createdAt ?? ""),
    )
    .slice(0, limit);
}
