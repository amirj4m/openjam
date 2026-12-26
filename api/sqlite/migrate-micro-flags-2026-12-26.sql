-- OpenJam stage 15 migration (dataset 0.8.13 -> 0.8.14), 2026-12-26.
-- Micro-flags closure (the three flags stage 13 recorded but did not fix):
-- (1) someone / somebody: their only sense ("a human being") is the
-- indefinite pronoun but was tagged noun -- retagged to pronoun.
-- (2) once: the conjunction sense "as soon as" was filed as adverb 2 --
-- retagged to conjunction and renumbered to order 1 of its new group
-- (sense_order restarts per POS group; the API's ORDER BY sense_order,
-- part_of_speech, id still serves the adverb "on one occasion" first).
-- (3) half: frequency_rank 104692 was a pre-stage-3 fake-rank residue for
-- a rank-374 word (wordfreq top_n_list, the stage-3 method) -- corrected
-- in words and in the 2 denormalized word_categories copies. Its level
-- is CEFR-J measured (A1) and does not change.
-- Every statement is guarded on its exact 0.8.13 pre-image, so a re-run
-- changes 0 rows.

UPDATE word_senses SET part_of_speech = 'pronoun' WHERE id = '9504c0d2-3f1e-5f8c-af86-e702aba4cf06' AND part_of_speech = 'noun' AND sense_order = 1;
UPDATE word_senses SET part_of_speech = 'pronoun' WHERE id = '49c2f04a-1162-5483-acf6-b9e10136543b' AND part_of_speech = 'noun' AND sense_order = 1;
UPDATE word_senses SET part_of_speech = 'conjunction', sense_order = 1 WHERE id = '03970fa2-dca8-55b7-9f75-17b65763bc0c' AND part_of_speech = 'adverb' AND sense_order = 2;
UPDATE words SET frequency_rank = 374 WHERE id = '62db65d8-a534-58fa-87c8-87e29f7a8da8' AND frequency_rank = 104692;
UPDATE word_categories SET frequency_rank = 374 WHERE word_id = '62db65d8-a534-58fa-87c8-87e29f7a8da8' AND frequency_rank = 104692;
UPDATE dataset_meta SET value = '0.8.14' WHERE key = 'dataset_version' AND value = '0.8.13';
