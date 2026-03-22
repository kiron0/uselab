import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const handleAddCommandMock = vi.fn();

vi.mock("../src/cli/commands", () => ({
  handleAddCommand: handleAddCommandMock,
}));

describe("cli", () => {
  beforeEach(() => {
    handleAddCommandMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("documents the js and ts flags in add help output", async () => {
    const { createProgram } = await import("../src/cli/index");
    const addCommand = createProgram().commands.find(
      (command) => command.name() === "add",
    );

    expect(addCommand?.helpInformation()).toContain("--js");
    expect(addCommand?.helpInformation()).toContain("--ts");
  });

  it("parses the js flag and forwards it to the add command handler", async () => {
    const { createProgram } = await import("../src/cli/index");

    await createProgram().parseAsync([
      "node",
      "uselab",
      "add",
      "use-counter",
      "--js",
    ]);

    expect(handleAddCommandMock).toHaveBeenCalledWith(
      ["use-counter"],
      expect.objectContaining({ js: true }),
    );
  });
});
