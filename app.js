import {createAccountSync} from "./account-sync.mjs";

const LS_DECK = "dutch-srs-deck";
const LS_REVIEW_LOG = "dutch-srs-review-log";
const LS_ACCOUNT_ID = "dutch-srs-account-id";
const DAILY_GOAL = 10;

let deck = [];
let publishedCoverage = null;
let supabaseClient = null;
let accountSync = null;
let accountUser = null;

const elements = {
  levelFilter: document.getElementById("levelFilter"),
  typeFilter: document.getElementById("typeFilter"),
  categoryFilter: document.getElementById("categoryFilter"),
  dueToday: document.getElementById("dueToday"),
  progressBar: document.getElementById("progressBar"),
  streak: document.getElementById("streak"),
  overviewPanel: document.getElementById("overview"),
  reviewPanel: document.getElementById("review"),
  managePanel: document.getElementById("manage"),
  overviewTotal: document.getElementById("overviewTotal"),
  overviewDue: document.getElementById("overviewDue"),
  levelCoverage: document.getElementById("levelCoverage"),
  typeCoverage: document.getElementById("typeCoverage"),
  categoryCoverage: document.getElementById("categoryCoverage"),
  reviewTitle: document.getElementById("reviewTitle"),
  cardContainer: document.getElementById("cardContainer"),
  buttons: document.getElementById("buttons"),
  accountStatus: document.getElementById("accountStatus"),
  accountButton: document.getElementById("accountButton"),
  addCardForm: document.getElementById("addCardForm"),
  importFile: document.getElementById("importFile"),
  exportBtn: document.getElementById("exportBtn"),
  exportOutput: document.getElementById("exportOutput"),
  notice: document.getElementById("appNotice")
};

function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T12:00:00`);
  date.setDate(date.getDate() + days);
  return localDate(date);
}

function sm2(card, rating) {
  const quality = [0, 3, 4, 5][rating];
  let {easeFactor = 2.5, repetitions = 0, interval = 0} = card;
  let nextInterval;

  if (quality < 3) {
    repetitions = 0;
    nextInterval = 1;
  } else {
    if (repetitions === 0) nextInterval = 1;
    else if (repetitions === 1) nextInterval = 6;
    else nextInterval = Math.max(1, Math.round(interval * easeFactor));
    repetitions += 1;
  }

  const adjustment = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
  easeFactor = Math.max(1.3, easeFactor + adjustment);

  return {
    easeFactor,
    repetitions,
    interval: nextInterval,
    dueDate: addDays(localDate(), nextInterval)
  };
}

function saveDeck() {
  localStorage.setItem(LS_DECK, JSON.stringify(deck));
}

function showNotice(message, isError = false) {
  elements.notice.textContent = message;
  elements.notice.hidden = !message;
  elements.notice.classList.toggle("error", isError);
}

function isCard(value) {
  return value && typeof value === "object" &&
    typeof value.id === "string" &&
    ["A1", "A2", "B1", "B2"].includes(value.level) &&
    ["vocab", "grammar"].includes(value.type) &&
    typeof value.prompt === "string" && value.prompt.trim() &&
    typeof value.answer === "string" && value.answer.trim();
}

function normalizeCardText(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
}

function cardMergeKey(card) {
  if (card.type === "vocab") {
    const target = normalizeCardText(card.targetDutch || card.prompt).replace(/^(de|het|een)\s+/, "");
    return target ? `vocab|${target}` : "";
  }
  return `grammar|${normalizeCardText(card.prompt)}|${normalizeCardText(card.answer)}`;
}

function addUniqueValues(existingValues, incomingValues) {
  const values = Array.isArray(existingValues) ? existingValues : [];
  const seen = new Set(values.map(value => normalizeCardText(value)));
  let changed = false;
  for (const value of incomingValues) {
    if (typeof value !== "string" || !value.trim() || seen.has(normalizeCardText(value))) continue;
    values.push(value);
    seen.add(normalizeCardText(value));
    changed = true;
  }
  return {values, changed};
}

function addCardExample(card, example) {
  if (!example || typeof example.sentence !== "string" || !example.sentence.trim() ||
      typeof example.translation !== "string" || !example.translation.trim()) return false;
  const sourceNoteId = typeof example.sourceNoteId === "string" ? example.sourceNoteId : "";
  const sameText = (sentence, translation) =>
    normalizeCardText(sentence) === normalizeCardText(example.sentence) &&
    normalizeCardText(translation) === normalizeCardText(example.translation);

  if (sameText(card.exampleSentence, card.exampleTranslation)) {
    let changed = false;
    for (const field of ["imageUrl", "audioUrl"]) {
      if (!card[field] && isNederlankiAsset(example[field], field === "imageUrl" ? "image" : "audio")) {
        card[field] = example[field];
        changed = true;
      }
    }
    const hasDistinctMedia = ["imageUrl", "audioUrl"].some(field => example[field] && card[field] && example[field] !== card[field]);
    if (!hasDistinctMedia || !sourceNoteId) return changed;
  }

  const examples = Array.isArray(card.additionalExamples) ? card.additionalExamples : [];
  const primaryNoteId = card.sourceNoteIds?.[0];
  const match = examples.find(item => sourceNoteId
    ? item.sourceNoteId === sourceNoteId
    : !item.sourceNoteId && sameText(item.sentence, item.translation));
  if (!match && sourceNoteId && sourceNoteId === primaryNoteId && sameText(card.exampleSentence, card.exampleTranslation)) {
    return false;
  }
  if (match) {
    let changed = false;
    for (const field of ["imageUrl", "audioUrl"]) {
      if (!match[field] && isNederlankiAsset(example[field], field === "imageUrl" ? "image" : "audio")) {
        match[field] = example[field];
        changed = true;
      }
    }
    return changed;
  }

  const next = {sentence: example.sentence, translation: example.translation};
  if (sourceNoteId) next.sourceNoteId = sourceNoteId;
  for (const [field, kind] of [["imageUrl", "image"], ["audioUrl", "audio"]]) {
    if (isNederlankiAsset(example[field], kind)) next[field] = example[field];
  }
  examples.push(next);
  card.additionalExamples = examples;
  return true;
}

function isNederlankiAsset(path, kind) {
  const extension = kind === "image" ? "(?:png|jpe?g)" : "mp3";
  return typeof path === "string" && new RegExp(`^assets/nederlanki/[a-zA-Z0-9._-]+\\.${extension}$`).test(path);
}

function mergeCardData(existing, incoming) {
  let changed = false;
  const existingProgress = Number(existing.repetitions || 0) * 1_000_000 + Number(existing.interval || 0);
  const incomingProgress = Number(incoming.repetitions || 0) * 1_000_000 + Number(incoming.interval || 0);
  if (incomingProgress > existingProgress) {
    for (const field of ["interval", "easeFactor", "repetitions", "dueDate"]) {
      if (incoming[field] !== undefined) existing[field] = incoming[field];
    }
    changed = true;
  }
  const levelOrder = ["A1", "A2", "B1", "B2"];
  if (levelOrder.indexOf(incoming.level) < levelOrder.indexOf(existing.level)) {
    existing.level = incoming.level;
    changed = true;
  }

  const categories = addUniqueValues(
    [existing.category, ...(Array.isArray(existing.relatedCategories) ? existing.relatedCategories : [])],
    [incoming.category, ...(Array.isArray(incoming.relatedCategories) ? incoming.relatedCategories : [])]
  ).values.filter(category => category !== "general vocabulary");
  if ((!existing.category || existing.category === "general vocabulary") && categories.length) {
    existing.category = categories[0];
    changed = true;
  }
  const relatedCategories = categories.filter(category => category !== existing.category);
  if (relatedCategories.length) {
    if (JSON.stringify(existing.relatedCategories || []) !== JSON.stringify(relatedCategories)) changed = true;
    existing.relatedCategories = relatedCategories;
  } else if (existing.relatedCategories) {
    delete existing.relatedCategories;
    changed = true;
  }

  for (const field of ["imageUrl", "audioUrl"]) {
    if (!existing[field] && isNederlankiAsset(incoming[field], field === "imageUrl" ? "image" : "audio")) {
      existing[field] = incoming[field];
      changed = true;
    }
  }
  if (typeof incoming.sourceReference === "string" && incoming.sourceReference.trim()) {
    const references = addUniqueValues([], [...String(existing.sourceReference || "").split("; "), incoming.sourceReference]);
    if (references.values.join("; ") !== existing.sourceReference) {
      existing.sourceReference = references.values.join("; ");
      changed = true;
    }
  }
  if (typeof incoming.note === "string" && incoming.note.trim()) {
    const notes = addUniqueValues([], [...String(existing.note || "").split("; "), incoming.note]);
    if (notes.values.join("; ") !== existing.note) {
      existing.note = notes.values.join("; ");
      changed = true;
    }
  }

  for (const field of ["sourceNoteIds", "moduleRefs", "sourceTerms"]) {
    const incomingValues = field === "sourceTerms"
      ? [incoming.sourceTerm, ...(Array.isArray(incoming.sourceTerms) ? incoming.sourceTerms : [])]
      : Array.isArray(incoming[field]) ? incoming[field] : [];
    const result = addUniqueValues(existing[field], incomingValues);
    if (result.changed) {
      existing[field] = result.values;
      changed = true;
    }
  }

  const meanings = addUniqueValues(existing.additionalMeanings, [
    ...(Array.isArray(incoming.additionalMeanings) ? incoming.additionalMeanings : []),
    ...(normalizeCardText(existing.answer) !== normalizeCardText(incoming.answer) ? [incoming.answer] : [])
  ]);
  if (meanings.changed) {
    existing.additionalMeanings = meanings.values.filter(value => normalizeCardText(value) !== normalizeCardText(existing.answer));
    changed = true;
  }

  const incomingExamples = [
    {sentence: incoming.exampleSentence, translation: incoming.exampleTranslation, imageUrl: incoming.imageUrl, audioUrl: incoming.audioUrl, sourceNoteId: incoming.sourceNoteIds?.[0]},
    ...(Array.isArray(incoming.additionalExamples) ? incoming.additionalExamples : [])
  ];
  for (const example of incomingExamples) {
    if (addCardExample(existing, example)) changed = true;
  }
  return changed;
}

function deduplicateCards(cards) {
  const merged = [];
  const byKey = new Map();
  for (const card of cards) {
    const key = cardMergeKey(card);
    const existing = key ? byKey.get(key) : undefined;
    if (!existing) {
      merged.push(card);
      if (key) byKey.set(key, card);
      continue;
    }
    mergeCardData(existing, card);
  }
  return merged;
}

async function fetchStarterDeck() {
  const response = await fetch("data/starter-deck.json");
  if (!response.ok) throw new Error("Starter deck request failed");
  const starterDeck = await response.json();
  if (!Array.isArray(starterDeck)) throw new Error("Starter deck must be a JSON array");
  return starterDeck.filter(isCard);
}

async function loadDeck() {
  const stored = localStorage.getItem(LS_DECK);
  if (stored !== null) {
    let savedDeck;
    try {
      savedDeck = JSON.parse(stored);
      if (!Array.isArray(savedDeck)) throw new Error("Saved deck must be a JSON array");
      const savedCount = savedDeck.length;
      savedDeck = deduplicateCards(savedDeck.filter(isCard));
      if (savedDeck.length !== savedCount) {
        deck = savedDeck;
        saveDeck();
      }
    } catch {
      showNotice("Saved deck data could not be read. Import a backup or clear this browser's saved app data.", true);
      return [];
    }

    try {
      const savedIds = new Set(savedDeck.map(card => card.id));
      const newCards = (await fetchStarterDeck()).filter(card => !savedIds.has(card.id));
      if (newCards.length) {
        deck = deduplicateCards([...savedDeck, ...newCards]);
        saveDeck();
      } else {
        deck = savedDeck;
      }
    } catch {
      deck = savedDeck;
    }
    return deck;
  }

  try {
    deck = await fetchStarterDeck();
    saveDeck();
    return deck;
  } catch {
    showNotice("The starter deck could not be loaded. Open this app through a local web server or GitHub Pages, or import a deck in Manage.", true);
    return [];
  }
}

function getFilteredDeck() {
  const level = elements.levelFilter.value;
  const type = elements.typeFilter.value;
  const category = elements.categoryFilter.value;
  return deck.filter(card =>
    (level === "All" || card.level === level) &&
    (type === "All" || card.type === type) &&
    (category === "All" || (category === "Uncategorized" ? !card.category : card.category === category || card.relatedCategories?.includes(category)))
  );
}

function getReviewDates() {
  try {
    const dates = JSON.parse(localStorage.getItem(LS_REVIEW_LOG) || "[]");
    return Array.isArray(dates) ? [...new Set(dates)].sort().reverse() : [];
  } catch {
    return [];
  }
}

function getStreak(dates) {
  const today = localDate();
  let expected = dates.includes(today) ? today : addDays(today, -1);
  let streak = 0;
  while (dates.includes(expected)) {
    streak += 1;
    expected = addDays(expected, -1);
  }
  return streak;
}

function renderStats() {
  const today = localDate();
  const visibleDeck = elements.reviewPanel.hidden ? deck : getFilteredDeck();
  const dueCount = visibleDeck.filter(card => !card.dueDate || card.dueDate <= today).length;
  const reviewDates = getReviewDates();
  const reviewedToday = reviewDates.includes(today) ? Number(localStorage.getItem(`dutch-srs-count-${today}`) || 0) : 0;
  elements.dueToday.textContent = String(dueCount);
  elements.progressBar.max = DAILY_GOAL;
  elements.progressBar.value = Math.min(reviewedToday, DAILY_GOAL);
  elements.streak.textContent = `${getStreak(reviewDates)} day streak`;
}

function getDueCount(cards = deck) {
  const today = localDate();
  return cards.filter(card => !card.dueDate || card.dueDate <= today).length;
}

function countBy(cards, getKey) {
  return cards.reduce((counts, card) => {
    const key = getKey(card);
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

function appendCoverageRows(container, entries, filterName) {
  container.replaceChildren();
  entries.forEach(([key, count, label = key]) => {
    const row = document.createElement(filterName ? "button" : "div");
    if (filterName) row.type = "button";
    row.className = filterName ? "coverage-row" : "coverage-row coverage-summary";
    if (filterName) row.setAttribute("aria-label", `Review ${label} cards (${count})`);

    appendText(row, "span", label, "coverage-label");
    const number = appendText(row, "span", String(count), "coverage-count");
    const track = document.createElement("span");
    track.className = "coverage-track";
    track.setAttribute("aria-hidden", "true");
    const fill = document.createElement("span");
    const total = publishedCoverage?.cardCount || deck.length;
    fill.style.width = `${count === 0 ? 0 : Math.max(8, Math.round(count / Math.max(1, total) * 100))}%`;
    track.append(fill);
    row.append(number, track);
    if (filterName) row.addEventListener("click", () => {
      elements.levelFilter.value = "All";
      elements.typeFilter.value = "All";
      elements.categoryFilter.value = "All";
      const filter = filterName === "category" ? elements.categoryFilter :
        filterName === "type" ? elements.typeFilter : elements.levelFilter;
      filter.value = key;
      setActivePanel("review");
      renderStats();
      renderReview();
    });
    container.append(row);
  });
}

function syncCategoryOptions() {
  const categoryFilter = elements.categoryFilter;
  const newCategory = document.getElementById("newCategory");
  const selectedFilter = categoryFilter.value;
  const selectedNew = newCategory.value;
  const knownCategories = [...new Set([
    ...Array.from(newCategory.options, option => option.value),
    ...deck.flatMap(card => [card.category, ...(Array.isArray(card.relatedCategories) ? card.relatedCategories : [])]).filter(Boolean)
  ])].sort((a, b) => a.localeCompare(b));
  const hasUncategorized = deck.some(card => !card.category);

  categoryFilter.replaceChildren(new Option("All topics", "All"));
  knownCategories.forEach(category => categoryFilter.add(new Option(category, category)));
  if (hasUncategorized) categoryFilter.add(new Option("Uncategorized", "Uncategorized"));
  categoryFilter.value = Array.from(categoryFilter.options).some(option => option.value === selectedFilter) ? selectedFilter : "All";

  newCategory.replaceChildren(...knownCategories.map(category => new Option(category, category)));
  newCategory.value = Array.from(newCategory.options).some(option => option.value === selectedNew) ? selectedNew : newCategory.options[0]?.value;
}

function renderOverview() {
  const levels = publishedCoverage?.levels || countBy(deck, card => card.level);
  const types = publishedCoverage?.types || countBy(deck, card => card.type);
  const categories = new Map();
  if (publishedCoverage) {
    Object.entries(publishedCoverage.categories).forEach(([category, count]) => categories.set(category, count));
  } else {
    deck.forEach(card => {
      const tags = [card.category || "Uncategorized", ...(Array.isArray(card.relatedCategories) ? card.relatedCategories : [])];
      [...new Set(tags)].forEach(category => categories.set(category, (categories.get(category) || 0) + 1));
    });
  }
  const levelOrder = ["A1", "A2", "B1", "B2", ...Object.keys(levels).filter(level => !["A1", "A2", "B1", "B2"].includes(level)).sort()];
  const typeOrder = ["vocab", "grammar", ...Object.keys(types).filter(type => !["vocab", "grammar"].includes(type)).sort()];
  const categoryOrder = [...categories.keys()].sort((a, b) => categories.get(b) - categories.get(a) || a.localeCompare(b));

  elements.overviewTotal.textContent = String(publishedCoverage?.cardCount || deck.length);
  elements.overviewDue.textContent = String(getDueCount());
  appendCoverageRows(elements.levelCoverage, levelOrder.map(level => [level, levels[level] || 0]), publishedCoverage ? null : "level");
  appendCoverageRows(elements.typeCoverage, typeOrder.map(type => [
    type,
    types[type] || 0,
    type === "vocab" ? "Vocabulary" : type === "grammar" ? "Grammar" : type
  ]), publishedCoverage ? null : "type");
  appendCoverageRows(elements.categoryCoverage, categoryOrder.map(category => [category, categories.get(category)]), publishedCoverage ? null : "category");
}

async function loadPublishedCoverage() {
  const response = await fetch("content/coverage-summary.json");
  if (!response.ok) throw new Error("Published collection coverage request failed");
  const coverage = await response.json();
  if (!coverage || !Number.isInteger(coverage.cardCount) ||
      !coverage.levels || !coverage.types || !coverage.categories) {
    throw new Error("Published collection coverage has an invalid format");
  }
  return coverage;
}

function appendText(parent, tag, text, className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

function showRatingButtons(card) {
  elements.buttons.replaceChildren();
  [["Again", 0], ["Hard", 1], ["Good", 2], ["Easy", 3]].forEach(([label, quality]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `btn btn-${String(label).toLowerCase()}`;
    button.textContent = label;
    button.addEventListener("click", () => rateCard(card, quality));
    elements.buttons.append(button);
  });
}

function appendCardMedia(parent, imageUrl, audioUrl) {
  if (imageUrl) {
    const image = document.createElement("img");
    image.className = "card-illustration";
    image.src = imageUrl;
    image.alt = "Vocabulary illustration";
    image.loading = "lazy";
    parent.append(image);
  }
  if (audioUrl) {
    const audio = document.createElement("audio");
    audio.className = "card-audio";
    audio.controls = true;
    audio.preload = "none";
    audio.setAttribute("aria-label", "Dutch pronunciation");
    const source = document.createElement("source");
    source.src = audioUrl;
    source.type = "audio/mpeg";
    audio.append(source);
    parent.append(audio);
  }
}

function revealCard(card, wasCorrect) {
  const contextualVocab = card.type === "vocab" && typeof card.targetDutch === "string";
  elements.cardContainer.replaceChildren();
  appendText(elements.cardContainer, "p", wasCorrect ? "Correct." : "Review the answer.", wasCorrect ? "answer-correct" : "answer-incorrect");
  appendCardMedia(elements.cardContainer, card.imageUrl, card.audioUrl);
  const completedSentence = contextualVocab && card.promptKind !== "meaning" ? card.prompt.replace("___", card.targetDutch) : "";
  const answerText = contextualVocab ? (card.promptKind === "meaning" ? card.targetDutch : completedSentence) : card.type === "vocab" ? card.prompt : card.answer;
  appendText(elements.cardContainer, "p", `Answer: ${answerText}`);
  if (card.type === "vocab" && card.answer) appendText(elements.cardContainer, "p", `Meaning: ${card.answer}`);
  if (Array.isArray(card.additionalMeanings) && card.additionalMeanings.length) {
    appendText(elements.cardContainer, "p", `Also means: ${card.additionalMeanings.join("; ")}`);
  }
  if (card.grammarNote) appendText(elements.cardContainer, "p", card.grammarNote);
  if (card.exampleSentence) appendText(elements.cardContainer, "p", card.exampleSentence);
  if (card.exampleTranslation) appendText(elements.cardContainer, "p", card.exampleTranslation);
  if (Array.isArray(card.additionalExamples) && card.additionalExamples.length) {
    const examples = document.createElement("details");
    examples.className = "additional-examples";
    const summary = document.createElement("summary");
    summary.textContent = `More source examples (${card.additionalExamples.length})`;
    examples.append(summary);
    card.additionalExamples.forEach(example => {
      appendText(examples, "p", example.sentence, "additional-example");
      appendText(examples, "p", example.translation, "example-translation");
      appendCardMedia(examples, example.imageUrl, example.audioUrl);
    });
    elements.cardContainer.append(examples);
  }
  if (card.explanation) appendText(elements.cardContainer, "p", card.explanation);
  if (card.note) appendText(elements.cardContainer, "p", card.note);
  showRatingButtons(card);
}

function renderReview() {
  const today = localDate();
  const card = getFilteredDeck().find(item => !item.dueDate || item.dueDate <= today);
  elements.buttons.replaceChildren();
  elements.cardContainer.replaceChildren();

  if (!card) {
    elements.reviewTitle.textContent = "Review";
    appendText(elements.cardContainer, "p", deck.length ? "No cards due in this selection." : "Your deck is empty. Add a card or import a deck in Manage.");
    return;
  }

  elements.reviewTitle.textContent = `${card.level} · ${card.type} · ${card.category || "Uncategorized"}`;

  if (card.type === "vocab") {
    const contextualVocab = typeof card.targetDutch === "string";
    const promptText = card.promptKind === "meaning"
      ? `Choose the Dutch word for: ${card.answer}`
      : contextualVocab
        ? `Complete the Dutch sentence: ${card.prompt}`
        : `Choose the Dutch word for: ${card.answer}`;
    appendText(
      elements.cardContainer,
      "p",
      promptText,
      "review-prompt"
    );
    appendCardMedia(elements.cardContainer, card.imageUrl, card.audioUrl);
    if (contextualVocab && card.hint) appendText(elements.cardContainer, "p", `Clue: ${card.hint}`);
    const choices = Array.isArray(card.options) ? [...new Set(card.options.filter(Boolean))] : [];
    const correctOption = contextualVocab ? card.targetDutch : card.prompt;
    if (!choices.some(option => option.toLocaleLowerCase() === correctOption.toLocaleLowerCase())) choices.push(correctOption);
    choices.sort(() => Math.random() - 0.5);
    const form = document.createElement("form");
    form.className = "choice-form";
    choices.forEach((choice, index) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "choice";
      input.value = String(index);
      input.required = true;
      label.append(input, document.createTextNode(` ${choice}`));
      form.append(label);
    });
    const reveal = document.createElement("button");
    reveal.type = "submit";
    reveal.textContent = "Check answer";
    form.append(reveal);
    form.addEventListener("submit", event => {
      event.preventDefault();
      const selected = form.querySelector("input[name=choice]:checked");
      revealCard(card, selected && choices[Number(selected.value)].toLocaleLowerCase() === correctOption.toLocaleLowerCase());
    });
    elements.cardContainer.append(form);
    return;
  }

  appendText(elements.cardContainer, "p", card.prompt, "review-prompt");
  const form = document.createElement("form");
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Your answer");
  input.placeholder = "Type your answer";
  input.required = true;
  const reveal = document.createElement("button");
  reveal.type = "submit";
  reveal.textContent = "Check answer";
  form.append(input, reveal);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const accepted = [card.answer, ...(Array.isArray(card.acceptedAnswers) ? card.acceptedAnswers : [])]
      .map(answer => answer.trim().toLocaleLowerCase());
    revealCard(card, accepted.includes(input.value.trim().toLocaleLowerCase()));
  });
  elements.cardContainer.append(form);
}

function rateCard(card, quality) {
  const index = deck.findIndex(item => item.id === card.id);
  if (index < 0) return;
  deck[index] = {...card, ...sm2(card, quality)};
  saveDeck();

  const today = localDate();
  const dates = getReviewDates();
  if (!dates.includes(today)) dates.push(today);
  localStorage.setItem(LS_REVIEW_LOG, JSON.stringify(dates));
  const countKey = `dutch-srs-count-${today}`;
  localStorage.setItem(countKey, String(Number(localStorage.getItem(countKey) || 0) + 1));
  if (accountUser && supabaseClient) {
    void accountSync.queueReview(accountUser, deck[index]).catch(error => {
      elements.accountStatus.textContent = "Account sync pending";
      showNotice(`Review saved on this device, but account sync failed: ${error.message}`, true);
    });
  }
  renderOverview();
  renderStats();
  renderReview();
}

function getLocalProgress() {
  return deck.filter(card => card.repetitions > 0 || card.interval > 0 || card.dueDate > localDate())
    .map(card => ({
      user_id: accountUser.id,
      card_id: card.id,
      repetitions: Number(card.repetitions || 0),
      interval_days: Number(card.interval || 0),
      ease_factor: Number(card.easeFactor || 2.5),
      due_date: card.dueDate || localDate()
    }));
}

function getLocalReviewActivity() {
  return getReviewDates().map(reviewDate => ({
    user_id: accountUser.id,
    review_date: reviewDate,
    review_count: Number(localStorage.getItem(`dutch-srs-count-${reviewDate}`) || 0)
  })).filter(item => item.review_count > 0);
}

async function loadRemoteProgress(user, shouldMigrateLocal) {
  await accountSync.loadProgress(user, shouldMigrateLocal);
  const name = user.user_metadata?.full_name || user.email || "your account";
  elements.accountStatus.textContent = `Synced to ${name}`;
  renderStats();
  renderReview();
}

function resetLocalProgress() {
  deck = deck.map(card => ({
    ...card,
    interval: 0,
    easeFactor: 2.5,
    repetitions: 0,
    dueDate: localDate()
  }));
  localStorage.removeItem(LS_REVIEW_LOG);
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith("dutch-srs-count-")) localStorage.removeItem(key);
  }
  saveDeck();
  renderStats();
  renderReview();
}

function loadSupabaseLibrary() {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
    script.onload = () => window.supabase?.createClient
      ? resolve()
      : reject(new Error("Supabase SDK loaded without its client API"));
    script.onerror = () => reject(new Error("Supabase SDK could not be loaded"));
    document.head.append(script);
  });
}

function updateAccountUI(user) {
  accountUser = user;
  if (!supabaseClient) {
    elements.accountStatus.textContent = "Progress saved in this browser";
    elements.accountButton.textContent = "Google sync not configured";
    elements.accountButton.disabled = true;
    return;
  }
  elements.accountButton.disabled = false;
  if (user) {
    const name = user.user_metadata?.full_name || user.email || "Signed in";
    elements.accountStatus.textContent = `Signed in as ${name}`;
    elements.accountButton.textContent = "Sign out";
  } else {
    elements.accountStatus.textContent = "Progress saved in this browser";
    elements.accountButton.textContent = "Continue with Google";
  }
}

async function connectAccount() {
  if (!supabaseClient) return;
  elements.accountButton.disabled = true;
  try {
    if (accountUser) {
      const {error} = await supabaseClient.auth.signOut();
      if (error) throw error;
      updateAccountUI(null);
      showNotice("Signed out. Your account progress remains saved in Supabase.");
      return;
    }
    const redirectTo = `${window.location.origin}${window.location.pathname}`;
    const {error} = await supabaseClient.auth.signInWithOAuth({
      provider: "google",
      options: {redirectTo}
    });
    if (error) throw error;
  } catch (error) {
    showNotice(`Account action failed: ${error.message}`, true);
  } finally {
    elements.accountButton.disabled = false;
  }
}

async function initializeAccounts() {
  const config = window.DUTCH_SRS_SUPABASE_CONFIG || {};
  if (!config.url || !config.anonKey) {
    updateAccountUI(null);
    return;
  }
  await loadSupabaseLibrary();

  supabaseClient = window.supabase.createClient(config.url, config.anonKey);
  accountSync = createAccountSync({
    client: supabaseClient,
    storage: localStorage,
    getDeck: () => deck,
    setDeck: value => { deck = value; },
    getToday: localDate,
    getReviewDates,
    saveDeck,
    createReviewId: () => crypto.randomUUID()
  });
  elements.accountButton.disabled = false;

  const {data, error} = await supabaseClient.auth.getSession();
  if (error) throw error;
  updateAccountUI(data.session?.user || null);
  if (accountUser) {
    const firstAccountLogin = localStorage.getItem(LS_ACCOUNT_ID) === null;
    await loadRemoteProgress(accountUser, firstAccountLogin);
  }

  supabaseClient.auth.onAuthStateChange((_event, session) => {
    const user = session?.user || null;
    const changedUser = user?.id !== accountUser?.id;
    updateAccountUI(user);
    if (user && changedUser) {
      window.setTimeout(() => {
        const shouldMigrateLocal = localStorage.getItem(LS_ACCOUNT_ID) === null;
        void loadRemoteProgress(user, shouldMigrateLocal).catch(error => {
          elements.accountStatus.textContent = "Account sync failed; local progress retained";
          showNotice(`Could not load account progress: ${error.message}`, true);
        });
      }, 0);
    } else if (!user && changedUser) {
      resetLocalProgress();
    }
  });
}

function setActivePanel(panel) {
  const panels = {
    overview: elements.overviewPanel,
    review: elements.reviewPanel,
    manage: elements.managePanel
  };
  if (!panels[panel]) return;
  Object.entries(panels).forEach(([name, element]) => {
    element.hidden = name !== panel;
  });
  document.querySelectorAll("[data-panel]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.panel === panel));
  });
  renderStats();
}

function addCard(event) {
  event.preventDefault();
  const form = elements.addCardForm;
  const value = id => form.elements[id].value.trim();
  const options = ["opt1", "opt2", "opt3", "opt4"].map(value).filter(Boolean);
  const card = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    level: value("newLevel"),
    type: value("newType"),
    prompt: value("newPrompt"),
    answer: value("newAnswer"),
    options,
    exampleSentence: value("example"),
    grammarNote: value("grammarNote"),
    note: value("belgTip"),
    category: value("newCategory"),
    interval: 0,
    easeFactor: 2.5,
    repetitions: 0,
    dueDate: localDate()
  };
  deck.push(card);
  saveDeck();
  form.reset();
  syncCategoryOptions();
  renderOverview();
  renderStats();
  renderReview();
  showNotice("Card added.");
}

function importDeck(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      const imported = Array.isArray(parsed) ? parsed : parsed.deck;
      if (!Array.isArray(imported)) throw new Error("Expected a JSON array of cards.");
      const valid = imported.filter(isCard);
      if (!valid.length) throw new Error("No valid cards found. Each card needs id, level, type, prompt, and answer.");
      const cardsById = new Map(deck.map(card => [card.id, card]));
      let added = 0;
      let enriched = 0;
      let duplicates = 0;
      for (const card of valid) {
        const existing = cardsById.get(card.id);
        if (existing) {
          duplicates += 1;
          if (mergeCardData(existing, card)) enriched += 1;
          continue;
        }
        deck.push(card);
        cardsById.set(card.id, card);
        added += 1;
      }
      const beforeDeduplication = deck.length;
      deck = deduplicateCards(deck);
      const mergedTargets = beforeDeduplication - deck.length;
      saveDeck();
      syncCategoryOptions();
      renderOverview();
      renderStats();
      renderReview();
      showNotice(`Added ${added} cards; enriched ${enriched} existing cards; merged ${mergedTargets} duplicate targets; ignored ${duplicates} duplicate IDs and ${imported.length - valid.length} invalid cards.`);
    } catch (error) {
      showNotice(error.message || "Could not read that JSON file.", true);
    }
    elements.importFile.value = "";
  };
  reader.readAsText(file);
}

function exportDeck() {
  const json = JSON.stringify(deck, null, 2);
  elements.exportOutput.textContent = json;
  const url = URL.createObjectURL(new Blob([json], {type: "application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "dutch-srs-backup.json";
  link.click();
  URL.revokeObjectURL(url);
}

async function init() {
  deck = await loadDeck();
  try {
    publishedCoverage = await loadPublishedCoverage();
  } catch {
    showNotice("Published collection totals could not be loaded. The overview is showing only cards saved in this browser.", true);
  }
  syncCategoryOptions();
  renderOverview();
  renderStats();
  renderReview();
  elements.accountButton.addEventListener("click", connectAccount);
  try {
    await initializeAccounts();
  } catch (error) {
    elements.accountStatus.textContent = "Account service unavailable";
    elements.accountButton.textContent = "Account service unavailable";
    elements.accountButton.disabled = true;
    showNotice(`Account sync could not start: ${error.message}`, true);
  }

  [elements.levelFilter, elements.typeFilter, elements.categoryFilter].forEach(filter => {
    filter.addEventListener("change", () => {
      renderStats();
      renderReview();
    });
  });
  document.querySelectorAll("[data-panel]").forEach(button => {
    button.addEventListener("click", () => setActivePanel(button.dataset.panel));
  });
  elements.addCardForm.addEventListener("submit", addCard);
  elements.importFile.addEventListener("change", event => {
    if (event.target.files[0]) importDeck(event.target.files[0]);
  });
  elements.exportBtn.addEventListener("click", exportDeck);
}

document.addEventListener("DOMContentLoaded", init);