/**
 * Openjam REST API on Cloudflare Workers + D1.
 *
 * Read-only, public, unauthenticated. Edge-cached by Cloudflare.
 * Data comes from the Openjam dataset (https://github.com/amirj4m/openjam)
 * mirrored into D1 via `scripts/api/sqlite/build-data.py`.
 */

import { Hono } from "hono";
import { cors } from "hono/cors";

type Bindings = {
  DB: D1Database;
  RATE_LIMITER: { limit: (opts: { key: string }) => Promise<{ success: boolean }> };
  DATASET_VERSION: string;
  SCHEMA_VERSION: string;
};

const app = new Hono<{ Bindings: Bindings }>();

app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "OPTIONS"],
    maxAge: 86400,
  }),
);

// Per-IP rate limit: 60 req/min. Legitimate apps fit comfortably; bots
// and scrapers get 429. The limiter is a free Cloudflare primitive.
app.use("/v1/*", async (c, next) => {
  const ip = c.req.header("CF-Connecting-IP") ?? "anonymous";
  const { success } = await c.env.RATE_LIMITER.limit({ key: ip });
  if (!success) {
    return c.json(
      {
        error: "rate_limited",
        message: "Too many requests. Limit is 60 per minute per IP.",
      },
      429,
    );
  }
  await next();
});

// The dataset is static between releases, so successful GET responses are
// cached at the edge for a day (stale-while-revalidate for a week). This is
// what keeps repeated list/search queries from re-scanning D1: D1 bills by
// rows read, and an uncached list/search query used to visit ~20-35k rows.
// /v1/random is never cached, and neither are error responses.
app.use("/v1/*", async (c, next) => {
  const cacheable =
    c.req.method === "GET" && c.req.path !== "/v1/random";
  const cache =
    cacheable && typeof caches !== "undefined" ? caches.default : null;
  const cacheKey = cache ? new Request(c.req.url) : null;

  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  await next();

  if (c.res.status === 200 && cacheable) {
    c.header(
      "Cache-Control",
      "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800",
    );
    if (cache && cacheKey) {
      try {
        c.executionCtx.waitUntil(cache.put(cacheKey, c.res.clone()));
      } catch {
        // No execution context (local tests): skip storing, still serve.
      }
    }
  } else {
    c.header("Cache-Control", "no-store");
  }
});

// Inclusive/exclusive bounds for an index range scan equivalent to
// `col LIKE 'q%'`, without LIKE's full scan (SQLite only uses an index for
// LIKE under COLLATE NOCASE / case_sensitive_like, neither of which applies
// here). English values are stored lowercase and callers lowercase `q`, so
// the case-sensitive range matches the old case-insensitive LIKE results.
function prefixBounds(q: string): [string, string] {
  return [q, q + "\u{10FFFF}"];
}

// Contains (substring) search: an FTS5 trigram index narrows the scan to
// candidate rows and the original LIKE is kept as an exact filter over
// those candidates, so results are identical to the old full scan while
// reading ~candidate rows instead of ~20k words / ~35k translations.
// Queries the trigram index cannot represent faithfully keep the scan:
// under 3 characters (no trigram to look up), LIKE wildcards in the query
// (% and _ act as wildcards in the LIKE pattern, not literals), and
// combining marks (the trigram tokenizer folds them away, which could
// shrink a query under 3 effective characters and silently drop matches).
const COMBINING_MARK =
  /[\u0300-\u036F\u064B-\u065F\u0670\u06D6-\u06ED\u20D0-\u20FF\uFE20-\uFE2F]/;
function containsFtsOk(q: string): boolean {
  return (
    [...q].length >= 3 &&
    !q.includes("%") &&
    !q.includes("_") &&
    !COMBINING_MARK.test(q)
  );
}
function ftsPhrase(q: string): string {
  return `"${q.replace(/"/g, '""')}"`;
}

// Precomputed aggregate counts live in dataset_meta (word_count,
// level_count:<level>) so list totals don't COUNT(*) over the whole table.
// Returns null when the key is absent (older database), letting callers
// fall back to a COUNT query.
async function metaCount(db: D1Database, key: string): Promise<number | null> {
  const row = await db
    .prepare("SELECT value FROM dataset_meta WHERE key = ?")
    .bind(key)
    .first<{ value: string }>();
  if (!row) return null;
  const n = parseInt(row.value, 10);
  return Number.isFinite(n) ? n : null;
}

// --- Root: human-readable index of the API ---
app.get("/", (c) =>
  c.json({
    name: "Openjam API",
    description:
      "Open multilingual English vocabulary database, MIT-licensed.",
    homepage: "https://github.com/amirj4m/openjam",
    dataset_version: c.env.DATASET_VERSION,
    schema_version: c.env.SCHEMA_VERSION,
    license: "MIT",
    endpoints: [
      "GET /v1/meta",
      "GET /v1/words?level=A1&lang=fa&category=food&limit=100&offset=0",
      "GET /v1/words/:english (resolves inflections via word_forms)",
      "GET /v1/words/:english/audio?variant=us",
      "GET /v1/words/:english/translations/:lang",
      "GET /v1/lookup?q=ran  (form -> lemma)",
      "GET /v1/expressions?level=B1&limit=100&offset=0&detail=full|summary",
      "GET /v1/expressions/:phrase  (multiword expressions, e.g. phrasal verbs)",
      "GET /v1/random?level=B1&lang=fa&category=food",
      "GET /v1/categories/groups  (12 main groups -> 35 leaves, fa+en names)",
      "GET /v1/categories",
      "GET /v1/categories/:slug/words",
      "GET /v1/search?q=...&from=en|fa&mode=prefix|contains|exact&limit=20",
      "GET /v1/autocomplete?q=...&lang=en|fa&limit=10",
      "GET /v1/bulk/manifest",
      "GET /v1/bulk/category/:slug?lang=fa",
      "GET /v1/books  (optional layer — exam/book vocab lists)",
      "GET /v1/books/:slug",
      "GET /v1/books/:slug/words?lang=fa&group=lesson-1",
    ],
  }),
);

// --- /v1/meta ---
app.get("/v1/meta", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT key, value FROM dataset_meta",
  ).all<{ key: string; value: string }>();
  const meta = Object.fromEntries(results.map((r) => [r.key, r.value]));
  return c.json(meta);
});

// --- /v1/words (list with filters) ---
app.get("/v1/words", async (c) => {
  const level = c.req.query("level");
  const lang = c.req.query("lang");
  const category = c.req.query("category");
  const limit = Math.min(parseInt(c.req.query("limit") || "50", 10), 500);
  const offset = parseInt(c.req.query("offset") || "0", 10);

  const wheres: string[] = [];
  const params: unknown[] = [];
  let from = "FROM words w";

  if (category) {
    from +=
      " JOIN word_categories wc ON wc.word_id = w.id" +
      " JOIN categories c ON c.id = wc.category_id";
    wheres.push("c.slug = ?");
    params.push(category);
  }
  if (level) {
    wheres.push("w.level = ?");
    params.push(level);
  }

  const whereSql = wheres.length ? "WHERE " + wheres.join(" AND ") : "";

  // Total from precomputed counts when possible: COUNT(*) here used to scan
  // the whole words table (or a whole level/category) on every request.
  // The join cannot duplicate a word (word_categories PK is
  // (word_id, category_id) and we filter on one category), so no DISTINCT.
  let total: number | null = null;
  if (!level && !category) {
    total = await metaCount(c.env.DB, "word_count");
  } else if (level && !category) {
    total = await metaCount(c.env.DB, `level_count:${level}`);
  } else if (category && !level) {
    try {
      const row = await c.env.DB
        .prepare("SELECT word_count FROM categories WHERE slug = ?")
        .bind(category)
        .first<{ word_count: number | null }>();
      total = row?.word_count ?? null;
    } catch {
      total = null; // word_count column not migrated yet
    }
  } else if (level && category) {
    // Precomputed into dataset_meta by build-data.py / migration. Null
    // (database not migrated yet) falls through to the COUNT below.
    total = await metaCount(
      c.env.DB,
      `level_category_count:${level}:${category}`,
    );
  }
  if (total === null) {
    // level+category: count category-first. The generic join lets the
    // planner scan the whole level (C2 = 16,321 words) probing
    // word_categories; category-first probes only the category's words.
    const countRow =
      level && category
        ? await c.env.DB
            .prepare(
              `SELECT COUNT(*) AS total
               FROM categories c
               CROSS JOIN word_categories wc ON wc.category_id = c.id
               CROSS JOIN words w ON w.id = wc.word_id
               WHERE c.slug = ? AND w.level = ?`,
            )
            .bind(category, level)
            .first<{ total: number }>()
        : await c.env.DB
            .prepare(`SELECT COUNT(*) AS total ${from} ${whereSql}`)
            .bind(...params)
            .first<{ total: number }>();
    total = countRow?.total ?? 0;
  }

  // Category lists walk word_categories in frequency order via the
  // denormalized indexes, so a page reads ~offset+limit index rows. The
  // generic join reads the WHOLE category (every word_categories row + a
  // words probe each, ~11k rows for `quality`) on every page, then sorts
  // -- paging a category at limit=50 was the remaining D1 rows_read
  // blowup (~4.3M rows to page all 35 categories). The level+category
  // variant filters on the denormalized wc.level and orders by
  // (frequency_rank, wc.english, wc.word_id): the english key reproduces
  // the old plan's tie order (idx_words_level_freq_order), so responses
  // are unchanged.
  const { results: wordRows } =
    category && !level
      ? await c.env.DB
          .prepare(
            `SELECT w.id, w.english, w.frequency_rank, w.level, w.level_source
             FROM word_categories wc
             JOIN words w ON w.id = wc.word_id
             WHERE wc.category_id =
               (SELECT id FROM categories WHERE slug = ?)
             ORDER BY wc.frequency_rank IS NULL, wc.frequency_rank ASC
             LIMIT ? OFFSET ?`,
          )
          .bind(category, limit, offset)
          .all<{
            id: string;
            english: string;
            frequency_rank: number | null;
            level: string | null;
            level_source: string | null;
          }>()
      : category && level
        ? await c.env.DB
            .prepare(
              `SELECT w.id, w.english, w.frequency_rank, w.level, w.level_source
               FROM word_categories wc
               JOIN words w ON w.id = wc.word_id
               WHERE wc.category_id =
                 (SELECT id FROM categories WHERE slug = ?)
                 AND wc.level = ?
               ORDER BY wc.frequency_rank IS NULL, wc.frequency_rank ASC,
                        wc.english ASC, wc.word_id ASC
               LIMIT ? OFFSET ?`,
            )
            .bind(category, level, limit, offset)
            .all<{
              id: string;
              english: string;
              frequency_rank: number | null;
              level: string | null;
              level_source: string | null;
            }>()
        : await c.env.DB
            .prepare(
              `SELECT w.id, w.english, w.frequency_rank, w.level, w.level_source
             ${from} ${whereSql}
             ORDER BY w.frequency_rank IS NULL, w.frequency_rank ASC
             LIMIT ? OFFSET ?`,
            )
            .bind(...params, limit, offset)
            .all<{
              id: string;
              english: string;
              frequency_rank: number | null;
              level: string | null;
              level_source: string | null;
            }>();

  // Optional: translations + categories per word when lang is given.
  // CROSS JOIN pins the join order (senses by word_id, then translations
  // by sense_id): left to itself the planner scans all ~35k translations
  // for the language and probes senses, ~70k rows read per request.
  let translationMap: Record<string, unknown[]> = {};
  if (lang && wordRows.length) {
    const ids = wordRows.map((w) => w.id);
    const placeholders = ids.map(() => "?").join(",");
    const { results: tRows } = await c.env.DB
      .prepare(
        `SELECT t.sense_id, t.meaning, t.example,
                s.word_id, s.part_of_speech, s.sense_order, s.definition_en
         FROM word_senses s
         CROSS JOIN sense_translations t ON t.sense_id = s.id
         WHERE s.word_id IN (${placeholders}) AND t.language_code = ?
         ORDER BY s.sense_order, s.part_of_speech, s.id`,
      )
      .bind(...ids, lang)
      .all<{
        sense_id: string;
        meaning: string;
        example: string | null;
        word_id: string;
        part_of_speech: string;
        sense_order: number;
        definition_en: string;
      }>();
    translationMap = {};
    for (const t of tRows) {
      (translationMap[t.word_id] ??= []).push({
        sense_id: t.sense_id,
        part_of_speech: t.part_of_speech,
        sense_order: t.sense_order,
        definition_en: t.definition_en,
        meaning: t.meaning,
        example: t.example,
      });
    }
  }

  const data = wordRows.map((w) => ({
    id: w.id,
    english: w.english,
    frequency_rank: w.frequency_rank,
    level: w.level,
    level_source: w.level_source,
    ...(lang ? { translations: translationMap[w.id] ?? [] } : {}),
  }));

  return c.json({
    data,
    meta: { total, limit, offset, filters: { level, lang, category } },
  });
});

// Helper: full word payload (used by /v1/words/:english and /v1/random)
//
// Sense ordering contract (all endpoints): a word's senses are ordered by
// sense_order first -- the dataset's curated per-part-of-speech primacy, so
// a word's primary sense (sense_order 1, e.g. the pronoun sense of `he`)
// leads the payload -- with part_of_speech and id as stable fallbacks.
// (Before stage 8 the API ordered by part_of_speech first, which buried
// curated primary senses behind alphabetical POS groups.)
async function fetchWordPayload(db: D1Database, english: string) {
  const word = await db
    .prepare(
      "SELECT id, english, frequency_rank, level, level_source, source_list FROM words WHERE english = ?",
    )
    .bind(english)
    .first<{
      id: string;
      english: string;
      frequency_rank: number | null;
      level: string | null;
      level_source: string | null;
      source_list: string | null;
    }>();
  if (!word) return null;

  const { results: senses } = await db
    .prepare(
      `SELECT id, part_of_speech, sense_order, definition_en, example_en
       FROM word_senses
       WHERE word_id = ?
       ORDER BY sense_order, part_of_speech, id`,
    )
    .bind(word.id)
    .all<{
      id: string;
      part_of_speech: string;
      sense_order: number;
      definition_en: string;
      example_en: string | null;
    }>();

  let translationsBySense: Record<string, unknown[]> = {};
  if (senses.length) {
    const senseIds = senses.map((s) => s.id);
    const ph = senseIds.map(() => "?").join(",");
    const { results: trs } = await db
      .prepare(
        `SELECT sense_id, language_code, meaning, example
         FROM sense_translations WHERE sense_id IN (${ph})`,
      )
      .bind(...senseIds)
      .all<{
        sense_id: string;
        language_code: string;
        meaning: string;
        example: string | null;
      }>();
    translationsBySense = {};
    for (const t of trs) {
      (translationsBySense[t.sense_id] ??= []).push({
        language_code: t.language_code,
        meaning: t.meaning,
        example: t.example,
      });
    }
  }

  const { results: cats } = await db
    .prepare(
      `SELECT c.slug, c.name_en FROM categories c
       JOIN word_categories wc ON wc.category_id = c.id
       WHERE wc.word_id = ?`,
    )
    .bind(word.id)
    .all<{ slug: string; name_en: string }>();

  const { results: phonetics } = await db
    .prepare(
      "SELECT variant, ipa, audio_url FROM word_phonetics WHERE word_id = ?",
    )
    .bind(word.id)
    .all<{ variant: string; ipa: string | null; audio_url: string | null }>();

  // Multiword expressions headed by this word (stage 9; additive field --
  // empty array for words that head no expression).
  const { results: expressions } = await db
    .prepare(
      `SELECT id, english, frequency_rank, level FROM expressions
       WHERE head_word_id = ? ORDER BY frequency_rank, english`,
    )
    .bind(word.id)
    .all<{
      id: string;
      english: string;
      frequency_rank: number | null;
      level: string | null;
    }>();

  return {
    ...word,
    senses: senses.map((s) => ({
      ...s,
      translations: translationsBySense[s.id] ?? [],
    })),
    categories: cats,
    phonetics,
    expressions,
  };
}

// --- /v1/words/:english (full word; falls back to inflection lookup) ---
app.get("/v1/words/:english", async (c) => {
  const queryWord = c.req.param("english").toLowerCase();

  // Fast path: direct lemma hit.
  let payload = await fetchWordPayload(c.env.DB, queryWord);
  if (payload) return c.json(payload);

  // Fallback: maybe it's an inflected form (ran -> run, children -> child).
  const formMatch = await c.env.DB
    .prepare(
      `SELECT w.english, f.form_type
       FROM word_forms f
       JOIN words w ON w.id = f.word_id
       WHERE f.form = ?
       LIMIT 1`,
    )
    .bind(queryWord)
    .first<{ english: string; form_type: string | null }>();

  if (!formMatch) {
    return c.json({ error: "word not found", queried: queryWord }, 404);
  }

  payload = await fetchWordPayload(c.env.DB, formMatch.english);
  if (!payload) {
    return c.json({ error: "word not found", queried: queryWord }, 404);
  }
  // Tell the caller we redirected from an inflected form.
  return c.json({
    ...payload,
    resolved_from: { queried: queryWord, form_type: formMatch.form_type },
  });
});

// --- Multiword expressions (stage 9) -------------------------------------
// Phrasal verbs and other multiword expressions live in parallel tables
// (expressions / expression_senses / expression_translations /
// expression_phonetics) linked to their head verb's words row, because
// words.english is single-token by dataset convention. These endpoints
// are purely additive: no existing payload changes shape except that
// fetchWordPayload now also carries an `expressions` array (empty for
// words that head no expression).
//
// Stage 14: the list endpoint paginates (limit/offset, as before) and the
// page is hydrated with a constant number of batched queries instead of
// 4 sequential queries per expression (151 expressions = ~600 round
// trips, ~29 s live). `detail=summary` returns lightweight rows (no
// senses/translations/phonetics) for clients that only need the index;
// the default stays `detail=full` with the exact pre-stage-14 payload.

type ExpressionRow = {
  id: string;
  english: string;
  frequency_rank: number | null;
  level: string | null;
  source_list: string | null;
  head_word_id: string;
  head_english: string;
};

const EXPRESSION_ROW_SQL = `
  SELECT e.id, e.english, e.frequency_rank, e.level, e.source_list,
         w.id AS head_word_id, w.english AS head_english
  FROM expressions e
  JOIN words w ON w.id = e.head_word_id`;

// Run `run` over id chunks of 90, keeping every statement under D1's
// ~100 bound-parameter limit, and concatenate the rows in chunk order.
async function inChunks<T>(
  ids: string[],
  run: (chunk: string[]) => Promise<T[]>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 90) {
    out.push(...(await run(ids.slice(i, i + 90))));
  }
  return out;
}

// Assemble full expression payloads for already-fetched expression rows.
// Batched equivalent of the old per-expression hydration: senses,
// translations and phonetics for the whole page come back in a handful
// of IN queries, and the assembled objects are identical in shape and
// ordering to what fetchExpressionPayload produced one by one.
async function hydrateExpressionPayloads(
  db: D1Database,
  rows: ExpressionRow[],
) {
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const senses = await inChunks(ids, async (chunk) => {
    const { results } = await db
      .prepare(
        `SELECT id, expression_id, sense_order, definition_en, example_en
         FROM expression_senses
         WHERE expression_id IN (${chunk.map(() => "?").join(",")})
         ORDER BY expression_id, sense_order, id`,
      )
      .bind(...chunk)
      .all<{
        id: string;
        expression_id: string;
        sense_order: number;
        definition_en: string;
        example_en: string | null;
      }>();
    return results;
  });

  const senseIds = senses.map((s) => s.id);
  const translations = senseIds.length
    ? await inChunks(senseIds, async (chunk) => {
        const { results } = await db
          .prepare(
            `SELECT sense_id, language_code, meaning, example
             FROM expression_translations
             WHERE sense_id IN (${chunk.map(() => "?").join(",")})`,
          )
          .bind(...chunk)
          .all<{
            sense_id: string;
            language_code: string;
            meaning: string;
            example: string | null;
          }>();
        return results;
      })
    : [];

  const phonetics = await inChunks(ids, async (chunk) => {
    const { results } = await db
      .prepare(
        `SELECT expression_id, variant, ipa, audio_url
         FROM expression_phonetics
         WHERE expression_id IN (${chunk.map(() => "?").join(",")})`,
      )
      .bind(...chunk)
      .all<{
        expression_id: string;
        variant: string;
        ipa: string | null;
        audio_url: string | null;
      }>();
    return results;
  });

  const translationsBySense = new Map<string, unknown[]>();
  for (const t of translations) {
    const { sense_id, ...rest } = t;
    const arr = translationsBySense.get(sense_id) ?? [];
    arr.push(rest);
    translationsBySense.set(sense_id, arr);
  }
  const sensesByExpression = new Map<string, unknown[]>();
  for (const s of senses) {
    const { expression_id, ...rest } = s;
    const arr = sensesByExpression.get(expression_id) ?? [];
    arr.push({ ...rest, translations: translationsBySense.get(s.id) ?? [] });
    sensesByExpression.set(expression_id, arr);
  }
  const phoneticsByExpression = new Map<string, unknown[]>();
  for (const p of phonetics) {
    const { expression_id, ...rest } = p;
    const arr = phoneticsByExpression.get(expression_id) ?? [];
    arr.push(rest);
    phoneticsByExpression.set(expression_id, arr);
  }

  return rows.map((r) => ({
    id: r.id,
    english: r.english,
    frequency_rank: r.frequency_rank,
    level: r.level,
    source_list: r.source_list,
    head_word: { id: r.head_word_id, english: r.head_english },
    senses: sensesByExpression.get(r.id) ?? [],
    phonetics: phoneticsByExpression.get(r.id) ?? [],
  }));
}

async function fetchExpressionPayload(db: D1Database, phrase: string) {
  const expr = await db
    .prepare(`${EXPRESSION_ROW_SQL} WHERE e.english = ?`)
    .bind(phrase)
    .first<ExpressionRow>();
  if (!expr) return null;
  const [payload] = await hydrateExpressionPayloads(db, [expr]);
  return payload;
}

function normalizePhrase(raw: string): string {
  return raw.toLowerCase().replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

// --- /v1/expressions (list with filters, paginated) ---
// Pages with limit (default 50, max 500) + offset; meta carries
// has_more/next_offset so clients can walk the whole list. The default
// detail=full returns the full payload per expression (batched
// hydration, same shape as the single-expression endpoint);
// detail=summary returns index rows only and skips hydration entirely.
app.get("/v1/expressions", async (c) => {
  const level = c.req.query("level");
  const detail = c.req.query("detail") === "summary" ? "summary" : "full";
  const limit = Math.min(parseInt(c.req.query("limit") || "50", 10), 500);
  const offset = parseInt(c.req.query("offset") || "0", 10);

  const where = level ? "WHERE level = ?" : "";
  const binds = level ? [level] : [];
  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM expressions ${where}`,
  )
    .bind(...binds)
    .first<{ n: number }>();
  const total = totalRow?.n ?? 0;

  const { results } = await c.env.DB.prepare(
    `${EXPRESSION_ROW_SQL} ${level ? "WHERE e.level = ?" : ""}
     ORDER BY e.frequency_rank, e.english LIMIT ? OFFSET ?`,
  )
    .bind(...binds, limit, offset)
    .all<ExpressionRow>();

  const data =
    detail === "summary"
      ? results.map((r) => ({
          id: r.id,
          english: r.english,
          frequency_rank: r.frequency_rank,
          level: r.level,
          source_list: r.source_list,
          head_word: { id: r.head_word_id, english: r.head_english },
        }))
      : await hydrateExpressionPayloads(c.env.DB, results);

  const hasMore = offset + data.length < total;
  return c.json({
    data,
    meta: {
      total,
      limit,
      offset,
      detail,
      has_more: hasMore,
      next_offset: hasMore ? offset + data.length : null,
      filters: { level },
    },
  });
});

// --- /v1/expressions/:phrase (full expression) ---
app.get("/v1/expressions/:phrase", async (c) => {
  const phrase = normalizePhrase(c.req.param("phrase"));
  const payload = await fetchExpressionPayload(c.env.DB, phrase);
  if (!payload) {
    return c.json({ error: "expression not found", queried: phrase }, 404);
  }
  return c.json(payload);
});

// --- /v1/lookup (form -> lemma, lightweight) ---
// Cheap endpoint when the app only needs to know "what's the canonical word
// for 'ran'?" without fetching the full word payload.
app.get("/v1/lookup", async (c) => {
  const q = c.req.query("q")?.trim().toLowerCase();
  if (!q) return c.json({ error: "q parameter required" }, 400);

  // Exact lemma?
  const direct = await c.env.DB
    .prepare("SELECT english FROM words WHERE english = ?")
    .bind(q)
    .first<{ english: string }>();
  if (direct) {
    return c.json({ form: q, lemma: direct.english, form_type: "base", exact: true });
  }

  // Inflected form?
  const inflected = await c.env.DB
    .prepare(
      `SELECT w.english, f.form_type
       FROM word_forms f
       JOIN words w ON w.id = f.word_id
       WHERE f.form = ?`,
    )
    .bind(q)
    .all<{ english: string; form_type: string | null }>();

  if (!inflected.results.length) {
    return c.json({ error: "no match", queried: q }, 404);
  }

  // Multiple lemmas may share an inflection (rare). Return all.
  return c.json({
    form: q,
    exact: false,
    matches: inflected.results.map((m) => ({
      lemma: m.english,
      form_type: m.form_type,
    })),
  });
});

// --- /v1/words/:english/audio?variant=us (uk is not offered; it 404s) ---
// 302 redirects to the MP3 on R2. Lets apps use <audio src="..."> directly
// without doing a JSON fetch first.
app.get("/v1/words/:english/audio", async (c) => {
  const english = c.req.param("english").toLowerCase();
  const variant = c.req.query("variant") ?? "us";

  const row = await c.env.DB
    .prepare(
      `SELECT p.audio_url
       FROM word_phonetics p
       JOIN words w ON w.id = p.word_id
       WHERE w.english = ? AND p.variant = ?`,
    )
    .bind(english, variant)
    .first<{ audio_url: string | null }>();

  if (!row?.audio_url) {
    return c.json({ error: "audio not available", english, variant }, 404);
  }
  return c.redirect(row.audio_url, 302);
});

// --- /v1/words/:english/translations/:lang ---
app.get("/v1/words/:english/translations/:lang", async (c) => {
  const english = c.req.param("english").toLowerCase();
  const lang = c.req.param("lang");

  const { results } = await c.env.DB
    .prepare(
      `SELECT s.part_of_speech, s.sense_order, s.definition_en, s.example_en,
              t.meaning, t.example
       FROM words w
       JOIN word_senses s ON s.word_id = w.id
       JOIN sense_translations t ON t.sense_id = s.id
       WHERE w.english = ? AND t.language_code = ?
       ORDER BY s.sense_order, s.part_of_speech, s.id`,
    )
    .bind(english, lang)
    .all();

  if (!results.length) {
    return c.json({ error: "no translations found", english, lang }, 404);
  }
  return c.json({ english, language: lang, senses: results });
});

// --- /v1/random ---
app.get("/v1/random", async (c) => {
  const level = c.req.query("level");
  const category = c.req.query("category");

  const wheres: string[] = [];
  const params: unknown[] = [];
  let from = "FROM words w";
  if (category) {
    from +=
      " JOIN word_categories wc ON wc.word_id = w.id" +
      " JOIN categories c ON c.id = wc.category_id";
    wheres.push("c.slug = ?");
    params.push(category);
  }
  if (level) {
    wheres.push("w.level = ?");
    params.push(level);
  }
  const whereSql = wheres.length ? "WHERE " + wheres.join(" AND ") : "";

  // ORDER BY RANDOM() scans and sorts the whole table (~20k rows read per
  // request). Instead sample by rowid: rowids are dense (1..word_count),
  // so a random rowid probe reads ~1 row. With filters, probe batches of
  // random rowids (kept under D1's ~100 bound-parameter limit) and keep a
  // match; only if sampling keeps missing (very rare filter, or no match
  // at all) fall back to the original ORDER BY RANDOM() query, which also
  // preserves the 404 behaviour for filters that match nothing.
  const maxRow = await c.env.DB
    .prepare("SELECT MAX(rowid) AS m FROM words")
    .first<{ m: number | null }>();
  const maxRowid = maxRow?.m ?? 0;
  if (!maxRowid) return c.json({ error: "no matching word" }, 404);
  const randomRowid = () => 1 + Math.floor(Math.random() * maxRowid);

  let row: { english: string } | null = null;
  if (!level && !category) {
    row = await c.env.DB
      .prepare(
        "SELECT english FROM words WHERE rowid >= ? ORDER BY rowid LIMIT 1",
      )
      .bind(randomRowid())
      .first<{ english: string }>();
    if (!row) {
      row = await c.env.DB
        .prepare("SELECT english FROM words ORDER BY rowid LIMIT 1")
        .first<{ english: string }>();
    }
  } else {
    for (let attempt = 0; attempt < 4 && !row; attempt++) {
      const ids = Array.from({ length: 90 }, randomRowid);
      const placeholders = ids.map(() => "?").join(",");
      const { results } = await c.env.DB
        .prepare(
          `SELECT w.english ${from}
           WHERE w.rowid IN (${placeholders})${wheres.length ? " AND " + wheres.join(" AND ") : ""}
           LIMIT 16`,
        )
        .bind(...ids, ...params)
        .all<{ english: string }>();
      if (results.length) {
        row = results[Math.floor(Math.random() * results.length)];
      }
    }
    if (!row) {
      row = await c.env.DB
        .prepare(`SELECT w.english ${from} ${whereSql} ORDER BY RANDOM() LIMIT 1`)
        .bind(...params)
        .first<{ english: string }>();
    }
  }

  if (!row) return c.json({ error: "no matching word" }, 404);

  const payload = await fetchWordPayload(c.env.DB, row.english);
  return c.json(payload);
});

// 12 top-level groups that bucket the 35 flat categories. Designed for a
// vocab-learning home screen: small enough to show all at once, each group
// has 2-5 leaves so drilling in stays meaningful. name_fa is the Persian
// label apps in fa locale can show directly; name_en is the fallback.
const CATEGORY_GROUPS: {
  slug: string;
  name_en: string;
  name_fa: string;
  children: { slug: string; name_en: string; name_fa: string }[];
}[] = [
  {
    slug: "food-drink",
    name_en: "Food & drink",
    name_fa: "غذا و نوشیدنی",
    children: [
      { slug: "food", name_en: "Food", name_fa: "غذا" },
      { slug: "drink", name_en: "Drink", name_fa: "نوشیدنی" },
    ],
  },
  {
    slug: "people-family",
    name_en: "People & family",
    name_fa: "افراد و خانواده",
    children: [
      { slug: "family", name_en: "Family", name_fa: "خانواده" },
      { slug: "person", name_en: "People", name_fa: "مردم" },
      { slug: "profession", name_en: "Professions", name_fa: "شغل‌ها" },
      { slug: "relationship", name_en: "Relationships", name_fa: "روابط" },
    ],
  },
  {
    slug: "body-health",
    name_en: "Body & health",
    name_fa: "بدن و سلامت",
    children: [
      { slug: "body", name_en: "Body parts", name_fa: "اعضای بدن" },
      { slug: "health", name_en: "Health & medicine", name_fa: "سلامت و پزشکی" },
    ],
  },
  {
    slug: "nature-animals",
    name_en: "Nature & animals",
    name_fa: "طبیعت و حیوانات",
    children: [
      { slug: "animal", name_en: "Animals", name_fa: "حیوانات" },
      { slug: "plant", name_en: "Plants", name_fa: "گیاهان" },
      { slug: "nature", name_en: "Nature & weather", name_fa: "طبیعت و آب‌وهوا" },
    ],
  },
  {
    slug: "home-objects",
    name_en: "Home & objects",
    name_fa: "خانه و اشیاء",
    children: [
      { slug: "home", name_en: "Home", name_fa: "خانه" },
      { slug: "clothing", name_en: "Clothing", name_fa: "لباس" },
      { slug: "tool", name_en: "Tools & devices", name_fa: "ابزار و وسایل" },
    ],
  },
  {
    slug: "places-travel",
    name_en: "Places & travel",
    name_fa: "مکان و سفر",
    children: [
      { slug: "place", name_en: "Places", name_fa: "مکان‌ها" },
      { slug: "country", name_en: "Countries", name_fa: "کشورها" },
      { slug: "city", name_en: "Cities", name_fa: "شهرها" },
      { slug: "travel", name_en: "Travel", name_fa: "سفر" },
      { slug: "vehicle", name_en: "Vehicles & transport", name_fa: "وسایل نقلیه" },
    ],
  },
  {
    slug: "work-money",
    name_en: "Work & money",
    name_fa: "کار و پول",
    children: [
      { slug: "work", name_en: "Work & business", name_fa: "کار و کسب‌وکار" },
      { slug: "money", name_en: "Money & finance", name_fa: "پول و مالی" },
    ],
  },
  {
    slug: "society-culture",
    name_en: "Society & culture",
    name_fa: "جامعه و فرهنگ",
    children: [
      { slug: "society", name_en: "Society & politics", name_fa: "جامعه و سیاست" },
      { slug: "religion", name_en: "Religion", name_fa: "دین" },
      { slug: "media", name_en: "Media & communication", name_fa: "رسانه و ارتباطات" },
      { slug: "arts", name_en: "Arts & culture", name_fa: "هنر و فرهنگ" },
    ],
  },
  {
    slug: "science-tech",
    name_en: "Science & technology",
    name_fa: "علم و فناوری",
    children: [
      { slug: "science", name_en: "Science", name_fa: "علم" },
      { slug: "technology", name_en: "Technology", name_fa: "فناوری" },
    ],
  },
  {
    slug: "sport-action",
    name_en: "Sports & activity",
    name_fa: "ورزش و فعالیت",
    children: [
      { slug: "sport", name_en: "Sports & games", name_fa: "ورزش و بازی" },
      { slug: "action", name_en: "Actions & movement", name_fa: "اعمال و حرکت" },
      { slug: "event", name_en: "Events", name_fa: "رویدادها" },
    ],
  },
  {
    slug: "feelings-qualities",
    name_en: "Feelings & qualities",
    name_fa: "احساسات و توصیف",
    children: [
      { slug: "emotion", name_en: "Emotions", name_fa: "احساسات" },
      { slug: "quality", name_en: "Qualities & descriptions", name_fa: "ویژگی‌ها" },
      { slug: "abstract", name_en: "Abstract concepts", name_fa: "مفاهیم انتزاعی" },
    ],
  },
  {
    slug: "time-learning",
    name_en: "Time & learning",
    name_fa: "زمان و آموزش",
    children: [
      { slug: "time", name_en: "Time", name_fa: "زمان" },
      { slug: "school", name_en: "School & education", name_fa: "آموزش" },
    ],
  },
];

// --- /v1/categories/groups (hierarchical: 12 groups -> 35 leaves) ---
// Built for vocab-learning UX: home screen shows the 12 groups; tap a group
// to reveal its 2-5 leaf categories with their word counts.
// Category word counts are precomputed into categories.word_count at build
// time; the GROUP BY over word_categories scanned ~41k rows per request.
// Falls back to the aggregate query on databases without the column/values.
async function categoryCounts(
  db: D1Database,
): Promise<{ slug: string; name_en: string; word_count: number }[]> {
  try {
    const { results } = await db
      .prepare(
        "SELECT slug, name_en, word_count FROM categories WHERE word_count IS NOT NULL",
      )
      .all<{ slug: string; name_en: string; word_count: number }>();
    if (results.length) return results;
  } catch {
    // word_count column not migrated yet: fall through to the aggregate.
  }
  const { results } = await db
    .prepare(
      `SELECT c.slug, c.name_en, COUNT(wc.word_id) AS word_count
       FROM categories c
       LEFT JOIN word_categories wc ON wc.category_id = c.id
       GROUP BY c.id`,
    )
    .all<{ slug: string; name_en: string; word_count: number }>();
  return results;
}

app.get("/v1/categories/groups", async (c) => {
  const counts = await categoryCounts(c.env.DB);
  const countBySlug = new Map(counts.map((r) => [r.slug, r.word_count]));

  const groups = CATEGORY_GROUPS.map((g) => {
    const children = g.children.map((leaf) => ({
      slug: leaf.slug,
      name_en: leaf.name_en,
      name_fa: leaf.name_fa,
      word_count: countBySlug.get(leaf.slug) ?? 0,
    }));
    const total = children.reduce((s, l) => s + l.word_count, 0);
    return {
      slug: g.slug,
      name_en: g.name_en,
      name_fa: g.name_fa,
      word_count: total,
      children,
    };
  });

  return c.json({ groups });
});

// --- /v1/categories ---
app.get("/v1/categories", async (c) => {
  const counts = await categoryCounts(c.env.DB);
  const data = [...counts].sort((a, b) => b.word_count - a.word_count);
  return c.json({ data });
});

// --- /v1/categories/:slug/words ---
app.get("/v1/categories/:slug/words", async (c) => {
  const slug = c.req.param("slug");
  const limit = Math.min(parseInt(c.req.query("limit") || "50", 10), 500);
  const offset = parseInt(c.req.query("offset") || "0", 10);
  const lang = c.req.query("lang");

  // Denormalized frequency order (see /v1/words): a page reads
  // ~offset+limit index rows instead of the whole category.
  const { results: wordRows } = await c.env.DB
    .prepare(
      `SELECT w.id, w.english, w.frequency_rank, w.level, w.level_source
       FROM word_categories wc
       JOIN words w ON w.id = wc.word_id
       WHERE wc.category_id =
         (SELECT id FROM categories WHERE slug = ?)
       ORDER BY wc.frequency_rank IS NULL, wc.frequency_rank ASC
       LIMIT ? OFFSET ?`,
    )
    .bind(slug, limit, offset)
    .all<{
      id: string;
      english: string;
      frequency_rank: number | null;
      level: string | null;
      level_source: string | null;
    }>();

  let translationMap: Record<string, unknown[]> = {};
  if (lang && wordRows.length) {
    const ids = wordRows.map((w) => w.id);
    const ph = ids.map(() => "?").join(",");
    const { results: tRows } = await c.env.DB
      .prepare(
        `SELECT t.meaning, t.example, s.word_id, s.part_of_speech, s.sense_order
         FROM word_senses s
         CROSS JOIN sense_translations t ON t.sense_id = s.id
         WHERE s.word_id IN (${ph}) AND t.language_code = ?
         ORDER BY s.sense_order, s.part_of_speech, s.id`,
      )
      .bind(...ids, lang)
      .all<{
        meaning: string;
        example: string | null;
        word_id: string;
        part_of_speech: string;
        sense_order: number;
      }>();
    for (const t of tRows) {
      (translationMap[t.word_id] ??= []).push({
        part_of_speech: t.part_of_speech,
        sense_order: t.sense_order,
        meaning: t.meaning,
        example: t.example,
      });
    }
  }

  const data = wordRows.map((w) => ({
    english: w.english,
    frequency_rank: w.frequency_rank,
    level: w.level,
    level_source: w.level_source,
    ...(lang ? { translations: translationMap[w.id] ?? [] } : {}),
  }));

  return c.json({ category: slug, data });
});

// --- /v1/search (English prefix/contains, or reverse from any language) ---
app.get("/v1/search", async (c) => {
  const q = c.req.query("q")?.trim();
  if (!q) return c.json({ error: "q parameter required" }, 400);

  const from = (c.req.query("from") ?? "en").toLowerCase();
  const mode = c.req.query("mode") ?? "prefix";
  const limit = Math.min(parseInt(c.req.query("limit") ?? "20", 10), 100);

  if (mode !== "prefix" && mode !== "contains" && mode !== "exact") {
    return c.json({ error: "mode must be prefix, contains, or exact" }, 400);
  }

  // Prefix mode uses an index range scan (see prefixBounds). Contains
  // mode narrows to FTS5 trigram candidates and keeps the substring LIKE
  // as an exact filter (see containsFtsOk); queries that cannot use the
  // index keep the LIKE scan (~20k words / ~35k translations), capped by
  // `limit`, with repeats absorbed by the edge cache. Prefer prefix.
  if (from === "en") {
    const ql = q.toLowerCase();
    const [lo, hi] = prefixBounds(ql);
    const fts = mode === "contains" && containsFtsOk(ql);
    const where =
      mode === "exact"
        ? "english = ?"
        : mode === "prefix"
          ? "english >= ? AND english < ?"
          : fts
            ? "rowid IN (SELECT rowid FROM words_fts WHERE words_fts MATCH ?) AND english LIKE ?"
            : "english LIKE ?";
    const binds =
      mode === "exact"
        ? [ql]
        : mode === "prefix"
          ? [lo, hi]
          : fts
            ? [ftsPhrase(ql), `%${ql}%`]
            : [`%${ql}%`];
    const { results } = await c.env.DB
      .prepare(
        `SELECT english, frequency_rank, level, level_source
         FROM words
         WHERE ${where}
         ORDER BY frequency_rank IS NULL, frequency_rank ASC
         LIMIT ?`,
      )
      .bind(...binds, limit)
      .all();
    return c.json({ query: q, from, mode, count: results.length, results });
  }

  // Reverse search: query against sense_translations.meaning for given language.
  const [lo, hi] = prefixBounds(q);
  if (mode === "contains" && containsFtsOk(q)) {
    // FTS-driven variant: the trigram index supplies candidate
    // translations and CROSS JOIN pins that drive order, so D1 probes
    // sense_translations by rowid instead of scanning the whole
    // language (a plain IN-subquery filter does not do this -- the
    // planner still scans). The LIKE stays as the exact filter, and
    // the extra ORDER BY keys (meaning, sense_id) reproduce the old
    // scan's tie order, so results are identical.
    const { results } = await c.env.DB
      .prepare(
        `SELECT DISTINCT w.english, w.frequency_rank, w.level, w.level_source,
                t.meaning AS matched_meaning,
                s.part_of_speech, s.definition_en
         FROM sense_translations_fts
         CROSS JOIN sense_translations t
           ON t.rowid = sense_translations_fts.rowid
         JOIN word_senses s ON s.id = t.sense_id
         JOIN words w ON w.id = s.word_id
         WHERE sense_translations_fts MATCH ?
           AND t.language_code = ? AND t.meaning LIKE ?
         ORDER BY w.frequency_rank IS NULL, w.frequency_rank ASC,
                  t.meaning ASC, t.sense_id ASC
         LIMIT ?`,
      )
      .bind(ftsPhrase(q), from, `%${q}%`, limit)
      .all();
    return c.json({ query: q, from, mode, count: results.length, results });
  }
  const where =
    mode === "exact"
      ? "t.meaning = ?"
      : mode === "prefix"
        ? "t.meaning >= ? AND t.meaning < ?"
        : "t.meaning LIKE ?";
  const binds =
    mode === "exact" ? [q] : mode === "prefix" ? [lo, hi] : [`%${q}%`];
  const { results } = await c.env.DB
    .prepare(
      `SELECT DISTINCT w.english, w.frequency_rank, w.level, w.level_source,
              t.meaning AS matched_meaning,
              s.part_of_speech, s.definition_en
       FROM sense_translations t
       JOIN word_senses s ON s.id = t.sense_id
       JOIN words w ON w.id = s.word_id
       WHERE t.language_code = ? AND ${where}
       ORDER BY w.frequency_rank IS NULL, w.frequency_rank ASC
       LIMIT ?`,
    )
    .bind(from, ...binds, limit)
    .all();
  return c.json({ query: q, from, mode, count: results.length, results });
});

// --- /v1/autocomplete (fast prefix suggestions) ---
app.get("/v1/autocomplete", async (c) => {
  const q = c.req.query("q")?.trim();
  if (!q) return c.json({ error: "q parameter required" }, 400);

  const lang = (c.req.query("lang") ?? "en").toLowerCase();
  const limit = Math.min(parseInt(c.req.query("limit") ?? "10", 10), 50);

  if (lang === "en") {
    const [lo, hi] = prefixBounds(q.toLowerCase());
    const { results } = await c.env.DB
      .prepare(
        `SELECT english
         FROM words
         WHERE english >= ? AND english < ?
         ORDER BY frequency_rank IS NULL, frequency_rank ASC
         LIMIT ?`,
      )
      .bind(lo, hi, limit)
      .all<{ english: string }>();
    return c.json({ suggestions: results.map((r) => r.english) });
  }

  const [lo, hi] = prefixBounds(q);
  const { results } = await c.env.DB
    .prepare(
      `SELECT DISTINCT t.meaning
       FROM sense_translations t
       WHERE t.language_code = ? AND t.meaning >= ? AND t.meaning < ?
       LIMIT ?`,
    )
    .bind(lang, lo, hi, limit)
    .all<{ meaning: string }>();
  return c.json({ suggestions: results.map((r) => r.meaning) });
});

// --- /v1/bulk/manifest (points to GitHub raw URLs for bulk download) ---
app.get("/v1/bulk/manifest", async (c) => {
  const ghRaw = "https://raw.githubusercontent.com/amirj4m/openjam/main/data/json";
  const meta = await c.env.DB
    .prepare("SELECT value FROM dataset_meta WHERE key = 'dataset_version'")
    .first<{ value: string }>();
  return c.json({
    dataset_version: meta?.value ?? c.env.DATASET_VERSION,
    note: "Bulk files live in the public GitHub repo. Fetch directly for first-launch sync.",
    files: {
      words: `${ghRaw}/words_en.json`,
      categories: `${ghRaw}/categories.json`,
      word_categories: `${ghRaw}/word_categories.json`,
      translations: {
        fa: `${ghRaw}/translations_fa.json`,
      },
      expressions: `${ghRaw}/expressions.json`,
    },
    sync_strategy: {
      first_launch: "Fetch all files in `files`, store locally, record dataset_version.",
      check_for_updates: "Periodically GET /v1/meta; if dataset_version > local, refetch.",
    },
  });
});

// --- /v1/bulk/category/:slug (whole category with senses+translations in one response) ---
// Uses a single JOIN query to avoid D1's per-statement parameter limit (~100).
app.get("/v1/bulk/category/:slug", async (c) => {
  const slug = c.req.param("slug");
  const lang = c.req.query("lang") ?? "fa";

  const cat = await c.env.DB
    .prepare("SELECT id, slug, name_en FROM categories WHERE slug = ?")
    .bind(slug)
    .first<{ id: string; slug: string; name_en: string }>();
  if (!cat) return c.json({ error: "category not found", slug }, 404);

  const { results: rows } = await c.env.DB
    .prepare(
      `SELECT
         w.id AS word_id, w.english, w.frequency_rank, w.level, w.level_source,
         s.id AS sense_id, s.part_of_speech, s.sense_order,
         s.definition_en, s.example_en,
         t.meaning, t.example
       FROM words w
       JOIN word_categories wc ON wc.word_id = w.id
       JOIN word_senses s ON s.word_id = w.id
       LEFT JOIN sense_translations t
         ON t.sense_id = s.id AND t.language_code = ?
       WHERE wc.category_id = ?
       ORDER BY w.frequency_rank IS NULL, w.frequency_rank ASC,
                s.sense_order, s.part_of_speech, s.id`,
    )
    .bind(lang, cat.id)
    .all<{
      word_id: string;
      english: string;
      frequency_rank: number | null;
      level: string | null;
      level_source: string | null;
      sense_id: string;
      part_of_speech: string;
      sense_order: number;
      definition_en: string;
      example_en: string | null;
      meaning: string | null;
      example: string | null;
    }>();

  // Pivot the flat join into nested words -> senses -> translations.
  const wordMap = new Map<string, {
    id: string;
    english: string;
    frequency_rank: number | null;
    level: string | null;
    level_source: string | null;
    senses: Map<string, {
      id: string;
      part_of_speech: string;
      sense_order: number;
      definition_en: string;
      example_en: string | null;
      translations: { meaning: string; example: string | null }[];
    }>;
  }>();

  for (const r of rows) {
    let w = wordMap.get(r.word_id);
    if (!w) {
      w = {
        id: r.word_id,
        english: r.english,
        frequency_rank: r.frequency_rank,
        level: r.level,
        level_source: r.level_source,
        senses: new Map(),
      };
      wordMap.set(r.word_id, w);
    }
    let s = w.senses.get(r.sense_id);
    if (!s) {
      s = {
        id: r.sense_id,
        part_of_speech: r.part_of_speech,
        sense_order: r.sense_order,
        definition_en: r.definition_en,
        example_en: r.example_en,
        translations: [],
      };
      w.senses.set(r.sense_id, s);
    }
    if (r.meaning) {
      s.translations.push({ meaning: r.meaning, example: r.example });
    }
  }

  const words = Array.from(wordMap.values()).map((w) => ({
    id: w.id,
    english: w.english,
    frequency_rank: w.frequency_rank,
    level: w.level,
    level_source: w.level_source,
    senses: Array.from(w.senses.values()),
  }));

  return c.json({
    category: cat,
    language: lang,
    word_count: words.length,
    words,
  });
});

// =============================================================================
// Books layer (optional). These endpoints serve the curated vocabulary lists
// in books/<slug>/. The whole layer can be dropped without affecting the
// rest of the API (drop tables book_lists + book_list_words, remove these
// handlers).
// =============================================================================

// --- /v1/books (list all books) ---
app.get("/v1/books", async (c) => {
  const { results } = await c.env.DB
    .prepare(
      `SELECT slug, name_en, name_fa, description, source_attribution,
              word_count, has_groups, group_label, group_label_fa
       FROM book_lists
       ORDER BY name_en`,
    )
    .all();
  return c.json({ data: results });
});

// --- /v1/books/:slug (book metadata) ---
app.get("/v1/books/:slug", async (c) => {
  const slug = c.req.param("slug");
  const book = await c.env.DB
    .prepare(
      `SELECT slug, name_en, name_fa, description, source_attribution,
              word_count, has_groups, group_label, group_label_fa
       FROM book_lists WHERE slug = ?`,
    )
    .bind(slug)
    .first();
  if (!book) return c.json({ error: "book not found", slug }, 404);

  // Also return the list of groups (lesson-1, sublist-1, ...) with counts.
  const { results: groups } = await c.env.DB
    .prepare(
      `SELECT group_name, COUNT(*) AS word_count
       FROM book_list_words WHERE book_slug = ? AND group_name IS NOT NULL
       GROUP BY group_name ORDER BY MIN(sort_order)`,
    )
    .bind(slug)
    .all();
  return c.json({ ...book, groups });
});

// --- /v1/books/:slug/words?lang=fa&group=lesson-1&limit=50&offset=0 ---
app.get("/v1/books/:slug/words", async (c) => {
  const slug = c.req.param("slug");
  const lang = c.req.query("lang");
  const group = c.req.query("group");
  const limit = Math.min(parseInt(c.req.query("limit") ?? "50", 10), 500);
  const offset = parseInt(c.req.query("offset") ?? "0", 10);

  // Make sure the book exists for a clean 404.
  const book = await c.env.DB
    .prepare("SELECT slug, name_en, name_fa FROM book_lists WHERE slug = ?")
    .bind(slug)
    .first<{ slug: string; name_en: string; name_fa: string | null }>();
  if (!book) return c.json({ error: "book not found", slug }, 404);

  // Pull memberships + the matching core word data in a single JOIN.
  const whereGroup = group ? " AND blw.group_name = ?" : "";
  const params: unknown[] = [slug];
  if (group) params.push(group);
  params.push(limit, offset);

  const { results } = await c.env.DB
    .prepare(
      `SELECT blw.english, blw.group_name, blw.sort_order,
              w.id AS word_id, w.frequency_rank, w.level, w.level_source
       FROM book_list_words blw
       LEFT JOIN words w ON w.id = blw.word_id
       WHERE blw.book_slug = ?${whereGroup}
       ORDER BY blw.sort_order, blw.english
       LIMIT ? OFFSET ?`,
    )
    .bind(...params)
    .all<{
      english: string;
      group_name: string | null;
      sort_order: number | null;
      word_id: string | null;
      frequency_rank: number | null;
      level: string | null;
      level_source: string | null;
    }>();

  // If lang is requested, hydrate translations for every word in the page.
  let translationsByWord: Record<string, unknown[]> = {};
  let phoneticsByWord: Record<string, unknown[]> = {};
  if (lang && results.length) {
    const wordIds = results.map((r) => r.word_id).filter((x): x is string => !!x);
    if (wordIds.length) {
      const ph = wordIds.map(() => "?").join(",");
      const { results: trs } = await c.env.DB
        .prepare(
          `SELECT s.word_id, s.part_of_speech, s.sense_order, t.meaning, t.example
           FROM word_senses s
           CROSS JOIN sense_translations t ON t.sense_id = s.id
           WHERE s.word_id IN (${ph}) AND t.language_code = ?
           ORDER BY s.word_id, s.sense_order, s.part_of_speech, s.id`,
        )
        .bind(...wordIds, lang)
        .all<{
          word_id: string;
          part_of_speech: string;
          sense_order: number;
          meaning: string;
          example: string | null;
        }>();
      for (const t of trs) {
        (translationsByWord[t.word_id] ??= []).push({
          part_of_speech: t.part_of_speech,
          sense_order: t.sense_order,
          meaning: t.meaning,
          example: t.example,
        });
      }

      const { results: phs } = await c.env.DB
        .prepare(
          `SELECT word_id, variant, ipa, audio_url
           FROM word_phonetics
           WHERE word_id IN (${ph})`,
        )
        .bind(...wordIds)
        .all<{
          word_id: string;
          variant: string;
          ipa: string | null;
          audio_url: string | null;
        }>();
      for (const p of phs) {
        (phoneticsByWord[p.word_id] ??= []).push({
          variant: p.variant,
          ipa: p.ipa,
          audio_url: p.audio_url,
        });
      }
    }
  }

  const data = results.map((r) => ({
    english: r.english,
    group: r.group_name,
    sort_order: r.sort_order,
    in_openjam: r.word_id != null,
    frequency_rank: r.frequency_rank,
    level: r.level,
    level_source: r.level_source,
    ...(lang && r.word_id
      ? {
          translations: translationsByWord[r.word_id] ?? [],
          phonetics: phoneticsByWord[r.word_id] ?? [],
        }
      : {}),
  }));

  return c.json({
    book,
    group: group ?? null,
    word_count: book ? data.length : 0,
    data,
  });
});

app.notFound((c) => c.json({ error: "not found", path: c.req.path }, 404));

app.onError((err, c) => {
  console.error(err);
  return c.json(
    { error: "internal error", message: err.message ?? String(err) },
    500,
  );
});

export default app;
