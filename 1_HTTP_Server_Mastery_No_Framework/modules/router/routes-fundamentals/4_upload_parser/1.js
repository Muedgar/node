

const consumed = new WeakSet();

function httpError(statusCode, message) {
    return Object.assign(new Error(message), { statusCode })
}

function assert(condition, statusCode, message) {
    if (!condition) throw httpError(statusCode, message);
}

function checkBodyLimit(limit) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
        throw new RangeError("Invalid body limit");
    }
}

function mediaType(req) {
    return (req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
}

function getBoundary(contentType) {
    const match = /(?:^|;)\s*boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || "");

    return match ? (match[1] || match[2]).trim() : null;
}

function sanitizeFilename(filename) {
    const name = path.basename(filename.replace(/\\/g, "/"));
    return name.replace(/[^\w.-]/g, "_") || "upload";
}

function uploadOptions(options = {}) {
    const settings = {
        maxBodyBytes: 200_000,
        maxFileBytes: 100_000,
        maxParts: 20,
        ...options,
    };

    if (typeof settings.uploadDir !== "string" || !settings.uploadDir) {
        throw new TypeError("UploadDir is required");
    }

    checkBodyLimit(settings.maxBodyBytes);
    checkBodyLimit(settings.maxFileBytes);
    checkBodyLimit(settings.maxParts);

    return settings;
}

async function readBody(req, limitBytes) {
    assert(
        !consumed.has(req) && !req.readableEnded,
        400,
        "Request body already consumed"
    );

    assert(
        !req.aborted && !req.destroyed,
        400,
        "Request body stream was aborted"
    );

    consumed.add(req);

    const chunks = [];
    let bytes = 0;

    try {
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
            bytes += chunk.length;

            if (bytes > limitBytes) {
                throw Object.assign(httpError(413, "Body too large"), {
                    limitBytes,
                    receivedBytes: bytes
                });
            }

            chunks.push(chunk);
        }
    } catch (error) {
        req.resume();

        if (error.statusCode) throw error;

        throw httpError(400, "Request body stream was aborted");
    }

    return Buffer.concat(chunks);
}

function findBoundary(body, marker, start) {
    let index = body.indexOf(marker, start);

    while (index !== -1) {
        const suffix = body.subarray(index + marker.length, index + marker.length + 4).toString();

        if (
            suffix.startsWith("\r\n") || suffix === "--" || suffix === "--\r\n"
        ) {
            return index;
        }

        index = body.indexOf(marker, index + marker.length);
    }

    return -1;
}

function parseHeaders(buffer) {
    assert(buffer.length <= 8192, 400, "Part headers too large");

    const headers = Object.create(null);

    for (const line of buffer.toString("latin1").split("\r\n")) {
        const index = line.indexOf(":");

        assert(index > 0, 400, "Malformed part header");

        headers[line.slice(0, index).trim().toLowerCase()] = line.slice(index + 1).trim();
    }

    return headers;
}

function parseParts(body, boundary, maxParts, maxFileBytes) {
    const opening = Buffer.from(`--${boundary}\r\n`);
    const marker = Buffer.from(`\r\n--${boundary}`);

    const fields = Object.create(null);
    const files = [];

    if (
        body.equals(Buffer.from(`--${boundary}--`)) ||
        body.equals(Buffer.from(`--${boundary}--\r\n`))
    ) {
        return { fields, files };
    }

    assert(
        body.subarray(0, opening.length).equals(opening),
        400,
        "Malformed multipart opening"
    );

    let cursor = opening.length;
    let count = 0;

    while (true) {
        assert(++count <= maxParts, 413, "Too many multipart parts");

        const end = findBoundary(body, marker, cursor);
        const headerEnd = body.indexOf("\r\n\r\n", cursor);

        assert(
            end !== -1 && headerEnd >= cursor && headerEnd < end,
            400,
            "Malformed multipart part"
        );

        const headers = parseHeaders(body.subarray(cursor, headerEnd));
        const content = body.subarray(headerEnd + 4, end);

        const disposition = headers["content-disposition"] || "";

        const name = /(?:^|;)\s*name="([^"]+)"/i.exec(disposition)?.[1];

        const filename = 
    }
}