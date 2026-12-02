function createServer() {

    const routes = [];

    function splitPath(pathname) {
        return pathname.split('/').filter(Boolean);
    }

    function add(method, pathname, handler) {
        routes.push({
            method: method.toUpperCase(),
            pathname,
            handler,
            segments: splitPath(pathname)
        });
    }

    function register(method) {
        return (pathname, handler) => add(method, pathname, handler)
    }

    function match(method, pathname) {
        const requestSegments = splitPath(pathname);

        let pathMatches = [];

        for (const route of routes) {
            if (route.segments.length !== requestSegments.length) continue;

            let params = {};
            let valid = true;
            let score = 0;

            for (let i=0;i<route.segments.length;i++) {
                const expected = route.segments[i];
                const actual = requestSegments[i];

                if (expected.startsWith(':')) {
                    params[expected.slice(1)] = actual;
                    score += 1;
                } else if (expected == actual) {
                    score += 10;
                } else {
                    valid = false;
                    break;
                }
            }

            if (valid) {
                pathMatches.push({
                    params,
                    score,
                    route
                })
            }
        }
        
        let methodMatches = pathMatches.filter(path => path.route.method === method).sort((a, b) => b.score - a.score);

        if (methodMatches.length) {
            return {
                type: 'match',
                route: {
                    method: methodMatches[0].route.method,
                    pathname: methodMatches[0].route.pathname,
                    params: methodMatches[0].params
                }
            }
        }

        if (pathMatches) {
            return {
                type: 'method-not-allowed',
                allowedRoutes: pathMatches.map(path => {
                    return {pathname: path.route.pathname}
                })
            }
        }

        return { type: 'not found' }
    }

    function parseQuery() {}

    function sendJson() {}

    function sendText() {}

    function handleRequest() {}


    return {
        add,
        get: register('GET'),
        post: register('POST'),
        delete: register('DELETE'),
        put: register('PUT'),
        patch: register('PATCH'),
        match,
        listRoutes: routes.map((method, pathname) => {method, pathname})
    }
}

module.exports = { createServer };
