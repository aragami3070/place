// Значения ожидания в env задаются в секундах; express-brute ожидает миллисекунды.
function readInteger(env, name, defaultValue, minimum, maximum) {
    const value = env[name];
    if (value === undefined || value === "") return defaultValue;
    if (!/^\d+$/.test(value)) throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
        throw new Error(`${name} must be an integer between ${minimum} and ${maximum}`);
    }
    return number;
}

module.exports = function(env) {
    const freeRetries = readInteger(env, "SIGNIN_RATE_LIMIT_ATTEMPTS", 5, 1, 100000);
    const minWait = readInteger(env, "SIGNIN_RATE_LIMIT_MIN_WAIT_SECONDS", 900, 1, 2147483);
    const maxWait = readInteger(env, "SIGNIN_RATE_LIMIT_MAX_WAIT_SECONDS", 3600, 1, 2147483);
    if (minWait > maxWait) throw new Error("SIGNIN_RATE_LIMIT_MIN_WAIT_SECONDS must not exceed SIGNIN_RATE_LIMIT_MAX_WAIT_SECONDS");
    return { freeRetries, minWait: minWait * 1000, maxWait: maxWait * 1000 };
};
