import { describe, it, expect, vi } from "vitest";
import {
  AgentCommandDispatcher,
  extractAgentEnvelope,
  validateActionPayload,
} from "@qozara/pwa-kit/agent-bridge";
import type { Member } from "@quozen/core";
import {
  buildQuozenAgentActions,
  resolveAgentExpenseDraft,
  resolveAgentSettlementDraft,
  type AgentAddExpensePayload,
  type AgentAddSettlementPayload,
} from "../quozenAgentActions";

const MEMBERS: Member[] = [
  { userId: "u-alice", name: "Alice Smith", email: "alice@example.com", role: "owner", joinedAt: new Date("2026-01-01") },
  { userId: "u-bob", name: "Bob Jones", email: "bob@example.com", role: "member", joinedAt: new Date("2026-01-01") },
  { userId: "u-carol", name: "Carol Perez", email: "carol@example.com", role: "member", joinedAt: new Date("2026-01-01") },
];

describe("Quozen External Agent Bridge", () => {
  it("resolves add_expense with exact-cent equal splits across all members", () => {
    const { draft, ambiguities } = resolveAgentExpenseDraft(
      {
        description: "Team dinner",
        amount: 100,
        category: "food_dining",
        paidBy: "me",
        date: "2026-12-27",
      },
      { members: MEMBERS },
      "u-alice",
    );

    expect(ambiguities).toEqual([]);
    expect(draft.description).toBe("Team dinner");
    expect(draft.amount).toBe(100);
    expect(draft.category).toBe("food_dining");
    expect(draft.paidByUserId).toBe("u-alice");
    expect(draft.splitStrategy).toBe("equally_everyone");
    expect(draft.splits).toHaveLength(3);
    const totalCents = draft.splits.reduce((acc, s) => acc + Math.round(s.amount * 100), 0);
    expect(totalCents).toBe(10000);
    expect(draft.splits[0].amount).toBe(33.34);
    expect(draft.splits[1].amount).toBe(33.33);
    expect(draft.splits[2].amount).toBe(33.33);
  });

  it("matches specific members case-insensitively and flags unknown tokens", () => {
    const { draft, ambiguities } = resolveAgentExpenseDraft(
      {
        description: "Uber to airport",
        amount: 40,
        paidBy: "bob",
        splitWith: ["me", "carol", "unknown-friend"],
      },
      { members: MEMBERS },
      "u-alice",
    );

    expect(draft.category).toBe("transportation");
    expect(draft.paidByUserId).toBe("u-bob");
    expect(draft.splitStrategy).toBe("equally_specific_members");
    expect(draft.splits.find((s) => s.userId === "u-alice")?.amount).toBe(20);
    expect(draft.splits.find((s) => s.userId === "u-carol")?.amount).toBe(20);
    expect(draft.splits.find((s) => s.userId === "u-bob")?.amount).toBe(0);
    expect(ambiguities).toEqual(["unmatched_member:unknown-friend"]);
  });

  it("rejects zero, sub-cent, negative, non-finite, or excessive expense amounts", () => {
    for (const bad of [0, 0.001, 0.004, -10, Number.NaN, Number.POSITIVE_INFINITY, 1_000_000_001]) {
      expect(() =>
        resolveAgentExpenseDraft({ description: "Invalid", amount: bad }, { members: MEMBERS }, "u-alice"),
      ).toThrow(/positive/i);
    }
    expect(() =>
      resolveAgentExpenseDraft(
        { description: "Coerced bool", amount: true as unknown as number },
        { members: MEMBERS },
        "u-alice",
      ),
    ).toThrow(/positive/i);
  });

  it("falls back to everyone and flags unmatched_member:me when splitWith only contains me with unknown activeAccountId", () => {
    const { draft, ambiguities } = resolveAgentExpenseDraft(
      { description: "Coffee", amount: 15, splitWith: ["me"] },
      { members: MEMBERS },
      "u-deleted",
    );

    expect(ambiguities).toContain("unmatched_member:me");
    expect(draft.splitStrategy).toBe("equally_everyone");
    const totalCents = draft.splits.reduce((acc, s) => acc + Math.round(s.amount * 100), 0);
    expect(totalCents).toBe(1500);
  });

  it("handles invalid calendar dates, ambiguous duplicate first names, and self-settlements", () => {
    const dupMembers: Member[] = [
      { userId: "u-1", name: "Alex One", email: "alex1@example.com", role: "owner", joinedAt: new Date("2026-01-01") },
      { userId: "u-2", name: "Alex Two", email: "alex2@example.com", role: "member", joinedAt: new Date("2026-01-01") },
    ];
    const { draft, ambiguities } = resolveAgentExpenseDraft(
      { description: "Lunch", amount: 20, paidBy: "alex", date: "2026-02-30" },
      { members: dupMembers },
      "u-1",
    );
    expect(ambiguities).toContain("unmatched_member:alex");
    expect(draft.paidByUserId).toBe("u-1");
    expect(Number.isNaN(draft.date.getTime())).toBe(false);

    const selfSettle = resolveAgentSettlementDraft(
      { from: "me", to: "me", amount: 10 },
      { members: MEMBERS },
      "u-alice",
    );
    expect(selfSettle.ambiguities).toContain("self_settlement");
  });

  it("resolves add_settlement with member matching and method validation", () => {
    const { draft, ambiguities } = resolveAgentSettlementDraft(
      {
        from: "me",
        to: "bob",
        amount: 25.5,
        method: "cash",
        date: "2026-12-27",
        notes: "Dinner payback",
      },
      { members: MEMBERS },
      "u-alice",
    );

    expect(ambiguities).toEqual([]);
    expect(draft.fromUserId).toBe("u-alice");
    expect(draft.toUserId).toBe("u-bob");
    expect(draft.amount).toBe(25.5);
    expect(draft.method).toBe("cash");
    expect(draft.notes).toBe("Dinner payback");
  });

  it("extracts and validates clipboard envelopes including underscore-stripped action names", () => {
    const onAddExpense = vi.fn<(p: AgentAddExpensePayload) => void>();
    const onAddSettlement = vi.fn<(p: AgentAddSettlementPayload) => void>();
    const actions = buildQuozenAgentActions({ onAddExpense, onAddSettlement });

    const rawExpense =
      'qozara-cmd:v1:{"v":1,"appId":"quozen","cmdId":"exp-1","action":"addexpense","payload":{"description":"Pizza","amount":30,"category":"food_dining"}}';
    const extracted = extractAgentEnvelope(rawExpense, "quozen");
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    const expenseAction = actions.find((a) => a.name === "add_expense")!;
    const validated = validateActionPayload(expenseAction.inputSchema, extracted.envelope.payload);
    expect(validated.valid).toBe(true);

    const rawSettlement =
      'qozara-cmd:v1:{"v":1,"appId":"quozen","cmdId":"set-1","action":"addsettlement","payload":{"to":"Bob","amount":15,"method":"bank_transfer"}}';
    const extractedSettle = extractAgentEnvelope(rawSettlement, "quozen");
    expect(extractedSettle.ok).toBe(true);
    if (!extractedSettle.ok) return;

    const settleAction = actions.find((a) => a.name === "add_settlement")!;
    const validatedSettle = validateActionPayload(
      settleAction.inputSchema,
      extractedSettle.envelope.payload,
    );
    expect(validatedSettle.valid).toBe(true);
  });

  it("resolves full-balance add_settlement from ledger suggestion without requiring amount or recipient", () => {
    const { draft, ambiguities } = resolveAgentSettlementDraft(
      { settleFullBalance: true },
      {
        members: MEMBERS,
        getSettleUpSuggestion: (uid) =>
          uid === "u-alice" ? { fromUserId: "u-alice", toUserId: "u-bob", amount: 133.333 } : null,
      },
      "u-alice",
    );

    expect(ambiguities).toEqual([]);
    expect(draft.fromUserId).toBe("u-alice");
    expect(draft.toUserId).toBe("u-bob");
    expect(draft.amount).toBe(133.33);
  });

  it("resolves full-balance add_settlement with explicit recipient and flags already_settled when balance is zero", () => {
    const withRecipient = resolveAgentSettlementDraft(
      { to: "bob", settleFullBalance: true },
      {
        members: MEMBERS,
        getSettleUpSuggestion: () => null,
        getBalances: () => ({ "u-alice": -80, "u-bob": 80, "u-carol": 0 }),
      },
      "u-alice",
    );
    expect(withRecipient.ambiguities).toEqual([]);
    expect(withRecipient.draft.toUserId).toBe("u-bob");
    expect(withRecipient.draft.amount).toBe(80);

    const settled = resolveAgentSettlementDraft(
      { settleFullBalance: true },
      {
        members: MEMBERS,
        getSettleUpSuggestion: () => null,
        getBalances: () => ({ "u-alice": 0, "u-bob": 0, "u-carol": 0 }),
      },
      "u-alice",
    );
    expect(settled.draft.amount).toBe(0);
    expect(settled.ambiguities).toContain("already_settled");
  });

  it("executes distinct expense and full-balance settlement commands that reuse placeholder cmdId a1b2c3d4e5f6", async () => {
    sessionStorage.clear();
    const expenses: AgentAddExpensePayload[] = [];
    const settlements: AgentAddSettlementPayload[] = [];
    const actions = buildQuozenAgentActions({
      onAddExpense: (p) => {
        expenses.push(p);
      },
      onAddSettlement: (p) => {
        settlements.push(p);
      },
    });
    const dispatcher = new AgentCommandDispatcher({ appId: "quozen", actions });

    const uatExpense =
      'qozara-cmd:v1:{"v":1,"appId":"quozen","cmdId":"a1b2c3d4e5f6","action":"addexpense","payload":{"description":"Pago de restaurante entre todos","amount":400,"category":"fooddining"}}';
    const uatSettlement =
      'qozara-cmd:v1:{"v":1,"appId":"quozen","cmdId":"a1b2c3d4e5f6","action":"add_settlement","payload":{"settleFullBalance":true}}';

    const res1 = await dispatcher.dispatchRawInput(uatExpense, "clipboard");
    expect(res1.status).toBe("executed");
    expect(expenses).toEqual([
      {
        description: "Pago de restaurante entre todos",
        amount: 400,
        category: "food_dining",
      },
    ]);

    const res2 = await dispatcher.dispatchRawInput(uatSettlement, "clipboard");
    expect(res2.status).toBe("executed");
    expect(settlements).toEqual([{ settleFullBalance: true }]);

    // Exact replay of the first command is still rejected
    const resReplay = await dispatcher.dispatchRawInput(uatExpense, "clipboard");
    expect(resReplay.status).toBe("replayed");
    expect(expenses).toHaveLength(1);
  });

  it("allows re-running settleFullBalance after switching active group or on explicit manual paste", async () => {
    sessionStorage.clear();
    const calls: string[] = [];
    const actions = buildQuozenAgentActions({
      onAddExpense: () => {},
      onAddSettlement: () => {
        calls.push("settled");
      },
    });
    const dispatcher = new AgentCommandDispatcher({
      appId: "quozen",
      actions,
      contextKey: "group-wrong",
    });

    const cmd =
      'qozara-cmd:v1:{"v":1,"appId":"quozen","action":"add_settlement","payload":{"settleFullBalance":true}}';

    // First run in wrong group opens settlement modal
    expect((await dispatcher.dispatchRawInput(cmd, "clipboard")).status).toBe("executed");
    // Passive re-read in same group is suppressed
    expect((await dispatcher.dispatchRawInput(cmd, "clipboard")).status).toBe("replayed");
    // Explicit manual paste in same group still opens modal
    expect((await dispatcher.dispatchRawInput(cmd, "clipboard", true)).status).toBe("executed");
    // Switching active group allows running the exact same shortcut again
    dispatcher.setContextKey("group-right");
    expect((await dispatcher.dispatchRawInput(cmd, "clipboard")).status).toBe("executed");
    expect(calls).toHaveLength(3);
  });
});
