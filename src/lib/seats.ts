export type Seat = "standard" | "premium";

/** Monthly price in whole cents, until an owner changes it in settings. */
export const SEAT_CENTS: Record<Seat, number> = { standard: 800, premium: 4000 };

/** The most seats Hack Club's plan allows. Invited and queued people count too. */
export const SEAT_LIMIT = 150;
