import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { Readable, type Transform } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { requireSiteAdmin } from "../../../lib/admin-auth";
import { publicAddress } from "../../../lib/public-network";
import { decodeDataImage, iconCandidates, identifyImage, MAX_HTML_BYTES, MAX_IMAGE_BYTES, type IconFile } from "./helpers";

export const runtime = "nodejs";

const BUCKET = "navigator-icons";
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 6_000;
const DIRECT_DISCOVERY_BUDGET_MS = 14_000;
const MAX_HTML_CANDIDATES = 6;
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IMAGE_ACCEPT = "image/webp,image/png,image/svg+xml,image/x-icon,image/*;q=0.8,*/*;q=0.2";
const HTML_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

type RequestBody = {
  siteId?: unknown;
  sourceUrl?: unknown;
};

function getSupabaseConfiguration() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Supabase is not configured.");
  return { url, key };
}

async function assertPublicUrl(value: string) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Only public HTTP and HTTPS URLs are allowed.");
  }
  if ((url.protocol === "http:" && url.port && url.port !== "80") || (url.protocol === "https:" && url.port && url.port !== "443")) {
    throw new Error("Only standard HTTP and HTTPS ports are allowed.");
  }

  const address = await publicAddress(url.hostname);
  return { url, address };
}

function createDecompressor(encoding: string | null): Transform | null {
  const normalized = (encoding ?? "").split(",")[0]?.trim().toLowerCase();
  if (normalized === "gzip" || normalized === "x-gzip") return createGunzip();
  if (normalized === "deflate") return createInflate();
  if (normalized === "br") return createBrotliDecompress();
  return null;
}

function pinnedRequest(url: URL, address: string, accept: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    let settled = false;
    const finishError = (error: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    };

    const request = transport.get(url, {
      headers: {
        Accept: accept,
        "Accept-Encoding": "gzip, deflate, br",
        "Accept-Language": "en-US,en;q=0.9",
        "User-Agent": BROWSER_USER_AGENT,
      },
      timeout: timeoutMs,
      lookup: (_hostname, options, callback) => {
        const family = address.includes(":") ? 6 : 4;
        if (typeof options !== "number" && options.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      },
    }, (incoming) => {
      try {
        const status = incoming.statusCode || 500;
        const headers = new Headers();
        for (let index = 0; index < incoming.rawHeaders.length; index += 2) {
          headers.append(incoming.rawHeaders[index], incoming.rawHeaders[index + 1]);
        }

        const clear = () => clearTimeout(timer);
        incoming.once("end", clear);
        incoming.once("close", clear);
        incoming.once("error", clear);

        if (status === 204 || status === 205 || status === 304) {
          incoming.resume();
          settled = true;
          clearTimeout(timer);
          resolve(new Response(null, { status, headers }));
          return;
        }

        const decompressor = createDecompressor(headers.get("content-encoding"));
        let stream: Readable = incoming;
        if (decompressor) {
          headers.delete("content-length");
          headers.delete("content-encoding");
          incoming.on("error", (err) => decompressor.destroy(err));
          stream = incoming.pipe(decompressor);
        }

        settled = true;
        resolve(new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers }));
      } catch (error) {
        incoming.resume();
        finishError(error);
      }
    });

    const timer = setTimeout(() => {
      request.destroy(new Error("Remote request timed out."));
    }, timeoutMs);

    request.on("timeout", () => request.destroy(new Error("Remote request timed out.")));
    request.on("error", finishError);
  });
}

async function fetchPublicUrl(value: string, accept: string, timeoutMs = FETCH_TIMEOUT_MS) {
  let current = value;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    const { url, address } = await assertPublicUrl(current);
    const response = await pinnedRequest(url, address, accept, timeoutMs);

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Redirect response has no location.");
      current = new URL(location, url).href;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Remote server returned ${response.status}.`);
    }
    return { response, finalUrl: url.href };
  }
  throw new Error("Too many redirects.");
}

async function readLimited(
  response: Response,
  maximum: number,
  options?: { truncate?: boolean; stopAtHeadEnd?: boolean },
) {
  const truncate = options?.truncate ?? false;
  const stopAtHeadEnd = options?.stopAtHeadEnd ?? false;
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (!truncate && declaredLength > maximum) {
    await response.body?.cancel();
    throw new Error("Remote file is too large.");
  }
  if (!response.body) throw new Error("Remote response has no body.");

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  const decoder = stopAtHeadEnd ? new TextDecoder() : null;
  let tail = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    if (length + value.byteLength > maximum) {
      if (truncate) {
        const remaining = maximum - length;
        if (remaining > 0) {
          chunks.push(value.subarray(0, remaining));
          length += remaining;
        }
        await reader.cancel();
        break;
      }
      await reader.cancel();
      throw new Error("Remote file is too large.");
    }

    chunks.push(value);
    length += value.byteLength;

    if (decoder) {
      const text = tail + decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(text)) {
        await reader.cancel();
        break;
      }
      tail = text.slice(-16);
    }
  }

  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function downloadImage(url: string): Promise<IconFile> {
  if (url.toLowerCase().startsWith("data:")) {
    const decoded = decodeDataImage(url);
    if (!decoded) throw new Error("Inline icon is not a supported image.");
    return decoded;
  }
  const { response } = await fetchPublicUrl(url, IMAGE_ACCEPT);
  const bytes = await readLimited(response, MAX_IMAGE_BYTES);
  const image = identifyImage(bytes);
  if (!image) throw new Error("Remote file is not a supported image.");
  return { bytes, ...image };
}

async function discoverIcon(siteUrl: string, customSource: string | null) {
  const startedAt = Date.now();
  const directCandidates: string[] = customSource ? [customSource] : [];
  let finalSiteUrl = siteUrl;
  let lastError: string | null = null;

  try {
    const { response, finalUrl } = await fetchPublicUrl(siteUrl, HTML_ACCEPT);
    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (contentType.includes("text/html") || contentType.includes("application/xhtml+xml") || !contentType) {
      const htmlBytes = await readLimited(response, MAX_HTML_BYTES, { truncate: true, stopAtHeadEnd: true });
      const html = new TextDecoder().decode(htmlBytes);
      directCandidates.push(...iconCandidates(html, finalUrl).slice(0, MAX_HTML_CANDIDATES));
    } else {
      await response.body?.cancel();
    }
    finalSiteUrl = finalUrl;
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
    // Conventional root icon paths and public fallbacks can still work if the page blocks crawlers.
  }

  const origins = [...new Set([new URL(finalSiteUrl).origin, new URL(siteUrl).origin])];
  for (const origin of origins) {
    directCandidates.push(
      new URL("/favicon.ico", origin).href,
      new URL("/favicon.svg", origin).href,
      new URL("/apple-touch-icon.png", origin).href,
    );
  }

  for (const candidate of [...new Set(directCandidates)]) {
    if (Date.now() - startedAt > DIRECT_DISCOVERY_BUDGET_MS) break;
    try {
      return await downloadImage(candidate);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }

  const finalHostname = new URL(finalSiteUrl).hostname;
  const originalHostname = new URL(siteUrl).hostname;
  const fallbackCandidates = [
    `https://icons.duckduckgo.com/ip3/${new URL(finalSiteUrl).hostname}.ico`,
    ...(originalHostname !== finalHostname ? [`https://icons.duckduckgo.com/ip3/${originalHostname}.ico`] : []),
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(finalHostname)}&sz=128`,
    ...(originalHostname !== finalHostname ? [`https://www.google.com/s2/favicons?domain=${encodeURIComponent(originalHostname)}&sz=128`] : []),
  ];

  for (const candidate of [...new Set(fallbackCandidates)]) {
    try {
      return await downloadImage(candidate);
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }

  console.warn(`[nav/icon] Could not discover icon for ${siteUrl} (last error: ${lastError ?? "none"})`);
  return null;
}

function isManagedIconUrl(value: string, supabaseUrl: string) {
  return value.startsWith(`${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/${BUCKET}/`);
}

type AdminClient = SupabaseClient;

async function retryStorageOperation(operation: () => Promise<void>) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await operation();
      return;
    } catch (error) {
      lastError = error;
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 150 * 2 ** attempt));
    }
  }
  throw lastError;
}

async function removeStoragePaths(supabase: AdminClient, paths: string[]) {
  if (paths.length === 0) return;
  await retryStorageOperation(async () => {
    const { error } = await supabase.storage.from(BUCKET).remove(paths);
    if (error) throw error;
  });
}

async function removeStoredIcons(supabase: AdminClient, siteId: string) {
  await retryStorageOperation(async () => {
    const { data, error } = await supabase.storage.from(BUCKET).list("sites", { limit: 1000, search: siteId });
    if (error) throw error;
    const paths = (data ?? [])
      .map(({ name }) => `sites/${name}`)
      .filter((path) => {
        const name = path.slice("sites/".length);
        return name.startsWith(`${siteId}.`) || name.startsWith(`${siteId}-`);
      });
    if (paths.length > 0) {
      const { error: removeError } = await supabase.storage.from(BUCKET).remove(paths);
      if (removeError) throw removeError;
    }
  });
}

function managedIconPath(value: string | null, supabaseUrl: string) {
  if (!value || !isManagedIconUrl(value, supabaseUrl)) return null;
  try {
    const url = new URL(value);
    const marker = `/storage/v1/object/public/${BUCKET}/`;
    const path = decodeURIComponent(url.pathname.slice(url.pathname.indexOf(marker) + marker.length));
    return path.startsWith("sites/") && !path.includes("..") ? path : null;
  } catch {
    return null;
  }
}

async function updateIconIfCurrent(supabase: AdminClient, siteId: string, previousIconUrl: string | null, nextIconUrl: string | null) {
  const query = supabase.from("navigator_sites").update({ icon_url: nextIconUrl }).eq("id", siteId);
  const result = previousIconUrl === null
    ? await query.is("icon_url", null).select("id").maybeSingle()
    : await query.eq("icon_url", previousIconUrl).select("id").maybeSingle();
  if (result.error) throw new Error(result.error.message || "Could not update website icon.");
  if (!result.data) throw new Error("The website icon changed during import. Please try again.");
}

async function storeIcon(supabase: AdminClient, siteId: string, siteUrl: string, sourceUrl: string | null, previousIconUrl: string | null) {
  const { url: supabaseUrl } = getSupabaseConfiguration();
  const previousPath = managedIconPath(previousIconUrl, supabaseUrl);
  const icon = await discoverIcon(siteUrl, sourceUrl);
  if (!icon) {
    return previousIconUrl
      ? { status: "retained", iconUrl: previousIconUrl }
      : { status: "fallback", iconUrl: null };
  }

  const path = `sites/${siteId}-${randomUUID()}.${icon.extension}`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, icon.bytes, {
    cacheControl: "31536000",
    contentType: icon.contentType,
    upsert: false,
  });
  if (uploadError) throw new Error(uploadError.message || "Could not upload website icon.");

  const { data: publicUrlData } = supabase.storage.from(BUCKET).getPublicUrl(path);
  try {
    await updateIconIfCurrent(supabase, siteId, previousIconUrl, publicUrlData.publicUrl);
  } catch (error) {
    await removeStoragePaths(supabase, [path]);
    throw error;
  }
  if (previousPath && previousPath !== path) await removeStoragePaths(supabase, [previousPath]);
  return { status: "stored", iconUrl: publicUrlData.publicUrl };
}

export async function POST(request: Request) {
  try {
    const supabase = (await requireSiteAdmin(request))?.supabase;
    if (!supabase) return Response.json({ error: "Unauthorized." }, { status: 401 });

    const body = await request.json() as RequestBody;
    const siteId = typeof body.siteId === "string" ? body.siteId : "";
    const sourceUrl = typeof body.sourceUrl === "string" && body.sourceUrl.trim() ? body.sourceUrl.trim() : null;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(siteId)) {
      return Response.json({ error: "Invalid website ID." }, { status: 400 });
    }

    const { data: site, error: siteError } = await supabase.from("navigator_sites").select("url,icon_url").eq("id", siteId).single();
    if (siteError || !site) return Response.json({ error: "Website not found." }, { status: 404 });

    const { url: supabaseUrl } = getSupabaseConfiguration();
    if (sourceUrl && sourceUrl === site.icon_url && isManagedIconUrl(sourceUrl, supabaseUrl)) {
      return Response.json({ status: "unchanged", iconUrl: sourceUrl });
    }

    return Response.json(await storeIcon(supabase, siteId, site.url, sourceUrl, site.icon_url));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not import the website icon.";
    console.error("[nav/icon] POST failed:", error);
    return Response.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  let websiteDeleted = false;
  try {
    const supabase = (await requireSiteAdmin(request))?.supabase;
    if (!supabase) return Response.json({ error: "Unauthorized." }, { status: 401 });

    const body = await request.json() as RequestBody;
    const siteId = typeof body.siteId === "string" ? body.siteId : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(siteId)) {
      return Response.json({ error: "Invalid website ID." }, { status: 400 });
    }
    const { error: deleteError } = await supabase.from("navigator_sites").delete().eq("id", siteId);
    if (deleteError) throw deleteError;
    websiteDeleted = true;
    await removeStoredIcons(supabase, siteId);
    return Response.json({ status: "deleted" });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown error";
    console.error("[nav/icon] DELETE failed:", error);
    const message = websiteDeleted
      ? `Website deleted, but its stored icon could not be removed: ${detail}`
      : `Could not delete the website: ${detail}`;
    return Response.json({ error: message }, { status: 500 });
  }
}
