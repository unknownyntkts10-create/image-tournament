// tournament.js — pure functions for bracket planning.
// Exposed as window.Tournament (plain global) so the app can be opened
// directly via file:// without relying on ES module loading.

window.Tournament = (function () {
  const MAIN_ROUND_NAMES = {
    64: "64 Besar",
    32: "32 Besar",
    16: "16 Besar",
    8: "Perempat Final",
    4: "Semifinal",
    2: "Final",
  };

  function isPow2(n) {
    return n > 0 && (n & (n - 1)) === 0;
  }

  // Largest power of two <= n
  function largestPow2LE(n) {
    let p = 1;
    while (p * 2 <= n) p *= 2;
    return p;
  }

  // Given the number of participants ENTERING a round, returns how many
  // will advance out of it (the "target").
  function nextTarget(n) {
    if (n <= 1) return n;
    if (isPow2(n)) return n / 2;
    return largestPow2LE(n);
  }

  // Human-facing round name for a given "participants entering" count.
  function displayNameForSize(n) {
    return MAIN_ROUND_NAMES[n] || "Babak Kualifikasi";
  }

  // Precompute the total number of matches across the ENTIRE tournament for N
  // participants. This is deterministic and does not depend on who wins,
  // so it can be shown as the fixed denominator of the progress bar.
  function totalMatches(n) {
    let total = 0;
    let cur = n;
    while (cur > 1) {
      const target = nextTarget(cur);
      total += cur - target;
      cur = target;
    }
    return total;
  }

  // Returns the full sequence of round sizes, e.g. [1000,512,256,128,64,32,16,8,4,2]
  function planRoundSizes(n) {
    const sizes = [];
    let cur = n;
    while (cur > 1) {
      sizes.push(cur);
      cur = nextTarget(cur);
    }
    return sizes;
  }

  // Build a single round definition from an ORDERED array of participant ids.
  // Order matters: once the tournament starts, the relative order of ids
  // determines pairing and byes, and is never re-shuffled.
  // Returns: { name, size, byes: [ids], pairs: [{a,b,winner:null}], nextPairIndex }
  function planRound(participantIds) {
    const n = participantIds.length;
    const target = nextTarget(n);
    const matchCount = n - target;
    const byeCount = n - matchCount * 2;

    const byes = participantIds.slice(0, byeCount);
    const playing = participantIds.slice(byeCount);

    const pairs = [];
    for (let i = 0; i < playing.length; i += 2) {
      pairs.push({ a: playing[i], b: playing[i + 1], winner: null });
    }

    return {
      name: displayNameForSize(n),
      size: n,
      byes,
      pairs,
      nextPairIndex: 0,
    };
  }

  // Given a completed round, compute the ordered list of ids advancing
  // (byes first, then match winners in match order — a simple, fixed rule).
  function advancingFromRound(round) {
    return round.byes.concat(round.pairs.map((p) => p.winner));
  }

  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  // Sum of matches already decided across a rounds[] history.
  function completedMatchesCount(rounds) {
    let count = 0;
    for (const r of rounds) {
      count += r.pairs.filter((p) => p.winner !== null).length;
    }
    return count;
  }

  function remainingParticipantsCount(rounds, currentRoundIndex) {
    const round = rounds[currentRoundIndex];
    if (!round) return 0;
    const decided = round.pairs.filter((p) => p.winner !== null).length;
    const undecidedPairs = round.pairs.length - decided;
    return round.byes.length + decided + undecidedPairs * 2;
  }

  return {
    isPow2, largestPow2LE, nextTarget, displayNameForSize, totalMatches,
    planRoundSizes, planRound, advancingFromRound, shuffle,
    completedMatchesCount, remainingParticipantsCount,
  };
})();
