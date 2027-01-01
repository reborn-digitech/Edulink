import * as c from "@edulink/contracts";
import type { Endpoint } from "./types";

/**
 * inventory: the INVENTORY module (3 October 2026). The office runs the
 * stores and the asset register under /admin/inventory (the admin writes,
 * the head reads); every member of staff reads what was issued to them and
 * asks for more under /account/inventory. Every door names the module, so a
 * school that has it off answers MODULE_OFF before a handler runs.
 *
 * Samples come from fixed fixture names (zz-fixtures-modules.ts), since the
 * sweep's fixture type carries no inventory ids: the asset ZZ-A-0001.
 * Writes that make a row (a movement, a purchase, an asset) carry no valid
 * body — the sweep would make one on every run — and are proved by
 * tests/inventory.test.ts instead.
 */
export const ZZ_ASSET_TAG = "ZZ-A-0001";
/** Every member of staff, a college's six included (lib/staff-records.ts SCHOOL_STAFF_ROLES; campaign 2026-10-04, G-1): their own doors only. */
const STAFF: c.RoleCode[] = ["TEACHER", "PRINCIPAL", "ADMIN", "DRIVER", "LIBRARIAN", "WARDEN", ...c.COLLEGE_ROLES];
const M = { module: "INVENTORY" as const };

export const INVENTORY: Endpoint[] = [
  { ...M, method: "GET", path: "/api/v1/admin/inventory", summary: "Inventory at a glance: counts, what is running low, assets by status, the last movements and the asks waiting (the office and the head)", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS"], response: c.inventorySummarySchema },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/setup", summary: "Categories (with their depreciation rate), vendors, the places stock and assets are kept, and the staff to issue to; at a college its rooms too, and the places in use that are none of them", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS"], response: c.inventorySetupSchema },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/categories", summary: "Make or rename a category and set its yearly depreciation rate (basis points; null takes the default)", access: ["ADMIN", "ACCOUNTS"], request: c.inventoryCategorySaveSchema, response: c.inventorySetupSchema, emptyBodyStatus: 422 },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/vendors", summary: "Make or rewrite a vendor (name, phone, GSTIN, address)", access: ["ADMIN", "ACCOUNTS"], request: c.vendorSaveSchema, response: c.vendorSchema, emptyBodyStatus: 422 },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/places", summary: "A place in use that no room of the college answers to is said to be one of them: the stock and the assets kept there move to the room; refused 409 where the place already is a room", access: ["ADMIN", "ACCOUNTS"], kinds: c.COLLEGE_KINDS, request: c.placeToRoomSchema, response: c.placeToRoomResultSchema, emptyBodyStatus: 422 },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/items", summary: "Every item the stores keep with its stock at each place and whether it is at or below its reorder level", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS"], response: c.inventoryItemsSchema },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/items", summary: "An item by its code: a new code makes it, a known one rewrites it (archived: true takes it out of the lists)", access: ["ADMIN", "ACCOUNTS"], request: c.inventoryItemSaveSchema, response: c.inventoryItemSchema, emptyBodyStatus: 422 },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/movements", summary: "Stock movements newest first, for one item (?itemCode=) or one month (?month=YYYY-MM)", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS"], request: c.stockMovementsQuerySchema, response: c.stockMovementsSchema },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/movements", summary: "Record an issue (to a member of staff, a room or a department), a return, an adjustment or a write-off; refused 409 past what is on hand — stock is never negative", access: ["ADMIN", "ACCOUNTS"], request: c.stockMovementSaveSchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.stockMovementSchema, emptyBodyStatus: 422 },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/stock-take", summary: "What was counted at one place; each difference becomes an adjustment referenced stock-take, all or nothing", access: ["ADMIN", "ACCOUNTS"], request: c.stockTakeSaveSchema, response: c.stockTakeResultSchema, emptyBodyStatus: 422 },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/purchases", summary: "Purchase records: bills the school paid outside the app, with their lines, each line's head of spending, totals and scanned bills; ?heads=missing for those with a line that carries no head, which unheadedTotal counts", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS"], request: c.purchaseRecordsQuerySchema, response: c.purchaseRecordsSchema },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/purchases", summary: "Record a bill the school paid (never a payment): its lines naming an item bring that stock in; billFileId is an upload ticket of the caller's; a date after today is refused 422, and a number already recorded for the vendor is answered 409 on `confirmed` with the earlier bill's day and amount until sent again with confirmed true", access: ["ADMIN", "ACCOUNTS"], request: c.purchaseRecordSaveSchema, response: c.purchaseRecordSchema, emptyBodyStatus: 422 },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/purchases/{purchaseId}/heads", summary: "Set the head of spending (books, journals, equipment, maintenance and so on) of each line of a bill already recorded; its amounts stay as they are", access: ["ADMIN", "ACCOUNTS"], kinds: c.COLLEGE_KINDS, request: c.purchaseHeadsSaveSchema, reach: "ownSchool", response: c.purchaseRecordSchema, emptyBodyStatus: 422, noSample: "The sweep's fixture names no purchase bill of its college; tests/gap-stores.test.ts walks this door" },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/assets", summary: "The asset register with each asset's custodian, place, status and depreciation worked out to today (?status=, ?location=, ?q= part of the tag or the name): the first 2,000 by tag, with the count and the two amounts of all that match", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS", "IQAC"], request: c.assetsQuerySchema, response: c.assetsSchema },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/assets", summary: "A new asset under a tag no other asset of the school carries, with at most one custodian", access: ["ADMIN", "ACCOUNTS"], request: c.assetSaveSchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.assetSchema, emptyBodyStatus: 422 },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/assets/{tag}", summary: "One asset by its tag, with what has happened to it", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS", "IQAC"], response: c.assetDetailSchema, sample: `/api/v1/admin/inventory/assets/${ZZ_ASSET_TAG}` },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/assets/{tag}", summary: "Something happening to an asset: assign or take back, move, send for repair and back, audit, dispose of (final)", access: ["ADMIN", "ACCOUNTS"], request: c.assetActionSchema, reach: "ownSchool", reachRefusal: "unprocessable", response: c.assetSchema, emptyBodyStatus: 422, sample: `/api/v1/admin/inventory/assets/${ZZ_ASSET_TAG}` },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/tag-sheet", summary: "Printable asset tags as a PDF (application/pdf): three across, eight down, each with a QR code that opens the asset (?location=): 400 tags to a file, and ?part=2 and on for the rest, each part saying which tags it holds. Audited", access: ["ADMIN", "ACCOUNTS"], response: c.okSchema },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/requests", summary: "Staff asks for items, the waiting ones first", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS"], response: c.inventoryRequestsSchema },
  { ...M, method: "POST", path: "/api/v1/admin/inventory/requests/decide", summary: "Answer an ask: FULFIL issues the item to the asker from a place (in one transaction); DECLINE says why", access: ["ADMIN", "ACCOUNTS"], request: c.inventoryRequestDecideSchema, response: c.inventoryRequestSchema, emptyBodyStatus: 422 },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/reports", summary: "Stock on hand, consumption by month, assets by place and by custodian", access: ["ADMIN", "PRINCIPAL", "ACCOUNTS"], response: c.inventoryReportsSchema },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/export/fixed-assets", summary: "The auditor's fixed-asset register as CSV: cost, method, rate, depreciation to date and book value of every asset. Audited", access: ["ADMIN", "ACCOUNTS"], response: c.inventoryExportSchema },
  { ...M, method: "GET", path: "/api/v1/admin/inventory/export/stock", summary: "Stock on hand by item and place as CSV. Audited", access: ["ADMIN", "ACCOUNTS"], response: c.inventoryExportSchema },
  { ...M, method: "GET", path: "/api/v1/account/inventory", summary: "What the stores issued to me and I still hold, the assets I am custodian of, my asks, and the items I may ask for", access: STAFF, response: c.myInventorySchema },
  { ...M, method: "POST", path: "/api/v1/account/inventory/requests", summary: "Ask the office for an item (by its code, or in words when the stores do not keep it)", access: STAFF, request: c.inventoryRequestAskSchema, response: c.inventoryRequestSchema, emptyBodyStatus: 422 },
  { ...M, method: "POST", path: "/api/v1/account/inventory/requests/cancel", summary: "Take back one of my own waiting asks", access: STAFF, request: c.inventoryRequestCancelSchema, reach: "self", response: c.okSchema, emptyBodyStatus: 422 },
];
