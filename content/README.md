# Dutch Content Workflow

This folder is the authoring ledger for original learning content. It stores curriculum references and small reviewed card batches, not copied textbook pages, exercises, answer keys, or scans.

## Why batches

Author and review cards in batches of about 25–50. Each batch should target a named module/track and a concrete learning outcome. Use the book's table of contents or outcomes if you have them; record only the topic and objective, then write new examples. The public Pelckmans overview supports broad CEFR/NT2 alignment, but does not expose detailed unit outcomes. The current module map records which details still need confirmation.

## Card conventions

New vocabulary cards are example-first clozes: `prompt` is a natural Dutch sentence with exactly one `___`, `targetDutch` is the missing Dutch word/phrase, `answer` is its English meaning, `hint` is a short clue that does not give away the answer, and `options` contains four distinct Dutch choices including `targetDutch`. `exampleSentence` is the completed Dutch sentence and `exampleTranslation` is its English translation.

Grammar cards use `type: "grammar"`, exactly one blank in `prompt`, a defensible `answer`, optional `acceptedAnswers`, and a clear grammar note. The app still supports the old vocabulary-word format for existing cards; new batches should use the contextual format.

Every new card must include `targetKey` (a canonical concept/sense or grammar-point key), `moduleRefs` (IDs from `course-map.json`), and the fields required by the app. IDs must be stable and unique; never generate random IDs on each run. If a repeated target is a deliberate new context/level variant, include `variantOf` with the earlier card ID and explain the learning reason in `objective`.

For cards based on an authorized source term list, preserve the exact source spelling in `sourceTerm` and record the source filename and page in `sourceReference`. Use `sourceTerms` for distinct source spellings mapped to one canonical term, and `sourceLocations` when a term occurs in multiple source files. The canonical `targetDutch` may use a corrected or more natural Dutch equivalent; explain that change in `note` so coverage remains traceable without teaching an error.

The DutchPod101 vocabulary-list batches use original, simple practice sentences; they are not claims about the source's CEFR level or examples. Review same-spelling Dutch/English entries and any source corrections before treating a batch as approved learning content.

For the French-Dutch CE1D Anki deck, only selected Dutch terms are stored in the repository batches. English meanings and Dutch example sentences are newly authored; the deck's audio and full note text stay outside the repository. Preserve its theme and subtheme in the card topic/source reference, and treat A2 as a working level estimate rather than source-provided CEFR metadata.

For the Nederlanki English-Dutch APKG, cards are grouped by normalized Dutch headword (ignoring a leading `de`/`het`/`een`): one card per distinct target across 6,459 notes. Matching cards from other batches are merged, with source meanings retained in `additionalMeanings`, examples/media retained by note, and categories kept as primary/related tags. APKG categories are inferred conservatively from the word and English definition; uncertain terms remain `general vocabulary`. APKG CEFR labels are estimates only: a small core-word list is marked A1, short unmarked definitions A2, and other terms B1. The source deck provides no CEFR levels, so these labels are not authoritative. Source note IDs are stored on cards/examples for traceability. The APKG's Dutch/English definitions and example sentences, plus the paired image and pronunciation, are included in the repository under `assets/nederlanki/`. These assets total about 196 MB. If the source sentence does not contain the exact headword, the card uses a short fallback cloze and keeps the original sentence as its example.

## Workflow

1. Record the module, oral/written track, topic, and learning outcome in `course-map.json`. Keep unverified module details marked as unverified.
2. Write an original 25–50-card JSON array in `content/batches/`, with stable IDs and `targetKey` values. Prefer filenames in the form `batch-<sequence>-<YYYY-MM-DD>-<source>.json`.
3. Run `node scripts/validate-content.mjs content/batches/<batch-file>.json`. Fix all errors and review warnings before accepting the batch.
4. Review the Dutch, translations, distractors, CEFR level, and regional notes. The validator catches structural and duplicate-key problems; it is not a language expert.
5. After approved batches change, run `node scripts/build-candidate.mjs`. It writes a validated candidate for the current combined deck and refreshes `content/coverage-summary.json`, which drives the published collection counts on the landing page. Pass `--target <count>` only when you need to assert an exact candidate size. It never overwrites `starter-deck.json`.
6. Import/merge an approved candidate only after backing up browser data. The app adds new IDs and merges source media/examples onto matching IDs while preserving their existing SRS scheduling data.

To smoke-test the builder against the current deck with a temporary output path, run:

```sh
node scripts/build-candidate.mjs --output /tmp/dutch-srs-smoke-test.json
```

A successful build validates the current base deck and all approved batches.
