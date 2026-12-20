const validCoordinates = require("../util/validCoordinates");
const path = require("path");
const fs = require("fs");
const User = require("../models/user");

async function buildTimerPayload(user, app) {
    const seconds = await user.getPlaceSecondsRemaining(app);
    const quota = await user.getPlaceStatus(app);
    const payload = { canPlace: seconds <= 0, seconds: seconds };
    if (quota) payload.quota = quota;
    return payload;
}

exports.postAPIPixel = (req, res, next) => {
    if (fs.existsSync(path.join(__dirname, "../util/", "legit.js"))) {
        if (!req.pass) return res.status(403).json({ success: false, error: { message: "You cannot do that.", code: "unauthorized" } });
    }
    async function paintWithUser(user) {
        if (!(await user.canPlace(req.place))) {
            const timer = await buildTimerPayload(user, req.place);
            return res.status(429).json({ success: false, error: { message: "You cannot place yet.", code: "slow_down", timer: timer } });
        }
        if (req.body.x == null || req.body.y == null || !req.body.hex) return res.status(400).json({ success: false, error: { message: "You need to include all paramaters", code: "invalid_parameters" } });
        if (!validCoordinates(req.body.x, req.body.y, req.place.config.boardSize)) return res.status(400).json({ success: false, error: { message: "Coordinates are out of bounds or invalid.", code: "invalid_coordinates" } });
        var x = Number(req.body.x), y = Number(req.body.y);
        if(Number.isNaN(x) || Number.isNaN(y)) return res.status(400).json({ success: false, error: { message: "Your coordinates were incorrectly formatted", code: "invalid_parameters" } });
        if (!user.canPlaceColour(req.body.hex, req.place)) return res.status(400).json({ success: false, error: { message: "You can't place that colour.", code: "disallowed_colour" } });
        var rgb = req.place.paintingManager.getColourRGB(req.body.hex);
        try {
            await req.place.paintingManager.doPaint(rgb, x, y, user);
            try {
                var refreshedUser = await User.findById(user.id);
                var countData = await buildTimerPayload(refreshedUser, req.place);
                return res.json({ success: true, timer: countData });
            } catch (err) {
                return res.json({ success: true });
            }
        } catch (err) {
            req.place.logger.capture(`Error placing pixel: ${err.message}`, { user: user });
            return res.status(500).json({ success: false, error: err });
        }
    }
    paintWithUser(req.user).catch((err) => {
        req.place.logger.capture(`Error checking place cooldown: ${err.message}`, { user: req.user });
        res.status(500).json({ success: false, error: err });
    });
};

exports.getAPITimer = async (req, res, next) => {
    try {
        var countData = await buildTimerPayload(req.user, req.place);
        return res.json({ success: true, timer: countData });
    } catch (err) {
        req.place.logger.capture(`Error getting place timer: ${err.message}`, { user: req.user });
        return res.status(500).json({ success: false, error: err });
    }
};
