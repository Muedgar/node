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

        
    }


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