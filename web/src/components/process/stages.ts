import {
  ArrowDownToDot, Biohazard, Filter,
  Layers, ShieldCheck, type LucideIcon,
} from "lucide-react";
import { DO_ADJUSTMENT } from "@/lib/advice";
import type { RuleLimits } from "@/lib/admin";
import type { DoFaultType, HistoryPoint, Quality, SimState } from "@/lib/types";

export type Status = "normal" | "warning" | "danger";
export type Metric = [label: string, value: string, unit?: string];

export interface Stage {
  id: string;
  title: string;
  icon: LucideIcon;
  description: string;
  passive?: boolean;
  subtitle?: string;
  status?: Status;
  note?: string;
  metrics: Metric[];
  referenceMetrics?: Metric[];
  referenceTitle?: string;
  trend?: {
    key: keyof HistoryPoint;
    color: string;
    reference?: { value: number; label: string };
  };
}

export const STATUS_LABEL: Record<Status, string> = { normal: "正常", warning: "关注", danger: "异常" };

function doStatus(value: number | null, target: number, quality: Quality): Status {
  if (quality === "bad" || value === null) return "danger";
  if (quality === "suspect") return "warning";
  const difference = Math.abs(value - target);
  if (difference > 0.8) return "danger";
  return difference > 0.35 ? "warning" : "normal";
}

function doQualityNote(value: number | null, target: number, quality: Quality, faultType: DoFaultType, airflowBad: boolean) {
  let doNote = "DO 测量正常";
  if (faultType === "offline") doNote = "DO 数据中断";
  else if (faultType === "stuck") doNote = "DO 数值卡死";
  else if (faultType === "spike") doNote = "DO 瞬时跳变（可疑）";
  else if (faultType === "drift") doNote = "DO 探头漂移（可疑）";
  else if (quality === "bad" || value === null) doNote = "DO 数据异常";
  else if (quality === "suspect") doNote = "DO 数据可疑";
  else {
    const diff = value - target;
    if (diff < -0.8) doNote = "DO 明显偏低（低于目标值）";
    else if (diff < -0.35) doNote = "DO 偏低，关注供氧";
    else if (diff > 0.8) doNote = "DO 明显偏高（暂态过冲或低负荷）";
    else if (diff > 0.35) doNote = "DO 偏高";
  }
  return airflowBad ? `${doNote} · 风量反馈异常` : doNote;
}

function outletStatus(nh4: number, nh4Limit: number, tn: number, tnLimit: number): Status {
  if (nh4 >= nh4Limit || tn >= 15) return "danger";
  if (nh4 >= nh4Limit * 0.75 || tn >= tnLimit) return "warning";
  return "normal";
}

export function buildProcessStages(state: SimState, limits: RuleLimits) {
  const { influent, bio, measured, effluent } = state;
  const airflowBad = measured.airflowQuality === "bad";
  const feedbackAirflow = measured.airflow ?? bio.airflow;
  const doValue = measured.do === null ? "—" : measured.do.toFixed(2);

  const biologicalStage: Stage = {
    id: DO_ADJUSTMENT.stageId,
    title: DO_ADJUSTMENT.stageName,
    icon: Biohazard,
    description: "",
    status: doStatus(measured.do, bio.doSetpoint, measured.doQuality),
    note: doQualityNote(measured.do, bio.doSetpoint, measured.doQuality, measured.doFaultType, airflowBad),
    metrics: [
      ["DO 测量值", doValue, "mg/L"],
      ["DO 目标值", bio.doSetpoint.toFixed(1), "mg/L"],
      ["曝气风量", feedbackAirflow.toFixed(0), "m³/h"],
    ],
    referenceTitle: "好氧区监测",
    referenceMetrics: [
      ["好氧回流总氮", (bio.aerobicReturnTn ?? 9.05).toFixed(2), "mg/L"],
      ["好氧区氨氮", (bio.aerobicNh4 ?? 0.36).toFixed(2), "mg/L"],
      ["好氧区 MLSS", bio.mlss.toFixed(0), "mg/L"],
      ["好氧区硝态氮", (bio.aerobicNo3 ?? 7.42).toFixed(2), "mg/L"],
    ],
    trend: {
      key: "measuredDo",
      color: "var(--chart-do)",
      reference: { value: bio.doSetpoint, label: "DO 目标值" },
    },
  };

  const process: Stage[] = [
    {
      id: "inlet",
      title: "进水口",
      icon: ArrowDownToDot,
      description: "",
      metrics: [
        ["瞬时流量", influent.flow.toFixed(0), "m³/h"],
        ["进水氨氮", influent.nh4.toFixed(1), "mg/L"],
        ["氨氮负荷", ((influent.flow * influent.nh4) / 1000).toFixed(1), "kg/h"],
        ["水温", influent.temp.toFixed(0), "℃"],
      ],
      trend: { key: "flow", color: "var(--primary)" },
    },
    {
      id: "pretreatment",
      title: "预处理",
      icon: Filter,
      description: "粗格栅、提升泵池、细格栅、沉砂池及膜格栅（非曝气调控环节）。",
      passive: true,
      subtitle: "格栅 · 提升 · 沉砂",
      metrics: [],
    },
    biologicalStage,
    {
      id: "membrane",
      title: "MBR 膜池",
      icon: Layers,
      description: "膜组件泥水分离环节（非曝气调控环节）。",
      passive: true,
      subtitle: "泥水分离",
      metrics: [],
    },
    {
      id: "outlet",
      title: "消毒出水",
      icon: ShieldCheck,
      description: "",
      status: outletStatus(effluent.nh4, limits.nh4InternalLimit, effluent.tn, limits.tnInternalLimit),
      metrics: [
        ["出水氨氮", effluent.nh4.toFixed(2), "mg/L"],
        ["出水总氮", effluent.tn.toFixed(1), "mg/L"],
        ["氨氮内控上限", String(limits.nh4InternalLimit), "mg/L"],
        ["总氮内控上限", String(limits.tnInternalLimit), "mg/L"],
      ],
      trend: { key: "effNh4", color: "var(--chart-nh4)", reference: { value: limits.nh4InternalLimit, label: "内控上限" } },
    },
  ];

  return { biologicalStage, process };
}
