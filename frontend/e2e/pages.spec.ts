import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import * as m from "mupdf";

const make = (...texts: string[]) => {
  const doc = new m.PDFDocument(), font = doc.addSimpleFont(new m.Font("Helvetica"), "Latin");
  for (const t of texts) doc.insertPage(-1, doc.addPage([0, 0, 400, 600], 0, doc.addObject({ Font: { F1: font } }), `BT /F1 24 Tf 40 500 Td (${t}) Tj ET`));
  return { name: "doc.pdf", mimeType: "application/pdf", buffer: Buffer.from(doc.saveToBuffer("").asUint8Array()) };
};
const texts = (data: Uint8Array) => {
  const d = m.Document.openDocument(data, "application/pdf");
  return Array.from({ length: d.countPages() }, (_, i) => d.loadPage(i).toStructuredText("").asText().trim());
};
const choose = (page: Page, ...files: ReturnType<typeof make>[]) => page.locator('main input[type="file"]').first().setInputFiles(files);
async function finish(page: Page, button: string) {
  await page.getByRole("button", { name: button, exact: true }).click();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible({ timeout: 15_000 });
  const wait = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download" }).click();
  const d = await wait;
  return { name: d.suggestedFilename(), data: new Uint8Array(readFileSync(await d.path())) };
}

// Every test also proves the promise on the page: nothing is uploaded or sent elsewhere, and nothing breaks quietly.
let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("request", (r) => {
    if (r.method() !== "GET" || !/^(http:\/\/localhost:4173\/|blob:|data:)/.test(r.url())) problems.push(`${r.method()} ${r.url()}`);
  });
  page.on("console", (c) => c.type() === "error" && problems.push(c.text()));
  page.on("pageerror", (e) => problems.push(e.message));
});
test.afterEach(() => expect(problems).toEqual([]));

test("split: see the whole PDF, cut with the scissors, and adjust the ranges", async ({ page }) => {
  await page.goto("split");
  await choose(page, make("one", "two", "three", "four", "five"));
  const preview = page.getByRole("region", { name: "Split preview" });
  await expect(preview.locator("img")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Split PDF", exact: true })).toBeDisabled();
  await preview.getByRole("button", { name: "Cut between page 2 and page 3" }).click();
  await expect(page.getByLabel("Page ranges")).toHaveValue("1-2, 3-5");
  await expect(preview).toContainText("You'll get 2 files.");
  await page.getByLabel("Page ranges").fill("1-2, 5");
  await expect(preview).toContainText("2 faded pages won't be in any file.");
  await page.getByLabel("Page ranges").fill("1-9");
  await expect(preview).toContainText("outside this PDF. It has 5 pages.");
  await page.getByLabel("How to split").selectOption("every");
  await expect(preview).toContainText("You'll get 3 files.");
  const out = await finish(page, "Split PDF");
  expect(out.name).toBe("doc-split.zip");
  expect(Object.values(unzipSync(out.data)).map((f) => texts(f).join())).toEqual(["one,two", "three,four", "five"]);
});

test("live preview follows the options, and a finished PDF goes on to another tool", async ({ page }) => {
  await page.goto("page-numbers");
  await choose(page, make("a", "b"));
  const preview = page.getByRole("region", { name: "Live preview" }), img = preview.locator("img").first();
  await expect(preview).toContainText("2 pages", { timeout: 12_000 });
  const before = await img.getAttribute("src");
  await page.getByLabel("Format").selectOption("page_n_of_total");
  await expect(img).not.toHaveAttribute("src", before!);
  const out = await finish(page, "Page numbers");
  expect(texts(out.data)[1]).toContain("Page 2 of 2");
  await page.getByRole("button", { name: "Protect PDF" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Protect PDF");
  await expect(page.getByText("doc-page-numbers.pdf")).toBeVisible();
});

test("redact: matches show first, missing words block it, and the words are gone", async ({ page }) => {
  await page.goto("redact");
  await choose(page, make("Top Secret plan", "secret again"));
  await page.getByLabel("Words to remove everywhere").fill("secret, absent");
  await expect(page.getByText("2 found")).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText("not found")).toBeVisible();
  await expect(page.locator("[data-hit]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Redact PDF", exact: true })).toBeDisabled();
  await page.getByLabel("Words to remove everywhere").fill("secret");
  const out = await finish(page, "Redact PDF");
  expect(texts(out.data).join(" ")).not.toMatch(/secret/i);
  expect(texts(out.data)[0]).toMatch(/Top[\s\S]*plan/);
});

test("redact: a dragged box removes what is under it, and can be moved", async ({ page }) => {
  await page.goto("redact");
  await choose(page, make("Hide me"));
  const r = (await page.getByRole("img", { name: "Page 1" }).boundingBox())!;
  const drag = async (x0: number, y0: number, x1: number, y1: number) => {
    await page.mouse.move(r.x + r.width * x0, r.y + r.height * y0);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width * x1, r.y + r.height * y1, { steps: 6 });
    await page.mouse.up();
  };
  await drag(0.05, 0.02, 0.6, 0.1);     // misses the text
  await drag(0.3, 0.06, 0.3, 0.16);     // so drag the box down onto it
  await expect(page.locator("[data-mark]")).toHaveCount(1);
  expect(texts((await finish(page, "Redact PDF")).data)).toEqual([""]);
});

test("editor: text, highlight and drawing", async ({ page }) => {
  await page.goto("editor");
  await choose(page, make("Read this"));
  await page.getByRole("button", { name: "Add to page" }).click();
  await page.getByLabel("Text 1, page 1", { exact: true }).fill("Xin chào, đã duyệt");
  for (const tool of ["Highlight", "Draw"]) {
    await page.getByRole("radio", { name: tool }).click();
    await page.getByRole("img", { name: "Page 1" }).scrollIntoViewIfNeeded();
    const r = (await page.getByRole("img", { name: "Page 1" }).boundingBox())!;
    await page.mouse.move(r.x + r.width * 0.08, r.y + r.height * 0.12);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width * 0.5, r.y + r.height * 0.18, { steps: 6 });
    await page.mouse.up();
  }
  await expect(page.locator("[data-mark]")).toHaveCount(3);
  const out = await finish(page, "Save PDF");
  expect(texts(out.data)[0]).toContain("Xin chào, đã duyệt");
});

test("typing page numbers selects pages, and odd pages can be extracted", async ({ page }) => {
  await page.goto("remove");
  await choose(page, make("1", "2", "3", "4"));
  await page.getByLabel("Page numbers").fill("2-3");
  await expect(page.getByText("2 of 4 selected")).toBeVisible();
  expect(texts((await finish(page, "Remove pages")).data)).toEqual(["1", "4"]);
  await page.goto("extract");
  await choose(page, make("1", "2", "3"));
  await page.getByRole("button", { name: "Odd", exact: true }).click();
  expect(texts((await finish(page, "Extract pages")).data)).toEqual(["1", "3"]);
});

test("typed Markdown becomes a PDF, and WebP export works", async ({ page }) => {
  await page.goto("markdown-to-pdf");
  await page.getByLabel("Or type or paste text").fill("# Xin chào\n\nHello");
  await page.getByRole("button", { name: "Use this text" }).click();
  await expect(page.getByRole("region", { name: "Live preview" })).toContainText("1 page", { timeout: 12_000 });
  expect(texts((await finish(page, "Markdown to PDF")).data)[0]).toContain("Xin chào");
  await page.goto("pdf-to-webp");
  await choose(page, make("x"));
  const out = await finish(page, "PDF to WebP");
  expect(out.name).toBe("doc-pdf-to-webp.webp");
  expect(Buffer.from(out.data.subarray(8, 12)).toString()).toBe("WEBP");
});

test("viewer search, inspect, metadata and presentation", async ({ page }) => {
  await page.goto("viewer");
  await choose(page, make("apple", "pear", "apple pie"));
  await page.getByLabel("Search in this PDF").fill("APPLE");
  await expect(page.getByText("1 of 2")).toBeVisible({ timeout: 12_000 });
  await page.goto("inspect");
  await choose(page, make("two words", "three more words"));
  await expect(page.getByText("Reading time")).toBeVisible({ timeout: 12_000 });
  await expect(page.locator("dl").first()).toContainText("Pages2");
  await expect(page.locator("dl").first()).toContainText("Words5");
  await page.goto("metadata");
  await choose(page, make("x"));
  await page.getByLabel("Author").fill("Ada");
  const d = m.Document.openDocument((await finish(page, "Edit metadata")).data, "application/pdf");
  expect(d.getMetaData("info:Author")).toBe("Ada");
  await page.goto("present");
  await choose(page, make("s1", "s2"));
  await page.getByRole("button", { name: /Start from page 1/ }).click();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("region", { name: "Presentation" }).getByRole("img", { name: "Page 2" })).toBeVisible();
});

test("every browser tool with a preview renders one, and server-only tools say so", async ({ page }) => {
  test.setTimeout(90_000);
  for (const id of ["merge", "reverse", "interleave", "header-footer", "add-date", "bates", "watermark", "crop", "auto-crop", "resize", "margins", "n-up", "booklet"]) {
    await page.goto(id);
    const two = id === "merge" || id === "interleave";
    await page.locator('main input[type="file"]').first().setInputFiles(two ? [make("a"), { ...make("b"), name: "b.pdf" }] : [make("Hello there", "b")]);
    await expect(page.getByRole("region", { name: "Live preview" }).locator("img").first(), id).toBeVisible({ timeout: 12_000 });
    await expect(page.locator("#waiting"), id).toHaveCount(0);
  }
  await page.goto("word-to-pdf");
  await expect(page.getByText("This tool needs the self-hosted version.")).toBeVisible();
});
