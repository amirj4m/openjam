# Attribution

Openjam is MIT-licensed. To keep that promise, every external source we incorporate is openly licensed and compatible with MIT redistribution. This file tracks what is actually used in the dataset.

## Current dataset (v0.8.9; updated 2026-12-24)

| Source | Used for | License | Notes |
|---|---|---|---|
| [Princeton WordNet 3.1](https://wordnet.princeton.edu/) | Word list, senses, definitions, part of speech, and example sentences that WordNet itself provides | WordNet License (BSD-style, MIT-compatible) | Copyright (c) 2011 The Trustees of Princeton University |
| [wordfreq](https://github.com/rspeer/wordfreq) | Frequency ranks (derived facts only; no text imported) | MIT | Ranks derived from wordfreq's aggregated frequency data |
| [eng_to_ipa](https://github.com/mphilli/English-to-IPA) (CMU Pronouncing Dictionary based) | IPA phonetics (US) | MIT-compatible (per generator script) | Fills the `ipa` field on US phonetics rows |
| [lemminflect](https://github.com/bjascob/LemmInflect) | Inflected word forms (`word_forms`) | MIT | Generates past/participle/plural/3rd-person forms |
| AI-generated content (Claude) | Persian (`fa`) translations, example sentences for senses WordNet had no example for, the 2026-12-23 stage-1 example regeneration, the stage-3 function-word entries, and the stage-9 modern-word entries and phrasal-verb expressions (definitions, examples, translations, IPA) | Original work, MIT | Produced under the maintainer's direction and review |
| Jamlex seed words (`fa` translations) | Initial Persian translation set | Original work, MIT | Migrated from the Jamlex project, same author |
| Amazon Polly | Pronunciation audio | Generated audio | Audio is synthesized, never imported; Wiktionary audio (CC-BY-SA) is deliberately not used |

## Notes on derived fields

- **Levels** are mechanical bands of `frequency_rank` (A1 = ranks <500 … C2 = ranks ≥6999). They are NOT CEFR assessments and are not cross-referenced from CEFR sources; treat them as frequency bands only.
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
