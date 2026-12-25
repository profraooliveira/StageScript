import { describe, expect, it } from "vitest";
import { Html } from "../src/html/Html";

describe("importação em Node puro", () => {
  it("não toca no DOM ao carregar", () => {
    expect(typeof document).toBe("undefined");
    expect(Html.all("div")).toEqual([]);
    expect(Html.get("#x")).toBeNull();
    expect(Html.attachAll()).toEqual([]);
  });
});
