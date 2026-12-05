import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("response", (r) => r.status() >= 400 && console.log("HTTP", r.status(), r.url()));
page.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 400)));
await page.goto(process.argv[2]);
await page.waitForTimeout(Number(process.env.WAIT ?? 4000));
console.log(await page.evaluate(process.argv[3] ?? "document.title"));
await browser.close();
