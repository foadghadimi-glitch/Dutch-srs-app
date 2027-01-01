import {readFile} from "node:fs/promises";

export const CATEGORIES = new Set([
  "work", "grocery", "food", "transport", "daily routine", "social",
  "healthcare", "housing", "public services", "animals", "nature",
  "education", "clothing", "general vocabulary"
]);
export const LEVELS = new Set(["A1", "A2", "B1", "B2"]);
export const TYPES = new Set(["vocab", "grammar"]);
export const REQUIRED_FIELDS = [
  "id", "level", "type", "category", "topic", "objective", "prompt",
  "answer", "exampleSentence", "exampleTranslation", "grammarNote", "note",
  "sourceReference", "interval", "easeFactor", "repetitions", "dueDate"
];

export function normalize(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function todayLocal() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

export function exactCardKey(card) {
  const target = card.type === "vocab" ? (card.targetDutch || card.prompt) : card.answer;
  return [card.type, card.level, normalize(card.prompt), normalize(target)].join("|");
}

export function conceptKey(card) {
  const key = card.targetKey
    ? normalize(card.targetKey)
    : card.type === "vocab"
      ? `${normalize(card.targetDutch || card.prompt)}|${normalize(card.answer)}`
      : `${normalize(card.prompt)}|${normalize(card.answer)}`;
  return `${card.type}|${card.level}|${key}`;
}

function checkCard(card, label, strict, moduleIds, errors) {
  if (!card || typeof card !== "object" || Array.isArray(card)) {
    errors.push(`${label}: card must be an object`);
    return;
  }

  for (const field of REQUIRED_FIELDS) {
    if (!(field in card)) errors.push(`${label}: missing field ${field}`);
  }
  if (typeof card.id !== "string" || !card.id.trim()) errors.push(`${label}: id must be a non-empty string`);
  if (!LEVELS.has(card.level)) errors.push(`${label}: invalid level ${card.level}`);
  if (!TYPES.has(card.type)) errors.push(`${label}: invalid type ${card.type}`);
  if (!CATEGORIES.has(card.category)) errors.push(`${label}: invalid category ${card.category}`);

  for (const field of ["topic", "objective", "prompt", "answer", "exampleSentence", "exampleTranslation", "grammarNote", "note", "sourceReference"]) {
    if (typeof card[field] !== "string") errors.push(`${label}: ${field} must be a string`);
  }
  for (const field of ["imageUrl", "audioUrl"]) {
    const extension = field === "imageUrl" ? "(?:png|jpe?g)" : "mp3";
    if (card[field] != null && (typeof card[field] !== "string" || !new RegExp(`^assets/nederlanki/[a-zA-Z0-9._-]+\\.${extension}$`).test(card[field]))) {
      errors.push(`${label}: ${field} must be a local Nederlanki asset path`);
    }
  }
  if (card.relatedCategories !== undefined && (!Array.isArray(card.relatedCategories) ||
      card.relatedCategories.some(category => !CATEGORIES.has(category) || category === card.category))) {
    errors.push(`${label}: relatedCategories must contain valid categories other than the primary category`);
  }
  if (card.additionalMeanings !== undefined && (!Array.isArray(card.additionalMeanings) ||
      card.additionalMeanings.some(meaning => typeof meaning !== "string" || !meaning.trim()))) {
    errors.push(`${label}: additionalMeanings must contain non-empty strings`);
  }
  if (card.additionalExamples !== undefined && (!Array.isArray(card.additionalExamples) || card.additionalExamples.some(example =>
    !example || typeof example.sentence !== "string" || typeof example.translation !== "string" ||
    (example.meaning !== undefined && typeof example.meaning !== "string") ||
    (example.imageUrl != null && (typeof example.imageUrl !== "string" || !/^assets\/nederlanki\/[a-zA-Z0-9._-]+\.(?:png|jpe?g)$/.test(example.imageUrl))) ||
    (example.audioUrl != null && (typeof example.audioUrl !== "string" || !/^assets\/nederlanki\/[a-zA-Z0-9._-]+\.mp3$/.test(example.audioUrl)))
  ))) errors.push(`${label}: additionalExamples must contain sentences and local media paths`);
  if (!String(card.prompt || "").trim()) errors.push(`${label}: prompt is empty`);
  if (!String(card.answer || "").trim()) errors.push(`${label}: answer is empty`);
  if (!Number.isInteger(card.interval) || card.interval < 0) errors.push(`${label}: interval must be a non-negative integer`);
  if (typeof card.easeFactor !== "number" || card.easeFactor < 1.3) errors.push(`${label}: invalid easeFactor`);
  if (!Number.isInteger(card.repetitions) || card.repetitions < 0) errors.push(`${label}: repetitions must be a non-negative integer`);
  if (typeof card.dueDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(card.dueDate)) errors.push(`${label}: dueDate must use YYYY-MM-DD`);
  if (card.promptKind !== undefined && card.promptKind !== "meaning") errors.push(`${label}: promptKind must be meaning when provided`);
  if (card.promptKind === "meaning" && (card.type !== "vocab" || typeof card.targetDutch !== "string")) {
    errors.push(`${label}: meaning prompts require a Dutch vocabulary target`);
  }

  if (strict) {
    if (typeof card.targetKey !== "string" || !normalize(card.targetKey)) errors.push(`${label}: new cards require targetKey`);
    if (!Array.isArray(card.moduleRefs) || card.moduleRefs.length === 0) {
      errors.push(`${label}: new cards require at least one moduleRef`);
    } else {
      for (const moduleRef of card.moduleRefs) {
        if (!moduleIds.has(moduleRef)) errors.push(`${label}: unknown moduleRef ${moduleRef}`);
      }
    }
    if (card.interval !== 0 || card.easeFactor !== 2.5 || card.repetitions !== 0) {
      errors.push(`${label}: new cards must start with interval 0, easeFactor 2.5, repetitions 0`);
    }
    if (typeof card.sourceReference !== "string" || !card.sourceReference.trim()) errors.push(`${label}: sourceReference is required`);
    if (typeof card.dueDate === "string" && card.dueDate <= todayLocal()) errors.push(`${label}: new-card dueDate must be after today`);
  }

  const blankCount = (String(card.prompt || "").match(/___/g) || []).length;
  if (card.type === "grammar") {
    if (blankCount !== 1) errors.push(`${label}: grammar prompt must contain exactly one ___ blank`);
  } else {
    const contextual = typeof card.targetDutch === "string" && card.targetDutch.trim();
    if (strict && !contextual) errors.push(`${label}: new vocabulary cards must use targetDutch and a contextual cloze`);
    if (strict && blankCount !== 1) errors.push(`${label}: new vocabulary prompt must contain exactly one ___ blank`);
    if (!strict && blankCount > 0 && !contextual) errors.push(`${label}: cloze vocabulary card needs targetDutch`);
    const choices = card.options;
    if (!Array.isArray(choices) || choices.length !== 4) {
      errors.push(`${label}: vocabulary card must have exactly four options`);
    } else {
      const normalizedChoices = choices.map(normalize);
      if (new Set(normalizedChoices).size !== 4 || normalizedChoices.includes("")) errors.push(`${label}: vocabulary options must be four distinct non-empty choices`);
      const correct = contextual ? card.targetDutch : card.prompt;
      if (!normalizedChoices.includes(normalize(correct))) errors.push(`${label}: options must include the correct Dutch target`);
    }
  }

  if (strict && (!String(card.exampleSentence || "").trim() || !String(card.exampleTranslation || "").trim())) {
    errors.push(`${label}: new cards require a Dutch example and its English translation`);
  }
}

export function validateDeck(cards, {strictIds = new Set(), moduleIds = new Set()} = {}) {
  const errors = [];
  if (!Array.isArray(cards)) return ["deck must be a JSON array"];

  const allIds = new Map();
  const exactKeys = new Map();
  const concepts = new Map();
  const idsInDeck = new Set(cards.map(card => card?.id).filter(id => typeof id === "string"));

  cards.forEach((card, index) => {
    const label = `card ${index + 1}${card?.id ? ` (${card.id})` : ""}`;
    checkCard(card, label, strictIds.has(card?.id), moduleIds, errors);
    if (!card || typeof card !== "object") return;

    if (allIds.has(card.id)) errors.push(`${label}: duplicate id; first used by card ${allIds.get(card.id)}`);
    else allIds.set(card.id, index + 1);

    const exact = exactCardKey(card);
    if (exactKeys.has(exact)) errors.push(`${label}: duplicate card content; matches ${exactKeys.get(exact)}`);
    else exactKeys.set(exact, label);

    const concept = conceptKey(card);
    const earlier = concepts.get(concept);
    if (earlier && card.variantOf !== earlier.id) {
      errors.push(`${label}: repeated targetKey/concept; add a purposeful variantOf reference or author a different target`);
    } else if (!earlier) {
      concepts.set(concept, card);
    }

    if (card.variantOf && !idsInDeck.has(card.variantOf)) errors.push(`${label}: variantOf references unknown id ${card.variantOf}`);
  });

  return errors;
}
