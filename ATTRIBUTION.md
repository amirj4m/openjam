# Attribution

Openjam is MIT-licensed. To keep that promise, every external source we incorporate is openly licensed and compatible with MIT redistribution. This file tracks what is actually used in the dataset.

## Current dataset (v0.8.15; updated 2026-12-26)

| Source | Used for | License | Notes |
|---|---|---|---|
| [Princeton WordNet 3.1](https://wordnet.princeton.edu/) | Word list, senses, definitions, part of speech, and example sentences that WordNet itself provides | WordNet License (BSD-style, MIT-compatible) | Copyright (c) 2011 The Trustees of Princeton University |
| [wordfreq](https://github.com/rspeer/wordfreq) | Frequency ranks (derived facts only; no text imported) | MIT | Ranks derived from wordfreq's aggregated frequency data |
| [CEFR-J Wordlist Version 1.5](https://www.cefr-j.org/download.html) | Measured CEFR levels (A1–B2) for the 6,284 words it covers; recorded per word as `level_source = 'cefr-j'` | CEFR-J terms of use: free for research and commercial purposes with proper citation; copyright © Tono Laboratory, Tokyo University of Foreign Studies | Compiled by Yukio Tono, Tokyo University of Foreign Studies. Retrieved via the Open Language Profiles mirror (github.com/openlanguageprofiles/olp-en-cefrj). Only the level label per headword is imported; no definitions or examples. The C1/C2 extension (Octanove Vocabulary Profile) is CC-BY-SA and is deliberately NOT used, to keep this dataset MIT-clean |
| [eng_to_ipa](https://github.com/mphilli/English-to-IPA) (CMU Pronouncing Dictionary based) | IPA phonetics (US) | MIT-compatible (per generator script) | Fills the `ipa` field on US phonetics rows |
| [lemminflect](https://github.com/bjascob/LemmInflect) | Inflected word forms (`word_forms`) | MIT | Generates past/participle/plural/3rd-person forms |
| AI-generated content (Claude) | Persian (`fa`) translations, example sentences for senses WordNet had no example for, the 2026-12-23 stage-1 example regeneration, the stage-3 function-word entries, and the stage-9 modern-word entries and phrasal-verb expressions (definitions, examples, translations, IPA) | Original work, MIT | Produced under the maintainer's direction and review |
| Jamlex seed words (`fa` translations) | Initial Persian translation set | Original work, MIT | Migrated from the Jamlex project, same author |
| Amazon Polly | Pronunciation audio | Generated audio | Audio is synthesized, never imported; Wiktionary audio (CC-BY-SA) is deliberately not used |

## Notes on derived fields

- **Levels** come in two kinds, distinguished per word by `words.level_source`: `'cefr-j'` = a measured CEFR level from the CEFR-J Wordlist 1.5 (6,284 words, A1–B2; where CEFR-J lists a headword at several levels across parts of speech, the earliest level is used). `'frequency'` = a mechanical band of `frequency_rank` (A1 = ranks ≤500 … C2 = ranks >7000), kept only for words CEFR-J does not cover; frequency bands are NOT CEFR assessments and must not be presented as measured CEFR. No word carries a measured C1/C2 level: the only C-level profile (Octanove) is CC-BY-SA and is not imported (see "How we keep MIT clean"). `dataset_meta.level_measured_count` states how many words carry a measured level.
- **Frequency ranks** store the resulting rank facts only, not corpus text.
- **Expression ranks** (phrasal verbs, v0.8.9) are *placement ranks*: expressions are spread within their level band (A2/B1/B2) by pedagogical judgment so the band mapping stays consistent. They are not corpus frequency measurements (wordfreq has no multiword frequencies).

## How we keep MIT clean

- We never import the *text* of definitions from copyrighted dictionaries (Oxford, Cambridge, Merriam-Webster, ...).
- We never bulk-import from CC-BY-SA sources like Wiktionary; that would force the whole dataset to inherit CC-BY-SA.
- AI-generated content is treated as original work of the contributor; humans review it before merge.
- If you spot a license issue, please open an issue immediately.

## History

- v0.1.0–v0.8.3: sources as tabled above. Earlier versions of this file listed frequency ranks and audio as "TBD"; both were resolved (wordfreq; generated Polly audio) and are now recorded here.
- v0.8.4–v0.8.9 (2026-12-23/24): data-quality repair stages and the stage-9 expansion (187 curated modern words; 151 phrasal-verb expressions in their own tables). No new external sources; all added content is AI-generated under the maintainer's direction, with wordfreq ranks for the new words.
- v0.8.15 (2026-12-26): stage-16 rank-class closure — the 46 remaining class-A rank anomalies from the stage-15 sweep (common words carrying pre-stage-3 fake ranks, incl. inflected-form headwords) received their own wordfreq ranks; the 19 frequency-banded words among them were re-banded by the dataset's rank mapping (all had worn C2 off the bad rank; now A1 x5, A2 x10, B1 x4); CEFR-J measured levels untouched. No new external sources.
- v0.8.14 (2026-12-26): stage-15 micro-flags closure — part-of-speech retags for three senses whose tag contradicted their meaning (someone/somebody "a human being" noun → pronoun; once "as soon as" adverb → conjunction, renumbered to order 1 of its new group), and the frequency_rank of half corrected 104,692 → 374 from wordfreq (its CEFR-J measured level A1 is unchanged). No new external sources.
- v0.8.13 (2026-12-25): stage-13 function-word completion — 52 primary closed-class senses added in curated style (missing preposition/conjunction/pronoun/determiner senses of core function words, modal senses of can/may/might/must/will, auxiliary senses of be/do/have), each with a Persian translation; 46 sense_order renumberings so each function word's grammatical sense leads its API payload. No new external sources; all added content is AI-generated under the maintainer's direction.
- v0.8.12 (2026-12-25): stage-11 real CEFR re-levelling — 6,284 words received measured CEFR-J Wordlist 1.5 levels (5,164 level values changed); all other words keep frequency bands, now explicitly marked `level_source = 'frequency'`. First external level source; license evaluation (EVP / NGSL / Octanove rejected) recorded in the stage-11 report.
