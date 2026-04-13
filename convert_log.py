"""
Convert Prosperity 3-style backtest logs (multi-line text) into
the Prosperity 4 submission JSON format expected by the ft-frank visualizer.

Input format (from prosperity4btx):
    Line 1: "Sandbox logs:"
    Then repeating JSON blocks like:
    {
      "sandboxLog": "...",
      "lambdaLog": "...",
      "timestamp": 0
    }

Output format (P4SubmissionLog):
    Single-line JSON:
    {
      "submissionId": "<uuid>",
      "activitiesLog": "<semicolon-delimited CSV string>",
      "logs": [{"sandboxLog":"","lambdaLog":"","timestamp":0}, ...],
      "tradeHistory": [{"timestamp":0,"buyer":"","seller":"","symbol":"...","currency":"XIRECS","price":0.0,"quantity":0}, ...]
    }
"""

import json
import sys
import uuid
import re


def parse_p3_log(raw: str):
    """Parse the Prosperity 3 text log into structured blocks."""
    # The file starts with "Sandbox logs:\n" then repeating JSON blocks
    # Each block is a pretty-printed JSON object separated by blank lines
    raw = raw.strip()
    if raw.startswith("Sandbox logs:"):
        raw = raw[len("Sandbox logs:"):].strip()

    # Extract all JSON objects
    blocks = []
    depth = 0
    start = None
    for i, ch in enumerate(raw):
        if ch == '{':
            if depth == 0:
                start = i
            depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0 and start is not None:
                fragment = raw[start:i+1]
                # Remove trailing commas before } or ] (non-standard JSON from backtester)
                fragment = re.sub(r',\s*([}\]])', r'\1', fragment)
                try:
                    blocks.append(json.loads(fragment))
                except json.JSONDecodeError:
                    pass  # skip unparseable blocks
                start = None

    return blocks


def decompress_lambda_log(lambda_log_str: str):
    """
    The lambdaLog field contains a JSON array with the compressed trading state.
    Format: [state_array, orders_array, conversions, traderData, logOutput]
    state_array: [timestamp, traderData, listings, orderDepths, ownTrades, marketTrades, position, observations]
    """
    if not lambda_log_str:
        return None
    try:
        data = json.loads(lambda_log_str)
        return data
    except (json.JSONDecodeError, TypeError):
        return None


def build_activities_log(blocks):
    """
    Build the semicolon-delimited activities CSV from the parsed blocks.
    Header: day;timestamp;product;bid_price_1;bid_volume_1;bid_price_2;bid_volume_2;bid_price_3;bid_volume_3;
            ask_price_1;ask_volume_1;ask_price_2;ask_volume_2;ask_price_3;ask_volume_3;mid_price;profit_and_loss
    """
    header = "day;timestamp;product;bid_price_1;bid_volume_1;bid_price_2;bid_volume_2;bid_price_3;bid_volume_3;ask_price_1;ask_volume_1;ask_price_2;ask_volume_2;ask_price_3;ask_volume_3;mid_price;profit_and_loss"
    rows = [header]

    # Track PnL per product (cumulative cash + mark-to-market)
    # We need to track position and cash to compute PnL
    position = {}
    cash = {}

    # Determine day boundaries: timestamps reset means new day
    day = -1
    prev_ts = -1

    for block in blocks:
        lambda_log = block.get("lambdaLog", "")
        ts = block.get("timestamp", 0)

        if ts < prev_ts:
            day += 1
        prev_ts = ts

        parsed = decompress_lambda_log(lambda_log)
        if parsed is None:
            continue

        # parsed is: [state_array, orders_array, conversions, traderData, logOutput]
        state = parsed[0]  # [timestamp, traderData, listings, orderDepths, ownTrades, marketTrades, position, observations]

        if len(state) < 4:
            continue

        order_depths = state[3]  # {product: [{bidPrices}, {askPrices}]}

        for product, depth in order_depths.items():
            if not isinstance(depth, list) or len(depth) < 2:
                continue

            buy_orders = depth[0]  # {price_str: volume}
            sell_orders = depth[1]  # {price_str: volume}

            # Sort bids descending, asks ascending
            bids = sorted([(int(p), v) for p, v in buy_orders.items()], key=lambda x: -x[0])
            asks = sorted([(int(p), abs(v)) for p, v in sell_orders.items()], key=lambda x: x[0])

            # Extract up to 3 levels
            bid_vals = []
            for i in range(3):
                if i < len(bids):
                    bid_vals.extend([str(bids[i][0]), str(bids[i][1])])
                else:
                    bid_vals.extend(["", ""])

            ask_vals = []
            for i in range(3):
                if i < len(asks):
                    ask_vals.extend([str(asks[i][0]), str(asks[i][1])])
                else:
                    ask_vals.extend(["", ""])

            # Mid price
            if bids and asks:
                mid = (bids[0][0] + asks[0][0]) / 2.0
            elif bids:
                mid = float(bids[0][0])
            elif asks:
                mid = float(asks[0][0])
            else:
                mid = 0.0

            # PnL: initialize tracking
            if product not in position:
                position[product] = 0
                cash[product] = 0.0

            # Mark-to-market PnL
            pnl = cash[product] + position[product] * mid

            row = f"{day};{ts};{product};{';'.join(bid_vals)};{';'.join(ask_vals)};{mid};{pnl}"
            rows.append(row)

        # After processing order depths, update position from own trades in this block
        # own trades are in state[4] - dict of {product: [[symbol, price, qty, buyer, seller, ts], ...]}
        if len(state) > 4:
            own_trades = state[4]
            if isinstance(own_trades, dict):
                for product, trades in own_trades.items():
                    if product not in position:
                        position[product] = 0
                        cash[product] = 0.0
                    for trade in trades:
                        # trade format varies, handle both list and dict
                        if isinstance(trade, list):
                            price = trade[1]
                            qty = trade[2]
                            buyer = trade[3] if len(trade) > 3 else ""
                            seller = trade[4] if len(trade) > 4 else ""
                        elif isinstance(trade, dict):
                            price = trade.get("price", 0)
                            qty = trade.get("quantity", 0)
                            buyer = trade.get("buyer", "")
                            seller = trade.get("seller", "")
                        else:
                            continue

                        if buyer == "SUBMISSION":
                            position[product] += qty
                            cash[product] -= price * qty
                        elif seller == "SUBMISSION":
                            position[product] -= qty
                            cash[product] += price * qty

    return "\n".join(rows)


def build_trade_history(blocks):
    """
    Build the tradeHistory array from parsed blocks.
    Each entry: {timestamp, buyer, seller, symbol, currency, price, quantity}
    """
    trades = []
    prev_ts = -1
    day_offset = 0

    for block in blocks:
        lambda_log = block.get("lambdaLog", "")
        ts = block.get("timestamp", 0)

        if ts < prev_ts:
            day_offset += 1
        prev_ts = ts

        parsed = decompress_lambda_log(lambda_log)
        if parsed is None:
            continue

        state = parsed[0]

        # Own trades: state[4]
        if len(state) > 4 and isinstance(state[4], dict):
            for product, product_trades in state[4].items():
                for trade in product_trades:
                    if isinstance(trade, list):
                        trades.append({
                            "timestamp": ts,
                            "buyer": trade[3] if len(trade) > 3 else "",
                            "seller": trade[4] if len(trade) > 4 else "",
                            "symbol": product,
                            "currency": "XIRECS",
                            "price": float(trade[1]),
                            "quantity": int(trade[2]),
                        })
                    elif isinstance(trade, dict):
                        trades.append({
                            "timestamp": ts,
                            "buyer": trade.get("buyer", ""),
                            "seller": trade.get("seller", ""),
                            "symbol": product,
                            "currency": "XIRECS",
                            "price": float(trade.get("price", 0)),
                            "quantity": int(trade.get("quantity", 0)),
                        })

        # Market trades: state[5]
        if len(state) > 5 and isinstance(state[5], dict):
            for product, product_trades in state[5].items():
                for trade in product_trades:
                    if isinstance(trade, list):
                        trades.append({
                            "timestamp": ts,
                            "buyer": trade[3] if len(trade) > 3 else "",
                            "seller": trade[4] if len(trade) > 4 else "",
                            "symbol": product,
                            "currency": "XIRECS",
                            "price": float(trade[1]),
                            "quantity": int(trade[2]),
                        })
                    elif isinstance(trade, dict):
                        trades.append({
                            "timestamp": ts,
                            "buyer": trade.get("buyer", ""),
                            "seller": trade.get("seller", ""),
                            "symbol": product,
                            "currency": "XIRECS",
                            "price": float(trade.get("price", 0)),
                            "quantity": int(trade.get("quantity", 0)),
                        })

    return trades


def build_logs_array(blocks):
    """Build the logs array with {sandboxLog, lambdaLog, timestamp}."""
    logs = []
    for block in blocks:
        logs.append({
            "sandboxLog": block.get("sandboxLog", ""),
            "lambdaLog": block.get("lambdaLog", ""),
            "timestamp": block.get("timestamp", 0),
        })
    return logs


def convert(input_path: str, output_path: str):
    with open(input_path, "r", encoding="utf-8") as f:
        raw = f.read()

    blocks = parse_p3_log(raw)
    print(f"Parsed {len(blocks)} log blocks from P3 format.")

    activities_log = build_activities_log(blocks)
    logs_array = build_logs_array(blocks)
    trade_history = build_trade_history(blocks)

    submission = {
        "submissionId": str(uuid.uuid4()),
        "activitiesLog": activities_log,
        "logs": logs_array,
        "tradeHistory": trade_history,
    }

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(submission, f, separators=(",", ":"))

    print(f"Converted to P4 submission format: {output_path}")
    print(f"  Activities rows: {len(activities_log.splitlines()) - 1}")
    print(f"  Log entries: {len(logs_array)}")
    print(f"  Trade history entries: {len(trade_history)}")


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(f"Usage: python {sys.argv[0]} <input.log> <output.log>")
        sys.exit(1)

    convert(sys.argv[1], sys.argv[2])
