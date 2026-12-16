import { CLI_CONFIG } from "./config";
import { MAX_JSON_BYTES } from "./files";
import {
  hookSchema,
  registryIndexSchema,
  type RegistryItem,
  type HookSummary,
} from "./types";

export class RegistryError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const timeoutMs = 30_000;

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const response = await fetch(url, {
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      redirect: "error",
      headers: {
        "User-Agent": CLI_CONFIG.name + "/" + CLI_CONFIG.version,
        Accept: "application/json",
      },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new RegistryError(
        "Registry request failed with HTTP " + response.status,
        response.status,
      );
    }
    if (!response.body) throw new RegistryError("Empty registry response");
    if (Number(response.headers.get("content-length")) > MAX_JSON_BYTES) {
      await response.body.cancel();
      throw new RegistryError("Registry response exceeds 4 MiB");
    }

    // Count decoded bytes as well, including chunked or compressed responses.
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > MAX_JSON_BYTES)
        throw new RegistryError("Registry response exceeds 4 MiB");
      chunks.push(chunk);
    }
    try {
      return JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
      );
    } catch {
      throw new RegistryError("Invalid JSON in registry response");
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof RegistryError) throw error;
    if (timeout.aborted)
      throw new RegistryError("Registry request timed out after 30 seconds");
    // Native URL and parser errors can contain signed URLs or response data.
    throw new RegistryError("Registry network request failed", 0);
  }
}

export function parseHook(data: unknown): RegistryItem {
  const parsed = hookSchema.safeParse(data);
  if (!parsed.success) throw new RegistryError("Invalid hook format");
  return parsed.data;
}

export async function fetchHookFromUrl(url: string, signal?: AbortSignal) {
  const source = URL.parse(url);
  if (
    !source ||
    source.protocol !== "https:" ||
    source.username ||
    source.password
  ) {
    throw new RegistryError(
      "Hook URLs must use HTTPS and must not include credentials",
    );
  }
  return parseHook(await fetchJson(source.href, signal));
}

export async function fetchRegistryItem(name: string, signal?: AbortSignal) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 128)
    throw new RegistryError("Invalid hook name");
  const item = parseHook(
    await fetchJson(
      CLI_CONFIG.registryUrl + "/k/hooks/" + name + ".json",
      signal,
    ),
  );
  if (item.name !== name)
    throw new RegistryError("Registry returned a different hook name");
  return item;
}

let index: Promise<{ items: HookSummary[] }> | undefined;
export function fetchRegistryIndex() {
  index ??= fetchJson(CLI_CONFIG.registryUrl + "/k/index.json")
    .then((data) => {
      const result = registryIndexSchema.safeParse(data);
      if (!result.success) throw new RegistryError("Invalid registry index");
      return result.data;
    })
    .catch((error) => {
      index = undefined;
      throw error;
    });
  return index;
}
