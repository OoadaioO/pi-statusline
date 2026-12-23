import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import piStatusline from "../src/index.ts";

type Handler = (event: unknown, ctx: ExtensionContext) => unknown;

function createHarness(mode: "tui" | "print" = "tui") {
	const handlers = new Map<string, Handler[]>();
	const commands = new Map<string, { handler: (args: string, ctx: ExtensionContext) => Promise<void> }>();
	const footerFactories: unknown[] = [];
	const notifications: string[] = [];
	let footerFactory: ((tui: unknown, theme: unknown, footerData: unknown) => { render(width: number): string[] }) | undefined;

	const pi = {
		on(event: string, handler: Handler) {
			const list = handlers.get(event) ?? [];
			list.push(handler);
			handlers.set(event, list);
			return () => {};
		},
		registerCommand(name: string, command: { handler: (args: string, ctx: ExtensionContext) => Promise<void> }) {
			commands.set(name, command);
		},
	} as unknown as ExtensionAPI;

	const ctx = {
		mode,
		hasUI: mode === "tui",
		cwd: "/tmp/project",
		model: { id: "m", provider: "p", reasoning: false, contextWindow: 1000 },
		thinkingLevel: "off",
		getContextUsage: () => ({ tokens: 100, contextWindow: 1000, percent: 10 }),
		sessionManager: {
			getCwd: () => "/tmp/project",
			getSessionName: () => undefined,
			getEntries: () => [],
		},
		ui: {
			setFooter(factory: typeof footerFactory) {
				footerFactories.push(factory);
				footerFactory = factory;
			},
			notify(message: string) {
				notifications.push(message);
			},
		},
	} as unknown as ExtensionContext;

	piStatusline(pi);

	const emit = async (event: string, payload: Record<string, unknown> = {}) => {
		for (const handler of handlers.get(event) ?? []) {
			await handler({ type: event, ...payload }, ctx);
		}
	};

	return { handlers, commands, emit, ctx, notifications, footerFactories, getFooterFactory: () => footerFactory };
}

describe("pi-statusline extension", () => {
	it("registers the /speed command and emits a report through UI notification", async () => {
		const harness = createHarness();
		await harness.emit("session_start");
		const command = harness.commands.get("speed");
		expect(command).toBeDefined();

		await command?.handler("", harness.ctx);
		expect(harness.notifications).toHaveLength(1);
		expect(harness.notifications[0]).toContain("会话统计");
		expect(harness.notifications[0]).toContain("轮次/步骤：0轮0步");
		expect(harness.notifications[0]).toContain("输出速度（TPS）：—");
	});

	it("installs a footer in tui mode and clears it on shutdown", async () => {
		const harness = createHarness("tui");
		await harness.emit("session_start");
		expect(harness.footerFactories).toHaveLength(1);
		const factory = harness.getFooterFactory();
		expect(factory).toBeDefined();
		const component = factory?.({
			requestRender() {},
		}, {
			fg: (_color: string, text: string) => text,
			bold: (text: string) => text,
		}, {
			getGitBranch: () => null,
			getExtensionStatuses: () => new Map(),
			getAvailableProviderCount: () => 1,
			onBranchChange: () => () => {},
		});
		await harness.emit("before_agent_start");
		await harness.emit("turn_start", { turnIndex: 0, timestamp: 100 });
		expect(component?.render(80)[1]).toContain("1/1(R/S)");
		await harness.emit("session_shutdown");
		expect(harness.footerFactories).toHaveLength(2);
		expect(harness.footerFactories[1]).toBeUndefined();
	});

	it("does not install a footer in non-tui mode and keeps /speed silent without UI", async () => {
		const harness = createHarness("print");
		await harness.emit("session_start");
		expect(harness.footerFactories).toHaveLength(0);
		await harness.commands.get("speed")?.handler("", harness.ctx);
		expect(harness.notifications).toHaveLength(0);
	});
});
