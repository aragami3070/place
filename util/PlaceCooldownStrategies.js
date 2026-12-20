"use strict";

// Стратегии кулдауна постановки пикселей (поддерживаются sync и async реализации).
// Интерфейс стратегии:
//   getSecondsRemaining(user, app) -> number | Promise<number> (>= 0)
//   canPlace(user, app)            -> boolean | Promise<boolean> (опционально, по умолчанию getSecondsRemaining <= 0)
//   onPixelPlaced(user, app)       -> void | Promise<void> (обновление полей user перед user.save())
//   getStatus(user, app)           -> object | null | Promise<object | null> (опционально, статус квоты для UI)

const HOUR_MS = 60 * 60 * 1000;

function getQuotaConfig(app) {
    const q = (app && app.config && app.config.placeQuota) || {};
    const configuredLimit = q.limitHour !== undefined ? q.limitHour : q.limit5h;
    const limitHour = Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 50;
    const minInterval = Number.isFinite(q.minInterval) && q.minInterval >= 0 ? q.minInterval : 0.1;
    return { limitHour, minInterval };
}

async function computeQuotaState(user, app) {
    const { limitHour, minInterval } = getQuotaConfig(app);
    if (user.admin) {
        return {
            secondsRemaining: 0,
            status: {
                strategy: "quota",
                unlimited: true,
                remainingHour: limitHour,
                limitHour,
                intervalOnly: false
            }
        };
    }

    const now = Date.now();
    let waitMin = 0;
    if (minInterval > 0 && user.lastPlace) {
        const diffSec = (now - user.lastPlace.getTime()) / 1000;
        if (diffSec < minInterval) {
            waitMin = Math.min(minInterval, minInterval - diffSec);
        }
    }

    const windowStart = user.quotaHourStart || user.quota5hStart;
    const startHour = windowStart ? windowStart.getTime() : null;
    const activeHour = startHour !== null && (now - startHour) < HOUR_MS;

    let countHour = 0;
    if (activeHour) {
        const Action = require("../models/action");
        countHour = await Action.count({
            performingUserID: user.id,
            actionID: "place",
            date: { $gte: new Date(startHour) }
        }).exec();
    }

    const remainingHour = Math.max(0, limitHour - countHour);
    const resetHourSeconds = activeHour ? Math.ceil(Math.max(0, (startHour + HOUR_MS - now) / 1000)) : 0;
    const waitHour = remainingHour <= 0 ? resetHourSeconds : 0;

    return {
        secondsRemaining: Math.max(waitMin, waitHour),
        status: {
            strategy: "quota",
            unlimited: false,
            remainingHour,
            limitHour,
            resetHourSeconds,
            intervalOnly: waitMin > 0 && waitHour <= 0
        }
    };
}

const fixedStrategy = {
    getSecondsRemaining(user, app) {
        if (user.admin) return 0;
        if (user.lastPlace) {
            const current = Date.now();
            const place = user.lastPlace.getTime();
            const diffSeconds = (current - place) / 1000;
            const timeout = app.config.placeTimeout;
            const remainSeconds = Math.min(timeout, Math.max(0, timeout - diffSeconds));
            return Math.ceil(remainSeconds);
        }
        return 0;
    },

    async canPlace(user, app) {
        return (await this.getSecondsRemaining(user, app)) <= 0;
    },

    onPixelPlaced(user) {
        user.lastPlace = new Date();
    },

    getStatus() {
        return null;
    }
};

// Фиксированное часовое окно от первого пикселя и интервал между постановками.
const quotaStrategy = {
    async getSecondsRemaining(user, app) {
        const state = await computeQuotaState(user, app);
        return state.secondsRemaining;
    },

    async canPlace(user, app) {
        return (await this.getSecondsRemaining(user, app)) <= 0;
    },

    onPixelPlaced(user) {
        const now = new Date();
        const nowMs = now.getTime();
        user.lastPlace = now;
        const windowStart = user.quotaHourStart || user.quota5hStart;
        if (!windowStart || (nowMs - windowStart.getTime()) >= HOUR_MS) {
            user.quotaHourStart = now;
        } else if (!user.quotaHourStart) {
            user.quotaHourStart = windowStart;
        }
    },

    async getStatus(user, app) {
        const state = await computeQuotaState(user, app);
        return state.status;
    }
};

const strategies = {
    fixed: fixedStrategy,
    quota: quotaStrategy
};

function getStrategyName(app) {
    const cfg = app && app.config ? app.config : {};
    const raw = (cfg.placeCooldown && cfg.placeCooldown.strategy) || cfg.placeCooldownStrategy || "fixed";
    return String(raw).trim().toLowerCase() || "fixed";
}

function getStrategy(app) {
    const name = getStrategyName(app);
    if (Object.prototype.hasOwnProperty.call(strategies, name)) {
        return strategies[name];
    }
    if (app && typeof app.reportError === "function") {
        app.reportError(`Unknown place cooldown strategy "${name}", falling back to "fixed".`);
    }
    return strategies.fixed;
}

function registerStrategy(name, strategy) {
    if (!name || typeof strategy !== "object" || typeof strategy.getSecondsRemaining !== "function") {
        throw new Error("Invalid place cooldown strategy definition.");
    }
    strategies[String(name).trim().toLowerCase()] = {
        getSecondsRemaining: strategy.getSecondsRemaining,
        canPlace: typeof strategy.canPlace === "function"
            ? strategy.canPlace
            : async function(user, app) { return (await this.getSecondsRemaining(user, app)) <= 0; },
        onPixelPlaced: typeof strategy.onPixelPlaced === "function"
            ? strategy.onPixelPlaced
            : function(user) { user.lastPlace = new Date(); },
        getStatus: typeof strategy.getStatus === "function"
            ? strategy.getStatus
            : function() { return null; }
    };
}

module.exports = {
    HOUR_MS,
    strategies,
    getStrategy,
    getStrategyName,
    registerStrategy
};
