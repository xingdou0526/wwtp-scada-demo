// 经验案例库 API 封装与类型定义
import { requestJson } from "@/lib/api";

export const EXPERIENCE_TAG_OPTIONS = [
  "进水氨氮冲击",
  "夜间低负荷",
  "过曝气控总氮",
  "冬季低温",
  "夏季高温",
  "暴雨冲击",
  "节能降耗",
  "常规低氧",
] as const;

export interface ExperienceContext {
  flow: number;
  infNh4: number;
  infNh4Load: number;
  temp: number;
  do: number;
  doSetpoint: number;
  airflow: number;
  effNh4: number;
  effTn: number;
  power: number;
}

export interface ExperienceOutcome {
  reviewMinutes: number;
  do: number;
  airflow: number;
  effNh4: number;
  effTn: number;
  power: number;
  headline: string;
}

export interface ExperienceCase {
  id: string;
  operationId: string | null;
  sourceType: "seed" | "operation";
  title: string;
  direction: "raise" | "lower";
  ruleCode: string;
  tags: string[];
  summary: string;
  context: ExperienceContext;
  action: { param: string; from: number; to: number };
  outcome: ExperienceOutcome;
  enabled: boolean;
  confirmedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MatchedExperience {
  id: string;
  operationId: string | null;
  title: string;
  tags: string[];
  summary: string;
  action: { param: string; from: number; to: number };
  outcome: ExperienceOutcome;
  confirmedBy: string;
  createdAt: string;
  sourceType: "seed" | "operation";
  similarity: number;
}

export interface PrecipitateInput {
  operationId: string;
  title: string;
  summary: string;
  tags: string[];
}

export interface UpdateExperienceInput {
  title?: string;
  summary?: string;
  tags?: string[];
  enabled?: boolean;
}

export async function fetchExperiences(signal?: AbortSignal): Promise<ExperienceCase[]> {
  const data = await requestJson<{ experiences: ExperienceCase[] }>("/api/experiences", { signal });
  return data.experiences;
}

export async function precipitateExperience(input: PrecipitateInput): Promise<ExperienceCase> {
  const data = await requestJson<{ ok: true; experience: ExperienceCase }>("/api/experiences", {
    method: "POST",
    body: input,
  });
  return data.experience;
}

export async function updateExperience(id: string, changes: UpdateExperienceInput): Promise<ExperienceCase> {
  const data = await requestJson<{ ok: true; experience: ExperienceCase }>(
    `/api/experiences/${encodeURIComponent(id)}`,
    { method: "PATCH", body: changes },
  );
  return data.experience;
}

export async function deleteExperience(id: string): Promise<void> {
  await requestJson<{ ok: true }>(`/api/experiences/${encodeURIComponent(id)}`, { method: "DELETE" });
}
