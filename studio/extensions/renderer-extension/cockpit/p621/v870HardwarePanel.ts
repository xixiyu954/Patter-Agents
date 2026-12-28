/**
 * Patter v8.7.0 — Layer 3 Renderer Extension Contract (Ru Celadon 「雨过天青 · 粉墙水镜」)
 * Strictly lives in renderer-extension/ (NEVER touches locked out/renderer/).
 * Enforces zero millisecond engineering clutter on user-facing HUD cards.
 */

export type CeladonHealthGrade = "极速" | "畅通" | "稳定" | "需关注";

export interface V870RecoveryBannerModel {
  title: "玉润复原" | "清风启程";
  grade: CeladonHealthGrade;
  summary: string;
  sealChar: "成" | "筹";
}

export interface V870ConflictCardModel {
  conflictId: string;
  entityLabel: string;
  localDevice: string;
  remoteDevice: string;
  actions: readonly ["保留本机", "采纳远端", "并行留存副本"];
}

export interface V870SoakWaterGlassCard {
  grade: CeladonHealthGrade;
  walStatus: "轻盈" | "已自动归档";
  caption: string;
}

export function buildRecoveryBanner(input: {
  uncleanShutdown: boolean;
  quickCheckResult: string;
  opsRolledBack: number;
}): V870RecoveryBannerModel {
  if (!input.uncleanShutdown) {
    return {
      title: "清风启程",
      grade: "极速",
      summary: "上次退出完整无损，本地水镜库运行正常。",
      sealChar: "成"
    };
  }
  const ok = input.quickCheckResult === "ok";
  return {
    title: "玉润复原",
    grade: ok ? "稳定" : "需关注",
    summary: ok
      ? `检测到意外中断，已完成自检并安全回滚 ${input.opsRolledBack} 项未落盘操作。`
      : "检测到意外中断且数据库需人工复核，请先导出备份。",
    sealChar: ok ? "成" : "筹"
  };
}

export function buildSoakWaterGlassCard(input: {
  healthGrade: CeladonHealthGrade;
  walCheckpointed: boolean;
}): V870SoakWaterGlassCard {
  const captionMap: Record<CeladonHealthGrade, string> = {
    极速: "长稳巡航中，内存与水镜库保持轻盈。",
    畅通: "持续运行顺畅，各项资源处于健康区间。",
    稳定: "负载略有波动，系统已自动平稳调度。",
    需关注: "检测到持续高负载，建议保存后重启释压。"
  };
  return {
    grade: input.healthGrade,
    walStatus: input.walCheckpointed ? "已自动归档" : "轻盈",
    caption: captionMap[input.healthGrade]
  };
}

export function buildConflictCard(input: {
  conflictId: string;
  entityId: string;
  localDeviceId: string;
  remoteDeviceId: string;
}): V870ConflictCardModel {
  return {
    conflictId: input.conflictId,
    entityLabel: input.entityId,
    localDevice: input.localDeviceId,
    remoteDevice: input.remoteDeviceId,
    actions: ["保留本机", "采纳远端", "并行留存副本"] as const
  };
}
