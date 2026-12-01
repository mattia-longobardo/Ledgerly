/**
 * `node /app/worker.mjs --link-investment-legs`: once after the release of PERS-651, every deposit
 * and withdrawal of a synced service of Investments gets its leg in the accounts, paired with the
 * bank's movement by the rules of the giroconti. Since PERS-821 a fund's voluntary contributions are
 * the movements into its account: the register follows them, and the account's balance counts them
 * (migration 0088 made the legs of before its own movements). It prints the counts and nothing else;
 * run again, it changes nothing. The exit code is 1 when a person failed.
 */
import { rebuildDerivedBalances } from "@ledgerly/domain/accounts";
import { syncFundContributions, valuationAccountIds } from "@ledgerly/domain/funds";
import { linkAllCashLegs } from "@ledgerly/domain/investments";
import { forEachUser } from "@ledgerly/domain/users";

export async function linkInvestmentLegs(): Promise<number> {
  let changed = 0;
  const counts = await forEachUser("link-investment-legs", async (_person, ctx) => {
    changed += await linkAllCashLegs(ctx);
    const fundAccounts = [...(await valuationAccountIds(ctx))];
    if (fundAccounts.length > 0) {
      // Also runs the sync of the funds (`refreshValues`), after the balances it reads from.
      await rebuildDerivedBalances(ctx, fundAccounts, { manualChanged: true });
    }
    changed += await syncFundContributions(ctx);
  });
  console.log({ ...counts, changed });
  return counts.failed === 0 ? 0 : 1;
}
