import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import extension from "../src/index.ts";

describe("package metadata", () => {
	it("exports a default extension factory and declares the source entrypoint", () => {
		expect(typeof extension).toBe("function");
		const packageRoot = resolve(import.meta.dirname, "..");
		expect(existsSync(resolve(packageRoot, "src/index.ts"))).toBe(true);
	});
});
