import { useCallback, useEffect, useState } from "react";
import { db, clearMonthlyCache, seedDatabase, type Account, type BudgetItem, type Category, type Debt, type DebtPayment, type RecurringRule, type SavingsGoal, type Transaction } from "../db";
import { getSnapshotInfo, type SnapshotInfo } from "../backup";
import { sortCategories } from "../categoryRules";

export interface FinanceDataState {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  budgetItems: BudgetItem[];
  rules: RecurringRule[];
  goals: SavingsGoal[];
  debts: Debt[];
  debtPayments: DebtPayment[];
  snapshot: SnapshotInfo | null;
  loaded: boolean;
  revision: number;
}

/** Mengelola pemuatan awal database lokal, seeding, dan sinkronisasi ulang saat tab kembali aktif. */
export function useFinanceData() {
  const [state, setState] = useState<FinanceDataState>({
    accounts: [],
    categories: [],
    transactions: [],
    budgetItems: [],
    rules: [],
    goals: [],
    debts: [],
    debtPayments: [],
    snapshot: null,
    loaded: false,
    revision: 0
  });

  const refresh = useCallback(async (): Promise<Account[]> => {
    const [accounts, rawCats, transactions, budgetItems, rules, goals, debts, debtPayments, snapshot] = await Promise.all([
      db.accounts.toArray(),
      db.categories.toArray(),
      db.transactions.orderBy("date").reverse().toArray(),
      db.budgetItems.toArray(),
      db.recurringRules.toArray(),
      db.savingsGoals.toArray(),
      db.debts.toArray(),
      db.debtPayments.toArray(),
      getSnapshotInfo()
    ]);
    clearMonthlyCache();
    setState(prev => ({
      accounts,
      categories: sortCategories(rawCats),
      transactions,
      budgetItems,
      rules,
      goals,
      debts,
      debtPayments,
      snapshot,
      loaded: true,
      revision: prev.revision + 1
    }));
    return accounts;
  }, []);

  useEffect(() => {
    void seedDatabase().then(refresh);
  }, [refresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  return { ...state, refresh };
}
