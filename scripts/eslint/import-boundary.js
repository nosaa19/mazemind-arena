// SHARED — written by the orchestrator. Spec: docs/features/algorithm-battle-arena/02-planning/adr/005-lint-boundaries.md
//
// local/import-boundary: every layer may import only from the path prefixes it is allowed to reach.
// Options: { allow: string[], allowQuery?: string[], allowExtensions?: string[] }
//   allow            repo-relative POSIX prefixes; an entry ending in ".js" matches that exact file
//   allowQuery       permitted "?query" suffixes (default: none)
//   allowExtensions  permitted file extensions (default: [".js"])
import path from 'node:path';

const toPosix = (p) => p.split(path.sep).join('/');

/** Layer label for messages, e.g. "engine", "runtime", "ui/model". */
function layerOf(relativeFile) {
  const parts = relativeFile.split('/');
  if (parts[0] === 'ui' && parts.length > 2) return `${parts[0]}/${parts[1]}`;
  return parts[0];
}

function isAllowed(target, allow) {
  return allow.some((prefix) => (prefix.endsWith('.js') ? target === prefix : target.startsWith(prefix)));
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Restrict imports to the path prefixes a layer is allowed to reach' },
    schema: [
      {
        type: 'object',
        properties: {
          allow: { type: 'array', items: { type: 'string' } },
          allowQuery: { type: 'array', items: { type: 'string' } },
          allowExtensions: { type: 'array', items: { type: 'string' } },
        },
        required: ['allow'],
        additionalProperties: false,
      },
    ],
    messages: {
      bare: "{{layer}} may not import the package or builtin '{{spec}}' (only relative imports are allowed; allowed: {{allowed}})",
      query: "{{layer}} may not import '{{spec}}' (query '?{{query}}' is not allowed; allowed queries: {{queries}})",
      extension: "{{layer}} may not import '{{spec}}' (extension '{{ext}}' is not allowed; allowed extensions: {{exts}})",
      outside: "{{layer}} may not import '{{spec}}' (resolves to {{target}}; allowed: {{allowed}})",
    },
  },

  create(context) {
    const options = context.options[0] ?? { allow: [] };
    const allow = options.allow ?? [];
    const allowQuery = options.allowQuery ?? [];
    const allowExtensions = options.allowExtensions ?? ['.js'];
    const cwd = context.cwd;
    const filename = context.filename;
    const relativeFile = toPosix(path.relative(cwd, filename));
    const layer = layerOf(relativeFile);
    const allowedText = allow.join(', ') || '(nothing)';

    function check(node, spec) {
      if (typeof spec !== 'string') return;

      // 1. Bare specifiers, including node: builtins.
      if (!spec.startsWith('.') && !spec.startsWith('/')) {
        context.report({ node, messageId: 'bare', data: { layer, spec, allowed: allowedText } });
        return;
      }

      // 2. Query suffix.
      const queryIndex = spec.indexOf('?');
      const pathPart = queryIndex === -1 ? spec : spec.slice(0, queryIndex);
      if (queryIndex !== -1) {
        const query = spec.slice(queryIndex + 1);
        if (!allowQuery.includes(query)) {
          context.report({
            node,
            messageId: 'query',
            data: { layer, spec, query, queries: allowQuery.join(', ') || '(none)' },
          });
          return;
        }
      }

      // 3. Extension.
      const ext = path.posix.extname(pathPart);
      if (!allowExtensions.includes(ext)) {
        context.report({
          node,
          messageId: 'extension',
          data: { layer, spec, ext: ext || '(none)', exts: allowExtensions.join(', ') },
        });
        return;
      }

      // 4. Resolved target must sit under an allowed prefix.
      const absolute = pathPart.startsWith('/')
        ? path.resolve(cwd, `.${pathPart}`)
        : path.resolve(path.dirname(filename), pathPart);
      const target = toPosix(path.relative(cwd, absolute));
      if (target.startsWith('..') || !isAllowed(target, allow)) {
        context.report({ node, messageId: 'outside', data: { layer, spec, target, allowed: allowedText } });
      }
    }

    const fromSource = (node) => {
      if (node.source && node.source.type === 'Literal') check(node.source, node.source.value);
    };

    return {
      ImportDeclaration: fromSource,
      ExportNamedDeclaration: fromSource,
      ExportAllDeclaration: fromSource,
      ImportExpression(node) {
        if (node.source && node.source.type === 'Literal') check(node.source, node.source.value);
      },
    };
  },
};

export default rule;
