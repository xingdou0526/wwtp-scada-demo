// 经验案例库持久化存储：仅沉淀经人工确认有效的操作，支持预置典型案例与全链路追溯
import { fileURLToPath } from "node:url";
import { readJsonFile, writeJsonFile } from "./json-file.js";

const defaultFile = fileURLToPath(new URL("./data/experiences.json", import.meta.url));
const MAX_EXPERIENCES = 200;

export const ALLOWED_EXPERIENCE_TAGS = Object.freeze([
  "进水氨氮冲击",
  "夜间低负荷",
  "过曝气控总氮",
  "冬季低温",
  "夏季高温",
  "暴雨冲击",
  "节能降耗",
  "常规低氧",
]);

export const DEFAULT_EXPERIENCES = Object.freeze([
  {
    id: "EXP-001",
    operationId: null,
    sourceType: "seed",
    title: "夜间低负荷小步节能控氧（2.0→1.8）",
    direction: "lower",
    ruleCode: "R-AER-02",
    tags: ["夜间低负荷", "节能降耗"],
    summary: "夜间进水水量回落至 600 m³/h 左右、氨氮总负荷偏低且出水氨氮裕量充足时，小步下调 DO 目标 0.2 mg/L，可稳定降低风机电耗且出水氨氮无明显波动。",
    context: {
      flow: 580,
      infNh4: 21.2,
      infNh4Load: 12.3,
      temp: 25,
      do: 2.86,
      doSetpoint: 2.0,
      airflow: 980,
      effNh4: 0.28,
      effTn: 12.1,
      power: 39.2,
    },
    action: { param: "doSetpoint", from: 2.0, to: 1.8 },
    outcome: {
      reviewMinutes: 30,
      do: 2.05,
      airflow: 865,
      effNh4: 0.3,
      effTn: 11.75,
      power: 31.8,
      headline: "风量 -115 m³/h、功率 -7.4 kW，出水氨氮稳定 0.30 mg/L",
    },
    enabled: true,
    confirmedBy: "工艺专家（预置）",
    createdAt: "2026-11-26T02:30:00.000Z",
    updatedAt: "2026-11-26T02:30:00.000Z",
  },
  {
    id: "EXP-002",
    operationId: null,
    sourceType: "seed",
    title: "过曝气总氮偏高控氧稳氮（2.0→1.8）",
    direction: "lower",
    ruleCode: "R-AER-03",
    tags: ["过曝气控总氮"],
    summary: "好氧区 DO 长期偏高导致内回流带氧推高出水总氮时，在确认出水氨氮裕量充足且非低温期后，适度下调 DO 目标 0.2 mg/L，既保护反硝化脱氮又减少无效曝气。",
    context: {
      flow: 880,
      infNh4: 24.5,
      infNh4Load: 21.6,
      temp: 25,
      do: 2.75,
      doSetpoint: 2.0,
      airflow: 1220,
      effNh4: 0.26,
      effTn: 12.85,
      power: 75.0,
    },
    action: { param: "doSetpoint", from: 2.0, to: 1.8 },
    outcome: {
      reviewMinutes: 30,
      do: 2.12,
      airflow: 1090,
      effNh4: 0.29,
      effTn: 12.2,
      power: 53.5,
      headline: "出水总氮 -0.65 mg/L、功率 -21.5 kW，出水氨氮维持 0.29 mg/L",
    },
    enabled: true,
    confirmedBy: "工艺专家（预置）",
    createdAt: "2026-11-26T14:20:00.000Z",
    updatedAt: "2026-11-26T14:20:00.000Z",
  },
]);

export class ExperienceError extends Error {
  constructor(message, status = 400, options) {
    super(message, options);
    this.status = status;
  }
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

export function inferOperationTags(operation) {
  const before = operation.before ?? {};
  const from = operation.action?.from ?? operation.during?.from ?? 2.0;
  const to = operation.action?.to ?? operation.during?.to ?? 2.0;
  const flow = Number(before.flow ?? 950);
  const infNh4 = Number(before.infNh4 ?? 25);
  const load = Number(before.infNh4Load ?? (flow * infNh4) / 1000);
  const temp = Number(before.temp ?? 25);
  const effTn = Number(before.effTn ?? 11.5);
  const tags = [];

  if (to > from) {
    if (load >= 30 || infNh4 >= 32 || /冲击/.test(operation.title ?? "")) tags.push("进水氨氮冲击");
    else tags.push("常规低氧");
  } else {
    if (/总氮/.test(operation.title ?? "") || effTn >= 12.5) tags.push("过曝气控总氮");
    if (flow <= 700 || load <= 18 || /低负荷|节能/.test(operation.title ?? "")) {
      tags.push("夜间低负荷");
      tags.push("节能降耗");
    }
  }
  if (flow >= 1200) tags.push("暴雨冲击");
  if (temp < 15) tags.push("冬季低温");
  else if (temp >= 28) tags.push("夏季高温");

  return [...new Set(tags)].slice(0, 4);
}

export function buildOutcomeHeadline(before, after, direction) {
  const dDo = round2((after.do ?? 0) - (before.do ?? 0));
  const dAir = Math.round((after.airflow ?? 0) - (before.airflow ?? 0));
  const dPower = round1((after.power ?? 0) - (before.power ?? 0));
  const signFixed = (v, digits) => `${v > 0 ? "+" : ""}${v.toFixed(digits)}`;
  const signInt = (v) => (v > 0 ? `+${v}` : `${v}`);
  const parts = [];
  if (direction === "raise") {
    parts.push(`DO ${signFixed(dDo, 2)} mg/L`);
    parts.push(`风量 ${signInt(dAir)} m³/h`);
    parts.push(`出水氨氮 ${Number(after.effNh4 ?? 0).toFixed(2)} mg/L`);
  } else {
    parts.push(`风量 ${signInt(dAir)} m³/h`);
    parts.push(`功率 ${signFixed(dPower, 1)} kW`);
    if (typeof before.effTn === "number" && typeof after.effTn === "number" && after.effTn < before.effTn - 0.05) {
      parts.push(`总氮 ${signFixed(round2(after.effTn - before.effTn), 2)} mg/L`);
    } else {
      parts.push(`出水氨氮稳定 ${Number(after.effNh4 ?? 0).toFixed(2)} mg/L`);
    }
  }
  return parts.join("、");
}

function cleanText(value, label, maxLen, required = true) {
  if (typeof value !== "string") {
    if (!required) return "";
    throw new ExperienceError(`${label}不能为空`);
  }
  const trimmed = value.trim();
  if (required && !trimmed) throw new ExperienceError(`${label}不能为空`);
  if (trimmed.length > maxLen) throw new ExperienceError(`${label}限 ${maxLen} 字以内`);
  return trimmed;
}

function cleanTags(tags, fallback) {
  const source = Array.isArray(tags) ? tags : fallback;
  const cleaned = [...new Set(
    source
      .filter((t) => typeof t === "string")
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t.length <= 24),
  )].slice(0, 6);
  return cleaned.length ? cleaned : fallback;
}

export function openExperienceStore(file = process.env.WWTP_EXPERIENCE_FILE || defaultFile) {
  const initial = readJsonFile(file, DEFAULT_EXPERIENCES);
  let items = Array.isArray(initial) ? initial : [...DEFAULT_EXPERIENCES];
  let seq = 0;
  for (const item of items) {
    const match = /^EXP-(\d+)$/.exec(item?.id ?? "");
    if (match) seq = Math.max(seq, Number(match[1]));
  }

  function persist(next) {
    const capped = next.slice(0, MAX_EXPERIENCES);
    try {
      writeJsonFile(file, capped);
    } catch (cause) {
      throw new ExperienceError("保存经验案例库失败，请重试", 503, { cause });
    }
    items = capped;
  }

  return {
    list() {
      return items;
    },
    get(id) {
      return items.find((item) => item.id === id);
    },
    findByOperationId(operationId) {
      return items.find((item) => item.operationId === operationId);
    },
    precipitateFromOperation(operation, input = {}, confirmedBy = "admin") {
      if (!operation) throw new ExperienceError("操作记录不存在", 404);
      if (!operation.after) throw new ExperienceError("该操作尚未完成自动复评，暂不可沉淀为经验");
      if (operation.feedback?.effective !== true) {
        throw new ExperienceError("请先在人工反馈中确认该次操作「有效」，再沉淀为经验案例");
      }
      if (items.some((item) => item.operationId === operation.id)) {
        throw new ExperienceError("该操作记录已沉淀为经验案例，无需重复沉淀", 409);
      }

      const before = operation.before;
      const after = operation.after;
      const from = operation.action?.from ?? operation.during.from;
      const to = operation.action?.to ?? operation.during.to;
      const direction = to >= from ? "raise" : "lower";
      const defaultTags = inferOperationTags(operation);
      const defaultTitle = `${operation.title.replace(/^建议/, "")}（${from.toFixed(1)}→${to.toFixed(1)}）`;
      const defaultSummary = operation.feedback?.evaluation || operation.operatorNote ||
        `类似工况下将 DO 目标从 ${from.toFixed(1)} 调至 ${to.toFixed(1)} mg/L，复评验证有效。`;

      const title = cleanText(input.title ?? defaultTitle, "经验标题", 80, true);
      const summary = cleanText(input.summary ?? defaultSummary, "经验心得", 600, true);
      const tags = cleanTags(input.tags, defaultTags);

      seq += 1;
      const now = new Date().toISOString();
      const flow = round1(before.flow ?? 950);
      const infNh4 = round1(before.infNh4 ?? 25);
      const context = {
        flow,
        infNh4,
        infNh4Load: round1(before.infNh4Load ?? (flow * infNh4) / 1000),
        temp: round1(before.temp ?? 25),
        do: round2(before.do ?? 2.0),
        doSetpoint: round1(before.doSetpoint ?? from),
        airflow: Math.round(before.airflow ?? 1100),
        effNh4: round2(before.effNh4 ?? 0.3),
        effTn: round2(before.effTn ?? 11.5),
        power: round1(before.power ?? 55),
      };
      const outcomeCore = {
        reviewMinutes: Math.max(1, (after.tick ?? 0) - (before.tick ?? 0)),
        do: round2(after.do ?? 2.0),
        airflow: Math.round(after.airflow ?? 1100),
        effNh4: round2(after.effNh4 ?? 0.3),
        effTn: round2(after.effTn ?? before.effTn ?? 11.5),
        power: round1(after.power ?? 55),
      };
      const entry = {
        id: `EXP-${String(seq).padStart(3, "0")}`,
        operationId: operation.id,
        sourceType: "operation",
        title,
        direction,
        ruleCode: operation.ruleCode ?? (direction === "raise" ? "R-AER-01" : "R-AER-02"),
        tags,
        summary,
        context,
        action: { param: "doSetpoint", from: round1(from), to: round1(to) },
        outcome: {
          ...outcomeCore,
          headline: buildOutcomeHeadline(context, outcomeCore, direction),
        },
        enabled: true,
        confirmedBy: (typeof confirmedBy === "string" && confirmedBy.trim()) || "admin",
        createdAt: now,
        updatedAt: now,
      };
      persist([entry, ...items]);
      return entry;
    },
    update(id, changes = {}) {
      const index = items.findIndex((item) => item.id === id);
      if (index === -1) throw new ExperienceError("经验案例不存在", 404);
      const prev = items[index];
      const editsContent = changes.title !== undefined || changes.summary !== undefined || changes.tags !== undefined;
      const nextEnabled = changes.enabled !== undefined ? Boolean(changes.enabled) : prev.enabled;
      if (prev.enabled && editsContent && nextEnabled !== false) {
        throw new ExperienceError("该经验案例正在参与决策参考，请先停用后再编辑", 409);
      }
      const title = changes.title !== undefined ? cleanText(changes.title, "经验标题", 80, true) : prev.title;
      const summary = changes.summary !== undefined ? cleanText(changes.summary, "经验心得", 600, true) : prev.summary;
      const tags = changes.tags !== undefined ? cleanTags(changes.tags, prev.tags) : prev.tags;
      const updated = { ...prev, title, summary, tags, enabled: nextEnabled, updatedAt: new Date().toISOString() };
      const next = items.slice();
      next[index] = updated;
      persist(next);
      return updated;
    },
    remove(id) {
      const target = items.find((item) => item.id === id);
      if (!target) throw new ExperienceError("经验案例不存在", 404);
      if (target.enabled) {
        throw new ExperienceError("该经验案例正在参与决策参考，请先停用后再删除", 409);
      }
      persist(items.filter((item) => item.id !== id));
    },
  };
}
