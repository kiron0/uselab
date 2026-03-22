import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const installHookMock = vi.fn();
const fetchRegistryIndexMock = vi.fn();
const findSimilarHooksMock = vi.fn();

vi.mock("../src/core/install", () => ({
  installHook: installHookMock,
}));

vi.mock("../src/core/utils", async () => {
  const actual = await vi.importActual<typeof import("../src/core/utils")>(
    "../src/core/utils",
  );

  return {
    ...actual,
    fetchRegistryIndex: fetchRegistryIndexMock,
    findSimilarHooks: findSimilarHooksMock,
  };
});

describe("cli commands", () => {
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    installHookMock.mockReset();
    fetchRegistryIndexMock.mockReset();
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
    });
    expect(installHookMock).toHaveBeenNthCalledWith(2, {
      hook: "use-toggle",
      yes: true,
      overwrite: undefined,
      cwd: "/tmp/project",
      path: "src/hooks",
    });
    expect(process.exitCode).toBe(1);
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
});
