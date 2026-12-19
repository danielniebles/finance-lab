// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  buildImageContent,
  DEFAULT_IMAGE_INSTRUCTION,
  imagePlaceholder,
  MAX_IMAGE_BASE64_LENGTH,
  parseImageInput,
} from "./image-input";

const JPEG = "/9j/4AAQSkZJRgABAQAAAQ==";

describe("parseImageInput", () => {
  it.each([
    ["image/jpeg", JPEG],
    ["image/png", "iVBORw0KGgoAAAANSUhEUg=="],
    ["image/gif", "R0lGODlhAQABAAAAACw="],
    ["image/webp", Buffer.from("RIFF\x10\x00\x00\x00WEBPVP8 ", "latin1").toString("base64")],
  ])("reads %s from the bytes", (mediaType, base64) => {
    expect(parseImageInput(base64).image).toEqual({ base64, mediaType });
  });

  it("drops a data URL prefix, even one naming another type, and line breaks", () => {
    const wrapped = `data:image/png;base64,${JPEG.slice(0, 10)}\r\n${JPEG.slice(10)}`;
    expect(parseImageInput(wrapped).image).toEqual({ base64: JPEG, mediaType: "image/jpeg" });
  });

  it("rejects what isn't a supported image, such as HEIC", () => {
    const heic = Buffer.from("\x00\x00\x00\x18ftypheic", "latin1").toString("base64");
    expect(parseImageInput(heic).error).toMatch(/JPEG/);
    expect(parseImageInput({ url: "x" }).error).toMatch(/base64/);
  });

  it("rejects an image over the size limit", () => {
    expect(parseImageInput(JPEG.padEnd(MAX_IMAGE_BASE64_LENGTH + 1, "A")).error).toMatch(/too large/);
  });
});

describe("buildImageContent / imagePlaceholder", () => {
  it("asks for a draft when the image has no text", () => {
    const image = { base64: JPEG, mediaType: "image/jpeg" as const };
    expect(buildImageContent(image, "")[1]).toEqual({ type: "text", text: DEFAULT_IMAGE_INSTRUCTION });
    expect(buildImageContent(image, "is this high?")[1]).toEqual({ type: "text", text: "is this high?" });
  });

  it("keeps the text next to the placeholder", () => {
    expect(imagePlaceholder()).toBe("📸 [image]");
    expect(imagePlaceholder("is this high?")).toBe("📸 [image] is this high?");
  });
});
