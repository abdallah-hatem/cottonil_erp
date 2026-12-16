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
  const found = attrs.find(
    (a) => a.type === 'JSXAttribute' && a.name && a.name.name === name,
  );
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
            if (tag !== 'input' && tag !== 'textarea' && tag !== 'DatePicker') return;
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
        if (context.filename.replace(/\\/g, '/').endsWith('/src/lib/api.ts')) return {};
        return {
          CallExpression(node) {
            if (node.callee?.type === 'Identifier' && node.callee.name === 'fetch') {
              context.report({
                node,
                message: 'Use @/lib/api instead of raw fetch() outside src/lib/api.ts.',
              });
            }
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
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'cottonil-forms': cottonilForms },
    rules: {
      'cottonil-forms/require-placeholder': 'error',
      'cottonil-forms/require-aria-hidden-asterisk': 'error',
      'cottonil-forms/no-native-controls': 'error',
      'cottonil-forms/no-raw-fetch': 'error',
    },
  },
];

export default config;
