import { describe, expect, test } from "vite-plus/test";
import { rootLogger } from "./log.js";

describe("react-suspense-cache logging", () => {
  test("uses the package logging category", () => {
    expect(rootLogger.category).toEqual(["trizum", "react-suspense-cache"]);
  });
});
