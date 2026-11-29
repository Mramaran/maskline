// Local check: do the amounts in files stay visible after masking, and do long numbers stay hidden?
// Runs the page's own extraction and masking. Sends nothing and prints counts only, never the file's text.
// Run from web/: pnpm exec tsx scripts/check-amounts.ts FILE...
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { findLeaks } from "../shared/leakCheck";
import { amountRanges } from "../src/lib/amounts";
import { extractFile } from "../src/lib/extract";
import { createMasker } from "../src/lib/masker";
import { maskFile } from "../src/lib/maskFile";

const paths = process.argv.slice(2);
if (paths.length === 0) {
  console.error("Usage: pnpm exec tsx scripts/check-amounts.ts FILE...");
  process.exit(1);
}

let failed = false;
for (const path of paths) {
  const name = basename(path);
  const { text } = await extractFile(new File([readFileSync(path)], name));
  const { maskedText } = await maskFile(await createMasker({}), { name, text });
  const before = text.split("\n");
  const after = maskedText.split("\n");
  if (before.length !== after.length) {
    console.log(`${name}\tERROR: ${before.length} lines before masking, ${after.length} after`);
    failed = true;
    continue;
  }
  let amounts = 0;
  let visible = 0;
  before.forEach((line, i) => {
    // Every amount ends its line, or is followed only by the next amount, so positions are counted from the end.
    for (const r of amountRanges(line)) {
      amounts++;
      const fromEnd = line.length - r.start;
      const shown = after[i].slice(after[i].length - fromEnd, after[i].length - (line.length - r.end));
      if (fromEnd <= after[i].length && shown === line.slice(r.start, r.end)) visible++;
    }
  });
  const long = [...new Set(text.match(/\d{9,}/g) ?? [])];
  const longVisible = long.filter((n) => maskedText.includes(n)).length;
  const leaks = findLeaks(maskedText).length;
  console.log(`${name}\tamounts ${visible} of ${amounts} visible\tnumbers of 9+ digits ${longVisible} of ${long.length} visible\tleaks ${leaks}`);
  if (visible < amounts || longVisible > 0 || leaks > 0) failed = true;
}
process.exit(failed ? 1 : 0);
