export interface QueryResultLike<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number | null;
}

export interface QueryRunner {
  query<T = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResultLike<T>>;
}

export interface DbClient extends QueryRunner {
  release(): void;
}

export interface DbPool extends QueryRunner {
  connect(): Promise<DbClient>;
  end(): Promise<void>;
}
