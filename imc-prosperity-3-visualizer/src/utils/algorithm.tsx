import { Text } from '@mantine/core';
import { ReactNode } from 'react';
import {
  ActivityLogRow,
  Algorithm,
  AlgorithmDataRow,
  AlgorithmSummary,
  CompressedAlgorithmDataRow,
  CompressedListing,
  CompressedObservations,
  CompressedOrder,
  CompressedOrderDepth,
  CompressedTrade,
  CompressedTradingState,
  ConversionObservation,
  Listing,
  Observation,
  Order,
  OrderDepth,
  Product,
  ProsperitySymbol,
  Trade,
  TradingState,
} from '../models.ts';
import { authenticatedAxios } from './axios.ts';

export class AlgorithmParseError extends Error {
  public constructor(public readonly node: ReactNode) {
    super('Failed to parse algorithm logs');
  }
}

function getColumnValues(columns: string[], indices: number[]): number[] {
  const values: number[] = [];

  for (const index of indices) {
    const value = columns[index];
    if (value !== '') {
      values.push(parseFloat(value));
    }
  }

  return values;
}

function getActivityLogs(logLines: string[]): ActivityLogRow[] {
  const headerIndex = logLines.indexOf('Activities log:');
  if (headerIndex === -1) {
    return [];
  }

  const rows: ActivityLogRow[] = [];

  for (let i = headerIndex + 2; i < logLines.length; i++) {
    const line = logLines[i];
    if (line === '') {
      break;
    }

    const columns = line.split(';');

    rows.push({
      day: Number(columns[0]),
      timestamp: Number(columns[1]),
      product: columns[2],
      bidPrices: getColumnValues(columns, [3, 5, 7]),
      bidVolumes: getColumnValues(columns, [4, 6, 8]),
      askPrices: getColumnValues(columns, [9, 11, 13]),
      askVolumes: getColumnValues(columns, [10, 12, 14]),
      midPrice: Number(columns[15]),
      profitLoss: Number(columns[16]),
    });
  }

  return rows;
}

function decompressListings(compressed: CompressedListing[]): Record<ProsperitySymbol, Listing> {
  const listings: Record<ProsperitySymbol, Listing> = {};

  for (const [symbol, product, denomination] of compressed) {
    listings[symbol] = {
      symbol,
      product,
      denomination,
    };
  }

  return listings;
}

function decompressOrderDepths(
  compressed: Record<ProsperitySymbol, CompressedOrderDepth>,
): Record<ProsperitySymbol, OrderDepth> {
  const orderDepths: Record<ProsperitySymbol, OrderDepth> = {};

  for (const [symbol, [buyOrders, sellOrders]] of Object.entries(compressed)) {
    orderDepths[symbol] = {
      buyOrders,
      sellOrders,
    };
  }

  return orderDepths;
}

function decompressTrades(compressed: CompressedTrade[]): Record<ProsperitySymbol, Trade[]> {
  const trades: Record<ProsperitySymbol, Trade[]> = {};

  for (const [symbol, price, quantity, buyer, seller, timestamp] of compressed) {
    if (trades[symbol] === undefined) {
      trades[symbol] = [];
    }

    trades[symbol].push({
      symbol,
      price,
      quantity,
      buyer,
      seller,
      timestamp,
    });
  }

  return trades;
}

function decompressObservations(compressed: CompressedObservations): Observation {
  const conversionObservations: Record<Product, ConversionObservation> = {};

  for (const [
    product,
    [bidPrice, askPrice, transportFees, exportTariff, importTariff, sugarPrice, sunlightIndex],
  ] of Object.entries(compressed[1])) {
    conversionObservations[product] = {
      bidPrice,
      askPrice,
      transportFees,
      exportTariff,
      importTariff,
      sugarPrice,
      sunlightIndex,
    };
  }

  return {
    plainValueObservations: compressed[0],
    conversionObservations,
  };
}

function decompressState(compressed: CompressedTradingState): TradingState {
  return {
    timestamp: compressed[0],
    traderData: compressed[1],
    listings: decompressListings(compressed[2]),
    orderDepths: decompressOrderDepths(compressed[3]),
    ownTrades: decompressTrades(compressed[4]),
    marketTrades: decompressTrades(compressed[5]),
    position: compressed[6],
    observations: decompressObservations(compressed[7]),
  };
}

function decompressOrders(compressed: CompressedOrder[]): Record<ProsperitySymbol, Order[]> {
  const orders: Record<ProsperitySymbol, Order[]> = {};

  for (const [symbol, price, quantity] of compressed) {
    if (orders[symbol] === undefined) {
      orders[symbol] = [];
    }

    orders[symbol].push({
      symbol,
      price,
      quantity,
    });
  }

  return orders;
}

function decompressDataRow(compressed: CompressedAlgorithmDataRow, sandboxLogs: string): AlgorithmDataRow {
  return {
    state: decompressState(compressed[0]),
    orders: decompressOrders(compressed[1]),
    conversions: compressed[2],
    traderData: compressed[3],
    algorithmLogs: compressed[4],
    sandboxLogs,
  };
}

function getAlgorithmData(logLines: string[]): AlgorithmDataRow[] {
  const headerIndex = logLines.indexOf('Sandbox logs:');
  if (headerIndex === -1) {
    return [];
  }

  const rows: AlgorithmDataRow[] = [];
  let nextSandboxLogs = '';

  const sandboxLogPrefix = '  "sandboxLog": ';
  const lambdaLogPrefix = '  "lambdaLog": ';

  for (let i = headerIndex + 1; i < logLines.length; i++) {
    const line = logLines[i];
    if (line.endsWith(':')) {
      break;
    }

    if (line.startsWith(sandboxLogPrefix)) {
      nextSandboxLogs = JSON.parse(line.substring(sandboxLogPrefix.length, line.length - 1)).trim();

      if (nextSandboxLogs.startsWith('Conversion request')) {
        const lastRow = rows[rows.length - 1];
        lastRow.sandboxLogs += (lastRow.sandboxLogs.length > 0 ? '\n' : '') + nextSandboxLogs;

        nextSandboxLogs = '';
      }

      continue;
    }

    if (!line.startsWith(lambdaLogPrefix) || line === '  "lambdaLog": "",') {
      continue;
    }

    const start = line.indexOf('[[');
    const end = line.lastIndexOf(']') + 1;

    try {
      const compressedDataRow = JSON.parse(JSON.parse('"' + line.substring(start, end) + '"'));
      rows.push(decompressDataRow(compressedDataRow, nextSandboxLogs));
    } catch (err) {
      console.log(line);
      console.error(err);

      throw new AlgorithmParseError(
        (
          <>
            <Text>Logs are in invalid format. Could not parse the following line:</Text>
            <Text>{line}</Text>
          </>
        ),
      );
    }
  }

  return rows;
}

interface P4TimelineEntry {
  algorithm_logs: string;
  conversions: number;
  day: number;
  market_trades: { buyer: string; price: number; quantity: number; seller: string; symbol: string; timestamp: number }[];
  orders: { price: number; quantity: number; symbol: string }[];
  own_trades: { buyer: string; price: number; quantity: number; seller: string; symbol: string; timestamp: number }[];
  pnl_by_product: Record<string, number>;
  pnl_total: number;
  position: Record<string, number>;
  products: Record<
    string,
    {
      asks: { price: number; volume: number }[];
      bids: { price: number; volume: number }[];
      mid_price: number;
    }
  >;
  sandbox_logs: string;
  timestamp: number;
  trader_data: string;
}

interface P4BundleJson {
  pnl_series: unknown[];
  products: string[];
  run: Record<string, unknown>;
  timeline: P4TimelineEntry[];
}

interface P4SubmissionLog {
  submissionId: string;
  activitiesLog: string;
  logs: { timestamp: number; sandboxLog: string; lambdaLog: string }[];
  tradeHistory: {
    timestamp: number;
    buyer: string;
    seller: string;
    symbol: string;
    currency: string;
    price: number;
    quantity: number;
  }[];
}

function parseP4BundleJson(bundle: P4BundleJson, summary?: AlgorithmSummary): Algorithm {
  const activityLogs: ActivityLogRow[] = [];
  const data: AlgorithmDataRow[] = [];

  for (const entry of bundle.timeline) {
    // Build activity log rows (one per product per timestamp)
    for (const [product, productData] of Object.entries(entry.products)) {
      activityLogs.push({
        day: entry.day,
        timestamp: entry.timestamp,
        product,
        bidPrices: productData.bids.map(b => b.price),
        bidVolumes: productData.bids.map(b => b.volume),
        askPrices: productData.asks.map(a => a.price),
        askVolumes: productData.asks.map(a => a.volume),
        midPrice: productData.mid_price,
        profitLoss: entry.pnl_by_product[product] || 0,
      });
    }

    // Build listings from products
    const listings: Record<ProsperitySymbol, Listing> = {};
    for (const product of Object.keys(entry.products)) {
      listings[product] = { symbol: product, product, denomination: 'XIRECS' };
    }

    // Build order depths from products
    const orderDepths: Record<ProsperitySymbol, OrderDepth> = {};
    for (const [product, productData] of Object.entries(entry.products)) {
      const buyOrders: Record<number, number> = {};
      const sellOrders: Record<number, number> = {};
      for (const bid of productData.bids) {
        buyOrders[bid.price] = bid.volume;
      }
      for (const ask of productData.asks) {
        sellOrders[ask.price] = -ask.volume;
      }
      orderDepths[product] = { buyOrders, sellOrders };
    }

    // Build trades records keyed by symbol
    const ownTrades: Record<ProsperitySymbol, Trade[]> = {};
    for (const t of entry.own_trades) {
      if (!ownTrades[t.symbol]) ownTrades[t.symbol] = [];
      ownTrades[t.symbol].push({
        symbol: t.symbol,
        price: t.price,
        quantity: t.quantity,
        buyer: t.buyer,
        seller: t.seller,
        timestamp: t.timestamp,
      });
    }

    const marketTrades: Record<ProsperitySymbol, Trade[]> = {};
    for (const t of entry.market_trades) {
      if (!marketTrades[t.symbol]) marketTrades[t.symbol] = [];
      marketTrades[t.symbol].push({
        symbol: t.symbol,
        price: t.price,
        quantity: t.quantity,
        buyer: t.buyer,
        seller: t.seller,
        timestamp: t.timestamp,
      });
    }

    // Build orders keyed by symbol
    const orders: Record<ProsperitySymbol, Order[]> = {};
    for (const o of entry.orders) {
      if (!orders[o.symbol]) orders[o.symbol] = [];
      orders[o.symbol].push({ symbol: o.symbol, price: o.price, quantity: o.quantity });
    }

    data.push({
      state: {
        timestamp: entry.timestamp,
        traderData: entry.trader_data,
        listings,
        orderDepths,
        ownTrades,
        marketTrades,
        position: entry.position,
        observations: { plainValueObservations: {}, conversionObservations: {} },
      },
      orders,
      conversions: entry.conversions,
      traderData: entry.trader_data,
      algorithmLogs: entry.algorithm_logs,
      sandboxLogs: entry.sandbox_logs,
    });
  }

  return { summary, activityLogs, data };
}

function parseP4SubmissionLog(submission: P4SubmissionLog, summary?: AlgorithmSummary): Algorithm {
  // Parse activity logs from CSV string
  const csvLines = submission.activitiesLog.trim().split(/\r?\n/);
  const activityLogs: ActivityLogRow[] = [];

  // Skip header line
  for (let i = 1; i < csvLines.length; i++) {
    const line = csvLines[i];
    if (line === '') continue;
    const columns = line.split(';');
    activityLogs.push({
      day: Number(columns[0]),
      timestamp: Number(columns[1]),
      product: columns[2],
      bidPrices: getColumnValues(columns, [3, 5, 7]),
      bidVolumes: getColumnValues(columns, [4, 6, 8]),
      askPrices: getColumnValues(columns, [9, 11, 13]),
      askVolumes: getColumnValues(columns, [10, 12, 14]),
      midPrice: Number(columns[15]),
      profitLoss: Number(columns[16]),
    });
  }

  // Build algorithm data rows from logs + tradeHistory
  // Group trades by timestamp
  const tradesByTimestamp = new Map<number, typeof submission.tradeHistory>();
  for (const trade of submission.tradeHistory) {
    if (!tradesByTimestamp.has(trade.timestamp)) {
      tradesByTimestamp.set(trade.timestamp, []);
    }
    tradesByTimestamp.get(trade.timestamp)!.push(trade);
  }

  // Discover products from activity logs
  const products = new Set<string>();
  for (const row of activityLogs) {
    products.add(row.product);
  }

  // Group activity logs by timestamp for order depth reconstruction
  const activityByTimestamp = new Map<number, ActivityLogRow[]>();
  for (const row of activityLogs) {
    if (!activityByTimestamp.has(row.timestamp)) {
      activityByTimestamp.set(row.timestamp, []);
    }
    activityByTimestamp.get(row.timestamp)!.push(row);
  }

  const data: AlgorithmDataRow[] = [];
  const position: Record<string, number> = {};

  for (const logEntry of submission.logs) {
    const ts = logEntry.timestamp;
    const trades = tradesByTimestamp.get(ts) || [];

    // Build own/market trades
    const ownTrades: Record<ProsperitySymbol, Trade[]> = {};
    const marketTrades: Record<ProsperitySymbol, Trade[]> = {};

    for (const t of trades) {
      const trade: Trade = {
        symbol: t.symbol,
        price: t.price,
        quantity: t.quantity,
        buyer: t.buyer,
        seller: t.seller,
        timestamp: t.timestamp,
      };
      const isOwn = t.buyer === 'SUBMISSION' || t.seller === 'SUBMISSION';
      const target = isOwn ? ownTrades : marketTrades;
      if (!target[t.symbol]) target[t.symbol] = [];
      target[t.symbol].push(trade);

      // Track position changes
      if (isOwn) {
        if (!position[t.symbol]) position[t.symbol] = 0;
        position[t.symbol] += t.buyer === 'SUBMISSION' ? t.quantity : -t.quantity;
      }
    }

    // Build order depths from activity logs at this timestamp
    const orderDepths: Record<ProsperitySymbol, OrderDepth> = {};
    const listings: Record<ProsperitySymbol, Listing> = {};
    const activityRows = activityByTimestamp.get(ts) || [];

    for (const row of activityRows) {
      listings[row.product] = { symbol: row.product, product: row.product, denomination: 'XIRECS' };
      const buyOrders: Record<number, number> = {};
      const sellOrders: Record<number, number> = {};
      for (let j = 0; j < row.bidPrices.length; j++) {
        buyOrders[row.bidPrices[j]] = row.bidVolumes[j];
      }
      for (let j = 0; j < row.askPrices.length; j++) {
        sellOrders[row.askPrices[j]] = -row.askVolumes[j];
      }
      orderDepths[row.product] = { buyOrders, sellOrders };
    }

    // If no activity rows at this timestamp, still populate listings
    if (activityRows.length === 0) {
      for (const product of products) {
        listings[product] = { symbol: product, product, denomination: 'XIRECS' };
      }
    }

    data.push({
      state: {
        timestamp: ts,
        traderData: '',
        listings,
        orderDepths,
        ownTrades,
        marketTrades,
        position: { ...position },
        observations: { plainValueObservations: {}, conversionObservations: {} },
      },
      orders: {},
      conversions: 0,
      traderData: '',
      algorithmLogs: logEntry.lambdaLog,
      sandboxLogs: logEntry.sandboxLog,
    });
  }

  return { summary, activityLogs, data };
}

export function parseAlgorithmLogs(logs: string | object, summary?: AlgorithmSummary): Algorithm {
  // Handle pre-parsed JSON objects (e.g. from axios auto-parsing)
  if (typeof logs === 'object' && logs !== null) {
    const json = logs as Record<string, unknown>;

    if (json.timeline && Array.isArray(json.timeline)) {
      return parseP4BundleJson(json as unknown as P4BundleJson, summary);
    }

    if (json.activitiesLog && json.logs) {
      return parseP4SubmissionLog(json as unknown as P4SubmissionLog, summary);
    }

    throw new AlgorithmParseError(<Text>Unrecognized JSON format.</Text>);
  }

  // Try parsing as JSON string (Prosperity 4 formats)
  const trimmed = (logs as string).trim();
  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed);

      // Prosperity 4 bundle.json format
      if (json.timeline && Array.isArray(json.timeline)) {
        return parseP4BundleJson(json as P4BundleJson, summary);
      }

      // Prosperity 4 submission.log format
      if (json.activitiesLog && json.logs) {
        return parseP4SubmissionLog(json as P4SubmissionLog, summary);
      }
    } catch {
      // Not valid JSON, fall through to P3 text parsing
    }
  }

  // Prosperity 3 text format
  const logLines = trimmed.split(/\r?\n/);

  const activityLogs = getActivityLogs(logLines);
  const data = getAlgorithmData(logLines);

  if (activityLogs.length === 0 && data.length === 0) {
    throw new AlgorithmParseError(
      (
        <Text>
          Logs are empty, either something went wrong with your submission or your backtester logs in a different format
          than Prosperity&apos;s submission environment.
        </Text>
      ),
    );
  }

  if (activityLogs.length === 0 || data.length === 0) {
    throw new AlgorithmParseError(
      /* prettier-ignore */
      <Text>Logs are in invalid format.</Text>,
    );
  }

  return {
    summary,
    activityLogs,
    data,
  };
}

export async function getAlgorithmLogsUrl(algorithmId: string): Promise<string> {
  const urlResponse = await authenticatedAxios.get(
    `https://bz97lt8b1e.execute-api.eu-west-1.amazonaws.com/prod/submission/logs/${algorithmId}`,
  );

  return urlResponse.data;
}

function downloadFile(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = new URL(url).pathname.split('/').pop()!;
  link.target = '_blank';
  link.rel = 'noreferrer';

  document.body.appendChild(link);
  link.click();
  link.remove();
}

export async function downloadAlgorithmLogs(algorithmId: string): Promise<void> {
  const logsUrl = await getAlgorithmLogsUrl(algorithmId);
  downloadFile(logsUrl);
}

export async function downloadAlgorithmResults(algorithmId: string): Promise<void> {
  const detailsResponse = await authenticatedAxios.get(
    `https://bz97lt8b1e.execute-api.eu-west-1.amazonaws.com/prod/results/tutorial/${algorithmId}`,
  );

  downloadFile(detailsResponse.data.algo.summary.activitiesLog);
}
