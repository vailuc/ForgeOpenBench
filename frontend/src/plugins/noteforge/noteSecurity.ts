import { defaultSchema } from "rehype-sanitize";
import { defaultUrlTransform, type UrlTransform } from "react-markdown";

const RASTER_IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/]+={0,2}$/i;

/**
 * Lens captures are raster image data URLs. Reject every other scheme or
 * payload shape before the string is allowed anywhere near an <img> sink.
 */
export function safeRasterImageDataUrl(src: string): string | null {
  const value = src.trim();
  return RASTER_IMAGE_DATA_URL_RE.test(value) ? value : null;
}

/**
 * GitHub-flavored HTML sanitization plus the bench's own benign protocols.
 * Data URLs are allowed only at the sanitizer layer because every rendered
 * image passes through NoteImage/safeRasterImageDataUrl below.
 */
export const noteHtmlSanitizeSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: [...(defaultSchema.protocols?.href ?? []), "wikilink", "tag"],
    src: [...(defaultSchema.protocols?.src ?? []), "data"],
  },
};

const INTERNAL_NOTE_URL_RE = /^(?:wikilink|tag):[^\s<>"]{1,500}$/;

/**
 * react-markdown's default URL transform correctly strips unknown protocols,
 * but the notebook has two internal pseudo-protocols and raster capture data
 * URLs. Admit exactly those, with the sink type checked, and defer everything
 * else to the default transformer.
 */
export const noteUrlTransform: UrlTransform = (url, key, node) => {
  if (key === "href" && INTERNAL_NOTE_URL_RE.test(url)) return url;
  if (key === "src" && node.tagName === "img" && url.startsWith("data:")) {
    return safeRasterImageDataUrl(url) ?? "";
  }
  return defaultUrlTransform(url);
};
