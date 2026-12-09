export const MAX_IMAGE_BYTES = 1024 * 1024;
export const MAX_HTML_BYTES = 1024 * 1024;

export type IconFile = {
  bytes: Uint8Array;
  contentType: string;
  extension: string;
};

export function identifyImage(bytes: Uint8Array): Omit<IconFile, "bytes"> | null {
  if (bytes.length >= 8 && bytes.slice(0, 8).every((value, index) => value === [137, 80, 78, 71, 13, 10, 26, 10][index])) {
    return { contentType: "image/png", extension: "png" };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: "image/jpeg", extension: "jpg" };
  }
  const signature = new TextDecoder().decode(bytes.slice(0, 16));
  if (signature.startsWith("GIF87a") || signature.startsWith("GIF89a")) {
    return { contentType: "image/gif", extension: "gif" };
  }
  if (signature.startsWith("RIFF") && signature.slice(8, 12) === "WEBP") {
    return { contentType: "image/webp", extension: "webp" };
  }
  if (bytes.length >= 12 && signature.slice(4, 8) === "ftyp" && (signature.slice(8, 12) === "avif" || signature.slice(8, 12) === "avis")) {
    return { contentType: "image/avif", extension: "avif" };
  }
  if (bytes.length >= 4 && bytes[0] === 0 && bytes[1] === 0 && (bytes[2] === 1 || bytes[2] === 2) && bytes[3] === 0) {
    return { contentType: "image/x-icon", extension: "ico" };
  }
  const prefix = new TextDecoder()
    .decode(bytes.slice(0, 4096))
    .replace(/^\uFEFF/, "")
    .trimStart()
    .toLowerCase();
  if (
    prefix.startsWith("<svg") ||
    ((prefix.startsWith("<?xml") || prefix.startsWith("<!--") || prefix.startsWith("<!doctype svg")) && prefix.includes("<svg"))
  ) {
    return { contentType: "image/svg+xml", extension: "svg" };
  }
  return null;
}

export function decodeDataImage(dataUrl: string): IconFile | null {
  const match = dataUrl.match(/^data:([^;,]*)(;[^,]*)?,([\s\S]*)$/i);
  if (!match) return null;
  const mediaType = (match[1] ?? "").trim().toLowerCase();
  const params = (match[2] ?? "").toLowerCase();
  const payload = match[3] ?? "";
  if (mediaType && !mediaType.startsWith("image/")) return null;

  let bytes: Uint8Array;
  try {
    if (params.split(";").includes("base64")) {
      const cleaned = payload.replace(/\s+/g, "");
      if (cleaned.length * 0.75 > MAX_IMAGE_BYTES + 16) return null;
      bytes = new Uint8Array(Buffer.from(cleaned, "base64"));
    } else {
      const decoded = decodeURIComponent(payload);
      bytes = new TextEncoder().encode(decoded);
    }
  } catch {
    return null;
  }

  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) return null;
  const image = identifyImage(bytes);
  if (!image) return null;
  return { bytes, ...image };
}

function readAttributes(tag: string) {
  const attributes = new Map<string, string>();
  const pattern = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(pattern)) {
    attributes.set(match[1].toLowerCase(), (match[2] ?? match[3] ?? match[4] ?? "").replaceAll("&amp;", "&"));
  }
  return attributes;
}

export function iconCandidates(html: string, pageUrl: string) {
  const candidates: Array<{ url: string; score: number }> = [];
  const baseTag = html.match(/<base\b[^>]*>/i)?.[0];
  const baseHref = baseTag ? readAttributes(baseTag).get("href") : undefined;
  let baseUrl = pageUrl;
  try {
    if (baseHref) baseUrl = new URL(baseHref, pageUrl).href;
  } catch {
    // Ignore an invalid base element.
  }

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = readAttributes(match[0]);
    const rel = (attributes.get("rel") ?? "").toLowerCase().split(/\s+/);
    const href = attributes.get("href")?.trim();
    const isIcon = rel.includes("icon") || rel.includes("shortcut") || rel.includes("apple-touch-icon") || rel.includes("mask-icon");
    if (!href || !isIcon) continue;
    try {
      const sizes = attributes.get("sizes") ?? "";
      const size = Math.max(0, ...Array.from(sizes.matchAll(/(\d+)x(\d+)/g), (item) => Number(item[1]) * Number(item[2])));
      const isMaskOnly = rel.includes("mask-icon") && !rel.includes("icon") && !rel.includes("apple-touch-icon");
      const baseScore = rel.includes("apple-touch-icon") ? 1_000_000 : isMaskOnly ? -1_000_000 : 100_000;
      const svgBonus = href.toLowerCase().includes(".svg") || (attributes.get("type") ?? "").toLowerCase().includes("svg") ? 50_000 : 0;
      const resolved = href.toLowerCase().startsWith("data:") ? href : new URL(href, baseUrl).href;
      candidates.push({ url: resolved, score: baseScore + size + svgBonus });
    } catch {
      // Ignore invalid icon URLs from remote markup.
    }
  }
  return candidates.sort((a, b) => b.score - a.score).map(({ url }) => url);
}
