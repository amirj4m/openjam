-- OpenJam stage 16 migration (dataset 0.8.14 -> 0.8.15), 2026-12-26.
-- Rank-class closure: the 46 class-A rank anomalies enumerated by the
-- stage-15 sweep (common words -- book-pipeline headwords and inflected
-- forms alike -- carrying pre-stage-3 fake ranks >= 10,000 while their
-- wordfreq ranks are <= 2,000) receive their OWN wordfreq ranks
-- (top_n_list('en', 300000), index+1 -- the stage-3 method; every
-- headword carries its own rank, no lemma substitution). The 19 words
-- whose level is a frequency band (level_source='frequency') are
-- re-banded by the dataset's cefr_for_rank mapping -- all had worn C2
-- off the bad rank; they become A1 x5, A2 x10, B1 x4. The 27 CEFR-J
-- measured words keep their levels. Denormalized word_categories
-- rank/level copies follow their words; dataset_meta level aggregates
-- and dataset_version are updated to match. 17 target ranks were already
-- occupied (by the words' own lemmas, e.g. left -> 215 where leave sits)
-- -- duplicate rank values are the dataset's standing convention
-- (37 pre-exist) and ranks are assigned as-is, exactly as stage 15 did.
-- Every statement is guarded on its exact 0.8.14 pre-image, so a re-run
-- changes 0 rows.

UPDATE words SET frequency_rank = 122, level = 'A1' WHERE id = '4986dbdb-093f-5ce4-bb9d-2d419e807809' AND frequency_rank = 31192 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 122, level = 'A1' WHERE word_id = '4986dbdb-093f-5ce4-bb9d-2d419e807809' AND frequency_rank = 31192 AND level = 'C2';
UPDATE words SET frequency_rank = 168 WHERE id = 'e6c56193-f5b3-5040-bf91-dd56e22ba92b' AND frequency_rank = 37824;
UPDATE word_categories SET frequency_rank = 168 WHERE word_id = 'e6c56193-f5b3-5040-bf91-dd56e22ba92b' AND frequency_rank = 37824;
UPDATE words SET frequency_rank = 215 WHERE id = '1f08a420-140c-5ca4-a766-e51e9873700d' AND frequency_rank = 104957;
UPDATE word_categories SET frequency_rank = 215 WHERE word_id = '1f08a420-140c-5ca4-a766-e51e9873700d' AND frequency_rank = 104957;
UPDATE words SET frequency_rank = 264, level = 'A1' WHERE id = '0e6b7da4-6976-5188-9705-49efe0d3681c' AND frequency_rank = 38953 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 264, level = 'A1' WHERE word_id = '0e6b7da4-6976-5188-9705-49efe0d3681c' AND frequency_rank = 38953 AND level = 'C2';
UPDATE words SET frequency_rank = 342 WHERE id = 'f679c441-1712-53e6-9e89-35f7ec554fe7' AND frequency_rank = 17747;
UPDATE word_categories SET frequency_rank = 342 WHERE word_id = 'f679c441-1712-53e6-9e89-35f7ec554fe7' AND frequency_rank = 17747;
UPDATE words SET frequency_rank = 349 WHERE id = 'b6074a03-4678-5e8f-aaa7-34deb2b7aa17' AND frequency_rank = 105061;
UPDATE word_categories SET frequency_rank = 349 WHERE word_id = 'b6074a03-4678-5e8f-aaa7-34deb2b7aa17' AND frequency_rank = 105061;
UPDATE words SET frequency_rank = 383, level = 'A1' WHERE id = '0ee71658-1fd5-53ef-b244-8ab9da9a0c87' AND frequency_rank = 46385 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 383, level = 'A1' WHERE word_id = '0ee71658-1fd5-53ef-b244-8ab9da9a0c87' AND frequency_rank = 46385 AND level = 'C2';
UPDATE words SET frequency_rank = 400 WHERE id = '249a2165-7856-5a27-80c1-fc37d521c5fb' AND frequency_rank = 105003;
UPDATE word_categories SET frequency_rank = 400 WHERE word_id = '249a2165-7856-5a27-80c1-fc37d521c5fb' AND frequency_rank = 105003;
UPDATE words SET frequency_rank = 406, level = 'A1' WHERE id = '91ef9415-6699-5990-9b62-228c03dcbaad' AND frequency_rank = 43405 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 406, level = 'A1' WHERE word_id = '91ef9415-6699-5990-9b62-228c03dcbaad' AND frequency_rank = 43405 AND level = 'C2';
UPDATE words SET frequency_rank = 426, level = 'A1' WHERE id = '8f875a4a-2b75-56a5-8858-269bc98e3738' AND frequency_rank = 23383 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 426, level = 'A1' WHERE word_id = '8f875a4a-2b75-56a5-8858-269bc98e3738' AND frequency_rank = 23383 AND level = 'C2';
UPDATE words SET frequency_rank = 503 WHERE id = '6563eefe-7445-5378-953d-c274fe25ead0' AND frequency_rank = 104991;
UPDATE word_categories SET frequency_rank = 503 WHERE word_id = '6563eefe-7445-5378-953d-c274fe25ead0' AND frequency_rank = 104991;
UPDATE words SET frequency_rank = 505 WHERE id = 'f72f9c5e-4cce-5dec-bb2a-f222885ec7d8' AND frequency_rank = 103726;
UPDATE word_categories SET frequency_rank = 505 WHERE word_id = 'f72f9c5e-4cce-5dec-bb2a-f222885ec7d8' AND frequency_rank = 103726;
UPDATE words SET frequency_rank = 523, level = 'A2' WHERE id = '4c5dc029-0727-50e6-a419-e52f835d88b7' AND frequency_rank = 103852 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 523, level = 'A2' WHERE word_id = '4c5dc029-0727-50e6-a419-e52f835d88b7' AND frequency_rank = 103852 AND level = 'C2';
UPDATE words SET frequency_rank = 659 WHERE id = '7238637a-ba10-5ec9-91d7-d2eb44bc7c9e' AND frequency_rank = 105227;
UPDATE word_categories SET frequency_rank = 659 WHERE word_id = '7238637a-ba10-5ec9-91d7-d2eb44bc7c9e' AND frequency_rank = 105227;
UPDATE words SET frequency_rank = 737, level = 'A2' WHERE id = 'b8b2903f-8085-5821-97bc-f7813b0e7847' AND frequency_rank = 15458 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 737, level = 'A2' WHERE word_id = 'b8b2903f-8085-5821-97bc-f7813b0e7847' AND frequency_rank = 15458 AND level = 'C2';
UPDATE words SET frequency_rank = 829 WHERE id = 'd6c759dc-963c-519c-9881-ebdaf70f63f1' AND frequency_rank = 104873;
UPDATE word_categories SET frequency_rank = 829 WHERE word_id = 'd6c759dc-963c-519c-9881-ebdaf70f63f1' AND frequency_rank = 104873;
UPDATE words SET frequency_rank = 843, level = 'A2' WHERE id = 'a837ef46-b473-5b64-acb6-0b4c941e73ea' AND frequency_rank = 104027 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 843, level = 'A2' WHERE word_id = 'a837ef46-b473-5b64-acb6-0b4c941e73ea' AND frequency_rank = 104027 AND level = 'C2';
UPDATE words SET frequency_rank = 928 WHERE id = '18ad5647-7b8b-50dc-ac4e-1ecadedd6393' AND frequency_rank = 104859;
UPDATE word_categories SET frequency_rank = 928 WHERE word_id = '18ad5647-7b8b-50dc-ac4e-1ecadedd6393' AND frequency_rank = 104859;
UPDATE words SET frequency_rank = 994 WHERE id = '1f00fe47-9f54-5251-8098-5c355accd13f' AND frequency_rank = 105044;
UPDATE word_categories SET frequency_rank = 994 WHERE word_id = '1f00fe47-9f54-5251-8098-5c355accd13f' AND frequency_rank = 105044;
UPDATE words SET frequency_rank = 1021 WHERE id = 'd8453401-09e8-5de9-b777-9e6cbd762a9a' AND frequency_rank = 104981;
UPDATE word_categories SET frequency_rank = 1021 WHERE word_id = 'd8453401-09e8-5de9-b777-9e6cbd762a9a' AND frequency_rank = 104981;
UPDATE words SET frequency_rank = 1029, level = 'A2' WHERE id = 'b25cc6bb-1f94-5ec4-8cf7-494a759b2d52' AND frequency_rank = 102727 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1029, level = 'A2' WHERE word_id = 'b25cc6bb-1f94-5ec4-8cf7-494a759b2d52' AND frequency_rank = 102727 AND level = 'C2';
UPDATE words SET frequency_rank = 1087 WHERE id = 'a07a99d5-0466-53f2-a59b-a071f9d89bd3' AND frequency_rank = 104948;
UPDATE word_categories SET frequency_rank = 1087 WHERE word_id = 'a07a99d5-0466-53f2-a59b-a071f9d89bd3' AND frequency_rank = 104948;
UPDATE words SET frequency_rank = 1123, level = 'A2' WHERE id = '326d2f0a-3519-53ab-a45a-8fcff13d39f6' AND frequency_rank = 116007 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1123, level = 'A2' WHERE word_id = '326d2f0a-3519-53ab-a45a-8fcff13d39f6' AND frequency_rank = 116007 AND level = 'C2';
UPDATE words SET frequency_rank = 1132, level = 'A2' WHERE id = '163d8440-54c7-5d99-bd0d-fa60b50e85d6' AND frequency_rank = 21425 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1132, level = 'A2' WHERE word_id = '163d8440-54c7-5d99-bd0d-fa60b50e85d6' AND frequency_rank = 21425 AND level = 'C2';
UPDATE words SET frequency_rank = 1192 WHERE id = 'a525bea1-700d-5bf4-bbe1-5a3a9a06ae00' AND frequency_rank = 104856;
UPDATE word_categories SET frequency_rank = 1192 WHERE word_id = 'a525bea1-700d-5bf4-bbe1-5a3a9a06ae00' AND frequency_rank = 104856;
UPDATE words SET frequency_rank = 1223 WHERE id = '4a0c5721-d67e-5be7-9531-103ca23a1499' AND frequency_rank = 104680;
UPDATE word_categories SET frequency_rank = 1223 WHERE word_id = '4a0c5721-d67e-5be7-9531-103ca23a1499' AND frequency_rank = 104680;
UPDATE words SET frequency_rank = 1229 WHERE id = '6af77ad9-ede1-58bc-aca6-e08c24f9bb71' AND frequency_rank = 11082;
UPDATE word_categories SET frequency_rank = 1229 WHERE word_id = '6af77ad9-ede1-58bc-aca6-e08c24f9bb71' AND frequency_rank = 11082;
UPDATE words SET frequency_rank = 1275 WHERE id = 'd69cecf0-bc8d-5343-a626-98ef16543c95' AND frequency_rank = 104934;
UPDATE word_categories SET frequency_rank = 1275 WHERE word_id = 'd69cecf0-bc8d-5343-a626-98ef16543c95' AND frequency_rank = 104934;
UPDATE words SET frequency_rank = 1276 WHERE id = '6fe5d6b5-82cf-51a1-a2e7-f73c09b85044' AND frequency_rank = 104953;
UPDATE word_categories SET frequency_rank = 1276 WHERE word_id = '6fe5d6b5-82cf-51a1-a2e7-f73c09b85044' AND frequency_rank = 104953;
UPDATE words SET frequency_rank = 1288, level = 'A2' WHERE id = 'f8660e9f-8660-5bb0-8d9e-263127522d3f' AND frequency_rank = 102886 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1288, level = 'A2' WHERE word_id = 'f8660e9f-8660-5bb0-8d9e-263127522d3f' AND frequency_rank = 102886 AND level = 'C2';
UPDATE words SET frequency_rank = 1349 WHERE id = '57ac52ed-4f40-56a7-8b34-33dbb574d04a' AND frequency_rank = 105365;
UPDATE word_categories SET frequency_rank = 1349 WHERE word_id = '57ac52ed-4f40-56a7-8b34-33dbb574d04a' AND frequency_rank = 105365;
UPDATE words SET frequency_rank = 1399, level = 'A2' WHERE id = '97c8326b-3d79-5b75-aa9c-00bce0313181' AND frequency_rank = 105005 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1399, level = 'A2' WHERE word_id = '97c8326b-3d79-5b75-aa9c-00bce0313181' AND frequency_rank = 105005 AND level = 'C2';
UPDATE words SET frequency_rank = 1409, level = 'A2' WHERE id = '6cfbdcaa-4eee-5a85-abb6-bce3d8485b67' AND frequency_rank = 33417 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1409, level = 'A2' WHERE word_id = '6cfbdcaa-4eee-5a85-abb6-bce3d8485b67' AND frequency_rank = 33417 AND level = 'C2';
UPDATE words SET frequency_rank = 1469, level = 'A2' WHERE id = '974a6faf-af08-55b9-bdec-bc323e50862e' AND frequency_rank = 50803 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1469, level = 'A2' WHERE word_id = '974a6faf-af08-55b9-bdec-bc323e50862e' AND frequency_rank = 50803 AND level = 'C2';
UPDATE words SET frequency_rank = 1659 WHERE id = 'be5dfbaf-d3c5-5876-903c-a93b8c1e70d3' AND frequency_rank = 104412;
UPDATE word_categories SET frequency_rank = 1659 WHERE word_id = 'be5dfbaf-d3c5-5876-903c-a93b8c1e70d3' AND frequency_rank = 104412;
UPDATE words SET frequency_rank = 1661, level = 'B1' WHERE id = 'f839fbcf-0c3e-5158-82bf-53b44a504130' AND frequency_rank = 25401 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1661, level = 'B1' WHERE word_id = 'f839fbcf-0c3e-5158-82bf-53b44a504130' AND frequency_rank = 25401 AND level = 'C2';
UPDATE words SET frequency_rank = 1694, level = 'B1' WHERE id = '43976b56-4d45-5864-bf45-b6d32ec701a8' AND frequency_rank = 104675 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1694, level = 'B1' WHERE word_id = '43976b56-4d45-5864-bf45-b6d32ec701a8' AND frequency_rank = 104675 AND level = 'C2';
UPDATE words SET frequency_rank = 1729 WHERE id = 'dda5dc6e-85e5-5122-89eb-7cda6402953e' AND frequency_rank = 105042;
UPDATE word_categories SET frequency_rank = 1729 WHERE word_id = 'dda5dc6e-85e5-5122-89eb-7cda6402953e' AND frequency_rank = 105042;
UPDATE words SET frequency_rank = 1737 WHERE id = '3c5fd4fd-8928-5866-8880-47db8ee853b3' AND frequency_rank = 11462;
UPDATE word_categories SET frequency_rank = 1737 WHERE word_id = '3c5fd4fd-8928-5866-8880-47db8ee853b3' AND frequency_rank = 11462;
UPDATE words SET frequency_rank = 1815 WHERE id = 'd5aaafcb-22d3-5ff7-9724-c47a140f76b7' AND frequency_rank = 104159;
UPDATE word_categories SET frequency_rank = 1815 WHERE word_id = 'd5aaafcb-22d3-5ff7-9724-c47a140f76b7' AND frequency_rank = 104159;
UPDATE words SET frequency_rank = 1823 WHERE id = 'b9a84282-8d4a-5304-b1ff-02704d6b60fd' AND frequency_rank = 104468;
UPDATE word_categories SET frequency_rank = 1823 WHERE word_id = 'b9a84282-8d4a-5304-b1ff-02704d6b60fd' AND frequency_rank = 104468;
UPDATE words SET frequency_rank = 1833, level = 'B1' WHERE id = 'fd197519-a459-5e93-b135-c8e76788aef7' AND frequency_rank = 105235 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1833, level = 'B1' WHERE word_id = 'fd197519-a459-5e93-b135-c8e76788aef7' AND frequency_rank = 105235 AND level = 'C2';
UPDATE words SET frequency_rank = 1875 WHERE id = 'c7289dd4-c907-57f7-adf0-2c8d97cf766a' AND frequency_rank = 105422;
UPDATE word_categories SET frequency_rank = 1875 WHERE word_id = 'c7289dd4-c907-57f7-adf0-2c8d97cf766a' AND frequency_rank = 105422;
UPDATE words SET frequency_rank = 1943, level = 'B1' WHERE id = 'f00b64a5-3837-5bc1-ace2-6465cebb4a52' AND frequency_rank = 101565 AND level = 'C2';
UPDATE word_categories SET frequency_rank = 1943, level = 'B1' WHERE word_id = 'f00b64a5-3837-5bc1-ace2-6465cebb4a52' AND frequency_rank = 101565 AND level = 'C2';
UPDATE words SET frequency_rank = 1969 WHERE id = '716b263a-5a80-5f00-8ce4-a0e1ea3a60fe' AND frequency_rank = 10294;
UPDATE word_categories SET frequency_rank = 1969 WHERE word_id = '716b263a-5a80-5f00-8ce4-a0e1ea3a60fe' AND frequency_rank = 10294;
UPDATE words SET frequency_rank = 1980 WHERE id = '6b13a645-13d8-5627-b5c6-24dafcac3d11' AND frequency_rank = 103869;
UPDATE word_categories SET frequency_rank = 1980 WHERE word_id = '6b13a645-13d8-5627-b5c6-24dafcac3d11' AND frequency_rank = 103869;
UPDATE dataset_meta SET value = '0.8.15' WHERE key = 'dataset_version' AND value = '0.8.14';
UPDATE dataset_meta SET value = '238' WHERE key = 'level_category_count:A1:abstract' AND value = '237';
UPDATE dataset_meta SET value = '256' WHERE key = 'level_category_count:A1:action' AND value = '251';
UPDATE dataset_meta SET value = '27' WHERE key = 'level_category_count:A1:travel' AND value = '25';
UPDATE dataset_meta SET value = '291' WHERE key = 'level_category_count:A2:abstract' AND value = '288';
UPDATE dataset_meta SET value = '340' WHERE key = 'level_category_count:A2:action' AND value = '331';
UPDATE dataset_meta SET value = '28' WHERE key = 'level_category_count:A2:body' AND value = '27';
UPDATE dataset_meta SET value = '44' WHERE key = 'level_category_count:A2:money' AND value = '43';
UPDATE dataset_meta SET value = '61' WHERE key = 'level_category_count:A2:nature' AND value = '60';
UPDATE dataset_meta SET value = '111' WHERE key = 'level_category_count:A2:person' AND value = '110';
UPDATE dataset_meta SET value = '71' WHERE key = 'level_category_count:A2:science' AND value = '69';
UPDATE dataset_meta SET value = '39' WHERE key = 'level_category_count:A2:sport' AND value = '38';
UPDATE dataset_meta SET value = '56' WHERE key = 'level_category_count:A2:time' AND value = '55';
UPDATE dataset_meta SET value = '650' WHERE key = 'level_category_count:B1:action' AND value = '647';
UPDATE dataset_meta SET value = '76' WHERE key = 'level_category_count:B1:event' AND value = '75';
UPDATE dataset_meta SET value = '509' WHERE key = 'level_category_count:B1:quality' AND value = '508';
UPDATE dataset_meta SET value = '184' WHERE key = 'level_category_count:B1:work' AND value = '183';
UPDATE dataset_meta SET value = '2743' WHERE key = 'level_category_count:C2:abstract' AND value = '2747';
UPDATE dataset_meta SET value = '3280' WHERE key = 'level_category_count:C2:action' AND value = '3297';
UPDATE dataset_meta SET value = '636' WHERE key = 'level_category_count:C2:body' AND value = '637';
UPDATE dataset_meta SET value = '412' WHERE key = 'level_category_count:C2:event' AND value = '413';
UPDATE dataset_meta SET value = '412' WHERE key = 'level_category_count:C2:money' AND value = '413';
UPDATE dataset_meta SET value = '708' WHERE key = 'level_category_count:C2:nature' AND value = '709';
UPDATE dataset_meta SET value = '2213' WHERE key = 'level_category_count:C2:person' AND value = '2214';
UPDATE dataset_meta SET value = '4128' WHERE key = 'level_category_count:C2:quality' AND value = '4129';
UPDATE dataset_meta SET value = '1775' WHERE key = 'level_category_count:C2:science' AND value = '1777';
UPDATE dataset_meta SET value = '290' WHERE key = 'level_category_count:C2:sport' AND value = '291';
UPDATE dataset_meta SET value = '262' WHERE key = 'level_category_count:C2:time' AND value = '263';
UPDATE dataset_meta SET value = '256' WHERE key = 'level_category_count:C2:travel' AND value = '258';
UPDATE dataset_meta SET value = '835' WHERE key = 'level_category_count:C2:work' AND value = '836';
UPDATE dataset_meta SET value = '1049' WHERE key = 'level_count:A1' AND value = '1044';
UPDATE dataset_meta SET value = '1210' WHERE key = 'level_count:A2' AND value = '1200';
UPDATE dataset_meta SET value = '2105' WHERE key = 'level_count:B1' AND value = '2101';
UPDATE dataset_meta SET value = '15556' WHERE key = 'level_count:C2' AND value = '15575';
