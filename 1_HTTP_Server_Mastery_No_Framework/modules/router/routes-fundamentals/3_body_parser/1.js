const consumed = new WeakSet();

// Create an HTTP error
function httpError(statusCode, message) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

// Extract the content type without parameters
function normalizeType(value) {
    return String(value || "").split(";")[0].trim().toLowerCase();
}

function mediaType(req) {
    return normalizeType(req.headers["content-type"]);
}

// Check whether the content type is JSON
function isJsonContentType(value) {
    const type = normalizeType(value);

    return (type === "application/json" || /^application\/[\w.+-]+\+json$/.test(type));
}

// Validate the body size limit
function checkBodyLimit(limit) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new RangeError("Invalid body limit")
    }
}

// Convert URL parameters into an object
function parseQuery(params) {
    const query = Object.create(null);

    for (const key of new Set(params.keys())) {
        const values = params.getAll(key);
        query[key] = values.length === 1 ? values[0] : values;
    }
}

// Read the request body into a buffer
async function readBody(req, limitBytes) {
    checkBodyLimit(limitBytes);

    if (consumed.has(req) || req.readableEnded) {
        throw httpError(400, "Request body already consumed");
    }

    if (req.aborted || req.destroyed) {
        throw httpError(400, "Request body stream was aborted");
    }

    consumed.add(req);

    const chunks = [];
    let bytes = 0;

    try {
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
            bytes += chunk.length;

            if (bytes > limitBytes) {
                const error = httpError(413, "Body too large");
                error.limitBytes = limitBytes;
                error.receivedBytes = bytes;
                throw error;
            }

            chunks.push(chunk);
        }
    } catch (error) {
        req.resume();

        if (error.statusCode) {
            throw error;
        }

        throw httpError(400, "Request body stream was aborted");
    }

    return Buffer.concat(chunks);
}

// Read and parse a JSON request body
async function parseJsonBody(req, {
    limitBytes = 100_000,
    requireJsonContentType = true,
    allowEmpty = true
} = {}) {
    if (
        requireJsonCOntentType && !isJsonContentType(mediaType(req))
    ) {
        throw httpError(415, "Expected Content-Type: application/json");
    }

    const buffer = await readBody(req, limitBytes);
    const raw = buffer.toString("utf8");
    const empty = raw.trim() === "";

    if (empty && !allowEmpty) {
        throw httpError(400, "Empty JSON body is not allowed");
    }

    let body = null;

    try {
        if (!empty) {
            body = JSON.parse(raw);
        }
    } catch (error) {
        throw httpError(400, "Invalid JSON body");
    }

    return {
        body,
        raw,
        bytes: buffer.length,
        empty
    }
};

//  JSON middleware
function json({ limit = 100_000 } = {}) {
    checkBodyLimit(limit);

    return async function (req, res, next) {
        if (isJsonContentType(mediaType(req))) {
            const result = await parseJsonBody(req, {
                limitBytes: limit
            });

            req.body = result.body;
        }

        return next();
    }
}

// URL-encoded form middleware
function urlencoded({ limit = 100_000 } = {}) {
    checkBodyLimit(limit);

    return async function (req, res, next) {
        if (mediaType(req) === "application/x-www-form-urlencoded") {
            const buffer = await readBody(req, limit);
            const raw = buffer.toString("utf8");
            const params = new URLSearchParams(raw);

            req.body = parseQuery(params);
        }

        return next();
    }
}

module.exports = {
    readBody,
    mediaType,
    isJsonContentType,
    checkBodyLimit,
    parseJsonBody,
    json,
    urlencoded
}