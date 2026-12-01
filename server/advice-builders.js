// 建议构造与排序辅助函数（支持多参数耦合依据与安全排除核验）
import { KNOWLEDGE_REFS as KB } from "./management-defaults.js";

export function adviceRank(advice) {
  if (advice.kind === "inspect-sensor") return 0;
  if (advice.kind === "inspect-airflow") return 1;
  if (advice.kind === "inspect-cap" || advice.kind === "inspect-setpoint-cap") return 2;
  if (advice.type === "adjust" && !advice.blocked) return 3;
  if (advice.priority === "high") return 4;
  if (advice.type === "adjust") return 5;
  return 6;
}

export function compareAdviceIdDesc(aId, bId) {
  const num = (id) => {
    const match = /^ADV-(\d+)$/.exec(id ?? "");
    return match ? Number(match[1]) : 0;
  };
  return num(bId) - num(aId);
}

function sensorFaultLabel(faultType, quality) {
  if (faultType === "offline") return "异常（数据中断）";
  if (faultType === "stuck") return "异常（数值卡死）";
  if (faultType === "spike") return "可疑（瞬时跳变，读数异常波动）";
  if (faultType === "drift") return "可疑（探头漂移，读数持续偏离）";
  return quality === "bad" ? "异常（数据不可用）" : "测量值可疑，需核查探头与读数";
}

function airflowLoadPct(s, limits) {
  return limits.airflowMax > 0 ? (s.bio.airflow / limits.airflowMax) * 100 : 0;
}

export function buildNh4Inspect(s, limits, { normalDo, doVal, quality, lowTemp }) {
  const infNh4Load = (s.influent.flow * s.influent.nh4) / 1000;
  return {
    kind: "inspect-nh4",
    ruleCode: "R-AER-04",
    type: "inspect",
    priority: "high",
    title: normalDo
      ? (lowTemp ? "低温且 DO 正常下出水氨氮超内控上限：禁止盲目加曝气" : "出水氨氮超内控上限，但 DO 正常：建议排查非曝气因素")
      : "出水氨氮超内控上限：建议核查出水数据与进水氨氮负荷",
    action: null,
    assumesNormalDo: normalDo,
    reasons: [
      { label: "出水氨氮", value: `${s.effluent.nh4.toFixed(2)} mg/L，超过氨氮内控上限 ${limits.nh4InternalLimit} mg/L` },
      ...(normalDo ? [{ label: "好氧区 DO 测量值", value: `${doVal.toFixed(2)} mg/L，处于 DO 目标值范围内` }] : []),
      {
        label: "进水氨氮负荷",
        value: `进水瞬时流量 ${s.influent.flow.toFixed(0)} m³/h × 进水氨氮 ${s.influent.nh4.toFixed(1)} mg/L（进水氨氮负荷 ${infNh4Load.toFixed(1)} kg/h）${lowTemp ? `，水温 ${s.influent.temp.toFixed(0)} ℃ 偏低` : ""}`,
      },
    ],
    checks: [
      { label: "DO 状态", ok: normalDo, detail: normalDo ? "正常，非缺氧主因" : "异常或偏低" },
      ...(lowTemp ? [{ label: "低温联锁", ok: false, detail: `${s.influent.temp.toFixed(0)}℃ < ${limits.lowTempThreshold}℃` }] : []),
      { label: "总氮状态", ok: s.effluent.tn < limits.tnInternalLimit, detail: `${s.effluent.tn.toFixed(1)} / ${limits.tnInternalLimit} mg/L` },
    ],
    dataQuality: quality,
    constraints: [normalDo ? "好氧区 DO 测量值正常时不盲目加曝气，避免无效电耗与推高出水总氮" : "结合可靠的好氧区 DO 测量值评估曝气需求"],
    forecast: {
      note: normalDo
        ? "好氧区 DO 测量值已在正常范围，仅加曝气改善有限，建议线下核查其他非曝气工艺因素"
        : "建议核查出水仪表数据与进水氨氮负荷，结合生化池运行趋势复判",
    },
    risks: normalDo ? ["盲目提高曝气对此类氨氮升高改善有限，且可能因过曝气推高出水总氮"] : [],
    knowledgeRef: KB.nitrification,
    expiresAtTick: s.tick + 60,
    reviewAfterTick: s.tick + 60,
  };
}

export function buildSensorInspect(s, quality) {
  const faultType = s.measured.doFaultType ??
    (s.fault.doOffline ? "offline" : s.fault.doStuck ? "stuck" : s.fault.doSpike ? "spike" : s.fault.doDrift ? "drift" : null);
  return {
    kind: "inspect-sensor",
    ruleCode: "R-AER-05",
    type: "inspect",
    priority: "high",
    title: quality === "bad" || faultType === "offline" || faultType === "stuck"
      ? "DO 仪表数据不可用，建议现场排查"
      : "DO 仪表数据不可信，建议现场核查",
    action: null,
    reasons: [
      { label: "DO 数据质量", value: sensorFaultLabel(faultType, quality) },
      { label: "曝气风量", value: `${s.bio.airflow.toFixed(0)} m³/h，维持原中控当前运行状态` },
    ],
    checks: [
      { label: "DO 数据可信度", ok: false, detail: sensorFaultLabel(faultType, quality) },
      { label: "安全拦截", ok: true, detail: "已禁止输出曝气调节建议" },
    ],
    dataQuality: quality,
    constraints: ["数据不可信期间禁止输出曝气调节建议"],
    forecast: { note: "恢复可靠测量前，建议维持当前 DO 目标值，暂不在原中控平台做曝气调整" },
    risks: ["盲目依据异常数据调节可能导致过曝气或供氧不足"],
    knowledgeRef: KB.sensor,
    expiresAtTick: s.tick + 60,
    reviewAfterTick: s.tick + 30,
  };
}

export function buildAirflowInspect(s) {
  return {
    kind: "inspect-airflow",
    ruleCode: "R-AER-05",
    type: "inspect",
    priority: "high",
    title: "曝气风量信号异常，建议先核查仪表与风量信号",
    action: null,
    reasons: [
      { label: "曝气风量", value: `${s.measured.airflow.toFixed(0)} m³/h，数据质量异常` },
    ],
    checks: [
      { label: "曝气风量质量", ok: false, detail: "风量信号异常" },
      { label: "安全拦截", ok: true, detail: "已暂停曝气调节建议" },
    ],
    dataQuality: "bad",
    constraints: ["曝气风量数据不可信期间暂停曝气调节建议"],
    forecast: { note: "核实风量仪表信号后重新评估当前供氧状态" },
    risks: [],
    knowledgeRef: KB.sensor,
    expiresAtTick: s.tick + 60,
    reviewAfterTick: s.tick + 30,
  };
}

export function buildAirflowCapInspect(s, doVal, quality, limits) {
  const pct = airflowLoadPct(s, limits);
  return {
    kind: "inspect-cap",
    ruleCode: "R-AER-06",
    type: "inspect",
    priority: "high",
    title: "曝气风量已接近上限，建议核查供氧能力",
    action: null,
    reasons: [
      { label: "好氧区 DO 测量值", value: `${doVal.toFixed(2)} mg/L（DO 目标值 ${s.bio.doSetpoint.toFixed(1)} mg/L）` },
      { label: "曝气风量", value: `${s.bio.airflow.toFixed(0)} m³/h，已达上限 ${pct.toFixed(0)}%` },
    ],
    checks: [
      { label: "曝气风量负荷", ok: false, detail: `${pct.toFixed(0)}% ≥ 95% 上限` },
      { label: "安全拦截", ok: true, detail: "不再盲目上调 DO 目标值" },
    ],
    dataQuality: quality,
    constraints: ["曝气风量接近上限时不再上调 DO 目标值"],
    forecast: { note: "继续上调 DO 目标值无法有效提升 DO，需检查风机运行能力、曝气器堵塞或负荷分配" },
    risks: ["长期低 DO 可能导致硝化不足、出水氨氮升高"],
    knowledgeRef: KB.aeration,
    expiresAtTick: s.tick + 60,
    reviewAfterTick: s.tick + 30,
  };
}

export function buildSetpointCapInspect(s, limits, doWin, quality) {
  return {
    kind: "inspect-setpoint-cap",
    ruleCode: "R-AER-06",
    type: "inspect",
    priority: "high",
    title: "DO 目标值已达上限，但好氧区 DO 测量值仍持续偏低：建议核查供氧与负荷",
    action: null,
    reasons: [
      { label: "好氧区 DO 测量值", value: `近 10 分钟均值 ${doWin.avg.toFixed(2)} mg/L，低于 DO 目标值 ${s.bio.doSetpoint.toFixed(1)} mg/L` },
      { label: "DO 目标值上限", value: `当前已达规则上限 ${limits.doSetpointMax.toFixed(1)} mg/L` },
      { label: "曝气风量", value: `${s.bio.airflow.toFixed(0)} m³/h（上限 ${limits.airflowMax} m³/h）` },
    ],
    checks: [
      { label: "DO 目标值上限", ok: false, detail: `已达 ${limits.doSetpointMax.toFixed(1)} mg/L 上限` },
      { label: "曝气风量负荷", ok: true, detail: `${airflowLoadPct(s, limits).toFixed(0)}% < 95%` },
    ],
    dataQuality: quality,
    constraints: [`DO 目标值不得超过允许上限 ${limits.doSetpointMax.toFixed(1)} mg/L`],
    forecast: { note: "建议核查进水高负荷冲击、现场供风响应滞后或鼓风曝气设备效率" },
    risks: ["长期低 DO 可能导致硝化不足、出水氨氮升高"],
    knowledgeRef: KB.aeration,
    expiresAtTick: s.tick + 60,
    reviewAfterTick: s.tick + 30,
  };
}

export function buildRaiseAdvice(s, limits, {
  doWin, to, step, urgent, infNh4Load, tnNearLimit, overTnLimit, quality, restriction, observation,
}) {
  const pct = airflowLoadPct(s, limits);
  const risks = ["提高曝气将带来风机电耗上升", "若好氧区 DO 测量值持续不回升，需排查曝气器或风量信号"];
  if (tnNearLimit) {
    risks.unshift(`当前出水总氮 ${s.effluent.tn.toFixed(1)} mg/L 逼近/超过总氮内控上限（${limits.tnInternalLimit} mg/L），提曝气后需防内回流带氧抑制反硝化`);
  }
  return {
    kind: "raise",
    ruleCode: urgent ? "R-AER-01B" : "R-AER-01A",
    type: "adjust",
    priority: "high",
    title: urgent ? "建议加强提曝气：高负荷冲击联动上调 DO 目标值" : "建议提高曝气：上调好氧区 DO 目标值",
    action: { param: "doSetpoint", from: s.bio.doSetpoint, to },
    reasons: [
      { label: "好氧区 DO 测量值", value: `近 10 分钟均值 ${doWin.avg.toFixed(2)} mg/L，低于 DO 目标值 ${s.bio.doSetpoint.toFixed(1)} mg/L` },
      {
        label: "进水氨氮负荷",
        value: `进水瞬时流量 ${s.influent.flow.toFixed(0)} m³/h × 进水氨氮 ${s.influent.nh4.toFixed(1)} mg/L（进水氨氮负荷 ${infNh4Load.toFixed(1)} kg/h）`,
      },
      ...(observation ? [{ label: "此前负荷观察", value: observation.reasons[0].value }] : []),
      {
        label: "出水氮指标",
        value: `出水氨氮 ${s.effluent.nh4.toFixed(2)} mg/L（氨氮内控上限 ${limits.nh4InternalLimit} mg/L），出水总氮 ${s.effluent.tn.toFixed(1)} mg/L（总氮内控上限 ${limits.tnInternalLimit} mg/L）`,
      },
    ],
    checks: [
      { label: "仪表数据质量", ok: true, detail: "DO / 曝气风量可信" },
      { label: "曝气风量负荷", ok: true, detail: `${pct.toFixed(0)}% < 95%` },
      { label: "总氮内控上限校验", ok: !overTnLimit, detail: `${s.effluent.tn.toFixed(1)} / ${limits.tnInternalLimit} mg/L` },
      { label: "间隔与复评", ok: !restriction, detail: restriction || "满足约束" },
    ],
    dataQuality: quality,
    constraints: [
      restriction || "已满足最小调节间隔与复评约束",
      `调整后 DO 目标值 ${to.toFixed(1)} mg/L，处于 ${limits.doSetpointMin}~${limits.doSetpointMax} 允许范围`,
      urgent
        ? `高负荷/逼近内控上限联动启用应急步长 +${step.toFixed(1)} mg/L（常规 ${limits.doSetpointStep.toFixed(1)} mg/L）`
        : (overTnLimit
          ? `出水总氮超内控上限，步长收敛为常规 +${step.toFixed(1)} mg/L 以防过度破坏反硝化`
          : `单次步长 +${step.toFixed(1)} mg/L，人工核对确认后在原中控平台执行调节`),
    ],
    blocked: Boolean(restriction),
    forecast: {
      doRange: `${(to - 0.2).toFixed(1)} ~ ${(to + 0.2).toFixed(1)} mg/L`,
      responseMinutes: "30~45 分钟逐步趋稳",
      nh4Trend: "有助于维持硝化能力，抑制出水氨氮上升风险",
      energyDeltaPct: urgent ? "+9% ~ +16%（风机电耗，保达标优先）" : "+6% ~ +12%（风机电耗，随实际风量变化）",
    },
    risks,
    knowledgeRef: KB.aeration,
    expiresAtTick: s.tick + 15,
    reviewAfterTick: s.tick + limits.reviewAfter,
  };
}

export function buildLowerAdvice(s, limits, {
  doHighWin, to, mode = "energy", infNh4Load, quality, restriction,
}) {
  const isTnProtect = mode === "tn-protect";
  return {
    kind: "lower",
    ruleCode: isTnProtect ? "R-AER-03" : "R-AER-02",
    type: "adjust",
    priority: "medium",
    title: isTnProtect ? "建议适度控氧：防止过曝气推高出水总氮" : "建议低负荷降耗：小步下调 DO 目标值",
    action: { param: "doSetpoint", from: s.bio.doSetpoint, to },
    reasons: [
      { label: "好氧区 DO 测量值", value: `近 15 分钟均值 ${doHighWin.avg.toFixed(2)} mg/L，持续高于 DO 目标值 ${s.bio.doSetpoint.toFixed(1)} mg/L` },
      isTnProtect
        ? { label: "出水总氮风险", value: `出水总氮 ${s.effluent.tn.toFixed(1)} mg/L 已超总氮内控上限 ${limits.tnInternalLimit} mg/L，过曝气正通过内回流抑制反硝化` }
        : { label: "低负荷联锁", value: `进水瞬时流量 ${s.influent.flow.toFixed(0)} m³/h，进水氨氮负荷 ${infNh4Load.toFixed(1)} kg/h（低于上限 ${limits.lowLoadNh4Max} kg/h）` },
      { label: "出水达标裕量", value: `出水氨氮 ${s.effluent.nh4.toFixed(2)} mg/L 裕量充足（氨氮内控上限 ${limits.nh4InternalLimit} mg/L），出水总氮 ${s.effluent.tn.toFixed(1)} mg/L` },
    ],
    checks: [
      { label: "仪表数据质量", ok: true, detail: "DO / 曝气风量可信" },
      { label: "氨氮安全裕量", ok: true, detail: `${s.effluent.nh4.toFixed(2)} < ${Math.min(0.5, limits.nh4InternalLimit)} mg/L` },
      { label: "进水负荷平稳", ok: true, detail: `进水氨氮负荷 ${infNh4Load.toFixed(1)} kg/h` },
      { label: "总氮内控上限校验", ok: s.effluent.tn < limits.tnInternalLimit, detail: `${s.effluent.tn.toFixed(1)} / ${limits.tnInternalLimit} mg/L` },
    ],
    dataQuality: quality,
    constraints: [
      restriction || "已满足最小调节间隔与复评约束",
      `调整后 DO 目标值 ${to.toFixed(1)} mg/L，不低于 DO 目标值下限 ${limits.doSetpointMin} mg/L`,
    ],
    blocked: Boolean(restriction),
    forecast: {
      doRange: `${(to - 0.2).toFixed(1)} ~ ${(to + 0.2).toFixed(1)} mg/L`,
      responseMinutes: "20~40 分钟逐步趋稳",
      nh4Trend: isTnProtect
        ? "预计出水氨氮保持稳定，同时缓解回流带氧、促使出水总氮回落"
        : "预计出水氨氮维持当前水平，同时避免过曝气抬升出水总氮",
      energyDeltaPct: "-8% ~ -15%（预计风机电耗参考）",
    },
    risks: ["若进水氨氮负荷回升，需及时恢复 DO 目标值", "下调后需持续关注出水氨氮与出水总氮变化"],
    knowledgeRef: KB.energy,
    expiresAtTick: s.tick + 15,
    reviewAfterTick: s.tick + limits.reviewAfter,
  };
}

export function buildObserveAdvice(s, { flowRising, flowWin, nh4Win, doVal, quality }) {
  const infNh4Load = (s.influent.flow * s.influent.nh4) / 1000;
  return {
    kind: "observe",
    ruleCode: "R-AER-00",
    type: "observe",
    priority: "low",
    title: "进水氨氮负荷上升，建议密切关注好氧区 DO 测量值",
    action: null,
    reasons: [
      flowRising
        ? { label: "进水瞬时流量", value: `近 1 小时由 ${flowWin.first.toFixed(0)} 升至 ${flowWin.last.toFixed(0)} m³/h（+15% 以上，进水氨氮负荷 ${infNh4Load.toFixed(1)} kg/h）` }
        : { label: "进水氨氮", value: `近 1 小时由 ${nh4Win.first.toFixed(1)} 升至 ${nh4Win.last.toFixed(1)} mg/L（+20% 以上，进水氨氮负荷 ${infNh4Load.toFixed(1)} kg/h）` },
      { label: "好氧区 DO 测量值", value: `${doVal.toFixed(2)} mg/L，暂处于 DO 目标值范围内` },
    ],
    checks: [
      { label: "负荷上升识别", ok: true, detail: `进水氨氮负荷 ${infNh4Load.toFixed(1)} kg/h` },
      { label: "防提前过曝气", ok: true, detail: "DO 未跌破前暂不加曝气" },
    ],
    dataQuality: quality,
    constraints: ["DO 未跌破阈值前不提前调节，避免过曝气推高出水总氮"],
    forecast: { note: "耗氧需求将随负荷上升，若好氧区 DO 测量值持续回落将生成提高曝气建议" },
    risks: [],
    knowledgeRef: KB.aeration,
    expiresAtTick: s.tick + 30,
    reviewAfterTick: s.tick + 30,
  };
}

export function buildMonitorStatus(s, limits, {
  doWin,
  doHighWin,
  loadRising,
  infNh4Load,
  lowTemp,
  lowTempFloor,
  pendingReviewTicks,
  raiseCooldown,
  lowerCooldown,
}) {
  const doVal = s.measured.do;
  const quality = s.measured.doQuality;
  const setpoint = s.bio.doSetpoint;

  if (doVal !== null && quality === "good") {
    const lowInstant = doVal < setpoint - 0.35;
    const lowAvg = Boolean(doWin && doWin.avg < setpoint - 0.35);
    if (lowInstant) {
      if (lowAvg && raiseCooldown > 0) {
        return {
          level: "warning",
          title: `DO 偏低，同类建议冷却中（剩余约 ${raiseCooldown} 仿真分钟）`,
          detail: `当前好氧区 DO 测量值 ${doVal.toFixed(2)} mg/L（DO 目标值 ${setpoint.toFixed(1)} mg/L），为避免短时重复弹窗，冷却结束后将重新评估是否上调。`,
        };
      }
      if (!lowAvg) {
        const avgText = doWin ? `近 10 分钟均值 ${doWin.avg.toFixed(2)} mg/L` : "正在累计趋势窗口";
        return {
          level: "warning",
          title: "已监测到 DO 偏低，正在确认 10 分钟趋势",
          detail: `当前好氧区 DO 测量值 ${doVal.toFixed(2)} mg/L（DO 目标值 ${setpoint.toFixed(1)} mg/L），${avgText}；确认持续偏低后将生成提高曝气建议。`,
        };
      }
    }

    if (pendingReviewTicks > 0) {
      return {
        level: "info",
        title: `已执行调节，等待自动复评（剩余约 ${pendingReviewTicks} 仿真分钟）`,
        detail: "上次 DO 目标值调节正在观察生效过程，复评完成前暂不连续输出新调节建议。",
      };
    }

    const highInstant = doVal > setpoint + 0.35;
    const highAvg = Boolean(doHighWin && doHighWin.avg > setpoint + 0.7);
    const overTn = s.effluent.tn >= limits.tnInternalLimit;
    const tnHighAvg = Boolean(doHighWin && doHighWin.avg > setpoint + 0.45 && overTn);
    if (highInstant) {
      const lowLoad = (s.scenario.night || s.influent.flow < 700) && infNh4Load <= limits.lowLoadNh4Max;
      const nh4Safe = s.effluent.nh4 < Math.min(0.5, limits.nh4InternalLimit);
      const nextLower = Math.round(Math.max(limits.doSetpointMin, setpoint - limits.doSetpointStep) * 10) / 10;
      if (lowTemp && nextLower < lowTempFloor - 1e-9) {
        return {
          level: "info",
          title: `低温保护生效（水温 ${s.influent.temp.toFixed(0)} ℃ < ${limits.lowTempThreshold} ℃），暂不下调 DO 目标值`,
          detail: `低温易抑制硝化活性，DO 目标值维持不低于 ${lowTempFloor.toFixed(1)} mg/L，暂不触发降耗下调。`,
        };
      }
      if ((!lowLoad && !overTn) || !nh4Safe || s.scenario.shock || s.scenario.storm || loadRising) {
        return {
          level: "info",
          title: "已监测到 DO 偏高，暂不触发降耗下调",
          detail: `当前好氧区 DO 测量值 ${doVal.toFixed(2)} mg/L 高于 DO 目标值 ${setpoint.toFixed(1)} mg/L，但进水氨氮负荷（${infNh4Load.toFixed(1)} kg/h）或出水达标裕量未满足下调条件。`,
        };
      }
      if (!highAvg && !tnHighAvg) {
        const avgText = doHighWin ? `近 15 分钟均值 ${doHighWin.avg.toFixed(2)} mg/L` : "正在累计趋势窗口";
        return {
          level: "info",
          title: "DO 偏高，正在确认 15 分钟稳定趋势",
          detail: `当前好氧区 DO 测量值 ${doVal.toFixed(2)} mg/L，${avgText}；持续高于阈值且进水负荷平稳后将评估控氧降耗下调。`,
        };
      }
      if (setpoint <= limits.doSetpointMin + 1e-9) {
        return {
          level: "info",
          title: "DO 偏高，DO 目标值已处于允许下限",
          detail: `当前 DO 目标值已为允许下限 ${limits.doSetpointMin.toFixed(1)} mg/L，维持当前运行状态。`,
        };
      }
      if (lowerCooldown > 0) {
        return {
          level: "info",
          title: `DO 偏高，控氧降耗建议冷却中（剩余约 ${lowerCooldown} 仿真分钟）`,
          detail: "距上次下调建议未满冷却期，期间暂不重复提示。",
        };
      }
    }
  }

  if (pendingReviewTicks > 0) {
    return {
      level: "info",
      title: `已执行调节，等待自动复评（剩余约 ${pendingReviewTicks} 仿真分钟）`,
      detail: "上次调节正在观察生效过程，到期后将自动采样并回填复评结果。",
    };
  }

  return {
    level: "normal",
    title: "暂无待处理建议",
    detail: "我会持续监测好氧区 DO 测量值、进水氨氮负荷、曝气风量、出水氨氮与出水总氮。满足多参数联动条件时，将在此给出可追溯建议。",
  };
}
