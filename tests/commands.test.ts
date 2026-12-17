import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const installHookMock = vi.fn();
const fetchRegistryIndexMock = vi.fn();
const fetchRegistryItemMock = vi.fn();
const findSimilarHooksMock = vi.fn();

vi.mock("../src/core/install", () => ({
  installHook: installHookMock,
}));

vi.mock("../src/core/utils", async () => {
  const actual =
    await vi.importActual<typeof import("../src/core/utils")>(
      "../src/core/utils",
    );

  return {
    ...actual,
    readManifest: async () => ({}),
    detectProjectLanguage: async () => "js",
    fetchRegistryIndex: fetchRegistryIndexMock,
    fetchRegistryItem: fetchRegistryItemMock,
    findSimilarHooks: findSimilarHooksMock,
  };
});

describe("cli commands", () => {
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    installHookMock.mockReset();
    fetchRegistryIndexMock.mockReset();
    fetchRegistryItemMock.mockReset();
    findSimilarHooksMock.mockReset();
    process.exitCode = undefined;
    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it("sets a non-zero exit code when a multi-hook add partially fails", async () => {
    const { handleAddCommand } = await import("../src/cli/commands");

    installHookMock
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("boom"));

    await handleAddCommand(["use-counter", "use-toggle"], {
      yes: true,
      cwd: "/tmp/project",
      path: "src/hooks",
    });

    expect(installHookMock).toHaveBeenCalledTimes(2);
    expect(installHookMock).toHaveBeenNthCalledWith(1, {
      hook: "use-counter",
      yes: true,
      overwrite: undefined,
      cwd: "/tmp/project",
      path: "src/hooks",
      lang: "js",
    });
    expect(installHookMock).toHaveBeenNthCalledWith(2, {
      hook: "use-toggle",
      yes: true,
      overwrite: undefined,
      cwd: "/tmp/project",
      path: "src/hooks",
      lang: "js",
    });
    expect(process.exitCode).toBe(1);
  });

  it("forwards the requested js language to installHook", async () => {
    const { handleAddCommand } = await import("../src/cli/commands");

    installHookMock.mockResolvedValueOnce(undefined);

    await handleAddCommand(["use-counter"], {
      yes: true,
      cwd: "/tmp/project",
      js: true,
    });

    expect(installHookMock).toHaveBeenCalledWith({
      hook: "use-counter",
      yes: true,
      overwrite: undefined,
      cwd: "/tmp/project",
      path: undefined,
      lang: "js",
    });
  });

  it("rejects mutually exclusive js and ts flags before installation", async () => {
    const { handleAddCommand } = await import("../src/cli/commands");

    await expect(
      handleAddCommand(["use-counter"], {
        js: true,
        ts: true,
        cwd: "/tmp/project",
      }),
    ).rejects.toThrow("Cannot use --js and --ts together.");

    expect(installHookMock).not.toHaveBeenCalled();
  });

  it("falls back to similar hooks in list json output when direct matches are absent", async () => {
    const { handleListCommand } = await import("../src/cli/commands");

    fetchRegistryIndexMock.mockResolvedValue({
      items: [
        { name: "use-counter", title: "Use Counter", description: "Counter" },
        { name: "use-toggle", title: "Use Toggle", description: "Toggle" },
      ],
    });
    findSimilarHooksMock.mockReturnValue([
      { name: "use-counter", title: "Use Counter", description: "Counter" },
    ]);

    await handleListCommand({
      query: "countr",
      limit: "10",
      offset: "0",
      skipLimit: false,
      format: "json",
    });

    expect(findSimilarHooksMock).toHaveBeenCalledWith(
      "countr",
      expect.any(Array),
      10,
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(
      JSON.stringify(
        [
          {
            name: "use-counter",
            title: "Use Counter",
            description: "Counter",
          },
        ],
        null,
        2,
      ),
    );
  });

  it("prefers ts content when previewing variant-based hooks", async () => {
    const { handleViewCommand } = await import("../src/cli/commands");

    fetchRegistryItemMock.mockResolvedValue({
      name: "use-counter",
      type: "registry:hook",
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "registry/use-counter.ts",
              content: "export function useCounter(): number { return 1; }\n",
            },
            js: {
              path: "registry/use-counter.js",
              content: "export function useCounter() { return 1; }\n",
            },
          },
        },
      ],
    });

    await handleViewCommand(["use-counter"], { format: "code" });

    const output = consoleLogSpy.mock.calls.flat().map(String).join("\n");

    expect(output).toContain("registry/use-counter.ts [ts]");
    expect(output).toContain("registry/use-counter.js [js]");
    expect(output).toContain("Code Preview (registry/use-counter.ts [ts]):");
    expect(output).toContain(
      "export function useCounter(): number { return 1; }",
    );
  });

  it("emits valid JSON for multiple viewed hooks without decorative output", async () => {
    const { handleViewCommand } = await import("../src/cli/commands");
    const hooks = [
      { name: "use-counter", type: "registry:hook", files: [] },
      { name: "use-toggle", type: "registry:hook", files: [] },
    ];

    fetchRegistryItemMock
      .mockResolvedValueOnce(hooks[0])
      .mockResolvedValueOnce(hooks[1]);

    await handleViewCommand(["use-counter", "use-toggle"], { format: "json" });

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(consoleLogSpy.mock.calls[0][0]))).toEqual(hooks);
  });

  it("sets a non-zero exit code when viewing a hook fails", async () => {
    const { handleViewCommand } = await import("../src/cli/commands");

    fetchRegistryItemMock.mockRejectedValueOnce(new Error("network down"));

    await handleViewCommand(["use-counter"], { format: "json" });

    expect(process.exitCode).toBe(1);
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it("streams large multi-hook JSON without breaking array delimiters on failures", async () => {
    const { handleViewCommand } = await import("../src/cli/commands");
    const write = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const item = {
      name: "use-large",
      files: [{ content: "a".repeat(300000) }],
    };
    fetchRegistryItemMock
      .mockResolvedValueOnce(item)
      .mockRejectedValueOnce(new Error("missing"))
      .mockResolvedValueOnce(item);
    await handleViewCommand(["use-large", "use-missing", "use-large"], {
      format: "json",
    });
    const json =
      write.mock.calls.map(([chunk]) => chunk).join("") +
      consoleLogSpy.mock.calls[0][0];
    expect(write).toHaveBeenCalledTimes(2);
    expect(JSON.parse(json)).toEqual([item, item]);
    expect(process.exitCode).toBe(1);
  });

  it("keeps signed URLs out of progress and failure logs", async () => {
    const { handleAddCommand } = await import("../src/cli/commands");
    installHookMock
      .mockRejectedValueOnce(new Error("failed"))
      .mockResolvedValueOnce(undefined);
    await handleAddCommand(
      ["https://example.com/test.json?token=secret", "use-test"],
      { js: true },
    );
    expect(
      [...consoleLogSpy.mock.calls, ...consoleErrorSpy.mock.calls]
        .flat()
        .join(" "),
    ).not.toContain("secret");
    expect(process.exitCode).toBe(1);
  });

  it("keeps JSON output machine readable for empty lists and pages", async () => {
    const { handleListCommand, handleSearchCommand } =
      await import("../src/cli/commands");
    fetchRegistryIndexMock
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ items: [{ name: "use-abc" }] });
    await handleListCommand({ format: "json" });
    await handleSearchCommand({ format: "json", offset: 10 });
    expect(consoleLogSpy.mock.calls).toEqual([["[]"], ["[]"]]);
  });

  it("checks pagination before contacting the registry", async () => {
    const { handleListCommand } = await import("../src/cli/commands");
    for (const input of [
      { limit: 0 },
      { offset: -1 },
      { limit: "12x" },
      { offset: "1.5" },
    ]) {
      await expect(handleListCommand(input)).rejects.toThrow("Invalid --");
    }
    expect(fetchRegistryIndexMock).not.toHaveBeenCalled();
  });

  it("neutralizes terminal controls in previews without changing JSON", async () => {
    const { handleViewCommand } = await import("../src/cli/commands");
    const content = "text\x1b[2J";
    const item = {
      name: "use-test",
      type: "registry:hook",
      files: [{ path: "test.js", content, type: "registry:hook" }],
    };
    fetchRegistryItemMock.mockResolvedValue(item);
    await handleViewCommand(["use-test"], {});
    expect(consoleLogSpy.mock.calls.flat().join(" ")).not.toContain("\x1b[2J");
    consoleLogSpy.mockClear();
    await handleViewCommand(["use-test"], { format: "json" });
    expect(JSON.parse(String(consoleLogSpy.mock.calls[0][0]))).toEqual(item);
  });
});
