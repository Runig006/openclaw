# Attachments in device-folder sessions

## Upstream limitation

Sessions on "Existing folder on device" (device-folder sessions, upstream PR #169722) refuse every attachment, images included:

- `src/gateway/server-methods/chat-send-attachments.ts` throws `DEVICE_FOLDER_ATTACHMENTS_UNSUPPORTED` ("Attachments are not supported in sessions that use an existing device folder") before parsing.
- `src/gateway/worker-environments/worker-turn-media.ts` and `node-worker-workspace-actions.ts` refuse to stage them.
- `src/worker/node-workspace-protocol.ts`, `assertNodeWorkspaceDeviceFolderCommand`, forbids any transfer for a device folder, on the Gateway and on the node.
- `ui/src/pages/new-session/submit-gates.ts` blocks New session with "Existing device folders can’t receive attachments. Remove them, or choose another workspace." (`newSession.deviceFolderAttachmentsUnsupported`).

The reason (PR #169722): OpenClaw must never write, sync, reset or delete anything in the user's folder, and attachments are staged into the session workspace by a transfer. The same PR keeps the worker HOME in private node storage, which is where this patch puts them.

No upstream issue or PR about it as of 2026-11-18.

## What the patch changes

Every change is marked `//Capri:`.

1. `src/worker/node-workspace-protocol.ts`: device folders still refuse every transfer except attachment-only downloads (`direction: "download"`, `attachments: true`). That transfer mode only adds staged input files and never replaces or deletes entries.
2. `src/node-host/node-worker-workspace.ts`:
   - For a device folder, an attachment download targets the session's private home (`<node state>/node-host/<gateway>/workspaces/<env>/<session>/<generation>`) instead of the folder.
   - The result reports that directory as `workspaceDir`.
3. `src/gateway/worker-environments/tunnel-contract.ts`: `stageAttachments` may return `{ workspaceDir }`.
4. `src/gateway/worker-environments/node-worker-workspace-actions.ts`: `stageAttachments` no longer refuses device folders and returns the node's `workspaceDir`.
5. `src/gateway/worker-environments/worker-turn-media.ts`:
   - Device-folder staged paths use a placeholder base. After the transfer, the placeholder is replaced with the reported home, in the path projections and in the `[media attached: ...]` notes.
   - The device-folder refusal is removed.
   - Replayed history is still not restaged for device folders, as upstream does.
6. `src/gateway/server-methods/chat-send-attachments.ts`: the ingress refusal is removed.
7. `ui/src/pages/new-session/submit-gates.ts`: the New session gate is removed, and its `newSession.deviceFolderAttachmentsUnsupported` string in `ui/src/i18n/locales/en-new-session-setup.ts`. A device-folder session is a remote placement, so the page defers the first turn: `sessions.create` goes without message or attachments, and the first message with its attachments goes through `chat.send` (point 6).

Images still reach the model inline as before. The file copy lives outside the session folder, so reading it with file tools raises the "Allow-External-Edit" approval card.

The node part is in the node-host, which is NOT delivered by the Gateway's worker bundle. Every node needs the patched package installed.

## How to check whether upstream fixed it

- `grep -n "DEVICE_FOLDER_ATTACHMENTS_UNSUPPORTED" -r src`: refusals at ingress or in worker media mean upstream still blocks them.
- `grep -n "input.transfer" src/worker/node-workspace-protocol.ts`: a blanket transfer ban for device folders means the node still refuses them.
- `grep -n "deviceFolderAttachmentsUnsupported" ui/src/pages/new-session/submit-gates.ts`: a match means the New session page still blocks them.
- Live test: in a session on an existing device folder, send a message with an image. The upstream error "Attachments are not supported in sessions that use an existing device folder" means the limitation is still there.
