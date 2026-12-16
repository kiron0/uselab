import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchHookFromUrl,
  fetchRegistryItem,
  fetchRegistryIndex,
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
    await expect(fetchRegistryItem("use-test")).rejects.toThrow("exceeds");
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
    await expect(fetchRegistryItem("use-test")).rejects.toThrow("timed out");
  });

  it("checks item identity and drops a failed cached index request", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ name: "other", type: "registry:hook" }),
      )
      .mockResolvedValueOnce(
        Response.json({ items: [{ name: "use-test", title: "\x1b[2J" }] }),
      )
      .mockResolvedValueOnce(Response.json({ items: [] }));
    vi.stubGlobal("fetch", request);
    await expect(fetchRegistryItem("use-test")).rejects.toThrow(
      "different hook",
    );
    await expect(fetchRegistryIndex()).rejects.toThrow(
      "Invalid registry index",
    );
    await expect(
      Promise.all([fetchRegistryIndex(), fetchRegistryIndex()]),
    ).resolves.toEqual([{ items: [] }, { items: [] }]);
    expect(request).toHaveBeenCalledTimes(3);
  });
});
