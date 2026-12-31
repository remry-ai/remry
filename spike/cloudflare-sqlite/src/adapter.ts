// A Prisma driver adapter for the SQLite database of a Cloudflare Durable Object
// (ctx.storage.sql). Modelled on @prisma/adapter-d1: DO SQL returns no declared
// column types either, so they're inferred from the values.
//
// - sql.exec is synchronous; the async methods just wrap it.
// - sql.exec refuses BEGIN/COMMIT/SAVEPOINT, so a Prisma transaction runs inside
//   ctx.storage.transaction(), held open until Prisma commits or rolls back.
// - A DO handles other requests while this one awaits, so a lock keeps them out of
//   an open transaction (as @prisma/adapter-libsql does with its mutex).

import {
  ColumnTypeEnum,
  DriverAdapterError,
  type ArgType,
  type ColumnType,
  type IsolationLevel,
  type SqlDriverAdapter,
  type SqlDriverAdapterFactory,
  type SqlQuery,
  type SqlResultSet,
  type Transaction,
  type TransactionOptions
} from '@prisma/driver-adapter-utils';

const ADAPTER_NAME = 'remry-durable-sqlite';

// ----- A minimal async lock -----

class Lock {
  #tail: Promise<void> = Promise.resolve();
  acquire = async (): Promise<() => void> => {
    let release!: () => void;
    const next = new Promise<void>((resolve) => (release = resolve));
    const previous = this.#tail;
    this.#tail = previous.then(() => next);
    await previous;
    return release;
  };
}

// ----- Type inference (from @prisma/adapter-d1's conversion.ts) -----

const isoDate =
  /^(\d{4}-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d:[0-5]\d(\.\d+)?([+-][0-2]\d:[0-5]\d|Z))$|^(\d{4}-[01]\d-[0-3]\dT[0-2]\d:[0-5]\d([+-][0-2]\d:[0-5]\d|Z))$/;
const sqliteDate = /^\d{4}-[0-1]\d-[0-3]\d [0-2]\d:[0-5]\d:[0-5]\d$/;

const inferColumnType = (value: unknown): ColumnType => {
  if (typeof value === 'string') return isoDate.test(value) || sqliteDate.test(value) ? ColumnTypeEnum.DateTime : ColumnTypeEnum.Text;
  if (typeof value === 'number') return ColumnTypeEnum.UnknownNumber;
  if (value instanceof ArrayBuffer) return ColumnTypeEnum.Bytes;
  throw new Error(`unexpected value of type ${typeof value}`);
};

const columnTypesOf = (columnCount: number, rows: readonly (readonly unknown[])[]): ColumnType[] => {
  const types: ColumnType[] = [];
  for (let c = 0; c < columnCount; c++) {
    for (const row of rows) {
      const value = row[c];
      if (value === null) continue;
      const inferred = inferColumnType(value);
      if (types[c] === undefined || inferred === ColumnTypeEnum.Text) types[c] = inferred;
      if (inferred !== ColumnTypeEnum.UnknownNumber) break;
    }
    if (types[c] === undefined) types[c] = ColumnTypeEnum.Int32;
  }
  return types;
};

const mapRow = (row: unknown[], types: readonly ColumnType[]): unknown[] =>
  row.map((value, i) => {
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (typeof value === 'number' && (types[i] === ColumnTypeEnum.Int32 || types[i] === ColumnTypeEnum.Int64) && !Number.isInteger(value)) {
      return Math.trunc(value);
    }
    if (typeof value === 'number' && types[i] === ColumnTypeEnum.Text) return value.toString();
    return value;
  });

const base64ToBytes = (s: string): Uint8Array => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

const mapArg = (arg: unknown, argType: ArgType | undefined): SqlStorageValue => {
  if (arg === null || arg === undefined) return null;
  const scalar = argType?.scalarType;
  if (typeof arg === 'bigint' || scalar === 'bigint') {
    const n = Number.parseInt(`${arg as string}`);
    if (!Number.isSafeInteger(n)) throw new Error(`Invalid Int64-encoded value received: ${String(arg)}`);
    return n;
  }
  if (typeof arg === 'string' && scalar === 'int') return Number.parseInt(arg);
  if (typeof arg === 'string' && (scalar === 'float' || scalar === 'decimal')) return Number.parseFloat(arg);
  if (arg === true) return 1;
  if (arg === false) return 0;
  let value: unknown = arg;
  if (typeof value === 'string' && scalar === 'datetime') value = new Date(value);
  if (value instanceof Date) return value.toISOString().replace('Z', '+00:00');
  if (typeof value === 'string' && scalar === 'bytes') return base64ToBytes(value).buffer as ArrayBuffer;
  if (value instanceof Uint8Array) return value.slice().buffer as ArrayBuffer;
  if (typeof value === 'string' || typeof value === 'number' || value instanceof ArrayBuffer) return value;
  return JSON.stringify(value);
};

// ----- Errors (from @prisma/adapter-d1's errors.ts) -----

const fieldsOf = (message: string): string[] | undefined =>
  message
    .split(': ')
    .at(1)
    ?.split(':')[0]
    ?.split(', ')
    .map((f) => f.split('.').pop() ?? f);

const toDriverError = (error: unknown): DriverAdapterError => {
  const message = error instanceof Error ? error.message : String(error);
  if (/UNIQUE constraint failed|PRIMARY KEY constraint failed/.test(message)) {
    const fields = fieldsOf(message.slice(message.indexOf('constraint failed')));
    return new DriverAdapterError({ kind: 'UniqueConstraintViolation', constraint: fields ? { fields } : undefined, originalMessage: message });
  }
  if (message.includes('NOT NULL constraint failed')) {
    const fields = fieldsOf(message.slice(message.indexOf('constraint failed')));
    return new DriverAdapterError({ kind: 'NullConstraintViolation', constraint: fields ? { fields } : undefined, originalMessage: message });
  }
  if (message.includes('FOREIGN KEY constraint failed')) {
    return new DriverAdapterError({ kind: 'ForeignKeyConstraintViolation', constraint: { foreignKey: {} }, originalMessage: message });
  }
  return new DriverAdapterError({ kind: 'sqlite', extendedCode: 1, message, originalMessage: message });
};

// ----- Queries -----

class DurableSqlQueryable {
  readonly provider = 'sqlite' as const;
  readonly adapterName = ADAPTER_NAME;

  constructor(
    protected readonly storage: DurableObjectStorage,
    /** Taken around each statement outside a transaction. Null inside one, which already holds it. */
    protected readonly lock: Lock | null
  ) {}

  queryRaw = async (query: SqlQuery): Promise<SqlResultSet> => {
    const release = await this.lock?.acquire();
    try {
      const cursor = this.storage.sql.exec(query.sql, ...query.args.map((a, i) => mapArg(a, query.argTypes[i])));
      const rows = cursor.raw().toArray() as unknown[][];
      const columnNames = cursor.columnNames;
      const columnTypes = columnTypesOf(columnNames.length, rows);
      return { columnNames, columnTypes, rows: rows.map((r) => mapRow(r, columnTypes)) };
    } catch (error) {
      throw toDriverError(error);
    } finally {
      release?.();
    }
  };

  executeRaw = async (query: SqlQuery): Promise<number> => {
    const release = await this.lock?.acquire();
    try {
      this.storage.sql.exec(query.sql, ...query.args.map((a, i) => mapArg(a, query.argTypes[i]))).toArray();
      // rowsWritten counts index and trigger writes too; changes() counts rows the statement changed.
      return Number(this.storage.sql.exec('SELECT changes() AS n').one()['n']);
    } catch (error) {
      throw toDriverError(error);
    } finally {
      release?.();
    }
  };
}

class RollbackSignal extends Error {}

class DurableSqlTransaction extends DurableSqlQueryable implements Transaction {
  readonly options: TransactionOptions = { usePhantomQuery: true };

  constructor(
    storage: DurableObjectStorage,
    private readonly finish: (commit: boolean) => Promise<void>
  ) {
    super(storage, null);
  }

  commit = (): Promise<void> => this.finish(true);
  rollback = (): Promise<void> => this.finish(false);
}

class PrismaDurableSqlite extends DurableSqlQueryable implements SqlDriverAdapter {
  constructor(storage: DurableObjectStorage) {
    super(storage, new Lock());
  }

  executeScript = async (script: string): Promise<void> => {
    const release = await this.lock!.acquire();
    try {
      this.storage.sql.exec(script);
    } catch (error) {
      throw toDriverError(error);
    } finally {
      release();
    }
  };

  startTransaction = async (isolationLevel?: IsolationLevel): Promise<Transaction> => {
    if (isolationLevel && isolationLevel !== 'SERIALIZABLE') {
      throw new DriverAdapterError({ kind: 'InvalidIsolationLevel', level: isolationLevel });
    }
    const release = await this.lock!.acquire();
    let settle!: (commit: boolean) => void;
    const outcome = new Promise<boolean>((resolve) => (settle = resolve));
    let entered!: () => void;
    const started = new Promise<void>((resolve) => (entered = resolve));
    const done = this.storage
      .transaction(async () => {
        entered();
        if (!(await outcome)) throw new RollbackSignal('rollback');
      })
      .catch((error: unknown) => {
        if (!(error instanceof RollbackSignal)) throw error;
      })
      .finally(release);
    await started;
    return new DurableSqlTransaction(this.storage, async (commit) => {
      settle(commit);
      await done;
    });
  };

  dispose = (): Promise<void> => Promise.resolve();
}

/** Pass to `new PrismaClient({ adapter })`. */
export class PrismaDurableSqliteFactory implements SqlDriverAdapterFactory {
  readonly provider = 'sqlite' as const;
  readonly adapterName = ADAPTER_NAME;
  constructor(private readonly storage: DurableObjectStorage) {}
  connect = (): Promise<SqlDriverAdapter> => Promise.resolve(new PrismaDurableSqlite(this.storage));
}
