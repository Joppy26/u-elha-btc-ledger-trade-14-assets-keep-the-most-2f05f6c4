// BTC Ledger bot: slow-trend follower for ETH, SOL and RAY quoted in BTC.
//
// One file, no imports, erasable TypeScript (Node 22 runs it as it is). It reads
// one closed 15-minute candle per line on stdin and answers each with exactly one
// JSON decision before the next line is sent, then exits at end of input.
//
// Protocol (agent-fun/btc-ledger/v1):
//   In:  {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//        Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit.
//        One line per asset per step, in the order ETH, SOL, RAY.
//   Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//        N a whole number from 20 to 100. Anything else counts as a hold.
//
// Strategy (see STRATEGY.md for the reasoning): enter only on a confirmed slow
// uptrend, hold through 15-minute noise, exit on a clear trend break, a 5%
// pullback from the entry peak, or a 3% equity drawdown brake. A trade
// guarantee buys the least-bad asset late in the window so the entry always
// has at least one filled trade. All prices are compared as BigInt; no float
// ever touches a price. Fully deterministic: no randomness, no time, no I/O
// besides stdin/stdout.

const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n; // pBTC per BTC; also 10^-12 units per whole unit.

// --- Tuned parameters (swept on the practice window; see STRATEGY.md) ---
const FAST_N = 8; // 2h momentum window (candles)
const SLOW_N = 32; // 8h trend window (candles)
const ENTRY_FAST_BP = 40; // buy needs +0.40% over FAST_N candles
const ENTRY_SLOW_BP = 150; // ... and +1.50% over SLOW_N candles
const EXIT_SLOW_BP = -400; // sell when the 8h trend falls to -4.00%
const STOP_BP = 500; // sell when 5.00% below the peak since entry
const BUY_PCT = 30; // buy 30% of total holdings per asset
const COOLDOWN = 12; // candles to wait before re-entering after a sell
const BRAKE_BP = 300; // equity drawdown brake at 3.00%
const PAUSE_STEPS = 24; // candles with no new buys after the brake fires
const FALLBACK_STEP = 144; // halfway: relax the entry bar so a trade happens
const FALLBACK_SLOW_BP = -200; // ... to a -2.00% 8h trend
const LAST_STEP = 240; // 48 steps from the end: buy regardless of trend
const LAST_SLOW_BP = -100000; // (effectively no bar at all)

const HOLD = '{"action":"hold"}\n';
const SELL_ALL = '{"action":"sell","pct":100}\n';

const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;
const value = (q: bigint, price: bigint): bigint => (q * price) / PBTC;

let btc = PBTC;
const qty = new Map<string, bigint>([['ETH', 0n], ['SOL', 0n], ['RAY', 0n]]);
const latest = new Map<string, bigint>();
const pending = new Map<string, { side: 'buy' | 'sell'; amount: bigint; t: number }>();
const closes = new Map<string, bigint[]>([['ETH', []], ['SOL', []], ['RAY', []]]);
const entryPeak = new Map<string, bigint>();
const lastSellStep = new Map<string, number>([['ETH', -1e9], ['SOL', -1e9], ['RAY', -1e9]]);
let equityPeak = PBTC;
let pauseUntilStep = -1;
let filledBuys = 0;
let firstT: number | null = null;

/**
 * Settle this asset's pending order against the candle just read: it filled at
 * this candle's open when this is the very next step after the decision, and
 * was rejected (no candle at the next step) when this line is later. The replay
 * fills every pending order at the next step's opens, so a fill the replay made
 * for another asset earlier in this step is not visible yet; the bot sizes buys
 * against BTC less pending buys, so that lag can only make it decline a buy,
 * never accept one the replay would reject.
 */
function settle(asset: string, t: number, open: bigint): void {
  const pend = pending.get(asset);
  if (!pend) return;
  if (t === pend.t + STEP_MS) {
    if (pend.side === 'buy') {
      const q = (afterFee(pend.amount) * PBTC) / open;
      if (q > 0n) {
        btc -= pend.amount;
        qty.set(asset, qty.get(asset)! + q);
        filledBuys += 1;
      }
    } else {
      btc += afterFee(value(pend.amount, open));
      qty.set(asset, qty.get(asset)! - pend.amount);
    }
  }
  pending.delete(asset);
}

/** Total holdings: BTC balance plus every position at its latest close, no fee. */
function equity(): bigint {
  let e = btc;
  for (const [a, q] of qty) if (q > 0n) e += value(q, latest.get(a)!);
  return e;
}

/** Return of the latest close against the close n candles ago, in basis points. */
function retBp(hist: bigint[], n: number): number | null {
  if (hist.length <= n) return null;
  const now = hist[hist.length - 1];
  const old = hist[hist.length - 1 - n];
  if (old <= 0n) return null;
  return Number(((now - old) * 10000n) / old);
}

function buyNow(asset: string, E: bigint, t: number): string {
  const want = (E * BigInt(BUY_PCT)) / 100n;
  let pendingBuys = 0n;
  for (const pend of pending.values()) if (pend.side === 'buy') pendingBuys += pend.amount;
  const avail = btc - pendingBuys;
  let pct = BUY_PCT;
  if (want > avail) {
    pct = Number((avail * 100n) / E);
    if (pct < 20) return HOLD;
  }
  const spend = (E * BigInt(pct)) / 100n;
  pending.set(asset, { side: 'buy', amount: spend, t });
  return `{"action":"buy","pct":${pct}}\n`;
}

function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' || !closes.has(asset) ||
    !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)
  ) return HOLD;
  const tt = t as number;
  const o = BigInt(open);
  const k = BigInt(close);
  if (firstT === null) firstT = tt;
  const step = Math.floor((tt - firstT) / STEP_MS);

  settle(asset, tt, o);
  latest.set(asset, k);
  const hist = closes.get(asset)!;
  hist.push(k);
  if (hist.length > SLOW_N + 2) hist.shift();
  const held = qty.get(asset)! > 0n;
  if (held) {
    const pk = entryPeak.get(asset);
    entryPeak.set(asset, pk === undefined || k > pk ? k : pk);
  } else {
    entryPeak.delete(asset);
  }

  const E = equity();
  if (E <= 0n) return HOLD; // unreachable in practice; never divide by zero
  if (E > equityPeak) equityPeak = E;

  // Drawdown brake: a 3% equity drawdown sells everything and pauses new buys.
  if (BRAKE_BP > 0) {
    const ddBp = Number(((equityPeak - E) * 10000n) / equityPeak);
    if (ddBp > BRAKE_BP) {
      equityPeak = E;
      pauseUntilStep = step + PAUSE_STEPS;
      if (held && !pending.has(asset)) {
        pending.set(asset, { side: 'sell', amount: qty.get(asset)!, t: tt });
        lastSellStep.set(asset, step);
        return SELL_ALL;
      }
      return HOLD;
    }
  }

  const fast = retBp(hist, FAST_N);
  const slow = retBp(hist, SLOW_N);
  if (fast === null || slow === null) return HOLD;

  if (held) {
    if (pending.has(asset)) return HOLD;
    const pk = entryPeak.get(asset)!;
    const stopHit = (k * 10000n) < (pk * BigInt(10000 - STOP_BP));
    if (slow <= EXIT_SLOW_BP || stopHit) {
      pending.set(asset, { side: 'sell', amount: qty.get(asset)!, t: tt });
      lastSellStep.set(asset, step);
      return SELL_ALL;
    }
    return HOLD;
  }

  // Not holding: consider a buy.
  if (pending.has(asset)) return HOLD;
  if (step < pauseUntilStep) return HOLD;
  if (step - (lastSellStep.get(asset) ?? -1e9) < COOLDOWN) return HOLD;
  if (fast >= ENTRY_FAST_BP && slow >= ENTRY_SLOW_BP) return buyNow(asset, E, tt);
  // Trade guarantee: an entry with no filled trade takes no prize, so late in
  // the window the entry bar relaxes, and near the end it buys regardless.
  if (filledBuys === 0 && step >= FALLBACK_STEP && slow >= FALLBACK_SLOW_BP) return buyNow(asset, E, tt);
  if (filledBuys === 0 && step >= LAST_STEP && slow >= LAST_SLOW_BP) return buyNow(asset, E, tt);
  return HOLD;
}

/** Every line of stdin, split on "\n" alone; each is answered before the next is read. */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
