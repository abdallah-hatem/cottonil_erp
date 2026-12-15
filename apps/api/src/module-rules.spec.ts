import 'reflect-metadata';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MODULE_METADATA } from '@nestjs/common/constants';

const SRC = __dirname;
const SCHEMA = join(SRC, '..', 'prisma', 'schema.prisma');

const WRITE_METHODS =
  'create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany';
const NESTED_WRITES =
  'create|createMany|connectOrCreate|update|updateMany|upsert|delete|deleteMany';

type Owners = {
  models: Map<string, string>;
  tables: Map<string, string>;
  modelTables: Map<string, string>;
  relations: Map<string, Set<string>>;
};

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return tsFiles(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

const delegate = (model: string) => model[0].toLowerCase() + model.slice(1);

/**
 * Model delegate (`employeeContract`) and table (`employee_contracts`) → owning section; and each
 * relation field's name → the delegates it can point at (for nested writes).
 */
export function schemaOwners(schema: string): Owners {
  const models = new Map<string, string>();
  const tables = new Map<string, string>();
  const modelTables = new Map<string, string>();
  const fields: [string, string][] = [];
  let section = '';
  let model = '';
  for (const line of schema.split('\n')) {
    const header = /^\/\/ ── ([\w-]+)/.exec(line);
    if (header) section = header[1];
    const start = /^model (\w+) \{/.exec(line);
    if (start) {
      model = start[1];
      if (!section) throw new Error('Missing owner before model ' + model);
      models.set(delegate(model), section);
    }
    if (/^\}/.test(line) && model) {
      const key = delegate(model);
      const table = modelTables.get(key) ?? model;
      tables.set(table, section);
      modelTables.set(key, table);
      model = '';
      section = '';
    }
    const map = /@@map\("(\w+)"\)/.exec(line);
    if (map && model) {
      modelTables.set(delegate(model), map[1]);
    }
    const field = /^\s+(\w+)\s+([A-Z]\w*)(\[\])?\??(\s|$)/.exec(line);
    if (field && model) fields.push([field[1], field[2]]);
  }
  const relations = new Map<string, Set<string>>();
  for (const [name, type] of fields) {
    if (!models.has(delegate(type))) continue;
    relations.set(name, new Set([...(relations.get(name) ?? []), delegate(type)]));
  }
  return { models, tables, modelTables, relations };
}

/** The module a file under src/ belongs to for table ownership, or null (common, database, …). */
export function ownerOfFile(rel: string): string | null {
  return /^modules\/([^/]+)\//.exec(rel)?.[1] ?? (rel.startsWith('core/') ? 'core' : null);
}

/** `file: what` for every write in `text` to a model or table `area` doesn't own. */
export function foreignWrites(rel: string, text: string, owners: Owners): string[] {
  const area = ownerOfFile(rel);

  const mayWrite = (owner: string) => area === owner;
  const whose = (owner: string) =>
    `${owner}'s table${area ? '' : ', written outside every module'}`;
  const out: string[] = [];
  for (const m of text.matchAll(new RegExp(`\\.(\\w+)\\s*\\.\\s*(${WRITE_METHODS})\\s*\\(`, 'g'))) {
    const owner = owners.models.get(m[1]);
    if (owner && !mayWrite(owner)) out.push(`${rel}: ${m[1]}.${m[2]} (${whose(owner)})`);
  }
  for (const m of text.matchAll(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?(\w+)"?/gi)) {
    const owner = owners.tables.get(m[2]);
    if (owner && !mayWrite(owner))
      out.push(`${rel}: ${m[1].toUpperCase()} ${m[2]} (${whose(owner)})`);
  }
  // Nested writes: `<relation>: { create: … }` writes the relation's model. A field name several
  // models use counts as foreign only when none of its models is this file's.
  for (const m of text.matchAll(
    new RegExp(`\\b(\\w+)\\s*:\\s*\\{\\s*(${NESTED_WRITES})\\s*:`, 'g'),
  )) {
    const targets = [...(owners.relations.get(m[1]) ?? [])];
    if (!targets.length || targets.some((t) => mayWrite(owners.models.get(t)!))) continue;
    out.push(
      `${rel}: ${m[1]}: { ${m[2]} } (${whose(owners.models.get(targets[0])!)}: ${targets.join(', ')})`,
    );
  }
  // A BaseRepository subclass writes the model it names.
  if (/extends BaseRepository\b/.test(text)) {
    for (const m of text.matchAll(/super\(\s*[\w.]+\s*,\s*['"](\w+)['"]/g)) {
      const owner = owners.models.get(m[1]);
      if (owner && !mayWrite(owner))
        out.push(`${rel}: BaseRepository of ${m[1]} (${whose(owner)})`);
    }
  }
  return out;
}

describe('module walls: repositories stay home, and only the owner writes its tables (D10, D11)', () => {
  const owners = schemaOwners(readFileSync(SCHEMA, 'utf8'));
  const files = tsFiles(SRC);

  it('reads every model’s owner from the schema sections', () => {
    const areas = [
      'core',
      ...readdirSync(join(SRC, 'modules'), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
    ];
    for (const owner of owners.models.values()) expect(areas).toContain(owner);
    expect(owners.tables.size).toBe(owners.models.size);
    expect(owners.models.get('session')).toBe('core');
    expect(owners.models.get('user')).toBe('core');
    expect(owners.models.get('scan')).toBe('hr');
    expect(owners.models.get('employee')).toBe('hr');
    expect(owners.tables.get('Audit')).toBe('core');
  });

  it('D11 — no module writes another module’s table', () => {
    const writes = files.flatMap((f) =>
      foreignWrites(relative(SRC, f), readFileSync(f, 'utf8'), owners),
    );
    expect(writes).toEqual([]);
  });

  it('D10 — no @Module exports a repository', () => {
    const exported = files
      .filter((f) => /^(modules|core)\//.test(relative(SRC, f)) && f.endsWith('.module.ts'))
      .flatMap((f) => {
        const mod = require(f) as Record<string, unknown>;
        return Object.values(mod).flatMap((value) => {
          if (typeof value !== 'function') return [];
          const list = (Reflect.getMetadata(MODULE_METADATA.EXPORTS, value) ?? []) as unknown[];
          return list
            .flatMap((x) => {
              const tokens = typeof x === 'object' && x !== null ? Object.values(x) : [x];
              return tokens.map((token) =>
                typeof token === 'function' ? token.name : String(token),
              );
            })
            .filter((name) => /Repository$/.test(name))
            .map((name) => `${relative(SRC, f)}: ${name}`);
        });
      });
    expect(exported).toEqual([]);
  });

  it('D10 — no front door (index.ts of a module or core area) names a repository', () => {
    const named = files
      .filter((f) => /^(modules|core)\/.+\/index\.ts$/.test(relative(SRC, f)))
      .filter((f) => /Repository\b|\/repositories\/|\.repository['"]/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(SRC, f));
    expect(named).toEqual([]);
  });

  it('the scan itself: catches a foreign write by the client and by raw SQL, passes the owner’s own', () => {
    const fixture = schemaOwners(
      [
        '// ── core ──',
        'model AuditEntry {',
        '  @@map("audit_entries")',
        '}',
        '// ── hr ──',
        'model Employee {',
        '  @@map("employees")',
        '}',
      ].join('\n'),
    );
    const text = [
      'await this.db.employee.update({ where: { id } });',
      'await tx.auditEntry.create({ data });',
      'await this.db.$executeRaw`UPDATE audit_entries SET x = 1`;',
      'await this.db.auditEntry.findMany({});',
    ].join('\n');
    expect(foreignWrites('modules/hr/x/repositories/x.repository.ts', text, fixture)).toEqual([
      "modules/hr/x/repositories/x.repository.ts: auditEntry.create (core's table)",
      "modules/hr/x/repositories/x.repository.ts: UPDATE audit_entries (core's table)",
    ]);
    expect(foreignWrites('core/audit/repositories/a.repository.ts', text, fixture)).toEqual([
      "core/audit/repositories/a.repository.ts: employee.update (hr's table)",
    ]);
    // Shared code has no table ownership.
    expect(foreignWrites('common/utils/x.ts', text, fixture)).toEqual([
      "common/utils/x.ts: employee.update (hr's table, written outside every module)",
      "common/utils/x.ts: auditEntry.create (core's table, written outside every module)",
      "common/utils/x.ts: UPDATE audit_entries (core's table, written outside every module)",
    ]);
  });

  it('the scan itself: nested writes and BaseRepository subclasses', () => {
    const fixture = schemaOwners(
      [
        '// ── core ──',
        'model AuditEntry {',
        '  employee   Employee? @relation(fields: [employeeId], references: [id])',
        '  @@map("audit_entries")',
        '}',
        '// ── hr ──',
        'model Employee {',
        '  auditEntries AuditEntry[]',
        '  photos       Photo[]',
        '  @@map("employees")',
        '}',
        '// ── hr ──',
        'model Photo {',
        '  @@map("photos")',
        '}',
      ].join('\n'),
    );
    expect(fixture.relations.get('auditEntries')).toEqual(new Set(['auditEntry']));
    const nested =
      'await this.db.employee.update({ where: { id }, data: { auditEntries: { create: [x] }, photos: { deleteMany: {} } } });';
    expect(foreignWrites('modules/hr/x.repository.ts', nested, fixture)).toEqual([
      "modules/hr/x.repository.ts: auditEntries: { create } (core's table: auditEntry)",
    ]);
    const base =
      "export class R extends BaseRepository<A, B, C> {\n  constructor(db: DatabaseService) {\n    super(db, 'auditEntry');\n  }\n}";
    expect(foreignWrites('modules/hr/r.repository.ts', base, fixture)).toEqual([
      "modules/hr/r.repository.ts: BaseRepository of auditEntry (core's table)",
    ]);
    expect(foreignWrites('core/audit/r.repository.ts', base, fixture)).toEqual([]);
  });
  it('checks default Prisma table names as well as @@map names', () => {
    expect(
      foreignWrites('core/auth/x.repository.ts', 'UPDATE "Employee" SET x=1', owners),
    ).toHaveLength(1);
    expect(
      foreignWrites('modules/hr/x.repository.ts', 'UPDATE "Employee" SET x=1', owners),
    ).toEqual([]);
  });
});
