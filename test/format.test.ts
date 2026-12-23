import { describe, expect, it } from "vitest";
import { formatDuration, formatFooterSummary, formatFooterTps, formatSpeedReport, formatTps, formatTtft } from "../src/format.ts";
import type { StatsSnapshot } from "../src/stats.ts";

const base: StatsSnapshot = {
	rounds: 4,
	steps: 8,
	modelDurationMs: 3_661_000,
	toolDurationMs: 125_000,
	completedResponses: 8,
	ttftCount: 8,
	ttftTotalMs: 12_000,
	avgTtftMs: 1500,
	tpsCount: 8,
	completedOutputTokens: 400,
	generationDurationMs: 8000,
	tps: 50,
	toolCalls: 3,
};

describe("format", () => {
	it("formats durations as HH:MM:SS", () => {
		expect(formatDuration(3_661_000)).toBe("1h1m1s");
		expect(formatDuration(125_000)).toBe("2m5s");
		expect(formatDuration(12_000)).toBe("12s");
		expect(formatDuration(-10)).toBe("0s");
		expect(formatDuration(0)).toBe("0s");
	});

	it("formats footer summary and placeholders", () => {
		expect(formatFooterSummary(base)).toBe("4/8(R/S)·50tok/s");
		expect(formatFooterTps(null)).toBe("—tok/s");
		expect(formatFooterSummary({ ...base, tps: 50.6 })).toBe("4/8(R/S)·51tok/s");
	});

	it("formats the speed report", () => {
		const report = formatSpeedReport(base);
		expect(report).toBe(
			[
				"会话统计",
				"轮次/步骤：4轮8步",
				"模型用时：1h1m1s",
				"工具调用用时：2m5s",
				"首 token 平均（TTFT）：1.50 秒",
				"输出速度（TPS）：50.00 tok/s",
				"累计输出 token：400",
				"工具调用次数：3",
			].join("\n"),
		);
	});

	it("formats missing metrics with dash", () => {
		expect(formatTtft(null)).toBe("—");
		expect(formatTps(null)).toBe("—");
		const report = formatSpeedReport({ ...base, avgTtftMs: null, tps: null });
		expect(report).toContain("首 token 平均（TTFT）：—");
		expect(report).toContain("输出速度（TPS）：—");
	});
});
