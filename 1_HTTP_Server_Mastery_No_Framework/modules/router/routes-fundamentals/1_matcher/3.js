function createServer() {
    let routes = [];

    function splitPath(pathname) {
        return pathname.split("/").filter(Boolean);
    }

    function add(method, handler, pathname) {
        routes.push({
            method: method.toUpperCase(),
            handler,
            pathname,
            segments: splitPath(pathname)
        })
    }

    function register(method) {
        return (pathname, handler) => add(method, handler, pathname)
    }

    function match(method, pathname) {
        let pathMatches = [];
        let requestSegments = splitPath(pathname);

        for (const route of routes) {
            if (route.segments.length != requestSegments.length) continue;

            let params = {}
            let valid = true;
            let score = 0;

            for (let i=0;i<route.segments.length;i++) {
                let expected = route.segments[i];
                let actual = requestSegments[i];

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
                    method: route.method,
                    pathname: route.pathname,
                    handler: route.handler,
                    params,
                    score 
                });
            }
        }

        let methodMatches = pathMatches.filter(path => path.method === method.toUpperCase()).sort((a,b) => b.score - a.score);

        if (methodMatches) {
            return {
                type: 'match',
                method: methodMatches[0].method,
                pathname: methodMatches[0].pathname,
                params: methodMatches[0].params,
                handler: methodMatches[0].handler
            }
        }

        if (pathMatches) {
            return {
                type: 'method-not-allowed',
                allowedMethods: pathMatches.map(path => {
                    return {
                        method: path.method,
                        pathname: path.pathname
                    }
                })
            }
        }

        return { type: 'not found' }
    }

    return {
        add,
        get: register('GET'),
        post: register('POST'),
        put: register('PUT'),
        patch: register('PATCH'),
        delete: register('DELETE'),
        listRoutes: routes.map((route) => {
            return {
                method: route.method, 
                pathname: route.pathname
            }
        }),
        match
    }
}

module.exports = { createServer }
