import {
  chmod,
  mkdtemp,
  rm,
  writeFile,
  readFile,
  symlink,
  readdir,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { sha256, parseManifest } from "../src/core/manifest";
import { RegistryCache } from "../src/core/registry-cache";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchHookFromUrl,
  fetchRegistryItem,
  createRegistryClient,
} from "../src/core/registry";
import { MAX_JSON_BYTES } from "../src/core/files";

describe("registry input boundaries", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not fetch unsafe URLs or invalid names", async () => {
    const request = vi.fn();
    vi.stubGlobal("fetch", request);
    for (const url of [
      "http://example.org/h.json",
      "https://user:secret@example.org/h.json",
      "file:///tmp/test.json",
    ]) {
      await expect(fetchHookFromUrl(url)).rejects.toThrow("HTTPS");
    }
    await expect(fetchRegistryItem("../bad")).rejects.toThrow(
      "Invalid hook name",
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("keeps signed URLs and malformed response text out of errors", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(new Response("private response"))
      .mockRejectedValueOnce(new Error("token=secret"));
    vi.stubGlobal("fetch", request);
    const url = "https://example.org/hook.json?token=secret";
    await expect(fetchHookFromUrl(url)).rejects.toThrow(
      /^Invalid JSON in registry response$/,
    );
    await expect(fetchHookFromUrl(url)).rejects.toThrow(
      /^Registry network request failed$/,
    );
    expect(request).toHaveBeenCalledWith(
      url,
      expect.objectContaining({
        redirect: "error",
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it("caps streamed responses even without a content length", async () => {
    const chunk = new Uint8Array(MAX_JSON_BYTES / 2);
    const stream = new ReadableStream({
      pull(controller) {
        controller.enqueue(chunk);
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream)));
    await expect(
      fetchHookFromUrl("https://example.org/hook.json"),
    ).rejects.toThrow("exceeds");
  });

  it("keeps the timeout active while reading the body", async () => {
    const timeout = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async (_, options) =>
          new Response(
            new ReadableStream({
              start(controller) {
                options.signal.addEventListener("abort", () =>
                  controller.error(options.signal.reason),
                );
                queueMicrotask(() => timeout.abort());
              },
            }),
          ),
      ),
    );
    await expect(
      fetchHookFromUrl("https://example.org/hook.json"),
    ).rejects.toThrow("timed out");
  });
});

describe("website registry", () => {
  const index = { items: [{ name: "use-test" }] };
  const hook = { type: "registry:hook", name: "use-test", files: [] };
  const hash = (value: unknown) => sha256(Buffer.from(JSON.stringify(value)));
  const commit = "a".repeat(40);
  const primary = "https://usekit.kiron.dev/registry/v1";
  const github =
    "https://raw.githubusercontent.com/kiron0/usekit/" + commit + "/public/k";
  const issuedAt = Date.now() - 10000;
  function manifest(time = issuedAt, body = hook, catalog = index) {
    return {
      version: 1 as const,
      commit,
      issuedAt: time,
      index: hash(catalog),
      hooks: { "use-test": hash(body) },
    };
  }
  const initial = manifest();
  const request = vi.fn();
  let dir: string;
  function client(offline = false) {
    return createRegistryClient({
      cache: new RegistryCache(dir),
      offline,
    });
  }
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "uselab-cache-"));
    request.mockReset();
    vi.stubGlobal("fetch", request);
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    vi.unstubAllGlobals();
  });

  it("rejects malformed checksums and unsupported manifest versions", () => {
    expect(() => parseManifest({ ...initial, index: "invalid" })).toThrow(
      "Invalid registry manifest",
    );
    expect(() => parseManifest({ ...initial, version: 2 })).toThrow(
      "Invalid registry manifest",
    );
  });

  it("rejects an oversized checksum map before reading entries", () => {
    const hooks = Object.fromEntries(
      Array.from({ length: 10001 }, (_, i) => [i, initial.index]),
    );
    const get = vi.fn(() => initial.index);
    Object.defineProperty(hooks, "0", { get });
    expect(() => parseManifest({ ...initial, hooks })).toThrow(
      "Invalid registry manifest",
    );
    expect(get).not.toHaveBeenCalled();
  });

  it("shares concurrent hook requests and retries after a failed download", async () => {
    request
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json(hook));
    const api = client();
    const pair = () =>
      Promise.all([
        api.fetchRegistryItem("use-test"),
        api.fetchRegistryItem("use-test"),
      ]);
    await expect(pair()).rejects.toThrow("checksum mismatch");
    await expect(pair()).resolves.toEqual([hook, hook]);
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("does not follow a symlinked cache parent", async () => {
    const link = path.join(dir, "uselab");
    await symlink(dir, link, "dir");
    const cache = new RegistryCache(path.join(link, "v1"));
    await cache.write("manifest", Buffer.from("ignored"));
    expect(await readdir(dir)).toEqual(["uselab"]);
  });

  it.skipIf(process.platform === "win32")(
    "ignores cache manifests writable by other users",
    async () => {
      const file = path.join(dir, "manifest.json");
      await writeFile(file, JSON.stringify({ manifest: initial }));
      await chmod(file, 0o666);
      await expect(client(true).fetchRegistryIndex()).rejects.toThrow(
        "No cached registry manifest",
      );
      expect(request).not.toHaveBeenCalled();
    },
  );

  it("uses one release per command and a shared index, including simultaneous requests", async () => {
    request
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json(index))
      .mockResolvedValueOnce(Response.json(hook));
    const api = client();
    await expect(
      Promise.all([api.fetchRegistryIndex(), api.fetchRegistryIndex()]),
    ).resolves.toEqual([index, index]);
    expect(await api.fetchRegistryIndex()).toEqual(index);
    expect(await api.fetchRegistryItem("use-test")).toEqual(hook);
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      primary + "/manifest.json",
      primary + "/index.json",
      primary + "/hooks/use-test.json",
    ]);
    request.mockResolvedValueOnce(Response.json(initial));
    expect(await client().fetchRegistryItem("use-test")).toEqual(hook);
    expect(await client(true).fetchRegistryIndex()).toEqual(index);
    expect(request).toHaveBeenCalledTimes(4);
    expect(request.mock.calls[3][0]).toBe(primary + "/manifest.json");
  });

  it("discovers a newly deployed hook on the very next command with a warm cache", async () => {
    const added = {
      ...hook,
      name: "use-new",
      registryDependencies: ["use-test"],
    };
    const expanded = { items: [...index.items, { name: added.name }] };
    const latest = {
      ...manifest(issuedAt + 1, hook, expanded),
      commit: "b".repeat(40),
      hooks: { ...initial.hooks, [added.name]: hash(added) },
    };
    request
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json(index))
      .mockResolvedValueOnce(Response.json(latest))
      .mockResolvedValueOnce(Response.json(added))
      .mockResolvedValueOnce(Response.json(expanded));
    const first = client();
    expect(await first.fetchRegistryIndex()).toEqual(index);
    await expect(first.fetchRegistryItem(added.name)).rejects.toMatchObject({
      status: 404,
    });
    const next = client();
    expect(await next.fetchRegistryItem(added.name)).toEqual(added);
    expect(await next.fetchRegistryIndex()).toEqual(expanded);
    expect(await client(true).fetchRegistryItem(added.name)).toEqual(added);
    expect(request).toHaveBeenCalledTimes(5);
  });

  it("distinguishes a missing registry from a missing hook", async () => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        Response.json({ object: { type: "commit", sha: commit } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(client().fetchRegistryItem("use-test")).rejects.toThrow(
      "registry manifests are unavailable",
    );
  });

  it("rejects invalid GitHub revisions and older manifests", async () => {
    request
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json(index));
    await client().fetchRegistryIndex();
    request
      .mockResolvedValueOnce(
        Response.json({
          ...initial,
          commit: "main",
        }),
      )
      .mockResolvedValueOnce(Response.json(manifest(issuedAt - 1)));
    const api = client();
    await expect(api.fetchRegistryItem("use-test")).rejects.toThrow(
      "Invalid registry manifest",
    );
    await expect(api.fetchRegistryItem("use-test")).rejects.toThrow("rollback");
    expect(request).toHaveBeenCalledTimes(4);
  });

  it("recovers from mismatched website bytes only with a verified commit-pinned fallback", async () => {
    request
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(
        Response.json({ ...hook, description: "modified" }),
      )
      .mockResolvedValueOnce(Response.json(hook));
    expect(await client().fetchRegistryItem("use-test")).toEqual(hook);
    expect(request.mock.calls[2][0]).toBe(github + "/hooks/use-test.json");
  });

  it("refuses bad checksums from both origins and discards failed index promises", async () => {
    request
      .mockResolvedValueOnce(Response.json(initial))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json(index));
    const api = client();
    await expect(api.fetchRegistryIndex()).rejects.toThrow("checksum mismatch");
    await expect(api.fetchRegistryIndex()).resolves.toEqual(index);
    expect(request.mock.calls[2][0]).toBe(github + "/index.json");
  });

  it("discovers a pinned GitHub release during a first-run site outage", async () => {
    const ref = { object: { type: "commit", sha: commit } };
    const checksums = {
      version: 1,
      hooks: initial.hooks,
      index: initial.index,
    };
    request
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(Response.json(ref))
      .mockResolvedValueOnce(Response.json(checksums))
      .mockResolvedValueOnce(Response.json(hook));
    expect(await client().fetchRegistryItem("use-test")).toEqual(hook);
    expect(await client(true).fetchRegistryItem("use-test")).toEqual(hook);
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      primary + "/manifest.json",
      "https://api.github.com/repos/kiron0/usekit/git/ref/heads/main",
      "https://raw.githubusercontent.com/kiron0/usekit/" +
        commit +
        "/public/registry/v1/checksums.json",
      github + "/hooks/use-test.json",
    ]);
  });

  it("refuses unpinned GitHub revisions and corrupt GitHub downloads", async () => {
    request
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({ object: { type: "commit", sha: "main" } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(
        Response.json({ object: { type: "commit", sha: commit } }),
      )
      .mockResolvedValueOnce(
        Response.json({
          version: 1,
          hooks: initial.hooks,
          index: initial.index,
        }),
      )
      .mockResolvedValueOnce(Response.json({}));
    await expect(client().fetchRegistryIndex()).rejects.toThrow(
      "Invalid GitHub registry revision",
    );
    await expect(client().fetchRegistryIndex()).rejects.toThrow(
      "checksum mismatch",
    );
    expect(request).toHaveBeenCalledTimes(6);
  });

  it("selects a newer website release, refreshes the manifest, and never reuses corrupt cached bytes", async () => {
    const updated = { ...hook, title: "New" };
    const latest = manifest(issuedAt + 1, updated);
    request
      .mockResolvedValueOnce(Response.json(latest))
      .mockResolvedValueOnce(Response.json(updated));
    expect(await client().fetchRegistryItem("use-test")).toEqual(updated);
    const file = path.join(dir, hash(updated) + ".json");
    await writeFile(file, JSON.stringify(hook));
    await expect(client(true).fetchRegistryItem("use-test")).rejects.toThrow(
      "offline",
    );
    expect(request).toHaveBeenCalledTimes(2);
    request
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce(Response.json(updated));
    expect(await client().fetchRegistryItem("use-test")).toEqual(updated);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual(updated);
    expect(request.mock.calls[2][0]).toEqual(primary + "/manifest.json");
  });

  it("checks identity and schema even for files matching their hashes", async () => {
    const wrong = { ...hook, name: "other" };
    const badIndex = { items: [{ name: "use-test", title: "\x1b[2J" }] };
    request
      .mockResolvedValueOnce(
        Response.json(manifest(issuedAt + 5, wrong, badIndex)),
      )
      .mockResolvedValueOnce(Response.json(wrong))
      .mockResolvedValueOnce(Response.json(badIndex));
    const api = client();
    await expect(api.fetchRegistryItem("use-test")).rejects.toThrow(
      "different hook",
    );
    await expect(api.fetchRegistryIndex()).rejects.toThrow(
      "Invalid registry index",
    );
  });

  it("skips all network access when offline and treats unknown names as missing", async () => {
    await expect(client(true).fetchRegistryIndex()).rejects.toThrow("offline");
    await writeFile(
      path.join(dir, "manifest.json"),
      JSON.stringify({ manifest: initial }),
    );
    await expect(
      client(true).fetchRegistryItem("unknown"),
    ).rejects.toMatchObject({ status: 404 });
    expect(request).not.toHaveBeenCalled();
  });
});
