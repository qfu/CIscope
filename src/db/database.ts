export interface QueryResult {
  rows: any[];
}

export interface Database {
  query(sql: string, params?: unknown[]): Promise<QueryResult>;
  exec(sql: string): Promise<void>;
}
