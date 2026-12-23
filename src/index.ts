import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StatsFooter } from "./footer.ts";
import { formatSpeedReport } from "./format.ts";
import { SessionStats, attachStatsListeners } from "./stats.ts";

export default function piStatusline(pi: ExtensionAPI) {
	const stats = new SessionStats();
	let footer: StatsFooter | undefined;

	const refresh = (): void => {
		footer?.requestRender();
	};

	attachStatsListeners(pi, stats, refresh);

	pi.on("model_select", () => refresh());
	pi.on("thinking_level_select", () => refresh());
	pi.on("session_info_changed", () => refresh());
	pi.on("turn_end", () => refresh());

	pi.registerCommand("speed", {
		description: "查看当前会话统计信息",
		handler: async (_args, ctx) => {
			const report = formatSpeedReport(stats.snapshot());
			if (ctx.hasUI) {
				ctx.ui.notify(report, "info");
			}
		},
	});

	pi.on("session_start", (_event, ctx) => {
		stats.reset();
		if (ctx.mode !== "tui") return;
		ctx.ui.setFooter((tui, theme, footerData) => {
			const component = new StatsFooter(ctx, theme, footerData, tui, () => stats.snapshot());
			footer = component;
			return {
				invalidate: () => component.invalidate(),
				render: (width: number) => component.render(width),
				dispose: () => {
					component.dispose();
					if (footer === component) footer = undefined;
				},
			};
		});
	});

	pi.on("session_shutdown", (_event, ctx) => {
		footer = undefined;
		if (ctx.mode === "tui") ctx.ui.setFooter(undefined);
	});
}
