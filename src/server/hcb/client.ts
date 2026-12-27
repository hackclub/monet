// What Monet needs from HCB. Only a pretend version exists until cutover is approved.
import type { TransferStatus } from "~/lib/billing/bills";

export type Organization = {
  id: string;
  name: string;
  /** HCB can lock an organization, and new ones start as a demo. Neither can send money. */
  canSend: boolean;
};
export type Transfer = {
  id: string;
  /** HCB looks up a transfer by its line in the sender's ledger, not by its own ID. */
  transactionId: string;
  cents: number;
  toId: string;
  /** What Monet wrote on it, which includes a code. */
  name: string;
  /** HCB staff review every transfer. Until they are done it is pending. */
  status: TransferStatus;
};
export type HcbDonation = {
  id: string;
  /** The same on every charge of one monthly donation. Empty for a single donation. */
  donorId: string | null;
  /** The donor's name and message. */
  text: string;
  cents: number;
  on: string;
  refunded: boolean;
};
export type Tokens = { access: string; refresh: string; expiresAt: Date };

/** HCB said no, so nothing happened. Any other error means nobody knows. */
export class HcbRefusedError extends Error {
  override name = "HcbRefusedError";
}
/** HCB no longer accepts this person's login. */
export class HcbSignedOutError extends HcbRefusedError {
  override name = "HcbSignedOutError";
}

export interface Hcb {
  /** The organization that collects the money. */
  clearinghouseId: string;
  /** The address of its donation page. */
  donationPage: string;
  authorizeUrl(input: { state: string; challenge: string }): string;
  exchangeCode(input: { code: string; verifier: string }): Promise<Tokens>;
  refresh(refreshToken: string): Promise<Tokens>;
  revoke(accessToken: string): Promise<void>;
  me(accessToken: string): Promise<{ id: string; name: string }>;
  /** Only organizations this person is on the team of. */
  organizations(accessToken: string): Promise<Organization[]>;
  /** HCB has no protection against sending one twice. Look for it before trying again. */
  createTransfer(
    accessToken: string,
    input: { fromId: string; toId: string; cents: number; name: string },
  ): Promise<Transfer>;
  /** Every transfer sent from an organization with this text in its name. */
  findTransfers(accessToken: string, fromId: string, text: string): Promise<Transfer[]>;
  readTransfer(accessToken: string, fromId: string, transactionId: string): Promise<Transfer>;
  /** Donations to an organization since a day. Only its team can read them. */
  donations(accessToken: string, organizationId: string, since: string): Promise<HcbDonation[]>;
}
