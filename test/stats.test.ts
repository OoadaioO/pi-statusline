import type { AssistantMessage } from "@earendil-works/pi-ai";
import type {
	MessageEndEvent,
	MessageStartEvent,
	MessageUpdateEvent,
	ToolExecutionEndEvent,
	TurnStartEvent,
} from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { SessionStats } from "../src/stats.ts";

function assistantMessage(overrides: Partial<AssistantMessage> = {}): AssistantMessage {
	return {
		role: "assistant",
		content: [],
		api: "openai-completions",
		provider: "test",
		model: "test-model",
		usage: {
			input: 10,
			output: 100,
			cacheRead: 0,
			cacheWrite: 0,
			totalTokens: 110,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
		},
		stopReason: "stop",
		timestamp: 0,
		...overrides,
	};
}

function makeClock(start = 0) {
	let value = start;
	return {
		now: () => value,
		set: (next: number) => {
			value = next;
		},
		advance: (delta: number) => {
			value += delta;
		},
	};
}

function startAssistant(stats: SessionStats, message = assistantMessage()): void {
	stats.startMessage({ type: "message_start", message } as MessageStartEvent);
}

function updateAssistant(stats: SessionStats, delta: string, message = assistantMessage()): void {
	stats.updateMessage({
		type: "message_update",
		message,
		assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta, partial: message },
	} as MessageUpdateEvent);
}

function endAssistant(stats: SessionStats, message = assistantMessage()): void {
	stats.endMessage({ type: "message_end", message } as MessageEndEvent);
}

function startTurn(stats: SessionStats, timestamp: number): void {
	stats.startTurn({ type: "turn_start", turnIndex: 0, timestamp } as TurnStartEvent);
}

describe("SessionStats", () => {
	it("counts rounds by agent lifecycle and steps by turn_start", () => {
		const stats = new SessionStats();
		stats.startRound();
		stats.startRound();
		startTurn(stats, 1000);
		startTurn(stats, 2000);
		stats.endRound();
		stats.startRound();
		expect(stats.snapshot().rounds).toBe(2);
		expect(stats.snapshot().steps).toBe(2);
	});

	it("accumulates model duration, TTFT and weighted TPS for completed responses", () => {
		const clock = makeClock(0);
		const stats = new SessionStats(clock.now);
		stats.startRound();
		startTurn(stats, 1000);

		clock.set(1000);
		startAssistant(stats);
		clock.set(1200);
		updateAssistant(stats, ""); // empty delta must not count as first token
		clock.set(1500);
		updateAssistant(stats, "hello");
		clock.set(2500);
		endAssistant(stats, assistantMessage({ usage: { ...assistantMessage().usage, output: 100 } }));

		// Second response: model duration includes the gap from turn_start; TTFT is from response
		// start, generation is first-token to end, output 50 -> weighted TPS 150 / 2s = 75.
		startTurn(stats, 3000);
		clock.set(3500);
		startAssistant(stats);
		clock.set(3500);
		updateAssistant(stats, "world");
		clock.set(4500);
		endAssistant(stats, assistantMessage({ usage: { ...assistantMessage().usage, output: 50 } }));

		const snapshot = stats.snapshot();
		expect(snapshot.steps).toBe(2);
		expect(snapshot.modelDurationMs).toBe(3000); // (2500-1000) + (4500-3000)
		expect(snapshot.completedResponses).toBe(2);
		expect(snapshot.ttftTotalMs).toBe(1000);
		expect(snapshot.avgTtftMs).toBe(500);
		expect(snapshot.completedOutputTokens).toBe(150);
		expect(snapshot.generationDurationMs).toBe(2000);
		expect(snapshot.tps).toBeCloseTo(75, 5);
	});

	it("does not count error or aborted responses toward TTFT and TPS", () => {
		const clock = makeClock(0);
		const stats = new SessionStats(clock.now);
		startTurn(stats, 0);
		clock.set(0);
		startAssistant(stats);
		clock.set(100);
		updateAssistant(stats, "partial");
		clock.set(500);
		endAssistant(stats, assistantMessage({ stopReason: "aborted" }));

		expect(stats.snapshot().modelDurationMs).toBe(500);
		expect(stats.snapshot().completedResponses).toBe(0);
		expect(stats.snapshot().avgTtftMs).toBeNull();
		expect(stats.snapshot().tps).toBeNull();
	});

	it("skips TPS when output usage or generation duration is unavailable", () => {
		const clock = makeClock(0);
		const stats = new SessionStats(clock.now);
		startTurn(stats, 0);
		clock.set(0);
		startAssistant(stats);
		clock.set(100);
		updateAssistant(stats, "text");
		clock.set(100);
		endAssistant(stats, assistantMessage({ usage: { ...assistantMessage().usage, output: 10 } }));
		expect(stats.snapshot().tps).toBeNull();

		startTurn(stats, 200);
		clock.set(200);
		startAssistant(stats);
		clock.set(300);
		updateAssistant(stats, "text");
		clock.set(1000);
		endAssistant(stats, assistantMessage({ usage: { ...assistantMessage().usage, output: 0 } }));
		expect(stats.snapshot().tps).toBeNull();
	});

	it("sums top-level tool durations, ignores nested tools and invalid durations", () => {
		const stats = new SessionStats();
		const endTool = (event: Partial<ToolExecutionEndEvent>) =>
			stats.endTool({ type: "tool_execution_end", toolCallId: "id", toolName: "tool", result: undefined, isError: false, ...event } as ToolExecutionEndEvent);

		endTool({ durationMs: 1000 });
		endTool({ durationMs: 500 });
		endTool({ durationMs: 700, parentToolCallId: "parent" });
		endTool({ durationMs: undefined });
		endTool({ durationMs: -1 });
		endTool({ durationMs: Number.NaN });

		const snapshot = stats.snapshot();
		expect(snapshot.toolCalls).toBe(2);
		expect(snapshot.toolDurationMs).toBe(1500);
	});

	it("resets all statistics", () => {
		const clock = makeClock(0);
		const stats = new SessionStats(clock.now);
		stats.startRound();
		startTurn(stats, 0);
		clock.set(100);
		startAssistant(stats);
		clock.set(200);
		updateAssistant(stats, "x");
		clock.set(1200);
		endAssistant(stats);
		stats.reset();
		expect(stats.snapshot()).toMatchObject({
			rounds: 0,
			steps: 0,
			modelDurationMs: 0,
			toolDurationMs: 0,
			completedOutputTokens: 0,
			tps: null,
			avgTtftMs: null,
			toolCalls: 0,
		});
	});
});
