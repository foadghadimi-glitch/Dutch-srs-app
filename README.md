# Dutch-srs-app

## Run locally

From this folder, start a local static file server:

```sh
python3 -m http.server 8000
```

Then open http://127.0.0.1:8000 in a browser. A local server is needed because browsers restrict loading the starter JSON directly from a `file://` page. The app has no backend; card progress is stored in this browser's local storage.

The starter deck is in `data/starter-deck.json`. Back up progress from the Manage view before clearing browser data or switching browsers.

The app opens on an overview with card counts by CEFR level, card type, and topic. These summaries use the saved deck (including imported or added cards); selecting a row opens a review filtered to that group. Review filters, spaced-repetition ratings, and the Manage view remain available from the main navigation.