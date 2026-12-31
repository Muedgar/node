
const fs = require('fs');
const path = require('path');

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

        const filename = /(?:^|;)\s*filename="([^"]*)"/i.exec(disposition)?.[1];

        assert(
            /^form-data(?:;|$)/i.test(disposition) && name,
            400,
            "Invalid Content-Disposition"
        );

        if (filename === undefined) {
            const value = content.toString("utf8");

            fields[name] = fields[name] === undefined ? value : [].concat(fields[name], value);
        } else if (filename) {
            assert(content.length <= maxFileBytes, 413, "File too large");

            files.push({
                content,
                field: name,
                originalName: filename,
                savedAs: `${randomUUID()}-${sanitizeFilename(filename)}`,
                size: content.length,
                contentType: headers["content-type"] || "application/octet-stream"
            });
        }

        cursor = end + marker.length;

        if (body.subarray(cursor, cursor + 2).toString() === "--") {
            return { fields, files }
        }

        cursor += 2;
    }
}

async function removeUploadedFiles(uploadDir, files) {
    const results = await Promise.allSettled(
        files.map(file => fs.rm(path.join(uploadDir, path.basename(file.savedAs)),
        { force: true }
    ))
    );

    const errors = results.filter(result => result.status === "rejected").map(result => result.reason);

    if (errors.length) {
        throw new AggregateError(errors, "Could not remove uploaded files")
    }
}

async function rollback(error, uploadDir, files) {
    try {
        await removeUploadedFiles(uploadDir, files);
    } catch (error) {
        throw new AggregateError([error, cleanupError], "Upload and cleanup failed")
    }

    throw error;
}

async function writeFile(filename, write, onCreated = () => {}) {
    const file = await fs.open(filename, "wx");

    try {
        onCreated();
        return await write(file)
    } finally {
        await file.close();
    }
}

async function parseMultipartForm(req, options) {
    const {
        uploadDir,
        maxBodyBytes,
        maxFileBytes,
        maxParts
    } = uploadOptions(options);

    assert(mediaType(req) === "multipart/form-data", 415, "Expected Content-Type: multipart/form-data");

    const boundary = getBoundary(req.headers["content-type"]);

    assert(boundary && boundary.length <= 70 && !/[\r\n]/.test(boundary), 400, "Invalid multipart boundary");

    const body = await readBody(req, maxBodyBytes);

    const { fields, files } = parseParts(
        body,
        boundary,
        maxParts,
        maxFileBytes
    );

    const written = [];

    if (files.length) {
        await fs.mkdir(uploadDir, { recursive: true });

        try {
            for (const file of files) {
                await writeFile(
                    path.join(uploadDir, file.savedAs),
                    handle => handle.writeFile(file.content),
                    () => written.push(file)
                );
            }
        } catch (error) {
            await rollback(error, uploadDir, written)
        }
    }

    return {
        boundary,
        fields,
        files: files.map(({ content, ...metadata }) => metadata),
        limits: { maxBodyBytes, maxFileBytes }
    }
}

function multipart(options) {
    const settings = uploadOptions(options);

    return async (req, res, next) => {
        if (mediaType(req) === "multipart/form-data") {
            const { fields, files } = await parseMultipartForm(req, settings);

            req.body = fields;
            req.files = files;
        }

        return next();
    };
}

async function saveRequestFile(
    req,
    filename,
    { limitBytes = 5_000_000, onProgress = () => {} } = {}
) {
    checkBodyLimit(limitBytes);

    const directory = path.dirname(filename);

    await fs.mkdir(directory, { recursive: true });

    let bytes = 0;
    let created = false;

    try {
        await writeFile(
            filename,
            async file => {
                for await (const chunk of req.iterator({ destroyOnReturn: false })) {
                    bytes += chunk.length;

                    assert(bytes <= limitBytes, 413, "Upload too large");

                    await file.writeFile(chunk);

                    onProgress(bytes);
                }
            },
            () => {
                created = true;
            }
        );

        return bytes;
    } catch (error) {
        if (!created) throw error;

        req.resume();

        await rollback(error, directory, [
            { savedAs: path.basename(filename) }
        ])
    }
}

module.exports = {
    saveRequestFile,
    getBoundary,
    sanitizeFilename,
    parseMultipartForm,
    multipart,
    removeUploadedFiles
}