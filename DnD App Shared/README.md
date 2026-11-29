# @tavern/shared

Gemeinsame TypeScript-Typen und Konstanten für **DnD App Frontend** und **DnD App Backend**.

- `src/types.ts`: Domänentypen (Campaign, Recipe, InventoryItem …) und API-DTOs (`CampaignUpdateData`, `ApiErrorBody`)
- `src/constants.ts`: Rollen (`normalizeRole`), Sonder-IDs im Inventar (`moneyItemId`, `SPECIAL_ITEM_IDS`), Log-Level, `REQUEST_ID_HEADER`

## Einbindung

Frontend und Backend referenzieren das Paket per `"@tavern/shared": "file:../DnD App Shared"`.
Die drei Ordner müssen daher **nebeneinander** liegen, lokal wie auf dem Server.

```bash
npm install      # baut dist/ automatisch (prepare)
npm run build    # manuell neu bauen
npm run watch    # bei Änderungen automatisch neu bauen
```

Frontend und Backend bauen das Paket vor `dev`, `build` und `typecheck` automatisch neu (`npm run shared:build`).
