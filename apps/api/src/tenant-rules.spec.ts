import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as ts from 'typescript';

/*
 * Every query stays in one company (§5). This reads the source as a syntax tree: a Prisma call on a
 * table with a `tenantId` must name the caller's `tenantId` in its `where` (a create, in its
 * `data`), and an update may not move the row. Whatever it cannot read counts as a violation:
 * arguments built elsewhere, a table or client under another name, raw SQL on such a table, a
 * relation leading out of the company. Queries that cross companies on purpose are listed below, one
 * by one, with the reason; an entry that no longer matches fails too. It guards against a filter
 * that was forgotten, not against someone set on hiding one: that is for review.
 */

const SRC = __dirname;
const SCHEMA = readFileSync(join(SRC, '..', 'prisma', 'schema.prisma'), 'utf8');

const AUTH = 'core/auth/auth.repository.ts';
const SCANS = 'modules/hr/scans/scans.repository.ts';
const USERS = 'core/admin/users.repository.ts';
const COMPANIES = 'core/admin/companies.repository.ts';
const DEPARTMENTS = 'modules/hr/lists/departments.repository.ts';
const PAY_TYPES = 'modules/hr/lists/pay-item-types.repository.ts';
const LEVELS = 'modules/hr/levels/levels.repository.ts';
const VIOLATIONS = 'modules/hr/penalties/violations.repository.ts';
const INCENTIVE_TYPES = 'modules/hr/incentives/incentive-types.repository.ts';
const ATTENDANCE = 'modules/hr/attendance/attendance.repository.ts';
const PAYROLL = 'modules/payroll/payroll.repository.ts';
const DEVICES = 'modules/hr/devices/devices.repository.ts';
const everyCompany = 'a super admin keeps the users of every company';
/** `file: table.method` → how many such calls, and why they may cross companies. */
const allowed: Record<string, [count: number, reason: string]> = {
  [`${AUTH}: user.findUnique`]: [1, 'sign-in finds the user, and so the company, by email'],
  [`${AUTH}: user.findUniqueOrThrow`]: [1, 'the caller’s own password'],
  [`${AUTH}: user.updateMany`]: [
    3,
    'the caller themself: at sign-in, entering a company, changing a password',
  ],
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
  [`${USERS}: session.updateMany`]: [
    1,
    'someone no longer a super admin goes back to their company',
  ],
  [`${DEPARTMENTS}: department taken aside`]: [1, 'every query on it goes through `this.list`'],
  [`${PAY_TYPES}: payItemType taken aside`]: [1, 'every query on it goes through `this.list`'],
  [`${COMPANIES}: relation users`]: [1, 'how many users each company has'],
  [`${LEVELS}: employeeLevel taken aside`]: [1, 'every query on it goes through `this.list`'],
  [`${VIOLATIONS}: violation taken aside`]: [1, 'every query on it goes through `this.list`'],
  [`${INCENTIVE_TYPES}: incentiveType taken aside`]: [
    1,
    'every query on it goes through `this.list`',
  ],
  [`${ATTENDANCE}: attendanceMonth.createMany`]: [1, 'each row built above takes the tenantId'],
  [`${PAYROLL}: payrollLine.createMany`]: [1, 'each line built above takes the tenantId'],
  [`${DEVICES}: punch.createMany`]: [1, 'each punch built above takes the tenantId'],
  [`${DEVICES}: attendanceDevice.findUnique`]: [
    1,
    'a ZK machine names itself by its serial number alone, which finds its company',
  ],
  [`${DEVICES}: attendanceDevice.update`]: [
    1,
    'the machine just found, in its own company: when it was last seen',
  ],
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

/** Where `tenantId` comes from: the caller, never a request. Undeclared here, it is a parameter. */
function callers(id: ts.Identifier): boolean {
  for (let scope: ts.Node = id; scope; scope = scope.parent) {
    if (!ts.isBlock(scope) && !ts.isSourceFile(scope)) continue;
    for (const statement of scope.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const { name, initializer } of statement.declarationList.declarations) {
        if (ts.isIdentifier(name) && name.text === id.text)
          return (
            (statement.declarationList.flags & ts.NodeFlags.Const) !== 0 &&
            !!initializer &&
            isTenant(initializer)
          );
        const taken =
          ts.isObjectBindingPattern(name) &&
          name.elements.find((e) => ts.isIdentifier(e.name) && e.name.text === id.text);
        if (taken)
          return (
            !taken.propertyName && !!initializer && /^(actor|query)$/.test(initializer.getText())
          );
      }
    }
  }
  return true;
}

/** `tenantId` or `actor.tenantId`: the caller's. Any other value has to be listed. */
function isTenant(value: ts.Expression): boolean {
  if (ts.isIdentifier(value)) return value.text === 'tenantId' && callers(value);
  return (
    ts.isPropertyAccessExpression(value) &&
    value.name.text === 'tenantId' &&
    value.expression.getText() === 'actor'
  );
}

/** Whether an object names the tenant for certain: itself, in a compound key or inside `AND`. */
function namesTenant(node: ts.Expression | undefined, data = false): boolean {
  if (!node) return false;
  if (ts.isIdentifier(node)) return namesTenant(constant(node), data);
  if (!ts.isObjectLiteralExpression(node)) return false;
  return node.properties.some((property, index) => {
    const name = nameOf(property);
    // A later spread could put another tenant in its place.
    if (node.properties.slice(index).some(ts.isSpreadAssignment)) return false;
    if (ts.isShorthandPropertyAssignment(property))
      return name === 'tenantId' && callers(property.name);
    if (!ts.isPropertyAssignment(property)) return false;
    const value = property.initializer;
    if (name === 'tenantId') return isTenant(value);
    if (data) return false;
    if (name === 'AND' && ts.isArrayLiteralExpression(value))
      return value.elements.some((element) => namesTenant(element));
    return !!name?.startsWith('tenantId_') && namesTenant(value);
  });
}

/** Whether an update's `data` surely leaves the row in its company. */
function keepsTenant(node: ts.Expression | undefined): boolean {
  if (namesTenant(node, true)) return true;
  const data = node && ts.isIdentifier(node) ? constant(node) : node;
  return (
    !!data &&
    ts.isObjectLiteralExpression(data) &&
    data.properties.every(
      (property) =>
        nameOf(property) !== undefined && !/^(tenantId|tenant)$/.test(nameOf(property)!),
    )
  );
}

function argument(call: ts.CallExpression, key: string): ts.Expression | undefined {
  const [options] = call.arguments;
  if (!options || !ts.isObjectLiteralExpression(options)) return undefined;
  const found = options.properties.find((property) => nameOf(property) === key);
  if (found && ts.isShorthandPropertyAssignment(found)) return found.name;
  return found && ts.isPropertyAssignment(found) ? found.initializer : undefined;
}

/** What the code calls a Prisma client; the check below holds every one to these names. */
const clients = /^(this\.)?(db|tx|client|c)$/;
const clientType = /\b(TransactionClient|DatabaseService|PrismaClient|Client)\b/;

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
  // `this.list(tx).update(…)`: a helper of the repository gave the table.
  return ts.isCallExpression(on) &&
    ts.isPropertyAccessExpression(on.expression) &&
    on.expression.expression.kind === ts.SyntaxKind.ThisKeyword
    ? '?'
    : null;
}

/** `file: table.method` for every query in `text` that may leave the caller's company. */
export function crossings(file: string, text: string, tables: Tables): string[] {
  const found: string[] = [];
  const report = (what: string) => found.push(`${file}: ${what}`);
  const repository = file.endsWith('.repository.ts');
  const database = repository || /@prisma\/client|database\.service/.test(text);
  const names = [...tables.scoped].map((t) => t[0].toUpperCase() + t.slice(1)).join('|');
  const sqlTable = new RegExp(
    `\\b(?:FROM|JOIN|INTO|UPDATE)\\s+(?:"?\\w+"?\\.)?"?(${names})\\b`,
    'i',
  );
  const called = (node: ts.Node) =>
    ts.isPropertyAccessExpression(node.parent) &&
    node.parent.expression === node &&
    ts.isCallExpression(node.parent.parent) &&
    node.parent.parent.expression === node.parent;

  const query = (node: ts.CallExpression) => {
    const table = tableOf(node, tables, repository);
    if (!table || tables.unscoped.has(table)) return;
    const method = (node.expression as ts.PropertyAccessExpression).name.text;
    const filtered = !FILTERED.split(' ').includes(method) || namesTenant(argument(node, 'where'));
    const made = argument(node, method === 'upsert' ? 'create' : 'data');
    const owned = !CREATES.split(' ').includes(method) || namesTenant(made, true);
    const changed = argument(node, method === 'upsert' ? 'update' : 'data');
    const kept = !/^(update|upsert)/.test(method) || keepsTenant(changed);
    if (!filtered || !owned || !kept) report(`${table}.${method}`);
  };
  /** A client or a table taken aside or picked by a computed name can be anything from there on. */
  const hidden = (node: ts.Node) => {
    if (ts.isElementAccessExpression(node)) {
      const key = ts.isStringLiteralLike(node.argumentExpression)
        ? node.argumentExpression.text
        : '';
      if (clients.test(node.expression.getText()) || methods.has(key)) report('computed name');
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      clients.test(node.expression.getText()) &&
      (tables.scoped.has(node.name.text) || tables.unscoped.has(node.name.text)) &&
      !called(node)
    )
      report(`${node.name.text} taken aside`);
    if (ts.isParameter(node) || ts.isVariableDeclaration(node)) {
      const name = node.name.getText();
      if (node.type && clientType.test(node.type.getText()) && !ts.isFunctionTypeNode(node.type))
        if (!clients.test(name)) report(`client named ${name}`);
      if (
        node.initializer &&
        clients.test(node.initializer.getText()) &&
        !(ts.isParameter(node) && clients.test(name))
      )
        report(`client named ${name}`);
      const call = node.parent.parent;
      if (
        ts.isParameter(node) &&
        ts.isCallExpression(call) &&
        /\$transaction$/.test(call.expression.getText()) &&
        !clients.test(name)
      )
        report(`client named ${name}`);
    }
  };
  /** From a company or a user to rows of any company. */
  const relation = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
      const name = nameOf(node) ?? '';
      const counted =
        ts.isPropertyAssignment(node) && /^_count\.\w+$/.test(node.initializer.getText());
      if (tables.wide.has(name) && !counted) report(`relation ${name}`);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isCallExpression(node.expression.expression) &&
      tables.wide.has(node.expression.name.text)
    )
      report(`relation ${node.expression.name.text}`);
  };
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) query(node);
    hidden(node);
    if (database) relation(node);
    if (ts.isTemplateLiteral(node) || ts.isStringLiteral(node)) {
      const table = sqlTable.exec(node.getText());
      if (table) report(`SQL ${table[1]}`);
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
      `async function f(tx: any, actor: any, tenantId: string, id: string, input: any) { ${code} }`,
      tables,
    ).map((hit) => hit.slice(file.length + 2));

  it.each([
    'tx.employee.findUnique({ where: { id, tenantId } });',
    'tx.employee.findMany({ where: { AND: [{ tenantId }, input] } });',
    'const where = { ...input, tenantId }; tx.employee.count({ where });',
    'tx.employee.findUnique({ where: { tenantId_nationalId: { tenantId, nationalId: id } } });',
    'tx.department.create({ data: { ...input, tenantId } });',
    'this.list(tx).findMany({ where: { tenantId } });',
    'tx.tenant.findUnique({ where: { id } });',
    'createHash("sha256").update("x"); this.departments.create(input);',
    'const { tenantId } = actor; tx.employee.findUnique({ where: { id, tenantId } });',
    'tx.employee.findFirst({ where: { tenantId: actor.tenantId } });',
    'tx.employee.update({ where: { id, tenantId }, data: { jobTitle: input.jobTitle } });',
    'tx.employee.update({ where: { id, tenantId }, data: { ...input, tenantId } });',
    'const name = session.user.employee;',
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
    ['tx[input].delete({ where: { id } });', 'computed name'],
    ['tx.tenant.findMany({ select: { employees: true } });', 'relation employees'],
    ['tx.user.findMany({ where: { tenantId }, select: { hires: true } });', 'relation hires'],
    ['tx.$queryRaw`SELECT 1 FROM "Employee"`;', 'SQL Employee'],
    ['tx.$queryRaw`SELECT "tenantId" FROM "public"."Employee"`;', 'SQL Employee'],
    ['tx.employee.findMany({ where: { tenantId, ...input } });', 'employee.findMany'],
    ['tx.employee.findMany({ where: { tenantId: input.tenantId } });', 'employee.findMany'],
    [
      'if (id) { const tenantId = input.companyId; tx.employee.findMany({ where: { tenantId } }); }',
      'employee.findMany',
    ],
    [
      'if (id) { const { tenantId } = input; tx.employee.findMany({ where: { tenantId } }); }',
      'employee.findMany',
    ],
    ['tx.employee.update({ where: { id, tenantId }, data: input });', 'employee.update'],
    [
      'tx.employee.update({ where: { id, tenantId }, data: { tenantId: input.companyId } });',
      'employee.update',
    ],
    [
      'tx.employee.update({ where: { id, tenantId }, data: { tenant: { connect: input } } });',
      'employee.update',
    ],
    ['const people = tx.employee; people.update({ where: { id } });', 'employee taken aside'],
    ['(tx.employee as any).update({ where: { id } });', 'employee taken aside'],
    ['const { employee } = tx; employee.delete({ where: { id } });', 'client named { employee }'],
    ['tx.employee["findMany"]({});', 'employee taken aside|computed name'],
    ['tx.tenant.findUnique({ where: { id } }).employees();', 'relation employees'],
    [
      'const employees = true; tx.tenant.findMany({ select: { employees } });',
      'relation employees',
    ],
    ['tx.tenant.findMany({ include: { employees: input.x } });', 'relation employees'],
    [
      'db.$transaction(async (t: any) => t.employee.count({ where: { tenantId } }));',
      'client named t',
    ],
    ['function g(prisma: Prisma.TransactionClient) {}', 'client named prisma'],
  ])('reports %s', (code, hit) => expect(check(code).sort().reverse()).toEqual(hit.split('|')));

  it('looks outside repositories too', () => {
    const outside = (code: string) => check(code, 'common/x.ts');
    expect(outside('db.employee.findMany({});')).toEqual(['employee.findMany']);
    expect(outside('const p = db.employee; p.findMany({});')).toEqual(['employee taken aside']);
    expect(outside('db["employee"].findMany({});')).toEqual(['computed name']);
  });
});
