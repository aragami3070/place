"use strict";

// Стратегии кулдауна постановки пикселей (поддерживаются sync и async реализации).
// Интерфейс стратегии:
//   getSecondsRemaining(user, app) -> number | Promise<number> (>= 0)
//   canPlace(user, app)            -> boolean | Promise<boolean> (опционально, по умолчанию getSecondsRemaining <= 0)
//   onPixelPlaced(user, app)       -> void | Promise<void> (обновление полей user перед user.save())
//   getStatus(user, app)           -> object | null | Promise<object | null> (опционально, статус квоты для UI)

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function getQuotaConfig(app) {
    const q = (app && app.config && app.config.placeQuota) || {};
    const limit5h = Number.isFinite(q.limit5h) && q.limit5h > 0 ? q.limit5h : 50;
    const limitWeek = Number.isFinite(q.limitWeek) && q.limitWeek > 0 ? q.limitWeek : 300;
    const minInterval = Number.isFinite(q.minInterval) && q.minInterval >= 0 ? q.minInterval : 3;
    return { limit5h, limitWeek, minInterval };
}

async function computeQuotaState(user, app) {
    const { limit5h, limitWeek, minInterval } = getQuotaConfig(app);
    if (user.admin) {
        return {
            secondsRemaining: 0,
            status: {
                strategy: "quota",
                unlimited: true,
                remaining5h: limit5h,
                limit5h,
                remainingWeek: limitWeek,
                limitWeek
            }
        };
    }

    const now = Date.now();
    let waitMin = 0;
    if (minInterval > 0 && user.lastPlace) {
        const diffSec = (now - user.lastPlace.getTime()) / 1000;
        if (diffSec < minInterval) {
            waitMin = Math.ceil(Math.min(minInterval, minInterval - diffSec));
        }
    }

    const start5h = user.quota5hStart ? user.quota5hStart.getTime() : null;
    const startWeek = user.quotaWeekStart ? user.quotaWeekStart.getTime() : null;
    const active5h = start5h !== null && (now - start5h) < FIVE_HOURS_MS;
    const activeWeek = startWeek !== null && (now - startWeek) < WEEK_MS;

    let count5h = 0;
    let countWeek = 0;

    if (active5h || activeWeek) {
        const earliestStart = active5h && activeWeek
            ? Math.min(start5h, startWeek)
            : (active5h ? start5h : startWeek);

        const Action = require("../models/action");
        const docs = await Action.find({
            performingUserID: user.id,
            actionID: "place",
            date: { $gte: new Date(earliestStart) }
        }).select("date").lean().exec();

        for (let i = 0; i < docs.length; i++) {
            const ts = docs[i].date ? new Date(docs[i].date).getTime() : 0;
            if (active5h && ts >= start5h) count5h++;
            if (activeWeek && ts >= startWeek) countWeek++;
        }
    }

    const remaining5h = Math.max(0, limit5h - count5h);
    const remainingWeek = Math.max(0, limitWeek - countWeek);
    const reset5hSeconds = active5h ? Math.ceil(Math.max(0, (start5h + FIVE_HOURS_MS - now) / 1000)) : 0;
    const resetWeekSeconds = activeWeek ? Math.ceil(Math.max(0, (startWeek + WEEK_MS - now) / 1000)) : 0;

    const wait5h = remaining5h <= 0 ? reset5hSeconds : 0;
    const waitWeek = remainingWeek <= 0 ? resetWeekSeconds : 0;

    return {
        secondsRemaining: Math.max(waitMin, wait5h, waitWeek),
        status: {
            strategy: "quota",
            unlimited: false,
            remaining5h,
            limit5h,
            reset5hSeconds,
            remainingWeek,
            limitWeek,
            resetWeekSeconds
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

// Стратегия квот как у Claude: фиксированная 5-часовая сессия от первого пикселя
// + фиксированное недельное окно (7 дней) + настраиваемый короткий интервал между кликами.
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
        if (!user.quota5hStart || (nowMs - user.quota5hStart.getTime()) >= FIVE_HOURS_MS) {
            user.quota5hStart = now;
        }
        if (!user.quotaWeekStart || (nowMs - user.quotaWeekStart.getTime()) >= WEEK_MS) {
            user.quotaWeekStart = now;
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
    FIVE_HOURS_MS,
    WEEK_MS,
    strategies,
    getStrategy,
    getStrategyName,
    registerStrategy
};
