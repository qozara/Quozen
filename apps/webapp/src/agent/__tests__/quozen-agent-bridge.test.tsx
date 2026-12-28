import { describe, it, expect, vi } from "vitest";
import {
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
});
