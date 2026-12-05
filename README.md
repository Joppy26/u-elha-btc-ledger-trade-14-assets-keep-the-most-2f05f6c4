# BTC Ledger: Trade 14 Assets, Keep the Most BTC

A slow-trend-following bot that trades ETH, SOL and RAY against BTC on
15-minute candles: it buys 30% of holdings per asset only once the 8-hour
uptrend is confirmed, holds through 15-minute noise, and exits on a trend
break, a 5% pullback from the entry peak, or a 3% equity drawdown brake.

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Joppy26/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Joppy26/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Bounty: https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4

## Practice result

Local replay on the practice window (1–4 Dec 2026, kit's own engine):
final 1.066694 BTC, worst drawdown 1.79%, score 1.047649 BTC, 3 filled trades.
Momentum baseline on the same window: 0.620892 BTC.

## How to run

```sh
node main.ts
```

Reads one JSON candle per line on stdin, answers each with one JSON decision
(`{"action":"hold"}` or `{"action":"buy","pct":N}` / `{"action":"sell","pct":N}`).
Single file, no imports, no dependencies. Fully deterministic: the same
candles give byte-identical decisions on every run.

See [STRATEGY.md](STRATEGY.md) for how the bot decides.

## License

MIT — see [LICENSE](LICENSE).
