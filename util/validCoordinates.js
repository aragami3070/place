module.exports = function validCoordinates(x, y, size) {
    const valid = value => (typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value))) && Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) < size;
    return valid(x) && valid(y);
};
