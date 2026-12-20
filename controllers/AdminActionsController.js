const User = require("../models/user");
const Pixel = require("../models/pixel");
const ActionLogger = require("../util/ActionLogger");
const Action = require("../models/action");
const { Transform, pipeline } = require("stream");

exports.getPixelHistory = (req, res) => {
    let first = true;
    const json = new Transform({
        writableObjectMode: true,
        transform(action, encoding, callback) {
            const event = {
                x: action.info && action.info.x,
                y: action.info && action.info.y,
                colour: action.info && action.info.colour,
                date: action.date
            };
            callback(null, (first ? "[" : ",") + JSON.stringify(event));
            first = false;
        },
        flush(callback) {
            callback(null, first ? "[]" : "]");
        }
    });
    const cursor = Action.find({ actionID: "place" })
        .select("info.x info.y info.colour date")
        .sort({ date: 1, _id: 1 })
        .lean()
        .cursor();

    res.attachment("pixel-history.json");
    res.type("application/json");
    pipeline(cursor, json, res, (err) => {
        if (err && !req.aborted) req.place.reportError("Error exporting pixel history: " + err);
    });
};

exports.getAPIStats = (req, res, next) => {
    var signups24h = null, pixelsPlaced24h = null, pixelsPerMin = null;
    let dateBack24h = new Date(new Date().getTime() - (24 * 60 * 60 * 1000));
    let dateBack20m = new Date(new Date().getTime() - (20 * 60 * 1000));
    function finish() {
        return res.json({ success: true, stats: { online: req.place.websocketServer.connectedClients, signups24h: signups24h, pixelsPlaced24h: pixelsPlaced24h, pixelsPerMin: pixelsPerMin } });
    }
    function doPixelsPerMin() {
        Pixel.count({lastModified: {$gt: dateBack20m}}).then((c) => {
            pixelsPerMin = Math.round(c / 20);
            finish()
        }).catch((err) => finish());
    }
    function doPixelsPlaced24h() {
        Pixel.count({lastModified: {$gt: dateBack24h}}).then((c) => {
            pixelsPlaced24h = c;
            doPixelsPerMin()
        }).catch((err) => doPixelsPerMin());
    }
    function doSignups24h() {
        User.count({creationDate: {$gt: dateBack24h}}).then((c) => {
            signups24h = c;
            doPixelsPlaced24h()
        }).catch((err) => doPixelsPlaced24h());
    }
    doSignups24h();
};

exports.apiRefreshClients = (req, res, next) => {
    req.place.websocketServer.broadcast("reload_client");
    ActionLogger.log(req.place, "refreshClients", req.user);
    res.json({success: true});
};

exports.apiReloadConfig = (req, res, next) => {
    req.place.loadConfig();
    ActionLogger.log(req.place, "reloadConfig", req.user);
    res.json({success: true});
};

exports.apiBroadcastAlert = (req, res, next) => {
    if(!req.body.message || !req.body.timeout) return res.status(400).json({success: false});
    var timeout = Number.parseInt(req.body.timeout);
    if(Number.isNaN(timeout)) return res.status(400).json({success: false});
    var info = {
        title: req.body.title,
        message: req.body.message,
        timeout: Math.max(0, timeout),
        style: req.body.style || "info"
    };
    req.place.websocketServer.broadcast("admin_broadcast", info);
    ActionLogger.log(req.place, "sendBroadcast", req.user, null, info);
    res.json({success: true});
};

exports.deleteUser = (req, res, next) => {
    if(!req.params.userID || req.params.userID == "") return res.status(400).json({success: false, error: {message: "No user ID specified.", code: "bad_request"}});
    User.findById(req.params.userID).then((user) => {
        if(!req.user.canPerformActionsOnUser(user)) return res.status(403).json({success: false, error: {message: "You may not perform actions on this user.", code: "access_denied_perms"}});
        
        user.markForDeletion();
        ActionLogger.log(req.place, "delete", req.user, user);
        
        return res.json({success: true});
    }).catch((err) => res.status(400).json({success: false, error: {message: "No user with that ID exists.", code: "user_doesnt_exist"}}));
};
exports.resizeBoard = async (req, res) => {
    const value = req.body.size;
    const size = typeof value === "number" ? value : (typeof value === "string" && /^\d+$/.test(value) ? Number(value) : NaN);
    if (!Number.isSafeInteger(size) || size <= req.place.config.boardSize || size > 4096) return res.status(400).json({ success: false, error: { message: "Size must be an integer greater than the current size and at most 4096.", code: "invalid_size" } });
    if (req.place.paintingManager.isResizing || !req.place.paintingManager.fullyLoaded) return res.status(503).json({ success: false, error: { message: "Board is busy or not ready.", code: "not_ready" } });
    try {
        await req.place.paintingManager.resize(size);
        req.place.websocketServer.broadcast("board_resized", { size });
        return res.json({ success: true, size });
    } catch (err) {
        req.place.reportError("Error resizing board: " + err);
        return res.status(500).json({ success: false, error: { message: "Could not resize board.", code: "resize_failed" } });
    }
};
