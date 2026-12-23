
const { assertInput } = require("./10-validation");

// 1. Extract query parameters, preserving repeated values.
function parseQuery(params) {
  const query = Object.create(null);

  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    query[key] = values.length === 1 ? values[0] : values;
  }

  return query;
}

// 2. Get one value. Reject repeated scalar parameters.
function single(query, key, fallback) {
  const value = query[key];

  assertInput(
    !Array.isArray(value),
    400,
    `"${key}" must appear once`
  );

  return value === undefined || value === "" ? fallback : value;
}

// 3. Parse positive integers.
function integer(query, key, fallback) {
  const value = single(query, key, fallback);

  if (value === fallback) return fallback;

  const number = Number(value);

  assertInput(
    /^\d+$/.test(value) &&
    Number.isSafeInteger(number) &&
    number > 0,
    400,
    `"${key}" must be a positive integer`
  );

  return number;
}

// 4. Parse allowed string values.
function choice(query, key, allowed, fallback) {
  const value = single(query, key, fallback);

  assertInput(
    allowed.includes(value),
    400,
    `"${key}" must be one of: ${allowed.join(", ")}`
  );

  return value;
}

// 5. Parse true/false.
function boolean(query, key, fallback) {
  const value = single(query, key, String(fallback));

  assertInput(
    value === "true" || value === "false",
    400,
    `"${key}" must be true or false`
  );

  return value === "true";
}

// 6. Build a validated file-search query.
function parseFileSearchQuery(query) {
  const limit = integer(query, "limit", 5);

  assertInput(
    limit <= 20,
    400,
    '"limit" cannot be greater than 20'
  );

  const tags = query.tag === undefined
    ? []
    : [].concat(query.tag);

  return {
    page: integer(query, "page", 1),
    limit,
    sort: choice(query, "sort", ["name", "size", "createdAt"], "name"),
    order: choice(query, "order", ["asc", "desc"], "asc"),
    archived: boolean(query, "archived", false),
    q: single(query, "q", "").trim().toLowerCase(),
    tags: tags.map(tag => tag.trim().toLowerCase()).filter(Boolean)
  };
}

module.exports = {
  parseQuery,
  single,
  integer,
  choice,
  boolean,
  parseFileSearchQuery
};
