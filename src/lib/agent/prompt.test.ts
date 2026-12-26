// @vitest-environment node
//
// No existing test convention for prompt.ts prior to this pass — per the
// handoff, a simple string-contains assertion is enough for prose, no test
// infra needed. Covers the ADR-033 additions: the "transfer ≠ self-transfer"
// rule and the counterparty-field extraction instruction.

import { describe, it, expect } from "vitest";
import { buildSystemPrompt } from "./prompt";

describe("buildSystemPrompt — counterparty rules (ADR-033)", () => {
  const prompt = buildSystemPrompt({ now: new Date("2026-07-06") });

  it("states that a transfer to a named account is a payment, not a self-transfer", () => {
    expect(prompt).toContain("not a self-transfer");
  });

  it("instructs extracting counterparty fields for propose_add_transaction", () => {
    expect(prompt).toContain("counterpartyAccount");
    expect(prompt).toContain("counterpartyMerchant");
    expect(prompt).toContain("counterpartySender");
  });

  it("tells the model it does not need to call get_counterparty_rules itself", () => {
    expect(prompt).toContain("consulted automatically");
  });
});

describe("buildSystemPrompt — no phantom proposal claims", () => {
  const prompt = buildSystemPrompt({ now: new Date("2026-07-06") });

  it("forbids claiming a drafted/proposed action without actually calling a propose_* tool", () => {
    expect(prompt).toContain("unless you actually call a propose_* tool in this same turn");
  });
});

describe("buildSystemPrompt — card-screenshot batch ingestion (ADR-034)", () => {
  const prompt = buildSystemPrompt({ now: new Date("2026-07-06") });

  it("instructs extracting every row with vendor/amount/date on a card-statement screenshot", () => {
    expect(prompt).toContain("propose_add_transactions_batch");
    expect(prompt).toContain("vendor, amount, date");
  });

  it("instructs marking scratched/crossed-out rows best-effort", () => {
    expect(prompt).toContain("scratched: true");
  });

  it("states card purchases are always expenses (positive magnitude for this tool)", () => {
    expect(prompt).toContain("Card purchases are always expenses");
  });

  it("instructs exactly one batch call, no per-row questions", () => {
    expect(prompt).toContain("exactly ONE propose_add_transactions_batch call");
    expect(prompt).toContain("Do not ask per-row clarifying questions");
  });

  it("drafts the batch in the same turn as the image, without asking first or repeating the rows", () => {
    expect(prompt).toContain("in the SAME turn the image arrives");
    expect(prompt).toContain('never first list the rows as a table and ask "Shall I draft these?"');
    expect(prompt).toContain("do not repeat the rows as a table");
  });
});

describe("buildSystemPrompt — purchases paid from a vault (ADR-085)", () => {
  const prompt = buildSystemPrompt({ now: new Date("2026-12-19") });

  it("pays from the vault instead of logging the purchase again", () => {
    expect(prompt).toContain("use propose_pay_from_vault with every such purchase on ONE card");
    expect(prompt).toContain("counts it twice");
  });
});

describe("buildSystemPrompt — single-payment receipt screenshots", () => {
  const prompt = buildSystemPrompt({ now: new Date("2026-12-20") });

  it("treats a one-payment receipt like a bank notification", () => {
    expect(prompt).toContain("is a bank notification in image form and follows the rule above exactly");
    expect(prompt).toContain("Take the date printed on it");
  });

  it("routes by counterparty, keeps the default wallet, and never assumes a loan", () => {
    expect(prompt).toContain("many are named after people");
    expect(prompt).toContain("the number as counterpartyAccount and the name as counterpartyMerchant");
    expect(prompt).toContain("omit it and the default spending wallet applies");
    expect(prompt).toContain("A transfer to a person is a payment (a service, a purchase), never a loan");
  });
});

describe("buildSystemPrompt — category named for a card already up (ADR-090)", () => {
  const prompt = buildSystemPrompt({ now: new Date("2026-12-21") });

  it("changes the card in place instead of drafting a second one", () => {
    expect(prompt).toContain("call set_card_category: the same card changes in place");
    expect(prompt).toContain("Never draft a second propose_add_transaction for that purchase");
  });

  it("sends a lone hashtag to the card as a tag, and never claims a change without the call", () => {
    expect(prompt).toContain("a hashtag is a tag, not a category");
    expect(prompt).toContain("unless set_card_category succeeded in this same turn");
  });
});
