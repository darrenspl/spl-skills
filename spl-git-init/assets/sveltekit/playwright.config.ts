import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "tests/e2e",
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 2 : 0,
	reporter: process.env.CI ? "github" : "list",
	webServer: {
		command: "bun run build && bun run preview",
		port: 4173,
		reuseExistingServer: !process.env.CI,
	},
	use: {
		baseURL: "http://localhost:4173",
		trace: "on-first-retry",
	},
});
