import type { ExtensionContext, ReadonlyFooterDataProvider, Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StatsFooter } from "../src/footer.ts";
import type { StatsSnapshot } from "../src/stats.ts";

const snapshot: StatsSnapshot = {
	rounds: 4,
	steps: 8,
	modelDurationMs: 1000,
	toolDurationMs: 2000,
	completedResponses: 8,
	ttftCount: 8,
	ttftTotalMs: 8000,
	avgTtftMs: 1000,
	tpsCount: 8,
	completedOutputTokens: 400,
	generationDurationMs: 8000,
	tps: 50,
	toolCalls: 3,
};

function makeTheme(): Theme {
	return {
		fg: (_color: string, text: string) => text,
		bold: (text: string) => text,
	} as unknown as Theme;
}

function makeContext(overrides: Record<string, unknown> = {}): ExtensionContext {
	return {
		mode: "tui",
		hasUI: true,
		cwd: "/Users/test/project",
		model: { id: "test-model", provider: "test-provider", reasoning: true, contextWindow: 100_000 },
		thinkingLevel: "high",
		getContextUsage: () => ({ tokens: 50_000, contextWindow: 100_000, percent: 50 }),
		sessionManager: {
			getCwd: () => "/Users/test/project",
			getSessionName: () => "my-session",
			getEntries: () => [
				{
					type: "message",
					message: {
						role: "assistant",
						usage: {
							input: 1000,
							output: 500,
							cacheRead: 500,
							cacheWrite: 100,
							totalTokens: 2100,
							cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0.25 },
						},
					},
				},
			],
		},
		...overrides,
	} as unknown as ExtensionContext;
}

function makeFooterData(overrides: Partial<ReadonlyFooterDataProvider> = {}): ReadonlyFooterDataProvider {
	return {
		getGitBranch: () => "main",
		getExtensionStatuses: () => new Map([["z", "second"], ["a", "first"]]),
		getAvailableProviderCount: () => 2,
		onBranchChange: () => () => {},
		...overrides,
	} as ReadonlyFooterDataProvider;
}

function makeFooter(
	ctx = makeContext(),
	footerData = makeFooterData(),
	tui = { requestRender: () => {} },
) {
	return new StatsFooter(ctx, makeTheme(), footerData, tui, () => snapshot);
}

describe("StatsFooter", () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("renders pwd, branch, session, usage, context, stats and model lines", () => {
		vi.stubEnv("HOME", "/Users/test");
		const lines = makeFooter().render(120);
		expect(lines).toHaveLength(3);
		expect(lines[0]).toContain("~/project");
		expect(lines[0]).toContain("(main)");
		expect(lines[0]).toContain("my-session");
		expect(lines[1]).toContain("↑1.0k");
		expect(lines[1]).toContain("↓500");
		expect(lines[1]).toContain("R500");
		expect(lines[1]).toContain("W100");
		expect(lines[1]).toContain("CH31.3%");
		expect(lines[1]).toContain("$0.250");
		expect(lines[1]).toContain("50.0%/100k");
		expect(lines[1]).toContain("4/8(R/S)·50tok/s");
		expect(lines[1]).toContain("(test-provider) test-model • high");
		expect(lines[2]).toBe("first second");
	});

	it("uses warning and error colors for context thresholds", () => {
		const warningTheme = {
			fg: (color: string, text: string) => `[${color}]${text}`,
			bold: (text: string) => text,
		} as unknown as Theme;
		const warningCtx = makeContext({
			getContextUsage: () => ({ tokens: 80_000, contextWindow: 100_000, percent: 80 }),
		});
		const warningLines = new StatsFooter(warningCtx, warningTheme, makeFooterData(), { requestRender: () => {} }, () => snapshot).render(120);
		expect(warningLines[1]).toContain("[warning]80.0%/100k");

		const errorCtx = makeContext({
			getContextUsage: () => ({ tokens: 95_000, contextWindow: 100_000, percent: 95 }),
		});
		const errorLines = new StatsFooter(errorCtx, warningTheme, makeFooterData(), { requestRender: () => {} }, () => snapshot).render(120);
		expect(errorLines[1]).toContain("[error]95.0%/100k");
	});

	it("renders placeholders when metrics and optional footer data are absent", () => {
		const ctx = makeContext({
			model: undefined,
			thinkingLevel: undefined,
			getContextUsage: () => undefined,
			sessionManager: {
				getCwd: () => "/tmp",
				getSessionName: () => undefined,
				getEntries: () => [],
			},
		});
		const footerData = makeFooterData({
			getGitBranch: () => null,
			getExtensionStatuses: () => new Map(),
			getAvailableProviderCount: () => 1,
		});
		const lines = makeFooter(ctx, footerData).render(120);
		expect(lines).toHaveLength(2);
		expect(lines[0]).toBe("/tmp");
		expect(lines[1]).toContain("?/0");
		expect(lines[1]).toContain("4/8(R/S)·50tok/s");
		expect(lines[1]).toContain("no-model");

		const noTpsLines = new StatsFooter(ctx, makeTheme(), footerData, { requestRender: () => {} }, () => ({ ...snapshot, tps: null })).render(120);
		expect(noTpsLines[1]).toContain("4/8(R/S)·—tok/s");
	});

	it("truncates every line to the requested width", () => {
		const lines = makeFooter().render(20);
		for (const line of lines) {
			expect(visibleWidth(line)).toBeLessThanOrEqual(20);
		}
	});

	it("subscribes to branch changes and disposes the subscription", () => {
		let rendered = 0;
		let branchCallback: (() => void) | undefined;
		const footerData = makeFooterData({
			onBranchChange: (callback) => {
				branchCallback = callback;
				return () => {
					branchCallback = undefined;
				};
			},
		});
		const footer = makeFooter(makeContext(), footerData, { requestRender: () => rendered++ });
		branchCallback?.();
		expect(rendered).toBe(1);
		footer.dispose();
		expect(branchCallback).toBeUndefined();
	});
});
