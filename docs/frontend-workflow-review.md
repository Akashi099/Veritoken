# Frontend invoice, dividend, and draft review

Covers issues #1243–#1246. Ownership: frontend maintainers; property-token maintainers should review dividend terminology. Domain review is pending.

## Implemented scope

- InvoicePage issues tokens for an already configured invoice. It does not create invoice metadata. Identity, economics, dates, evidence, token supply, and settlement are grouped where those fields exist; no unsupported creation fields were added.
- Submitting valid issuance inputs opens a read-only confirmation. The recipient defaults to the connected wallet. Recipient and amount are the issue arguments; displayed metadata is on-chain context, with raw contract field names rendered using spaces and raw values (due date is Unix seconds, discount and transfer rates are bps). Evidence opens through the public IPFS gateway; availability is not guaranteed. Cancel retains inputs. Confirm uses the reviewed amount and recipient. Transaction errors retain inputs; success clears them.
- Property available means pending_dividend(holder), in stroops, across all types. Distributed means a recorded deposit, claimed means recorded successful claims, and outstanding means accrued but unclaimed amounts. Deposit history does not provide claims, outstanding totals, or a remaining-pool reconciliation. The pool can include dust and is not a holder entitlement. The page does not display cumulative claimed or property-wide outstanding totals. See [Property Dividend Lifecycle](property-dividends.md).
- DraftBanner and DraftRestoredNotice explain stored form values, the entry’s expiresAt, and localStorage loss. drafts.ts defaults to 72 hours from each save; callers may override the lifetime. getDraft removes expired entries when read. Closing a normal tab does not by itself expire a draft. Clearing site data, ending private browsing, or browser removal of storage can lose it sooner. Drafts do not sync and are not submitted transactions.

## Validation record

Source inspection only: compared InvoicePage with frontend/src/lib/contracts/invoiceToken.ts; compared property copy with pending_dividend, deposit_dividend, claim_dividend, and dividend_pool in contracts/property-token/src/lib.rs; compared draft copy with frontend/src/lib/drafts.ts. Updated InvoicePage.test.tsx for confirmation before issuance and added a cancellation/exact-amount case. No commands, builds, test suites, browser sessions, or network transactions were run, per user instruction. Automated test results and domain review remain pending.

## Manual review procedure (not executed)

1. Open Invoice with configured contracts and a wallet. Check the metadata groups. Enter a recipient and whole-stroop amount. Submit and compare all preview values, including default recipient, exact amount, optional fields and evidence. No wallet request should occur before Confirm.
2. Cancel and check inputs remain. Reopen, confirm, and check one issuance request. Check failed/rejected signing retains input and success clears input. Switch wallets while reviewing and check the review closes.
3. Inspect Property pending copy and history: deposits must not be described as claims or a remaining balance. Confirm the wording against the deployed contract version.
4. For a flow using DraftBanner, save and resume a draft; compare the displayed expiry with expiresAt. Check default 72-hour expiry, a caller-supplied lifetime, discard, and site-storage removal.

A documentation-only invoice preview was considered; the existing confirmation dialog supports the small implementation directly. No contract or SDK changes are needed.
