import {
  type Release,
  sha256,
  parseManifest,
  parseGithubRef,
  parseGithubRelease,
} from "./manifest";
import { RegistryCache } from "./registry-cache";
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

async function fetchBytes(
  url: string,
  signal?: AbortSignal,
  timeoutMs = 30_000,
) {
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

    // Bound retained memory even when the body arrives in tiny chunks.
    let bytes = Buffer.alloc(0);
    let size = 0;
    for await (const chunk of response.body) {
      const end = size + chunk.byteLength;
      if (end > MAX_JSON_BYTES)
        throw new RegistryError("Registry response exceeds 4 MiB");
      if (end > bytes.length) {
        const next = Buffer.allocUnsafe(
          Math.min(MAX_JSON_BYTES, Math.max(8192, end, bytes.length * 2)),
        );
        bytes.copy(next, 0, 0, size);
        bytes = next;
      }
      bytes.set(chunk, size);
      size = end;
    }
    return bytes.subarray(0, size);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof RegistryError) throw error;
    if (timeout.aborted)
      throw new RegistryError(
        "Registry request timed out after " + timeoutMs / 1000 + " seconds",
        0,
      );
    throw new RegistryError("Registry network request failed", 0);
  }
}

function decode(bytes: Buffer): unknown {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new RegistryError("Invalid JSON in registry response");
  }
}

export function parseHook(data: unknown): RegistryItem {
  const parsed = hookSchema.safeParse(data);
  if (!parsed.success) throw new RegistryError("Invalid hook format");
  return parsed.data;
}

export async function fetchHookFromUrl(url: string, signal?: AbortSignal) {
  if (process.env.USELAB_OFFLINE === "1")
    throw new RegistryError("Direct hook URLs are unavailable offline");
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
  return parseHook(decode(await fetchBytes(source.href, signal)));
}

interface RegistryOptions {
  cache?: RegistryCache;
  offline?: boolean;
}

async function githubRelease() {
  const commit = parseGithubRef(
    decode(await fetchBytes(CLI_CONFIG.githubRef, undefined, 4000)),
  );
  const url =
    CLI_CONFIG.githubUrl + "/" + commit + "/public/registry/v1/checksums.json";
  const checksums = decode(await fetchBytes(url, undefined, 4000));
  if (!checksums || typeof checksums !== "object" || Array.isArray(checksums))
    throw new RegistryError("Invalid GitHub registry checksums");
  return parseGithubRelease({ ...checksums, commit });
}

export function createRegistryClient({
  cache = new RegistryCache(),
  offline = process.env.USELAB_OFFLINE === "1",
}: RegistryOptions = {}) {
  let snapshot: Promise<Release> | undefined;
  let index: Promise<{ items: HookSummary[] }> | undefined;

  async function selectSnapshot(): Promise<Release> {
    let previous: Release | undefined;
    const cached = await cache.read("manifest");
    if (cached) {
      try {
        const { manifest } = JSON.parse(cached.toString("utf8"));
        previous = Object.hasOwn(manifest, "issuedAt")
          ? parseManifest(manifest)
          : parseGithubRelease(manifest);
      } catch {
        // Treat a corrupt manifest as a cache miss.
      }
    }
    if (offline) {
      if (previous) return previous;
      throw new RegistryError("No cached registry manifest available offline");
    }
    let latest: Release;
    try {
      const bytes = await fetchBytes(
        CLI_CONFIG.registryUrl + "/manifest.json",
        undefined,
        4000,
      );
      const published = parseManifest(decode(bytes));
      if (previous?.issuedAt && published.issuedAt < previous.issuedAt)
        throw new RegistryError("Registry manifest rollback refused");
      latest = published;
    } catch (error) {
      if (!(error instanceof RegistryError) || error.status === undefined)
        throw error;
      if (previous) return previous;
      try {
        latest = await githubRelease();
      } catch (fallbackError) {
        if (
          fallbackError instanceof RegistryError &&
          fallbackError.status === 404
        )
          throw new RegistryError(
            "UseKit and GitHub registry manifests are unavailable",
          );
        throw fallbackError;
      }
    }
    const bytes = Buffer.from(JSON.stringify({ manifest: latest }));
    if (!cached?.equals(bytes)) await cache.write("manifest", bytes);
    return latest;
  }

  function current() {
    snapshot ??= selectSnapshot().catch((error) => {
      snapshot = undefined;
      throw error;
    });
    return snapshot;
  }

  async function asset(
    release: Release,
    file: string,
    hash: string,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    const cached = await cache.read(hash);
    signal?.throwIfAborted();
    if (cached && sha256(cached) === hash) return decode(cached);
    if (offline)
      throw new RegistryError("Verified file unavailable offline: " + file);
    const pinned = CLI_CONFIG.githubUrl + "/" + release.commit + "/public/k";
    let mismatch = false;
    const sources = release.issuedAt
      ? [CLI_CONFIG.registryUrl, pinned]
      : [pinned];
    for (const base of sources) {
      signal?.throwIfAborted();
      let bytes: Buffer;
      try {
        bytes = await fetchBytes(base + "/" + file, signal, 10_000);
      } catch (error) {
        signal?.throwIfAborted();
        if (!(error instanceof RegistryError) || error.status === undefined)
          throw error;
        continue;
      }
      if (sha256(bytes) !== hash) {
        mismatch = true;
        continue;
      }
      const data = decode(bytes);
      await cache.write(hash, bytes);
      return data;
    }
    if (mismatch)
      throw new RegistryError("Registry checksum mismatch: " + file);
    throw new RegistryError(
      "Registry and pinned GitHub release unavailable: " + file,
      0,
    );
  }

  async function loadItem(name: string, signal?: AbortSignal) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 128)
      throw new RegistryError("Invalid hook name");
    signal?.throwIfAborted();
    const state = await current();
    signal?.throwIfAborted();
    const hooks = state.hooks;
    if (!Object.hasOwn(hooks, name))
      throw new RegistryError("Hook not found in registry", 404);
    const item = parseHook(
      await asset(state, "hooks/" + name + ".json", hooks[name], signal),
    );
    if (item.name !== name)
      throw new RegistryError("Registry returned a different hook name");
    return item;
  }

  const pending = new Map<string, Promise<RegistryItem>>();
  function fetchRegistryItem(name: string, signal?: AbortSignal) {
    // A cancellable call has its own lifetime and must not cancel other callers.
    if (signal) return loadItem(name, signal);
    const running = pending.get(name);
    if (running) return running;
    const request = loadItem(name).finally(() => pending.delete(name));
    pending.set(name, request);
    return request;
  }

  async function loadIndex() {
    const state = await current();
    const { hooks, index } = state;
    const parsed = registryIndexSchema.safeParse(
      await asset(state, "index.json", index),
    );
    if (!parsed.success) throw new RegistryError("Invalid registry index");
    const names = new Set(parsed.data.items.map((item) => item.name));
    if (
      names.size !== parsed.data.items.length ||
      names.size !== Object.keys(hooks).length ||
      parsed.data.items.some((item) => !Object.hasOwn(hooks, item.name))
    )
      throw new RegistryError("Registry index does not match manifest");
    return parsed.data;
  }

  function fetchRegistryIndex() {
    index ??= loadIndex().catch((error) => {
      index = undefined;
      throw error;
    });
    return index;
  }
  return { fetchRegistryIndex, fetchRegistryItem };
}

export const { fetchRegistryIndex, fetchRegistryItem } = createRegistryClient();
