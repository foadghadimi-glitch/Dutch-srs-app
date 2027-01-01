import {readdir, writeFile} from "node:fs/promises";
import {resolve, dirname, relative} from "node:path";
import {fileURLToPath} from "node:url";
import {readJson, validateDeck} from "./content-utils.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
function option(name, fallback) {
  const index = args.indexOf(name);
  return index < 0 ? fallback : args[index + 1];
}

const targetOption = option("--target", null);
const target = targetOption === null ? null : Number(targetOption);
const output = resolve(ROOT, option("--output", "data/starter-deck-2000-candidate.json"));
const coverageOutput = resolve(ROOT, option("--coverage-output", "content/coverage-summary.json"));
const basePath = resolve(ROOT, "data/starter-deck.json");
const batchDir = resolve(ROOT, "content/batches");
const mapPath = resolve(ROOT, "content/course-map.json");

if (target !== null && (!Number.isInteger(target) || target < 1)) {
  console.error("--target must be a positive integer");
  process.exit(2);
}

try {
  const base = await readJson(basePath);
  const courseMap = await readJson(mapPath);
  const files = (await readdir(batchDir)).filter(name => name.endsWith(".json")).sort();
  const batches = [];
  for (const file of files) {
    const batch = await readJson(resolve(batchDir, file));
    if (!Array.isArray(batch)) throw new Error(`${file} must contain a JSON array`);
    batches.push(...batch);
  }

  const newIds = new Set(batches.map(card => card?.id).filter(Boolean));
  const errors = validateDeck([...base, ...batches], {
    strictIds: newIds,
    moduleIds: new Set(courseMap.modules.map(module => module.id))
  });
  if (errors.length) {
    console.error(`Candidate validation failed (${errors.length} issue${errors.length === 1 ? "" : "s"}):`);
    errors.forEach(error => console.error(`- ${error}`));
    process.exit(1);
  }

  const candidate = [...base, ...batches];
  if (target !== null && candidate.length !== target) {
    console.error(`Candidate not written: have ${candidate.length} cards; target is ${target}; ${Math.max(0, target - candidate.length)} more required.`);
    process.exit(1);
  }

  const levels = Object.fromEntries(["A1", "A2", "B1", "B2"].map(level => [level, candidate.filter(card => card.level === level).length]));
  const types = Object.fromEntries(["vocab", "grammar"].map(type => [type, candidate.filter(card => card.type === type).length]));
  const categories = {};
  candidate.forEach(card => {
    const tags = new Set([card.category || "Uncategorized", ...(Array.isArray(card.relatedCategories) ? card.relatedCategories : [])]);
    tags.forEach(category => {
      categories[category] = (categories[category] || 0) + 1;
    });
  });
  const coverage = {
    cardCount: candidate.length,
    levels,
    types,
    categories: Object.fromEntries(Object.entries(categories).sort(([a], [b]) => a.localeCompare(b)))
  };

  await writeFile(output, `${JSON.stringify(candidate, null, 2)}\n`, "utf8");
  await writeFile(coverageOutput, `${JSON.stringify(coverage, null, 2)}\n`, "utf8");
  console.log(`Wrote ${candidate.length} validated cards to ${relative(ROOT, output)}.`);
  console.log(`Wrote published-collection coverage to ${relative(ROOT, coverageOutput)}.`);
  console.log(`Added ${batches.length} batch cards; base deck (${base.length} cards) was not modified.`);
  console.log(`By level: ${JSON.stringify(levels)}`);
  console.log(`By type: ${JSON.stringify(types)}`);
  console.log(`By category: ${JSON.stringify(coverage.categories)}`);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
