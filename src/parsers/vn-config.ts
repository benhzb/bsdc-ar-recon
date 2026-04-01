/**
 * VN Tax Recon configuration tables
 * LC codes, Charge Groups, BKAV Description Groups, Unit Mapping
 */

/** Local Charge codes → T2. Anything NOT in this set (except OFT/VVN/TVA/OBS) → T1 */
export const LC = new Set([
  "ADC","ADH","ADM","AHA","AMA","AMS","BAD","BAO","BLS","CCC","CCL","CDC","CDR",
  "CEN","CGD","CHC","CMC","CMD","CSV","CTF","CUD","CYR","DEM","DET","DOC","DOF",
  "ECP","EEC","EHD","EHL","EMC","EMF","EMP","EPF","ESD","EST","GMM","IHD","IHL",
  "INS","LCB","LCD","LDS","LOT","LPF","LPM","LPS","MFA","OFT","PNT","POR","PRS",
  "PSC","PUC","REI","SBL","SLF","STF","STO","TAD","THC","THD","THL","TLX","TSC",
]);

/** Charge Group mapping: IT code → logical group */
export const CG: Record<string, string> = {
  THD: "TERMINAL_HDLG", THL: "TERMINAL_HDLG", CYR: "TERMINAL_HDLG", THC: "TERMINAL_HDLG",
  DOC: "DOC_ORIGIN", DOF: "DOC_DEST",
  CCC: "CONT_CLEAN", CMC: "CONT_MAINT",
  SLF: "SEAL_FEE",
  LPM: "LATE_PAYMENT", LPF: "LATE_PAYMENT",
  DEM: "DEM_DET", DET: "DEM_DET",
  AMS: "MANIFEST_SUB", ESD: "MANIFEST_SUB", EST: "MANIFEST_SUB",
  BLS: "BL_SURRENDER",
  EEC: "ELECTRICITY",
  EHD: "EQUIP_HANDOVER", EHL: "EQUIP_HANDOVER",
  EMF: "EQUIP_MGMT", EMC: "EQUIP_MGMT", EMP: "EMPTY_REPOS",
  IHD: "INLAND_HAULAGE", IHL: "INLAND_HAULAGE",
  CDC: "MANIFEST_AMD", AMA: "MANIFEST_AMD",
  CCL: "CANCELLATION",
};

/** BKAV Description → Group mapping (substring match) */
export const BDG: [string, string][] = [
  // Freight
  ["Cước vận tải", "OFT_SURCHARGE"], ["cuoc van tai", "OFT_SURCHARGE"],
  ["freight", "OFT_SURCHARGE"], ["Freight", "OFT_SURCHARGE"],
  // Terminal handling
  ["xếp dỡ tại cảng", "TERMINAL_HDLG"], ["xep do tai cang", "TERMINAL_HDLG"],
  ["terminal", "TERMINAL_HDLG"], ["Terminal", "TERMINAL_HDLG"], ["THD", "TERMINAL_HDLG"], ["THC", "TERMINAL_HDLG"],
  // Documentation
  ["chứng từ hàng xuất", "DOC_ORIGIN"], ["chung tu hang xuat", "DOC_ORIGIN"],
  ["chứng từ hàng nhập", "DOC_DEST"], ["chung tu hang nhap", "DOC_DEST"],
  ["documentation", "DOC_ORIGIN"], ["DOC fee", "DOC_ORIGIN"],
  // Container services
  ["vệ sinh", "CONT_CLEAN"], ["ve sinh", "CONT_CLEAN"], ["cleaning", "CONT_CLEAN"],
  ["quản lý", "CONT_MAINT"], ["quan ly", "CONT_MAINT"],
  // DEM/DET
  ["lưu container", "DEM_DET"], ["luu container", "DEM_DET"],
  ["demurrage", "DEM_DET"], ["detention", "DEM_DET"],
  // Seal
  ["niêm chì", "SEAL_FEE"], ["niem chi", "SEAL_FEE"], ["seal", "SEAL_FEE"],
  // Manifest
  ["khai báo", "MANIFEST_SUB"], ["khai bao", "MANIFEST_SUB"], ["AMS", "MANIFEST_SUB"],
  ["sửa đổi", "MANIFEST_AMD"], ["sua doi", "MANIFEST_AMD"], ["amendment", "MANIFEST_AMD"],
  // Late payment
  ["thanh toán chậm", "LATE_PAYMENT"], ["thanh toan cham", "LATE_PAYMENT"], ["late payment", "LATE_PAYMENT"],
  // Electricity
  ["chạy điện", "ELECTRICITY"], ["chay dien", "ELECTRICITY"], ["electricity", "ELECTRICITY"],
  // BL
  ["điện giao hàng", "BL_SURRENDER"], ["dien giao hang", "BL_SURRENDER"], ["telex", "BL_SURRENDER"],
  ["sửa đổi vận đơn", "BL_AMD"], ["BL amendment", "BL_AMD"],
  // Cancellation
  ["hủy đặt chỗ", "CANCELLATION"], ["huy dat cho", "CANCELLATION"], ["cancellation", "CANCELLATION"],
  // Haulage
  ["inland", "INLAND_HAULAGE"], ["haulage", "INLAND_HAULAGE"],
];

/** Group → Tier */
export const GT: Record<string, string> = {
  OFT_SURCHARGE: "T1", OBS: "T1",
  TERMINAL_HDLG: "T2", DOC_ORIGIN: "T2", DOC_DEST: "T2",
  SEAL_FEE: "T2", MANIFEST_SUB: "T2", BL_SURRENDER: "T2",
  CONT_CLEAN: "T2", CONT_MAINT: "T2", DEM_DET: "T2",
  ELECTRICITY: "T2", LATE_PAYMENT: "T2", MANIFEST_AMD: "T2",
  CANCELLATION: "T2", BL_AMD: "T2", EQUIP_HANDOVER: "T2",
  EQUIP_MGMT: "T2", EMPTY_REPOS: "T2", INLAND_HAULAGE: "T2",
  OTHER_LOCAL: "T2",
  VVN_TVA: "T3",
};
