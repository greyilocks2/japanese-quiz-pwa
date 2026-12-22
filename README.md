# Nihongo — offline Japanese vocabulary practice

A static, installable PWA with no server, account, analytics, CDN or runtime dependencies. The first launch requires the web files; thereafter a service worker caches the application and its vocabulary. Learning results live in the browser's IndexedDB database on that device.

## Run locally

From the directory containing `index.html`:

```bash
python3 -m http.server 8000
```

Open http://localhost:8000/ in Chrome, Firefox or Safari. Do not open index.html as a file: modules, IndexedDB and service-worker behaviour require a suitable web origin.

## Publish and install

Commit the extracted files to a GitHub repository and enable Pages under Settings → Pages, selecting the main branch and root folder. Open the resulting **HTTPS** URL on the phone. On Android Chrome use Install app / Add to Home screen; on iOS Safari use Share → Add to Home Screen. Allow the first load to finish before disconnecting. Browser support and the install-menu wording vary. Localhost is suitable for testing, but an ordinary HTTP LAN address generally is not a secure PWA origin.

## Practice

- English → Japanese or Japanese → English, selected at the top.
- Kanji, kana and rōmaji can be toggled independently; at least one is required. Kanji-only automatically falls back to kana if the card has no kanji. Duplicate kana is not displayed twice.
- Choose 1–1,000 questions. Click Start quiz.
- Three alternatives; the distractors preferentially share the initial letter of the correct answer's rōmaji or English gloss. Same grammatical class is preferred within that pool. If fewer than two safe choices exist, another initial is allowed rather than making a misleading or impossible question.
- The app excludes other listed meanings and forms where it can identify them as valid answers. This is deliberately conservative, but dictionary synonym matching is not perfect.
- Choose a button (or press 1, 2, 3). Correct answer turns green; a selected wrong answer turns red. The next question appears after 400 ms and completion of the required database transaction.
- End quiz stops early. A displayed but unanswered card counts as asked, not correct, as requested.
- Direction, script options and length are fixed for the duration of a session. The settings for the next session are remembered.
- The Vocabulary tab includes searchable/sortable columns, filters and pagination. Results are aggregated per individual meaning/class card across both directions (not per direction).
- Export DB downloads a JSON containing vocabulary and counters. Import DB validates the backup and asks before replacing the complete DB. It is not an append/migration operation. Back up regularly, especially before uninstalling or switching browsers/devices; devices do not sync automatically.

## Weighted question selection

The source rank is the original numbered HTML comment. An independent corpus rank is obtained from the exact token spelling in wordfreq's Japanese frequency dictionary; a lower value indicates a more frequent spelling. It is a tied ranking of forms, **not** of separate meanings or grammatical senses. For generated する verb cards the frequency belongs to the original stem, not the generated inflected form. A missing exact token is left unranked instead of substituting an unrelated homophone or inventing a frequency.

The exact-form corpus ranks are mapped to a percentile-like order within this dataset. The effective quiz rank uses 70% of this order and 30% of the original rank; if no corpus rank exists it uses the original alone. Frequency weighting is approximately `(1000 / (rank + 45))^0.52`.

Knowledge weighting is `0.20 + 2.8*(asked-correct+1)/(asked+2) + 0.85 if unseen`. Unseen and frequently missed cards receive greater weight; mastered cards still recur. The sampler first chooses a group (original source rank), then chooses a card by knowledge weight. Group sampling prevents a word with many translations from dominating by having more rows. A source rank won't appear again in the same session until the groups have been exhausted.

## Dataset and limitations

- Source: the supplied `top_1000_kanji.htm`, preserved as `tools/source.html`. The original hidden ranks cover 1–1,000 exactly, including four malformed HTML row tags repaired by extracting cells directly.
- `vocab.json`: seed vocabulary, 1,758 distinct cards. Each separate English gloss and applicable grammatical class has its own ID. Identical duplicate cards across source ranks are consolidated, with the secondary ranks preserved.
- `vocabulary.csv`: inspection/editing copy, UTF-8 with BOM. Card records contain original rank, corpus rank, Zipf frequency, written form used for frequency, POS, classification confidence, and Japanese/English fields. CSV is not directly an import backup: the app's JSON backup contains counters and metadata.
- `tools/review.tsv`: low-confidence sense matches to examine. The CSV and UI also flag approximate and review classifications.
- JMdict was matched using orthography, reading, and English gloss similarity; grammatical classes were drawn from the selected dictionary senses, with explicit corrections to several source errors. Nominal suru constructions are represented separately with する, e.g. 仕事 / 仕事する.
- Some source meanings and usage labels deserve individual human review; the process was automated with targeted corrections and **not** a complete linguistic audit. Dictionary classifications can overlap and some English words are synonyms rather than genuinely separate senses. A card can be a noun and a no-adjective or adverb in different uses. The system deliberately retains explicit review flags. Wordfreq token frequencies cannot distinguish homonyms or senses, can depend on segmentation, and might not reflect speech or current usage.
- For auditability, `tools/build_data.py` reproduces the dataset. It uses Python 3 plus `lxml` and `wordfreq==3.1.1`. Fetch JMdict_e.gz from https://www.edrdg.org/pub/Nihongo/JMdict_e.gz and run:
  ```bash
  python3 -m pip install lxml wordfreq==3.1.1
  python3 tools/build_data.py tools/source.html /path/to/JMdict_e.gz
  ```
  The dictionary changes over time so future rebuilds may not generate byte-for-byte identical output.
- To run the pure JavaScript regression test: `npm test` (Node 18+; no npm dependencies).

## Data credits

JMdict: Electronic Dictionary Research and Development Group (EDRDG), https://www.edrdg.org/ . Information about licensing: https://www.edrdg.org/edrdg/newlic.html . Adapted data from JMdict, downloaded December 2026, under Creative Commons Attribution-ShareAlike 4.0: https://creativecommons.org/licenses/by-sa/4.0/ .

wordfreq 3.1.1 by Robyn Speer; frequency data from wordfreq/Exquisite Corpus: https://github.com/rspeer/wordfreq . Data under CC BY-SA 4.0. See the source project's NOTICE for complete corpus acknowledgements. The derived vocabulary and frequency data are offered under CC BY-SA 4.0 to the extent the source licences require and permit. This does not confer rights in the supplied HTML beyond those you already hold. If publishing beyond personal use, check the original list's rights and retain these acknowledgements.
