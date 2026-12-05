/**
 * Named aliases for the types generated from the backend's OpenAPI schema (`schema.d.ts`).
 * Never edit the generated file; regenerate it with `npm run generate:api`.
 */
import type { components } from './schema';

type Schemas = components['schemas'];

export type Board = Schemas['Board'];
export type BoardView = Schemas['BoardView'];
export type ChangeWindow = Schemas['ChangeWindow'];
export type DataMode = Schemas['DataMode'];
export type Freshness = Schemas['Freshness'];
export type HealthStatus = Schemas['HealthStatus'];
export type InstrumentMatch = Schemas['InstrumentMatch'];
export type InstrumentProfile = Schemas['InstrumentProfile'];
export type InstrumentType = Schemas['InstrumentType'];
export type Quote = Schemas['Quote'];
export type TradingSession = Schemas['TradingSession'];
export type LiveServerMessage = Schemas['LiveServerMessage'];
export type WatchInstrumentsMessage = Schemas['WatchInstrumentsMessage'];

/** A `MIC:TICKER` identifier such as `XNAS:AAPL` or `XTAE:TEVA`. */
export type InstrumentId = string;
