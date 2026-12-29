import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";
import { FEATURE_GRAPHICS_DIR, validateFeatureGraphicPng } from "../feature-graphic.ts";
import { layout, screens } from "./layout.ts";

const root = path.resolve(import.meta.dirname, "../..");
const output = path.join(root, "screenshots");

const profiles = [
  { device: "iphone-6.9", format: "iphone", width: 440, height: 956, scale: 3 },
  { device: "android", format: "android", width: 432, height: 768, scale: 2.5 },
  { device: "ipad-13", format: "ipad", width: 688, height: 917, scale: 3 },
  { device: "feature", format: "feature", width: 1024, height: 500, scale: 1 },
] as const;

// Play tablets show the app edge to edge, with closer crops for tall screens.
async function tablet(png: Buffer, id: string) {
  const crop =
    id === "editor"
      ? { left: 320, top: 326, width: 1920, height: 1080 }
      : id === "home"
        ? { left: 256, top: 132, width: 2048, height: 1152 }
        : null;

  return crop ? sharp(png).extract(crop).resize(2560, 1440).png().toBuffer() : png;
}

const browser = await chromium.launch();

try {
  await rm(output, { force: true, recursive: true });

  for (const locale of ["en", "es"] as const) {
    const captures = path.join(root, ".captures/winter", locale);
    const tabletDir = path.join(output, locale, "android-tablet");
    await mkdir(tabletDir, { recursive: true });

    const frames = screens.map((screen, index) => ({
      screen,
      name: `0${index + 1}-${screen.id}.png`,
    }));

    for (const { screen, name } of frames) {
      const raw = await readFile(path.join(captures, "tablet", screen.id + ".png"));
      await writeFile(path.join(tabletDir, name), await tablet(raw, screen.id));
    }

    for (const { device, format, width, height, scale } of profiles) {
      const graphic = format === "feature";

      const directory = graphic
        ? path.join(FEATURE_GRAPHICS_DIR, locale)
        : path.join(output, locale, device);

      await mkdir(directory, { recursive: true });

      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: scale,
        reducedMotion: "reduce",
      });

      for (const { screen, name } of graphic ? frames.slice(0, 1) : frames) {
        const raw = await readFile(
          path.join(captures, format === "ipad" ? "ipad" : "phone", screen.id + ".png"),
        );

        await page.setContent(layout(screen, locale, format, raw));
        await page.evaluate(async () => {
          await document.fonts.ready;
          const title = document.querySelector("h1");

          if (!title?.parentElement) throw new Error("Missing headline");
          const box = title.parentElement;

          while (title.offsetHeight > box.offsetHeight || title.scrollWidth > title.offsetWidth) {
            const size = parseFloat(title.style.fontSize);

            if (size <= 20) throw new Error("Headline overflow: " + title.innerText);
            title.style.fontSize = size - 0.5 + "px";
          }
        });
        const image = await page.screenshot();

        if (graphic) validateFeatureGraphicPng(image);

        // Chromium takes integer viewport sizes, leaving the 3× iPad capture one pixel short.
        const png =
          format === "ipad"
            ? await sharp(image).resize(2064, 2752, { fit: "fill" }).png().toBuffer()
            : image;

        await writeFile(path.join(directory, graphic ? "featureGraphic.png" : name), png);
      }

      await page.close();
    }
  }
} finally {
  await browser.close();
}
