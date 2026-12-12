const crypto = require("crypto");

const BEARER_PREFIX = "Bearer ";
const TOKEN_ENVIRONMENT_VARIABLE = "METAGPT_MINEFLAYER_AUTH_TOKEN";

function consumeCapabilityToken(environment = process.env) {
    const expectedToken = environment[TOKEN_ENVIRONMENT_VARIABLE];
    delete environment[TOKEN_ENVIRONMENT_VARIABLE];
    return requireCapabilityToken(expectedToken);
}

function requireCapabilityToken(expectedToken) {
    if (typeof expectedToken !== "string" || expectedToken.length < 32) {
        throw new Error("A strong Mineflayer capability token is required.");
    }

    const expected = Buffer.from(expectedToken);

    return function authenticateCapability(req, res, next) {
        const authorization = req.headers.authorization;
        const suppliedToken =
            typeof authorization === "string" &&
            authorization.startsWith(BEARER_PREFIX)
                ? authorization.slice(BEARER_PREFIX.length)
                : "";
        const supplied = Buffer.from(suppliedToken);
        const authenticated =
            supplied.length === expected.length &&
            crypto.timingSafeEqual(supplied, expected);

        if (!authenticated) {
            res.statusCode = 401;
            res.setHeader("WWW-Authenticate", "Bearer");
            res.end("Authentication required.");
            return;
        }

        next();
    };
}

module.exports = {
    consumeCapabilityToken,
    requireCapabilityToken,
    TOKEN_ENVIRONMENT_VARIABLE,
};
