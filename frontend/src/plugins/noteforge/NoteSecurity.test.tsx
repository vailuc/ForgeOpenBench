import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { NoteCellRenderer } from "./NoteCellRenderer";
import { safeRasterImageDataUrl } from "./noteSecurity";
import type { LensCaptureCell, TextCell } from "./noteCells";

async function renderInto(container: HTMLElement, node: React.ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(node));
  return root;
}

it("accepts only raster image data URLs for captured image sinks", () => {
  expect(safeRasterImageDataUrl("data:image/png;base64,iVBORw0KGgo=")).toBe("data:image/png;base64,iVBORw0KGgo=");
  expect(safeRasterImageDataUrl("data:image/jpeg;base64,/9j/4AAQ")).toBe("data:image/jpeg;base64,/9j/4AAQ");
  expect(safeRasterImageDataUrl("data:image/webp;base64,UklGRg==")).toBe("data:image/webp;base64,UklGRg==");
  expect(safeRasterImageDataUrl("data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+")).toBeNull();
  expect(safeRasterImageDataUrl("data:text/html;base64,PHNjcmlwdD5hPC9zY3JpcHQ+")).toBeNull();
  expect(safeRasterImageDataUrl("javascript:alert(1)")).toBeNull();
  expect(safeRasterImageDataUrl("data:image/png;base64,not-valid!")).toBeNull();
});

it("does not put an unsafe capture URL into an image element", async () => {
  const cell: LensCaptureCell = {
    type: "lens-capture",
    id: "capture-1",
    imageDataUrl: "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
    alt: "hostile capture",
    meta: "",
    layers: [],
  };
  const container = document.createElement("div");
  const root = await renderInto(container, <NoteCellRenderer cells={[cell]} />);
  try {
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("unsupported capture image");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("sanitizes raw markdown HTML while preserving details/summary", async () => {
  const cell: TextCell = {
    type: "text",
    id: "text-1",
    markdown: [
      "before",
      "",
      "<details><summary>Annotation details</summary><p>inside</p></details>",
      "",
      "<script>window.__xss = true</script>",
      "<img src=\"x\" onerror=\"window.__xss = true\">",
    ].join("\n"),
  };
  const container = document.createElement("div");
  const root = await renderInto(container, <NoteCellRenderer cells={[cell]} />);
  try {
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")?.getAttribute("onerror")).toBeNull();
    expect(container.textContent).toContain("Annotation details");
    const button = container.querySelector("button")!;
    await act(async () => button.click());
    expect(container.textContent).toContain("inside");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("preserves safe raster markdown images but rejects svg data images", async () => {
  const cell: TextCell = {
    type: "text",
    id: "text-images",
    markdown: [
      "![ok](data:image/png;base64,iVBORw0KGgo=)",
      "",
      "![bad](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+)",
    ].join("\n"),
  };
  const container = document.createElement("div");
  const root = await renderInto(container, <NoteCellRenderer cells={[cell]} />);
  try {
    const imgs = Array.from(container.querySelectorAll("img"));
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("preserves wikilink and tag protocols through sanitization", async () => {
  const cell: TextCell = { type: "text", id: "text-links", markdown: "[[Some Note]] and #bench" };
  const container = document.createElement("div");
  const root = await renderInto(container, <NoteCellRenderer cells={[cell]} onWikiLink={() => {}} onTagClick={() => {}} />);
  try {
    expect(container.querySelector('a[title="Open note: Some Note"]')).not.toBeNull();
    expect(container.querySelector('a[title="Filter by #bench"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
