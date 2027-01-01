import assert from "node:assert/strict";
import test from "node:test";
import {createAccountSync} from "../account-sync.mjs";

const today = "2027-01-02";
const userA = {id: "user-a"};
const userB = {id: "user-b"};

function createStorage(initial = {}) {
  const storage = {...initial};
  storage.getItem = key => Object.hasOwn(storage, key) ? storage[key] : null;
  storage.setItem = (key, value) => { storage[key] = String(value); };
  storage.removeItem = key => { delete storage[key]; };
  return storage;
}

function createMockSupabase(userId, database = {card_progress: [], review_activity: [], review_events: []}) {
  const calls = [];
  let nextRpcError = null;

  function from(table) {
    return {
      select() {
        return Promise.resolve({
          data: database[table].filter(row => row.user_id === userId),
          error: null
        });
      },
      async upsert(rows, options) {
        calls.push({type: "upsert", table, rows, options});
        if (rows.some(row => row.user_id !== userId)) {
          return {error: new Error("Row-level security rejected another user's data")};
        }
        for (const row of rows) {
          const existingIndex = database[table].findIndex(existing =>
            existing.user_id === userId &&
            (table === "card_progress"
              ? existing.card_id === row.card_id
              : existing.review_date === row.review_date)
          );
          if (existingIndex < 0) database[table].push({...row});
          else if (!options?.ignoreDuplicates) database[table][existingIndex] = {...row};
        }
        return {error: null};
      }
    };
  }

  async function rpc(name, args) {
    calls.push({type: "rpc", name, args});
    if (nextRpcError) {
      const error = nextRpcError;
      nextRpcError = null;
      return {error};
    }
    if (name !== "record_card_review") return {error: new Error(`Unexpected RPC: ${name}`)};
    const alreadyRecorded = database.review_events.some(row =>
      row.user_id === userId && row.review_id === args.p_review_id
    );
    if (alreadyRecorded) return {error: null};

    database.review_events.push({
      user_id: userId,
      review_id: args.p_review_id,
      card_id: args.p_card_id,
      review_date: args.p_review_date
    });
    const progress = {
      user_id: userId,
      card_id: args.p_card_id,
      repetitions: args.p_repetitions,
      interval_days: args.p_interval_days,
      ease_factor: args.p_ease_factor,
      due_date: args.p_due_date
    };
    const progressIndex = database.card_progress.findIndex(row =>
      row.user_id === userId && row.card_id === args.p_card_id
    );
    if (progressIndex < 0) database.card_progress.push(progress);
    else database.card_progress[progressIndex] = progress;

    const activity = database.review_activity.find(row =>
      row.user_id === userId && row.review_date === args.p_review_date
    );
    if (activity) activity.review_count += 1;
    else database.review_activity.push({
      user_id: userId,
      review_date: args.p_review_date,
      review_count: 1
    });
    return {error: null};
  }

  return {
    client: {from, rpc},
    database,
    calls,
    failNextRpc(error = new Error("temporary network failure")) {
      nextRpcError = error;
    }
  };
}

function createHarness({userId = userA.id, deck = [], storage = createStorage(), database} = {}) {
  let currentDeck = deck.map(card => ({...card}));
  let saveCount = 0;
  const supabase = createMockSupabase(userId, database);
  const accountSync = createAccountSync({
    client: supabase.client,
    storage,
    getDeck: () => currentDeck,
    setDeck: value => { currentDeck = value; },
    getToday: () => today,
    getReviewDates: () => JSON.parse(storage.getItem("dutch-srs-review-log") || "[]"),
    saveDeck: () => { saveCount += 1; },
    createReviewId: () => "review-test-1"
  });
  return {
    accountSync,
    storage,
    supabase,
    get deck() { return currentDeck; },
    get saveCount() { return saveCount; }
  };
}

test("first account login migrates local progress and activity, then restores them from the cloud", async () => {
  const initialDeck = [
    {id: "card-1", repetitions: 2, interval: 6, easeFactor: 2.6, dueDate: "2027-01-08"},
    {id: "card-2", repetitions: 0, interval: 0, easeFactor: 2.5, dueDate: today}
  ];
  const storage = createStorage({
    "dutch-srs-review-log": JSON.stringify([today]),
    [`dutch-srs-count-${today}`]: "3"
  });
  const harness = createHarness({deck: initialDeck, storage});

  await harness.accountSync.loadProgress(userA, true);

  assert.equal(storage.getItem("dutch-srs-account-id"), userA.id);
  assert.deepEqual(harness.supabase.database.card_progress, [{
    user_id: userA.id,
    card_id: "card-1",
    repetitions: 2,
    interval_days: 6,
    ease_factor: 2.6,
    due_date: "2027-01-08"
  }]);
  assert.deepEqual(harness.supabase.database.review_activity, [{
    user_id: userA.id,
    review_date: today,
    review_count: 3
  }]);

  const returningLogin = createHarness({
    deck: initialDeck.map(card => ({...card, repetitions: 0, interval: 0, dueDate: today})),
    storage,
    database: harness.supabase.database
  });
  await returningLogin.accountSync.loadProgress(userA, false);

  assert.equal(returningLogin.deck[0].repetitions, 2);
  assert.equal(returningLogin.deck[0].interval, 6);
  assert.equal(returningLogin.deck[0].dueDate, "2027-01-08");
  assert.equal(storage.getItem(`dutch-srs-count-${today}`), "3");
  assert.equal(returningLogin.supabase.calls.some(call => call.type === "upsert"), false);
});

test("switching accounts clears the previous account's local schedule and loads only the new account's progress", async () => {
  const database = {
    card_progress: [
      {user_id: userA.id, card_id: "card-1", repetitions: 8, interval_days: 30, ease_factor: 2.7, due_date: "2027-02-01"},
      {user_id: userB.id, card_id: "card-1", repetitions: 1, interval_days: 1, ease_factor: 2.5, due_date: "2027-01-03"}
    ],
    review_activity: [
      {user_id: userA.id, review_date: today, review_count: 10},
      {user_id: userB.id, review_date: today, review_count: 2}
    ],
    review_events: []
  };
  const storage = createStorage({
    "dutch-srs-account-id": userA.id,
    "dutch-srs-review-log": JSON.stringify([today]),
    [`dutch-srs-count-${today}`]: "10"
  });
  const harness = createHarness({
    userId: userB.id,
    deck: [{id: "card-1", repetitions: 8, interval: 30, easeFactor: 2.7, dueDate: "2027-02-01"}],
    storage,
    database
  });

  await harness.accountSync.loadProgress(userB, false);

  assert.equal(harness.deck[0].repetitions, 1);
  assert.equal(harness.deck[0].dueDate, "2027-01-03");
  assert.equal(storage.getItem(`dutch-srs-count-${today}`), "2");
  assert.equal(storage.getItem("dutch-srs-account-id"), userB.id);
  assert.equal(harness.supabase.calls.some(call =>
    call.type === "upsert" && call.rows.some(row => row.user_id === userA.id)
  ), false);
});

test("failed review writes stay queued and are replayed successfully later", async () => {
  const harness = createHarness({
    deck: [{id: "card-1", repetitions: 3, interval: 10, easeFactor: 2.8, dueDate: "2027-01-12"}]
  });
  harness.supabase.failNextRpc();

  await assert.rejects(
    harness.accountSync.queueReview(userA, harness.deck[0]),
    /temporary network failure/
  );
  const pendingKey = `dutch-srs-pending-reviews:${userA.id}`;
  const pendingReview = JSON.parse(harness.storage.getItem(pendingKey));
  assert.equal(pendingReview.length, 1);
  assert.equal(pendingReview[0].cardId, "card-1");

  await harness.accountSync.flushPendingReviews(userA);

  assert.equal(JSON.parse(harness.storage.getItem(pendingKey)).length, 0);
  assert.equal(harness.supabase.database.review_events.length, 1);
  assert.deepEqual(harness.supabase.database.card_progress[0], {
    user_id: userA.id,
    card_id: "card-1",
    repetitions: 3,
    interval_days: 10,
    ease_factor: 2.8,
    due_date: "2027-01-12"
  });
});
