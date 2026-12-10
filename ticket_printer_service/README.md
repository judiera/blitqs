# ticket_printer_service

Standalone Windows print host for the touchscreen kiosk.

## What it does

- Listens on `http://localhost:3101`
- Accepts a ticket payload from the touchscreen app
- Prints the ticket directly to the default Windows printer
- Avoids the browser print dialog entirely

## Run

```powershell
cd C:\Users\User\Documents\react\QMS_V2\ticket_printer_service
dotnet run
```

## Endpoints

- `GET /health`
- `POST /print/ticket`

## Notes

- Windows only
- Uses the default printer unless `printerName` is provided in the request