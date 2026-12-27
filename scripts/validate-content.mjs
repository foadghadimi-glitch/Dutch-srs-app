import {readdir} from "node:fs/promises";
import {resolve, dirname, relative} from "node:path";
import {fileURLToPath} from "node:url";
import {readJson, validateDeck} from "./content-utils.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const batchArg = process.argv[2];
if (!batchArg) {
  console.error("Usage: node scripts/validate-content.mjs content/batches/<batch>.json");
  process.exit(2);
}

const batchPath = resolve(ROOT, batchArg);
const basePath = resolve(ROOT, "data/starter-deck.json");
const batchDir = resolve(ROOT, "content/batches");
const mapPath = resolve(ROOT, "content/course-map.json");

try {
  const base = await readJson(basePath);
  const batch = await readJson(batchPath);
  const courseMap = await readJson(mapPath);
  if (!Array.isArray(batch)) throw new Error("Batch must be a JSON array");
  const otherFiles = (await readdir(batchDir)).filter(name => name.endsWith(".json") && resolve(batchDir, name) !== batchPath).sort();
  const otherBatches = [];
  for (const file of otherFiles) {
    const content = await readJson(resolve(batchDir, file));
    if (!Array.isArray(content)) throw new Error(`${file} must contain a JSON array`);
    otherBatches.push(...content);
  }

  const strictIds = new Set(batch.map(card => card?.id).filter(Boolean));
  const allCards = [...base, ...otherBatches, ...batch];
  const errors = validateDeck(allCards, {
    strictIds,
    moduleIds: new Set(courseMap.modules.map(module => module.id))
  });

  if (errors.length) {
    console.error(`Validation failed for ${relative(ROOT, batchPath)} (${errors.length} issue${errors.length === 1 ? "" : "s"}):`);
    errors.forEach(error => console.error(`- ${error}`));
    process.exit(1);
  }

  console.log(`Validated ${batch.length} new cards from ${relative(ROOT, batchPath)} against ${base.length} base and ${otherBatches.length} other batch cards.`);
  console.log("No schema, ID, exact-content, or unmarked target duplicates found.");
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
