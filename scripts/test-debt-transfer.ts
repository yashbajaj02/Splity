/**
 * Isolated end-to-end test for Manual Debt Transfer ("Auto Settle").
 *
 * Uses ONLY 3 brand-new dummy accounts and 1 temporary dummy group:
 *   - dummy_ram@test.local (Ram — group admin & creditor)
 *   - dummy_shyam@test.local (Shyam — middle user transferring debt)
 *   - dummy_prem@test.local (Prem — new debtor taking over debt)
 *   - Group: "Test Auto Settle Group"
 *
 * Does NOT read, modify, or delete any existing users, groups, or records.
 *
 * Requires SUPABASE_SERVICE_ROLE_KEY in environment or .env so that
 * @test.local users can be created (email confirmed) and cleanly deleted
 * from Supabase Auth at the end of the run.
 *
 * Usage:
 *   SUPABASE_SERVICE_ROLE_KEY="..." node --experimental-strip-types scripts/test-debt-transfer.ts
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import { computePairwiseDebts } from "../src/lib/debt.ts";
import type { DebtTransfer, Expense, ExpenseSplit } from "../src/lib/app-types.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "..");

function loadEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    const raw = readFileSync(resolve(root, ".env"), "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith("#")) continue;
      const i = t.indexOf("=");
      if (i === -1) continue;
      out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
    }
  } catch {
    // ignore missing .env
  }
  return { ...out, ...(process.env as Record<string, string>) };
}

const env = loadEnv();
const SUPABASE_URL = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
const ANON_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY;
const SERVICE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !ANON_KEY) {
  console.error("FAIL: Missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY in .env");
  process.exit(1);
}

if (!SERVICE_KEY) {
  console.error(
    [
      "BLOCKED: SUPABASE_SERVICE_ROLE_KEY is not set in .env or environment.",
      "It is required to:",
      "  1. Create & auto-confirm dummy_ram@test.local, dummy_shyam@test.local, dummy_prem@test.local",
      "  2. Permanently delete those 3 dummy Auth users during cleanup",
      "",
      "Run with:",
      '  SUPABASE_SERVICE_ROLE_KEY="<your-service-role-key>" node --experimental-strip-types scripts/test-debt-transfer.ts',
    ].join("\n"),
  );
  process.exit(1);
}

const TEST_PASSWORD = `DtTest_${Date.now()}_!aA`;
const DUMMY_USERS = [
  {
    email: "dummy_ram@test.local",
    username: `dummy_ram_${Date.now().toString(36)}`,
    full_name: "Ram",
  },
  {
    email: "dummy_shyam@test.local",
    username: `dummy_shyam_${Date.now().toString(36)}`,
    full_name: "Shyam",
  },
  {
    email: "dummy_prem@test.local",
    username: `dummy_prem_${Date.now().toString(36)}`,
    full_name: "Prem",
  },
] as const;

const GROUP_NAME = "Test Auto Settle Group";

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function anonClient(): SupabaseClient {
  return createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function logStep(label: string, status: "PASS" | "FAIL", detail?: string) {
  const icon = status === "PASS" ? "✅" : "❌";
  console.log(`${icon} [${status}] ${label}${detail ? ` — ${detail}` : ""}`);
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

async function createAndSignIn(spec: (typeof DUMMY_USERS)[number]) {
  // Ensure no stale dummy account with same email blocks creation
  const { data: listData } = await admin.auth.admin.listUsers({ perPage: 200 });
  const existing = listData?.users?.find(
    (u) => u.email?.toLowerCase() === spec.email.toLowerCase(),
  );
  if (existing) {
    throw new Error(
      `Dummy email ${spec.email} already exists (id=${existing.id}). Aborting so we do not touch existing records.`,
    );
  }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: spec.email,
    password: TEST_PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: spec.full_name },
  });
  if (createErr || !created.user)
    throw new Error(`Create ${spec.email} failed: ${createErr?.message}`);

  const userId = created.user.id;

  const { error: profErr } = await admin
    .from("profiles")
    .upsert(
      { id: userId, email: spec.email, username: spec.username, full_name: spec.full_name },
      { onConflict: "id" },
    );
  if (profErr) throw new Error(`Profile upsert for ${spec.email} failed: ${profErr.message}`);

  const sb = anonClient();
  const { data: authData, error: signErr } = await sb.auth.signInWithPassword({
    email: spec.email,
    password: TEST_PASSWORD,
  });
  if (signErr || !authData.session) {
    throw new Error(`Sign-in for ${spec.email} failed: ${signErr?.message}`);
  }

  return { userId, sb, email: spec.email, fullName: spec.full_name };
}

async function getGroupBalanceState(sb: SupabaseClient, groupId: string) {
  const [{ data: expenses, error: eErr }, { data: transfers, error: tErr }] = await Promise.all([
    sb.from("expenses").select("*").eq("group_id", groupId),
    sb.from("debt_transfers").select("*").eq("group_id", groupId),
  ]);
  if (eErr) throw new Error(`Fetch expenses failed: ${eErr.message}`);
  if (tErr) throw new Error(`Fetch debt_transfers failed: ${tErr.message}`);

  const expenseIds = (expenses ?? []).map((e) => e.id);
  const { data: splits, error: sErr } =
    expenseIds.length > 0
      ? await sb.from("expense_splits").select("*").in("expense_id", expenseIds)
      : { data: [], error: null };
  if (sErr) throw new Error(`Fetch splits failed: ${sErr.message}`);

  const splitsByExpense: Record<string, ExpenseSplit[]> = {};
  for (const s of (splits ?? []) as ExpenseSplit[]) {
    (splitsByExpense[s.expense_id] ??= []).push(s);
  }

  const debts = computePairwiseDebts(
    (expenses ?? []) as Expense[],
    splitsByExpense,
    (transfers ?? []) as DebtTransfer[],
  );

  const owed = (from: string, to: string) =>
    debts.find((d) => d.from === from && d.to === to)?.amount ?? 0;

  return { debts, owed, expenses: expenses ?? [], transfers: transfers ?? [] };
}

async function main() {
  const createdUserIds: string[] = [];
  let createdGroupId: string | null = null;
  let failed = false;

  try {
    console.log("Creating 3 isolated dummy test users...");
    const ram = await createAndSignIn(DUMMY_USERS[0]);
    createdUserIds.push(ram.userId);
    const shyam = await createAndSignIn(DUMMY_USERS[1]);
    createdUserIds.push(shyam.userId);
    const prem = await createAndSignIn(DUMMY_USERS[2]);
    createdUserIds.push(prem.userId);
    logStep(
      "Setup: Create 3 dummy users",
      "PASS",
      `ram=${ram.userId}, shyam=${shyam.userId}, prem=${prem.userId}`,
    );

    // Create dummy group as Ram
    const { data: group, error: gErr } = await ram.sb
      .from("groups")
      .insert({
        name: GROUP_NAME,
        description: "Temporary isolated test group",
        created_by: ram.userId,
      })
      .select("*")
      .single();
    if (gErr || !group) throw new Error(`Create group failed: ${gErr?.message}`);
    createdGroupId = group.id;

    // Add Ram (admin), Shyam (member), Prem (member) as accepted
    const { error: mErr } = await ram.sb.from("group_members").insert([
      { group_id: createdGroupId, user_id: ram.userId, status: "accepted", role: "admin" },
      {
        group_id: createdGroupId,
        user_id: shyam.userId,
        status: "accepted",
        role: "member",
        invited_by: ram.userId,
      },
      {
        group_id: createdGroupId,
        user_id: prem.userId,
        status: "accepted",
        role: "member",
        invited_by: ram.userId,
      },
    ]);
    if (mErr) throw new Error(`Add group members failed: ${mErr.message}`);
    logStep("Setup: Create group & add accepted members", "PASS", `groupId=${createdGroupId}`);

    // Step 1: Admin Toggle Check
    assert(
      group.allow_debt_transfer === false,
      `Expected default allow_debt_transfer=false, got ${group.allow_debt_transfer}`,
    );

    // Verify RLS blocks Shyam from inserting a transfer while allow_debt_transfer=false
    const { error: blockedErr } = await shyam.sb.from("debt_transfers").insert({
      group_id: createdGroupId,
      middle_user_id: shyam.userId,
      creditor_id: ram.userId,
      new_debtor_id: prem.userId,
      amount: 20,
      note: "Should be blocked",
    });
    assert(blockedErr, "Expected RLS to block debt_transfer insert when allow_debt_transfer=false");

    // Verify non-admin (Shyam) cannot flip allow_debt_transfer
    await shyam.sb.from("groups").update({ allow_debt_transfer: true }).eq("id", createdGroupId);
    const { data: afterNonAdmin } = await admin
      .from("groups")
      .select("allow_debt_transfer")
      .eq("id", createdGroupId)
      .single();
    assert(
      afterNonAdmin?.allow_debt_transfer === false,
      "Non-admin must not be able to enable allow_debt_transfer",
    );

    // Toggle to true as Ram (group admin)
    const { data: toggled, error: togErr } = await ram.sb
      .from("groups")
      .update({ allow_debt_transfer: true })
      .eq("id", createdGroupId)
      .select("allow_debt_transfer")
      .single();
    if (togErr) throw new Error(`Admin toggle failed: ${togErr.message}`);
    assert(
      toggled?.allow_debt_transfer === true,
      "Expected allow_debt_transfer=true after admin toggle",
    );
    logStep(
      "Step 1: Admin Toggle & RLS guard",
      "PASS",
      "default=false, non-admin blocked, transfer blocked when false, admin toggle->true OK",
    );

    // Step 2: Create Initial Debts
    const { data: exp1, error: e1Err } = await ram.sb
      .from("expenses")
      .insert({
        group_id: createdGroupId,
        description: "Test snack (Ram paid)",
        amount: 20,
        paid_by: ram.userId,
        created_by: ram.userId,
      })
      .select("*")
      .single();
    if (e1Err || !exp1) throw new Error(`Insert expense 1 failed: ${e1Err?.message}`);
    const { error: s1Err } = await ram.sb
      .from("expense_splits")
      .insert({ expense_id: exp1.id, user_id: shyam.userId, amount_owed: 20 });
    if (s1Err) throw new Error(`Insert split 1 failed: ${s1Err.message}`);

    const { data: exp2, error: e2Err } = await shyam.sb
      .from("expenses")
      .insert({
        group_id: createdGroupId,
        description: "Test chai (Shyam paid)",
        amount: 20,
        paid_by: shyam.userId,
        created_by: shyam.userId,
      })
      .select("*")
      .single();
    if (e2Err || !exp2) throw new Error(`Insert expense 2 failed: ${e2Err?.message}`);
    const { error: s2Err } = await shyam.sb
      .from("expense_splits")
      .insert({ expense_id: exp2.id, user_id: prem.userId, amount_owed: 20 });
    if (s2Err) throw new Error(`Insert split 2 failed: ${s2Err.message}`);

    // Use admin client to inspect full group balances (since expenses RLS scopes select to involved users)
    const before = await getGroupBalanceState(admin, createdGroupId);
    assert(
      before.owed(shyam.userId, ram.userId) === 20,
      `Expected Shyam->Ram=20, got ${before.owed(shyam.userId, ram.userId)}`,
    );
    assert(
      before.owed(prem.userId, shyam.userId) === 20,
      `Expected Prem->Shyam=20, got ${before.owed(prem.userId, shyam.userId)}`,
    );
    assert(
      before.owed(prem.userId, ram.userId) === 0,
      `Expected Prem->Ram=0, got ${before.owed(prem.userId, ram.userId)}`,
    );
    logStep("Step 2: Create initial debts", "PASS", "Shyam->Ram = ₹20.00, Prem->Shyam = ₹20.00");

    // Step 3: Execute Manual Debt Transfer (as Shyam)
    const { data: transfer, error: dtErr } = await shyam.sb
      .from("debt_transfers")
      .insert({
        group_id: createdGroupId,
        middle_user_id: shyam.userId,
        creditor_id: ram.userId,
        new_debtor_id: prem.userId,
        amount: 20,
        note: "Test Auto Settle transfer",
      })
      .select("*")
      .single();
    if (dtErr || !transfer) throw new Error(`Shyam debt_transfer insert failed: ${dtErr?.message}`);

    // Mirror app notification dispatch for Ram & Prem
    const { error: nErr } = await shyam.sb.from("notifications").insert([
      {
        recipient_id: ram.userId,
        sender_id: shyam.userId,
        type: "debt_transfer",
        status: "pending",
        group_id: createdGroupId,
        amount: 20,
        message: `transferred ₹20.00 payment to Prem → Prem now owes you ₹20.00 in "${GROUP_NAME}"`,
      },
      {
        recipient_id: prem.userId,
        sender_id: shyam.userId,
        type: "debt_transfer",
        status: "pending",
        group_id: createdGroupId,
        amount: 20,
        message: `transferred ₹20.00 of debt to you → you now owe Ram ₹20.00 in "${GROUP_NAME}"`,
      },
    ]);
    if (nErr) throw new Error(`Insert debt_transfer notifications failed: ${nErr.message}`);
    logStep(
      "Step 3: Execute debt transfer as Shyam",
      "PASS",
      `transferId=${transfer.id} (RLS allowed)`,
    );

    // Step 4: Verify Final Balances, Visibility & Notifications
    const after = await getGroupBalanceState(admin, createdGroupId);
    const shyamToRam = after.owed(shyam.userId, ram.userId);
    const premToShyam = after.owed(prem.userId, shyam.userId);
    const premToRam = after.owed(prem.userId, ram.userId);

    assert(shyamToRam === 0, `Expected Shyam->Ram=0, got ${shyamToRam}`);
    assert(premToShyam === 0, `Expected Prem->Shyam=0, got ${premToShyam}`);
    assert(premToRam === 20, `Expected Prem->Ram=20, got ${premToRam}`);

    // Verify all 3 users can READ the transfer entry via RLS
    for (const u of [ram, shyam, prem]) {
      const { data: seen, error: seenErr } = await u.sb
        .from("debt_transfers")
        .select("*")
        .eq("group_id", createdGroupId);
      if (seenErr) throw new Error(`${u.fullName} read debt_transfers failed: ${seenErr.message}`);
      assert(
        (seen ?? []).some((t) => t.id === transfer.id),
        `${u.fullName} could not see transfer ${transfer.id}`,
      );
    }

    // Verify Ram & Prem each received a debt_transfer notification
    for (const u of [ram, prem]) {
      const { data: notifs, error: nfErr } = await u.sb
        .from("notifications")
        .select("*")
        .eq("recipient_id", u.userId)
        .eq("group_id", createdGroupId)
        .eq("type", "debt_transfer");
      if (nfErr) throw new Error(`${u.fullName} read notifications failed: ${nfErr.message}`);
      assert(
        (notifs ?? []).length === 1,
        `Expected 1 debt_transfer notification for ${u.fullName}, got ${notifs?.length ?? 0}`,
      );
    }

    logStep(
      "Step 4: Verify balances, feed visibility & notifications",
      "PASS",
      "Shyam->Ram=₹0, Prem->Shyam=₹0, Prem->Ram=₹20; all 3 see transfer; Ram & Prem notified",
    );
  } catch (err) {
    failed = true;
    logStep("Test execution", "FAIL", err instanceof Error ? err.message : String(err));
  } finally {
    // Step 5: Always clean up temporary group & dummy users
    try {
      if (createdGroupId) {
        await admin.from("groups").delete().eq("id", createdGroupId);
      }
      for (const uid of createdUserIds) {
        await admin.auth.admin.deleteUser(uid);
      }
      logStep(
        "Step 5: Cleanup",
        "PASS",
        `Deleted group=${createdGroupId ?? "none"} and ${createdUserIds.length} dummy user(s)`,
      );
    } catch (cleanErr) {
      failed = true;
      logStep(
        "Step 5: Cleanup",
        "FAIL",
        cleanErr instanceof Error ? cleanErr.message : String(cleanErr),
      );
    }
  }

  if (failed) process.exit(1);
  console.log("\n🎉 All Manual Debt Transfer E2E tests passed and database is clean!");
}

main();
