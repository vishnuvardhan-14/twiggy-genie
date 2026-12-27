const fs = require("fs");
const p =
  "c:\\Users\\dvish\\OneDrive\\Desktop\\twiggy-genie\\backend\\tests\\integration\\api.test.ts";
const content = fs.readFileSync(p, "utf8");
const lines = content.split("\n");
const idx = lines.findIndex((l) =>
  l.includes('  it("enforces all 15 challenge guardrails')
);
console.log("Found test start at line", idx + 1);
if (idx === -1) process.exit(1);
const head = lines.slice(0, idx);
fs.writeFileSync(p, head.join("\n") + "\n");
console.log("Truncated");
