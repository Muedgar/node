//modules/router/routes-fundamentals/2_query_parser
function parseQuery(params) {
    const query = Object.create(null);

    for (const key of new Set(params.keys())) {
        const values = params.getAll(key);
        query[key] = values.length === 1 ? values[0] : values;
    }

    return query;
}

const params = new URLSearchParams(
    "name=Edgar&age=28&role=admin&role=developer"
);

console.log(params)

console.log(parseQuery(params))