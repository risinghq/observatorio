import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

import { catalogModule } from "../src/catalog-module.ts";

function catalogFiles() {
  return readdirSync("../catalogs")
    .filter((file) => file.endsWith(".yaml"))
    .sort()
    .map((file) => ({
      name: file,
      yaml: readFileSync(`../catalogs/${file}`, "utf8"),
    }));
}

describe("catalog module", () => {
  test("the embedded module matches the catalog files", () => {
    const embedded = readFileSync("src/catalogs.generated.ts", "utf8");
    expect(embedded).toBe(catalogModule(catalogFiles()));
  });

  test("a code named differently in two catalogs is refused", () => {
    const files = catalogFiles();
    const social = files.find((file) => file.name === "social.yaml")!;
    const renamed = {
      name: social.name,
      yaml: social.yaml.replace("name: Ocurre en", "name: Sucede en"),
    };
    const others = files.filter((file) => file !== social);
    expect(() => catalogModule([...others, renamed])).toThrow(
      /OCCURS_IN is named "Sucede en" here and "Ocurre en" in another catalog/,
    );
  });
});
