const LS_DECK = "dutch-srs-deck";
const LS_REVIEW_LOG = "dutch-srs-review-log";
const DAILY_GOAL = 10;

let deck = [];

const elements = {
  levelFilter: document.getElementById("levelFilter"),
  typeFilter: document.getElementById("typeFilter"),
  categoryFilter: document.getElementById("categoryFilter"),
  dueToday: document.getElementById("dueToday"),
  progressBar: document.getElementById("progressBar"),
  streak: document.getElementById("streak"),
  reviewPanel: document.getElementById("review"),
  managePanel: document.getElementById("manage"),
  reviewTitle: document.getElementById("reviewTitle"),
  cardContainer: document.getElementById("cardContainer"),
  buttons: document.getElementById("buttons"),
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
      savedDeck = savedDeck.filter(isCard);
    } catch {
      showNotice("Saved deck data could not be read. Import a backup or clear this browser's saved app data.", true);
      return [];
    }

    try {
      const savedIds = new Set(savedDeck.map(card => card.id));
      const newCards = (await fetchStarterDeck()).filter(card => !savedIds.has(card.id));
      if (newCards.length) {
        deck = [...savedDeck, ...newCards];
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
    (category === "All" || card.category === category)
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
  const dueCount = getFilteredDeck().filter(card => !card.dueDate || card.dueDate <= today).length;
  const reviewDates = getReviewDates();
  const reviewedToday = reviewDates.includes(today) ? Number(localStorage.getItem(`dutch-srs-count-${today}`) || 0) : 0;
  elements.dueToday.textContent = String(dueCount);
  elements.progressBar.max = DAILY_GOAL;
  elements.progressBar.value = Math.min(reviewedToday, DAILY_GOAL);
  elements.streak.textContent = `Streak: ${getStreak(reviewDates)}`;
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

function revealCard(card, wasCorrect) {
  const contextualVocab = card.type === "vocab" && typeof card.targetDutch === "string";
  elements.cardContainer.replaceChildren();
  appendText(elements.cardContainer, "p", wasCorrect ? "Correct." : "Review the answer.", wasCorrect ? "answer-correct" : "answer-incorrect");
  const completedSentence = contextualVocab ? card.prompt.replace("___", card.targetDutch) : "";
  appendText(elements.cardContainer, "p", `Answer: ${contextualVocab ? completedSentence : card.type === "vocab" ? card.prompt : card.answer}`);
  if (card.type === "vocab" && card.answer) appendText(elements.cardContainer, "p", `Meaning: ${card.answer}`);
  if (card.grammarNote) appendText(elements.cardContainer, "p", card.grammarNote);
  if (card.exampleSentence) appendText(elements.cardContainer, "p", card.exampleSentence);
  if (card.exampleTranslation) appendText(elements.cardContainer, "p", card.exampleTranslation);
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
    appendText(
      elements.cardContainer,
      "p",
      contextualVocab ? `Complete the Dutch sentence: ${card.prompt}` : `Choose the Dutch word for: ${card.answer}`,
      "review-prompt"
    );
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
  renderStats();
  renderReview();
}

function setActivePanel(panel) {
  const manage = panel === "manage";
  elements.reviewPanel.hidden = manage;
  elements.managePanel.hidden = !manage;
  document.querySelectorAll("[data-panel]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.panel === panel));
  });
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
      const ids = new Set(deck.map(card => card.id));
      const unique = valid.filter(card => !ids.has(card.id));
      deck.push(...unique);
      saveDeck();
      renderStats();
      renderReview();
      showNotice(`Imported ${unique.length} cards; skipped ${imported.length - unique.length} invalid or duplicate cards.`);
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
  renderStats();
  renderReview();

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