/**
 * Patter v8.9.0 — Layer 3 Renderer Extension Contract (Ru Celadon 「雨过天青 · 粉墙水镜」)
 * Strictly lives in renderer-extension/ (NEVER touches locked out/renderer/).
 * Zero millisecond engineering clutter on user-facing migration wizard cards.
 */

export type MigrationStepLabel = "只读预检" | "原子冷备" | "无损合流" | "玉润回滚";

export interface V890MigrationCardModel {
  step: MigrationStepLabel;
  sealChar: "筹" | "成";
  summary: string;
  junctionBadge: "联接完好" | "需先复核";
  actions: readonly ["开始无损合流", "保留独立预览"];
}

export function buildMigrationWizardCard(input: {
  mode: "dry_run" | "execute" | "rollback";
  newFiles: number;
  conflictFiles: number;
  junctionIntact: boolean;
}): V890MigrationCardModel {
  const stepMap: Record<typeof input.mode, MigrationStepLabel> = {
    dry_run: "只读预检",
    execute: "无损合流",
    rollback: "玉润回滚"
  };
  return {
    step: stepMap[input.mode],
    sealChar: input.mode === "execute" ? "成" : "筹",
    summary: `待合入新增文件 ${input.newFiles} 项，同名冲突 ${input.conflictFiles} 项将以副本留存，绝不覆盖生产原件。`,
    junctionBadge: input.junctionIntact ? "联接完好" : "需先复核",
    actions: ["开始无损合流", "保留独立预览"] as const
  };
}
