import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4279/Quillmorn/";
export default defineConfig({
  testDir: "./tests",
  workers: 2,
  use: {
    baseURL,
    browserName: "chromium",
    launchOptions: { executablePath: process.env.QUILLMORN_CHROME },
  },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4279 --strictPort --base /Quillmorn/",
    url: baseURL,
    reuseExistingServer: false,
  },
});
