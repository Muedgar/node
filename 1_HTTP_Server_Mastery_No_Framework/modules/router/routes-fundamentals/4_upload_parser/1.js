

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

    if (typeof settings) {}
}