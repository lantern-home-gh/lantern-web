// geocoding.ts: the fetch the places route hands to the Open-Meteo client. A module of its own so the route's
// integration test can replace it with recorded answers and never reach the network.

/**
 * The real fetch, wrapped so a mock can stand in for it.
 *
 * @param input - The URL.
 * @param init - The request options.
 * @returns The response.
 */
export const geocodingFetch: typeof fetch = (input, init) => fetch(input, init);
