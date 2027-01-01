(function (global) {
  "use strict";

  const {
    ETOH_TIERS, CHARACTERS, PAR_MODES, ALL_EPS, EP_BY_TITLE,
    LEVELS, RULESETS, LINEUP_TITLES, PLAYLISTS
  } = global.CafeData;

  const esc = str => String(str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  const normStr = s => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const round10 = n => Math.round(n / 10) * 10;
  const round5 = n => Math.round(n / 5) * 5;
  const roundCs = n => Math.round(n * 100) / 100;
  const fmt = n => Math.round(n).toLocaleString("en-US");

  function fmtTime(sec, roundWhole = false) {
    const totalCs = roundWhole ? Math.round(Math.max(0, sec)) * 100 : Math.round(Math.max(0, sec) * 100);
    const cs = totalCs % 100, totalS = Math.floor(totalCs / 100), s = totalS % 60;
    const totalM = Math.floor(totalS / 60), m = totalM % 60, h = Math.floor(totalM / 60);
    const p2 = n => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${p2(m)}:${p2(s)}.${p2(cs)}` : `${p2(m)}:${p2(s)}.${p2(cs)}`;
  }

  function fmtParShort(sec) {
    const ts = Math.round(Math.max(0, sec)), s = ts % 60, tm = Math.floor(ts / 60), m = tm % 60, h = Math.floor(tm / 60);
    const p2 = n => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${p2(m)}:${p2(s)}` : `${m}:${p2(s)}`;
  }

  function fmtDelta(actualSec, parSec, roundWhole = false) {
    const aCs = roundWhole ? Math.round(actualSec) * 100 : Math.round(actualSec * 100);
    const pCs = Math.round(parSec) * 100, diff = aCs - pCs;
    if (diff === 0) return { text: "Exact par", cls: "time-delta-good" };
    if (diff < 0) return { text: `−${fmtTime(Math.abs(diff) / 100, roundWhole)} under par`, cls: "time-delta-good" };
    return { text: `+${fmtTime(diff / 100, roundWhole)} over par`, cls: "time-delta-over" };
  }

  const getTier = r => {
    const rounded = Math.round(Math.max(0, r) * 100) / 100;
    return ETOH_TIERS.find(t => rounded <= t.max + 0.0001) || ETOH_TIERS[ETOH_TIERS.length - 1];
  };

  const badgeHTML = r => {
    const t = getTier(r);
    return `<span class="etoh-badge" style="background:${t.color}; color:${t.ink}; border-color:${t.border};">${r.toFixed(2)} ${t.short}</span>`;
  };

  function spectrumBackground(uncapped) {
    const count = uncapped ? 18 : 15;
    const stops = [];
    for (let i = 0; i < count; i++) {
      const c = ETOH_TIERS[i].color;
      stops.push(`${c} ${((i / count) * 100).toFixed(2)}%`, `${c} ${(((i + 1) / count) * 100).toFixed(2)}%`);
    }
    return `linear-gradient(90deg, ${stops.join(", ")}) no-repeat`;
  }

  function rulesetDesc(id, uncapped) {
    if (id === "standard") return "Magic & wings (0.55–10.35)";
    if (id === "nomagic") return uncapped ? "Powerless kids (0.55–17.35)" : "Powerless kids (0.55–14.95)";
    if (id === "std_the") return uncapped ? "\"The\" club (10.00–17.99)" : "\"The\" club (10.00–14.99)";
    return uncapped ? "Wingless + \"The\" (0.55–17.99)" : "Wingless + \"The\" (0.55–14.99)";
  }

  function getParSec(effR, is22m, parMode) {
    if (parMode === "flat") return is22m ? 120 : 60;
    if (parMode === "real") return is22m ? 1320 : 660;
    if (parMode === "etoh_exp") return round5((30 + 10 * Math.pow(2, effR / 4)) * (is22m ? 1.5 : 1));
    return round5((35 + 6 * effR) * (is22m ? 1.5 : 1));
  }

  function getEpRating(ep, ruleset, uncapped, capNonThe) {
    const isNM = ruleset === "nomagic" || ruleset === "nomagic_the";
    const isThe = ruleset === "std_the" || ruleset === "nomagic_the";
    const upper = uncapped ? 17.99 : 14.99;
    if (!isThe) return isNM ? (uncapped ? ep.nmUncapped : ep.nmR) : ep.origR;
    if (ep.startsWithThe) {
      const base = isNM ? ep.nmR : ep.origR;
      const denom = isNM ? 14.00 : 9.40;
      return roundCs(10.00 + ((base - 0.95) / denom) * (upper - 10.00));
    }
    const raw = isNM ? (uncapped ? ep.nmUncapped : ep.nmR) : ep.origR;
    if (capNonThe && isNM) {
      const maxRaw = uncapped ? 16.55 : 14.15;
      return roundCs(0.55 + ((raw - 0.55) / (maxRaw - 0.55)) * (9.95 - 0.55));
    }
    return raw;
  }

  function epBaseScore(r, is22m, twoPhase) {
    const b1 = round10(1000 * Math.pow(2, r / 2));
    return (is22m && twoPhase) ? round10(b1 * 1.5) : b1;
  }

  const paceFactorForPct = pct => pct >= 0.5 ? 0.5 : pct >= 0.25 ? 0.75 : pct >= 0.10 ? 0.90 : 1.10;
  const secForPct = (par, pct) => roundCs(par * paceFactorForPct(pct));
  const teamMult = m => m === "cricket" ? 1.5 : m === "solo" ? 1.25 : 1.0;

  function speedRatioForRound(parSec, idx, opts, usePerFight, fallbackAvgRatio) {
    if (opts.timeMode === "global") return opts.speedPct;
    if (!usePerFight) return fallbackAvgRatio;
    if (opts.timeMode === "per_tier") return opts.perFightPct[idx] ?? opts.speedPct;
    const t = Math.max(0, Number(opts.perFightSec[idx] ?? parSec));
    return Math.max(0, Math.min(0.50, (parSec - t) / parSec));
  }

  const starsFor = (p, isPerf) => isPerf ? "★★★★★" : p>=85 ? "★★★★☆" : p>=65 ? "★★★☆☆" : p>=45 ? "★★☆☆☆" : p>=20 ? "★☆☆☆☆" : "☆☆☆☆☆";
  const cafeTitle = l => (l==="S+"||l==="SSS") ? "Sugar Crown Legend" : (l==="SS"||l==="S") ? "Master Baker" : l.startsWith("A") ? "Head Chef" : l.startsWith("B") ? "Sous Chef" : l.startsWith("C") ? "Line Cook" : l.startsWith("D") ? "Apprentice" : "Kitchen Helper";

  function computeRank(scaleId, bonusPct, legacyPct, isPerfect, failed, progressRatio, totalRounds, failRound, hasKos, allGold) {
    const bpRaw = Math.round(bonusPct);
    const bp = (!isPerfect && bpRaw >= 100) ? 99 : bpRaw;
    const lpRaw = Math.round(legacyPct);
    const lp = (!isPerfect && lpRaw >= 100) ? 99 : lpRaw;
    const failBracket = progressRatio >= 2/3 ? "So Close!" : progressRatio >= 1/3 ? "Midway" : "Early";
    const failMsg = progressRatio >= 2/3
      ? "So close! Just a pinch more magic!"
      : progressRatio >= 1/3
        ? "A long way to the Fairy Finish—keep stirring!"
        : "Back to baking practice... You'll whip 'em next time!";

    if (failed) {
      if (scaleId === "legacy") return { letter: progressRatio >= 2/3 ? "D" : progressRatio >= 1/3 ? "E" : "F", sub: `KO R${failRound}/${totalRounds}`, stars: "", cafe: failBracket, pct: Math.round(progressRatio * 100), isFail: true, failMsg, isCrown: false };
      if (scaleId === "school") return { letter: "F", sub: `KO R${failRound}/${totalRounds}`, stars: "", cafe: failBracket, pct: Math.round(progressRatio * 100), isFail: true, failMsg, isCrown: false };
      return { letter: "KO", sub: `R${failRound}/${totalRounds} · ${failBracket}`, stars: "", cafe: "Unfinished Run", pct: Math.round(progressRatio * 100), isFail: true, failMsg, isCrown: false };
    }

    const missTag = hasKos ? "KO" : !allGold ? "<GLD" : "NO";
    const subText = isPerfect ? (scaleId === "competitive" ? "PERFECT!" : "CROWN!")
      : bpRaw >= 99 && !isPerfect ? `${bp}% · NO CROWN (${missTag})`
      : scaleId === "legacy" ? `${lp}% MAX` : `${bp}% BONUS`;

    let l = "E", pct = bp;
    if (scaleId === "balanced") l = isPerfect ? "S+" : bp>=85?"S":bp>=65?"A":bp>=45?"B":bp>=25?"C":bp>=1?"D":"E";
    else if (scaleId === "generous") l = isPerfect ? "S+" : bp>=75?"S":bp>=55?"A":bp>=35?"B":bp>=15?"C":bp>=0?"D":"E";
    else if (scaleId === "strict") l = isPerfect ? "S+" : bp>=90?"S":bp>=80?"A":bp>=60?"B":bp>=35?"C":bp>=15?"D":"E";
    else if (scaleId === "competitive") l = isPerfect ? "SSS" : bp>=90?"SS":bp>=80?"S":bp>=65?"A":bp>=45?"B":bp>=20?"C":"D";
    else if (scaleId === "school") l = isPerfect ? "S+" : bp>=90?"S":bp>=75?"A":bp>=55?"B":bp>=35?"C":bp>=1?"D":"F";
    else if (scaleId === "compact") l = isPerfect ? "S+" : bp>=85?"S":bp>=65?"A":bp>=40?"B":"C";
    else if (scaleId === "subgraded") {
      l = isPerfect?"S+":bp>=85?"S":bp>=78?"A+":bp>=71?"A":bp>=65?"A−":bp>=58?"B+":bp>=51?"B":bp>=45?"B−":bp>=38?"C+":bp>=31?"C":bp>=25?"C−":bp>=17?"D+":bp>=9?"D":bp>=1?"D−":"E";
    } else {
      pct = lp;
      l = isPerfect ? "S+" : lp>=90?"S":lp>=75?"A":lp>=60?"B":"C";
    }
    return { letter: l, sub: subText, stars: starsFor(pct, isPerfect), cafe: cafeTitle(l), pct, isFail: false, isCrown: isPerfect };
  }

  function getVictoryMessage(res, opts) {
    const ch = CHARACTERS.find(c => c.name === opts.character);
    let main = "";
    if (res.isPerfect) main = "Flawless Fairy Finish! Every round sparkled—a true Sugar Crown Legend!";
    else if (opts.playlist !== "campaign") main = `Challenge Rush Complete! You conquered ${(PLAYLISTS.find(p => p.id === opts.playlist)||{}).label || "Custom Draft"}!`;
    else if (opts.lv === 10 && (opts.ruleset === "nomagic" || opts.ruleset === "nomagic_the")) main = "No magic, no wings, no problem! You survived eternal night completely powerless!";
    else if (opts.lv === 10 && opts.ruleset === "std_the") main = "Every 'The' title conquered—from The Glowberry Fairy all the way to Shadow Bean!";
    else if (opts.lv >= 8 && opts.teamMode === "cricket") main = "The youngest Bean Team member saved Puddlebrook all by herself!";
    else if (opts.lv <= 2) main = "Sweet & simple! Ready to turn up the heat?";
    else if (opts.lv <= 4) main = "Nicely spiced! The whole kitchen is humming!";
    else if (opts.lv <= 6) main = "Hot out of the oven—you handled the rush!";
    else if (opts.lv === 7) main = "Big win! Think you're ready for Soul Melter?";
    else if (opts.lv === 8) main = "100% Save File! A true Master Baker!";
    else if (opts.lv === 9) main = "Sparkling Crown earned! Beyond the Fairy Finish!";
    else main = "The Shadow Bean is banished! Rainbow Fairy Bean Crown achieved!";
    if (["D","D+","D−","E","F"].includes(res.rankObj.letter)) {
      main += " You finished the whole gauntlet—try saving a snack or beating par for a higher grade!";
    }
    return { main, guest: ch && ch.guest ? ch.quote : "" };
  }

const customSignature = titles => (titles || []).map(t => EP_BY_TITLE.get(t)?.idx ?? -1).join(",");
  const splitKey = (title, ruleset, uncapped, parMode) => `${title}|${ruleset}|${uncapped ? 1 : 0}|${parMode}`;

  function computeSumOfBest(rounds, bestSplits, ruleset, uncapped, parMode) {
    if (!rounds || !rounds.length || !bestSplits) {
      return { totalSec: null, partialSec: 0, recorded: 0, total: rounds ? rounds.length : 0 };
    }
    let sum = 0, recorded = 0;
    for (const ep of rounds) {
      const val = bestSplits[splitKey(ep.title, ruleset, uncapped, parMode)];
      if (typeof val === "number" && Number.isFinite(val) && val > 0) {
        sum += val;
        recorded++;
      }
    }
    return {
      totalSec: recorded === rounds.length ? roundCs(sum) : null,
      partialSec: roundCs(sum),
      recorded,
      total: rounds.length
    };
  }
  function getMetaAndEps(ruleset, lv, playlist = "campaign", customTitles = []) {
    if (playlist === "campaign") {
      return { meta: LEVELS[lv - 1], eps: LINEUP_TITLES[ruleset][lv].map(t => EP_BY_TITLE.get(t)).filter(Boolean) };
    }
    const pl = PLAYLISTS.find(p => p.id === playlist) || PLAYLISTS[1];
    const titles = playlist === "custom" ? (customTitles || []) : pl.titles;
    const eps = titles.map(t => EP_BY_TITLE.get(t)).filter(Boolean);
    const [p, s, b] = pl.stock || [1, 2, 0];
    return {
      meta: {
        lv: 0, name: pl.label, rounds: eps.length, clearBonus: pl.clearBonus,
        parfait: p, smoothie: s, berry: b, berryName: "Crumb Cookies",
        hpNote: "Challenge Rush", color: "#ff77b7", bgA: "#1c1330", bgB: "#2f1942",
        glow: "rgba(255,119,183,0.36)", endurance: Math.min(1.4, eps.length * 0.085), hpPenalty: 0.45
      },
      eps
    };
  }

  function isValidOrder(order, len) {
    if (!Array.isArray(order) || order.length !== len) return false;
    const seen = new Set(order);
    return seen.size === len && order.every(i => Number.isInteger(i) && i >= 0 && i < len);
  }

  function getLockedFinaleCount(lv, len) {
    if (len <= 2) return Math.min(1, len);
    let desired;
    if (lv >= 10) desired = 4;
    else if (lv >= 8) desired = 3;
    else if (lv >= 4) desired = 2;
    else if (lv >= 1) desired = 1;
    else desired = len >= 12 ? 3 : len >= 7 ? 2 : 1; // Challenge Rushes / Custom Draft
    return Math.min(desired, Math.max(1, len - 2));
  }

  function buildKirbyPacedOrder(eps, ruleset, lv, uncapped, capNonThe) {
    const len = eps.length;
    if (len <= 2) return Array.from({ length: len }, (_, i) => i);
    const asc = Array.from({ length: len }, (_, i) => i).sort((a, b) => {
      const ra = getEpRating(eps[a], ruleset, uncapped, capNonThe);
      const rb = getEpRating(eps[b], ruleset, uncapped, capNonThe);
      return ra - rb || a - b;
    });
    const finaleCount = getLockedFinaleCount(lv, len);
    const openerCount = len >= 4 ? 1 : 0;
    const opener = asc.slice(0, openerCount);
    const finale = asc.slice(len - finaleCount);
    const middle = asc.slice(openerCount, len - finaleCount);

    let pacedMid;
    if (middle.length === 2) {
      pacedMid = [middle[1], middle[0]];
    } else {
      const splitAt = Math.ceil(middle.length / 2);
      const lower = middle.slice(0, splitAt);
      const upper = middle.slice(splitAt);
      pacedMid = [];
      for (let i = 0; i < splitAt; i++) {
        pacedMid.push(lower[i]);
        if (i < upper.length) pacedMid.push(upper[i]);
      }
    }
    return [...opener, ...pacedMid, ...finale];
  }

  function calcRun(ruleset, lv, opts, isCurrent = true, fallbackAvgRatio = opts.speedPct) {
    const playlist = opts.playlist || "campaign";
    const { meta, eps: rawEps } = getMetaAndEps(ruleset, lv, playlist, opts.customTitles);
    const eps = (isCurrent && isValidOrder(opts.roundOrder, rawEps.length))
      ? opts.roundOrder.map(i => rawEps[i])
      : rawEps;
    const failRound = opts.failRound > 0 ? Math.min(opts.failRound, eps.length) : 0;
    const failed = failRound > 0;
    const clearedCount = failed ? failRound - 1 : eps.length;
    const progressRatio = eps.length > 0 ? clearedCount / eps.length : 0;
    const isTimerMode = isCurrent && opts.timeMode === "per_timer";
    const refRoundCount = Math.max(1, opts.refRoundCount || eps.length);

    const rounds = eps.map((ep, idx) => {
      const r = getEpRating(ep, ruleset, opts.uncapped, opts.capNonThe);
      const parSec = getParSec(r, ep.is22m, opts.parMode);
      const base = epBaseScore(r, ep.is22m, opts.twoPhase);
      const status = failed ? (idx + 1 < failRound ? "cleared" : idx + 1 === failRound ? "ko" : "unreached") : "cleared";
      const isCleared = status === "cleared";
      const spdRatio = speedRatioForRound(parSec, idx, opts, isCurrent, fallbackAvgRatio);
      const spdBonus = isCleared ? round10(base * spdRatio) : 0;
      const isFlawless = isCleared && (isCurrent
        ? opts.flawlessFlags.has(idx)
        : idx < Math.round((opts.flawlessFlags.size / refRoundCount) * eps.length));
      const flawBonus = isFlawless ? round10(base * 0.20) : 0;
      const roundTimeSec = isCleared ? (isTimerMode ? Math.max(0, Number(opts.perFightSec[idx] ?? parSec)) : parSec * paceFactorForPct(spdRatio)) : 0;
      const belowThe = (ruleset === "nomagic_the" && !ep.startsWithThe && (opts.uncapped ? ep.nmUncapped : ep.nmR) >= 10.0);
      return { ...ep, idx, effR: r, parSec, base, status, spdRatio, spdBonus, isFlawless, flawBonus, roundTimeSec, belowThe };
    });

    const clearedRounds = rounds.filter(x => x.status === "cleared");
    const baseTotal = clearedRounds.reduce((s, x) => s + x.base, 0);
    const totalParSec = rounds.reduce((s, x) => s + x.parSec, 0);
    const elapsedTimeSec = clearedRounds.reduce((s, x) => s + x.roundTimeSec, 0);
    const clearTimeSec = (failed || !eps.length) ? null : (isTimerMode ? roundCs(elapsedTimeSec) : Math.round(elapsedTimeSec));

    const isGlobalSpeed = opts.timeMode === "global" || !isCurrent;
    const speedBonus = isGlobalSpeed
      ? round10(baseTotal * (opts.timeMode === "global" ? opts.speedPct : fallbackAvgRatio))
      : clearedRounds.reduce((s, x) => s + x.spdBonus, 0);

    const flawlessTotal = clearedRounds.reduce((s, x) => s + x.flawBonus, 0);
    const fullClearBonus = !eps.length ? 0 : (playlist === "custom" ? round10(rounds.reduce((s, x) => s + x.effR, 0) * 2500 + 10000) : meta.clearBonus);
    const clearBonus = failed ? 0 : fullClearBonus;

    const usedP = opts.ironChef ? 0 : Math.min(opts.usedParfait, meta.parfait);
    const usedS = opts.ironChef ? 0 : Math.min(opts.usedSmoothie, meta.smoothie);
    const usedB = opts.ironChef ? 0 : Math.min(opts.usedBerry, meta.berry);
    const totalStock = meta.parfait + meta.smoothie + meta.berry;
    const totalUsed = usedP + usedS + usedB;
    const noSnack = !failed && eps.length > 0 && totalUsed === 0;

    const unusedFoodBonus = (failed || !eps.length) ? 0 : ((meta.parfait - usedP)*500 + (meta.smoothie - usedS)*300 + (meta.berry - usedB)*200);
    const noSnackBonus = noSnack ? round10(baseTotal * 0.10) : 0;
    const effKos = opts.hardcore ? 0 : opts.kos;
    const koPenalty = effKos * 1000;

    const rawSubtotal = baseTotal + speedBonus + flawlessTotal + clearBonus + unusedFoodBonus + noSnackBonus - koPenalty;
    const mult = teamMult(opts.teamMode);
    const finalScore = Math.max(0, Math.round(rawSubtotal * mult));

    const fullBase = rounds.reduce((s, x) => s + x.base, 0);
    const maxSpeed = isGlobalSpeed ? round10(fullBase * 0.50) : rounds.reduce((s, x) => s + round10(x.base * 0.50), 0);
    const maxFlawless = rounds.reduce((s, x) => s + round10(x.base * 0.20), 0);
    const maxFood = meta.parfait*500 + meta.smoothie*300 + meta.berry*200;
    const maxNoSnack = round10(fullBase * 0.10);
    const maxBonus = maxSpeed + maxFlawless + maxFood + maxNoSnack;
    const perfectSubtotal = fullBase + fullClearBonus + maxBonus;

    const earnedBonusNoKo = speedBonus + flawlessTotal + unusedFoodBonus + noSnackBonus;
    const bonusPct = opts.flatKoRank
      ? ((earnedBonusNoKo / Math.max(1, maxBonus)) * 100) - (effKos * 5)
      : ((earnedBonusNoKo - koPenalty) / Math.max(1, maxBonus)) * 100;
    const legacyPct = Math.max(0, Math.min(100, (rawSubtotal / Math.max(1, perfectSubtotal)) * 100));

    const avgSpdRatio = clearedRounds.length ? clearedRounds.reduce((s, x) => s + x.spdRatio, 0) / clearedRounds.length : 0;
    const allGold = rounds.length > 0 && clearedRounds.length === rounds.length && clearedRounds.every(x => x.spdRatio >= 0.499);
    const allFlawless = rounds.length > 0 && clearedRounds.length === rounds.length && clearedRounds.every(x => x.isFlawless);
    const isPerfect = !failed && allGold && allFlawless && noSnack && effKos === 0;

    const rankObj = computeRank(opts.rankScale, bonusPct, legacyPct, isPerfect, failed, progressRatio, rounds.length, failRound, effKos > 0, allGold);

    const activeEps = failed ? clearedRounds : rounds;
    const fullAvgR = rounds.length ? rounds.reduce((s, x) => s + x.effR, 0) / rounds.length : 0;
    const avgR = activeEps.length ? activeEps.reduce((s, x) => s + x.effR, 0) / activeEps.length : 0;
    const minR = activeEps.length ? Math.min(...activeEps.map(x => x.effR)) : 0;
    const maxR = activeEps.length ? Math.max(...activeEps.map(x => x.effR)) : 0;
    const stoppedBy = failed ? rounds[failRound - 1] : null;

    let estEffectiveR = 0;
    if (activeEps.length) {
      const speedAdd = avgSpdRatio * 0.90;
      const healSaveRatio = totalStock > 0 ? (totalStock - totalUsed) / totalStock : 1;
      const noSnackAdd = noSnack ? (0.40 + meta.hpPenalty * 0.25) : healSaveRatio * 0.25;
      const flawRatio = activeEps.filter(x => x.isFlawless).length / activeEps.length;
      const soloAdd = opts.teamMode === "cricket" ? 0.90 : opts.teamMode === "solo" ? 0.45 : 0;
      const partialEnd = meta.endurance * (activeEps.length / Math.max(1, rounds.length));
      const specialsCleared = activeEps.filter(x => x.is22m).length;
      estEffectiveR = avgR + partialEnd + meta.hpPenalty + (specialsCleared * 0.08) + speedAdd + noSnackAdd + (flawRatio * 0.55) + soloAdd;
    }

    return {
      meta, rounds, failed, failRound, clearedCount, progressRatio, stoppedBy,
      baseTotal, speedBonus, flawlessTotal, clearBonus, unusedFoodBonus, noSnackBonus,
      koPenalty, effKos, rawSubtotal, mult, finalScore, avgSpdRatio, isGlobalSpeed, isTimerMode,
      totalParSec, elapsedTimeSec, clearTimeSec,
      noSnack, totalUsed, totalStock, usedP, usedS, usedB,
      bonusPct, legacyPct, isPerfect, rankObj,
      fullAvgR, avgR, minR, maxR, estEffectiveR,
      flawlessClearedCount: clearedRounds.filter(x => x.isFlawless).length
    };
  }

  function calcMarathon(parMode, twoPhase, uncapped, capNonThe) {
    return RULESETS.map(rs => {
      let totalPar = 0, minScore = 0, maxScore = 0, totalRds = 0;
      for (let lv = 1; lv <= 10; lv++) {
        const m = LEVELS[lv - 1];
        const eps = LINEUP_TITLES[rs.id][lv].map(t => EP_BY_TITLE.get(t)).filter(Boolean);
        let lvBase = 0, lvFlaw = 0;
        eps.forEach(ep => {
          const r = getEpRating(ep, rs.id, uncapped, capNonThe);
          totalPar += getParSec(r, ep.is22m, parMode);
          const b = epBaseScore(r, ep.is22m, twoPhase);
          lvBase += b; lvFlaw += round10(b * 0.20);
        });
        minScore += lvBase + m.clearBonus;
        maxScore += lvBase + round10(lvBase * 0.50) + lvFlaw + m.clearBonus + (m.parfait*500 + m.smoothie*300 + m.berry*200) + round10(lvBase * 0.10);
        totalRds += eps.length;
      }
      return { ...rs, totalRds, totalPar, minScore, maxScore };
    });
  }

  function runCoreSelfTests() {
    const results = [];
    const ok = (name, cond, detail = "") => results.push({ test: name, status: cond ? "PASS" : "FAIL", detail: cond ? "OK" : String(detail) });
    const eq = (name, actual, expected) => ok(name, actual === expected, `got ${actual}, expected ${expected}`);

    const baseOpts = (ov = {}) => ({
      playlist: "campaign", parMode: "etoh_linear", timeMode: "global", speedPct: 0.25,
      perFightPct: [], perFightSec: [], failRound: 0, kos: 0, usedParfait: 0, usedSmoothie: 0, usedBerry: 0,
      teamMode: "team", rankScale: "balanced", uncapped: false, twoPhase: true, ironChef: false,
      flatKoRank: true, hardcore: false, capNonThe: false, flawlessFlags: new Set(), customTitles: [], ...ov
    });

    // 1. Catalog integrity
    eq("Catalog total === 111", ALL_EPS.length, 111);
    eq("Unique titles === 111", new Set(ALL_EPS.map(e => e.title)).size, 111);
    eq("Season 1 count === 72", ALL_EPS.filter(e => e.season === 1).length, 72);
    eq("Season 2 count === 39", ALL_EPS.filter(e => e.season === 2).length, 39);
    eq("\"The\" titles === 26", ALL_EPS.filter(e => e.startsWithThe).length, 26);
    eq("22m specials === 9", ALL_EPS.filter(e => e.is22m).length, 9);
    eq("Holiday tags === 5", ALL_EPS.filter(e => e.tags.includes("hol")).length, 5);
    eq("Emotional tags === 5", ALL_EPS.filter(e => e.tags.includes("emo")).length, 5);

    // 2. Lineups & Playlists
    const missing = [];
    let countOk = true;
    RULESETS.forEach(rs => {
      for (let lv = 1; lv <= 10; lv++) {
        const arr = LINEUP_TITLES[rs.id][lv];
        if (arr.length !== LEVELS[lv - 1].rounds) countOk = false;
        arr.forEach(t => { if (!EP_BY_TITLE.has(t)) missing.push(`${rs.id} Lv.${lv}: ${t}`); });
      }
    });
    PLAYLISTS.forEach(pl => {
      if (pl.titles) pl.titles.forEach(t => { if (!EP_BY_TITLE.has(t)) missing.push(`Playlist ${pl.id}: ${t}`); });
    });
    ok("All lineup & playlist titles exist", missing.length === 0, missing.join(", "));
    ok("All campaign round counts match LEVELS", countOk, "Mismatch");

    // 3. Tiers & Time
    eq("getTier(0.00) = Effortless", getTier(0.00).name, "Effortless");
    eq("getTier(0.994) = Effortless", getTier(0.994).name, "Effortless");
    eq("getTier(0.996) = Easy", getTier(0.996).name, "Easy");
    eq("getTier(9.994) = Extreme", getTier(9.994).name, "Extreme");
    eq("getTier(14.994) = Nil", getTier(14.994).name, "Nil");
    eq("getTier(15.00) = Nil+", getTier(15.00).name, "Nil+");
    eq("getTier(16.00) = TooHard", getTier(16.00).name, "TooHard");
    eq("getTier(17.99) = TooHard+", getTier(17.99).name, "TooHard+");
    eq("fmtTime(59.999) rollover", fmtTime(59.999), "01:00.00");
    eq("fmtTime(145.65)", fmtTime(145.65), "02:25.65");
    eq("fmtTime(13200, true)", fmtTime(13200, true), "3:40:00.00");
    eq("fmtDelta under par", fmtDelta(690, 1380, true).text, "−11:30.00 under par");

    // 4. Par & Uncapped & Monotonic cap
    eq("Par Pizza Party!", getParSec(0.55, false, "etoh_linear"), 40);
    eq("Par Shadow Bean NM", getParSec(14.95, true, "etoh_linear"), 185);
    eq("Par Shadow Bean NM Exp", getParSec(14.95, true, "etoh_exp"), 245);
    eq("Par Flat 22m", getParSec(10.00, true, "flat"), 120);
    eq("Par Real 22m", getParSec(10.00, true, "real"), 1320);

    const sb = EP_BY_TITLE.get("The Legend of the Shadow Bean!");
    const od = EP_BY_TITLE.get("Oopsie Doodle!");
    const gf = EP_BY_TITLE.get("The Glowberry Fairy!");
    eq("Shadow Bean NM capped = 14.95", getEpRating(sb, "nomagic", false, false), 14.95);
    eq("Shadow Bean NM uncapped = 17.35", getEpRating(sb, "nomagic", true, false), 17.35);
    eq("Shadow Bean Std+\"The\" uncapped = 17.99", getEpRating(sb, "std_the", true, false), 17.99);
    eq("Shadow Bean NM+\"The\" uncapped = 17.99", getEpRating(sb, "nomagic_the", true, false), 17.99);
    eq("Oopsie Doodle NM uncapped = 16.55", getEpRating(od, "nomagic", true, false), 16.55);
    eq("Glowberry Fairy \"The\" = 10.00", getEpRating(gf, "std_the", true, false), 10.00);
    eq("2-Phase off Shadow Bean Std = 36,130", epBaseScore(10.35, true, false), 36130);
    ok("Uncapped Shadow Bean > 2× capped", epBaseScore(17.35, true, true) > epBaseScore(14.95, true, true) * 2);

    [false, true].forEach(unc => {
      const rs = LINEUP_TITLES.nomagic_the[7].map(t => getEpRating(EP_BY_TITLE.get(t), "nomagic_the", unc, true));
      ok(`NM+"The" Lv.7 cap monotonic (uncapped=${unc})`, rs.every(v => v < 10.0) && rs.every((v, i) => i === 0 || v >= rs[i - 1]), rs.join(", "));
    });

    // 5. Baselines, Modes, KO & Marathon
    const lv1 = calcRun("standard", 1, baseOpts(), true);
    eq("Lv.1 Sweet Breeze Silver No-Snack = 11,890", lv1.finalScore, 11890);
    eq("Lv.1 Par = 160s", lv1.totalParSec, 160);

    const lv10Cas = calcRun("standard", 10, baseOpts({ usedBerry: 1, kos: 1 }), true);
    eq("Lv.10 Std Z Silver/1Crumb/1KO = 558,710", lv10Cas.finalScore, 558710);
    eq("Lv.10 Std Z Par = 1380s", lv10Cas.totalParSec, 1380);
    eq("Lv.10 Solo Cricket = 838,065", calcRun("standard", 10, baseOpts({ usedBerry: 1, kos: 1, teamMode: "cricket" }), true).finalScore, 838065);
    eq("Lv.10 NM Z Par = 1850s", calcRun("nomagic", 10, baseOpts(), true).totalParSec, 1850);

    const all15 = new Set(Array.from({ length: 15 }, (_, i) => i));
    const lv10Perf = calcRun("standard", 10, baseOpts({ speedPct: 0.50, ironChef: true, flawlessFlags: all15 }), true);
    eq("Lv.10 S+ Global = 696,100", lv10Perf.finalScore, 696100);
    ok("Lv.10 S+ Global isPerfect & S+", lv10Perf.isPerfect && lv10Perf.rankObj.letter === "S+");

    const lv10Tier = calcRun("standard", 10, baseOpts({ timeMode: "per_tier", perFightPct: Array(15).fill(0.50), ironChef: true, flawlessFlags: all15 }), true);
    ok("Lv.10 S+ Per-Fight Tier 100%", lv10Tier.isPerfect && Math.round(lv10Tier.bonusPct) === 100);

    const goldSecs = LINEUP_TITLES.standard[10].map(t => {
      const ep = EP_BY_TITLE.get(t);
      return getParSec(getEpRating(ep, "standard", false, false), ep.is22m, "etoh_linear") * 0.5;
    });
    const lv10Timer = calcRun("standard", 10, baseOpts({ timeMode: "per_timer", perFightSec: goldSecs, ironChef: true, flawlessFlags: all15 }), true);
    ok("Lv.10 S+ Per-Fight Timer 100%", lv10Timer.isPerfect && Math.round(lv10Timer.bonusPct) === 100);

    const ko11 = calcRun("standard", 10, baseOpts({ failRound: 11, rankScale: "legacy" }), true);
    ok("KO R11 zeroes Clear/Food/NoSnack/Time", ko11.failed && ko11.clearedCount === 10 && ko11.clearBonus === 0 && ko11.unusedFoodBonus === 0 && ko11.noSnackBonus === 0 && ko11.clearTimeSec === null);
    eq("KO R11 Legacy = D", ko11.rankObj.letter, "D");
    eq("KO R6 Legacy = E", calcRun("standard", 10, baseOpts({ failRound: 6, rankScale: "legacy" }), true).rankObj.letter, "E");
    eq("KO R5 Legacy = F", calcRun("standard", 10, baseOpts({ failRound: 5, rankScale: "legacy" }), true).rankObj.letter, "F");

    const mar = calcMarathon("etoh_linear", true, false, false);
    eq("Marathon totals 99 rounds", mar[0].totalRds, 99);
    ok("Marathon S+ > Bare Clear", mar.every(m => m.maxScore > m.minScore));
    eq("normStr strips diacritics", normStr("Café Soufflé"), "cafe souffle");

    const s1Pl = PLAYLISTS.find(p => p.id === "s1");
    const s2Pl = PLAYLISTS.find(p => p.id === "s2");
    ok("Season 1 Rush is 100% Season 1", s1Pl.titles.every(t => EP_BY_TITLE.get(t)?.season === 1));
    ok("Season 2 Rush is 100% Season 2", s2Pl.titles.every(t => EP_BY_TITLE.get(t)?.season === 2));

    const shufOrder = [0, 2, 1, 3];
    const shufLv1 = calcRun("standard", 1, baseOpts({ roundOrder: shufOrder }), true);
    eq("Shuffle preserves Global score", shufLv1.finalScore, lv1.finalScore);
    eq("Shuffle locks Finale round", shufLv1.rounds[3].title, lv1.rounds[3].title);

    eq("Locked finale Lv.1 = 1", getLockedFinaleCount(1, 4), 1);
    eq("Locked finale Lv.5 = 2", getLockedFinaleCount(5, 9), 2);
    eq("Locked finale Lv.9 = 3", getLockedFinaleCount(9, 14), 3);
    eq("Locked finale Lv.10 = 4", getLockedFinaleCount(10, 15), 4);
    eq("Locked finale Rush(12) = 3", getLockedFinaleCount(0, 12), 3);
    const lv10Eps = LINEUP_TITLES.standard[10].map(t => EP_BY_TITLE.get(t));
    const paced10 = buildKirbyPacedOrder(lv10Eps, "standard", 10, false, false);
    ok("Kirby Paced Lv.10 locks opener & final quartet",
      isValidOrder(paced10, 15) &&
      paced10[0] === 0 &&
      paced10.slice(11).join(",") === "11,12,13,14" &&
      paced10.join(",") !== "0,1,2,3,4,5,6,7,8,9,10,11,12,13,14",
      paced10.join(","));

    const fakeRounds = lv1.rounds;
    const partialMap = { [splitKey("Pizza Party!", "standard", false, "etoh_linear")]: 18.5 };
    const sobPartial = computeSumOfBest(fakeRounds, partialMap, "standard", false, "etoh_linear");
    ok("SoB partial returns null totalSec & 1/4 count", sobPartial.totalSec === null && sobPartial.recorded === 1 && sobPartial.partialSec === 18.5);

    const fullMap = {};
    fakeRounds.forEach(r => { fullMap[splitKey(r.title, "standard", false, "etoh_linear")] = 20.0; });
    const sobFull = computeSumOfBest(fakeRounds, fullMap, "standard", false, "etoh_linear");
    eq("SoB full 4-round totalSec === 80", sobFull.totalSec, 80);

    const customEasy = calcRun("standard", 1, baseOpts({ playlist: "custom", customTitles: ["Pizza Party!", "Copykitties!"] }), true);
    const customHard = calcRun("standard", 1, baseOpts({ playlist: "custom", customTitles: ["Oopsie Doodle!", "The Legend of the Shadow Bean!"] }), true);
    eq("Custom Draft easy clearBonus = 13,000", customEasy.clearBonus, 13000);
    eq("Custom Draft hard clearBonus = 57,000", customHard.clearBonus, 57000);
    ok("Custom Draft clearBonus scales with difficulty", customHard.clearBonus > customEasy.clearBonus);
    eq("Custom Draft KO zeroes clearBonus", calcRun("standard", 1, baseOpts({ playlist: "custom", customTitles: ["Pizza Party!", "Copykitties!"], failRound: 2 }), true).clearBonus, 0);
    const customSloppy = calcRun("standard", 1, baseOpts({
      playlist: "custom", customTitles: ["Pizza Party!", "Copykitties!"],
      speedPct: 0, usedParfait: 1, usedSmoothie: 2, usedBerry: 1, rankScale: "legacy"
    }), true);
    ok("Custom Draft Legacy bare clear stays < 90%", customSloppy.legacyPct < 90, customSloppy.legacyPct.toFixed(1));

    return results;
  }

  global.CafeEngine = {
    esc, normStr, round10, round5, roundCs, fmt, fmtTime, fmtParShort, fmtDelta,
    getTier, badgeHTML, spectrumBackground, rulesetDesc, getParSec, getEpRating,
    epBaseScore, paceFactorForPct, secForPct, teamMult, speedRatioForRound,
    starsFor, cafeTitle, computeRank, getVictoryMessage, customSignature,
    getMetaAndEps, isValidOrder, getLockedFinaleCount, buildKirbyPacedOrder,
    splitKey, computeSumOfBest, calcRun, calcMarathon, runCoreSelfTests
  };
})(window);
