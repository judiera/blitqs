# BlitQS Server service

Windows service (`BlitQSServer`, display name **BlitQS Server**) that runs the BlitQS server in production:
`node\node.exe server\blitqs2_server.js` with `BLITQS_DATA_DIR`, `SERVE_APPS=1`, `APPS_DIR` and
`NODE_ENV=production`, from the installed folder (see the root README, "Installed copy").

- Starts node again when it exits: after 2 s, then 5, 10, 30 and 60 s between quick failures;
  a run of 10 minutes resets the wait.
- Node runs in a job object that ends it when the service ends, even if the service is killed.
- Writes node's output to `<data>\logs\server_<date>.log` (same format as BlitQS Tray logs; kept 30 days).
- Refuses to start node, and logs why, while the install is incomplete (no node.exe, server, apps or
  `config\server.env`); it checks again after each wait.

Options: `--root <install folder>` (default: the folder above `service\`), `--data <data folder>`
(default `%ProgramData%\BlitQS`). Run `BlitQSService.exe` from a console to try it without installing;
close the window to stop it.

Built by `packaging\package.ps1`; installed by `tools\install-service.ps1`.
