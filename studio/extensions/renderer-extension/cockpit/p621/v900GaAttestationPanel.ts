/**
 * Patter v9.0.0 (GA) — Layer 3 Renderer Extension Contract (Ru Celadon 「雨过天青 · 粉墙水镜」)
 * Strictly lives in renderer-extension/ (NEVER touches locked out/renderer/).
 * Zero millisecond engineering clutter on GA attestation cards.
 */

export interface V900GaAttestationCardModel {
  title: "玉润封版" | "待验签核";
  sealChar: "成" | "筹";
  versionLabel: string;
  signingBadge: "签名完备" | "待签名";
  channelBadge: "正式通道已锁定（待拍板）" | "已授权放量";
  summary: string;
}

export function buildGaAttestationCard(input: {
  version: string;
  gaBuildReady: boolean;
  latestYmlPublishAllowed: boolean;
  authenticodeVerifiedCount: number;
}): V900GaAttestationCardModel {
  return {
    title: input.gaBuildReady ? "玉润封版" : "待验签核",
    sealChar: input.gaBuildReady ? "成" : "筹",
    versionLabel: `Patter 淅语 v${input.version} GA`,
    signingBadge: input.gaBuildReady ? "签名完备" : "待签名",
    channelBadge: input.latestYmlPublishAllowed ? "已授权放量" : "正式通道已锁定（待拍板）",
    summary: input.gaBuildReady
      ? `已完成 ${input.authenticodeVerifiedCount} 项核心二进制逐文件验签与干净系统放行检查，静候拍板切换正式通道。`
      : "尚有签核项未完成，正式通道保持冻结。"
  };
}
