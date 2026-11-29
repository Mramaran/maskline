import { expect, test } from "vitest";
import { maxTotalCharsFor, pickModels, type FreeModel } from "./_route";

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

test("models whose input limit is below the conversation size are left out", () => {
  expect(pickModels([{ id: "small", quality: 5, tasks: ["chat"], maxInputChars: 100 }, { id: "big", quality: 1, tasks: ["chat"] }], null, 500).models).toEqual(["big"]);
  expect(pickModels([{ id: "small", quality: 5, tasks: ["chat"], maxInputChars: 100 }, { id: "big", quality: 1, tasks: ["chat"] }], null).models).toEqual(["small", "big"]);
});
test("the conversation limit is the second-largest model input limit", () => {
  expect(maxTotalCharsFor([{ id: "a", quality: 1, tasks: [], maxInputChars: 120000 }, { id: "b", quality: 1, tasks: [] }, { id: "c", quality: 1, tasks: [], maxInputChars: 60000 }])).toBe(120000);
  expect(maxTotalCharsFor([{ id: "a", quality: 1, tasks: [] }])).toBe(250000);
  expect(maxTotalCharsFor([{ id: "a", quality: 1, tasks: [] }, { id: "b", quality: 1, tasks: [] }])).toBe(250000);
  expect(maxTotalCharsFor([{ id: "a", quality: 1, tasks: [], maxInputChars: 900000 }, { id: "b", quality: 1, tasks: [], maxInputChars: 800000 }])).toBe(250000);
});

const withFiles: FreeModel[] = [
  { id: "lightning", quality: 3, tasks: ["extraction"] },
  { id: "ernie", quality: 3, tasks: ["chat"], attachments: true },
  { id: "ultra", quality: 5, tasks: ["extraction"], attachments: true },
  { id: "super", quality: 4, tasks: ["extraction"], attachments: true, maxInputChars: 5000 },
];
test("a file conversation goes only to models marked for attachments, best first", () => {
  expect(pickModels(withFiles, null, 3000, true)).toEqual({ task: null, difficulty: null, classifier: "file", models: ["ultra", "super", "ernie"] });
  expect(pickModels(withFiles, null, 6000, true).models).toEqual(["ultra", "ernie"]);
  expect(pickModels(withFiles, { task: "extraction", difficulty: 3 }, 3000, false).models).toEqual(["lightning", "super", "ultra"]);
});
test("with no model marked for attachments, a file conversation uses the default route", () => {
  const r = pickModels(withFiles.map(({ attachments, ...m }) => m), null, 3000, true);
  expect(r).toMatchObject({ classifier: "default", models: ["ultra", "super", "lightning"] });
});
test("the shipped table marks nemotron-3-ultra, nemotron-3.5-super-vl and ernie for attachments", async () => {
  const shipped = (await import("./free-models.json")).default.models as FreeModel[];
  expect(shipped.filter((m) => m.attachments).map((m) => m.id)).toEqual([
    "nvidia/nemotron-3-ultra-550b-a55b:free",
    "nvidia/nemotron-3.5-super-vl:free",
    "baidu/ernie-5.5-flash-preview:free",
  ]);
});
