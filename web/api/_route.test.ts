import { expect, test } from "vitest";
import { pickModels, type FreeModel } from "./_route";

const table: FreeModel[] = [
  { id: "small:free", quality: 2, tasks: ["chat", "rewrite"] },
  { id: "mid:free", quality: 3, tasks: ["chat", "rewrite", "extraction"] },
  { id: "big:free", quality: 5, tasks: ["chat", "reasoning", "code"] },
  { id: "coder:free", quality: 4, tasks: ["code"] },
];
test("default route is best quality first", () => {
  expect(pickModels(table, null)).toEqual({ task: null, difficulty: null, classifier: "default", models: ["big:free", "coder:free", "mid:free"] });
});
test("easy rewrite prefers a small rewrite model", () => {
  expect(pickModels(table, { task: "rewrite", difficulty: 2 }).models).toEqual(["small:free", "mid:free"]);
});
test("hard code prefers code models nearest the difficulty", () => {
  expect(pickModels(table, { task: "code", difficulty: 4 }).models).toEqual(["coder:free", "big:free"]);
});
test("a task no model lists falls back to the whole table", () => {
  expect(pickModels(table.filter(m => m.id !== "big:free"), { task: "reasoning", difficulty: 5 }).models).toEqual(["coder:free", "mid:free", "small:free"]);
});
test("empty table gives no models", () => { expect(pickModels([], null).models).toEqual([]); });
