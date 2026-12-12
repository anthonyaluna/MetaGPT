const assert = require("assert");
const http = require("http");
const { listenOnLoopback, LOOPBACK_HOST } = require("../lib/listenLocal");
const { rejectBrowserOrigin } = require("../lib/rejectBrowserOrigin");
const {
    consumeCapabilityToken,
    TOKEN_ENVIRONMENT_VARIABLE,
} = require("../lib/requireCapabilityToken");

const CAPABILITY_TOKEN = "test-capability-token-with-32-characters";

function requestLocal(port, method, headers = {}) {
    return new Promise((resolve, reject) => {
        const request = http.request(
            { host: LOOPBACK_HOST, method, path: "/", port, headers },
            (response) => {
                let body = "";
                response.setEncoding("utf8");
                response.on("data", (chunk) => {
                    body += chunk;
                });
                response.on("end", () => {
                    resolve({ statusCode: response.statusCode, body });
                });
            },
        );
        request.on("error", reject);
        request.end();
    });
}

async function main() {
    assert.throws(
        () => consumeCapabilityToken({}),
        /strong Mineflayer capability token/,
    );
    const environment = { [TOKEN_ENVIRONMENT_VARIABLE]: CAPABILITY_TOKEN };
    const authenticateCapability = consumeCapabilityToken(environment);
    assert.ok(!(TOKEN_ENVIRONMENT_VARIABLE in environment));

    const server = http.createServer((request, response) => {
        rejectBrowserOrigin(request, response, () => {
            authenticateCapability(request, response, () => {
                response.end("local-ok");
            });
        });
    });

    try {
        await new Promise((resolve, reject) => {
            server.once("error", reject);
            listenOnLoopback(server, 0, resolve);
        });

        const address = server.address();
        assert.ok(address && typeof address === "object");
        assert.strictEqual(address.address, LOOPBACK_HOST);

        const unauthenticatedResponse = await requestLocal(address.port, "POST");
        assert.strictEqual(unauthenticatedResponse.statusCode, 401);
        assert.strictEqual(unauthenticatedResponse.body, "Authentication required.");

        const incorrectTokenResponse = await requestLocal(address.port, "POST", {
            Authorization: "Bearer incorrect-token",
        });
        assert.strictEqual(incorrectTokenResponse.statusCode, 401);

        const sameLengthResponse = await requestLocal(address.port, "POST", {
            Authorization: `Bearer ${"x".repeat(CAPABILITY_TOKEN.length)}`,
        });
        assert.strictEqual(sameLengthResponse.statusCode, 401);

        const response = await requestLocal(address.port, "POST", {
            Authorization: `Bearer ${CAPABILITY_TOKEN}`,
        });
        assert.strictEqual(response.statusCode, 200);
        assert.strictEqual(response.body, "local-ok");

        const browserResponse = await requestLocal(address.port, "POST", {
            Authorization: `Bearer ${CAPABILITY_TOKEN}`,
            Origin: "https://attacker.example",
        });
        assert.strictEqual(browserResponse.statusCode, 403);
        assert.strictEqual(browserResponse.body, "Browser-origin requests are not allowed.");
        console.log("Mineflayer listener requires local capability authentication.");
    } finally {
        await new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
        });
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
