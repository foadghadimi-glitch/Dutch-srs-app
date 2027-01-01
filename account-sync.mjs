const REVIEW_LOG_KEY = "dutch-srs-review-log";
const ACCOUNT_ID_KEY = "dutch-srs-account-id";
const PENDING_REVIEWS_PREFIX = "dutch-srs-pending-reviews:";

export function createAccountSync({
  client,
  storage,
  getDeck,
  setDeck,
  getToday,
  getReviewDates,
  saveDeck,
  createReviewId = () => crypto.randomUUID()
}) {
  function getLocalProgress(userId) {
    return getDeck()
      .filter(card => card.repetitions > 0 || card.interval > 0 || card.dueDate > getToday())
      .map(card => ({
        user_id: userId,
        card_id: card.id,
        repetitions: Number(card.repetitions || 0),
        interval_days: Number(card.interval || 0),
        ease_factor: Number(card.easeFactor || 2.5),
        due_date: card.dueDate || getToday()
      }));
  }

  function getLocalReviewActivity(userId) {
    return getReviewDates().map(reviewDate => ({
      user_id: userId,
      review_date: reviewDate,
      review_count: Number(storage.getItem(`dutch-srs-count-${reviewDate}`) || 0)
    })).filter(item => item.review_count > 0);
  }

  function pendingReviewKey(userId) {
    return `${PENDING_REVIEWS_PREFIX}${userId}`;
  }

  function readPendingReviews(userId) {
    const value = storage.getItem(pendingReviewKey(userId));
    if (!value) return [];
    const pending = JSON.parse(value);
    if (!Array.isArray(pending)) throw new Error("Pending account reviews are not a valid list");
    return pending;
  }

  async function saveRemoteReview(review) {
    const {error} = await client.rpc("record_card_review", {
      p_review_id: review.id,
      p_card_id: review.cardId,
      p_repetitions: review.repetitions,
      p_interval_days: review.intervalDays,
      p_ease_factor: review.easeFactor,
      p_due_date: review.dueDate,
      p_review_date: review.reviewDate
    });
    if (error) throw error;
  }

  async function flushPendingReviews(user) {
    const key = pendingReviewKey(user.id);
    const pending = readPendingReviews(user.id);
    if (!pending.length) return;
    for (const review of pending) {
      await saveRemoteReview(review);
      const cardIndex = getDeck().findIndex(card => card.id === review.cardId);
      if (cardIndex >= 0) {
        const deck = getDeck();
        deck[cardIndex] = {
          ...deck[cardIndex],
          repetitions: review.repetitions,
          interval: review.intervalDays,
          easeFactor: review.easeFactor,
          dueDate: review.dueDate
        };
        setDeck(deck);
      }
      storage.setItem(key, JSON.stringify(readPendingReviews(user.id).filter(item => item.id !== review.id)));
    }
    saveDeck();
  }

  async function loadProgress(user, shouldMigrateLocal) {
    const previousAccountId = storage.getItem(ACCOUNT_ID_KEY);
    const localProgress = shouldMigrateLocal ? getLocalProgress(user.id) : [];
    const localActivity = shouldMigrateLocal ? getLocalReviewActivity(user.id) : [];

    if (previousAccountId && previousAccountId !== user.id) {
      setDeck(getDeck().map(card => ({
        ...card,
        interval: 0,
        easeFactor: 2.5,
        repetitions: 0,
        dueDate: getToday()
      })));
      storage.removeItem(REVIEW_LOG_KEY);
      for (const key of Object.keys(storage)) {
        if (key.startsWith("dutch-srs-count-")) storage.removeItem(key);
      }
      saveDeck();
    }

    const [progressResult, activityResult] = await Promise.all([
      client.from("card_progress").select("card_id, repetitions, interval_days, ease_factor, due_date"),
      client.from("review_activity").select("review_date, review_count")
    ]);
    if (progressResult.error) throw progressResult.error;
    if (activityResult.error) throw activityResult.error;

    if (shouldMigrateLocal) {
      if (localProgress.length) {
        const {error} = await client.from("card_progress").upsert(localProgress, {
          onConflict: "user_id,card_id",
          ignoreDuplicates: true
        });
        if (error) throw error;
      }
      if (localActivity.length) {
        const {error} = await client.from("review_activity").upsert(localActivity, {
          onConflict: "user_id,review_date",
          ignoreDuplicates: true
        });
        if (error) throw error;
      }
    }

    const [syncedProgress, syncedActivity] = shouldMigrateLocal
      ? await Promise.all([
        client.from("card_progress").select("card_id, repetitions, interval_days, ease_factor, due_date"),
        client.from("review_activity").select("review_date, review_count")
      ])
      : [progressResult, activityResult];
    if (syncedProgress.error) throw syncedProgress.error;
    if (syncedActivity.error) throw syncedActivity.error;

    const progressById = new Map(syncedProgress.data.map(item => [item.card_id, item]));
    setDeck(getDeck().map(card => {
      const progress = progressById.get(card.id);
      return progress ? {
        ...card,
        repetitions: progress.repetitions,
        interval: progress.interval_days,
        easeFactor: progress.ease_factor,
        dueDate: progress.due_date
      } : card;
    }));
    saveDeck();

    const activity = syncedActivity.data || [];
    storage.setItem(REVIEW_LOG_KEY, JSON.stringify(activity.map(item => item.review_date)));
    activity.forEach(item => storage.setItem(`dutch-srs-count-${item.review_date}`, String(item.review_count)));
    storage.setItem(ACCOUNT_ID_KEY, user.id);
    await flushPendingReviews(user);
  }

  async function queueReview(user, card) {
    const key = pendingReviewKey(user.id);
    const review = {
      id: createReviewId(),
      cardId: card.id,
      repetitions: Number(card.repetitions || 0),
      intervalDays: Number(card.interval || 0),
      easeFactor: Number(card.easeFactor || 2.5),
      dueDate: card.dueDate,
      reviewDate: getToday()
    };
    storage.setItem(key, JSON.stringify([...readPendingReviews(user.id), review]));
    await saveRemoteReview(review);
    storage.setItem(key, JSON.stringify(readPendingReviews(user.id).filter(item => item.id !== review.id)));
  }

  return {loadProgress, queueReview, flushPendingReviews};
}
