export type Seat = "standard" | "premium";

/** Monthly price in whole cents. Build step 5 moves these into settings. */
export const SEAT_CENTS: Record<Seat, number> = { standard: 800, premium: 4000 };
