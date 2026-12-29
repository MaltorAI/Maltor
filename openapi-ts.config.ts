import { defineConfig } from "@hey-api/openapi-ts";

export default defineConfig({
  input: "target/contract/openapi.json",
  output: "packages/contract/src/generated",
  plugins: [
    "@hey-api/client-fetch",
    "@hey-api/typescript",
    "@hey-api/sdk",
    {
      name: "zod",
      compatibilityVersion: 4,
      $resolvers: {
        object(ctx) {
          // Emit `z.strictObject` for closed schemas (`additionalProperties: false` → IR `{ type: "never" }`)
          // and synthesized operation query objects (all Rust `IntoParams` query structs enforce `deny_unknown_fields`).
          const pathSegments = ctx.path["~ref"];
          const isStrictClosedObject =
            (typeof ctx.schema.additionalProperties === "object" &&
              ctx.schema.additionalProperties.type === "never") ||
            (pathSegments[0] === "paths" && pathSegments.at(-1) === "query");
          if (isStrictClosedObject) {
            return (
              ctx
                .$(ctx.plugin.imports.z)
                .attr("strictObject")
                // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- @hey-api/openapi-ts mixes ObjectTsDsl from a mixin factory
                .call(ctx.nodes.shape(ctx))
            );
          }
          return ctx.nodes.base(ctx);
        },
      },
    },
  ],
});
