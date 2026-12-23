import type { AssistantMessage } from "@earendil-works/pi-ai";
import type {
	ExtensionAPI,
	MessageEndEvent,
	MessageStartEvent,
	MessageUpdateEvent,
	ToolExecutionEndEvent,
	TurnStartEvent,
} from "@earendil-works/pi-coding-agent";

type Clock = () => number;

export interface StatsSnapshot {
	rounds: number;
	steps: number;
	modelDurationMs: number;
	toolDurationMs: number;
	completedResponses: number;
	ttftCount: number;
	ttftTotalMs: number;
	avgTtftMs: number | null;
	tpsCount: number;
	completedOutputTokens: number;
	generationDurationMs: number;
	tps: number | null;
	toolCalls: number;
}

interface PendingResponse {
	startedAt: number;
	firstTokenAt: number | null;
}

function isAssistantMessage(message: unknown): message is AssistantMessage {
	return typeof message === "object" && message !== null && (message as { role?: unknown }).role === "assistant";
}

function isNonEmptyAssistantUpdate(event: MessageUpdateEvent): boolean {
	const update = event.assistantMessageEvent as { type?: string; delta?: unknown; content?: unknown } | undefined;
	if (!update || typeof update !== "object") return false;
	if (typeof update.delta === "string" && update.delta.length > 0) return true;
	if (typeof update.content === "string" && update.content.length > 0) return true;
	// toolcall_end may carry a complete tool call without a delta.
	return update.type === "toolcall_end";
}

function safeDuration(start: number, end: number): number {
	const duration = end - start;
	return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

export class SessionStats {
	private readonly now: Clock;
	private rounds = 0;
	private currentRound = false;
	private steps = 0;
	private modelDurationMs = 0;
	private toolDurationMs = 0;
	private completedResponses = 0;
	private ttftCount = 0;
	private ttftTotalMs = 0;
	private tpsCount = 0;
	private completedOutputTokens = 0;
	private generationDurationMs = 0;
	private toolCalls = 0;
	private turnStartedAt: number | null = null;
	private currentResponse: PendingResponse | null = null;

	constructor(now: Clock = () => Date.now()) {
		this.now = now;
	}

	reset(): void {
		this.rounds = 0;
		this.currentRound = false;
		this.steps = 0;
		this.modelDurationMs = 0;
		this.toolDurationMs = 0;
		this.completedResponses = 0;
		this.ttftCount = 0;
		this.ttftTotalMs = 0;
		this.tpsCount = 0;
		this.completedOutputTokens = 0;
		this.generationDurationMs = 0;
		this.toolCalls = 0;
		this.turnStartedAt = null;
		this.currentResponse = null;
	}

	startRound(): void {
		if (this.currentRound) return;
		this.currentRound = true;
		this.rounds += 1;
	}

	endRound(): void {
		this.currentRound = false;
		this.turnStartedAt = null;
		this.currentResponse = null;
	}

	startTurn(event: TurnStartEvent): void {
		this.steps += 1;
		this.turnStartedAt = Number.isFinite(event.timestamp) ? event.timestamp : this.now();
		// A previous response that never emitted message_end is not complete and must not leak
		// into the next step's metrics.
		this.currentResponse = null;
	}

	startMessage(event: MessageStartEvent): void {
		if (!isAssistantMessage(event.message)) return;
		if (this.currentResponse) return;
		const now = this.now();
		this.currentResponse = {
			startedAt: this.turnStartedAt ?? now,
			firstTokenAt: null,
		};
	}

	updateMessage(event: MessageUpdateEvent): void {
		if (!isAssistantMessage(event.message)) return;
		if (!this.currentResponse) {
			this.startMessage({ type: "message_start", message: event.message });
		}
		if (!this.currentResponse || this.currentResponse.firstTokenAt !== null) return;
		if (!isNonEmptyAssistantUpdate(event)) return;
		this.currentResponse.firstTokenAt = this.now();
	}

	endMessage(event: MessageEndEvent): void {
		if (!isAssistantMessage(event.message)) return;
		const response = this.currentResponse;
		if (!response) return;
		this.currentResponse = null;

		const endedAt = this.now();
		const modelDuration = safeDuration(response.startedAt, endedAt);
		this.modelDurationMs += modelDuration;

		const stopReason = event.message.stopReason;
		const completed = stopReason !== "error" && stopReason !== "aborted";
		if (!completed) return;

		this.completedResponses += 1;

		if (response.firstTokenAt !== null) {
			const ttft = safeDuration(response.startedAt, response.firstTokenAt);
			this.ttftTotalMs += ttft;
			this.ttftCount += 1;

			const generationDuration = safeDuration(response.firstTokenAt, endedAt);
			const outputTokens = Number(event.message.usage?.output ?? 0);
			if (Number.isFinite(outputTokens) && outputTokens > 0 && generationDuration > 0) {
				this.tpsCount += 1;
				this.completedOutputTokens += outputTokens;
				this.generationDurationMs += generationDuration;
			}
		}
	}

	endTool(event: ToolExecutionEndEvent): void {
		if (event.parentToolCallId) return;
		if (typeof event.durationMs !== "number" || !Number.isFinite(event.durationMs) || event.durationMs < 0) return;
		this.toolCalls += 1;
		this.toolDurationMs += event.durationMs;
	}

	snapshot(): StatsSnapshot {
		const avgTtftMs = this.ttftCount > 0 ? this.ttftTotalMs / this.ttftCount : null;
		const tps =
			this.tpsCount > 0 && this.generationDurationMs > 0
				? this.completedOutputTokens / (this.generationDurationMs / 1000)
				: null;
		return {
			rounds: this.rounds,
			steps: this.steps,
			modelDurationMs: this.modelDurationMs,
			toolDurationMs: this.toolDurationMs,
			completedResponses: this.completedResponses,
			ttftCount: this.ttftCount,
			ttftTotalMs: this.ttftTotalMs,
			avgTtftMs,
			tpsCount: this.tpsCount,
			completedOutputTokens: this.completedOutputTokens,
			generationDurationMs: this.generationDurationMs,
			tps,
			toolCalls: this.toolCalls,
		};
	}
}

export function attachStatsListeners(pi: ExtensionAPI, stats: SessionStats, onChange: () => void): void {
	pi.on("before_agent_start", () => {
		stats.startRound();
		onChange();
	});
	pi.on("agent_settled", () => {
		stats.endRound();
		onChange();
	});
	pi.on("turn_start", (event: TurnStartEvent) => {
		stats.startTurn(event);
		onChange();
	});
	pi.on("message_start", (event: MessageStartEvent) => {
		stats.startMessage(event);
		onChange();
	});
	pi.on("message_update", (event: MessageUpdateEvent) => {
		stats.updateMessage(event);
		onChange();
	});
	pi.on("message_end", (event: MessageEndEvent) => {
		stats.endMessage(event);
		onChange();
	});
	pi.on("tool_execution_end", (event: ToolExecutionEndEvent) => {
		stats.endTool(event);
		onChange();
	});
}
