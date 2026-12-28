import {
  defineAgentAction,
  type AgentActionDescriptor,
  type AgentPromptOptions,
} from "@qozara/pwa-kit/agent-bridge";
import {
  DEFAULT_CATEGORIES,
  DEFAULT_CATEGORY_ID,
  inferCategoryFromText,
  resolveCategory,
  type ExpenseCategory,
  type ExpenseDraft,
  type ExpenseSplit,
  type Member,
  type SettlementDraft,
  type SettlementMethodKind,
} from "@quozen/core";

export interface AgentAddExpensePayload {
  description: string;
  amount: number;
  category?: string;
  paidBy?: string;
  splitWith?: string[];
  date?: string;
}

export interface AgentAddSettlementPayload {
  from?: string;
  to: string;
  amount: number;
  method?: SettlementMethodKind;
  date?: string;
  notes?: string;
}

export interface MinimalLedgerForAgent {
  members: Member[];
  categories?: ExpenseCategory[];
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_METHODS: readonly SettlementMethodKind[] = [
  "cash",
  "venmo",
  "paypal",
  "bank_transfer",
  "other",
];
const MAX_AMOUNT = 1_000_000_000;

export function parseSafeIsoDate(value: unknown, fallback: Date = new Date()): Date {
  if (typeof value !== "string" || !ISO_DATE_REGEX.test(value)) {
    return fallback;
  }
  const [yStr, mStr, dStr] = value.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return fallback;
  }
  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return fallback;
  }
  return parsed;
}

function normalizeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function matchMember(token: string | undefined, members: Member[]): Member | undefined {
  if (!token || !token.trim() || members.length === 0) return undefined;
  const norm = normalizeToken(token);
  if (!norm) return undefined;

  // 1. Exact userId match
  const byId = members.find((m) => normalizeToken(m.userId) === norm);
  if (byId) return byId;

  // 2. Exact email match
  const byEmail = members.find((m) => normalizeToken(m.email) === norm);
  if (byEmail) return byEmail;

  // 3. Exact display name match
  const byName = members.find((m) => normalizeToken(m.name) === norm);
  if (byName) return byName;

  // 4. Email local part or first-name prefix match (only when unambiguous)
  const partialMatches = members.filter((m) => {
    const emailLocal = normalizeToken(m.email.split("@")[0] || "");
    const firstWord = normalizeToken(m.name.split(/\s+/)[0] || "");
    return (
      emailLocal === norm ||
      firstWord === norm ||
      (norm.length >= 2 && normalizeToken(m.name).includes(norm))
    );
  });
  return partialMatches.length === 1 ? partialMatches[0] : undefined;
}

function computeEqualSplits(
  totalAmount: number,
  allMembers: Member[],
  includedIds: Set<string>,
): ExpenseSplit[] {
  const totalCents = Math.round(totalAmount * 100);
  const includedMembers = allMembers.filter((m) => includedIds.has(m.userId));
  const targetCount = includedMembers.length;

  if (targetCount === 0) {
    return allMembers.map((m) => ({ userId: m.userId, amount: 0 }));
  }

  const baseCents = Math.floor(totalCents / targetCount);
  let remainderCents = totalCents - baseCents * targetCount;

  return allMembers.map((m) => {
    if (!includedIds.has(m.userId)) {
      return { userId: m.userId, amount: 0 };
    }
    const extraCent = remainderCents > 0 ? 1 : 0;
    if (extraCent > 0) {
      remainderCents -= 1;
    }
    return {
      userId: m.userId,
      amount: (baseCents + extraCent) / 100,
    };
  });
}

function validatePositiveAmount(raw: unknown): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    throw new Error("Amount must be a positive number.");
  }
  const rounded = Math.round(raw * 100) / 100;
  if (rounded < 0.01 || rounded > MAX_AMOUNT) {
    throw new Error("Amount must be a positive number.");
  }
  return rounded;
}

export function resolveAgentExpenseDraft(
  payload: AgentAddExpensePayload,
  ledger: MinimalLedgerForAgent,
  activeAccountId: string,
): { draft: ExpenseDraft; ambiguities: string[] } {
  const description = typeof payload.description === "string" ? payload.description.trim() : "";
  if (!description) {
    throw new Error("Expense description is required.");
  }

  const amount = validatePositiveAmount(payload.amount);
  const members = ledger.members.filter((m) => !m.deletedAt);
  const categories = ledger.categories?.length ? ledger.categories : DEFAULT_CATEGORIES;
  const ambiguities: string[] = [];

  const matchedCategory =
    resolveCategory(payload.category, categories) ??
    inferCategoryFromText(description, categories);
  const category = matchedCategory?.id ?? DEFAULT_CATEGORY_ID;

  let paidByUserId = activeAccountId || members[0]?.userId || "";
  if (payload.paidBy && payload.paidBy.trim()) {
    const normPayer = normalizeToken(payload.paidBy);
    if (normPayer === "me" || normPayer === "yo" || normPayer === "self") {
      paidByUserId = activeAccountId || paidByUserId;
    } else {
      const matchedPayer = matchMember(payload.paidBy, members);
      if (matchedPayer) {
        paidByUserId = matchedPayer.userId;
      } else {
        ambiguities.push(`unmatched_member:${payload.paidBy.trim()}`);
      }
    }
  }

  let includedIds = new Set<string>(members.map((m) => m.userId));
  let splitStrategy: ExpenseDraft["splitStrategy"] = "equally_everyone";

  if (Array.isArray(payload.splitWith) && payload.splitWith.length > 0) {
    const resolvedIds = new Set<string>();
    for (const token of payload.splitWith) {
      if (typeof token !== "string" || !token.trim()) continue;
      const normToken = normalizeToken(token);
      if (normToken === "everyone" || normToken === "all" || normToken === "todos") {
        resolvedIds.clear();
        members.forEach((m) => resolvedIds.add(m.userId));
        splitStrategy = "equally_everyone";
        break;
      }
      if (normToken === "me" || normToken === "yo" || normToken === "self") {
        if (activeAccountId && members.some((m) => m.userId === activeAccountId)) {
          resolvedIds.add(activeAccountId);
        } else {
          ambiguities.push("unmatched_member:me");
        }
        continue;
      }
      const matched = matchMember(token, members);
      if (matched) {
        resolvedIds.add(matched.userId);
      } else {
        ambiguities.push(`unmatched_member:${token.trim()}`);
      }
    }

    if (resolvedIds.size > 0) {
      includedIds = resolvedIds;
      splitStrategy =
        resolvedIds.size === members.length ? "equally_everyone" : "equally_specific_members";
    }
  }

  const splits = computeEqualSplits(amount, members, includedIds);

  return {
    draft: {
      description,
      amount,
      category,
      date: parseSafeIsoDate(payload.date),
      paidByUserId,
      splits,
      splitStrategy,
    },
    ambiguities,
  };
}

export function resolveAgentSettlementDraft(
  payload: AgentAddSettlementPayload,
  ledger: MinimalLedgerForAgent,
  activeAccountId: string,
): { draft: SettlementDraft; ambiguities: string[] } {
  const amount = validatePositiveAmount(payload.amount);
  const members = ledger.members.filter((m) => !m.deletedAt);
  const ambiguities: string[] = [];

  let fromUserId = activeAccountId || members[0]?.userId || "";
  if (payload.from && payload.from.trim()) {
    const normFrom = normalizeToken(payload.from);
    if (normFrom === "me" || normFrom === "yo" || normFrom === "self") {
      fromUserId = activeAccountId || fromUserId;
    } else {
      const matchedFrom = matchMember(payload.from, members);
      if (matchedFrom) {
        fromUserId = matchedFrom.userId;
      } else {
        ambiguities.push(`unmatched_member:${payload.from.trim()}`);
      }
    }
  }

  const toToken = typeof payload.to === "string" ? payload.to.trim() : "";
  if (!toToken) {
    throw new Error("Settlement recipient is required.");
  }

  let toUserId = "";
  const normTo = normalizeToken(toToken);
  if (normTo === "me" || normTo === "yo" || normTo === "self") {
    toUserId = activeAccountId;
  } else {
    const matchedTo = matchMember(toToken, members);
    if (matchedTo) {
      toUserId = matchedTo.userId;
    } else {
      ambiguities.push(`unmatched_member:${toToken}`);
      toUserId = members.find((m) => m.userId !== fromUserId)?.userId || "";
    }
  }

  if (fromUserId && toUserId && fromUserId === toUserId) {
    ambiguities.push("self_settlement");
  }

  const method: SettlementMethodKind =
    payload.method && VALID_METHODS.includes(payload.method) ? payload.method : "other";

  return {
    draft: {
      fromUserId,
      toUserId,
      amount,
      method,
      date: parseSafeIsoDate(payload.date),
      ...(typeof payload.notes === "string" && payload.notes.trim()
        ? { notes: payload.notes.trim() }
        : {}),
    },
    ambiguities,
  };
}

export const QUOZEN_PROMPT_OPTIONS: AgentPromptOptions = {
  domainRules: [
    'Use "add_expense" when the user reports spending money for a group (e.g. dinner, taxi, groceries, hotel).',
    'Use "add_settlement" when the user reports paying someone back or receiving a reimbursement (e.g. "I paid Bob 25 via cash").',
    'Keep "amount" strictly as a positive decimal number with no currency symbol.',
    'Optional "category" should use one of: food_dining, transportation, accommodation, entertainment, shopping, other.',
    'Optional "method" for "add_settlement" must be one of: cash, venmo, paypal, bank_transfer, other.',
    'Use YYYY-MM-DD for optional "date" when a specific or relative day ("today", "yesterday") is mentioned.',
  ],
};

export interface BuildQuozenAgentActionsParams {
  onAddExpense: (payload: AgentAddExpensePayload) => void | Promise<void>;
  onAddSettlement: (payload: AgentAddSettlementPayload) => void | Promise<void>;
}

export function buildQuozenAgentActions({
  onAddExpense,
  onAddSettlement,
}: BuildQuozenAgentActionsParams): AgentActionDescriptor[] {
  return [
    defineAgentAction<AgentAddExpensePayload>({
      name: "add_expense",
      title: "Add Shared Expense",
      description:
        "Draft a shared expense in Quozen's active group and open the review drawer before saving.",
      inputSchema: {
        type: "object",
        required: ["description", "amount"],
        additionalProperties: false,
        properties: {
          description: {
            type: "string",
            minLength: 1,
            maxLength: 200,
          },
          amount: {
            type: "number",
            minimum: 0.01,
            maximum: MAX_AMOUNT,
          },
          category: {
            type: "string",
            enum: DEFAULT_CATEGORIES.map((c) => c.id),
          },
          paidBy: {
            type: "string",
            maxLength: 120,
          },
          splitWith: {
            type: "array",
            maxItems: 100,
            items: {
              type: "string",
              maxLength: 120,
            },
          },
          date: {
            type: "string",
            description: "Optional ISO date in YYYY-MM-DD format.",
            minLength: 10,
            maxLength: 10,
          },
        },
      },
      samplePayload: {
        description: "Team dinner",
        amount: 64.5,
        category: "food_dining",
        paidBy: "me",
      },
      execute: (payload) => onAddExpense(payload),
    }),
    defineAgentAction<AgentAddSettlementPayload>({
      name: "add_settlement",
      title: "Record Settlement",
      description:
        "Draft a debt settlement between group members and open the settlement modal before saving.",
      inputSchema: {
        type: "object",
        required: ["to", "amount"],
        additionalProperties: false,
        properties: {
          from: {
            type: "string",
            maxLength: 120,
          },
          to: {
            type: "string",
            minLength: 1,
            maxLength: 120,
          },
          amount: {
            type: "number",
            minimum: 0.01,
            maximum: MAX_AMOUNT,
          },
          method: {
            type: "string",
            enum: [...VALID_METHODS],
          },
          date: {
            type: "string",
            description: "Optional ISO date in YYYY-MM-DD format.",
            minLength: 10,
            maxLength: 10,
          },
          notes: {
            type: "string",
            maxLength: 300,
          },
        },
      },
      samplePayload: {
        from: "me",
        to: "Bob",
        amount: 25,
        method: "cash",
      },
      execute: (payload) => onAddSettlement(payload),
    }),
  ];
}
