export const APP_NAME = "ONE BRIM Recon";
export const APP_VERSION = "v1.0.0";

export const NAV_ITEMS = [
  {
    label: "Dashboard",
    href: "/",
    icon: "home",
    description: "Overview & file management",
  },
  {
    label: "Upload Data",
    href: "/upload",
    icon: "upload",
    description: "Upload & manage source files",
  },
  {
    label: "AR Recon",
    href: "/ar-recon",
    icon: "ar",
    description: "GHQ (JEP) vs BRIM (ONP)",
  },
  {
    label: "Bank Clearing",
    href: "/bank-clearing",
    icon: "bank",
    description: "GL clearing ONP vs JEP",
  },
  {
    label: "TW Tax",
    href: "/tw-tax",
    icon: "tw",
    description: "Taiwan tax reconciliation",
  },
  {
    label: "VN Tax",
    href: "/vn-tax",
    icon: "vn",
    description: "Vietnam e-invoice recon",
  },
] as const;

export type FileType =
  | "jep_open"      // BSID
  | "jep_cleared"   // BSAD
  | "onp_open"      // DFKKOP_OPEN
  | "onp_closed"    // DFKKOP_CLOSED
  | "gl_onp"        // ONP FAGLL03H
  | "gl_jep"        // JEP FAGLL03H
  | "bank_stmt"     // Bank statement
  | "bkav"          // BKAV eBiz
  | "dfkk_inv"      // DFKKINVDOC_I
  | "billable_items" // Billable Items
  | "tw_user"       // TW user records
  | "tw_sap"        // TW SAP records
  | "ghq_brim"      // ZFICA_OPENDATA_GHQ
  | "zfica_billing" // ZFICA Billing Data
  | "unknown";

export const FILE_TYPE_LABELS: Record<FileType, string> = {
  jep_open: "JEP Open (BSID)",
  jep_cleared: "JEP Cleared (BSAD)",
  onp_open: "ONP Open (DFKKOP_OPEN)",
  onp_closed: "ONP Closed (DFKKOP_CLOSED)",
  gl_onp: "GL Export — ONP",
  gl_jep: "GL Export — JEP",
  bank_stmt: "Bank Statement",
  bkav: "BKAV eBiz Export",
  dfkk_inv: "DFKKINVDOC_I",
  billable_items: "Billable Items",
  tw_user: "TW User Records",
  tw_sap: "TW SAP Records",
  ghq_brim: "GHQ vs BRIM (ZFICA)",
  zfica_billing: "ZFICA Billing Data",
  unknown: "Unknown",
};

export const FILE_TYPE_MODULES: Record<FileType, string[]> = {
  jep_open: ["AR Recon"],
  jep_cleared: ["AR Recon"],
  onp_open: ["AR Recon", "VN Tax"],
  onp_closed: ["AR Recon"],
  gl_onp: ["Bank Clearing"],
  gl_jep: ["Bank Clearing"],
  bank_stmt: ["Bank Clearing"],
  bkav: ["VN Tax"],
  dfkk_inv: ["VN Tax"],
  billable_items: ["VN Tax"],
  tw_user: ["TW Tax"],
  tw_sap: ["TW Tax"],
  ghq_brim: ["AR Recon"],
  zfica_billing: ["AR Recon"],
  unknown: [],
};
