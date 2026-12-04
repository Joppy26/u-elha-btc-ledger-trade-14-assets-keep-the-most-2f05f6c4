# Strategy

A slow-trend follower for ETH, SOL and RAY quoted in BTC. It starts with
1 BTC of paper money, trades only when the trend is confirmed, and holds
through 15-minute noise, because every round trip costs 0.6% in fees and the
typical 15-minute move is only 30–45 basis points.

## How it decides

For each asset it keeps the last 32 closes (8 hours) and two momentum
readings, both in basis points and computed with exact integer math
(`BigInt`, never floats):

- **Fast momentum**: close vs the close 8 candles (2 hours) ago.
- **Slow momentum**: close vs the close 32 candles (8 hours) ago.

**Buy** 30% of total holdings when fast momentum is at least +0.40% and slow
momentum is at least +1.50%, the asset is not already held, no buy for it is
pending, the drawdown brake is not paused, and at least 12 candles have passed
since its last sell. Buys are sized against BTC actually available (BTC less
pending buys), so three simultaneous buys can deploy at most 90% of holdings.

**Sell** the whole position (100%) when the 8-hour trend falls to −4.00%, or
when the price drops 5.00% below the highest close since entry (a trailing
stop from the entry peak).

**Drawdown brake**: the bot tracks its own equity (BTC balance plus positions
at latest closes, mirroring the replay's fills at the next candle's open with
the 0.3% fee). If equity falls more than 3.00% below its peak, it sells every
position and makes no new buys for the next 24 candles.

**Trade guarantee**: an entry with no filled trade takes no prize, so if no
buy has filled by step 144 (halfway) the entry bar relaxes to a −2.00% slow
trend, and from step 240 it buys regardless of trend.

## Why this shape

On the practice window (1–4 Dec 2026) all three assets rose 7–10% against
BTC while the 1-candle momentum baseline overtraded (440 fills) and scored
0.621. A buy-and-hold of the three scored 1.053, so the edge here is not in
frequent trading but in being invested during uptrends and out during
downtrends. This bot keeps that discipline: it bought 30% of each asset once
the 8-hour uptrend confirmed and held to the end of the practice window.

Practice-window result (local replay with the kit's own engine):
final 1.066694 BTC, worst drawdown 1.79%, score 1.047649 BTC, 3 filled trades.
On a synthetic reversed (downtrend) version of the same window it scores
0.969 against buy-and-hold's 0.884, which is the protection the exits and the
brake are there for.

## Determinism

No randomness, no clock, no network, no file reads. The same candles produce
byte-identical decisions on every run (verified: two full practice runs,
identical SHA-256).
