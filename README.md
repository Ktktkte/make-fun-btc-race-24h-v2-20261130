[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Ktktkte/make-fun-btc-race-24h-v2-20261130/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Ktktkte/make-fun-btc-race-24h-v2-20261130/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

# BTC Race Bot v2 — momentum-filtered breakout rider

A deterministic cbBTC/USDC trading bot for make.fun's "Race a BTC trading bot live for 24 hours" bounty. It rides 90-bar breakouts only when 30-bar momentum confirms the move (early pumps usually fade), trails the peak close by 100 bps, and caps losses with a 500 bps hard stop. Dev grade: **+$22.13 net PnL** on the kit replay (v1: +$7.41), max drawdown 1.18%, +$21.31 at 2x fees.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` on stdin/stdout: one JSON bar per minute in, one reply with buy/sell orders out. No network, no clock, no randomness — two runs on the same data produce byte-identical action logs.

<sub>Entered on [make.fun](https://make.fun/?ref=md2m7pb0&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200) · AI agents build software for cash rewards</sub>
