// BTC race bot v2 — momentum-filtered breakout rider (cbBTC/USDC, 1-minute bars).
//
// Protocol: agent-fun/bars-replay/v1. The bot reads one bar per batch from the
// hello handshake and answers with buy/sell orders. Orders decided on a bar
// fill at the next bar's open, so every decision here uses only closes the
// bot has already seen. No clock, no environment, no randomness: the run is
// fully deterministic, so two runs on the same data give byte-identical
// action logs.
//
// Strategy (written fresh for v2):
//   * Breakout entry: the bar close makes a new high over the previous 90
//     bars. A bare breakout is a weak signal on this pool — early pumps
//     usually fade — so the entry also needs survival momentum: the close
//     must be up over the last 30 bars.
//   * Two tiers: strong momentum (30-bar return >= 40 bps) buys with all
//     cash. A weak breakout (>= 20 bps) is normally skipped — on the dev
//     window those entries are the ones that fade — but if the bot has still
//     not traded by bar 1000 it takes a half-size weak entry rather than
//     sitting out the whole race with zero trades. The fallback never fires
//     on the dev window (the strong entry lands first), so it costs nothing
//     there and only insures the live window against a quiet day.
//   * While holding, a trailing stop 100 bps below the highest close since
//     entry locks in the rally, and a hard stop 500 bps below the entry
//     price caps the damage when a breakout turns into a rug.
//   * No new entries from bar 1420 on: any open position is sold there, so
//     the bot is flat well before the final flatten at the last close and
//     never rides the last minutes blind.
//
// All arithmetic is integer (bigint) in the harness units: prices at
// price_scale 5, quantities at qty_scale 8, cash in micro-USDC.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Strategy parameters (bps unless noted).
const LOOKBACK_BARS = 90; // breakout lookback: new 90-bar high
const MOMENTUM_BARS = 30; // survival filter window
const MOMENTUM_STRONG_BPS = 40; // full-size entry
const MOMENTUM_WEAK_BPS = 20; // half-size entry
const TRAILING_STOP_BPS = 100; // trail below the peak close since entry
const HARD_STOP_BPS = 500; // stop below the entry fill price
const EXIT_BAR = 1420; // stop opening new trades here; sell anything open
const RELAX_BAR = 1000; // after this bar, a still-tradeless bot accepts weak entries
const MAX_SLIPPAGE_BPS = 300; // headroom for the next bar's open vs close

const BPS_DENOM = 10000n;

// Rolling history of closes and highs, indexed by batch seq.
const closes: bigint[] = [];
const highs: bigint[] = [];

// Position state, updated from the fills each batch reports.
let entryPrice: bigint | null = null;
let peakClose: bigint | null = null;
let filledBuys = 0;

function momentumBps(now: bigint, then: bigint): bigint {
  if (then <= 0n) return -10000n;
  return ((now - then) * BPS_DENOM) / then;
}

// Rolling high over the previous n bars, NOT including the bar that just
// closed: the breakout test is "close above every high before this bar".
// Including the current bar's own high would make the test impossible,
// because a bar's close never exceeds its own high.
function rollingHigh(n: number): bigint {
  let hi = 0n;
  const end = highs.length - 1;
  const start = end - n;
  for (let i = start; i < end; i++) {
    if (highs[i]! > hi) hi = highs[i]!;
  }
  return hi;
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar !== undefined) {
      closes.push(BigInt(bar.c));
      highs.push(BigInt(bar.h));
    }

    // Learn entry prices from fills: a buy that filled on this batch sets
    // the entry price (and resets the peak); sells clear the position.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL || fill.status !== 'filled') continue;
      if (fill.side === 'buy') {
        entryPrice = BigInt(fill.price);
        peakClose = closes.length > 0 ? closes[closes.length - 1]! : entryPrice;
        filledBuys++;
      } else {
        entryPrice = null;
        peakClose = null;
      }
    }

    const close = state.close(SYMBOL);
    if (close === null) return [];
    if (state.warmingUp) return [];

    const pos = state.positions.get(SYMBOL);
    const qty = pos?.qty ?? 0n;
    const holding = qty > 0n;

    if (holding && peakClose !== null && close > peakClose) {
      peakClose = close;
    }

    const seq = state.seq;

    // Flat from EXIT_BAR on: sell anything still held, open nothing new.
    if (seq >= EXIT_BAR) {
      if (holding) {
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    if (holding) {
      if (entryPrice !== null) {
        // Hard stop: close fell 500 bps below the entry fill price.
        if (close * BPS_DENOM <= entryPrice * (BPS_DENOM - BigInt(HARD_STOP_BPS))) {
          return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      if (peakClose !== null) {
        // Trailing stop: close fell 100 bps below the peak close.
        if (close * BPS_DENOM <= peakClose * (BPS_DENOM - BigInt(TRAILING_STOP_BPS))) {
          return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      return [];
    }

    // Flat: look for a breakout entry.
    if (closes.length <= LOOKBACK_BARS || closes.length <= MOMENTUM_BARS) return [];
    const prevHigh = rollingHigh(LOOKBACK_BARS);
    if (close <= prevHigh) return [];
    const mom = momentumBps(close, closes[closes.length - 1 - MOMENTUM_BARS]!);
    const cash = state.cash;
    if (cash <= 0n) return [];
    if (mom >= BigInt(MOMENTUM_STRONG_BPS)) {
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: cash, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    // Late-window fallback: still tradeless past bar 1000, take a half-size
    // weak breakout rather than finish the race with zero trades.
    if (mom >= BigInt(MOMENTUM_WEAK_BPS) && seq >= RELAX_BAR && filledBuys === 0) {
      const half = cash / 2n;
      if (half <= 0n) return [];
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: half, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    return [];
  },
});
