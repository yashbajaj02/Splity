// Local-only Supabase adapter, enabled by Vite's development demo mode.
import type { SupabaseClient } from "@supabase/supabase-js";

type Row = Record<string, unknown>;
const storageKey = "splity-local-demo-v1";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const now = () => new Date().toISOString();
const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
const userId = id(1);

function seed(): Record<string, Row[]> {
  const names = ["Khushu", "Alex", "Priya", "Rohan"];
  return {
    profiles: names.map((name, i) => ({
      id: id(i + 1),
      full_name: name,
      username: name.toLowerCase(),
      email: `${name.toLowerCase()}@example.test`,
      upi_id: `${name.toLowerCase()}@example`,
      avatar_url: null,
      created_at: ago(30),
      updated_at: ago(30),
    })),
    groups: ["Goa Trip", "Apartment 302", "College Friends"].map((name, i) => ({
      id: id(10 + i),
      name,
      description: ["Weekend getaway", "Shared household bills", "Campus outings"][i],
      created_by: userId,
      created_at: ago(20 - i),
      avatar_url: null,
      allow_debt_transfer: true,
    })),
    group_members: [0, 1, 2].flatMap((g) =>
      names.slice(0, g === 0 ? 4 : 3).map((_, i) => ({
        id: id(100 + g * 10 + i),
        group_id: id(10 + g),
        user_id: id(i + 1),
        status: "accepted",
        role: i === 0 ? "admin" : "member",
        invited_by: userId,
        joined_at: ago(19),
      })),
    ),
    expenses: [
      {
        id: id(200),
        group_id: id(10),
        description: "Hotel booking",
        amount: 4800,
        paid_by: userId,
        created_by: userId,
        created_at: ago(3),
      },
      {
        id: id(201),
        group_id: id(10),
        description: "Cab ride",
        amount: 1200,
        paid_by: id(2),
        created_by: id(2),
        created_at: ago(1),
      },
      {
        id: id(202),
        group_id: id(11),
        description: "Electricity bill",
        amount: 1800,
        paid_by: id(3),
        created_by: id(3),
        created_at: ago(2),
      },
    ],
    expense_splits: [
      ...[1, 2, 3, 4].map((n) => ({
        id: id(300 + n),
        expense_id: id(200),
        user_id: id(n),
        amount_owed: 1200,
      })),
      ...[1, 2, 3, 4].map((n) => ({
        id: id(310 + n),
        expense_id: id(201),
        user_id: id(n),
        amount_owed: 300,
      })),
      ...[1, 2, 3].map((n) => ({
        id: id(320 + n),
        expense_id: id(202),
        user_id: id(n),
        amount_owed: 600,
      })),
    ],
    group_messages: [
      {
        id: id(400),
        group_id: id(10),
        sender_id: id(2),
        message_text: "Cab booked for Saturday!",
        mentioned_all: false,
        is_edited: false,
        created_at: ago(0),
        expires_at: new Date(Date.now() + 86400000).toISOString(),
      },
    ],
    debt_transfers: [],
    notifications: [],
    friends: [],
    friend_requests: [],
  };
}

let tables: Record<string, Row[]> | undefined;
function database() {
  if (!tables) {
    try {
      tables =
        typeof window !== "undefined"
          ? JSON.parse(localStorage.getItem(storageKey) || "null")
          : undefined;
    } catch {
      /* Start with fresh sample data. */
    }
    tables ??= seed();
  }
  return tables;
}
function save() {
  if (typeof window !== "undefined") localStorage.setItem(storageKey, JSON.stringify(database()));
}

class DemoQuery {
  private filters: ((row: Row) => boolean)[] = [];
  private operation = "select";
  private values: Row | Row[] = {};
  private ordering?: { key: string; ascending: boolean };
  private count?: number;
  private rangeStart?: number;
  private rangeEnd?: number;
  private singleResult = false;
  private selection = "*";

  constructor(private table: string) {}
  select(columns = "*") {
    this.selection = columns;
    return this;
  }
  eq(key: string, value: unknown) {
    this.filters.push((row) => this.value(row, key) === value);
    return this;
  }
  in(key: string, values: unknown[]) {
    this.filters.push((row) => values.includes(this.value(row, key)));
    return this;
  }
  lt(key: string, value: string) {
    this.filters.push((row) => String(this.value(row, key) ?? "") < value);
    return this;
  }
  gte(key: string, value: string) {
    this.filters.push((row) => String(this.value(row, key) ?? "") >= value);
    return this;
  }
  not(key: string, _operator: string, value: unknown) {
    this.filters.push((row) => row[key] !== value && row[key] != null);
    return this;
  }
  or(expression: string) {
    this.filters.push((row) =>
      expression.split(",").some((part) => {
        const [key, op, value] = part.split(".");
        return (
          op === "ilike" &&
          String(row[key] ?? "")
            .toLowerCase()
            .includes(value?.replace(/%/g, "").toLowerCase() ?? "")
        );
      }),
    );
    return this;
  }
  order(key: string, options?: { ascending?: boolean }) {
    this.ordering = { key, ascending: options?.ascending !== false };
    return this;
  }
  limit(count: number) {
    this.count = count;
    return this;
  }
  range(from: number, to: number) {
    this.rangeStart = Math.max(0, from);
    this.rangeEnd = Math.max(this.rangeStart, to);
    return this;
  }
  single() {
    this.singleResult = true;
    return this;
  }
  maybeSingle() {
    this.singleResult = true;
    return this;
  }
  insert(values: Row | Row[]) {
    this.operation = "insert";
    this.values = values;
    return this;
  }
  upsert(values: Row | Row[], _options?: unknown) {
    this.operation = "upsert";
    this.values = values;
    return this;
  }
  update(values: Row) {
    this.operation = "update";
    this.values = values;
    return this;
  }
  delete() {
    this.operation = "delete";
    return this;
  }
  private value(row: Row, key: string): unknown {
    if (key.startsWith("group_members.") && this.table === "groups") {
      return (database().group_members ?? []).find(
        (m) => m.group_id === row.id && m.user_id === userId,
      )?.[key.split(".")[1]];
    }
    if (key.startsWith("expenses.") && this.table === "expense_splits") {
      return database().expenses.find((e) => e.id === row.expense_id)?.[key.split(".")[1]];
    }
    return row[key];
  }
  private execute() {
    const db = database();
    const rows = (db[this.table] ??= []);
    let result = rows.filter((row) => this.filters.every((filter) => filter(row)));
    if (this.operation === "insert" || this.operation === "upsert") {
      result = (Array.isArray(this.values) ? this.values : [this.values]).map((value) => {
        const valueRecord = value as Row;
        const existing =
          this.operation === "upsert" &&
          rows.find((row) => valueRecord.id && row.id === valueRecord.id);
        if (existing) return Object.assign(existing, value);
        const row = { id: crypto.randomUUID(), created_at: now(), ...valueRecord };
        rows.push(row);
        return row;
      });
    } else if (this.operation === "update") {
      result.forEach((row) => Object.assign(row, this.values));
    } else if (this.operation === "delete") {
      db[this.table] = rows.filter((row) => !result.includes(row));
    }
    if (this.operation !== "select") save();
    if (this.ordering) {
      const { key, ascending } = this.ordering;
      result.sort(
        (a, b) => String(a[key] ?? "").localeCompare(String(b[key] ?? "")) * (ascending ? 1 : -1),
      );
    }
    if (this.count !== undefined) result = result.slice(0, this.count);
    if (this.rangeStart !== undefined) {
      result = result.slice(this.rangeStart, (this.rangeEnd ?? result.length - 1) + 1);
    }
    result = result.map((row) => {
      if (this.table === "expense_splits" && this.selection.includes("expenses!")) {
        return { ...row, expenses: db.expenses.find((e) => e.id === row.expense_id) };
      }
      return { ...row };
    });
    return { data: this.singleResult ? (result[0] ?? null) : result, error: null };
  }
  then(
    resolve: (result: ReturnType<DemoQuery["execute"]>) => unknown,
    reject?: (error: unknown) => unknown,
  ) {
    return Promise.resolve()
      .then(() => this.execute())
      .then(resolve, reject);
  }
}

const session = {
  user: { id: userId, email: "khushu@example.test", user_metadata: { full_name: "Khushu" } },
  access_token: "local-demo",
};
const channel = {
  on() {
    return this;
  },
  subscribe() {
    return this;
  },
};
export const demoSupabase = {
  from: (table: string) => new DemoQuery(table),
  channel: () => channel,
  removeChannel: async () => "ok",
  auth: {
    getSession: async () => ({ data: { session }, error: null }),
    getUser: async () => ({ data: { user: session.user }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({ error: null }),
  },
  rpc: async (name: string, args: Row) => {
    const profiles = database().profiles;
    if (name === "find_user_by_username")
      return { data: profiles.filter((p) => p.username === args._username), error: null };
    if (name === "search_profiles_by_name")
      return {
        data: profiles.filter((p) =>
          `${p.username} ${p.full_name}`.toLowerCase().includes(String(args._query).toLowerCase()),
        ),
        error: null,
      };
    if (name === "get_notification_sender_profiles") {
      const senderIds = Array.isArray(args._sender_ids) ? args._sender_ids.map(String) : [];
      return { data: profiles.filter((p) => senderIds.includes(String(p.id))), error: null };
    }
    return { data: null, error: { message: "RPC unavailable in local demo" } };
  },
} as unknown as SupabaseClient;
