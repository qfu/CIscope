import type { Database } from "../db/database";

export async function repoBelongsToInstallation(
  db: Database,
  installationId: number,
  repoFullName: string,
): Promise<boolean> {
  const res = await db.query(
    `select 1 from repos where full_name = $1 and installation_id = $2`,
    [repoFullName, installationId],
  );
  return res.rows.length > 0;
}
