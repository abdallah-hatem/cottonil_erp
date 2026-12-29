import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as ts from 'typescript';

/*
 * Every query stays in one company (§5). This reads the source as a syntax tree: a Prisma call on a
 * table with a `tenantId` must name the caller's `tenantId` in its `where` (a create, in its
 * `data`), and raw SQL that names such a table must name `"tenantId"` too. Whatever it cannot read
 * (arguments built elsewhere, a delegate behind a function) counts as a violation. Queries that
 * cross companies on purpose are listed below, one by one, with the reason; an entry that no longer
 * matches fails too.
 */

const SRC = __dirname;
const SCHEMA = readFileSync(join(SRC, '..', 'prisma', 'schema.prisma'), 'utf8');

const AUTH = 'core/auth/auth.repository.ts';
const SCANS = 'modules/hr/scans/scans.repository.ts';
const USERS = 'core/admin/users.repository.ts';
const COMPANIES = 'core/admin/companies.repository.ts';
const everyCompany = 'a super admin keeps the users of every company';
/** `file: table.method` → how many such calls, and why they may cross companies. */
const allowed: Record<string, [count: number, reason: string]> = {
  [`${AUTH}: user.findUnique`]: [1, 'sign-in finds the user, and so the company, by email'],
  [`${AUTH}: user.findUniqueOrThrow`]: [1, 'the caller’s own password'],
  [`${AUTH}: user.updateMany`]: [1, 'the caller’s own password'],
  [`${AUTH}: session.findUnique`]: [3, 'a session is found by the secret in its cookie'],
  [`${AUTH}: session.findUniqueOrThrow`]: [1, 'the session just renewed, by its new secret'],
  [`${AUTH}: session.updateMany`]: [2, 'renewal by secret; a super admin entering a company'],
  [`${AUTH}: session.deleteMany`]: [3, 'sign-out, a changed password, and expired sessions'],
  [`${SCANS}: scan.findUnique`]: [1, 'the owner and company are compared on the next line'],
  [`${SCANS}: scan.deleteMany`]: [1, 'expired scans of every company are purged'],
  [`${USERS}: user.count`]: [1, everyCompany],
  [`${USERS}: user.findMany`]: [1, everyCompany],
  [`${USERS}: user.findUnique`]: [2, everyCompany],
  [`${USERS}: user.create`]: [1, 'in the company the super admin chose'],
  [`${USERS}: user.update`]: [2, everyCompany],
  [`${USERS}: session.deleteMany`]: [2, 'a user loses every session, whatever company it is in'],
  [`${COMPANIES}: relation users`]: [1, 'how many users each company has'],
};

const FILTERED =
  'findUnique findUniqueOrThrow findFirst findFirstOrThrow findMany count aggregate groupBy ' +
  'update updateMany updateManyAndReturn delete deleteMany upsert';
const CREATES = 'create createMany createManyAndReturn upsert';
const methods = new Set(`${FILTERED} ${CREATES}`.split(' '));
/** Names other objects have too (a service's `create`, a hash's `update`). */
const common = new Set(['create', 'update', 'delete', 'count']);

interface Tables {
  /** Delegate (`payItemType`) of every table with a `tenantId`. */
  scoped: Set<string>;
  unscoped: Set<string>;
  /** List relations of a company and of a user: they lead to rows of any company. */
  wide: Set<string>;
}

function readTables(schema: string): Tables {
  const tables: Tables = { scoped: new Set(), unscoped: new Set(), wide: new Set() };
  for (const [, name, body] of schema.matchAll(/^model (\w+) \{\n([\s\S]*?)^\}/gm)) {
    const delegate = name[0].toLowerCase() + name.slice(1);
    const scoped = /^\s+tenantId\s+String\s/m.test(body);
    (scoped ? tables.scoped : tables.unscoped).add(delegate);
    if (name !== 'Tenant' && name !== 'User') continue;
    for (const [, field] of body.matchAll(/^\s+(\w+)\s+[A-Z]\w*\[\]\s*$/gm))
      if (field !== 'permissions') tables.wide.add(field);
  }
  return tables;
}

const nameOf = (node: ts.ObjectLiteralElementLike) =>
  node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
    ? node.name.text
    : undefined;

/** The value of the `const` an identifier names, in the nearest block around it. */
function constant(id: ts.Identifier): ts.Expression | undefined {
  for (let scope: ts.Node = id; scope; scope = scope.parent) {
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
    for (const statement of scope.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      const list = statement.declarationList;
      const found = list.declarations.find(
        (d) => ts.isIdentifier(d.name) && d.name.text === id.text,
      );
      if (found) return list.flags & ts.NodeFlags.Const ? found.initializer : undefined;
    }
  }
  return undefined;
}

/** `tenantId`, `actor.tenantId`: the caller's, by name. Any other value has to be listed. */
const isTenant = (value: ts.Expression) =>
  (ts.isIdentifier(value) && value.text === 'tenantId') ||
  (ts.isPropertyAccessExpression(value) && value.name.text === 'tenantId');

/** Whether an object names the tenant for certain: itself, in a compound key or inside `AND`. */
function namesTenant(node: ts.Expression | undefined, writes = false): boolean {
  if (!node) return false;
  if (ts.isIdentifier(node)) return namesTenant(constant(node), writes);
  if (!ts.isObjectLiteralExpression(node)) return false;
  return node.properties.some((property, index) => {
    const name = nameOf(property);
    // In `data`, a later spread could put another tenant in its place.
    if (writes && node.properties.slice(index).some(ts.isSpreadAssignment)) return false;
    if (ts.isShorthandPropertyAssignment(property)) return name === 'tenantId';
    if (!ts.isPropertyAssignment(property)) return false;
    const value = property.initializer;
    if (name === 'tenantId') return isTenant(value);
    if (writes) return false;
    if (name === 'AND' && ts.isArrayLiteralExpression(value))
      return value.elements.some((element) => namesTenant(element));
    return !!name?.startsWith('tenantId_') && namesTenant(value);
  });
}

function argument(call: ts.CallExpression, key: string): ts.Expression | undefined {
  const [options] = call.arguments;
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  const found = options.properties.find((property) => nameOf(property) === key);
  if (found && ts.isShorthandPropertyAssignment(found)) return found.name;
  return found && ts.isPropertyAssignment(found) ? found.initializer : undefined;
}

/** The table a call is on: its delegate, `?` when it could be any, null when it is no query. */
function tableOf(call: ts.CallExpression, tables: Tables, repository: boolean): string | null {
  const callee = call.expression;
  if (!ts.isPropertyAccessExpression(callee) || !methods.has(callee.name.text)) return null;
  const on = callee.expression;
  if (ts.isPropertyAccessExpression(on)) {
    const name = on.name.text;
    if (tables.scoped.has(name) || tables.unscoped.has(name)) return name;
  }
  if (!repository) return null;
  if (!common.has(callee.name.text)) return '?';
  const helper = ts.isCallExpression(on) && ts.isPropertyAccessExpression(on.expression);
  return (helper && on.expression.expression.kind === ts.SyntaxKind.ThisKeyword) ||
    ts.isElementAccessExpression(on)
    ? '?'
    : null;
}

/** `file: table.method` for every query in `text` that may leave the caller's company. */
export function crossings(file: string, text: string, tables: Tables): string[] {
  const found: string[] = [];
  const repository = file.endsWith('.repository.ts');
  const names = [...tables.scoped].map((t) => t[0].toUpperCase() + t.slice(1)).join('|');
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const table = tableOf(node, tables, repository);
      if (table && !tables.unscoped.has(table)) {
        const method = (node.expression as ts.PropertyAccessExpression).name.text;
        const filtered =
          !FILTERED.split(' ').includes(method) || namesTenant(argument(node, 'where'));
        const data = argument(node, method === 'upsert' ? 'create' : 'data');
        const owned = !CREATES.split(' ').includes(method) || namesTenant(data, true);
        if (!filtered || !owned) found.push(`${file}: ${table}.${method}`);
      }
    }
    if (
      repository &&
      ts.isPropertyAssignment(node) &&
      tables.wide.has(nameOf(node) ?? '') &&
      !ts.isPropertyAccessExpression(node.initializer)
    )
      found.push(`${file}: relation ${nameOf(node)}`);
    if (ts.isTemplateLiteral(node) || ts.isStringLiteral(node)) {
      const sql = node.getText();
      const table = new RegExp(`\\b(?:FROM|JOIN|INTO|UPDATE)\\s+"?(${names})\\b`, 'i').exec(sql);
      if (table && !sql.includes('"tenantId"')) found.push(`${file}: SQL ${table[1]}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return found;
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('every query stays in one company (§5)', () => {
  const tables = readTables(SCHEMA);

  it('every table belongs to a company, except the companies', () => {
    expect([...tables.unscoped]).toEqual(['tenant']);
    expect([...tables.scoped]).toEqual(
      expect.arrayContaining(['user', 'session', 'scan', 'employee', 'department', 'audit']),
    );
    expect([...tables.wide]).toEqual(expect.arrayContaining(['users', 'employees', 'hires']));
  });

  it('no query crosses companies but the ones listed with a reason', () => {
    const counts: Record<string, number> = {};
    for (const path of files(SRC))
      for (const hit of crossings(relative(SRC, path), readFileSync(path, 'utf8'), tables))
        counts[hit] = (counts[hit] ?? 0) + 1;
    expect(counts).toEqual(
      Object.fromEntries(Object.entries(allowed).map(([query, [count]]) => [query, count])),
    );
  });

  const check = (code: string, file = 'modules/hr/x.repository.ts') =>
    crossings(
      file,
      `async function f(tx: any, tenantId: string, id: string, input: any) { ${code} }`,
      tables,
    ).map((hit) => hit.slice(file.length + 2));

  it.each([
    'tx.employee.findUnique({ where: { id, tenantId } });',
    'tx.employee.findMany({ where: { AND: [{ tenantId }, input] } });',
    'const where = { tenantId: input.tenantId, ...input }; tx.employee.count({ where });',
    'tx.employee.findUnique({ where: { tenantId_nationalId: { tenantId, nationalId: id } } });',
    'tx.department.create({ data: { ...input, tenantId } });',
    'this.list(tx).findMany({ where: { tenantId } });',
    'tx.tenant.findUnique({ where: { id } });',
    'createHash("sha256").update("x"); this.departments.create(input);',
    'tx.$queryRaw`SELECT 1 FROM "Employee" WHERE "tenantId" = ${tenantId}`;',
  ])('passes %s', (code) => expect(check(code)).toEqual([]));

  it.each([
    ['tx.employee.findUnique({ where: { id } });', 'employee.findUnique'],
    ['tx.employee.findMany();', 'employee.findMany'],
    ['tx.employee.findMany({ where: { OR: [{ tenantId }, { id }] } });', 'employee.findMany'],
    ['tx.employee.findMany({ where: { NOT: { tenantId } } });', 'employee.findMany'],
    ['tx.employee.findMany({ where: { tenantId: undefined } });', 'employee.findMany'],
    ['tx.employee.findMany({ where: { tenantId: input.companyId } });', 'employee.findMany'],
    ['tx.employee.findMany({ where: { ...input } });', 'employee.findMany'],
    ['tx.employee.findMany({ where: input });', 'employee.findMany'],
    ['let where = { tenantId }; tx.employee.findMany({ where });', 'employee.findMany'],
    ['tx.employee.findMany(input);', 'employee.findMany'],
    ['tx.employee.update({ where: { id }, data: { tenantId } });', 'employee.update'],
    ['tx.department.create({ data: { tenantId, ...input } });', 'department.create'],
    ['tx.department.createMany({ data: input });', 'department.createMany'],
    [
      'tx.department.upsert({ where: { id, tenantId }, create: input, update: {} });',
      'department.upsert',
    ],
    ['this.list(tx).update({ where: { id }, data: {} });', '?.update'],
    ['tx[input].delete({ where: { id } });', '?.delete'],
    ['const people = tx.employee; people.findMany({});', '?.findMany'],
    ['tx.tenant.findMany({ select: { employees: true } });', 'relation employees'],
    ['tx.user.findMany({ where: { tenantId }, select: { hires: true } });', 'relation hires'],
    ['tx.$queryRaw`SELECT 1 FROM "Employee"`;', 'SQL Employee'],
  ])('reports %s', (code, hit) => expect(check(code)).toEqual([hit]));

  it('looks outside repositories too', () => {
    expect(check('db.employee.findMany({});', 'common/x.ts')).toEqual(['employee.findMany']);
  });
});
