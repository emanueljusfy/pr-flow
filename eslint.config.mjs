import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Existing components still violate these React Compiler rules (~40 sites).
    // Kept as warnings so they show up without blocking commits; promote to
    // "error" once the backlog is cleared.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn"
    }
  },
  {
    // `import { z } from "zod"` (and the default import, which is the same
    // object) pulls the whole zod namespace into every client bundle that
    // reaches the module: about 40 kB gzip of first-load JS. The namespace
    // import is tree-shakeable. Type-only imports are erased and stay allowed.
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            'ImportDeclaration[source.value="zod"][importKind!="type"] > ImportSpecifier[imported.name="z"][importKind!="type"]',
          message: 'Use `import * as z from "zod"`: the named `z` import defeats tree-shaking (~40 kB gzip).'
        },
        {
          selector: 'ImportDeclaration[source.value="zod"][importKind!="type"] > ImportDefaultSpecifier',
          message: 'Use `import * as z from "zod"`: the default import defeats tree-shaking (~40 kB gzip).'
        }
      ]
    }
  },
  globalIgnores([".next/**", "out/**", "build/**", "data/**", "coverage/**", "next-env.d.ts"])
]);
