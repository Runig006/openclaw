# MCP OAuth pre-registered client

## Upstream bug

Upstream MCP OAuth only supports dynamic client registration (RFC 7591) and client ID metadata documents. Servers that need a pre-registered OAuth app cannot be signed in to:

- Slack (`https://mcp.slack.com/mcp`): `https://mcp.slack.com/.well-known/oauth-authorization-server` has no `registration_endpoint`, and `token_endpoint_auth_methods_supported` is `["client_secret_post"]` only.
- Asana V2 (`https://mcp.asana.com/v2/mcp`): requires an MCP app created in the Asana developer console and used with its Client ID and Client secret (https://developers.asana.com/docs/integrating-with-asanas-mcp-server).

`mcp.servers.<name>.oauth` only accepts `identity`, `authProfileId`, `scope`, `redirectUrl`, and `clientMetadataUrl`, so there is no way to supply the app's credentials. `openclaw mcp login asana` fails with "MCP sign-in could not be started".

## What the patch changes

- `src/config/zod-schema.mcp-server.ts`, marked `//Capri:`: adds `oauth.clientId` and `oauth.clientSecret` (sensitive).
- `src/config/schema.labels.ts`: labels for both fields.
- `src/agents/mcp-oauth-provider.ts`, marked `//Capri:`:
  - When `clientId` is set, `clientInformation()` returns the pre-registered client (`client_id`, `client_secret` when set, `redirect_uris` with the resolved redirect URL, and the SDK's `issuer`). The stored dynamic registration is ignored, so the SDK skips registration.
  - `clientMetadata.token_endpoint_auth_method` is `client_secret_post` when a secret is configured and `none` otherwise.
  - Client authentication method is not set in the client information. The SDK picks it from the server's advertised methods (`selectClientAuthMethod`, `@modelcontextprotocol/client` `dist/public-CvV4ZHkX.mjs`), which yields `client_secret_post` for Slack.
- `src/cli/mcp-cli.ts` and `src/cli/mcp-cli-server-controls.ts`, marked `//Capri:`: `--oauth-client-id <id>` and `--oauth-client-secret <secret>` on `mcp add` and `mcp configure`.

## How to check whether upstream fixed it

- `grep -rn "clientSecret\|clientId" src/config/zod-schema.mcp-server.ts`: no `oauth.clientId` means the bug is still there.
- Live check, after a fresh install: `openclaw mcp login slack` (or `asana`) with a pre-registered client configured. If it reaches the provider's authorization page instead of "MCP sign-in could not be started", the bug is fixed upstream and this patch can be dropped.
- Once upstream supports a pre-registered client, remove this patch and its `//Capri:` markers together.
