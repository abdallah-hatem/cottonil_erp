import next from 'eslint-config-next/core-web-vitals';
import ts from 'eslint-config-next/typescript';

const NON_PLACEHOLDER_TYPES = new Set([
  'checkbox',
  'radio',
  'file',
  'date',
  'hidden',
  'submit',
  'button',
]);

function attrValue(attrs, name) {
  const found = attrs.find((a) => a.type === 'JSXAttribute' && a.name && a.name.name === name);
  if (!found) return undefined;
  if (!found.value) return true;
  if (found.value.type === 'Literal') return found.value.value;
  return found.value;
}

function hasAriaHiddenAsterisk(node) {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'JSXElement') {
    const attrs = node.openingElement?.attributes ?? [];
    const ariaHidden = attrValue(attrs, 'aria-hidden');
    if (ariaHidden === 'true' || ariaHidden?.expression?.value === true) {
      const text = (node.children ?? [])
        .filter((c) => c.type === 'JSXText')
        .map((c) => c.value.trim())
        .join('');
      if (text === '*') return true;
    }
    return (node.children ?? []).some(hasAriaHiddenAsterisk);
  }
  return false;
}

/** Tags the money-input rule inspects: the raw input element and any `Input` primitive. */
const RAW_INPUT_TAGS = new Set(['input', 'Input']);
const NUMBER_ATTR_VALUES = { inputMode: new Set(['decimal']), type: new Set(['number']) };

/** The literal values a JSX attribute can take, or `null` when it is worked out at run time. */
function literalValues(value) {
  if (value === true) return [];
  if (!value || typeof value !== 'object') return [String(value)];
  const read = (e) => {
    if (!e) return [];
    if (e.type === 'Literal') return e.value === null ? [] : [String(e.value)];
    if (e.type === 'TemplateLiteral' && e.expressions.length === 0) {
      return [e.quasis.map((q) => q.value.cooked).join('')];
    }
    if (e.type === 'Identifier' && e.name === 'undefined') return [];
    if (e.type === 'ConditionalExpression') {
      const a = read(e.consequent);
      const b = read(e.alternate);
      return a && b ? [...a, ...b] : null;
    }
    if (e.type === 'LogicalExpression') {
      const right = read(e.right);
      if (e.operator === '&&') return right;
      const left = read(e.left);
      return left && right ? [...left, ...right] : null;
    }
    return null;
  };
  if (value.type === 'Literal') return [String(value.value)];
  if (value.type === 'JSXExpressionContainer') return read(value.expression);
  return null;
}

/** Fields whose `required` prop needs an aria-hidden asterisk on the label around them. */
const REQUIRED_MARK_TAGS = new Set([
  'input',
  'textarea',
  'DatePicker',
  'MoneyInput',
  'MonthPicker',
  'EmployeePicker',
]);

const cottonilForms = {
  rules: {
    'require-placeholder': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          JSXOpeningElement(node) {
            const tag = node.name?.name;
            if (tag !== 'input' && tag !== 'textarea') return;
            const attrs = node.attributes ?? [];
            const typeVal = attrValue(attrs, 'type');
            if (typeof typeVal === 'string' && NON_PLACEHOLDER_TYPES.has(typeVal)) return;
            const placeholder = attrValue(attrs, 'placeholder');
            if (placeholder === undefined || placeholder === '') {
              context.report({
                node,
                message:
                  'Every text/email/password/numeric input or textarea must declare a valid-example placeholder (building-frontends/forms.md).',
              });
              return;
            }
            if (typeof placeholder === 'string' && /^[•*·]+$/.test(placeholder.trim())) {
              context.report({
                node,
                message:
                  'Use a realistic valid example as placeholder, never masked dots/asterisks (building-frontends/forms.md).',
              });
            }
          },
        };
      },
    },
    'require-aria-hidden-asterisk': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        if (context.filename.replace(/\\/g, '/').includes('/src/shared/')) return {};
        return {
          JSXOpeningElement(node) {
            const tag = node.name?.name;
            if (!REQUIRED_MARK_TAGS.has(tag)) return;
            const attrs = node.attributes ?? [];
            const required = attrValue(attrs, 'required');
            if (!required) return;
            const fieldContainer = node.parent?.parent;
            if (!hasAriaHiddenAsterisk(fieldContainer)) {
              context.report({
                node,
                message:
                  'Every required field must render an aria-hidden="true" asterisk (*) on its label (building-frontends/forms.md).',
              });
            }
          },
        };
      },
    },
    'no-native-controls': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        return {
          JSXOpeningElement(node) {
            const tag = node.name?.name;
            if (tag === 'select') {
              context.report({
                node,
                message: 'Use shared <Choice> instead of native <select> (building-frontends).',
              });
              return;
            }
            if (tag !== 'input') return;
            const typeVal = attrValue(node.attributes ?? [], 'type');
            if (typeVal === 'date' || typeVal === 'checkbox' || typeVal === 'radio') {
              context.report({
                node,
                message: `Use the shared Cottonil primitive instead of bare <input type="${typeVal}"> (building-frontends).`,
              });
            }
          },
        };
      },
    },
    'no-raw-fetch': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        if (context.filename.replace(/\\/g, '/').includes('/src/lib/')) return {};
        return {
          CallExpression(node) {
            if (node.callee?.type === 'Identifier' && node.callee.name === 'fetch') {
              context.report({
                node,
                message: 'Use @/lib/api instead of raw fetch() outside src/lib/.',
              });
            }
          },
        };
      },
    },
    'single-icon-wrapper': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        if (context.filename.replace(/\\/g, '/').endsWith('/src/shared/icon.tsx')) return {};
        return {
          ImportDeclaration(node) {
            const src = node.source?.value;
            if (
              typeof src === 'string' &&
              (src.startsWith('@hugeicons/') ||
                src.startsWith('@phosphor-icons/') ||
                src === 'lucide-react')
            ) {
              context.report({
                node,
                message:
                  'Import icons from @/shared/icon instead of importing an icon library directly (Cobalt Industrial).',
              });
            }
          },
        };
      },
    },
    'money-input': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        if (context.filename.replace(/\\/g, '/').endsWith('/src/shared/money-input.tsx')) return {};
        return {
          JSXOpeningElement(node) {
            const tag = node.name?.name;
            if (!RAW_INPUT_TAGS.has(tag)) return;
            for (const attr of node.attributes ?? []) {
              if (attr.type !== 'JSXAttribute') continue;
              const name = attr.name?.name;
              if (name !== 'inputMode' && name !== 'type') continue;
              const values = literalValues(attr.value ?? true);
              const banned = NUMBER_ATTR_VALUES[name];
              if (values === null) {
                context.report({
                  node: attr,
                  message: `<${tag} ${name}={…}> must be a literal (or a choice between literals) so the money-input guard can read it.`,
                });
                continue;
              }
              for (const value of values) {
                if (!banned.has(value)) continue;
                context.report({
                  node: attr,
                  message: `Raw <${tag} ${name}="${value}"> does not group thousands or keep piastres. Use <MoneyInput> from @/shared/money-input.`,
                });
              }
            }
          },
        };
      },
    },
    'no-raw-hex': {
      meta: { type: 'problem', schema: [] },
      create(context) {
        if (!context.filename.endsWith('.tsx')) return {};
        const hexRe = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/;
        function check(node, value) {
          if (typeof value === 'string' && hexRe.test(value)) {
            context.report({
              node,
              message:
                'Use semantic Cobalt Industrial tokens from globals.css instead of raw hex values in components.',
            });
          }
        }
        return {
          Literal(node) {
            check(node, node.value);
          },
          TemplateElement(node) {
            check(node, node.value?.raw);
          },
        };
      },
    },
  },
};

const config = [
  ...next,
  ...ts,
  {
    files: ['src/**/*.{ts,tsx}', 'eslint-fixtures/**/*.{ts,tsx}'],
    plugins: { 'cottonil-forms': cottonilForms },
    rules: {
      'cottonil-forms/require-placeholder': 'error',
      'cottonil-forms/require-aria-hidden-asterisk': 'error',
      'cottonil-forms/no-native-controls': 'error',
      'cottonil-forms/no-raw-fetch': 'error',
      'cottonil-forms/single-icon-wrapper': 'error',
      'cottonil-forms/no-raw-hex': 'error',
      'cottonil-forms/money-input': 'error',
    },
  },
];

export default config;
