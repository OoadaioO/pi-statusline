import type { StatsSnapshot } from "./stats.ts";

const EMPTY = "—";

export function formatDuration(totalMs: number): string {
	const safeMs = Number.isFinite(totalMs) && totalMs > 0 ? totalMs : 0;
	const totalSeconds = Math.floor(safeMs / 1000);
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;
	const parts: string[] = [];
	if (hours > 0) parts.push(`${hours}h`);
	if (minutes > 0) parts.push(`${minutes}m`);
	if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);
	return parts.join("");
}

/** @deprecated Use formatDuration instead. */
export function formatDurationParts(totalMs: number): string {
	return formatDuration(totalMs);
}

export function formatFooterTps(tps: number | null): string {
	return tps === null || !Number.isFinite(tps) ? `${EMPTY}tok/s` : `${Math.round(tps)}tok/s`;
}

export function formatFooterSummary(stats: StatsSnapshot): string {
	return `${stats.rounds}/${stats.steps}(R/S)·${formatFooterTps(stats.tps)}`;
}

export function formatTtft(ttftMs: number | null): string {
	return ttftMs === null || !Number.isFinite(ttftMs) ? EMPTY : `${(ttftMs / 1000).toFixed(2)} 秒`;
}

export function formatTps(tps: number | null): string {
	return tps === null || !Number.isFinite(tps) ? EMPTY : `${tps.toFixed(2)} tok/s`;
}

export function formatSpeedReport(stats: StatsSnapshot): string {
	return [
		"会话统计",
		`轮次/步骤：${stats.rounds}轮${stats.steps}步`,
		`模型用时：${formatDuration(stats.modelDurationMs)}`,
		`工具调用用时：${formatDuration(stats.toolDurationMs)}`,
		`首 token 平均（TTFT）：${formatTtft(stats.avgTtftMs)}`,
		`输出速度（TPS）：${formatTps(stats.tps)}`,
		`累计输出 token：${stats.completedOutputTokens}`,
		`工具调用次数：${stats.toolCalls}`,
	].join("\n");
}
