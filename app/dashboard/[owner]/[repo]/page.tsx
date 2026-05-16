import { newPgDatabase } from "../../../../src/db/pg";
import { getFindings, getAccountBilling } from "../../../../src/db/repositories";
import { entitlementFor } from "../../../../src/billing/entitlement";
import { buildDashboardModel } from "../../../../src/web/findingsView";

export default async function Dashboard({
  params,
}: {
  params: { owner: string; repo: string };
}) {
  const db = newPgDatabase(process.env.DATABASE_URL ?? "");
  const full = `${params.owner}/${params.repo}`;
  const findings = await getFindings(db, full);
  // Deploy wiring resolves installationId from the authenticated GitHub session.
  const installationId = Number(process.env.DEMO_INSTALLATION_ID ?? "0");
  const billing = await getAccountBilling(db, installationId);
  const entitlement = entitlementFor(
    billing ?? { subscriptionStatus: "none", trialEnd: null },
    new Date(),
  );
  const model = buildDashboardModel(findings, entitlement);

  return (
    <main style={{ maxWidth: 760, margin: "3rem auto", fontFamily: "system-ui" }}>
      <h1>{full}</h1>
      {model.findingCount === 0 ? (
        <p>No data yet — CIscope is still backfilling your workflow history.</p>
      ) : model.locked ? (
        <section>
          <p>
            {model.findingCount} cost issues found. Biggest single source:{" "}
            <strong>${model.teaserDollars}</strong> ({model.topDetector}).
          </p>
          <p>Start your trial to see every issue and its fix.</p>
        </section>
      ) : (
        <ul>
          {model.items.map((it) => (
            <li key={it.detector}>
              <strong>${it.wastedDollars}</strong> / {it.wastedMinutes} min —{" "}
              {it.detector}
              <br />
              <code>{it.fix}</code>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
