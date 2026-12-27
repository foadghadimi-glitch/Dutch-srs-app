# Dutch Content Workflow

This folder is the authoring ledger for original learning content. It stores curriculum references and small reviewed card batches, not copied textbook pages, exercises, answer keys, or scans.

## Why batches

Author and review cards in batches of about 25–50. Each batch should target a named module/track and a concrete learning outcome. Use the book's table of contents or outcomes if you have them; record only the topic and objective, then write new examples. The public Pelckmans overview supports broad CEFR/NT2 alignment, but does not expose detailed unit outcomes. The current module map records which details still need confirmation.

## Card conventions

New vocabulary cards are example-first clozes: `prompt` is a natural Dutch sentence with exactly one `___`, `targetDutch` is the missing Dutch word/phrase, `answer` is its English meaning, `hint` is a short clue that does not give away the answer, and `options` contains four distinct Dutch choices including `targetDutch`. `exampleSentence` is the completed Dutch sentence and `exampleTranslation` is its English translation.

Grammar cards use `type: "grammar"`, exactly one blank in `prompt`, a defensible `answer`, optional `acceptedAnswers`, and a clear grammar note. The app still supports the old vocabulary-word format for existing cards; new batches should use the contextual format.

Every new card must include `targetKey` (a canonical concept/sense or grammar-point key), `moduleRefs` (IDs from `course-map.json`), and the fields required by the app. IDs must be stable and unique; never generate random IDs on each run. If a repeated target is a deliberate new context/level variant, include `variantOf` with the earlier card ID and explain the learning reason in `objective`.

## Workflow

1. Record the module, oral/written track, topic, and learning outcome in `course-map.json`. Keep unverified module details marked as unverified.
2. Write an original 25–50-card JSON array in `content/batches/`, with stable IDs and `targetKey` values.
3. Run `node scripts/validate-content.mjs content/batches/<batch-file>.json`. Fix all errors and review warnings before accepting the batch.
4. Review the Dutch, translations, distractors, CEFR level, and regional notes. The validator catches structural and duplicate-key problems; it is not a language expert.
5. After enough approved batches exist, run `node scripts/build-candidate.mjs`. It writes `data/starter-deck-2000-candidate.json` only if the combined deck has exactly 2,000 cards and passes validation. It never overwrites `starter-deck.json`.
6. Import/merge an approved candidate only after backing up browser data. The app merges by ID, so existing SRS progress remains attached to existing IDs.

For a small builder smoke test before the 2,000 cards exist, pass a temporary target and output, for example:

```sh
node scripts/build-candidate.mjs --target 72 --output /tmp/dutch-srs-smoke-test.json
```

A successful smoke test only verifies the build path and current base deck; it does not mean the 2,000-card content exists.
