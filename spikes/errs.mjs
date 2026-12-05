import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && console.log(m.type(), m.text().slice(0, 400)));
page.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 400)));
await page.goto(process.argv[2]);
await page.waitForTimeout(Number(process.argv[3] ?? 5000));
console.log("URL", page.url());
await browser.close();
