/**
 * HTTP calls to Parsell's own API. The browser never talks to a market-data vendor; every
 * request goes to the same origin under `/api` (CLAUDE.md hard constraint).
 */
import type {
	Board,
	HealthStatus,
	InstrumentId,
	InstrumentMatch,
	InstrumentProfile
} from './types';

/** Most instruments the profiles endpoint accepts in one request (contract: 1 to 200). */
export const MAX_INSTRUMENTS_PER_PROFILE_REQUEST = 200;

/** Thrown when the API answers with a non-success status. */
export class ParsellApiError extends Error {
	constructor(
		readonly requestPath: string,
		readonly status: number
	) {
		super(`Parsell API request ${requestPath} failed with status ${status}`);
		this.name = 'ParsellApiError';
	}
}

async function fetchJsonFromParsellApi<ResponseBody>(
	requestPath: string,
	signal?: AbortSignal
): Promise<ResponseBody> {
	const response = await fetch(requestPath, { signal, headers: { accept: 'application/json' } });
	if (!response.ok) throw new ParsellApiError(requestPath, response.status);
	return (await response.json()) as ResponseBody;
}

/** Read the server's health, including whether prices are sample data (`data_mode`). */
export function fetchHealthStatus(signal?: AbortSignal): Promise<HealthStatus> {
	return fetchJsonFromParsellApi<HealthStatus>('/api/health', signal);
}

/** Read the guests' example board (ADR 0007): its title, view and instrument profiles. */
export function fetchExampleBoard(signal?: AbortSignal): Promise<Board> {
	return fetchJsonFromParsellApi<Board>('/api/boards/example', signal);
}

/** Search instruments across exchanges by ticker or name, best matches first. */
export function searchInstruments(
	query: string,
	signal?: AbortSignal,
	limit = 10
): Promise<InstrumentMatch[]> {
	const parameters = new URLSearchParams({ query, limit: String(limit) });
	return fetchJsonFromParsellApi<InstrumentMatch[]>(
		`/api/instruments/search?${parameters}`,
		signal
	);
}

/**
 * Profiles for the given instruments, in request order. Unknown identifiers are left out of
 * the answer (not an error), so callers compare the answer with what they asked for.
 */
export async function fetchInstrumentProfiles(
	instrumentIds: readonly InstrumentId[],
	signal?: AbortSignal
): Promise<InstrumentProfile[]> {
	if (instrumentIds.length === 0) return [];
	const profiles: InstrumentProfile[] = [];
	for (let start = 0; start < instrumentIds.length; start += MAX_INSTRUMENTS_PER_PROFILE_REQUEST) {
		const parameters = new URLSearchParams();
		for (const instrumentId of instrumentIds.slice(
			start,
			start + MAX_INSTRUMENTS_PER_PROFILE_REQUEST
		)) {
			parameters.append('ids', instrumentId);
		}
		profiles.push(
			...(await fetchJsonFromParsellApi<InstrumentProfile[]>(
				`/api/instruments/profiles?${parameters}`,
				signal
			))
		);
	}
	return profiles;
}
